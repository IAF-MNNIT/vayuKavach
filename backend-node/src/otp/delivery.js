// How a one-time password reaches the person. The sign-in logic only knows this interface:
//   ready()            false when no code can be delivered at all (the SMSC is not set up)
//   send(message)      delivers { mobile, code, purpose, ttlSeconds, reference }; rejects if it could not
//   status()           for the portal's settings page: no secrets, no numbers
// OTP_PROVIDER chooses the channel. A new one (another gateway, e-mail, ...) only needs an entry in CHANNELS.
const cfg = require('../config');
const smsc = require('./smsc');

const CHANNELS = {
  smsc: { ready: smsc.configured, send: smsc.send },
  // fixed test mode: the tester already knows the code (OTP_TEST_VALUE), so there is nothing to send
  fixed: { ready: () => true, send: async () => ({ messageId: null }) },
};
const channel = CHANNELS[cfg.OTP.provider] || CHANNELS.smsc;

const last = { sentAt: null, failedAt: null, error: null };
async function send(message) {
  try {
    const r = await channel.send(message);
    last.sentAt = new Date().toISOString();
    return r;
  } catch (e) {
    last.failedAt = new Date().toISOString(); last.error = String(e && e.message ? e.message : e).slice(0, 200);
    throw e;
  }
}
const testMode = cfg.OTP.provider === 'fixed';
const status = () => ({ provider: cfg.OTP.provider, ready: channel.ready(), testMode, lastSentAt: last.sentAt, lastFailedAt: last.failedAt, lastError: last.error });

module.exports = { ready: () => channel.ready(), send, status, testMode };
