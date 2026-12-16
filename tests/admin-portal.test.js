// The admin API behind the vayuKavachAdmin portal: signing in, permissions on every route, managing administrators
// and users, the activity log, statistics, records, exports and settings. Starts its own servers on throwaway
// databases (see _server.js). The statistics part needs Java and the built engine.
// usage: node tests/admin-portal.test.js
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { ok, section, start, run, envFor, call, Portal, supreme, suite, sleep, ROOT, SUPREME } = require('./_server');
const { MAKERS, JPEG, photo } = require('./_records');
const P = require(path.join(ROOT, 'src', 'admin', 'permissions.js'));

const person = { name: 'Asha Verma', rank: 'Corporal', serviceNo: '912345-K', unit: '25 Wing', command: 'CAC' };
let n = 40000000; const number = () => '96' + String(++n);
const FIRST = 'Assigned-Pass-11', OWN = 'Their-Own-Pass-22', ROOT_PW = 'Monsoon-River-42';
const secrets = new Set([FIRST, OWN, ROOT_PW]); // none of these may ever show up in the log
// a permission with everything it needs, and everything that is left when a permission (and what depends on it) is taken away
const needs = p => { const set = new Set([p]); for (const x of set) (P.DEFS.get(x).needs || []).forEach(y => set.add(y)); return P.ALL.filter(x => set.has(x)); };
const without = p => {
  const gone = new Set([p]);
  for (let again = true; again;) { again = false; for (const x of P.ALL) if (!gone.has(x) && (P.DEFS.get(x).needs || []).some(y => gone.has(y))) { gone.add(x); again = true; } }
  return P.ALL.filter(x => !gone.has(x));
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const json = x => JSON.parse(x.out.slice(x.out.search(/[[{]/)));

suite('Admin portal tests', async () => {
  let S = await start(), r;
  const A = await supreme(S, ROOT_PW), root = A.me, portals = [A];
  const db = name => S.db.collection(name);
  const anyone = (m, p, b, h) => call(m, S.admin + p, b, Object.assign({ 'X-API-Key': undefined }, h));
  const app = (m, p, b, h) => call(m, S.base + p, b, h);
  const last = filter => db('adminAudit').find(filter).sort({ seq: -1 }).limit(1).next();
  async function appSignIn(mobile) { const c = await app('POST', '/api/auth/otp/request', { mobile }); return app('POST', '/api/auth/otp/verify', { mobile, challengeId: c.json.challengeId, code: '123456' }); }
  async function addUser(extra) {
    const mobile = number(), x = await A.post('/users', Object.assign({}, person, { mobile }, extra));
    if (x.status !== 201) throw new Error('user: ' + x.text);
    return Object.assign(x.json, { number: mobile });
  }
  // a new Sub-Admin with these permissions, signed in with a password of their own
  async function addAdmin(permissions) {
    const u = await addUser(), x = await A.post('/admins', { mobile: u.number, password: FIRST, permissions });
    if (x.status !== 201) throw new Error('admin: ' + x.text);
    const p = new Portal(S), s = await p.signIn(u.number, FIRST, OWN);
    if (s.json.stage !== 'full') throw new Error('sign-in: ' + s.text);
    portals.push(p);
    return Object.assign(p, { id: x.json.id, user: u, number: u.number });
  }
  const grant = async (p, permissions) => { const x = await A.req('PUT', `/admins/${p.id}/permissions`, { permissions }); if (x.status !== 200) throw new Error('grant: ' + x.text); };

  // ------------------------------------------------------------------ signing in
  section('signing in: number, code and password, all three');
  r = await anyone('GET', '/auth/config');
  ok(r.status === 200 && r.json.otp.digits === 6 && r.json.otp.testMode === true && !/123456/.test(r.text), 'the sign-in page can ask what it needs', r.text);
  const u1 = await addUser(), made = await A.post('/admins', { mobile: u1.number, password: FIRST, permissions: ['users.view'] });
  ok(made.status === 201 && made.json.role === 'sub' && made.json.mustChangePassword === true && made.json.createdBy.id === root.id, 'the Supreme Admin creates a Sub-Admin', made.text);
  ok(!made.text.includes(FIRST) && !/scrypt|passwordHash/.test(made.text), 'no password in the answer', made.text);
  const p1 = new Portal(S);
  r = await p1.post('/auth/password', { password: FIRST }); ok(r.status === 401, 'a password alone opens nothing', r.text);
  r = await p1.code(u1.number, '000000'); ok(r.status === 400 && r.json.code === 'OTP_INCORRECT' && !r.cookie, 'a wrong code opens nothing', r.text);
  await sleep(1100);
  r = await p1.code(u1.number); const c1 = p1.cookie;
  ok(r.status === 200 && r.json.stage === 'password' && r.json.admin === null && !r.text.includes(person.name), 'the code leads to the password step and shows nothing yet', r.text);
  ok(/^vk_admin=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=300$/.test(r.cookie), 'the cookie cannot be read by scripts or sent from other sites', r.cookie);
  for (const x of ['/auth/session', '/users', '/dashboard', '/permissions']) { r = await p1.get(x); ok(r.status === 401, 'before the password, no access to ' + x, r.text); }
  r = await p1.post('/auth/password', { password: 'Wrong-Password-1' }); ok(r.status === 401 && r.json.code === 'WRONG_PASSWORD' && r.json.attemptsLeft === 4, 'a wrong password is refused', r.text);
  for (const bad of [undefined, 5, [FIRST]]) { r = await p1.post('/auth/password', { password: bad }); ok(r.status === 401, 'not a text: ' + JSON.stringify(bad), r.text); }
  r = await p1.post('/auth/password', { password: { $ne: '' } }); ok(r.status === 429 && r.json.code === 'ADMIN_LOCKED', 'the fifth wrong password locks the account', r.text);
  r = await p1.post('/auth/password', { password: FIRST }); ok(r.status === 401 && r.json.code === 'AUTH_REQUIRED', 'and ends the attempt', r.text);
  await sleep(1100);
  r = await p1.signIn(u1.number, FIRST); ok(r.status === 429 && r.json.code === 'ADMIN_LOCKED' && r.json.retryAfterSeconds > 800, 'for 15 minutes even the right password is refused', r.text);
  ok((await last({ action: 'auth.locked' })).actor.adminId === made.json.id, 'the lock is in the activity log');
  await db('admins').updateOne({ id: made.json.id }, { $set: { lockedUntil: new Date(Date.now() - 1000).toISOString() } });
  r = await p1.post('/auth/password', { password: FIRST }); ok(r.status === 200 && r.json.stage === 'change', 'when the time is over the password works', r.text);
  ok(p1.cookie !== c1 && /Max-Age=3600/.test(r.cookie), 'with a new cookie value for the next step', r.cookie);
  { const old = new Portal(S); old.cookie = c1; ok((await old.get('/auth/session')).status === 401, 'the earlier cookie is worthless'); }
  r = await p1.get('/users'); ok(r.status === 403 && r.json.code === 'PASSWORD_CHANGE_REQUIRED', 'an assigned password must be changed before anything else', r.text);
  for (const weak of ['short1', 'onlyletters-here', '123456789012', 'aaaaaaaaaaa1', 'Password12345', 'Asha-is-great-1', 'number-' + u1.number, 'x1'.repeat(70), null, 12345678901234]) {
    r = await p1.post('/auth/change-password', { next: weak }); ok(r.status === 400 && r.json.code === 'WEAK_PASSWORD', 'weak password refused: ' + String(weak).slice(0, 20), r.text);
  }
  r = await p1.post('/auth/change-password', { next: FIRST }); ok(r.status === 400 && r.json.code === 'SAME_PASSWORD', 'the assigned password cannot be kept', r.text);
  const c2 = p1.cookie;
  r = await p1.post('/auth/change-password', { next: OWN }); ok(r.status === 200 && r.json.stage === 'full' && r.json.admin.permissions.join() === 'users.view' && p1.cookie !== c2, 'with a password of their own they are signed in', r.text);
  ok((await p1.get('/users')).status === 200 && (await p1.get('/stats/road')).status === 403, 'and can do what they were allowed to, no more');
  r = await p1.post('/auth/change-password', { current: 'Wrong-Password-1', next: 'Another-Pass-33' }); ok(r.status === 400 && r.json.code === 'WRONG_PASSWORD', 'changing it later needs the current password', r.text);
  {
    const other = new Portal(S); await sleep(1100); await other.signIn(u1.number, OWN);
    ok((await other.get('/auth/session')).status === 200 && (await p1.get('/auth/session')).status === 200, 'two browsers can be signed in');
    r = await p1.post('/auth/change-password', { current: OWN, next: 'Another-Pass-33' }); secrets.add('Another-Pass-33');
    ok(r.status === 200 && (await p1.get('/auth/session')).status === 200 && (await other.get('/auth/session')).status === 401, 'a new password signs out every other browser', r.text);
    const cookie = p1.cookie;
    r = await anyone('POST', '/auth/logout', {}, { Cookie: cookie }); ok(r.status === 403 && r.json.code === 'CSRF', 'signing out needs the CSRF token too', r.text);
    r = await p1.post('/auth/logout'); ok(r.status === 200 && /^vk_admin=; .*Max-Age=0/.test(r.cookie), 'signing out clears the cookie', r.cookie);
    r = await anyone('GET', '/auth/session', undefined, { Cookie: cookie }); ok(r.status === 401, 'and ends the session on the server', r.text);
  }

  section('who cannot sign in to the portal');
  const plain = await addUser();
  {
    const a = await new Portal(S).post('/auth/otp/request', { mobile: plain.number }), b = await new Portal(S).post('/auth/otp/request', { mobile: number() });
    ok(a.status === 200 && b.status === 200 && a.json.message === b.json.message && Object.keys(a.json).join() === Object.keys(b.json).join(), 'users and strangers get the same first answer', a.text);
    r = await new Portal(S).post('/auth/otp/verify', { mobile: plain.number, challengeId: a.json.challengeId, code: '123456' }); ok(r.status === 400 && !r.cookie, 'no code works for a normal user', r.text);
    const s = await appSignIn(plain.number); ok(s.status === 200 && s.json.token, 'the same person can use the app', s.text);
    for (const h of [{ Authorization: 'Bearer ' + s.json.token }, { Cookie: 'vk_admin=' + s.json.token }, { Cookie: '__Host-vk_admin=' + s.json.token }, { 'X-Admin-Token': s.json.token }]) { r = await anyone('GET', '/users', undefined, h); ok(r.status === 401, 'an app session opens nothing in the portal: ' + Object.keys(h)[0], r.text); }
    for (const x of ['/api/admin/users', '/api/admin/dashboard', '/api/admin/auth/session', '/api/export/surveys.csv']) { r = await app('GET', x, undefined, { Authorization: 'Bearer ' + s.json.token }); ok(r.status === 404, 'the phone port has no admin routes: ' + x, r.text); }
  }
  for (const c of ['vk_admin=', 'vk_admin=x', 'vk_admin=' + 'A'.repeat(43), 'vk_admin=' + crypto.randomBytes(32).toString('base64url'), 'vk_admin[$ne]=x']) { r = await anyone('GET', '/auth/session', undefined, { Cookie: c }); ok(r.status === 401, 'made-up cookie: ' + c.slice(0, 20), r.text); }
  ok(!JSON.stringify(await db('sessions').find({}).toArray()).includes(A.cookie.split('=')[1]), 'the database holds only a hash of the cookie');
  { const hash = (await db('admins').findOne({ id: made.json.id })).passwordHash; ok(/^scrypt\$16384\$8\$5\$/.test(hash), 'and only scrypt hashes of passwords', hash.slice(0, 24)); }

  // ------------------------------------------------------------------ every route
  section('every route, with and without its permission');
  const ROUTES = json(S.run('../../tests/_routes.js'));
  { const declared = (fs.readFileSync(path.join(ROOT, 'src', 'adminApi.js'), 'utf8').match(/^route\('/gm) || []).length; ok(ROUTES.length === declared && declared >= 35, 'all routes are known to the test', [ROUTES.length, declared]); }
  const target = await addAdmin(['stats.view']), T = await addAdmin(['stats.view']);
  const fill = p => p.replace(/:id\(USR[^)]*\)/, 'USR-doesnotexist').replace(/:id\(ADM[^)]*\)/, 'ADM-doesnotexist').replace(/:module\([^)]*\)/, 'firing').replace(/:kind\([^)]*\)/, 'surveys').replace(':name', 'accidents-none.jpg');
  for (const x of ROUTES) {
    const M = x.method.toUpperCase(), at = fill(x.path), name = `${M} ${x.path}`, body = x.method === 'get' ? undefined : x.path === '/settings' ? { nothing: 1 } : {};
    if (x.access !== 'open') { r = await anyone(M, at, body); ok(r.status === 401, name + ' needs a session', r.text); }
    if (x.method !== 'get') {
      r = await anyone(M, at, body, { Cookie: T.cookie, Origin: 'http://evil.example', 'X-CSRF-Token': T.csrf }); ok(r.status === 403 && r.json.code === 'ORIGIN', name + ' refuses requests from other sites', r.text);
      r = await anyone(M, at, body, { Cookie: T.cookie, 'Sec-Fetch-Site': 'cross-site', 'X-CSRF-Token': T.csrf }); ok(r.status === 403 && r.json.code === 'ORIGIN', name + ' also by Sec-Fetch-Site', r.text);
      if (x.access !== 'open' && x.access !== 'password') { r = await anyone(M, at, body, { Cookie: T.cookie }); ok(r.status === 403 && r.json.code === 'CSRF', name + ' needs the CSRF token', r.text); }
    }
    if (!P.DEFS.has(x.access)) continue;
    await grant(T, without(x.access));
    r = await T.req(M, at, body); ok(r.status === 403 && r.json.code === 'FORBIDDEN' && r.json.permission === x.access, `${name} is refused without ${x.access}`, r.status + ' ' + r.text);
    await grant(T, needs(x.access));
    r = await T.req(M, at, body); ok(r.status !== 401 && r.status !== 403 && r.status < 500, `${name} works with ${x.access}`, r.status + ' ' + r.text.slice(0, 200));
  }
  { const used = new Set(ROUTES.map(x => x.access)), unused = P.ALL.filter(p => !used.has(p) && !['admins.grant_manage', 'admins.grant_permissions'].includes(p)); ok(!unused.length, 'every permission guards at least one route', unused); }
  { const d = await db('adminAudit').countDocuments({ action: 'access.denied', 'actor.adminId': T.id }); ok(d >= 20, 'refusals are in the activity log', d); const bare = await db('adminAudit').countDocuments({ action: 'access.denied', $expr: { $eq: ['$target.id', '$target.label'] } }); ok(!bare, 'with the name of the permission, not only its id', bare); }
  await grant(T, []); r = await T.get('/dashboard'); ok(r.status === 200 && Object.keys(r.json).join() === 'generatedAt', 'without permissions the dashboard is empty', r.text.slice(0, 200));

  // ------------------------------------------------------------------ administrators
  // the limit of 600 requests a minute per address is used up by now: a fresh server process starts counting again
  const restart = async env => { const before = S.log; await S.stop(); S = await start({ dbName: S.dbName, env }); S.log = before + S.log; portals.forEach(p => { p.srv = S; }); };
  await restart();

  section('managing administrators: limits of delegation');
  const manager = await addAdmin([...new Set(needs('admins.create').concat(['admins.status', 'admins.remove', 'admins.password', 'users.view', 'stats.view']))]);
  const u2 = await addUser(), u3 = await addUser();
  r = await manager.post('/admins/lookup', { mobile: u2.number }); ok(r.status === 200 && r.json.name === person.name && !('id' in r.json), 'the person can be looked up by number', r.text);
  r = await manager.post('/admins/lookup', { mobile: number() }); ok(r.status === 404 && r.json.code === 'USER_NOT_FOUND', 'only registered users can become administrators', r.text);
  r = await manager.post('/admins', { mobile: number(), password: FIRST, permissions: [] }); ok(r.status === 404 && r.json.code === 'USER_NOT_FOUND', 'also when creating', r.text);
  for (const [what, perms] of [['a permission they lack', ['audit.view']], ['the right to manage administrators', needs('admins.create')], ['the right to change permissions', needs('admins.permissions')]]) {
    r = await manager.post('/admins', { mobile: u2.number, password: FIRST, permissions: perms }); ok(r.status === 403 && r.json.code === 'CANNOT_GRANT', 'cannot give ' + what, r.text);
  }
  r = await manager.post('/admins', { mobile: u2.number, password: 'weak', permissions: [] }); ok(r.status === 400 && r.json.code === 'WEAK_PASSWORD', 'a weak initial password is refused', r.text);
  ok(!await db('admins').findOne({ userId: u2.id }), 'nothing was created by the refused requests');
  r = await manager.post('/admins', { mobile: u2.number, password: FIRST, permissions: ['users.view'], role: 'supreme', id: 'ADM-mine', status: 'active', createdBy: null });
  ok(r.status === 201 && r.json.role === 'sub' && r.json.id !== 'ADM-mine' && r.json.createdBy.id === manager.id, 'can create with permissions they hold; role and other fields of the request are ignored', r.text);
  const small = r.json;
  r = await manager.post('/admins', { mobile: u2.number, password: FIRST, permissions: [] }); ok(r.status === 409 && r.json.code === 'ALREADY_ADMIN', 'nobody is made an administrator twice', r.text);
  r = await manager.req('PUT', `/admins/${small.id}/permissions`, { permissions: [] }); ok(r.status === 403 && r.json.permission === 'admins.permissions', 'creating administrators does not include changing permissions', r.text);
  const strong = await addAdmin(['audit.view', 'stats.view']);
  for (const [who, id, code] of [['themselves', manager.id, 'NOT_YOURSELF'], ['the Supreme Admin', root.id, 'SUPREME_PROTECTED'], ['an administrator who may do more', strong.id, 'HIGHER_ADMIN']]) {
    for (const [m, p, b] of [['POST', '/deactivate', {}], ['POST', '/password', { password: FIRST }], ['DELETE', '', {}]]) { r = await manager.req(m, `/admins/${id}${p}`, b); ok(r.status === 403 && r.json.code === code, `out of reach: ${who}, ${m} ${p}`, r.text); }
  }
  const changer = await addAdmin(needs('admins.permissions').concat(['stats.view', 'stats.export']));
  r = await changer.req('PUT', `/admins/${target.id}/permissions`, { permissions: ['stats.view', 'stats.export'] }); ok(r.status === 200 && r.json.permissions.join() === 'stats.view,stats.export', 'permissions can be given within the own ones', r.text);
  r = await changer.req('PUT', `/admins/${target.id}/permissions`, { permissions: ['stats.view', 'stats.export', 'settings.manage'] }); ok(r.status === 403 && r.json.code === 'CANNOT_GRANT' && r.json.permissions.join() === 'settings.manage', 'but not beyond them', r.text);
  r = await changer.req('PUT', `/admins/${strong.id}/permissions`, { permissions: ['stats.view'] }); ok(r.status === 403 && r.json.code === 'HIGHER_ADMIN', 'and not taken from someone who holds more', r.text);
  for (const p of ['admins.permissions', 'admins.grant_permissions', 'admins.grant_manage']) { r = await changer.req('PUT', `/admins/${target.id}/permissions`, { permissions: needs(p).concat('stats.view') }); ok(r.status === 403 && r.json.code === 'CANNOT_GRANT', 'cannot pass on ' + p, r.text); }
  r = await changer.req('PUT', `/admins/${changer.id}/permissions`, { permissions: P.ALL }); ok(r.status === 403 && r.json.code === 'NOT_YOURSELF', 'cannot raise themselves', r.text);
  r = await changer.req('PUT', `/admins/${root.id}/permissions`, { permissions: [] }); ok(r.status === 403 && r.json.code === 'SUPREME_PROTECTED', 'cannot touch the Supreme Admin', r.text);
  r = await changer.post('/admins', { mobile: u3.number, password: FIRST, permissions: [] }); ok(r.status === 403 && r.json.permission === 'admins.create', 'changing permissions does not include creating administrators', r.text);
  r = await A.req('PUT', `/admins/${root.id}/permissions`, { permissions: [] }); ok(r.status === 403, 'the Supreme Admin cannot change their own role either', r.text);
  r = await A.req('PUT', `/admins/${target.id}/permissions`, { permissions: ['stats.export'] }); ok(r.status === 400 && r.json.code === 'PERMISSION_NEEDS', 'a permission without what it needs is refused', r.text);
  for (const bad of [undefined, 'all', ['nonsense'], [{}], { length: 1 }]) { r = await A.req('PUT', `/admins/${target.id}/permissions`, { permissions: bad }); ok(r.status === 400 && r.json.code === 'BAD_PERMISSIONS', 'refused list: ' + JSON.stringify(bad), r.text); }
  await grant(changer, needs('admins.grant_permissions').concat(['stats.view']));
  r = await changer.req('PUT', `/admins/${target.id}/permissions`, { permissions: needs('admins.permissions').concat('stats.view') }); ok(r.status === 403 && r.json.code === 'HIGHER_ADMIN', 'not for somebody who holds more than they do (stats.export)', r.text);
  await grant(target, ['stats.view']);
  r = await changer.req('PUT', `/admins/${target.id}/permissions`, { permissions: needs('admins.permissions').concat('stats.view') }); ok(r.status === 200, 'the Supreme Admin can let somebody pass on the right to change permissions', r.text);
  r = await changer.req('PUT', `/admins/${target.id}/permissions`, { permissions: needs('admins.grant_permissions').concat('stats.view') }); ok(r.status === 403 && r.json.code === 'CANNOT_GRANT', 'but that right itself only comes from the Supreme Admin', r.text);
  r = await A.get('/permissions'); ok(r.status === 200 && r.json.groups.flatMap(g => g.permissions).length === P.ALL.length && r.json.groups.every(g => g.permissions.every(p => p.grantable)), 'the portal gets the list of permissions from the server');
  r = await changer.get('/permissions'); { const can = r.json.groups.flatMap(g => g.permissions).filter(p => p.grantable).map(p => p.id).join(); ok(can === 'stats.view,admins.view,admins.permissions', 'marked with what this administrator can give', can); }

  section('changes work at once');
  const quick = await addAdmin(['stats.view', 'audit.view']); ok((await quick.get('/audit')).status === 200, 'allowed');
  r = await A.get('/admins/' + quick.id); ok(r.status === 200 && r.json.permissions.join() === 'stats.view,audit.view' && r.json.lastLoginAt && !/passwordHash|auditOutbox/.test(r.text), 'the details of an administrator', r.text);
  await grant(quick, ['stats.view']); ok((await quick.get('/audit')).status === 403, 'refused with the next request after the permission is taken away');
  r = await A.post(`/admins/${quick.id}/password`, { password: 'Second-Assigned-12' }); secrets.add('Second-Assigned-12');
  ok(r.status === 200 && r.json.mustChangePassword === true && (await quick.get('/auth/session')).status === 401, 'a new password from somebody else signs them out', r.text);
  await sleep(1100); r = await quick.signIn(quick.number, OWN); ok(r.status === 401 && r.json.code === 'WRONG_PASSWORD', 'the old password is worthless', r.text);
  r = await quick.post('/auth/password', { password: 'Second-Assigned-12' }); ok(r.status === 200 && r.json.stage === 'change', 'the new one must be changed again', r.text);
  await quick.post('/auth/change-password', { next: OWN });
  r = await A.post(`/admins/${quick.id}/deactivate`); ok(r.status === 200 && r.json.status === 'inactive' && (await quick.get('/auth/session')).status === 401, 'deactivating signs them out', r.text);
  await sleep(1100); r = await quick.code(quick.number); ok(r.status === 403 && r.json.code === 'ADMIN_INACTIVE' && !r.cookie, 'and keeps them out', r.text);
  await A.post(`/admins/${quick.id}/activate`); await sleep(1100); r = await quick.signIn(quick.number, OWN); ok(r.status === 200 && r.json.stage === 'full', 'until they are activated again', r.text);
  r = await A.req('DELETE', `/users/${quick.user.id}`, {}); ok(r.status === 409 && r.json.code === 'USER_IS_ADMIN', 'the user account of an administrator cannot be removed', r.text);
  r = await A.post(`/users/${quick.user.id}/deactivate`); ok(r.status === 409 && r.json.code === 'USER_IS_ADMIN', 'or deactivated', r.text);
  const editor = await addAdmin(['users.view', 'users.edit']);
  r = await editor.req('PATCH', `/users/${quick.user.id}`, { mobile: number() }); ok(r.status === 403 && r.json.code === 'USER_IS_ADMIN', "another administrator's number cannot be taken over", r.text);
  r = await editor.req('PATCH', `/users/${root.userId}`, { mobile: number() }); ok(r.status === 403, "nor the Supreme Admin's", r.text);
  r = await A.req('PATCH', `/users/${root.userId}`, { mobile: number() }); ok(r.status === 403 && r.json.code === 'SUPREME_PROTECTED', 'not even by the Supreme Admin', r.text);
  r = await editor.req('PATCH', `/users/${plain.id}`, { unit: '7 Wing' }); ok(r.status === 200 && r.json.unit === '7 Wing', 'normal users can be edited', r.text);
  r = await A.req('DELETE', `/admins/${quick.id}`, {}); ok(r.status === 200 && (await quick.get('/auth/session')).status === 401, 'removing an administrator signs them out', r.text);
  ok((await A.get(`/admins/${quick.id}`)).status === 404 && !(await A.get('/admins')).json.items.some(a => a.id === quick.id), 'they are no longer listed');
  { const d = await db('admins').findOne({ id: quick.id }); ok(d.status === 'removed' && d.passwordHash === null && !d.permissions.length, 'and keep neither password nor permissions', d); }
  ok((await A.get(`/users/${quick.user.id}`)).json.status === 'active', 'the user account stays');
  r = await A.post('/admins', { mobile: quick.number, password: FIRST, permissions: [] }); ok(r.status === 201 && r.json.id === quick.id && !r.json.permissions.length, 'appointed again, the administrator keeps the same id, without the old permissions', r.text);
  {
    const both = await Promise.all([A.req('PUT', `/admins/${target.id}/permissions`, { permissions: ['stats.view', 'users.view'] }), A.req('DELETE', `/admins/${target.id}`, {}), A.req('PUT', `/admins/${target.id}/permissions`, { permissions: ['stats.view'] })]);
    ok(both.every(x => [200, 404, 409].includes(x.status)) && (await db('admins').findOne({ id: target.id })).status === 'removed', 'changes at the same moment are done one after the other', both.map(x => x.status));
    const u = await addUser(), many = await Promise.all(Array.from({ length: 8 }, () => A.post('/admins', { mobile: u.number, password: FIRST, permissions: [] })));
    ok(many.filter(x => x.status === 201).length === 1 && await db('admins').countDocuments({ userId: u.id }) === 1, 'eight requests at once create one administrator', many.map(x => x.status));
  }

  section('exactly one Supreme Admin');
  ok(await db('admins').countDocuments({ role: 'supreme' }) === 1, 'there is one');
  { const e = await db('admins').insertOne({ id: 'ADM-second', userId: 'USR-second', role: 'supreme' }).then(() => null, x => x); ok(e && e.code === 11000, 'the database refuses a second one', e && e.message); }
  { const e = await db('admins').updateOne({ id: T.id }, { $set: { role: 'supreme' } }).then(() => null, x => x); ok(e && e.code === 11000, 'also by changing a Sub-Admin', e && e.message); }

  // ------------------------------------------------------------------ users
  section('managing users');
  const U = await addUser({ name: "Ravi O'Neil", unit: '3 Base Repair Depot', command: 'MC', serviceNo: 'ZX-7781' });
  for (const q of ["o'neil", 'zx-7781', U.number, '+91 ' + U.number, U.number.slice(2, 8), '3 base']) { r = await A.get('/users?pageSize=100&search=' + encodeURIComponent(q)); ok(r.status === 200 && r.json.items.some(x => x.id === U.id), 'found by ' + q, r.text.slice(0, 200)); }
  r = await A.get('/users?search=' + encodeURIComponent('.*')); ok(r.status === 200 && r.json.total === 0, 'search text is not a pattern', r.json.total);
  for (const q of ['search[$ne]=x', 'status=nonsense', 'command=XX', 'sort=$where', 'page=-1&pageSize=100000', 'page=abc', 'status=active&status=removed']) { r = await A.get('/users?' + q); ok(r.status === 400 || (r.status === 200 && r.json.pageSize <= 100 && r.json.page >= 1), 'odd query handled: ' + q, r.text.slice(0, 120)); }
  r = await A.get('/users?command=MC&status=active'); ok(r.json.total === 1, 'filters work together', r.json.total);
  ok(!/"legacy"|passwordHash|auditOutbox|"_id"/.test(r.text), 'no internal fields', r.text);
  { const a = await A.get('/users?pageSize=5&page=1&sort=newest'), b = await A.get('/users?pageSize=5&page=2&sort=newest'); ok(a.json.items.length === 5 && a.json.total === b.json.total && !a.json.items.some(x => b.json.items.some(y => y.id === x.id)), 'pages do not overlap'); }
  r = await A.req('PATCH', `/users/${U.id}`, { unit: '40 Wing', status: 'removed', id: 'USR-x', legacy: {} }); ok(r.status === 200 && r.json.unit === '40 Wing' && r.json.status === 'active', 'details can be corrected, other fields are ignored', r.text);
  r = await A.req('PATCH', `/users/${U.id}`, { command: 'XX', name: '' }); ok(r.status === 400 && r.json.errors.length === 2, 'and are checked', r.text);
  r = await A.req('PATCH', `/users/${U.id}`, { mobile: plain.number }); ok(r.status === 409 && r.json.code === 'MOBILE_TAKEN', 'a number belongs to one account only', r.text);
  r = await A.post('/users', Object.assign({}, person, { mobile: '+91 ' + plain.number })); ok(r.status === 409 && r.json.code === 'MOBILE_TAKEN', 'also when adding a user', r.text);
  {
    const s = await appSignIn(U.number), h = { Authorization: 'Bearer ' + s.json.token }, next = number(); ok((await app('GET', '/api/rev', undefined, h)).status === 200, 'the person is signed in on a phone');
    r = await A.req('PATCH', `/users/${U.id}`, { mobile: next }); ok(r.status === 200 && r.json.mobile === '+91' + next && r.json.mobileVerified === false, 'a new number can be entered', r.text);
    ok((await app('GET', '/api/rev', undefined, h)).status === 401, 'the phone with the old number is signed out'); U.number = next;
  }
  r = await A.post(`/users/${U.id}/deactivate`, { reason: '  Posted   out  ' }); ok(r.status === 200 && r.json.statusReason === 'Posted out', 'deactivated with a reason', r.text);
  r = await A.req('DELETE', `/users/${U.id}`, {}); ok(r.status === 200, 'removed', r.text);
  r = await A.get('/users?status=removed'); ok(r.json.items.length === 1 && r.json.items[0].id === U.id && r.json.items[0].mobile === null && r.json.items[0].formerMobile === '+91' + U.number, 'removed users are kept and can be listed', r.text.slice(0, 300));
  ok(!(await A.get('/users?pageSize=100')).json.items.some(x => x.id === U.id), 'but not among the others');
  for (const [m, p] of [['PATCH', ''], ['POST', '/activate'], ['DELETE', '']]) { r = await A.req(m, `/users/${U.id}${p}`, {}); ok(r.status === 409 && r.json.code === 'USER_REMOVED', `${m} ${p} on a removed user is refused`, r.text); }
  r = await A.post('/users', Object.assign({}, person, { mobile: U.number })); ok(r.status === 201 && r.json.id !== U.id, 'the number can be registered again, as a new account', r.text);
  ok((await A.get('/users/USR-doesnotexist')).status === 404 && (await A.get('/users/' + root.id)).status === 404, 'unknown ids: 404');
  r = await A.get('/users/' + root.userId); ok(r.status === 200 && r.json.adminRole === 'supreme', 'a user who is an administrator is marked', r.text);

  // ------------------------------------------------------------------ records, statistics, exports
  await restart();
  section('records and statistics');
  const phone = { Authorization: 'Bearer ' + (await appSignIn(plain.number)).json.token };
  const push = records => app('POST', '/api/v2/sync', { cursor: 0, records }, phone);
  const times = (k, m, e) => Array.from({ length: k }, (_, i) => m(e ? e(i) : {}));
  r = await A.get('/stats/mental'); ok(r.status === 200 && r.json.survey.n === 0 && r.json.received === 0, 'statistics without any data', r.text.slice(0, 200));
  r = await push({
    surveys: times(12, MAKERS.surveys, i => ({ q20: i ? `QUOTED-TEXT people ride fast without a helmet ${i}` : '@SUM(1+1)*cmd|calc' })),
    accidents: times(6, MAKERS.accidents, i => ({ incidentAt: new Date(Date.now() - [40, 3, 90, 12, 3000, 7][i] * 3600000).toISOString() })).concat(MAKERS.accidents({ photo: photo(), location: 'North Gate <b>', anonymous: false, witnessName: 'Sgt Rao', serviceId: 'SECRET-9' })),
    firingSurveys: times(7, MAKERS.firingSurveys, i => ({ comments: `QUOTED-TEXT the safety catch is loose ${i}` })),
    firingReports: [MAKERS.firingReports({ description: '=HYPERLINK("http://evil.example","click") and more text', place: '+cmd|calc', photo: photo() })],
    mentalSurveys: times(4, MAKERS.mentalSurveys, () => ({ comments: 'PRIVATE-MIND-TEXT' })),
  });
  ok(r.status === 200 && !r.json.rejected.length, 'a phone sends records of all five kinds', r.text.slice(0, 300));
  const reader = await addAdmin(['records.view', 'records.export', 'stats.view', 'stats.export']);
  r = await reader.get('/stats/mental'); ok(r.status === 200 && r.json.survey.n === 0 && r.json.received === 4 && r.json.publishBatch === 5, 'four mental-health responses: nothing is published yet', r.text.slice(0, 200));
  await push({ mentalSurveys: times(3, MAKERS.mentalSurveys, () => ({ comments: 'PRIVATE-MIND-TEXT' })) });
  r = await reader.get('/stats/mental'); ok(r.status === 200 && r.json.survey.n === 5 && r.json.received === 7 && !r.json.survey.suppressed, 'seven responses: the first five are published', r.text.slice(0, 200));
  ok(!/PRIVATE-MIND-TEXT|MHS-/.test(r.text) && !/"(indices|values|mean|insights)"/.test(r.text), 'without comments, ids, scores or findings: counts only', r.text.slice(0, 200));
  for (const q of ['group=Officer', 'days=30', 'days=7', 'group=all&days=90']) {
    r = await reader.get('/stats/mental?' + q); ok(r.status === 400, 'no mental-health figures by group or period: ' + q, r.text);
    r = await reader.get(`/stats/mental/export?${q}&format=json`); ok(r.status === 400, 'nor as an export: ' + q, r.text.slice(0, 100));
  }
  { const a = (await app('GET', '/api/insights/mental', undefined, phone)).json, b = (await reader.get('/stats/mental')).json; ok(a.survey.n === b.survey.n && JSON.stringify(a.survey.likert) === JSON.stringify(b.survey.likert), 'phone and portal show the same figures'); }
  for (const p of ['/records/mentalSurveys', '/records/mentalSurveys/export', '/records/mentalSurveys?search=x', '/records/MentalSurveys', '/records/surveys/../mentalSurveys', '/records/%6dentalSurveys', '/records/photo/mentalSurveys-x.jpg', '/mentalSurveys']) { r = await A.get(p); ok(r.status === 404, 'no way to single mental-health responses: ' + p, r.status + r.text.slice(0, 80)); }
  ok(!/mental/i.test((await reader.get('/records')).text), 'they are not offered either');
  r = await reader.get('/records/accidents'); ok(r.status === 200 && r.json.total === 7 && !/SECRET-9|serviceId|base64/.test(r.text), 'reports without service numbers and photo data', r.text.slice(0, 200));
  { const x = r.json.items.find(i => i.photo); r = await reader.get('/records/photo/' + x.photo); ok(r.status === 200 && r.buffer.equals(JPEG) && r.headers.get('content-type') === 'image/jpeg' && r.headers.get('x-content-type-options') === 'nosniff', 'the photo can be opened', r.status); }
  for (const p of ['..%2f..%2fpackage.json', '%2e%2e%2f.env', 'accidents-x.exe', 'accidents-none.jpg', 'accidents-' + 'a'.repeat(300) + '.jpg', 'accidents-x%00.jpg']) { r = await reader.get('/records/photo/' + p); ok(r.status === 404 || r.status === 400, 'no other files: ' + p.slice(0, 30), r.status); }
  {
    const order = items => items.map(x => x.incidentAt), latest = a => a.slice().sort().reverse(), got = order((await reader.get('/records/accidents')).json.items);
    ok(same(got, latest(got)) && new Set(got).size === 7, 'the latest accident first, whatever the order of arrival', got);
    const two = order((await reader.get('/records/accidents?pageSize=5&page=1')).json.items).concat(order((await reader.get('/records/accidents?pageSize=5&page=2')).json.items)); ok(same(two, got), 'also across pages', two);
    const file = (await reader.get('/records/accidents/export?format=csv')).text.match(/(?<=^ACC-[\w-]+,)[^,]+/gm); ok(same(file, got), 'and in the export', file);
    const plan = async (kind, time) => JSON.stringify(await db('records').find({ kind, seq: { $lte: 1e6 } }).sort({ ['data.' + time]: -1, seq: -1 }).explain());
    ok(/reports_by_time/.test(await plan('accidents', 'incidentAt')) && /surveys_by_time/.test(await plan('firingSurveys', 'timestamp')), 'by an index'); ok(!/surveys_by_time/.test(await plan('mentalSurveys', 'timestamp')), 'which leaves mental-health responses out');
  }
  r = await reader.get('/records/accidents?search=' + encodeURIComponent('north gate')); ok(r.json.total === 1, 'records can be searched', r.json.total);
  r = await reader.get('/records/accidents?from=2035-01-01T00:00:00.000Z'); ok(r.json.total === 0, 'and limited to a period', r.json.total);
  r = await reader.get('/records/accidents?from=yesterday'); ok(r.status === 400, 'by real dates only', r.text);
  r = await reader.get('/stats/road'); ok(r.status === 200 && r.json.engine === 'java' && r.json.survey.n === 12 && r.json.accident.n === 7, 'statistics come from the Java engine', r.text.slice(0, 200));
  { const x = /SRV-|ACC-|@SUM|QUOTED-TEXT|Sgt Rao|"recent"|"examples"|"samples"|"terms"/.exec(r.text); ok(!x, 'and contain nothing of single records', x && r.text.slice(x.index - 60, x.index + 60)); }
  { // a list with one number per respondent would be a single person's score, whatever it is called
    const perPerson = (x, n, at) => (Array.isArray(x) ? (x.length === n && x.every(v => typeof v === 'number') ? [at] : x.flatMap((v, i) => perPerson(v, n, at + '.' + i))) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => perPerson(v, n, at + '.' + k)) : []);
    const road = perPerson(r.json.survey, 12, 'road'), f = await reader.get('/stats/firing'), firing = perPerson(f.json.survey, 7, 'firing');
    ok(f.json.survey.n === 7 && !road.length && !firing.length, 'nor one value per person', road.concat(firing));
    ok(!/QUOTED-TEXT|WHS-|IFR-|HYPERLINK|Cpl Test/.test(f.text), 'firing statistics neither', f.text.slice(0, 200));
    ok(!/QUOTED-TEXT|@SUM|PRIVATE-MIND|HYPERLINK/.test((await reader.get('/dashboard')).text), 'nor the dashboard');
  }
  for (const q of ['rank=--surveys', 'command=../../x', 'days=7']) { r = await reader.get('/stats/road?' + q); ok(r.status === 400, 'unknown filter refused: ' + q, r.status); }
  r = await A.get('/dashboard');
  ok(r.json.users.active === await db('users').countDocuments({ status: 'active' }) && r.json.admins.total === await db('admins').countDocuments({ status: { $ne: 'removed' } }), 'the dashboard counts what is in the database', JSON.stringify(r.json.users));
  ok(r.json.modules.map(m => `${m.surveys}/${m.reports}`).join() === '12/7,7/null,7/1' && r.json.modules[1].published === 5 && r.json.activity.length === 8, 'and shows all three modules', JSON.stringify(r.json.modules.map(m => [m.surveys, m.reports, m.published])));

  section('exports');
  r = await reader.get('/records/firingReports/export?format=csv');
  ok(r.status === 200 && /text\/csv/.test(r.headers.get('content-type')) && /attachment; filename="vayu-kavach-firingReports-\d{4}-\d\d-\d\d\.csv"/.test(r.headers.get('content-disposition')), 'CSV as a file', r.headers.get('content-disposition'));
  ok(r.text.includes('"\'=HYPERLINK(""http') && r.text.includes("'+cmd|calc") && !/(^|,)"?[=+@]/m.test(r.text.replace(/^﻿/, '')), 'text that looks like a formula is made harmless', r.text.slice(0, 600));
  ok(!r.text.includes('SVC123'), 'no service numbers');
  r = await reader.get('/records/surveys/export?format=csv'); ok(r.text.includes("'@SUM(1+1)*cmd|calc") && r.text.trim().split('\r\n').length === 13, 'surveys: one line per record', r.text.trim().split('\r\n').length);
  // the parts of an .xlsx file (a ZIP)
  const parts = b => { const out = {}; for (let i = 0; b.length > i + 30 && b.readUInt32LE(i) === 0x04034B50;) { const len = b.readUInt32LE(i + 18), nl = b.readUInt16LE(i + 26), at = i + 30 + nl + b.readUInt16LE(i + 28); out[b.toString('utf8', i + 30, i + 30 + nl)] = zlib.inflateRawSync(b.subarray(at, at + len)).toString('utf8'); i = at + len; } return out; };
  for (const m of ['road', 'mental', 'firing']) {
    const x = await reader.get(`/stats/${m}/export?format=xlsx`), sheets = parts(x.buffer), all = Object.values(sheets).join('');
    ok(x.status === 200 && Object.keys(sheets).length >= 8 && !/<f>/.test(all) && !/PRIVATE-MIND|QUOTED-TEXT|@SUM|HYPERLINK/.test(all), m + ' statistics as an Excel file, without formulas or quotes', x.status + ' ' + Object.keys(sheets).length);
    const c = await reader.get(`/stats/${m}/export?format=csv`), j = await reader.get(`/stats/${m}/export?format=json`); ok(c.status === 200 && c.text.includes('Overview') && !c.text.includes('Findings') && j.status === 200 && j.json.survey && !/PRIVATE-MIND|QUOTED-TEXT|@SUM|HYPERLINK/.test(c.text + j.text), m + ' statistics as CSV and JSON', c.status + ' ' + j.status);
  }
  { // the engine counts weekdays from Sunday, in Indian time
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], on = days.map(() => 0);
    (await reader.get('/records/accidents')).json.items.forEach(x => { on[new Date(Date.parse(x.incidentAt) + 19800000).getUTCDay()]++; });
    const rows = (await reader.get('/stats/road/export?format=csv')).text.split('\r\n').filter(l => /Day of week/.test(l));
    ok(same(rows, days.map((d, i) => `Day of week,${d},${on[i]}`)) && on.filter(Boolean).length > 1, 'reports are counted under the right day of the week', rows);
  }
  r = await A.get('/users/export?format=xlsx'); ok(r.status === 200 && parts(r.buffer)['xl/worksheets/sheet1.xml'].includes(plain.number), 'users as an Excel file');
  { // what looks like one of Excel's character codes must arrive as it was typed
    const { workbook } = require(path.join(ROOT, 'src', 'admin', 'xlsx.js')), table = v => parts(workbook([{ title: 'T', columns: [{ label: 'C', type: 'text' }], rows: [[v]] }]))['xl/worksheets/sheet1.xml'];
    ok(table('a _x0041_x000d_ b').includes('>a _x005F_x0041_x005F_x000d_ b<') && table('a _x41_ _y0041_ _b').includes('>a _x41_ _y0041_ _b<'), 'character codes of Excel stay plain text', table('a _x0041_x000d_ b').slice(-200));
  }
  r = await A.get('/users/export?format=exe'); ok(r.status === 400, 'other formats are refused', r.text);
  r = await A.get('/audit/export?format=csv'); ok(r.status === 200 && r.text.includes('Exported the activity log') && r.text.split('\r\n').length > 100, 'the activity log as a file', r.text.split('\r\n').length);

  // ------------------------------------------------------------------ settings
  section('settings');
  r = await A.get('/settings'); ok(r.status === 200 && r.json.values.pollingIntervalSeconds === 900 && r.json.values.selfRegistration === true && r.json.server.otp.testMode === true, 'shown with the state of the server', r.text);
  ok(![S.env.JWT_SECRET, S.env.AUDIT_SECRET, S.env.API_KEY, '123456'].some(x => r.text.includes(x)), 'without secrets');
  for (const bad of [{ pollingIntervalSeconds: 10 }, { pollingIntervalSeconds: '900' }, { pollingIntervalSeconds: 901 }, { selfRegistration: 'yes' }, { otpTestMode: true }, { toString: 1 }, { sessionSeconds: 99999 }]) { r = await A.req('PATCH', '/settings', bad); ok(r.status === 400 && r.json.code === 'BAD_SETTING', 'refused: ' + JSON.stringify(bad), r.text); }
  r = await A.req('PATCH', '/settings', '{"__proto__":{"selfRegistration":false}}'); ok(r.status < 500 && (await A.get('/settings')).json.values.selfRegistration === true, 'a "__proto__" setting does nothing', r.text);
  r = await A.req('PATCH', '/settings', { pollingIntervalSeconds: 1800 }); ok(r.status === 200 && r.json.values.pollingIntervalSeconds === 1800, 'the interval can be changed', r.text);
  await sleep(1100);
  ok((await appSignIn(plain.number)).json.pollingIntervalSeconds === 1800, 'phones get it when they sign in'); ok((await A.get('/auth/session')).json.pollingIntervalSeconds === 1800, 'the portal too');
  { const l = await last({ action: 'settings.update' }); ok(l && l.meta.changes[0].from === 900 && l.meta.changes[0].to === 1800, 'the change is in the activity log', l && l.meta); }

  // ------------------------------------------------------------------ the activity log
  section('activity log: complete and without secrets');
  const entries = await db('adminAudit').find({}).sort({ seq: 1 }).toArray(), have = new Set(entries.map(e => e.action));
  for (const a of ['auth.signin', 'auth.signout', 'auth.failed', 'auth.locked', 'auth.password_changed', 'access.denied', 'admin.create', 'admin.view', 'admin.permissions', 'admin.password', 'admin.activate', 'admin.deactivate', 'admin.remove', 'user.list', 'user.view', 'user.create', 'user.edit', 'user.mobile', 'user.deactivate', 'user.remove', 'user.export', 'stats.view', 'stats.export', 'record.list', 'record.photo', 'record.export', 'audit.view', 'audit.export', 'settings.update', 'supreme.provision', 'supreme.password']) ok(have.has(a), 'logged: ' + a);
  ok(entries.every(e => /^AUD-[0-9a-f-]{36}$/.test(e._id) && Number.isInteger(e.seq) && !isNaN(Date.parse(e.at)) && e.actor && e.action && ['success', 'denied', 'failed'].includes(e.outcome)), 'every entry has an id, number, time, administrator, action and outcome');
  ok(entries.filter(e => e.actor.role !== 'system').every(e => e.actor.adminId && e.actor.mobile && e.ip && e.userAgent), 'with number, address and browser');
  ok(new Set(entries.map(e => e._id)).size === entries.length && entries.every((e, i) => e.seq === i + 1), 'numbered without gaps');
  { const e = entries.find(x => x.action === 'admin.permissions' && x.actor.adminId === changer.id); ok(e && e.target.id === target.id && e.meta.added.join() === 'stats.export' && e.meta.removed.length === 0, 'a change of permissions says what was given', e && e.meta); }
  {
    const text = JSON.stringify(entries), cookies = [A, T, manager, reader].map(p => p.cookie.split('=')[1]).concat([A.csrf, T.csrf]);
    const found = [...secrets, ...cookies, '123456', 'scrypt$', 'PRIVATE-MIND-TEXT'].filter(x => text.includes(x)); ok(!found.length, 'no passwords, codes, cookies or answers', found.length);
    ok(![...secrets, ...cookies, '123456'].some(x => S.log.includes(x)) && !S.log.includes(plain.number), 'nor in the server log');
  }
  r = await A.get('/audit?action=admin.create&pageSize=5'); ok(r.status === 200 && r.json.items.length === 5 && r.json.items.every(e => e.action === 'admin.create') && r.json.total === entries.filter(e => e.action === 'admin.create').length, 'can be filtered by action', r.text.slice(0, 200));
  r = await A.get('/audit?outcome=denied&adminId=' + T.id); ok(r.json.total > 0 && r.json.items.every(e => e.outcome === 'denied' && e.actor.adminId === T.id), 'by outcome and administrator');
  r = await A.get('/audit?search=' + manager.number); ok(r.json.total > 0, 'searched by number'); r = await A.get('/audit?action=nonsense'); ok(r.status === 400, 'unknown filters are refused');
  r = await A.get('/audit?to=' + encodeURIComponent(entries[5].at)); ok(r.json.total <= 6, 'and by time', r.json.total);
  for (const [m, p] of [['DELETE', '/audit'], ['DELETE', '/audit/' + entries[0]._id], ['PATCH', '/audit/' + entries[0]._id], ['PUT', '/audit'], ['POST', '/audit']]) { r = await A.req(m, p, {}); ok(r.status === 404, `nobody can change the log: ${m} ${p.slice(0, 10)}`, r.status); }
  { const count = () => db('adminAudit').countDocuments({ action: 'user.list', 'actor.adminId': manager.id }), before = await count(); for (let i = 0; i < 5; i++) await manager.get('/users'); const after = await count(); ok(after - before <= 1, 'opening the same page again does not flood the log', [before, after]); }

  section('activity log: tampering is noticed');
  r = await A.get('/audit/verify'); ok(r.status === 200 && r.json.ok === true && r.json.problem === null, 'intact', r.text);
  const log = db('adminAudit'), check = env => json(run('../../tests/_verify.js', [], env || S.env));
  const tail = () => log.find({}).sort({ seq: -1 }).limit(1).next(), e10 = await log.findOne({ seq: 10 });
  async function damage(name, change, undo, seq) { await change(); const v = check(); ok(v.ok === false && v.problem.seq === seq, name, JSON.stringify(v)); await undo(); }
  for (const [name, set] of [['a changed action', { action: 'user.view' }], ['a changed time', { at: '2020-01-01T00:00:00.000Z' }], ['a changed administrator', { 'actor.name': 'Somebody Else' }], ['a changed detail', { 'meta.added': ['x'] }], ['a changed outcome', { outcome: e10.outcome === 'failed' ? 'success' : 'failed' }], ['a changed address', { ip: '1.2.3.4' }]]) await damage(name, () => log.updateOne({ seq: 10 }, { $set: set }), () => log.replaceOne({ seq: 10 }, e10), 10);
  await damage('a removed entry', () => log.deleteOne({ seq: 10 }), () => log.insertOne(e10), 10);
  { const t = await tail(); await damage('the newest entry removed', () => log.deleteOne({ _id: t._id }), () => log.insertOne(t), t.seq); }
  { const t = await tail(); await damage('an added entry', () => log.insertOne(Object.assign({}, t, { _id: 'AUD-forged', seq: t.seq + 1, prevHash: t.hash, hash: 'x'.repeat(43) })), () => log.deleteOne({ _id: 'AUD-forged' }), t.seq + 1); }
  { const v = check(); ok(v.ok === true, 'intact again after putting everything back', JSON.stringify(v)); }
  { const v = check(Object.assign({}, S.env, { AUDIT_SECRET: 'another-secret-'.repeat(3) })); ok(v.ok === true && v.otherKey === v.entries, 'with another AUDIT_SECRET the entries are reported as sealed with a former key', JSON.stringify(v)); }

  section('a change is never saved without its entry');
  { // the server stopped after the change but before the entry was in the log: it waits in the changed document
    const waiting = { id: 'AUD-' + crypto.randomUUID(), at: new Date().toISOString(), actor: { adminId: root.id, userId: root.userId, mobile: root.mobile, name: root.name, role: 'supreme' }, action: 'user.deactivate', target: { type: 'user', id: plain.id, label: 'x' }, outcome: 'success', meta: {}, ip: null, userAgent: null };
    await db('users').updateOne({ id: plain.id }, { $set: { status: 'inactive' }, $push: { auditOutbox: waiting } });
    const before = await log.countDocuments({}); await restart();
    const found = await log.findOne({ _id: waiting.id }); ok(found && found.seq === before + 1, 'it is written at the next start', found && found.seq); ok(/1 waiting entry written/.test(S.log), 'and the server says so');
    ok(!(await db('users').findOne({ id: plain.id })).auditOutbox.length, 'nothing is left waiting'); r = await A.get('/audit/verify'); ok(r.json.ok === true, 'the chain is intact', r.text);
    await db('users').updateOne({ id: plain.id }, { $push: { auditOutbox: waiting } }); await restart();
    ok(await log.countDocuments({ _id: waiting.id }) === 1, 'an entry that was already written is not written twice');
  }

  // ------------------------------------------------------------------ server command, sessions, HTTPS
  section('moving the Supreme Admin to another number');
  const next = number(); await restart({ SUPREME_ADMIN_MOBILE_NUMBER: next });
  ok(/is not the number of the present Supreme Admin/.test(S.log), 'the server points out the change'); r = await A.get('/auth/session'); ok(r.status === 401, 'the former Supreme Admin is signed out', r.text);
  await sleep(1100); r = await new Portal(S).code(SUPREME); ok(r.status === 403 && r.json.code === 'SUPREME_MISMATCH', 'and cannot sign in', r.text);
  { const x = S.run('supremeAdmin.js'); ok(x.code === 1 && /--transfer/.test(x.out) && !/One-time password/.test(x.out), 'the role does not move by itself', x.out); }
  {
    const x = S.run('supremeAdmin.js', ['--transfer']), m = /Temporary password:\s+(\S+)/.exec(x.out); ok(x.code === 0 && m, 'the server command moves it', x.out);
    const B = new Portal(S); r = await B.signIn(next, m[1], 'Harvest-Moon-77'); ok(r.status === 200 && r.json.stage === 'full' && r.json.admin.role === 'supreme', 'to the new number', r.text);
    ok(await db('admins').countDocuments({ role: 'supreme' }) === 1, 'there is still only one');
    r = await B.get('/audit/verify'); ok(r.json.ok === true, 'entries written by the command fit into the chain', r.text); ok(await log.countDocuments({ action: 'supreme.transfer' }) === 1, 'and the move is in the log');
    r = await B.get('/admins'); ok(r.status === 200 && r.json.items.filter(a => a.role === 'supreme').length === 1 && r.json.items.some(a => a.id === manager.id), 'all other administrators are unchanged');
    await sleep(15100); // the running server learns about the former one within 15 seconds (db.js, CACHE_MS)
    r = await new Portal(S).code(SUPREME); ok(r.status === 400 && !r.cookie, 'the former number has no access', r.text);
  }
  { const e = envFor(S.dbName, Object.assign({}, S.env, { SUPREME_ADMIN_MOBILE_NUMBER: ' ' })), x = run('supremeAdmin.js', [], e); ok(x.code === 1 && /Set SUPREME_ADMIN_MOBILE_NUMBER/.test(x.out), 'without a configured number the command says what is missing', x.out); }

  section('session expiry and HTTPS');
  const X = await start({ env: { ADMIN_SESSION_EXPIRY_SECONDS: '3', ADMIN_TRUST_PROXY: '1' } }), E = await supreme(X);
  for (let i = 0; i < 3; i++) { await sleep(1100); r = await E.get('/auth/session'); }
  ok(r.status === 401 && r.json.code === 'AUTH_REQUIRED', 'a session ends after its time, although it was used all along', r.text);
  {
    const h = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '10.1.2.3', 'X-API-Key': undefined };
    const c = await call('POST', X.admin + '/auth/otp/request', { mobile: SUPREME }, h); r = await call('POST', X.admin + '/auth/otp/verify', { mobile: SUPREME, challengeId: c.json.challengeId, code: '123456' }, h);
    ok(/^__Host-vk_admin=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=300; Secure$/.test(r.cookie), 'over HTTPS the cookie is Secure and bound to the host', r.cookie);
    const cookie = r.cookie.split(';')[0], csrf = r.json.csrfToken;
    r = await call('POST', X.admin + '/auth/password', { password: 'x' }, Object.assign({}, h, { Cookie: cookie, 'X-CSRF-Token': csrf })); ok(r.json.code === 'WRONG_PASSWORD', 'and is accepted there', r.text);
    r = await call('POST', X.admin + '/auth/password', { password: 'x' }, Object.assign({}, h, { Cookie: cookie.replace('__Host-', ''), 'X-CSRF-Token': csrf })); ok(r.status === 401 && r.json.code === 'AUTH_REQUIRED', 'the plain cookie name is not', r.text);
    const a = await X.db.collection('adminAudit').find({ action: 'auth.failed' }).sort({ seq: -1 }).limit(1).next(); ok(a && a.ip === '10.1.2.3', 'the log holds the address of the browser, not of the web server', a && a.ip);
  }
  { const Y = await start({ env: { SUPREME_ADMIN_MOBILE_NUMBER: ' ' } }); ok(/no Supreme Admin\. Set SUPREME_ADMIN_MOBILE_NUMBER/.test(Y.log) && await Y.db.collection('admins').countDocuments({}) === 0, 'without a configured number there is no administrator at all'); }
});
