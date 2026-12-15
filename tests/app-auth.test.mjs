// App sign-in test: runs the mobile app's own sign-in code (mobile-app/src/store/authCore.js and api.js, the same
// functions AuthContext.js and AuthScreen.js use) on its own and against a real server on a throwaway database.
// Checks number and code entry, what is kept of a session, that nothing is sent once its time is up, that a token
// only ever goes to the server that issued it, how the app reacts when the server ends a session, and that the
// app's checks of the personal details never refuse something the server would accept.
// usage: node tests/app-auth.test.mjs          (needs a MongoDB, see _server.js)
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';
import harness from './_server.js';

const require = createRequire(import.meta.url);
const { ok, section, start, supreme, suite, sleep, ROOT } = harness;
const HERE = path.dirname(fileURLToPath(import.meta.url));
// load the app modules as ESM (the app's .js files use import/export)
const OUT = path.join(HERE, '.engine'); fs.mkdirSync(OUT, { recursive: true });
const STORE = path.join(HERE, '..', 'mobile-app', 'src', 'store');
for (const f of ['authCore', 'api']) fs.writeFileSync(path.join(OUT, f + '.mjs'), fs.readFileSync(path.join(STORE, f + '.js'), 'utf8').replace("from './authCore'", "from './authCore.mjs'"));
const load = f => import(pathToFileURL(path.join(OUT, f + '.mjs')).href);
const A = await load('authCore');
const { api, setApiKey, setApiSession, hasSession, setAuthLostHandler } = await load('api');
const serverMobile = require(path.join(ROOT, 'src', 'mobile.js'));
const serverProfile = require(path.join(ROOT, 'src', 'profile.js'));

const CODE = '123456';
const fails = async p => { try { await p; return null; } catch (e) { return e; } };
const pick = a => a[Math.floor(Math.random() * a.length)];
const number = () => pick('6789') + Array.from({ length: 9 }, () => pick('0123456789')).join('');
// a small web server that records what it is sent: what the app would show a wrong or foreign address
async function stranger(answer) {
  const seen = [];
  const s = http.createServer((req, res) => { seen.push({ url: req.url, headers: req.headers }); const a = answer(req); res.writeHead(a.status, { 'Content-Type': a.type || 'application/json' }); res.end(a.body); });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${s.address().port}`, seen, close: () => new Promise(r => { s.closeAllConnections(); s.close(r); }) };
}

suite('app-auth', async () => {
  section('mobile number entry');
  const same = [['9876543210', '9876543210'], ['+91 98765 43210', '9876543210'], ['919876543210', '9876543210'], ['09876543210', '9876543210'], ['98765-43210', '9876543210'], ['(98765) 43210', '9876543210'], ['98765', '98765'], ['', ''], [null, ''], ['98765432109999', '9876543210'],
    ['9187654321', '9187654321'], ['91876543210', '9187654321']]; // the last two: a number that itself starts with 91
  for (const [typed, want] of same) ok(A.mobileInput(typed) === want, 'mobileInput ' + typed, A.mobileInput(typed));
  ok(A.mobileProblem('') && A.mobileProblem('98765') && A.mobileProblem('5876543210') && A.mobileProblem('9876543210') === null, 'mobileProblem');
  ok(A.showMobile('+919876543210') === '+91 98765 43210', 'showMobile');
  let disagree = 0;
  for (let i = 0; i < 20000; i++) {
    const n = number(), typed = pick([n, '+91' + n, '91' + n, '0' + n, `+91 ${n.slice(0, 5)} ${n.slice(5)}`, `${n.slice(0, 5)}-${n.slice(5)}`]);
    if (A.mobileInput(typed) !== n || A.mobileProblem(A.mobileInput(typed)) || serverMobile.normalise(typed) !== '+91' + n || serverMobile.normalise(A.mobileInput(typed)) !== '+91' + n) disagree++;
    // whatever else is typed: what the app accepts, the server accepts as the same number
    const junk = Array.from({ length: Math.floor(Math.random() * 16) }, () => pick('0123456789+- ()x')).join(''), d = A.mobileInput(junk);
    if (!A.mobileProblem(d) && serverMobile.normalise(d) !== '+91' + d) disagree++;
  }
  ok(disagree === 0, '20,000 numbers: app and server agree', disagree);

  section('one-time password entry');
  for (const [typed, want] of [['123456', '123456'], ['12 34 56', '123456'], ['12a3', '123'], ['1234567', '123456'], ['Your Vayu Kavach code is 482913. It is valid for 5 minutes.', '482913'], ['<#> 902144 is your OTP', '902144'], ['', ''], [null, '']]) ok(A.codeInput(typed) === want, 'codeInput ' + typed, A.codeInput(typed));
  ok(A.codeInput('1234', 4) === '1234' && A.codeInput('12345', 4) === '1234', 'codeInput follows the number of digits the server asks for');
  ok(A.clockText(0) === '0:00' && A.clockText(9) === '0:09' && A.clockText(272) === '4:32', 'clockText');
  ok(A.waitText(1) === '1 second' && A.waitText(45) === '45 seconds' && A.waitText(900) === 'about 15 minutes' && A.waitText(86400) === 'about 24 hours', 'waitText');
  ok(A.secondsTo(1000, 5000) === 0 && A.secondsTo(5500, 5000) === 1, 'secondsTo');
  const c0 = A.newChallenge({ challengeId: 'x', digits: 6, expiresInSeconds: 300, resendInSeconds: 60, testMode: true, message: 'm' }, '9876543210', 1000);
  ok(c0.expiresAt === 301000 && c0.resendAt === 61000 && c0.testMode === true && c0.mobile === '9876543210', 'newChallenge', c0);
  for (const bad of [null, {}, 'x', { challengeId: 5 }]) { let e = null; try { A.newChallenge(bad, '9', 0); } catch (x) { e = x; } ok(e && e.code === 'BAD_REPLY', 'newChallenge refuses ' + JSON.stringify(bad)); }

  section('the stored session');
  const user = { id: 'USR-1', mobile: '+919876543210', name: 'Ravi Sharma', rank: 'Sgt', serviceNo: '1', unit: 'U', command: 'CAC' };
  const s0 = A.newSession({ token: 't', user, expiresInSeconds: 3600, pollingIntervalSeconds: 900 }, ' http://h:4000/ ', 1000000);
  ok(s0.expiresAt === 4600000 && s0.server === 'http://h:4000' && s0.pollSeconds === 900, 'newSession', s0);
  ok(A.isLive(s0, 4599999) && !A.isLive(s0, 4600000) && !A.isLive(null) && !A.isLive(A.ended(s0), 1000001), 'isLive: until the last moment, not without a token');
  ok(A.ended(s0).token === '' && A.ended(s0).user.id === 'USR-1' && !JSON.stringify(A.ended(s0)).includes('"t"'), 'ended: keeps who it was, drops the token');
  ok(JSON.stringify(A.readSession(JSON.stringify(s0))) === JSON.stringify(s0), 'readSession: what was stored');
  const old = { token: 'a.b.c', user: { id: 'U1', email: 'x@y.in', role: 'user' } };
  for (const bad of [null, '', '{', '[]', '5', JSON.stringify(old), JSON.stringify(Object.assign({}, s0, { v: 1 })), JSON.stringify(Object.assign({}, s0, { user: null })), JSON.stringify(Object.assign({}, s0, { expiresAt: 'x' })), JSON.stringify(Object.assign({}, s0, { token: 5 }))]) ok(A.readSession(bad) === null, 'readSession refuses ' + String(bad).slice(0, 40));
  for (const bad of [null, {}, { token: 't' }, { token: '', user }, { token: 't', user: {} }]) { let e = null; try { A.newSession(bad, 'http://h', 0); } catch (x) { e = x; } ok(e && e.code === 'BAD_REPLY', 'newSession refuses ' + JSON.stringify(bad)); }
  ok(A.pollSeconds(undefined) === 900 && A.pollSeconds(5) === 900 && A.pollSeconds('60') === 900 && A.pollSeconds(1800) === 1800 && A.pollSeconds(1e9) === 86400, 'pollSeconds: 15 minutes unless the server sends something sensible');
  ok(A.lossOf('SESSION_EXPIRED') === 'ended' && A.lossOf('AUTH_REQUIRED') === 'out' && A.lossOf('ACCOUNT_INACTIVE') === 'out' && A.lossOf('RATE_LIMITED') === null && A.lossOf(undefined) === null, 'lossOf');
  ok([0, 1, 2, 3, 4, 50].map(A.retryMinutes).join() === '1,2,4,8,15,15', 'retryMinutes');

  section('personal details: the app and the server');
  const good = { name: 'Ravi Sharma', rank: 'Sgt', serviceNo: '912345-K', unit: '12 Wing AF', command: 'CAC' };
  ok(Object.keys(A.profileProblems(good)).length === 0, 'good details pass');
  ok(Object.keys(A.profileProblems({})).length === 5 && Object.keys(A.profileProblems({ name: ' ', rank: ' ', serviceNo: ' ', unit: ' ' })).length === 5, 'all five are required');
  ok(A.COMMANDS.join() === serverProfile.COMMANDS.join() && A.COMMANDS.every(c => A.COMMAND_NAMES[c]), 'the same commands');
  const chars = 'abcXYZ 0189.,()/&\'-<>@#$%^*_=+{}[]|\\~`"!?;:éßरवि'.split('');
  let refusedGood = 0, passedBad = 0;
  for (let i = 0; i < 20000; i++) {
    const word = () => Array.from({ length: 1 + Math.floor(Math.random() * 6) }, () => pick(chars)).join('');
    const p = Object.assign({}, good, { [pick(['name', 'rank', 'serviceNo', 'unit'])]: word() });
    const app = Object.keys(A.profileProblems(p)).length === 0, srv = serverProfile.cleanProfile(A.cleanProfile(p), false).errors.length === 0;
    if (srv && !app) refusedGood++;
    if (app && !srv) passedBad++;
  }
  ok(refusedGood === 0, '20,000 details: the app never refuses what the server accepts', refusedGood);
  ok(passedBad === 0, 'and lets nothing through that the server refuses', passedBad);
  const hindi = { name: 'रवि शर्मा', rank: 'सार्जेंट', serviceNo: '912345-K', unit: '१२ विंग', command: 'CAC' };
  ok(!Object.keys(A.profileProblems(hindi)).length && !serverProfile.cleanProfile(hindi, false).errors.length, 'details in Hindi are accepted by both');

  section('messages');
  const err = (status, code, extra) => Object.assign(new Error('server text'), { status, code }, extra);
  ok(/Cannot reach/.test(A.authError(new TypeError('Network request failed'))), 'no network');
  ok(/did not respond/.test(A.authError(Object.assign(new Error('x'), { name: 'AbortError' }))), 'timeout');
  ok(/access key/.test(A.authError(err(401))), 'access key missing or wrong');
  ok(/45 seconds/.test(A.authError(err(429, 'RATE_LIMITED', { retryAfterSeconds: 45 }))) && /about 30 minutes/.test(A.authError(err(429, 'OTP_LIMIT', { retryAfterSeconds: 1800 }))), 'limits say how long to wait');
  ok(A.authError(err(400, 'OTP_INCORRECT')) === 'server text' && A.authError(err(403, 'ACCOUNT_INACTIVE')) === 'server text', 'the server explains itself');
  ok(/not ready/.test(A.authError(err(502))) && A.authError(err(502, 'OTP_DELIVERY_FAILED')) === 'server text', 'a proxy error page is not shown as it is');
  ok(A.syncError(err(401, 'SESSION_EXPIRED')) === A.SIGNED_OUT && /access key/.test(A.syncError(err(401))) && /busy/.test(A.syncError(err(429, 'RATE_LIMITED'))) && /^Offline/.test(A.syncError(new Error('x'))), 'sync status line');

  section('against a real server: a new number');
  const lost = []; setAuthLostHandler((code, message) => lost.push({ code, message }));
  const srv = await start({ env: { OTP_RESEND_SECONDS: '1', POLLING_INTERVAL_SECONDS: '600' } });
  const url = srv.base + '/'; // typed with a slash at the end
  setApiKey('wrong');
  let e = await fails(api.otpRequest(url, number()));
  ok(e && e.status === 401 && !e.code && /access key/.test(A.authError(e)), 'wrong access key', e && e.message);
  setApiKey(' test-key ');
  e = await fails(api.otpRequest(url, '12345'));
  ok(e && e.code === 'BAD_MOBILE', 'bad number', e && e.code);
  const ravi = number();
  const signUp = async (mobile, details = good) => {
    const c = A.newChallenge(await api.otpRequest(url, mobile), mobile, Date.now());
    const r = await api.otpVerify(url, mobile, c.challengeId, CODE);
    const res = r.registrationRequired ? await api.register(url, Object.assign({ registrationToken: r.registrationToken }, A.cleanProfile(details))) : r;
    const s = A.newSession(res, url, Date.now()); setApiSession(s); return s;
  };
  const ch = A.newChallenge(await api.otpRequest(url, ravi), ravi, Date.now());
  ok(ch.digits === 6 && ch.testMode === true && A.secondsTo(ch.expiresAt, Date.now()) > 290, 'challenge', ch);
  e = await fails(api.otpVerify(url, ravi, ch.challengeId, '000000'));
  ok(e && e.code === 'OTP_INCORRECT' && e.attemptsLeft === 4 && /4 tries left/.test(A.authError(e)), 'wrong code says how many tries are left', e && e.message);
  e = await fails(api.otpRequest(url, ravi));
  ok(e === null || (e.code === 'OTP_RESEND_WAIT' && e.retryAfterSeconds >= 1), 'asking again at once', e && e.code);
  await sleep(1100);
  let s = await signUp(ravi);
  ok(s.user.mobile === '+91' + ravi && s.user.name === 'Ravi Sharma' && s.pollSeconds === 600 && s.server === srv.base, 'registered and signed in; the polling interval comes from the server', s);
  ok(hasSession() && typeof (await api.rev(url)).rev === 'number' && (await api.me(url)).user.id === s.user.id, 'the session opens the API');
  ok((await api.updateMe(url, { unit: '7 Wing' })).user.unit === '7 Wing', 'profile change');
  e = await fails(api.updateMe(url, { name: '<b>' }));
  ok(e && e.status === 400 && e.errors && e.errors.length === 1 && lost.length === 0, 'a refused change does not end the session');

  section('signing out');
  const before = s.token;
  await api.logout(s.server, s.token); setApiSession(null);
  ok(!hasSession(), 'the app has no session');
  setApiSession(Object.assign({}, s)); // a copy of the token kept by someone else
  e = await fails(api.rev(url));
  ok(e && e.code === 'AUTH_REQUIRED' && lost.length === 1 && lost[0].code === 'AUTH_REQUIRED', 'the server refuses the old token and the app is told', lost);
  lost.length = 0;
  await sleep(1100);
  s = await signUp(ravi);
  ok(s.user.unit === '7 Wing' && s.token !== before, 'signing in again: same account, no registration, new token');

  section('only the server that issued a token sees it');
  const other = await stranger(() => ({ status: 200, body: '{"ok":true,"service":"iaf-safety-api"}' }));
  await api.health(other.base); await fails(api.syncV2(other.base, { cursor: 0, records: {} }));
  ok(other.seen.length === 2 && other.seen.every(r => !r.headers.authorization), 'another address gets no token', other.seen.map(r => r.headers.authorization));
  const full = await api.health(url);
  ok(full.counts && typeof full.rev === 'number', 'our own server still does');
  await other.close();

  section('time is up');
  const real = Date.now;
  Date.now = () => real() + 3601000; // an hour later on this phone
  ok(!hasSession(), 'an hour later there is no session');
  e = await fails(api.rev(url));
  ok(e && e.code === 'AUTH_REQUIRED' && lost.length === 0, 'a request then carries no token (and the server refuses it)', e && e.code);
  e = await fails(api.syncV2(url, { cursor: 0, records: {} }));
  ok(e && e.status === 401, 'nothing can be uploaded', e && e.status);
  Date.now = real;
  ok(hasSession(), '(clock back)');

  section('a late answer does not end a newer session');
  const first = s;
  await api.logout(first.server, first.token); setApiSession(first);
  const late = fails(api.rev(url)); // goes out with the old token
  setApiSession(Object.assign({}, first, { token: 'newer' }));
  e = await late;
  ok(e && e.code === 'AUTH_REQUIRED' && lost.length === 0, 'the refusal of the old token is ignored', lost);

  section('deactivated and removed by an administrator');
  const boss = await supreme(srv);
  await sleep(1100); s = await signUp(ravi);
  ok((await boss.post(`/users/${s.user.id}/deactivate`, { reason: 'left the unit' })).status === 200, 'deactivated in the portal');
  e = await fails(api.rev(url));
  ok(e && e.code === 'ACCOUNT_INACTIVE' && lost.length === 1 && A.lossOf(lost[0].code) === 'out' && /deactivated/.test(lost[0].message), 'the app is signed out and told why', lost);
  lost.length = 0; setApiSession(null); await sleep(1100);
  const c2 = await api.otpRequest(url, ravi); e = await fails(api.otpVerify(url, ravi, c2.challengeId, CODE));
  ok(e && e.code === 'ACCOUNT_INACTIVE' && A.START_AGAIN.includes(e.code), 'and cannot sign in again', e && e.code);
  await boss.req('DELETE', `/users/${s.user.id}`, {});
  await boss.req('PATCH', '/settings', { selfRegistration: false });
  await sleep(1100);
  const c3 = await api.otpRequest(url, ravi); e = await fails(api.otpVerify(url, ravi, c3.challengeId, CODE));
  ok(e && ['OTP_INCORRECT', 'REGISTRATION_CLOSED'].includes(e.code), 'self-registration switched off: a removed person stays out', e && e.code);
  ok(/^If /.test(A.newChallenge(c3, ravi, 0).message), 'and the app does not claim that a code was sent', c3.message);
  await srv.stop();

  section('a short session on the server');
  const brief = await start({ env: { SESSION_EXPIRY_SECONDS: '2' } });
  const mobile = number();
  const cb = await api.otpRequest(brief.base, mobile), rb = await api.otpVerify(brief.base, mobile, cb.challengeId, CODE);
  const sb = A.newSession(await api.register(brief.base, Object.assign({ registrationToken: rb.registrationToken }, good)), brief.base, Date.now());
  ok(sb.expiresAt - Date.now() <= 2000 && sb.pollSeconds === 900, 'the phone knows when it ends; 15 minutes between checks by default', sb.pollSeconds);
  setApiSession(Object.assign({}, sb, { expiresAt: Date.now() + 1e9 })); // this phone's clock is far behind
  ok(typeof (await api.rev(brief.base)).rev === 'number', 'works while the session lasts');
  await sleep(2300);
  e = await fails(api.rev(brief.base));
  ok(e && e.code === 'SESSION_EXPIRED' && lost.length === 1 && A.lossOf(lost[0].code) === 'ended', 'the server ends it whatever the phone believes', lost);
  await brief.stop(); lost.length = 0; setApiSession(null);

  section('not a Vayu Kavach server of this version');
  const v1 = await stranger(() => ({ status: 401, body: '{"error":"Please sign in","code":"AUTH_REQUIRED"}' })); // how version 1 answers an address it does not know
  e = await fails(api.otpRequest(v1.base, mobile)); ok(/older version/.test(A.authError(e)), 'version 1 server', A.authError(e)); await v1.close();
  const web = await stranger(() => ({ status: 200, type: 'text/html', body: '<html>router</html>' }));
  const reply = await api.otpRequest(web.base, mobile); let bad = null; try { A.newChallenge(reply, mobile, 0); } catch (x) { bad = x; }
  ok(bad && /did not answer like a Vayu Kavach server/.test(A.authError(bad)), 'some other web page'); await web.close();
  e = await fails(api.otpRequest(web.base, mobile)); ok(/Cannot reach/.test(A.authError(e)), 'nothing there', A.authError(e));
});
