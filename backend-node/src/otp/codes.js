// One-time password generation and hashing. The only place in the server that creates a code or compares one.
const crypto = require('crypto');
const cfg = require('../config');
const secrets = require('../secrets');

const DIGITS = 6;
const SHAPE = /^\d{6}$/;

// the code for a new sign-in attempt: random, or OTP_TEST_VALUE in the fixed test mode (which config.js only
// allows on a development or test server)
function generate() {
  if (cfg.OTP.provider === 'fixed' && cfg.OTP.fixedTestMode && !cfg.PRODUCTION) return cfg.OTP.testValue;
  return String(crypto.randomInt(0, 10 ** DIGITS)).padStart(DIGITS, '0');
}
// Only this keyed hash is stored, bound to one challenge, number and purpose: a copy of the database reveals no
// codes, and a hash copied from one challenge to another matches nothing.
const hash = (challengeId, who, purpose, code) => secrets.hmac('otp', [challengeId, who, purpose, code].join('|'));
const matches = (stored, challengeId, who, purpose, code) => {
  const a = Buffer.from(String(stored)), b = Buffer.from(hash(challengeId, who, purpose, code));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
// stands in for the hash when nobody may sign in with this number: no code can ever match it
const unmatchable = () => crypto.randomBytes(32).toString('base64url');

module.exports = { DIGITS, SHAPE, generate, hash, matches, unmatchable };
