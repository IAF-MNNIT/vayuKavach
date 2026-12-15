// Authentication primitives, built on Node's crypto only (no extra packages):
//  - passwords (administrators only; app users have none): scrypt with a 16-byte random salt and a 64-byte key,
//    compared in constant time. The cost is stored with each hash, so it can be raised later.
//  - tokens: JWT, HS256 only. The header must be exactly {"alg":"HS256","typ":"JWT"}: "none" and every other
//    algorithm are rejected, so a token cannot choose how it is verified. Each token is made for one audience
//    (`aud`) and is refused anywhere else.
const crypto = require('crypto');
const secrets = require('./secrets');

// ---------- passwords ----------
const COST = { N: 16384, r: 8, p: 5, maxmem: 64 * 1024 * 1024 };
const COST_TAG = `${COST.N}$${COST.r}$${COST.p}`;
const scrypt = (pw, salt) => new Promise((resolve, reject) => crypto.scrypt(pw, salt, 64, COST, (e, k) => (e ? reject(e) : resolve(k))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(pw), salt);
  return `scrypt$${COST_TAG}$${salt.toString('base64')}$${key.toString('base64')}`;
}
// a missing hash (stored = null) or one in another format still costs one scrypt run, so the response time
// does not reveal whether there was anything to compare with
async function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  const ok = parts.length === 6 && parts[0] === 'scrypt' && parts.slice(1, 4).join('$') === COST_TAG;
  const [salt, want] = ok ? [Buffer.from(parts[4], 'base64'), Buffer.from(parts[5], 'base64')] : [Buffer.alloc(16), Buffer.alloc(64)];
  const got = await scrypt(String(pw), salt);
  return ok && want.length === got.length && crypto.timingSafeEqual(want, got);
}

// rules for administrator passwords; `about` holds words the password must not contain (name, number)
const MIN_PASSWORD = 12;
const COMMON = /^(?:password|passw0rd|admin|administrator|welcome|qwerty|iaf|indianairforce|vayu|kavach|vayukavach|letmein|abcdef|changeme)[\W\d_]*$/i;
function checkPassword(pw, about = []) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) return `The password must be at least ${MIN_PASSWORD} characters`;
  if (pw.length > 128) return 'The password is too long (at most 128 characters)';
  if (!/\p{L}/u.test(pw) || !/\d/.test(pw)) return 'The password must contain letters and at least one number';
  if (new Set(pw).size < 5 || COMMON.test(pw)) return 'This password is too easy to guess';
  const low = pw.toLowerCase();
  if (about.some(w => typeof w === 'string' && w.trim().length >= 4 && low.includes(w.trim().toLowerCase()))) return 'The password must not contain the name or the mobile number';
  return null;
}
// a readable temporary password (no 0/O, 1/l/I), used by the server command that provisions the Supreme Admin
function temporaryPassword() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  for (;;) {
    let s = ''; for (let i = 0; i < 16; i++) s += A[crypto.randomInt(A.length)];
    s = s.match(/.{4}/g).join('-');
    if (!checkPassword(s)) return s;
  }
}

// ---------- JWT (HS256) ----------
const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const HEADER = b64({ alg: 'HS256', typ: 'JWT' });
const sign = data => secrets.hmac('jwt', data);

// claims must hold `aud` and `sub`; returns { token, expiresAt }
function issueToken(claims, seconds) {
  const now = Math.floor(Date.now() / 1000);
  const body = b64(Object.assign({}, claims, { iat: now, exp: now + seconds }));
  return { token: `${HEADER}.${body}.${sign(HEADER + '.' + body)}`, expiresAt: new Date((now + seconds) * 1000) };
}
// the payload; { expired: true } for a genuine token whose time is up; null for anything malformed, tampered,
// using another algorithm or made for another audience
function readToken(token, aud) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== HEADER) return null;
  const want = Buffer.from(sign(parts[0] + '.' + parts[1])), got = Buffer.from(parts[2]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  let p; try { p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!p || typeof p !== 'object' || p.aud !== aud || typeof p.sub !== 'string' || !Number.isInteger(p.exp)) return null;
  return p.exp <= Math.floor(Date.now() / 1000) ? { expired: true } : p;
}
function bearer(req) {
  const h = req.get('Authorization') || '';
  return /^Bearer [A-Za-z0-9_.-]+$/.test(h) ? h.slice(7) : '';
}

module.exports = { MIN_PASSWORD, hashPassword, verifyPassword, checkPassword, temporaryPassword, issueToken, readToken, bearer };
