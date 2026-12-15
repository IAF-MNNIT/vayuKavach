// Signed-in sessions. Every session is a document in `sessions`, so the server decides when it ends: after
// SESSION_EXPIRY_SECONDS at the latest (there is no silent renewal: the person signs in again), or at once on
// sign-out, when the account is deactivated or removed, or when an administrator's password changes.
//   app   : the phone holds a JWT { aud: 'app', sub: <user id>, sid, exp }; sid is the document's _id
//   admin : the portal's browser holds a random cookie value; the document's _id is its SHA-256 hash
// The documents hold no history: MongoDB deletes each one when it expires (TTL index on expiresAt). That is
// deliberate. A lasting record of who was signed in when could be compared with the time an anonymous
// mental-health response arrived.
const crypto = require('crypto');
const cfg = require('./config');
const db = require('./db');
const auth = require('./auth');

const col = () => db.col('sessions');
const cache = db.cached(id => col().findOne({ _id: id }));
const live = s => !!s && s.expiresAt.getTime() > Date.now();

// ---------- app ----------
async function startApp(userId) {
  const sid = crypto.randomBytes(18).toString('base64url');
  const { token, expiresAt } = auth.issueToken({ aud: 'app', sub: userId, sid }, cfg.SESSION_SECONDS);
  const s = { _id: sid, kind: 'app', userId, expiresAt };
  await col().insertOne(s); cache.put(sid, s);
  return { token, expiresAt: expiresAt.toISOString(), expiresInSeconds: cfg.SESSION_SECONDS };
}
// { userId, sid } for a live session; { expired: true } when its time is up; { ended: true, userId } when it was
// genuine but is over (signed out, or ended by an administrator); null for anything else
async function readApp(token) {
  const p = auth.readToken(token, 'app');
  if (!p || p.expired) return p;
  const s = await cache.get(p.sid);
  return live(s) && s.kind === 'app' && s.userId === p.sub ? { userId: p.sub, sid: p.sid } : { ended: true, userId: p.sub };
}

// ---------- admin portal ----------
// stage: 'password' (mobile number and OTP are done, the password is still missing), 'change' (signed in with an
// assigned password that must be changed first) or 'full'. Moving to another stage always starts a new session
// with a new cookie value, so a value seen before signing in is worthless afterwards.
const hashOf = token => crypto.createHash('sha256').update(String(token)).digest('base64url');
async function startAdmin({ adminId, userId, stage, seconds, lastLoginAt }) {
  const token = crypto.randomBytes(32).toString('base64url');
  const s = { _id: hashOf(token), kind: 'admin', stage, adminId, userId, csrf: crypto.randomBytes(24).toString('base64url'), lastLoginAt: lastLoginAt || null, expiresAt: new Date(Date.now() + seconds * 1000) };
  await col().insertOne(s); cache.put(s._id, s);
  return { token, session: s };
}
async function readAdmin(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const s = await cache.get(hashOf(token));
  return live(s) && s.kind === 'admin' ? s : null;
}

// ---------- ending sessions ----------
async function end(id) { cache.drop(id); await col().deleteOne({ _id: id }); }
async function endWhere(filter, test) { cache.dropWhere(test); await col().deleteMany(filter); }
const endAllOfUser = userId => endWhere({ userId }, s => s.userId === userId);
const endAllOfAdmin = adminId => endWhere({ kind: 'admin', adminId }, s => s.kind === 'admin' && s.adminId === adminId);

module.exports = { startApp, readApp, startAdmin, readAdmin, end, endAllOfUser, endAllOfAdmin };
