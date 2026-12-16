// One-time passwords for both sign-ins (purpose 'app' and 'admin'). This module decides when a code may be asked
// for and whether an entered code is right. It does not know how codes are sent (delivery.js), how they are made
// (codes.js) or what a correct code gives access to (signin.js, admin/signin.js).
//
// Every request creates a challenge with a random id that the client must send back with the code:
//   otpChallenges { _id, who, purpose, codeHash, attempts, status, createdAt, expiresAt, purgeAt }
//   status: active -> used | locked (too many wrong codes) | replaced (a newer one was asked for) | undelivered
// `who` is a keyed hash of the mobile number: the collection shows neither numbers nor codes.
//
// Limits (config.js): one code at a time per number, a pause before the next one, a maximum per hour and per day
// per number, a maximum of wrong entries per code, and (in the routes) a maximum of requests per client address.
const crypto = require('crypto');
const cfg = require('../config');
const db = require('../db');
const secrets = require('../secrets');
const mobiles = require('../mobile');
const codes = require('./codes');
const delivery = require('./delivery');
const { fail, withLock } = require('../http');

const HOUR = 3600000, DAY = 24 * HOUR;
const ID_RE = /^[A-Za-z0-9_-]{32}$/;
const col = () => db.col('otpChallenges');
const whoIs = mobile => secrets.hmac('otp-number', mobile);

// Ask for a code. `eligible` false: nobody may sign in with this number, so nothing is sent, but the answer is
// the same as for any other number (a caller cannot find out which numbers have an account). `discreet`: also
// do not wait for the delivery, because the time it takes would give the same thing away.
async function request({ mobile, purpose, eligible, discreet }) {
  if (!delivery.ready()) throw fail(503, 'OTP_UNAVAILABLE', 'The server cannot send SMS codes yet. Please contact your administrator.');
  const who = whoIs(mobile);
  return withLock('otp|' + who, async () => {
    const now = Date.now();
    const recent = await col().find({ who, purpose, createdAt: { $gt: new Date(now - DAY) } }, { projection: { createdAt: 1 } }).sort({ createdAt: -1 }).limit(cfg.OTP.maxPerDay).toArray();
    const at = recent.map(d => d.createdAt.getTime());
    const wait = until => Math.max(1, Math.ceil((until - now) / 1000));
    if (at.length && at[0] + cfg.OTP.resendSeconds * 1000 > now) {
      const s = wait(at[0] + cfg.OTP.resendSeconds * 1000);
      throw fail(429, 'OTP_RESEND_WAIT', `Please wait ${s} second${s === 1 ? '' : 's'} before asking for another code.`, { retryAfterSeconds: s });
    }
    const inHour = at.filter(t => t > now - HOUR);
    if (inHour.length >= cfg.OTP.maxPerHour) throw fail(429, 'OTP_LIMIT', 'Too many codes were requested for this number. Try again later.', { retryAfterSeconds: wait(inHour[cfg.OTP.maxPerHour - 1] + HOUR) });
    if (at.length >= cfg.OTP.maxPerDay) throw fail(429, 'OTP_LIMIT', 'Too many codes were requested for this number today. Try again tomorrow.', { retryAfterSeconds: wait(at[cfg.OTP.maxPerDay - 1] + DAY) });

    const id = crypto.randomBytes(24).toString('base64url');
    const code = codes.generate();
    await col().updateMany({ who, purpose, status: 'active' }, { $set: { status: 'replaced' } });
    await col().insertOne({
      _id: id, who, purpose, codeHash: eligible ? codes.hash(id, who, purpose, code) : codes.unmatchable(), attempts: 0, status: 'active',
      createdAt: new Date(now), expiresAt: new Date(now + cfg.OTP.expirySeconds * 1000), purgeAt: new Date(now + DAY),
    });
    if (eligible) {
      const sent = delivery.send({ mobile, code, purpose, ttlSeconds: cfg.OTP.expirySeconds, reference: id }).catch(async e => {
        console.error(`  one-time password for ${mobiles.mask(mobile)} not sent: ${e.message}`);
        if (!discreet) await col().updateOne({ _id: id, status: 'active' }, { $set: { status: 'undelivered' } }).catch(() => {});
        throw fail(502, 'OTP_DELIVERY_FAILED', 'The SMS could not be sent. Please try again in a minute.');
      });
      if (discreet) sent.catch(() => {}); else await sent;
    }
    return { challengeId: id, digits: codes.DIGITS, expiresInSeconds: cfg.OTP.expirySeconds, resendInSeconds: cfg.OTP.resendSeconds, testMode: delivery.testMode };
  });
}

// Check an entered code. Resolves when it is right (the challenge is then used up); throws otherwise.
async function verify({ mobile, purpose, challengeId, code }) {
  if (typeof code !== 'string' || !codes.SHAPE.test(code)) throw fail(400, 'OTP_FORMAT', `The code must be exactly ${codes.DIGITS} digits.`);
  if (typeof challengeId !== 'string' || !ID_RE.test(challengeId)) throw fail(400, 'OTP_EXPIRED', 'This code is no longer valid. Ask for a new one.');
  const who = whoIs(mobile);
  // the attempt is counted before the code is compared, in one database operation, so parallel guesses cannot
  // get more tries than allowed
  const open = { _id: challengeId, who, purpose, status: 'active' };
  const c = await col().findOneAndUpdate(Object.assign({ expiresAt: { $gt: new Date() }, attempts: { $lt: cfg.OTP.maxAttempts } }, open), { $inc: { attempts: 1 } }, { returnDocument: 'after' });
  if (!c) {
    const old = await col().findOne({ _id: challengeId, who, purpose }, { projection: { status: 1, attempts: 1 } });
    if (old && (old.status === 'locked' || old.attempts >= cfg.OTP.maxAttempts)) throw fail(429, 'OTP_ATTEMPTS', 'Too many wrong codes. Ask for a new one.');
    throw fail(400, 'OTP_EXPIRED', 'This code is no longer valid. Ask for a new one.');
  }
  if (codes.matches(c.codeHash, challengeId, who, purpose, code)) {
    const used = await col().updateOne(open, { $set: { status: 'used' }, $unset: { codeHash: '' } });
    if (used.modifiedCount === 1) return;
    throw fail(400, 'OTP_EXPIRED', 'This code is no longer valid. Ask for a new one.'); // used by a parallel request
  }
  const left = cfg.OTP.maxAttempts - c.attempts;
  if (left > 0) throw fail(400, 'OTP_INCORRECT', `Incorrect code. ${left} ${left === 1 ? 'try' : 'tries'} left.`, { attemptsLeft: left });
  await col().updateOne(open, { $set: { status: 'locked' }, $unset: { codeHash: '' } });
  throw fail(429, 'OTP_ATTEMPTS', 'Too many wrong codes. Ask for a new one.');
}

module.exports = { request, verify, status: delivery.status, testMode: delivery.testMode, DIGITS: codes.DIGITS };
