// Pure sign-in logic shared by the app (AuthContext.js, AuthScreen.js, api.js, DataContext.js) and the Node tests
// (tests/app-auth.test.mjs). No React Native imports here.
//
// Signing in: mobile number -> one-time password (OTP) by SMS -> a session of about an hour. A number without an
// account also fills in the person's details. The app has no passwords.
//
// The session kept on the phone is { v, token, user, server, expiresAt, pollSeconds } and has three states:
//   live  : it has a token whose time is not up. Only now does the app send or download anything.
//   ended : its time is up (token ''). The person can keep recording on this phone; signing in again sends it.
//   none  : nobody is signed in, and the app shows the sign-in screen only.
// The server decides when a session is over. The phone's clock only saves it from asking in vain.

export const COMMANDS = ['WAC', 'SWAC', 'CAC', 'EAC', 'SAC', 'TC', 'MC'];
export const COMMAND_NAMES = { WAC: 'Western Air Command', SWAC: 'South Western Air Command', CAC: 'Central Air Command', EAC: 'Eastern Air Command', SAC: 'Southern Air Command', TC: 'Training Command', MC: 'Maintenance Command' };

export const normUrl = u => String(u || '').trim().replace(/\/+$/, '');

// ---------- mobile number ----------
// what the number field shows while typing: at most 10 digits. A pasted or autofilled "+91 98765 43210" or
// "09876543210" loses its prefix; one digit too many after a number starting with 91 does not change the number.
export function mobileInput(text) {
  let d = String(text || '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('91')) d = d.slice(2);
  else if (d.length > 10 && d.startsWith('0')) d = d.slice(1);
  return d.slice(0, 10);
}
export function mobileProblem(d) {
  if (!d) return 'Enter your mobile number';
  if (!/^[6-9]/.test(d)) return 'Indian mobile numbers start with 6, 7, 8 or 9';
  return /^\d{10}$/.test(d) ? null : 'Enter all 10 digits';
}
export function showMobile(m) {
  const d = mobileInput(m);
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : String(m || '');
}

// ---------- one-time password ----------
// digits only; when a whole SMS is pasted, the code inside it
export function codeInput(text, digits = 6) {
  const runs = String(text || '').split(/\D+/).filter(Boolean);
  return (runs.find(r => r.length === digits) || runs.join('')).slice(0, digits);
}
// what the code screen needs to remember about the code that was asked for
export function newChallenge(res, mobile, now) {
  if (!res || typeof res.challengeId !== 'string') throw badReply();
  const secs = (v, d) => (Number.isFinite(v) && v >= 0 ? v : d);
  return {
    mobile, challengeId: res.challengeId, digits: Number.isInteger(res.digits) && res.digits > 0 ? res.digits : 6, testMode: res.testMode === true, message: typeof res.message === 'string' ? res.message : '',
    expiresAt: now + secs(res.expiresInSeconds, 300) * 1000, resendAt: now + secs(res.resendInSeconds, 60) * 1000,
  };
}
export const secondsTo = (at, now) => Math.max(0, Math.ceil((at - now) / 1000));
export const clockText = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const waitText = s => (s < 100 ? `${s} second${s === 1 ? '' : 's'}` : s < 5400 ? `about ${Math.round(s / 60)} minutes` : `about ${Math.round(s / 3600)} hours`);
// after these the code that was sent is worthless: a new one is needed
export const CODE_SPENT = ['OTP_EXPIRED', 'OTP_ATTEMPTS'];
// after these, signing in starts again from the mobile number
export const START_AGAIN = ['REGISTRATION_EXPIRED', 'REGISTRATION_CLOSED', 'ALREADY_REGISTERED', 'ACCOUNT_INACTIVE'];

// ---------- session ----------
const VERSION = 2; // version 1 held an e-mail address and a 30-day token: such a session is not usable any more
export const DEFAULT_POLL = 900;
// how often a signed-in phone looks for new data by itself: 15 minutes unless the server says otherwise
export const pollSeconds = v => (Number.isInteger(v) && v >= 60 ? Math.min(v, 86400) : DEFAULT_POLL);
const isUser = u => !!u && typeof u === 'object' && typeof u.id === 'string' && !!u.id;

export function newSession(res, server, now) {
  if (!res || typeof res.token !== 'string' || !res.token || !isUser(res.user)) throw badReply();
  const secs = Number.isFinite(res.expiresInSeconds) && res.expiresInSeconds > 0 ? res.expiresInSeconds : 3600;
  return { v: VERSION, token: res.token, user: res.user, server: normUrl(server), expiresAt: now + secs * 1000, pollSeconds: pollSeconds(res.pollingIntervalSeconds) };
}
// the stored text -> a session, or null for anything missing, damaged or from version 1
export function readSession(raw) {
  let s = null; try { s = raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  if (!s || s.v !== VERSION || typeof s.token !== 'string' || !isUser(s.user) || !Number.isFinite(s.expiresAt)) return null;
  return { v: VERSION, token: s.token, user: s.user, server: normUrl(s.server), expiresAt: s.expiresAt, pollSeconds: pollSeconds(s.pollSeconds) };
}
export const isLive = (s, now = Date.now()) => !!s && !!s.token && now < s.expiresAt;
export const ended = s => Object.assign({}, s, { token: '' });
// what the server's refusal means for the session: 'ended' (its time was up), 'out' (signed out, account
// deactivated or removed), or null when the refusal has nothing to do with the session
export const lossOf = code => (code === 'SESSION_EXPIRED' ? 'ended' : code === 'AUTH_REQUIRED' || code === 'ACCOUNT_INACTIVE' ? 'out' : null);

// ---------- messages ----------
export const SIGNED_OUT = 'Signed out: entries stay on this phone until you sign in';
function badReply() { return Object.assign(new Error('Unexpected reply from server'), { code: 'BAD_REPLY' }); }

// on the sign-in and profile screens (the server's own messages are written for the person reading them)
export function authError(e) {
  if (!e) return 'Something went wrong';
  if (e.code === 'BAD_REPLY') return 'This address did not answer like a Vayu Kavach server. Check the server address (tap "Server").';
  if (e.name === 'AbortError') return 'The server did not respond. Check the server address and your connection.';
  if (!e.status) return 'Cannot reach the server. Check the server address (tap "Server") and your connection.';
  if (e.status === 401 && !e.code) return 'This server needs an access key (tap "Server").';
  if (e.code === 'RATE_LIMITED') return `Too many attempts. Try again in ${waitText(e.retryAfterSeconds || 60)}.`;
  if (e.code === 'OTP_LIMIT' && e.retryAfterSeconds) return `Too many codes were requested for this number. Try again in ${waitText(e.retryAfterSeconds)}.`;
  // a server from before version 2 does not know these addresses
  if (e.signingIn && (e.status === 404 || e.code === 'AUTH_REQUIRED')) return 'This server is an older version that cannot send one-time passwords. It must be updated first.';
  if (e.status >= 500 && !e.code) return 'The server is not ready. Please try again in a moment.';
  return e.message;
}
// in the sync status line
export function syncError(e) {
  if (e && lossOf(e.code)) return SIGNED_OUT;
  if (e && e.status === 401) return 'Server needs a valid access key (Settings)';
  if (e && e.status === 429) return 'Server busy: will sync again shortly';
  return 'Offline: data saved on device, will sync later';
}

// ---------- trying again ----------
// Minutes between attempts to send records that could not be sent: 1, 2, 4, 8, then 15. Attempts stop as soon as
// nothing is waiting, so a phone without unsent records stays silent between its regular checks.
export const retryMinutes = n => Math.min(15, Math.pow(2, Math.max(0, n)));

// ---------- personal details ----------
// The same rules as the server's (backend-node/src/profile.js), so most mistakes show before sending. Written
// without Unicode character classes, which older JavaScript engines lack: the server applies the exact rules.
export function profileProblems(p) {
  const e = {};
  const t = v => (v || '').trim();
  const bad = /[0-9<>@#$%^*_=+{}\[\]|\\~`"!?;:,()/&]/;
  if (!t(p.name)) e.name = 'Enter your name'; else if (bad.test(t(p.name))) e.name = "Letters, spaces, . ' and - only";
  if (!t(p.rank)) e.rank = 'Enter your rank'; else if (/[<>@#$%^*_=+{}\[\]|\\~`"!?;:,&']/.test(t(p.rank))) e.rank = 'Letters, digits, spaces, . ( ) / - only';
  if (!t(p.serviceNo)) e.serviceNo = 'Enter your service number'; else if (!/^[A-Za-z0-9/-]+$/.test(t(p.serviceNo))) e.serviceNo = 'Letters, digits, / and - only (no spaces)';
  if (!t(p.unit)) e.unit = 'Enter your unit'; else if (/[<>@#$%^*_=+{}\[\]|\\~`"!?;:]/.test(t(p.unit))) e.unit = 'Contains characters that are not allowed';
  if (COMMANDS.indexOf(p.command) < 0) e.command = 'Choose your command';
  return e;
}
export function cleanProfile(p) {
  return { name: p.name.trim(), rank: p.rank.trim(), serviceNo: p.serviceNo.trim(), unit: p.unit.trim(), command: p.command };
}
