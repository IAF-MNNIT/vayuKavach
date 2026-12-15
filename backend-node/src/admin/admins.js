// Administrators of the portal (`admins`). Each one belongs to a registered user account, which holds the name and
// the mobile number; the administrator account adds the role, the password and the permissions.
//
//   { id: 'ADM-…', userId, role: supreme | sub, status: active | inactive | removed, permissions: […],
//     passwordHash, mustChangePassword, passwordChangedAt, failedLogins, lockedUntil, lastLoginAt,
//     createdAt, createdBy: <admin id> | null, updatedAt, auditOutbox }
//
//  - one document per user, for ever: a removed administrator who is appointed again keeps the same id, so the
//    activity log stays readable (unique index on userId)
//  - at most one Supreme Admin (partial unique index on role "supreme"), and only the number in
//    SUPREME_ADMIN_MOBILE_NUMBER can be it
//  - all changes to administrators run one after another and check the rights of the acting administrator again
//    on fresh data, so a permission taken away a moment ago can no longer be used
const crypto = require('crypto');
const cfg = require('../config');
const db = require('../db');
const auth = require('../auth');
const users = require('../users');
const sessions = require('../sessions');
const mobiles = require('../mobile');
const audit = require('./audit');
const P = require('./permissions');
const { fail, withLock } = require('../http');

const MAX_WRONG = 5, LOCK_MINUTES = 15;
const ID_RE = /^ADM-[A-Za-z0-9_-]{12}$/;
const col = () => db.col('admins');
const cache = db.cached(async id => db.strip(await col().findOne({ id })));
const remember = d => { const a = db.strip(d); if (a) cache.put(a.id, a); return a; };
const now = () => new Date().toISOString();

const byId = id => cache.get(id);
const fresh = async id => remember(typeof id === 'string' ? await col().findOne({ id }) : null);
const byUser = async userId => remember(await col().findOne({ userId }));
const current = a => !!a && a.status !== 'removed';
// the account a mobile number signs in to: { user, admin } or null
async function byMobile(mobile) {
  const user = await users.byMobile(mobile);
  const admin = user ? await byUser(user.id) : null;
  return current(admin) ? { user, admin } : null;
}
const exclusive = fn => withLock('admins', fn);
const target = (admin, user) => ({ type: 'admin', id: admin.id, label: user ? `${user.name || 'Unnamed'} (${user.mobile || 'no number'})` : admin.id });
const passwordWords = user => String(user.name || '').split(/\s+/).concat(user.mobile ? user.mobile.slice(3) : [], user.serviceNo || []);

// the acting administrator, read again from the database; throws if the right is gone
async function actorFor(ctx, permission) {
  const a = await fresh(ctx.actor.adminId);
  if (!a || a.status !== 'active' || !P.held(a).has(permission)) throw fail(403, 'FORBIDDEN', 'You do not have permission to do this', { permission });
  return a;
}
// the administrator to change, and the checks every change shares
async function subject(ctx, permission, id) {
  const actor = await actorFor(ctx, permission);
  const t = ID_RE.test(id) ? await fresh(id) : null;
  if (!current(t)) throw fail(404, 'NOT_FOUND', 'No such administrator');
  P.checkTarget(actor, t);
  return { actor, t, user: await users.byId(t.userId) };
}
async function save(t, update, entry) {
  const doc = remember(await audit.change('admins', { id: t.id, role: P.SUB, status: { $ne: 'removed' } }, Object.assign({}, update, { $set: Object.assign({}, update.$set, { updatedAt: now() }) }), entry));
  if (!doc) throw fail(409, 'CHANGED', 'This administrator was changed meanwhile. Load the page again.');
  return doc;
}

// ---------- reading ----------
function view(a, user, names) {
  const locked = a.lockedUntil && Date.parse(a.lockedUntil) > Date.now() ? a.lockedUntil : null;
  const creator = a.createdBy && names ? names.get(a.createdBy) : null;
  return {
    id: a.id, userId: a.userId, role: a.role, status: a.status, name: user ? user.name : '', rank: user ? user.rank : '', unit: user ? user.unit : '', mobile: user ? user.mobile || null : null,
    permissions: [...P.held(a)], mustChangePassword: !!a.mustChangePassword, hasPassword: !!a.passwordHash, lockedUntil: locked,
    lastLoginAt: a.lastLoginAt || null, createdAt: a.createdAt, createdBy: a.createdBy ? { id: a.createdBy, name: creator || null } : null,
  };
}
async function list() {
  const all = (await col().find({}).sort({ createdAt: 1 }).toArray()).map(db.strip);
  const people = new Map((await db.col('users').find({ id: { $in: all.map(a => a.userId) } }).toArray()).map(u => [u.id, u]));
  const names = new Map(all.map(a => [a.id, (people.get(a.userId) || {}).name || a.id]));
  return all.filter(current).map(a => view(a, people.get(a.userId), names));
}
async function get(id) {
  const a = ID_RE.test(id) ? await fresh(id) : null;
  if (!current(a)) throw fail(404, 'NOT_FOUND', 'No such administrator');
  const maker = a.createdBy ? await byId(a.createdBy) : null, makerUser = maker ? await users.byId(maker.userId) : null;
  return view(a, await users.byId(a.userId), new Map(makerUser ? [[a.createdBy, makerUser.name]] : []));
}
async function counts() {
  const rows = await col().aggregate([{ $match: { status: { $ne: 'removed' } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]).toArray();
  const c = { total: 0, active: 0, inactive: 0 };
  rows.forEach(r => { if (r._id in c) c[r._id] = r.n; c.total += r.n; });
  return c;
}

// ---------- changes made in the portal ----------
// the registered user with this number, for the "create administrator" form
async function candidate(mobileText) {
  const mobile = mobiles.normalise(mobileText);
  if (!mobile) throw fail(400, 'BAD_MOBILE', mobiles.MESSAGE);
  const user = await users.byMobile(mobile);
  if (!user) throw fail(404, 'USER_NOT_FOUND', 'No registered user has this mobile number. The person must first sign in to the Vayu Kavach app, or be added under Users.');
  if (user.status !== 'active') throw fail(409, 'USER_INACTIVE', 'This user account is deactivated. Activate it first.');
  const admin = await byUser(user.id);
  if (current(admin)) throw fail(409, 'ALREADY_ADMIN', 'This person is already an administrator.');
  return { user, admin };
}
const create = (ctx, body) => exclusive(async () => {
  const actor = await actorFor(ctx, 'admins.create');
  const { user, admin: former } = await candidate(body.mobile);
  const permissions = P.parse(body.permissions);
  P.checkGrant(actor, [], permissions);
  const weak = auth.checkPassword(body.password, passwordWords(user));
  if (weak) throw fail(400, 'WEAK_PASSWORD', weak);
  const at = now();
  const set = { role: P.SUB, status: 'active', permissions, passwordHash: await auth.hashPassword(body.password), mustChangePassword: true, passwordChangedAt: at, failedLogins: 0, lockedUntil: null, lastLoginAt: null, createdAt: at, createdBy: actor.id, updatedAt: at };
  if (former) { // appointed before: the same administrator id comes back
    const entry = audit.entry(ctx, 'admin.create', target(former, user), { permissions, reappointed: true });
    const doc = remember(await audit.change('admins', { id: former.id, status: 'removed' }, { $set: set }, entry));
    if (!doc) throw fail(409, 'CHANGED', 'This administrator was changed meanwhile. Load the page again.');
    return get(doc.id);
  }
  const a = Object.assign({ id: 'ADM-' + crypto.randomBytes(9).toString('base64url'), userId: user.id }, set);
  try { await audit.insert('admins', a, audit.entry(ctx, 'admin.create', target(a, user), { permissions })); }
  catch (e) { if (e && e.code === 11000) throw fail(409, 'ALREADY_ADMIN', 'This person is already an administrator.'); throw e; }
  return get(a.id);
});
const setPermissions = (ctx, id, list) => exclusive(async () => {
  const { actor, t, user } = await subject(ctx, 'admins.permissions', id);
  const before = t.permissions || [], after = P.parse(list);
  const { added, removed } = P.checkGrant(actor, before, after);
  if (added.length || removed.length) await save(t, { $set: { permissions: after } }, audit.entry(ctx, 'admin.permissions', target(t, user), { added, removed, now: after }));
  return get(t.id);
});
const setStatus = (ctx, id, active) => exclusive(async () => {
  const { t, user } = await subject(ctx, 'admins.status', id);
  const status = active ? 'active' : 'inactive';
  if (t.status !== status) {
    await save(t, { $set: { status, failedLogins: 0, lockedUntil: null } }, audit.entry(ctx, active ? 'admin.activate' : 'admin.deactivate', target(t, user)));
    if (!active) await sessions.endAllOfAdmin(t.id);
  }
  return get(t.id);
});
// a new initial password: the administrator must choose their own at the next sign-in, and is signed out now
const setPassword = (ctx, id, password) => exclusive(async () => {
  const { t, user } = await subject(ctx, 'admins.password', id);
  const weak = auth.checkPassword(password, user ? passwordWords(user) : []);
  if (weak) throw fail(400, 'WEAK_PASSWORD', weak);
  await save(t, { $set: { passwordHash: await auth.hashPassword(password), mustChangePassword: true, passwordChangedAt: now(), failedLogins: 0, lockedUntil: null } }, audit.entry(ctx, 'admin.password', target(t, user)));
  await sessions.endAllOfAdmin(t.id);
  return get(t.id);
});
const remove = (ctx, id) => exclusive(async () => {
  const { t, user } = await subject(ctx, 'admins.remove', id);
  await save(t, { $set: { status: 'removed', permissions: [], passwordHash: null } }, audit.entry(ctx, 'admin.remove', target(t, user), { permissions: t.permissions || [] }));
  await sessions.endAllOfAdmin(t.id);
});

// ---------- the administrator's own password ----------
async function changeOwnPassword(ctx, admin, user, next) {
  const weak = auth.checkPassword(next, passwordWords(user));
  if (weak) throw fail(400, 'WEAK_PASSWORD', weak);
  if (await auth.verifyPassword(next, admin.passwordHash)) throw fail(400, 'SAME_PASSWORD', 'Choose a password different from the current one');
  const doc = await audit.change('admins', { id: admin.id, status: 'active' }, { $set: { passwordHash: await auth.hashPassword(next), mustChangePassword: false, passwordChangedAt: now(), updatedAt: now() } }, audit.entry(ctx, 'auth.password_changed', target(admin, user)));
  if (!doc) throw fail(403, 'ADMIN_INACTIVE', 'This administrator account is deactivated.');
  await sessions.endAllOfAdmin(admin.id);
  return remember(doc);
}
// counts a wrong password; after MAX_WRONG in a row the account is locked for LOCK_MINUTES. Returns the tries left.
async function wrongPassword(admin) {
  const a = remember(await col().findOneAndUpdate({ id: admin.id }, { $inc: { failedLogins: 1 } }, { returnDocument: 'after' }));
  if (!a || a.failedLogins < MAX_WRONG) return a ? MAX_WRONG - a.failedLogins : 0;
  remember(await col().findOneAndUpdate({ id: admin.id }, { $set: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() } }, { returnDocument: 'after' }));
  return 0;
}
const signedIn = async admin => remember(await col().findOneAndUpdate({ id: admin.id }, { $set: { failedLogins: 0, lockedUntil: null, lastLoginAt: now() } }, { returnDocument: 'after' }));

// ---------- the Supreme Admin ----------
// Called at every start. The number comes from the server settings only; nothing a client sends can create or
// change the Supreme Admin. The account starts without a password: `npm run supreme-admin` on the server issues a
// one-time password.
const supreme = async () => remember(await col().findOne({ role: P.SUPREME }));
const isConfigured = user => !!user && !!cfg.SUPREME_ADMIN_MOBILE && user.mobile === cfg.SUPREME_ADMIN_MOBILE;
const ensureSupreme = () => exclusive(async () => {
  const have = await supreme(), haveUser = have ? await users.fresh(have.userId) : null;
  if (!cfg.SUPREME_ADMIN_MOBILE) return { state: 'unset', admin: have, user: haveUser };
  if (have) return { state: isConfigured(haveUser) ? 'ok' : 'mismatch', admin: have, user: haveUser };
  const system = { actor: audit.SYSTEM };
  let user = await users.byMobile(cfg.SUPREME_ADMIN_MOBILE);
  // not registered in the app yet: the account is made here, and the details can be filled in later
  if (!user) user = await users.insert({ name: 'Supreme Admin', rank: '', serviceNo: '', unit: '', command: '' }, { mobile: cfg.SUPREME_ADMIN_MOBILE, registeredVia: 'supreme', verified: false }, u => audit.entry(system, 'user.create', { type: 'user', id: u.id, label: u.name }, { via: 'server settings' }));
  else if (user.status !== 'active') user = await users.change(user.id, { set: { status: 'active', statusReason: null, statusChangedAt: now() } }, audit.entry(system, 'user.activate', { type: 'user', id: user.id, label: user.name }, { via: 'server settings' }));
  const at = now();
  const set = { role: P.SUPREME, status: 'active', permissions: [], passwordHash: null, mustChangePassword: true, passwordChangedAt: null, failedLogins: 0, lockedUntil: null, lastLoginAt: null, createdAt: at, createdBy: null, updatedAt: at };
  const was = await byUser(user.id);
  const id = was ? was.id : 'ADM-' + crypto.randomBytes(9).toString('base64url');
  const entry = audit.entry(system, 'supreme.provision', { type: 'admin', id, label: `${user.name} (${user.mobile})` });
  const admin = was ? remember(await audit.change('admins', { id }, { $set: set }, entry)) : (await audit.insert('admins', Object.assign({ id, userId: user.id }, set), entry), await fresh(id));
  await sessions.endAllOfAdmin(id);
  return { state: 'created', admin, user };
});
// server command only (src/supremeAdmin.js): a new one-time password for the Supreme Admin
async function issueSupremePassword() {
  const admin = await supreme(), user = admin ? await users.fresh(admin.userId) : null;
  if (!admin || !isConfigured(user)) throw new Error('There is no Supreme Admin with the configured number');
  const password = auth.oneTimePassword();
  await audit.change('admins', { id: admin.id, role: P.SUPREME }, { $set: { status: 'active', passwordHash: await auth.hashPassword(password), mustChangePassword: true, passwordChangedAt: now(), failedLogins: 0, lockedUntil: null, updatedAt: now() } }, audit.entry({ actor: audit.SYSTEM }, 'supreme.password', target(admin, user)));
  await sessions.endAllOfAdmin(admin.id);
  return { admin, user, password };
}
// server command only: SUPREME_ADMIN_MOBILE_NUMBER was changed. The former Supreme Admin loses the role and all
// access to the portal; their user account stays. ensureSupreme() then sets up the new number.
async function retireSupreme() {
  const admin = await supreme(), user = admin ? await users.fresh(admin.userId) : null;
  if (!admin || isConfigured(user)) return null;
  await audit.change('admins', { id: admin.id, role: P.SUPREME }, { $set: { role: P.SUB, status: 'removed', permissions: [], passwordHash: null, updatedAt: now() } }, audit.entry({ actor: audit.SYSTEM }, 'supreme.transfer', target(admin, user)));
  cache.drop(admin.id);
  await sessions.endAllOfAdmin(admin.id);
  return { admin, user };
}

module.exports = {
  byId, byUser, byMobile, fresh, current, view, list, get, counts, candidate, create, setPermissions, setStatus, setPassword, remove,
  changeOwnPassword, wrongPassword, signedIn, supreme, isConfigured, ensureSupreme, issueSupremePassword, retireSupreme, MAX_WRONG, LOCK_MINUTES,
};
