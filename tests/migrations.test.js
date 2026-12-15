// Database migrations and the maintenance commands: an existing version 1 database is upgraded, undone and upgraded
// again, without losing accounts or records. Uses throwaway databases (see _server.js).
// usage: node tests/migrations.test.js
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ok, section, start, run, envFor, newDb, call, suite, ROOT, TEST_MODE, SUPREME } = require('./_server');
const { MAKERS } = require('./_records');

const MIGRATIONS = fs.readdirSync(path.join(ROOT, 'src', 'migrations')).length;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = o => JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]])));

// a database as version 1 left it: its indexes, accounts by e-mail address, records with sequence numbers
async function version1() {
  const { name, db } = await newDb('vayumig');
  await db.collection('records').createIndex({ kind: 1, id: 1 }, { unique: true, name: 'kind_id_unique' });
  await db.collection('records').createIndex({ seq: 1 }, { unique: true, name: 'seq_unique' });
  await db.collection('records').createIndex({ kind: 1, seq: 1 }, { name: 'kind_seq' });
  await db.collection('users').createIndex({ id: 1 }, { unique: true, name: 'id_unique' });
  await db.collection('users').createIndex({ email: 1 }, { unique: true, name: 'email_unique' });
  const user = (id, extra) => Object.assign({ id, email: id.toLowerCase() + '@example.com', name: 'Person ' + id.slice(-1), rank: 'Sergeant', serviceNo: 'S-' + id.slice(-1), unit: '25 Wing', command: 'CAC', passwordHash: 'scrypt$hash-of-' + id, role: 'user', tokenVersion: 0, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }, extra);
  await db.collection('users').insertMany([user('USR-old-A', { role: 'admin', tokenVersion: 3 }), user('USR-old-B', { mustChangePassword: true }), user('USR-old-C')]);
  let seq = 0; const docs = [];
  for (const [kind, count] of [['surveys', 5], ['accidents', 4], ['mentalSurveys', 6], ['firingSurveys', 3], ['firingReports', 2]]) for (let i = 0; i < count; i++) { const data = MAKERS[kind](); docs.push({ _id: kind + ':' + data.id, kind, id: data.id, seq: ++seq, data, createdAt: new Date() }); }
  await db.collection('records').insertMany(docs);
  await db.collection('meta').insertMany([{ _id: 'seq', value: seq }, { _id: 'epoch', value: '0123456789abcdef' }, { _id: 'jwtSecret', value: 'old-secret-'.repeat(5) }]);
  return { name, db, env: envFor(name, TEST_MODE) };
}
const all = (db, c) => db.collection(c).find({}).sort({ _id: 1 }).toArray();
const indexes = async (db, c) => (await db.collection(c).indexes().catch(() => [])).map(i => i.name).sort();

suite('Migration tests', async () => {
  section('upgrading a version 1 database');
  const M = await version1(), { db, env } = M, users0 = await all(db, 'users'), records0 = await all(db, 'records');
  let r = run('server.js', [], env); ok(r.code === 1 && /not up to date \(001-baseline.*007-record-times\)/.test(r.out) && /npm run migrate/.test(r.out), 'the server does not start on it', r.out);
  ok(same(await all(db, 'users'), users0), 'and changes nothing');
  r = run('migrate.js', ['--status'], env); ok(r.code === 0 && (r.out.match(/PENDING/g) || []).length === MIGRATIONS && same(await all(db, 'users'), users0), '--status only looks', r.out);
  r = run('migrate.js', [], env); ok(r.code === 0 && r.out.includes(`Done: ${MIGRATIONS} migration(s)`) && /3 existing account\(s\) kept/.test(r.out) && /1 former administrator/.test(r.out), 'all migrations run', r.out);
  const users1 = await all(db, 'users');
  ok(users1.length === 3 && users1.every((u, i) => { const o = users0[i]; return u.id === o.id && u.name === o.name && u.unit === o.unit && u.createdAt === o.createdAt && u.legacy.email === o.email && u.legacy.passwordHash === o.passwordHash && u.legacy.role === o.role && u.legacy.tokenVersion === o.tokenVersion; }), 'every account is kept, the old sign-in data is put aside', users1[0]);
  ok(users1.every(u => u.status === 'active' && u.registeredVia === 'legacy' && !('mobile' in u) && !('email' in u) && !('passwordHash' in u) && !('role' in u)), 'nothing is left of e-mail address and password outside of it', users1[1]);
  ok(same(await all(db, 'records'), records0), 'surveys and reports are untouched');
  ok(same(await indexes(db, 'users'), ['_id_', 'id_unique', 'legacy_email_unique', 'mobile_unique', 'status_created']) && (await indexes(db, 'admins')).includes('one_supreme') && (await indexes(db, 'sessions')).includes('expire'), 'the indexes are right', await indexes(db, 'users'));
  r = run('migrate.js', [], env); ok(r.code === 0 && /is up to date/.test(r.out) && same(await all(db, 'users'), users1), 'running it again changes nothing', r.out);

  section('using the upgraded database');
  const S = await start({ dbName: M.name, migrate: false }); const api = (m, p, b, t) => call(m, S.base + p, b, t ? { Authorization: 'Bearer ' + t } : {});
  const join = async mobile => { const c = await api('POST', '/api/auth/otp/request', { mobile }), v = await api('POST', '/api/auth/otp/verify', { mobile, challengeId: c.json.challengeId, code: '123456' }); return v.json.registrationToken ? api('POST', '/api/auth/register', { registrationToken: v.json.registrationToken, name: 'New Person', rank: 'Corporal', serviceNo: 'N-1', unit: '3 Wing', command: 'SAC' }) : v; };
  await db.collection('users').updateOne({ id: 'USR-old-C' }, { $set: { mobile: '+919111111111' } }); // what an administrator enters in the portal
  r = await join('9111111111'); ok(r.status === 200 && r.json.user.id === 'USR-old-C', 'an existing account signs in once its number is entered', r.text); const token = r.json.token;
  r = await join('9222222222'); ok(r.status === 201, 'and new people register', r.text); const newId = r.json.user.id;
  r = await api('POST', '/api/v2/sync', { cursor: 0, records: { surveys: [MAKERS.surveys()] } }, token); ok(r.status === 200 && r.json.accepted.surveys.length === 1 && r.json.epoch === '0123456789abcdef' && r.json.rev === 21 && r.json.changes.surveys.length === 6, 'numbering and epoch go on where they were, so phones keep their data', r.text.slice(0, 200));
  await S.stop(); await db.collection('users').updateOne({ id: 'USR-old-B' }, { $set: { status: 'inactive', statusReason: 'Posted out' } });

  section('going back to version 1');
  r = run('migrate.js', ['--down', '2'], env); ok(r.code === 1 && /Usage/.test(r.out), 'the number must be complete', r.out); r = run('migrate.js', ['--down', '099'], env); ok(r.code === 1 && /has not been applied/.test(r.out), 'and exist', r.out);
  const before = await all(db, 'users'); r = run('migrate.js', ['--down', '002'], env); ok(r.code === 0 && r.out.includes(`${MIGRATIONS - 1} migration(s) undone`), 'undone', r.out);
  const back = await all(db, 'users'); const old = id => back.find(u => u.id === id);
  ok(back.length === 4 - 2 + 1, 'accounts that version 1 cannot hold are moved aside (the new one and the Supreme Admin)', back.map(u => u.id));
  ok((await all(db, 'usersWithoutEmail')).some(u => u.id === newId && u.mobile === '+919222222222'), 'they are kept');
  for (const id of ['USR-old-A', 'USR-old-C']) { const o = users0.find(u => u.id === id), b = Object.assign({}, old(id)); delete b.v2; ok(sorted(Object.assign({}, b, { updatedAt: 0 })) === sorted(Object.assign({}, o, { updatedAt: 0 })), id + ' is exactly as before', b); }
  ok(old('USR-old-B').email === 'usr-old-b@example.com' && old('USR-old-B').passwordHash === null, 'a deactivated account gets no password back', old('USR-old-B'));
  ok(same(await indexes(db, 'users'), ['_id_', 'email_unique', 'id_unique']), 'with the indexes of version 1', await indexes(db, 'users')); ok((await all(db, 'records')).length === 21, 'all records are still there'); ok((await all(db, 'adminAudit')).length > 0, 'so is the activity log');
  { const u = Object.assign({}, users0[0]); delete u._id; const e = await db.collection('users').insertOne(Object.assign(u, { id: 'USR-x' })).then(() => null, x => x); ok(e && e.code === 11000, 'an e-mail address can be used once, as in version 1'); }

  section('upgrading again');
  // meanwhile version 1 was used: somebody changed a password, somebody signed up
  await db.collection('users').updateOne({ id: 'USR-old-A' }, { $set: { passwordHash: 'scrypt$changed', tokenVersion: 4 } });
  await db.collection('users').insertOne({ id: 'USR-old-D', email: 'd@example.com', name: 'Person D', rank: 'AC', serviceNo: 'S-D', unit: '1 Wing', command: 'WAC', passwordHash: 'scrypt$d', role: 'user', tokenVersion: 0, createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-01T00:00:00.000Z' });
  r = run('migrate.js', [], env); ok(r.code === 0 && /1 existing account\(s\) kept/.test(r.out) && /5 account\(s\) restored/.test(r.out), 'the upgrade recognises both', r.out);
  const again = await all(db, 'users'), now = id => again.find(u => u.id === id), was = id => before.find(u => u.id === id);
  ok(again.length === before.length + 1 && now('USR-old-D').status === 'active' && now('USR-old-D').legacy.email === 'd@example.com', 'all accounts are there', again.length);
  ok(now('USR-old-C').mobile === '+919111111111' && now(newId).mobile === '+919222222222' && now('USR-old-B').status === 'inactive' && now('USR-old-B').statusReason === 'Posted out', 'with their numbers and status');
  ok(now('USR-old-A').legacy.passwordHash === 'scrypt$changed' && now('USR-old-A').legacy.tokenVersion === 4 && now('USR-old-B').legacy.passwordHash === users0[1].passwordHash, 'and the latest old sign-in data', now('USR-old-B').legacy);
  ok(again.every(u => !('v2' in u) && !('email' in u) && !('passwordHash' in u)) && !(await all(db, 'usersWithoutEmail')).length, 'nothing is left over');
  for (const id of ['USR-old-C', newId]) ok(sorted(Object.assign({}, now(id), { legacy: 0 })) === sorted(Object.assign({}, was(id), { legacy: 0 })), id.slice(0, 9) + ' is exactly as before going back', now(id));
  const S2 = await start({ dbName: M.name, migrate: false }); r = await call('GET', S2.base + '/api/health'); ok(r.status === 200 && /Supreme Admin \+91\*{6}0001/.test(S2.log) && await db.collection('admins').countDocuments({ role: 'supreme' }) === 1, 'the server starts with the same Supreme Admin', S2.log.slice(-400)); await S2.stop();

  section('interrupted, at the same time, from another version');
  { // stopped halfway through migration 002: the index is gone, one account is done, nothing is recorded
    const H = await version1(); run('migrate.js', [], H.env); const done = await all(H.db, 'users'); const one = done[0];
    const V = await version1(); await V.db.collection('users').dropIndex('email_unique'); await V.db.collection('users').replaceOne({ id: one.id }, Object.assign({}, one, { _id: (await V.db.collection('users').findOne({ id: one.id }))._id }));
    r = run('migrate.js', [], V.env); const got = (await all(V.db, 'users')).map(u => Object.assign({}, u, { _id: 0 })); ok(r.code === 0 && same(got.map(sorted), done.map(u => sorted(Object.assign({}, u, { _id: 0 })))), 'running it again finishes the job', r.out); }
  { const V = await version1(); const go = () => new Promise(res => { const c = spawn(process.execPath, [path.join(ROOT, 'src', 'migrate.js')], { env: V.env, cwd: ROOT }); let out = ''; c.stdout.on('data', x => { out += x; }); c.stderr.on('data', x => { out += x; }); c.on('exit', code => res({ code, out })); });
    const both = await Promise.all([go(), go(), go()]); const did = both.filter(x => /Done: /.test(x.out)).length; ok(did === 1 && both.every(x => x.code === 0 || /Another migration is running/.test(x.out)), 'three at once: one does the work', both.map(x => x.out.slice(-60))); ok((await all(V.db, 'users')).length === 3 && (await all(V.db, 'migrations')).length === MIGRATIONS && !await V.db.collection('meta').findOne({ _id: 'migrationLock' }), 'and the lock is released');
    await V.db.collection('migrations').insertOne({ _id: '099-from-the-future', title: 'x' }); r = run('server.js', [], V.env); ok(r.code === 1 && /newer version of the server \(099-from-the-future\)/.test(r.out), 'the server does not run on the database of a newer version', r.out); r = run('migrate.js', [], V.env); ok(r.code === 1 && /newer version/.test(r.out), 'neither does the migration', r.out); }
  { const E = await newDb('vayumig'), e = envFor(E.name, TEST_MODE); r = run('migrate.js', [], e); ok(r.code === 0 && r.out.includes(`Done: ${MIGRATIONS}`), 'an empty database is set up the same way', r.out); ok(same(await indexes(E.db, 'users'), await indexes(db, 'users')) && same(await indexes(E.db, 'records'), await indexes(db, 'records')), 'with the same indexes'); }

  section('maintenance commands');
  { const admins = await db.collection('admins').countDocuments({}), log = await db.collection('adminAudit').countDocuments({}), epoch = (await db.collection('meta').findOne({ _id: 'epoch' })).value;
    const up = fs.mkdtempSync(path.join(os.tmpdir(), 'vayutest-')); fs.writeFileSync(path.join(up, 'accidents-x.jpg'), 'x'); fs.writeFileSync(path.join(up, 'notes.txt'), 'x');
    r = run('server.js', ['--reset-only'], Object.assign({}, env, { UPLOADS_DIR: up })); ok(r.code === 0 && /1 uploaded photo\(s\) removed\. Accounts are kept/.test(r.out), 'reset-data', r.out);
    ok((await db.collection('records').countDocuments({})) === 0 && (await all(db, 'users')).length === again.length && await db.collection('admins').countDocuments({}) === admins && await db.collection('adminAudit').countDocuments({}) >= log && (await db.collection('meta').findOne({ _id: 'epoch' })).value !== epoch && fs.existsSync(path.join(up, 'notes.txt')), 'deletes records and photos only; accounts, administrators and the activity log stay'); fs.rmSync(up, { recursive: true, force: true }); }
  { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vayutest-')); const list = [MAKERS.surveys(), MAKERS.surveys(), Object.assign(MAKERS.surveys(), { id: '../bad' })]; fs.writeFileSync(path.join(dir, 'surveys.json'), JSON.stringify(list)); fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify([{ id: 'USR-file-1', email: ' File@Example.com ', name: 'From File', rank: 'Sgt', serviceNo: 'F-1', unit: '1 Wing', command: 'WAC', passwordHash: 'scrypt$file', role: 'admin', tokenVersion: 1, createdAt: '2026-01-01T00:00:00.000Z' }, { id: 'USR-file-2', email: 'd@example.com' }]));
    r = run('importJson.js', [dir], env); ok(r.code === 0 && /surveys: 2 inserted, 0 already there, 1 skipped/.test(r.out) && /accounts: 1 inserted, 1 already there/.test(r.out), 'import-json', r.out); const u = await db.collection('users').findOne({ id: 'USR-file-1' }); ok(u && u.legacy.email === 'file@example.com' && u.status === 'active' && !u.role && !u.passwordHash, 'accounts get the new layout', u);
    r = run('importJson.js', [dir], env); ok(r.code === 0 && /surveys: 0 inserted, 2 already there/.test(r.out) && /accounts: 0 inserted, 2 already there/.test(r.out), 'a second time nothing is added', r.out); fs.rmSync(dir, { recursive: true, force: true }); }
  { const e = Object.assign({}, env, { SUPREME_ADMIN_MOBILE_NUMBER: SUPREME }); r = run('supremeAdmin.js', ['--nonsense'], e); ok(r.code === 1 && /Usage/.test(r.out), 'supreme-admin refuses unknown options', r.out); }
});
