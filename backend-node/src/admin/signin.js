// Signing in to the admin portal. Separate from the app's sign-in and stricter: mobile number, then a one-time
// password, then the administrator's own password. All three are needed, in this order, every time.
//
//   1. requestCode  mobile number      -> a code is sent if the number belongs to an administrator
//   2. verifyCode   code               -> a short session that can do one thing only: submit the password
//   3. password     password           -> the real session (or, with an assigned password, one that can only
//                                          choose a new password first)
//
// The answers never tell whether a number belongs to an administrator: until a correct code proves that the caller
// holds the phone, every number gets the same replies (otp/index.js). Being signed in to the app counts for
// nothing here, and these sessions count for nothing in the app.
const cfg = require('../config');
const auth = require('../auth');
const otp = require('../otp');
const sessions = require('../sessions');
const users = require('../users');
const mobiles = require('../mobile');
const admins = require('./admins');
const audit = require('./audit');
const P = require('./permissions');
const { fail, safeEq, withLock, wrap } = require('../http');

const PASSWORD_STEP_SECONDS = 300;

// ---------- the session cookie ----------
// Not readable by scripts (HttpOnly), never sent with requests from other sites (SameSite=Strict) and, over HTTPS,
// never sent in the clear and tied to this exact host (__Host-).
const nameFor = req => (req.secure ? '__Host-vk_admin' : 'vk_admin');
function setCookie(req, res, token, seconds) {
  res.setHeader('Set-Cookie', `${nameFor(req)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${req.secure ? '; Secure' : ''}`);
}
const clearCookie = (req, res) => setCookie(req, res, '', 0);
function cookieOf(req) {
  const name = nameFor(req) + '=';
  const part = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name));
  return part ? part.slice(name.length) : null;
}

// ---------- who is asking ----------
const context = (req, admin, user) => ({ actor: admin && user ? audit.actorOf(admin, user) : null, ip: req.ip || null, userAgent: req.get('User-Agent') || null });
// why an administrator account cannot be used right now, or null. Only shown after a correct one-time password.
function blocked(admin, user) {
  if (!user || user.status !== 'active' || admin.status !== 'active') return ['ADMIN_INACTIVE', 'This administrator account is deactivated.'];
  if (admin.role === P.SUPREME && !admins.isConfigured(user)) return ['SUPREME_MISMATCH', 'This number is no longer the Supreme Admin number in the server settings.'];
  if (!admin.passwordHash) return ['NO_PASSWORD', admin.role === P.SUPREME ? 'No password has been issued yet. Run "npm run supreme-admin" on the server.' : 'No password has been set for this account.'];
  return null;
}
// the administrator behind a request: { admin, user, session, can(permission) }, or null. Everything is looked up
// for every request, so a change of status or permissions works at once.
async function identify(req) {
  const session = await sessions.readAdmin(cookieOf(req));
  if (!session) return null;
  const admin = await admins.byId(session.adminId), user = admin ? await users.byId(admin.userId) : null;
  if (!admin || blocked(admin, user)) { await sessions.end(session._id); return null; }
  const have = P.held(admin);
  return { admin, user, session, can: p => have.has(p) };
}

// Middleware: a signed-in administrator whose session has reached one of `stages`. For anything but reading, the
// request must also carry the session's CSRF token.
const requireStage = stages => wrap(async (req, res, next) => {
  const me = await identify(req);
  if (!me || stages.indexOf(me.session.stage) < 0) {
    if (me && me.session.stage === 'change') throw fail(403, 'PASSWORD_CHANGE_REQUIRED', 'Choose a new password first');
    throw fail(401, 'AUTH_REQUIRED', 'Please sign in');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD' && !safeEq(req.get('X-CSRF-Token') || '', me.session.csrf)) throw fail(403, 'CSRF', 'The request could not be verified. Load the page again.');
  req.me = me; req.ctx = context(req, me.admin, me.user);
  next();
});

// what the portal may know about the signed-in administrator
function sessionView(me) {
  return {
    stage: me.session.stage, csrfToken: me.session.csrf, expiresAt: me.session.expiresAt.toISOString(), serverTime: new Date().toISOString(),
    admin: me.session.stage === 'password' ? null : {
      id: me.admin.id, userId: me.user.id, role: me.admin.role, name: me.user.name, rank: me.user.rank, unit: me.user.unit, serviceNo: me.user.serviceNo, command: me.user.command, mobile: me.user.mobile,
      permissions: [...P.held(me.admin)], lastLoginAt: me.session.lastLoginAt || null,
    },
  };
}

// ---------- the steps ----------
async function requestCode(body) {
  const mobile = mobiles.normalise(body.mobile);
  if (!mobile) throw fail(400, 'BAD_MOBILE', mobiles.MESSAGE);
  return otp.request({ mobile, purpose: 'admin', eligible: !!await admins.byMobile(mobile), discreet: true });
}

async function verifyCode(req, res, body) {
  const mobile = mobiles.normalise(body.mobile);
  if (!mobile) throw fail(400, 'BAD_MOBILE', mobiles.MESSAGE);
  const who = await admins.byMobile(mobile);
  try { await otp.verify({ mobile, purpose: 'admin', challengeId: body.challengeId, code: body.code }); }
  catch (e) {
    // worth a log entry only for numbers of administrators, and once the tries for a code are used up
    if (who && e.code === 'OTP_ATTEMPTS') await audit.record(context(req, who.admin, who.user), 'auth.failed', null, { reason: 'Too many wrong one-time passwords' }, 'failed');
    throw e;
  }
  if (!who) throw fail(400, 'OTP_EXPIRED', 'This code is no longer valid. Ask for a new one.'); // removed meanwhile
  const no = blocked(who.admin, who.user);
  if (no) {
    await audit.record(context(req, who.admin, who.user), 'auth.failed', null, { reason: no[1] }, 'denied');
    throw fail(403, no[0], no[1]);
  }
  const s = await sessions.startAdmin({ adminId: who.admin.id, userId: who.user.id, stage: 'password', seconds: PASSWORD_STEP_SECONDS });
  setCookie(req, res, s.token, PASSWORD_STEP_SECONDS);
  return sessionView({ admin: who.admin, user: who.user, session: s.session });
}

// replaces the current session by one at a later stage, with a new cookie value; lastLoginAt is the sign-in before
// this one, shown to the administrator so that a sign-in by someone else can be noticed
async function advance(req, res, admin, user, stage, lastLoginAt) {
  await sessions.end(req.me.session._id);
  const s = await sessions.startAdmin({ adminId: admin.id, userId: user.id, stage, seconds: cfg.ADMIN_SESSION_SECONDS, lastLoginAt });
  setCookie(req, res, s.token, cfg.ADMIN_SESSION_SECONDS);
  return sessionView({ admin, user, session: s.session });
}

// one try at a time per administrator, so parallel guesses cannot get past the limit
const password = (req, res, body) => withLock('password|' + req.me.admin.id, async () => {
  const admin = await admins.fresh(req.me.admin.id), user = req.me.user;
  const no = admins.current(admin) ? blocked(admin, user) : ['ADMIN_INACTIVE', 'This administrator account is deactivated.'];
  if (no) throw fail(403, no[0], no[1]);
  const lockedFor = admin.lockedUntil ? Math.ceil((Date.parse(admin.lockedUntil) - Date.now()) / 1000) : 0;
  const locked = seconds => fail(429, 'ADMIN_LOCKED', `Too many wrong passwords. Try again in ${Math.ceil(seconds / 60)} minutes.`, { retryAfterSeconds: seconds });
  if (lockedFor > 0) throw locked(lockedFor);
  if (!await auth.verifyPassword(typeof body.password === 'string' ? body.password.slice(0, 200) : '', admin.passwordHash)) {
    const left = await admins.wrongPassword(admin);
    await audit.record(req.ctx, left ? 'auth.failed' : 'auth.locked', null, left ? { reason: 'Wrong password', triesLeft: left } : { minutes: admins.LOCK_MINUTES }, 'failed');
    if (!left) { await sessions.endAllOfAdmin(admin.id); clearCookie(req, res); throw locked(admins.LOCK_MINUTES * 60); }
    throw fail(401, 'WRONG_PASSWORD', `Wrong password. ${left} ${left === 1 ? 'try' : 'tries'} left.`, { attemptsLeft: left });
  }
  await audit.record(req.ctx, 'auth.signin', null, admin.mustChangePassword ? { note: 'Must choose a new password' } : {});
  const after = await admins.signedIn(admin);
  return advance(req, res, after, user, after.mustChangePassword ? 'change' : 'full', admin.lastLoginAt);
});

// with an assigned password (stage 'change') or any time later (then the current password is asked again)
const changePassword = (req, res, body) => withLock('password|' + req.me.admin.id, async () => {
  const admin = await admins.fresh(req.me.admin.id);
  if (req.me.session.stage === 'full') {
    if (!await auth.verifyPassword(typeof body.current === 'string' ? body.current.slice(0, 200) : '', admin.passwordHash)) {
      const left = await admins.wrongPassword(admin);
      if (!left) { await audit.record(req.ctx, 'auth.locked', null, { minutes: admins.LOCK_MINUTES }, 'failed'); await sessions.endAllOfAdmin(admin.id); clearCookie(req, res); throw fail(401, 'AUTH_REQUIRED', 'Too many wrong passwords. Please sign in again later.'); }
      throw fail(400, 'WRONG_PASSWORD', `The current password is wrong. ${left} ${left === 1 ? 'try' : 'tries'} left.`, { attemptsLeft: left });
    }
  }
  const after = await admins.changeOwnPassword(req.ctx, admin, req.me.user, body.next);
  return advance(req, res, after, req.me.user, 'full', req.me.session.lastLoginAt);
});

async function signOut(req, res) {
  const me = await identify(req);
  if (me) {
    if (!safeEq(req.get('X-CSRF-Token') || '', me.session.csrf)) throw fail(403, 'CSRF', 'The request could not be verified. Load the page again.');
    await sessions.end(me.session._id);
    if (me.session.stage !== 'password') await audit.record(context(req, me.admin, me.user), 'auth.signout');
  }
  clearCookie(req, res);
}

module.exports = { requireStage, identify, context, sessionView, requestCode, verifyCode, password, changePassword, signOut, cookieOf, clearCookie };
