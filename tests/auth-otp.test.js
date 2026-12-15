// Signing in to the app: mobile number, one-time password, registration, sessions. Starts its own servers on
// throwaway databases (see _server.js).
// usage: node tests/auth-otp.test.js
const { spawnSync } = require('child_process');
const { ok, section, start, run, envFor, newDb, call, Portal, supreme, suite, sleep, ROOT, TEST_MODE } = require('./_server');

const person = { name: 'Asha Verma', rank: 'Corporal', serviceNo: '912345-K', unit: '25 Wing', command: 'CAC' };
let n = 20000000;
const number = () => '98' + String(++n);

suite('Auth (app) tests', async () => {
  // ---------------------------------------------------------------- settings
  section('settings: the fixed code can only be switched on deliberately');
  const { name } = await newDb();
  const check = env => { const r = spawnSync(process.execPath, ['-e', "require('./src/config').check(); console.log('ACCEPTED ' + require('./src/otp/codes').generate())"], { cwd: ROOT, env: envFor(name, Object.assign({ NODE_ENV: ' ', OTP_PROVIDER: ' ', OTP_FIXED_TEST_MODE: ' ', OTP_TEST_VALUE: ' ' }, env)), encoding: 'utf8' }); return { accepted: /ACCEPTED/.test(r.stdout), code: (/ACCEPTED (\d+)/.exec(r.stdout) || [])[1], out: r.stdout + r.stderr }; };
  const fixed = { OTP_PROVIDER: 'fixed', OTP_FIXED_TEST_MODE: 'true' };
  for (const env of ['development', 'test']) { const r = check(Object.assign({ NODE_ENV: env }, fixed)); ok(r.accepted && r.code === '123456', `${env} + both switches: the code is 123456 by default`, r.out); }
  ok(check(Object.assign({ NODE_ENV: 'test', OTP_TEST_VALUE: '654321' }, fixed)).code === '654321', 'OTP_TEST_VALUE changes the test code');
  for (const env of ['production', ' ', 'prod', 'Development ', 'staging', 'TEST']) ok(!check(Object.assign({ NODE_ENV: env }, fixed)).accepted, `refused with NODE_ENV="${env}"`);
  ok(!check({ NODE_ENV: 'production', OTP_FIXED_TEST_MODE: 'true' }).accepted, 'production refuses OTP_FIXED_TEST_MODE=true even with the SMSC');
  ok(!check({ NODE_ENV: 'test', OTP_PROVIDER: 'fixed' }).accepted, 'refused without OTP_FIXED_TEST_MODE');
  ok(!check({ NODE_ENV: 'test', OTP_FIXED_TEST_MODE: 'true' }).accepted, 'refused without OTP_PROVIDER=fixed');
  for (const v of ['1234', '12345', '1234567', '12345a', '12 456']) ok(!check(Object.assign({ NODE_ENV: 'test', OTP_TEST_VALUE: v }, fixed)).accepted, `test code "${v}" refused: exactly six digits`);
  { const r = check({ NODE_ENV: 'production' }); ok(r.accepted && /^\d{6}$/.test(r.code), 'production with the SMSC: six random digits', r.out);
    const seen = new Set(Array.from({ length: 5 }, () => check({ NODE_ENV: 'production' }).code)); ok(seen.size >= 4, 'random codes differ', [...seen]); }
  ok(!check({ NODE_ENV: 'production', OTP_PROVIDER: 'carrier-pigeon' }).accepted, 'unknown OTP_PROVIDER refused');
  ok(!check({ NODE_ENV: 'production', SESSION_EXPIRY_SECONDS: 'an hour' }).accepted, 'SESSION_EXPIRY_SECONDS must be a number');
  ok(!check({ NODE_ENV: 'production', SUPREME_ADMIN_MOBILE_NUMBER: '12345' }).accepted, 'invalid SUPREME_ADMIN_MOBILE_NUMBER refused');
  { const r = run('server.js', [], envFor(name, Object.assign({ NODE_ENV: 'production' }, fixed))); ok(r.code === 1 && /production server must use OTP_PROVIDER=smsc/.test(r.out), 'a production server with the test code does not start', r.out); }

  // ---------------------------------------------------------------- request + verify
  let S = await start({ env: { OTP_RESEND_SECONDS: '2' } });
  const api = (m, p, b, h) => call(m, S.base + p, b, h);
  const ask = mobile => api('POST', '/api/auth/otp/request', { mobile });
  const enter = (mobile, challengeId, code) => api('POST', '/api/auth/otp/verify', { mobile, challengeId, code });
  const register = (registrationToken, extra) => api('POST', '/api/auth/register', Object.assign({ registrationToken }, person, extra));
  const H = token => ({ Authorization: 'Bearer ' + token });
  const codes = S.db.collection('otpChallenges'), users = S.db.collection('users'), sessions = S.db.collection('sessions');
  async function join(mobile, extra) { const c = await ask(mobile); const v = await enter(mobile, c.json.challengeId, '123456'); return v.json.registrationRequired ? register(v.json.registrationToken, extra) : v; }

  section('mobile number and code');
  for (const bad of ['', '12345', '1234567890', '5876543210', '987654321', '98765432101', '+1 987 654 3210', '98765abcde', null, 9876543210, {}, ['9876543210'], 'x'.repeat(500)]) { const r = await ask(bad); ok(r.status === 400 && r.json.code === 'BAD_MOBILE', 'refused: ' + JSON.stringify(bad).slice(0, 30), r.text); }
  const m1 = number();
  const c1 = await ask(m1);
  ok(c1.status === 200 && c1.json.digits === 6 && c1.json.testMode === true && c1.json.expiresInSeconds === 300, 'a code can be requested', c1.text);
  ok(!/123456/.test(c1.text) && !/codeHash|"code"/.test(c1.text), 'the answer does not contain the code');
  { const d = await codes.findOne({ _id: c1.json.challengeId }); ok(d && !JSON.stringify(d).includes('123456') && !JSON.stringify(d).includes(m1), 'the database holds neither the code nor the number', d); }
  let r = await enter(m1, c1.json.challengeId, '1234'); ok(r.status === 400 && r.json.code === 'OTP_FORMAT', 'the old four-digit 1234 is refused', r.text);
  for (const bad of ['12345', '1234567', '12345x', ' 123456', 123456, null, ['123456'], { $ne: '' }]) { r = await enter(m1, c1.json.challengeId, bad); ok(r.status === 400 && r.json.code === 'OTP_FORMAT', 'not six digits: ' + JSON.stringify(bad), r.text); }
  r = await enter(m1, c1.json.challengeId, '000000'); ok(r.status === 400 && r.json.code === 'OTP_INCORRECT' && r.json.attemptsLeft === 4, 'a wrong code is refused and counted', r.text);
  r = await enter(number(), c1.json.challengeId, '123456'); ok(r.status === 400, "a code does not work for another number", r.text);
  for (const id of ['', 'x', { $ne: 1 }, null, 'A'.repeat(32)]) { r = await enter(m1, id, '123456'); ok(r.status === 400 && r.json.code === 'OTP_EXPIRED', 'unknown challenge id ' + JSON.stringify(id), r.text); }
  r = await enter('+91 ' + m1.slice(0, 5) + '-' + m1.slice(5), c1.json.challengeId, '123456');
  ok(r.status === 200 && r.json.registrationRequired === true && r.json.token === undefined, 'the right code (same number written differently) leads to registration', r.text);
  const reg = r.json.registrationToken;
  r = await enter(m1, c1.json.challengeId, '123456'); ok(r.status === 400 && r.json.code === 'OTP_EXPIRED', 'a code works only once', r.text);

  section('registration');
  r = await api('GET', '/api/rev', undefined, H(reg)); ok(r.status === 401, 'a registration token is not a session');
  r = await register('nonsense'); ok(r.status === 401 && r.json.code === 'REGISTRATION_EXPIRED', 'registration needs a confirmed number', r.text);
  r = await register(reg, { command: 'XYZ', name: '<script>' }); ok(r.status === 400 && r.json.errors.length === 2, 'details are checked', r.text);
  r = await register(reg, { role: 'admin', status: 'removed', mobile: '9999999999', id: 'USR-mine' });
  ok(r.status === 201 && r.json.token && r.json.user.mobile === '+91' + m1 && r.json.pollingIntervalSeconds === 900 && r.json.expiresInSeconds === 3600, 'registered and signed in', r.text);
  const t1 = r.json.token, u1 = await users.findOne({ mobile: '+91' + m1 });
  ok(u1 && u1.status === 'active' && u1.role === undefined && u1.id !== 'USR-mine' && u1.registeredVia === 'app', 'fields a client may not set are ignored', u1);
  ok(u1 && !('passwordHash' in u1) && !('email' in u1), 'no password and no e-mail address are stored');
  ok(u1 && /^\d{4}-\d\d-\d\d$/.test(u1.lastLoginOn), 'the last sign-in is kept as a date, not a time', u1 && u1.lastLoginOn);
  r = await register(reg); ok(r.status === 409 && r.json.code === 'ALREADY_REGISTERED', 'a number can register only once', r.text);
  ok(Object.keys(r.json).every(k => k === 'error' || k === 'code'), 'nothing about the existing account is revealed');

  const stays = (await join(number())).json.token; // used below, across a restart

  section('asking again, limits and expiry');
  r = await ask(m1); ok(r.status === 429 && r.json.code === 'OTP_RESEND_WAIT' && r.json.retryAfterSeconds >= 1 && r.headers.get('retry-after'), 'a pause is needed before the next code', r.text);
  await sleep(2100);
  const c2 = await ask(m1); ok(c2.status === 200, 'after the pause a new code can be requested', c2.text);
  await sleep(2100);
  const c3 = await ask(m1);
  r = await enter(m1, c2.json.challengeId, '123456'); ok(r.status === 400 && r.json.code === 'OTP_EXPIRED', 'an older code stops working when a new one is sent', r.text);
  await codes.updateOne({ _id: c3.json.challengeId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  r = await enter(m1, c3.json.challengeId, '123456'); ok(r.status === 400 && r.json.code === 'OTP_EXPIRED', 'an expired code is refused', r.text);
  { const d = await codes.findOne({ _id: c3.json.challengeId }); ok(d.attempts === 0 && d.status === 'active', 'and is not used up by the attempt'); }
  const m2 = number(), c4 = await ask(m2);
  for (let i = 4; i >= 1; i--) { r = await enter(m2, c4.json.challengeId, '00000' + i); ok(r.json.attemptsLeft === i, `${i} tries left`, r.text); }
  r = await enter(m2, c4.json.challengeId, '000009'); ok(r.status === 429 && r.json.code === 'OTP_ATTEMPTS', 'the fifth wrong code locks the challenge', r.text);
  r = await enter(m2, c4.json.challengeId, '123456'); ok(r.status === 429 && r.json.code === 'OTP_ATTEMPTS', 'then even the right code is refused', r.text);
  { const m = number(), c = await ask(m); const all = await Promise.all(Array.from({ length: 30 }, (_, i) => enter(m, c.json.challengeId, String(200000 + i)))); ok(all.filter(x => x.json.code === 'OTP_INCORRECT').length === 4 && all.every(x => x.status !== 200), 'thirty guesses at once get no extra tries', all.map(x => x.json.code)); }
  { const m = number(), c = await ask(m); const all = await Promise.all(Array.from({ length: 10 }, () => enter(m, c.json.challengeId, '123456'))); ok(all.filter(x => x.status === 200).length === 1, 'the right code ten times at once is accepted once', all.map(x => x.status)); }
  { const m = number(); const all = await Promise.all(Array.from({ length: 10 }, () => ask(m))); ok(all.filter(x => x.status === 200).length === 1, 'ten requests at once send one code', all.map(x => x.status)); }
  { // the hourly and daily limits, by moving earlier requests back in time
    const m = number(); let c = await ask(m); const who = (await codes.findOne({ _id: c.json.challengeId })).who;
    const old = (count, minutes) => codes.insertMany(Array.from({ length: count }, (_, i) => ({ _id: `old-${m}-${minutes}-${i}`, who, purpose: 'app', status: 'used', attempts: 1, createdAt: new Date(Date.now() - (minutes + i) * 60000), expiresAt: new Date(), purgeAt: new Date(Date.now() + 3600000) })));
    await old(5, 10); await sleep(2100); r = await ask(m);
    ok(r.status === 429 && r.json.code === 'OTP_LIMIT' && r.json.retryAfterSeconds > 60, 'at most six codes an hour per number', r.text);
    await codes.deleteMany({ who }); await old(20, 61); r = await ask(m);
    ok(r.status === 429 && r.json.code === 'OTP_LIMIT' && /today/.test(r.json.error), 'at most twenty codes a day per number', r.text);
    r = await ask(number()); ok(r.status === 200, 'other numbers are not affected'); }

  section('sessions');
  r = await api('GET', '/api/auth/me', undefined, H(t1)); ok(r.status === 200 && r.json.user.name === person.name && !/legacy|status|auditOutbox|_id/.test(r.text), 'the session works and shows only the own profile', r.text);
  r = await api('PATCH', '/api/auth/me', { unit: '40 Wing', mobile: '9999999999', status: 'removed' }, H(t1)); ok(r.status === 200 && r.json.user.unit === '40 Wing' && r.json.user.mobile === '+91' + m1, 'profile details can be changed, the number cannot', r.text);
  r = await api('GET', '/api/rev', undefined, H(t1.slice(0, -3) + 'abc')); ok(r.status === 401, 'a tampered token is refused');
  { const [h, b] = t1.split('.'); const none = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url'); r = await api('GET', '/api/rev', undefined, H(`${none}.${b}.`)); ok(r.status === 401, 'alg "none" is refused'); r = await api('GET', '/api/rev', undefined, H(`${h}.${b}.`)); ok(r.status === 401, 'a token without signature is refused'); }
  { const s = await sessions.findOne({ userId: u1.id }); ok(s && s.kind === 'app' && !('createdAt' in s), 'the session document holds no sign-in time', s); ok((await sessions.indexes()).some(i => i.expireAfterSeconds === 0), 'and MongoDB deletes it when it expires'); }
  r = await api('POST', '/api/auth/logout', {}, H(t1)); ok(r.status === 200 && !await sessions.findOne({ userId: u1.id }), 'signing out deletes the session');
  r = await api('GET', '/api/rev', undefined, H(t1)); ok(r.status === 401 && r.json.code === 'AUTH_REQUIRED', 'the token is worthless afterwards', r.text);
  r = await api('POST', '/api/v2/sync', { cursor: 0 }, H(t1)); ok(r.status === 401, 'no data is accepted or sent without a session');
  r = await api('GET', '/uploads/x.jpg', undefined, H(t1)); ok(r.status === 401, 'no photos either');
  for (const [p, b] of [['/api/auth/signup', { email: 'a@example.com', password: 'Passw0rd' }], ['/api/auth/login', { email: 'a@example.com', password: 'Passw0rd' }], ['/api/auth/password', { current: 'a', next: 'b' }]]) { r = await api('POST', p, b); ok(r.status === 410 && r.json.code === 'UPDATE_REQUIRED' && /new version/.test(r.json.error), p + ' says that the app must be updated', r.text); }
  { // a 30-day token of version 1.2, signed with the same JWT_SECRET
    const crypto = require('crypto'), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), now = Math.floor(Date.now() / 1000);
    const d = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: u1.id, tv: 0, iat: now, exp: now + 86400 }); const old = d + '.' + crypto.createHmac('sha256', S.env.JWT_SECRET).update(d).digest('base64url');
    r = await api('GET', '/api/rev', undefined, H(old)); ok(r.status === 401 && r.json.code === 'AUTH_REQUIRED', 'tokens from version 1 are no longer accepted', r.text); }

  section('a restart of the server');
  ok((await api('GET', '/api/rev', undefined, H(stays))).status === 200, 'a session before the restart');
  { const before = S.log; await S.stop(); S = await start({ env: { OTP_RESEND_SECONDS: '2' }, dbName: S.dbName }); S.log = before + S.log; }
  ok((await api('GET', '/api/rev', undefined, H(stays))).status === 200, 'is still valid after it');

  section('deactivated and removed accounts');
  const m3 = number(), j3 = await join(m3); ok(j3.status === 201, 'another person registers', j3.text);
  const A = await supreme(S), id3 = j3.json.user.id;
  r = await api('GET', '/api/rev', undefined, H(A.cookie.split('=')[1])); ok(r.status === 401, 'an admin portal session is worthless in the app API');
  { const p = new Portal(S); p.cookie = 'vk_admin=' + j3.json.token; r = await p.get('/auth/session'); ok(r.status === 401, 'an app session is worthless in the portal'); }
  r = await A.post(`/users/${id3}/deactivate`, { reason: 'Posted out' }); ok(r.status === 200 && r.json.status === 'inactive', 'an administrator deactivates the account', r.text);
  r = await api('GET', '/api/rev', undefined, H(j3.json.token)); ok(r.status === 401 && r.json.code === 'ACCOUNT_INACTIVE', 'the phone is signed out at once and told why', r.text);
  await sleep(2100);
  { const c = await ask(m3); ok(c.status === 200, 'a deactivated number gets the same first answer', c.text); r = await enter(m3, c.json.challengeId, '123456'); ok(r.status === 403 && r.json.code === 'ACCOUNT_INACTIVE' && !r.json.token, 'but cannot sign in', r.text); }
  await A.post(`/users/${id3}/activate`); await sleep(2100);
  r = await join(m3); ok(r.status === 200 && r.json.user.id === id3, 'after activation the same account signs in again', r.text);
  r = await A.req('DELETE', `/users/${id3}`, {}); ok(r.status === 200, 'the account is removed', r.text);
  ok((await api('GET', '/api/rev', undefined, H(j3.json.token))).status === 401, 'a removed account has no access');
  { const d = await users.findOne({ id: id3 }); ok(d && d.status === 'removed' && d.mobile === undefined && d.formerMobile === '+91' + m3 && d.name, 'the document is kept, the number is free again', d); }

  section('self-registration switched off');
  r = await A.req('PATCH', '/settings', { selfRegistration: false }); ok(r.status === 200 && r.json.values.selfRegistration === false, 'switched off in the portal', r.text);
  const stranger = number(), cs = await ask(stranger), ck = await ask(m1);
  ok(cs.status === 200 && ck.status === 200 && JSON.stringify(Object.keys(cs.json)) === JSON.stringify(Object.keys(ck.json)) && cs.json.message === ck.json.message, 'registered or not, the answer is the same', cs.text + ck.text);
  r = await enter(stranger, cs.json.challengeId, '123456'); ok(r.status === 400 && r.json.code === 'OTP_INCORRECT', 'no code works for an unregistered number', r.text);
  r = await enter(m1, ck.json.challengeId, '123456'); ok(r.status === 200 && r.json.token, 'registered people sign in as before', r.text);
  r = await A.post('/users', Object.assign({ mobile: stranger }, person)); ok(r.status === 201 && r.json.registeredVia === 'admin', 'an administrator adds the person', r.text);
  await sleep(2100); r = await join(stranger); ok(r.status === 200 && r.json.user.name === person.name, 'who can then sign in without registering', r.text);

  section('anonymity of mental-health responses');
  { const schema = require(ROOT + '/data/mentalSchema.json'); const rec = { id: 'MHS-anon-1', timestamp: new Date().toISOString(), source: 'app' };
    schema.sections.forEach(s => s.questions.forEach(q => { if (q.type === 'likertGroup') q.items.forEach(i => { rec[i.id] = 2; }); else if (q.type === 'likert') rec[q.id] = 2; else if (q.type === 'multi') rec[q.id] = [q.options[0]]; else if (q.options) rec[q.id] = q.options[0]; }));
    const t = r.json.token; const x = await api('POST', '/api/v2/sync', { cursor: 0, records: { mentalSurveys: [rec] } }, H(t)); ok(x.status === 200 && x.json.accepted.mentalSurveys[0] === rec.id, 'a response is accepted', x.text);
    const d = await S.db.collection('records').findOne({ kind: 'mentalSurveys' });
    ok(d && d.createdAt.toISOString().endsWith('T00:00:00.000Z') && d.data.timestamp.endsWith('T00:00:00.000Z'), 'it is stored with its date only, no time', d && [d.createdAt, d.data.timestamp]);
    ok(d && !new RegExp([r.json.user.id, stranger, person.name, person.serviceNo].join('|')).test(JSON.stringify(d)), 'and with nothing about the account');
    const g = await api('GET', '/api/mentalSurveys', undefined, H(t)); ok(g.status === 403, 'responses cannot be read back', String(g.status)); }

  section('what the server writes to its log');
  ok(!S.log.includes(m1) && !S.log.includes(m3) && !S.log.includes(stranger), 'no mobile numbers');
  ok(!/\b123456\b/.test(S.log), 'no codes');
  ok(/TEST MODE/.test(S.log), 'but a clear warning about the test mode');

  // ---------------------------------------------------------------- short times
  section('session expiry');
  const Q = await start({ env: { SESSION_EXPIRY_SECONDS: '3', OTP_EXPIRY_SECONDS: '1' } });
  const q = (m, p, b, h) => call(m, Q.base + p, b, h), mq = number();
  let c = await q('POST', '/api/auth/otp/request', { mobile: mq }); await sleep(1200);
  r = await q('POST', '/api/auth/otp/verify', { mobile: mq, challengeId: c.json.challengeId, code: '123456' }); ok(r.status === 400 && r.json.code === 'OTP_EXPIRED', 'OTP_EXPIRY_SECONDS is enforced', r.text);
  c = await q('POST', '/api/auth/otp/request', { mobile: mq }); r = await q('POST', '/api/auth/otp/verify', { mobile: mq, challengeId: c.json.challengeId, code: '123456' });
  r = await q('POST', '/api/auth/register', Object.assign({ registrationToken: r.json.registrationToken }, person)); ok(r.status === 201 && r.json.expiresInSeconds === 3, 'a session of three seconds');
  const ts = r.json.token; ok((await q('GET', '/api/rev', undefined, H(ts))).status === 200, 'valid at first');
  for (let i = 0; i < 3; i++) { await sleep(1100); r = await q('GET', '/api/rev', undefined, H(ts)); }
  ok(r.status === 401 && r.json.code === 'SESSION_EXPIRED', 'over after its time, although it was used all along', r.text);
  r = await q('POST', '/api/v2/sync', { cursor: 0 }, H(ts)); ok(r.status === 401 && r.json.code === 'SESSION_EXPIRED', 'an expired session cannot sync', r.text);

  section('requests per client address');
  const L = await start({ env: { OTP_MAX_PER_IP_PER_MINUTE: '5' } }); const answers = [];
  for (let i = 0; i < 7; i++) answers.push((await call('POST', L.base + '/api/auth/otp/request', { mobile: number() })).status);
  ok(answers.slice(0, 5).every(x => x === 200) && answers[5] === 429 && answers[6] === 429, 'one address cannot ask for codes for many numbers', answers);
  r = await call('POST', L.base + '/api/auth/otp/request', { mobile: number() }, { 'X-Forwarded-For': '1.2.3.4' }); ok(r.status === 429, 'a made-up X-Forwarded-For does not help', String(r.status));
  r = await call('POST', L.base + '/api/auth/otp/request', { mobile: number() }, { 'X-API-Key': 'wrong' }); ok(r.status === 401, 'and the access key is needed', String(r.status));
});
