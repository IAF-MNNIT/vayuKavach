// User management for the portal. Every function here is called only behind the matching permission (adminApi.js)
// and writes its own activity log entry together with the change.
//
// User accounts that belong to an administrator are protected: what happens to them here would also change who can
// sign in to the portal. They cannot be deactivated or removed until the administrator role is taken away, and
// only the Supreme Admin can change their details or number. The Supreme Admin's number comes from the server settings.
const users = require('../users');
const sessions = require('../sessions');
const mobiles = require('../mobile');
const { cleanProfile } = require('../profile');
const admins = require('./admins');
const audit = require('./audit');
const P = require('./permissions');
const { fail, withLock } = require('../http');

const ID_RE = /^USR-[A-Za-z0-9_-]{6,40}$/;
const target = u => ({ type: 'user', id: u.id, label: `${u.name || 'Unnamed'} (${u.mobile || 'no number'})` });
const now = () => new Date().toISOString();

async function find(id) {
  const u = ID_RE.test(id) ? await users.fresh(id) : null;
  if (!u) throw fail(404, 'NOT_FOUND', 'No such user');
  return u;
}
async function existing(id) {
  const u = await find(id);
  if (u.status === 'removed') throw fail(409, 'USER_REMOVED', 'This user was removed');
  return u;
}
async function notAnAdmin(u) {
  if (admins.current(await admins.byUser(u.id))) throw fail(409, 'USER_IS_ADMIN', 'This person is an administrator. Remove the administrator role first.');
}
const reason = v => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, 200) : '') || null;
const taken = e => { if (e && e.code === 11000) throw fail(409, 'MOBILE_TAKEN', 'Another account already uses this mobile number'); throw e; };

async function detail(id) {
  const u = await find(id), a = await admins.byUser(u.id);
  return Object.assign(users.adminView(u), { adminRole: admins.current(a) ? a.role : null });
}

async function create(ctx, body) {
  const p = cleanProfile(body, false), mobile = mobiles.normalise(body.mobile);
  const errors = (mobile ? [] : [mobiles.MESSAGE]).concat(p.errors);
  if (errors.length) throw fail(400, 'INVALID', errors[0], { errors });
  const u = await users.insert(p.value, { mobile, registeredVia: 'admin', verified: false }, x => audit.entry(ctx, 'user.create', target(x), { unit: x.unit, command: x.command }));
  if (!u) throw fail(409, 'MOBILE_TAKEN', 'Another account already uses this mobile number');
  return detail(u.id);
}

// personal details and, separately logged, the mobile number
const edit = (ctx, me, id, body) => withLock('user|' + id, async () => {
  let u = await existing(id);
  const a = await admins.byUser(u.id);
  const p = cleanProfile(body, true);
  if (p.errors.length) throw fail(400, 'INVALID', p.errors[0], { errors: p.errors });
  const mobile = body.mobile === undefined ? undefined : mobiles.normalise(body.mobile);
  if (mobile === null) throw fail(400, 'BAD_MOBILE', mobiles.MESSAGE);
  if (admins.current(a)) {
    if (me.admin.role !== P.SUPREME) throw fail(403, 'USER_IS_ADMIN', 'This person is an administrator: only the Supreme Admin can change these details');
    if (a.role === P.SUPREME && mobile !== undefined && mobile !== u.mobile) throw fail(403, 'SUPREME_PROTECTED', "The Supreme Admin's number is set on the server (SUPREME_ADMIN_MOBILE_NUMBER)");
  }
  const changed = Object.keys(p.value).filter(k => p.value[k] !== u[k]);
  if (changed.length) {
    u = await users.change(u.id, { set: Object.fromEntries(changed.map(k => [k, p.value[k]])) }, audit.entry(ctx, 'user.edit', target(u), { changes: changed.map(k => ({ field: k, from: u[k] || null, to: p.value[k] })) }), { status: { $ne: 'removed' } });
  }
  if (u && mobile && mobile !== u.mobile) {
    // another number is another phone: it must prove itself with its own one-time password
    const entry = audit.entry(ctx, 'user.mobile', target(u), { from: u.mobile || null, to: mobile });
    u = await users.change(u.id, { set: { mobile, mobileVerifiedAt: null } }, entry, { status: { $ne: 'removed' } }).catch(taken);
    await sessions.endAllOfUser(id);
  }
  return detail(id);
});

const setStatus = (ctx, id, active, why) => withLock('user|' + id, async () => {
  const u = await existing(id), status = active ? 'active' : 'inactive';
  if (u.status === status) return detail(id);
  await notAnAdmin(u);
  await users.change(id, { set: { status, statusReason: active ? null : reason(why), statusChangedAt: now() } }, audit.entry(ctx, active ? 'user.activate' : 'user.deactivate', target(u), active ? {} : { reason: reason(why) }), { status: u.status });
  if (!active) await sessions.endAllOfUser(id);
  return detail(id);
});

// the account stays in the database as "removed" (the log refers to it), but can no longer be used, and its number
// is free for a new registration
const remove = (ctx, id, why) => withLock('user|' + id, async () => {
  const u = await existing(id);
  await notAnAdmin(u);
  await users.change(id, { set: { status: 'removed', statusReason: reason(why), statusChangedAt: now(), formerMobile: u.mobile || null }, unset: ['mobile'] }, audit.entry(ctx, 'user.remove', target(u), { reason: reason(why) }), { status: u.status });
  await sessions.endAllOfUser(id);
});

const EXPORT = [
  ['Name', u => u.name], ['Rank', u => u.rank], ['Service number', u => u.serviceNo], ['Unit', u => u.unit], ['Command', u => u.command],
  ['Mobile number', u => (u.mobile ? u.mobile.slice(3) : '')], ['Status', u => u.status], ['Registered through', u => u.registeredVia],
  ['Registered on', u => String(u.createdAt || '').slice(0, 10)], ['Last sign-in', u => u.lastLoginOn || ''], ['User ID', u => u.id],
];

module.exports = { detail, create, edit, setStatus, remove, target, EXPORT };
