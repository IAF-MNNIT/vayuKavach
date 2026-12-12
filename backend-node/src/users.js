// User accounts in the MongoDB `users` collection. Kept apart from the survey/report records:
// accounts are never synced to devices, never exported, and survive `npm run reset-data`.
// Records are NOT linked to accounts: nothing here is ever written into a survey or report.
// Signed-in requests look accounts up by id, so they are cached for a few seconds (changes made by this
// process update the cache at once; `npm run make-admin` from another process shows up within CACHE_MS).
const crypto = require('crypto');
const db = require('./db');

const CACHE_MS = 15000;
const cache = new Map(); // id -> { u, at }
const col = () => db.col('users');
const strip = u => { if (!u) return null; const o = Object.assign({}, u); delete o._id; return o; };
const remember = u => { if (u) cache.set(u.id, { u, at: Date.now() }); return u; };

const normEmail = e => String(e || '').trim().toLowerCase();
async function all() { return (await col().find({}).sort({ createdAt: 1 }).toArray()).map(strip); }
async function count() { const [n, admins] = await Promise.all([col().countDocuments({}), col().countDocuments({ role: 'admin' })]); return { n, admins }; }
async function byEmail(email) { return remember(strip(await col().findOne({ email: normEmail(email) }))); }
// While the database is unreachable, a signed-in phone keeps working with the last known copy of its account
// (so /api/rev and cached reads still answer, and writes get a clear 503 instead of "please sign in").
// After any failed database operation the database is not asked again for RETRY_MS, so requests do not each
// wait for a timeout (the app's 10-second "anything new?" check gives up after 3 s).
const RETRY_MS = 15000;
async function byId(id) {
  if (typeof id !== 'string') return null;
  const c = cache.get(id);
  if (c && Date.now() - c.at < CACHE_MS) return c.u;
  if (c && db.recentlyFailed(RETRY_MS)) return c.u;
  let u;
  try { u = strip(await col().findOne({ id })); }
  catch (e) { db.noteFailure(); if (c) return c.u; throw e; }
  if (u) remember(u); else cache.delete(id);
  return u;
}

// false when the email is already taken (unique index, so two simultaneous signups cannot both win)
async function insert(user) {
  try { await col().insertOne(Object.assign({}, user)); remember(user); return true; }
  catch (e) { if (e && e.code === 11000) return false; throw e; }
}
// shallow update of one user; returns the updated user or null
async function update(id, patch) {
  const u = await col().findOneAndUpdate({ id }, { $set: Object.assign({}, patch, { updatedAt: new Date().toISOString() }) }, { returnDocument: 'after' });
  return remember(strip(u));
}
const newId = () => 'USR-' + crypto.randomBytes(9).toString('base64url');

// what a client may see about an account (never the hash or the token version)
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, email: u.email, name: u.name, rank: u.rank, serviceNo: u.serviceNo, unit: u.unit, command: u.command, role: u.role, mustChangePassword: !!u.mustChangePassword, createdAt: u.createdAt };
}

module.exports = { all, count, byEmail, byId, insert, update, newId, normEmail, publicUser };
