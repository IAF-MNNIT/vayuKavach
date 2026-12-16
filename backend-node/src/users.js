// User accounts in the MongoDB `users` collection, identified by mobile number. Kept apart from the survey and
// report records: accounts are never synced to devices and survive `npm run reset-data`.
// Records are NOT linked to accounts: nothing here is ever written into a survey or report.
//
//   { id: 'USR-…', mobile: '+91…' | absent, mobileVerifiedAt, status: active | inactive | removed,
//     name, rank, serviceNo, unit, command, registeredVia: app | admin | legacy | supreme,
//     lastLoginOn: 'YYYY-MM-DD', createdAt, updatedAt, legacy: {…} | absent, auditOutbox }
//
//  - mobile is unique (partial unique index). Accounts from version 1 have none until an administrator enters it;
//    their old sign-in fields are kept under `legacy` so the upgrade can be undone (migration 002).
//  - Removing a user keeps the document with status "removed" and frees the number (formerMobile remembers it).
//  - lastLoginOn is a date on purpose, never a time: an exact time could be compared with the moment an anonymous
//    mental-health response arrived.
const crypto = require('crypto');
const db = require('./db');
const audit = require('./admin/audit');

const col = () => db.col('users');
const cache = db.cached(async id => db.strip(await col().findOne({ id })));
const remember = u => { const s = db.strip(u); if (s) cache.put(s.id, s); return s; };
const newId = () => 'USR-' + crypto.randomBytes(9).toString('base64url');
const byId = id => cache.get(id);
const byMobile = async mobile => (mobile ? remember(await col().findOne({ mobile })) : null);
// straight from the database, for decisions that must not rest on a cached copy
const fresh = async id => remember(await col().findOne({ id }));

// a new account; `entry` is the activity log entry when an administrator adds it.
// false when the mobile number is already taken (unique index, so two simultaneous requests cannot both win)
async function insert(profile, { mobile, registeredVia, verified }, entry) {
  const now = new Date().toISOString();
  const u = Object.assign({ id: newId(), mobile, mobileVerifiedAt: verified ? now : null, status: 'active', registeredVia, lastLoginOn: null, createdAt: now, updatedAt: now }, profile);
  try { if (entry) await audit.insert('users', u, entry(u)); else await col().insertOne(Object.assign({ auditOutbox: [] }, u)); }
  catch (e) { if (e && e.code === 11000) return null; throw e; }
  return remember(u);
}
// change one account (and write its log entry with it); `guard` adds conditions the document must still meet.
// Returns the account after the change, or null if it no longer matches; throws code 11000 if the number is taken.
async function change(id, { set = {}, unset = [] }, entry, guard) {
  const update = { $set: Object.assign({}, set, { updatedAt: new Date().toISOString() }) };
  if (unset.length) update.$unset = Object.fromEntries(unset.map(k => [k, '']));
  const filter = Object.assign({ id }, guard);
  const doc = entry ? await audit.change('users', filter, update, entry) : await col().findOneAndUpdate(filter, update, { returnDocument: 'after' });
  if (!doc) cache.drop(id);
  return remember(doc);
}
// after a successful one-time password: the number is proven, and the day of the sign-in is noted
async function signedIn(u) {
  const day = new Date().toISOString().slice(0, 10);
  const set = {};
  if (u.lastLoginOn !== day) set.lastLoginOn = day;
  if (!u.mobileVerifiedAt) set.mobileVerifiedAt = day;
  return Object.keys(set).length ? await change(u.id, { set }) || u : u;
}

async function counts() {
  const rows = await col().aggregate([{ $group: { _id: { status: '$status', mobile: { $eq: [{ $type: '$mobile' }, 'string'] } }, n: { $sum: 1 } } }]).toArray();
  const c = { total: 0, active: 0, inactive: 0, removed: 0, withoutMobile: 0 };
  for (const r of rows) {
    if (r._id.status in c) c[r._id.status] += r.n;
    if (r._id.status !== 'removed') { c.total += r.n; if (!r._id.mobile) c.withoutMobile += r.n; }
  }
  return c;
}

// ---------- for the portal's user list ----------
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SORTS = { name: { name: 1, id: 1 }, newest: { createdAt: -1, id: 1 }, unit: { unit: 1, name: 1, id: 1 }, lastLogin: { lastLoginOn: -1, name: 1, id: 1 } };
function query({ search, status, command }) {
  const q = {};
  if (status === 'nomobile') { q.status = { $ne: 'removed' }; q.mobile = { $exists: false }; }
  else q.status = status || { $ne: 'removed' };
  if (command) q.command = command;
  if (search) {
    const re = { $regex: esc(search), $options: 'i' };
    q.$or = ['name', 'rank', 'serviceNo', 'unit', 'id'].map(k => ({ [k]: re }));
    const digits = search.replace(/[\s()+-]/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
    if (/^\d{3,10}$/.test(digits)) q.$or.push({ mobile: { $regex: digits } }, { formerMobile: { $regex: digits } });
  }
  return q;
}
async function list(filter, page, pageSize) {
  const q = query(filter);
  const [total, docs] = await Promise.all([
    col().countDocuments(q),
    col().find(q).collation({ locale: 'en', strength: 2 }).sort(SORTS[filter.sort] || SORTS.name).skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  return { total, items: docs.map(db.strip) };
}
async function* each(filter) { for await (const d of col().find(query(filter)).sort({ createdAt: 1 })) yield db.strip(d); }

// ---------- what others may see ----------
// the account as the app sees its own
function appView(u) {
  if (!u) return null;
  return { id: u.id, mobile: u.mobile, name: u.name, rank: u.rank, serviceNo: u.serviceNo, unit: u.unit, command: u.command, createdAt: u.createdAt };
}
// the account as an administrator with permission sees it (never the fields kept from version 1 or the outbox)
function adminView(u) {
  return {
    id: u.id, mobile: u.mobile || null, formerMobile: u.formerMobile || null, mobileVerified: !!u.mobileVerifiedAt, status: u.status, statusReason: u.statusReason || null, statusChangedAt: u.statusChangedAt || null,
    name: u.name, rank: u.rank, serviceNo: u.serviceNo, unit: u.unit, command: u.command,
    registeredVia: u.registeredVia, formerEmail: (u.legacy && u.legacy.email) || null, lastLoginOn: u.lastLoginOn || null, createdAt: u.createdAt, updatedAt: u.updatedAt,
  };
}

module.exports = { byId, byMobile, fresh, insert, change, signedIn, counts, list, each, SORTS, appView, adminView, newId };
