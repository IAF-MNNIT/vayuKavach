// One-time passwords in production mode: random codes sent through the SMSC. A small web server plays the SMSC and
// keeps what it is given. Starts its own servers on throwaway databases (see _server.js).
// usage: node tests/smsc.test.js
const http = require('http');
const { ok, section, start, call, Portal, supreme, suite, sleep, SUPREME } = require('./_server');

const person = { name: 'Asha Verma', rank: 'Corporal', serviceNo: '912345-K', unit: '25 Wing', command: 'CAC' };
const KEY = 'smsc-secret-key-1'; let n = 30000000;
const number = () => '97' + String(++n);

suite('SMSC tests', async () => {
  // ---------- the pretend SMSC ----------
  const box = []; let behave = { status: 202, delay: 0 };
  const smsc = http.createServer((req, res) => { let b = ''; req.on('data', x => { b += x; }); req.on('end', () => {
    box.push({ method: req.method, auth: req.headers.authorization, body: JSON.parse(b) }); const now = behave;
    setTimeout(() => { res.writeHead(now.status, Object.assign({ 'Content-Type': 'application/json' }, now.headers)); res.end(now.reply || JSON.stringify({ id: 'm-' + box.length })); }, now.delay); }); });
  await new Promise(r => smsc.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${smsc.address().port}/send`;
  const PROD = { NODE_ENV: 'production', OTP_PROVIDER: 'smsc', OTP_FIXED_TEST_MODE: 'false', OTP_TEST_VALUE: ' ' };
  const S = await start({ env: Object.assign({}, PROD, { SMSC_ENDPOINT: url, SMSC_API_KEY: KEY, SMSC_SENDER_ID: 'IAFVYU', SMSC_TEMPLATE_ID: 'T-77', SMSC_TIMEOUT_MS: '1000' }) });
  const api = (m, p, b, h) => call(m, S.base + p, b, h);
  const ask = mobile => api('POST', '/api/auth/otp/request', { mobile });
  const enter = (mobile, challengeId, code) => api('POST', '/api/auth/otp/verify', { mobile, challengeId, code });
  const codeIn = m => (/^(\d{6}) is your one-time password/.exec(m.body.message) || [])[1];

  section('a code arrives by SMS and signs the person in');
  const m1 = number(); let c = await ask(m1), sent = box[0];
  ok(c.status === 200 && c.json.testMode === false, 'requested', c.text);
  ok(box.length === 1 && sent.method === 'POST' && sent.auth === 'Bearer ' + KEY && sent.body.to === '+91' + m1 && sent.body.from === 'IAFVYU' && sent.body.templateId === 'T-77' && sent.body.reference === c.json.challengeId, 'one message with number, sender, template and reference', sent);
  const code = codeIn(sent); ok(/^\d{6}$/.test(code || ''), 'the message starts with six digits', sent.body.message);
  ok(/valid for 5 minutes/.test(sent.body.message) && /Do not share/.test(sent.body.message), 'and says how long they are valid');
  ok(!c.text.includes(code), 'the code is not in the answer to the phone');
  let r = await enter(m1, c.json.challengeId, code === '123456' ? '654321' : '123456'); ok(r.status === 400 && r.json.code === 'OTP_INCORRECT', 'the test code 123456 does not work in production', r.text);
  r = await enter(m1, c.json.challengeId, code); ok(r.status === 200 && r.json.registrationToken, 'the code from the SMS does', r.text);
  r = await api('POST', '/api/auth/register', Object.assign({ registrationToken: r.json.registrationToken }, person)); ok(r.status === 201, 'registered', r.text);
  const codes = [code]; for (let i = 0; i < 6; i++) { await ask(number()); codes.push(codeIn(box[box.length - 1])); }
  ok(new Set(codes).size >= 6, 'every code is different', codes);

  section('the SMSC fails');
  for (const [name, b] of [['an error', { status: 500, delay: 0, reply: 'code 999999 for ' + m1 }], ['a refusal', { status: 401, delay: 0 }], ['a redirect', { status: 302, delay: 0, headers: { Location: url } }], ['no answer in time', { status: 200, delay: 1600 }]]) {
    behave = b; const m = number(), t = Date.now(); c = await ask(m);
    ok(c.status === 502 && c.json.code === 'OTP_DELIVERY_FAILED' && Date.now() - t < 1500, name + ': the person is told at once', c.text + (Date.now() - t));
    const d = await S.db.collection('otpChallenges').find({}).sort({ createdAt: -1 }).limit(1).next(); r = await enter(m, d._id, codeIn(box[box.length - 1])); ok(d.status === 'undelivered' && r.status === 400, name + ': that code cannot be used', r.text);
  }
  behave = { status: 200, delay: 0, reply: 'OK' }; c = await ask(number()); ok(c.status === 200, 'a plain-text success answer is fine', c.text);

  section('the admin portal uses the same way');
  const codeFor = async (p, mobile) => { const q = await p.post('/auth/otp/request', { mobile }); for (let i = 0; i < 20 && !(box.length && box[box.length - 1].body.reference === q.json.challengeId); i++) await sleep(50); return { q, msg: box[box.length - 1] }; };
  const one = /Temporary password:\s+(\S+)/.exec(S.run('supremeAdmin.js').out)[1];
  const A = new Portal(S); let x = await codeFor(A, SUPREME);
  ok(x.msg.body.to === '+91' + SUPREME && /admin portal/.test(x.msg.body.message), 'an SMS that names the portal', x.msg.body);
  r = await A.post('/auth/otp/verify', { mobile: SUPREME, challengeId: x.q.json.challengeId, code: codeIn(x.msg) }); ok(r.status === 200 && r.json.stage === 'password', 'the code is accepted', r.text);
  r = await A.post('/auth/password', { password: one }); ok(r.status === 200 && r.json.stage === 'change', 'then the password', r.text);
  r = await A.post('/auth/change-password', { next: 'Monsoon-River-42' }); ok(r.status === 200 && r.json.stage === 'full', 'and a password of their own', r.text);
  { const before = box.length, q = await new Portal(S).post('/auth/otp/request', { mobile: m1 }); await sleep(300);
    ok(q.status === 200 && q.json.message === x.q.json.message && Object.keys(q.json).join() === Object.keys(x.q.json).join(), "somebody who is not an administrator gets the same answer", q.text); ok(box.length === before, 'but no SMS is sent'); }
  { // a code for the app is worthless in the portal, and the other way round
    await S.db.collection('otpChallenges').deleteMany({}); c = await ask(SUPREME); const app = codeIn(box[box.length - 1]);
    r = await new Portal(S).post('/auth/otp/verify', { mobile: SUPREME, challengeId: c.json.challengeId, code: app }); ok(r.status === 400, 'an app code does not open the portal', r.text);
    const y = await codeFor(new Portal(S), SUPREME); r = await enter(SUPREME, y.q.json.challengeId, codeIn(y.msg)); ok(r.status === 400, 'a portal code does not open the app', r.text); }

  section('self-registration off: nobody can find out who has an account');
  await A.req('PATCH', '/settings', { selfRegistration: false }); await S.db.collection('otpChallenges').deleteMany({});
  behave = { status: 200, delay: 700 }; const before = box.length;
  let t = Date.now(); const known = await ask(m1); const tk = Date.now() - t; t = Date.now(); const other = number(), unknown = await ask(other); const tu = Date.now() - t;
  ok(known.status === 200 && unknown.status === 200 && known.json.message === unknown.json.message && /^If this number/.test(known.json.message), 'the same answer', known.text + unknown.text);
  ok(tk < 500 && tu < 500, 'neither waits for the SMSC', [tk, tu]);
  await sleep(900); ok(box.length === before + 1 && box[box.length - 1].body.to === '+91' + m1, 'only the registered number gets an SMS');
  r = await enter(m1, known.json.challengeId, codeIn(box[box.length - 1])); ok(r.status === 200 && r.json.token, 'which works', r.text);
  { const st = await A.get('/settings'); ok(st.status === 200 && /"provider":"smsc"/.test(st.text) && !st.text.includes(KEY) && !st.text.includes(url), 'the settings page shows the state of the SMSC without its key or address', st.text); }

  section('what the server writes to its log');
  const all = box.map(codeIn); ok(all.every(k => !new RegExp('\\b' + k + '\\b').test(S.log)), 'no codes');
  ok(!S.log.includes(KEY), 'no SMSC key'); ok(box.every(m => !S.log.includes(m.body.to.slice(3))), 'no full mobile numbers'); ok(!S.log.includes('999999'), 'nothing of what the SMSC answered');
  ok(/not sent: SMSC refused the message \(HTTP 500\)/.test(S.log) && /no answer within 1 s/.test(S.log), 'but the reason of each failure', S.log.slice(-600));
  ok(!/TEST MODE/.test(S.log), 'and no test mode');
  { const dump = JSON.stringify(await S.db.collection('otpChallenges').find({}).toArray()); ok(all.every(k => !dump.includes('"' + k + '"')) && !dump.includes(m1), 'the database holds neither codes nor numbers'); }

  section('the SMSC is not set up yet');
  for (const env of [{}, { SMSC_ENDPOINT: url }, { SMSC_API_KEY: KEY }]) {
    const N = await start({ env: Object.assign({}, PROD, env) }); r = await call('POST', N.base + '/api/auth/otp/request', { mobile: number() });
    ok(r.status === 503 && r.json.code === 'OTP_UNAVAILABLE' && /SMSC is NOT SET UP/.test(N.log), 'the server runs, says so, and gives out no codes: ' + JSON.stringify(Object.keys(env)), r.text); await N.stop();
  }
  behave = { status: 200, delay: 0 }; smsc.closeAllConnections(); smsc.close();
  c = await ask(m1); // the SMSC is switched off entirely; in discreet mode the phone still gets the neutral answer
  await sleep(300); ok(c.status === 429 || c.status === 200, 'an unreachable SMSC does not disturb the server', c.text);
  ok((await api('GET', '/api/health')).status === 200, 'which keeps running');
});
