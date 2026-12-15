// Settings from environment variables. A local backend-node/.env file is loaded when present (Docker passes
// the same variables through docker-compose instead; .env files are never copied into the image).
// Secrets never live in the code. Every variable is described in .env.example and docs/CONFIGURATION.md.
//
// A wrong or unsafe value is collected in `problems`; check() (called first by the server and by every command)
// then refuses to start and lists them all.
const fs = require('fs');
const path = require('path');
const mobile = require('./mobile');

const ENV_FILE = path.join(__dirname, '..', '.env');
if (fs.existsSync(ENV_FILE) && typeof process.loadEnvFile === 'function') process.loadEnvFile(ENV_FILE);

const ROOT = path.join(__dirname, '..');
const problems = [];
const env = k => (process.env[k] || '').trim();
function int(k, def, min, max) {
  const raw = env(k); if (!raw) return def;
  const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!(n >= min && n <= max)) { problems.push(`${k} must be a whole number from ${min} to ${max}`); return def; }
  return n;
}
function flag(k) {
  const v = env(k).toLowerCase();
  if (v === '' || v === 'false' || v === '0' || v === 'no') return false;
  if (v === 'true' || v === '1' || v === 'yes') return true;
  problems.push(`${k} must be true or false`); return false;
}

// Production unless the environment explicitly says otherwise: an unset or misspelt NODE_ENV is production.
const NODE_ENV = ['development', 'test'].includes(env('NODE_ENV')) ? env('NODE_ENV') : 'production';
const PRODUCTION = NODE_ENV === 'production';
const SHORTEST = NODE_ENV === 'test' ? 1 : 60; // seconds; the automated tests cannot wait for real expiry times

// MongoDB address: MONGODB_URI as given (Atlas or any server), otherwise built from parts (Docker Compose).
// Building it here URL-encodes the user name and password, so any character is safe in them.
function mongoUri() {
  if (env('MONGODB_URI')) return env('MONGODB_URI');
  if (!env('MONGO_HOST')) return '';
  const db = env('MONGODB_DB') || 'vayu';
  const cred = env('MONGO_USER') ? encodeURIComponent(env('MONGO_USER')) + ':' + encodeURIComponent(process.env.MONGO_PASSWORD || '') + '@' : '';
  return `mongodb://${cred}${env('MONGO_HOST')}:${env('MONGO_PORT') || '27017'}/${encodeURIComponent(db)}${cred ? '?authSource=' + encodeURIComponent(db) : ''}`;
}

// ---------- one-time passwords (src/otp) ----------
// OTP_PROVIDER=smsc  : random codes, sent as SMS through the IAF SMSC (the only choice in production)
// OTP_PROVIDER=fixed : every code is OTP_TEST_VALUE and nothing is sent. For development and testing only, and
//                      only when all three agree: NODE_ENV=development or test, OTP_PROVIDER=fixed and
//                      OTP_FIXED_TEST_MODE=true. Any other combination stops the server from starting, so a
//                      leftover test setting can never go unnoticed on a production server.
const OTP = {
  provider: env('OTP_PROVIDER').toLowerCase() || 'smsc',
  fixedTestMode: flag('OTP_FIXED_TEST_MODE'),
  testValue: env('OTP_TEST_VALUE') || '123456',
  expirySeconds: int('OTP_EXPIRY_SECONDS', 300, SHORTEST, 900),
  resendSeconds: int('OTP_RESEND_SECONDS', 60, 1, 600),
  maxAttempts: int('OTP_MAX_ATTEMPTS', 5, 1, 10),
  maxPerHour: int('OTP_MAX_PER_HOUR', 6, 1, 100),
  maxPerDay: int('OTP_MAX_PER_DAY', 20, 1, 500),
  maxPerIpPerMinute: int('OTP_MAX_PER_IP_PER_MINUTE', 30, 1, 10000),
  maxPerIpPerHour: int('OTP_MAX_PER_IP_PER_HOUR', 300, 1, 100000),
};
if (OTP.provider !== 'smsc' && OTP.provider !== 'fixed') problems.push('OTP_PROVIDER must be smsc (or fixed, for testing only)');
if (PRODUCTION && (OTP.fixedTestMode || OTP.provider === 'fixed')) problems.push('The fixed test OTP is switched on (OTP_PROVIDER=fixed or OTP_FIXED_TEST_MODE=true) but NODE_ENV is not "development" or "test". A production server must use OTP_PROVIDER=smsc and OTP_FIXED_TEST_MODE=false.');
else if (OTP.provider === 'fixed' && !OTP.fixedTestMode) problems.push('OTP_PROVIDER=fixed also needs OTP_FIXED_TEST_MODE=true');
else if (OTP.provider !== 'fixed' && OTP.fixedTestMode) problems.push('OTP_FIXED_TEST_MODE=true also needs OTP_PROVIDER=fixed');
if (OTP.provider === 'fixed' && !/^\d{6}$/.test(OTP.testValue)) problems.push('OTP_TEST_VALUE must be exactly six digits');

const SMSC = {
  endpoint: env('SMSC_ENDPOINT'),
  apiKey: env('SMSC_API_KEY'),
  senderId: env('SMSC_SENDER_ID'),
  templateId: env('SMSC_TEMPLATE_ID'),
  timeoutMs: int('SMSC_TIMEOUT_MS', 10000, 1000, 60000),
};
if (SMSC.endpoint && !/^https?:\/\/[^\s/]+/i.test(SMSC.endpoint)) problems.push('SMSC_ENDPOINT must start with http:// or https://');

// ---------- the one Supreme Admin of the admin portal ----------
const SUPREME_ADMIN_MOBILE = env('SUPREME_ADMIN_MOBILE_NUMBER') ? mobile.normalise(env('SUPREME_ADMIN_MOBILE_NUMBER')) : null;
if (env('SUPREME_ADMIN_MOBILE_NUMBER') && !SUPREME_ADMIN_MOBILE) problems.push('SUPREME_ADMIN_MOBILE_NUMBER is not a valid 10-digit Indian mobile number');

const SESSION_SECONDS = int('SESSION_EXPIRY_SECONDS', 3600, SHORTEST, 86400);
const JWT_SECRET = env('JWT_SECRET'), AUDIT_SECRET = env('AUDIT_SECRET');
if (JWT_SECRET && JWT_SECRET.length < 32) problems.push('JWT_SECRET must be at least 32 characters');
if (AUDIT_SECRET && AUDIT_SECRET.length < 32) problems.push('AUDIT_SECRET must be at least 32 characters');

function check() {
  if (problems.length) throw new Error('The settings have ' + (problems.length === 1 ? 'a problem' : problems.length + ' problems') + ':\n    - ' + problems.join('\n    - '));
}

module.exports = {
  NODE_ENV, PRODUCTION, check,
  VERSION: require('../package.json').version,
  // schemas and seed files ship with the code; photos live in a separate folder (a Docker volume in production)
  DATA_DIR: path.join(ROOT, 'data'),
  UPLOADS: env('UPLOADS_DIR') || path.join(ROOT, 'data', 'uploads'),
  MONGODB_URI: mongoUri(),
  MONGODB_DB: env('MONGODB_DB') || 'vayu',
  PORT: int('PORT', 4000, 1, 65535),
  // the admin API listens on its own port, which is never published to the phones' network: only the portal's
  // web server (or the developer's own computer) can reach it
  ADMIN_API_PORT: int('ADMIN_API_PORT', 4001, 1, 65535),
  ADMIN_API_HOST: env('ADMIN_API_HOST') || '127.0.0.1',
  API_KEY: env('API_KEY'),
  CORS_ORIGIN: env('CORS_ORIGIN'),
  JWT_SECRET, AUDIT_SECRET,
  // 1 only when the API sits behind the HTTPS proxy container (and is not reachable directly): client IPs for
  // rate limiting then come from the proxy's X-Forwarded-For header
  TRUST_PROXY: env('TRUST_PROXY') === '1',
  // the same for the admin API, which is always reached through the portal's web server in Docker
  ADMIN_TRUST_PROXY: env('ADMIN_TRUST_PROXY') === '1',
  SESSION_SECONDS,
  ADMIN_SESSION_SECONDS: int('ADMIN_SESSION_EXPIRY_SECONDS', SESSION_SECONDS, SHORTEST, 86400),
  // how often a signed-in phone or portal looks for new data by itself (the portal can change it later)
  POLLING_SECONDS: int('POLLING_INTERVAL_SECONDS', 900, 60, 86400),
  SUPREME_ADMIN_MOBILE, OTP, SMSC,
};
