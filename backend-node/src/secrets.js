// Server keys. Two root secrets, each from the environment or, if unset, generated once and kept in the
// database (`meta`), so rebuilding the container does not sign everybody out:
//   JWT_SECRET    sign-in tokens, one-time-password hashes
//   AUDIT_SECRET  the seal on every admin activity log entry (kept apart, so changing JWT_SECRET to sign
//                 everyone out does not make the existing log unverifiable)
// Every purpose gets its own key derived from the root, so a value made for one can never be used for another.
// Call init() after the database is connected.
const crypto = require('crypto');
const cfg = require('./config');
const db = require('./db');

let root = null, auditRoot = null, source = '';
const stored = async id => (await db.col('meta').findOneAndUpdate({ _id: id }, { $setOnInsert: { value: crypto.randomBytes(48).toString('base64url') } }, { upsert: true, returnDocument: 'after' })).value;

async function init() {
  root = cfg.JWT_SECRET || await stored('jwtSecret');
  source = cfg.JWT_SECRET ? 'JWT_SECRET' : 'database';
  auditRoot = cfg.AUDIT_SECRET || await stored('auditSecret');
}
const derive = (secret, label) => {
  if (!secret) throw new Error('secrets.init() not called');
  return crypto.createHmac('sha256', secret).update('vayu-kavach/' + label).digest();
};
const cache = new Map();
function key(label) {
  if (!cache.has(label)) cache.set(label, derive(label === 'audit' ? auditRoot : root, label));
  return cache.get(label);
}
const hmac = (label, text, encoding = 'base64url') => crypto.createHmac('sha256', key(label)).update(text).digest(encoding);

module.exports = { init, key, hmac, source: () => source };
