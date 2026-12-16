// The admin activity log (`adminAudit`): who did what to whom in the portal, when, from where, and whether it
// was allowed. Written only here, on the server; there is no route that changes or deletes an entry.
//
// Tamper evidence: entries are numbered without gaps (seq) and chained. Each one stores the previous entry's
// seal and its own, an HMAC over its content with a key the database does not hold (AUDIT_SECRET). Changing,
// removing or inserting an entry behind the server's back breaks the chain, and verify() finds where. The newest
// entry's number and seal are kept in meta.auditHead, so entries cut off at the end are noticed too.
//
// Reliability: MongoDB runs as a single server here, which has no multi-document transactions. A change is
// therefore saved together with its log entry in one atomic write: the entry goes into the changed document's
// `auditOutbox` first and is then moved to the log. If the server stops in between, recover() moves it at the
// next start. A change can never be saved without its entry. Reads and exports have no change to attach to:
// their entry is written first, and if that fails nothing is returned.
const crypto = require('crypto');
const db = require('../db');
const secrets = require('../secrets');

const ACTIONS = {
  'auth.signin': 'Signed in',
  'auth.signout': 'Signed out',
  'auth.failed': 'Sign-in refused',
  'auth.locked': 'Sign-in locked after wrong passwords',
  'auth.password_changed': 'Changed own password',
  'access.denied': 'Tried something without permission',
  'admin.create': 'Created an administrator',
  'admin.view': 'Viewed an administrator',
  'admin.permissions': 'Changed permissions',
  'admin.password': 'Set a new password for an administrator',
  'admin.activate': 'Activated an administrator',
  'admin.deactivate': 'Deactivated an administrator',
  'admin.remove': 'Removed an administrator',
  'user.list': 'Viewed the user list',
  'user.view': 'Viewed a user',
  'user.create': 'Added a user',
  'user.edit': "Changed a user's details",
  'user.mobile': "Changed a user's mobile number",
  'user.activate': 'Activated a user',
  'user.deactivate': 'Deactivated a user',
  'user.remove': 'Removed a user',
  'user.export': 'Exported the user list',
  'stats.view': 'Viewed statistics',
  'stats.export': 'Exported statistics',
  'record.list': 'Viewed survey and report records',
  'record.photo': 'Viewed a report photo',
  'record.export': 'Exported records',
  'audit.view': 'Viewed the activity log',
  'audit.verify': 'Checked the activity log',
  'audit.export': 'Exported the activity log',
  'settings.update': 'Changed application settings',
  'supreme.provision': 'Supreme Admin set up from the server settings',
  'supreme.password': 'Temporary password issued for the Supreme Admin (server command)',
  'supreme.transfer': 'Supreme Admin moved to another number (server command)',
};
const OUTCOMES = ['success', 'denied', 'failed'];
const OUTBOXES = ['users', 'admins', 'settings']; // collections whose changes carry log entries
const col = () => db.col('adminAudit');

// ---------- building an entry ----------
// Secrets never reach the log: a value under a key that looks like one is dropped, whatever the caller passes.
const SECRET_KEY = /pass|otp|pin$|^code$|token|secret|hash|cookie|csrf|authorization/i;
function cleanMeta(v, depth = 0) {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string') return v.slice(0, 300);
  if (depth > 3 || typeof v !== 'object') return null;
  if (Array.isArray(v)) return v.slice(0, 100).map(x => cleanMeta(x, depth + 1));
  const o = {};
  for (const k of Object.keys(v).slice(0, 40)) if (v[k] !== undefined && !SECRET_KEY.test(k)) o[k] = cleanMeta(v[k], depth + 1);
  return o;
}
const SYSTEM = { adminId: null, userId: null, mobile: null, name: 'Server command', role: 'system' };
const actorOf = (admin, user) => ({ adminId: admin.id, userId: user.id, mobile: user.mobile || null, name: user.name || '', role: admin.role });
// ctx: { actor, ip, userAgent } (adminApi.js makes it from the request); target: { type, id, label }
function entry(ctx, action, target, meta, outcome = 'success') {
  if (!ACTIONS[action] || OUTCOMES.indexOf(outcome) < 0) throw new Error('unknown audit action or outcome: ' + action + ' / ' + outcome);
  return {
    id: 'AUD-' + crypto.randomUUID(), at: new Date().toISOString(), actor: Object.assign({}, ctx.actor || SYSTEM), action,
    target: target ? { type: String(target.type), id: target.id == null ? null : String(target.id), label: target.label == null ? null : String(target.label).slice(0, 120) } : null,
    outcome, meta: cleanMeta(meta || {}), ip: ctx.ip || null, userAgent: ctx.userAgent ? String(ctx.userAgent).slice(0, 200) : null,
  };
}

// ---------- sealing ----------
const SEALED = ['id', 'seq', 'at', 'actor', 'action', 'target', 'outcome', 'meta', 'ip', 'userAgent', 'prevHash'];
// JSON with sorted keys, so the same content always gives the same text
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const sealOf = d => secrets.hmac('audit', canonical(Object.fromEntries(SEALED.map(k => [k, k === 'id' ? d._id : d[k]]))));
const headSeal = h => secrets.hmac('audit', 'head|' + h.seq + '|' + h.hash);
const keyId = () => crypto.createHash('sha256').update(secrets.key('audit')).digest('hex').slice(0, 8);

// ---------- appending (strictly one at a time) ----------
let tail = null, queue = Promise.resolve();
async function readTail() {
  const d = await col().find({}, { projection: { seq: 1, hash: 1 } }).sort({ seq: -1 }).limit(1).next();
  return d ? { seq: d.seq, hash: d.hash } : { seq: 0, hash: '' };
}
async function write(e) {
  for (let attempt = 0; attempt < 10; attempt++) {
    if (!tail) tail = await readTail();
    const doc = { _id: e.id, seq: tail.seq + 1, at: e.at, actor: e.actor, action: e.action, target: e.target, outcome: e.outcome, meta: e.meta, ip: e.ip, userAgent: e.userAgent, prevHash: tail.hash, keyId: keyId() };
    doc.hash = sealOf(doc);
    try { await col().insertOne(doc); }
    catch (err) {
      tail = null;
      if (!err || err.code !== 11000) throw err;
      if (await col().findOne({ _id: e.id }, { projection: { _id: 1 } })) return; // already moved to the log before
      continue; // a server command in another process added an entry meanwhile: take the next number
    }
    tail = { seq: doc.seq, hash: doc.hash };
    await db.col('meta').updateOne({ _id: 'auditHead', seq: { $lt: doc.seq } }, { $set: { seq: doc.seq, hash: doc.hash, seal: headSeal(tail) } });
    return;
  }
  throw new Error('the activity log is busy');
}
function append(e) {
  const p = queue.then(() => write(e));
  queue = p.catch(() => {});
  return p;
}
// for anything that does not change a document: sign-ins, views, exports, refusals
const record = (ctx, action, target, meta, outcome) => append(entry(ctx, action, target, meta, outcome));

// ---------- changes that carry their entry ----------
let retry = null;
async function deliver(name, _id, entries) {
  try {
    for (const e of entries) await append(e);
    await db.col(name).updateOne({ _id }, { $pull: { auditOutbox: { id: { $in: entries.map(e => e.id) } } } });
    return true;
  } catch (err) {
    // the entry is safe in the document; try again soon
    console.error('  activity log entry waiting to be written: ' + (err && err.message ? err.message : err));
    if (!retry) retry = setTimeout(() => { retry = null; recover().catch(() => {}); }, 30000).unref();
    return false;
  }
}
// update one document and its log entry in one atomic write; returns the document after the change, or null when
// nothing matched the filter (then nothing is logged either)
async function change(name, filter, update, e) {
  const doc = await db.col(name).findOneAndUpdate(filter, Object.assign({}, update, { $push: Object.assign({}, update.$push, { auditOutbox: e }) }), { returnDocument: 'after' });
  if (doc) await deliver(name, doc._id, [e]);
  return doc;
}
async function insert(name, doc, e) {
  const r = await db.col(name).insertOne(Object.assign({}, doc, { auditOutbox: [e] }));
  await deliver(name, r.insertedId, [e]);
}
// entries left behind by a server that stopped between the two steps
async function recover() {
  let n = 0;
  for (const name of OUTBOXES) {
    for (const d of await db.col(name).find({ 'auditOutbox.0': { $exists: true } }, { projection: { auditOutbox: 1 } }).toArray()) {
      if (!await deliver(name, d._id, d.auditOutbox)) return n;
      n += d.auditOutbox.length;
    }
  }
  return n;
}

// ---------- repeated events ----------
// Opening the same page again within ten minutes, or the same refusal within a minute, is logged once.
const seen = new Map();
function again(key, ms) {
  const now = Date.now(), at = seen.get(key);
  if (at && now - at < ms) return true;
  if (seen.size > 5000) for (const [k, t] of seen) if (now - t > 600000) seen.delete(k);
  seen.set(key, now);
  return false;
}
async function viewed(ctx, action, target, meta) {
  const key = [ctx.actor.adminId, action, target && target.type, target && target.id].join('|');
  if (again(key, 600000)) return;
  try { await record(ctx, action, target, meta); } catch (e) { seen.delete(key); throw e; }
}
async function denied(ctx, permission, route) { // permission: { id, label } from permissions.js
  if (again([ctx.actor.adminId, 'denied', permission.id, route].join('|'), 60000)) return;
  await record(ctx, 'access.denied', { type: 'permission', id: permission.id, label: permission.label }, { route }, 'denied');
}

// ---------- reading ----------
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function query(f) {
  const q = {};
  if (f.action) q.action = f.action;
  if (f.outcome) q.outcome = f.outcome;
  if (f.adminId) q['actor.adminId'] = f.adminId;
  if (f.from || f.to) q.at = Object.assign({}, f.from ? { $gte: f.from } : {}, f.to ? { $lt: f.to } : {});
  if (f.search) { const re = { $regex: esc(f.search), $options: 'i' }; q.$or = [{ 'actor.name': re }, { 'actor.mobile': re }, { 'target.label': re }, { 'target.id': re }]; }
  return q;
}
const view = d => ({ id: d._id, seq: d.seq, at: d.at, actor: d.actor, action: d.action, label: ACTIONS[d.action] || d.action, target: d.target, outcome: d.outcome, meta: d.meta, ip: d.ip, userAgent: d.userAgent });
async function list(filter, page, pageSize) {
  const q = query(filter);
  const [total, docs] = await Promise.all([col().countDocuments(q), col().find(q).sort({ seq: -1 }).skip((page - 1) * pageSize).limit(pageSize).toArray()]);
  return { total, items: docs.map(view) };
}
// newest first, one at a time, for exports of any size
async function* each(filter) { for await (const d of col().find(query(filter)).sort({ seq: -1 })) yield Object.assign(view(d), { seal: d.hash }); }

// walk the whole chain; { ok, entries, problem: null | { seq, what }, otherKey: entries sealed with a former key }
async function verify() {
  await queue;
  let prev = { seq: 0, hash: '' }, otherKey = 0; const kid = keyId();
  const bad = (seq, what) => ({ ok: false, entries: prev.seq, problem: { seq, what }, otherKey });
  for await (const d of col().find({}).sort({ seq: 1 })) {
    if (d.seq !== prev.seq + 1) return bad(prev.seq + 1, d.seq > prev.seq ? 'An entry is missing' : 'An entry appears twice');
    if (d.prevHash !== prev.hash) return bad(d.seq, 'The entry does not follow the one before it');
    if (d.keyId !== kid) otherKey++;
    else if (sealOf(d) !== d.hash) return bad(d.seq, 'The entry was changed');
    prev = { seq: d.seq, hash: d.hash };
  }
  const head = await db.col('meta').findOne({ _id: 'auditHead' });
  if (head && head.seq > prev.seq) return bad(prev.seq + 1, 'The newest entries are missing');
  if (head && head.seq === prev.seq && head.seq > 0 && head.hash !== prev.hash) return bad(prev.seq, 'The newest entry was replaced');
  return { ok: true, entries: prev.seq, problem: null, otherKey };
}

module.exports = { ACTIONS, OUTCOMES, SYSTEM, actorOf, entry, record, change, insert, recover, viewed, denied, list, each, verify, cleanMeta, canonical };
