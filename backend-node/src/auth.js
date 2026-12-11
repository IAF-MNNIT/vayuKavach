// Authentication primitives, built on Node's crypto only (no extra packages):
//  - passwords: scrypt (N=16384, r=8, p=1, 64-byte key, 16-byte random salt), compared in constant time
//  - tokens: JWT, HS256 only. The header must be exactly {"alg":"HS256","typ":"JWT"}: "none" and every other
//    algorithm are rejected, so a token cannot choose how it is verified.
//  - each token carries the account's token version (tv); changing or resetting a password bumps it,
//    which signs the account out everywhere.
// Secret: JWT_SECRET env (at least 32 characters), otherwise a random one generated once and kept in data/.jwt-secret.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR } = require('./store');

const TOKEN_DAYS = 30;
const SECRET_FILE = path.join(DATA_DIR, '.jwt-secret');

function loadSecret() {
  const env = process.env.JWT_SECRET || '';
  if (env) {
    if (env.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
    return { secret: env, source: 'JWT_SECRET' };
  }
  try { const s = fs.readFileSync(SECRET_FILE, 'utf8').trim(); if (s.length >= 32) return { secret: s, source: 'data/.jwt-secret' }; } catch (e) { /* first start */ }
  const s = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(SECRET_FILE, s, { mode: 0o600 });
  return { secret: s, source: 'data/.jwt-secret (generated)' };
}
const { secret: SECRET, source: SECRET_SOURCE } = loadSecret();

// ---------- passwords ----------
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const scrypt = (pw, salt) => new Promise((resolve, reject) => crypto.scrypt(pw, salt, 64, SCRYPT, (e, k) => (e ? reject(e) : resolve(k))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(pw), salt);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
// a stored hash in another format, or a missing user (stored = null), still costs one scrypt run, so response
// time does not reveal whether an email has an account
const DUMMY = 'scrypt$16384$8$1$' + Buffer.alloc(16).toString('base64') + '$' + Buffer.alloc(64).toString('base64');
async function verifyPassword(pw, stored) {
  const parts = String(stored || DUMMY).split('$');
  const ok = parts.length === 6 && parts[0] === 'scrypt' && parts[1] === String(SCRYPT.N) && parts[2] === String(SCRYPT.r) && parts[3] === String(SCRYPT.p);
  const [salt, want] = ok ? [Buffer.from(parts[4], 'base64'), Buffer.from(parts[5], 'base64')] : [Buffer.alloc(16), Buffer.alloc(64)];
  const got = await scrypt(String(pw), salt);
  return ok && !!stored && want.length === got.length && crypto.timingSafeEqual(want, got);
}

// ---------- JWT (HS256) ----------
const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const HEADER = b64({ alg: 'HS256', typ: 'JWT' });
const sign = data => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');

function issueToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ sub: user.id, tv: user.tokenVersion || 0, iat: now, exp: now + TOKEN_DAYS * 86400 });
  return `${HEADER}.${body}.${sign(HEADER + '.' + body)}`;
}
// returns the payload, or null for anything malformed, tampered, using another algorithm, or expired
function verifyToken(token) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== HEADER) return null;
  const want = Buffer.from(sign(parts[0] + '.' + parts[1])), got = Buffer.from(parts[2]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  let p; try { p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!p || typeof p !== 'object' || typeof p.sub !== 'string' || !Number.isInteger(p.tv) || !Number.isInteger(p.exp)) return null;
  if (p.exp <= Math.floor(Date.now() / 1000)) return null;
  return p;
}
function bearer(req) {
  const h = req.get('Authorization') || '';
  return /^Bearer [A-Za-z0-9_.-]+$/.test(h) ? h.slice(7) : '';
}

// a readable temporary password for admin resets (no 0/O, 1/l/I)
function tempPassword() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12); let s = '';
  for (let i = 0; i < 12; i++) s += A[bytes[i] % A.length];
  return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8);
}

// ---------- signup / profile validation ----------
const COMMANDS = ['WAC', 'SWAC', 'CAC', 'EAC', 'SAC', 'TC', 'MC'];
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[A-Za-z]{2,}$/;
const text = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '').slice(0, max + 1);
// returns { value, errors }; `partial` (profile edit) only checks the fields that are present
function cleanProfile(body, partial) {
  const errors = [], value = {};
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const field = (k, max, re, msg) => {
    if (partial && b[k] === undefined) return;
    const v = text(b[k], max);
    if (!v) errors.push(`${k} is required`);
    else if (v.length > max) errors.push(`${k} is too long (max ${max})`);
    else if (re && !re.test(v)) errors.push(msg);
    else value[k] = v;
  };
  field('name', 80, /^[\p{L}\p{M} .'-]+$/u, 'name may only contain letters, spaces, . \' and -');
  field('rank', 40, /^[\p{L}\p{N} .()/-]+$/u, 'rank contains invalid characters');
  field('serviceNo', 20, /^[A-Za-z0-9/-]+$/, 'serviceNo may only contain letters, digits, / and -');
  field('unit', 80, /^[\p{L}\p{N} .,()/&'-]+$/u, 'unit contains invalid characters');
  if (!partial || b.command !== undefined) {
    if (COMMANDS.indexOf(b.command) < 0) errors.push('command must be one of ' + COMMANDS.join(', '));
    else value.command = b.command;
  }
  return { value, errors };
}
function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters';
  if (pw.length > 128) return 'Password is too long (max 128)';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must contain at least one letter and one number';
  return null;
}
function checkEmail(e) {
  const v = typeof e === 'string' ? e.trim().toLowerCase() : '';
  return v.length <= 254 && EMAIL_RE.test(v) ? null : 'Enter a valid email address';
}

module.exports = { TOKEN_DAYS, SECRET_SOURCE, COMMANDS, hashPassword, verifyPassword, issueToken, verifyToken, bearer, tempPassword, cleanProfile, checkPassword, checkEmail };
