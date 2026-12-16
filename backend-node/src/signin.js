// Signing in to the app with a mobile number and a one-time password. There are no user passwords.
//
//   requestCode  { mobile }                       -> { challengeId, expiresInSeconds, resendInSeconds, ... }
//   verifyCode   { mobile, challengeId, code }    -> a session, or { registrationRequired, registrationToken }
//   register     { registrationToken, details }   -> a session
//
// This file only decides what a proven mobile number gives access to. Codes and their limits are in otp/, how they
// reach the phone in otp/delivery.js, sessions in sessions.js.
const auth = require('./auth');
const otp = require('./otp');
const users = require('./users');
const sessions = require('./sessions');
const settings = require('./settings');
const mobiles = require('./mobile');
const { cleanProfile } = require('./profile');
const { fail, isObj } = require('./http');

const REGISTRATION_SECONDS = 900; // time to fill in the details after the code was accepted
const CLOSED = () => fail(403, 'REGISTRATION_CLOSED', 'New accounts can only be added by your administrator. Please contact your unit administrator.');
const INACTIVE = () => fail(403, 'ACCOUNT_INACTIVE', 'This account has been deactivated. Please contact your unit administrator.');

function mobileOf(body) {
  const m = mobiles.normalise(isObj(body) ? body.mobile : null);
  if (!m) throw fail(400, 'BAD_MOBILE', mobiles.MESSAGE);
  return m;
}
async function session(u) {
  const [s, st] = [await sessions.startApp(u.id), await settings.get()];
  return Object.assign({ user: users.appView(u), pollingIntervalSeconds: st.pollingIntervalSeconds }, s);
}

async function requestCode(body) {
  const mobile = mobileOf(body);
  const open = (await settings.get()).selfRegistration;
  // while people may register themselves, any number may ask for a code. Otherwise only registered numbers get one,
  // and the answer is the same for all others, so it cannot be used to find out who has an account.
  const eligible = open || !!await users.byMobile(mobile);
  const r = await otp.request({ mobile, purpose: 'app', eligible, discreet: !open });
  return Object.assign(r, { message: open ? 'A code has been sent by SMS.' : 'If this number is registered, a code has been sent by SMS.' });
}

async function verifyCode(body) {
  const mobile = mobileOf(body);
  await otp.verify({ mobile, purpose: 'app', challengeId: body.challengeId, code: body.code });
  const u = await users.byMobile(mobile);
  if (u && u.status !== 'active') throw INACTIVE();
  if (u) return session(await users.signedIn(u));
  if (!(await settings.get()).selfRegistration) throw CLOSED();
  const { token } = auth.issueToken({ aud: 'register', sub: mobile }, REGISTRATION_SECONDS);
  return { registrationRequired: true, registrationToken: token, expiresInSeconds: REGISTRATION_SECONDS };
}

async function register(body) {
  const t = auth.readToken(isObj(body) ? body.registrationToken : null, 'register');
  if (!t || t.expired) throw fail(401, 'REGISTRATION_EXPIRED', 'Please confirm your mobile number again.');
  const p = cleanProfile(body, false);
  if (p.errors.length) throw fail(400, 'INVALID', p.errors[0], { errors: p.errors });
  if (!(await settings.get()).selfRegistration) throw CLOSED();
  const u = await users.insert(p.value, { mobile: t.sub, registeredVia: 'app', verified: true });
  if (!u) throw fail(409, 'ALREADY_REGISTERED', 'This mobile number is already registered. Please sign in.');
  console.log(`  new account ${u.id}`);
  return session(await users.signedIn(u));
}

// routes of the e-mail and password sign-in, before version 2.0
const RETIRED = ['/api/auth/signup', '/api/auth/login', '/api/auth/password'];
const RETIRED_MESSAGE = 'This version of the app can no longer sign in. Please install the new version of Vayu Kavach, which uses your mobile number and a one-time password.';

module.exports = { requestCode, verifyCode, register, RETIRED, RETIRED_MESSAGE };
