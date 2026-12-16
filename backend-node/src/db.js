// MongoDB connection (the Docker Compose `mongo` container, or Atlas for development). One client per process;
// every module gets its collections from here. Collections and indexes are created by the migrations
// (src/migrations, `npm run migrate`), described in docs/DATABASE.md:
//   records        every survey and report, all five kinds. { _id: "<kind>:<id>", kind, id, seq, data, createdAt }
//                  seq is one global, strictly increasing number: the sync cursor of every device.
//   users          accounts, identified by mobile number (never synced, never linked to records)
//   admins         administrators of the portal: one Supreme Admin and any number of Sub-Admins
//   adminAudit     the admin activity log: append-only, every entry sealed and chained to the one before
//   sessions       signed-in phones and portal browsers; MongoDB deletes each one when it expires
//   otpChallenges  one-time passwords waiting to be entered (hashed); deleted automatically
//   settings       application settings changed in the portal
//   meta           counters and generated secrets; migrations: which migrations have run
const { MongoClient } = require('mongodb');
const cfg = require('./config');

let client = null, db = null;

async function connect() {
  if (db) return db;
  if (!cfg.MONGODB_URI) throw new Error('No database configured: set MONGODB_URI (or MONGO_HOST) in backend-node/.env, or start with Docker Compose.');
  // Each operation gives up after 5 s when the database is unreachable (requests then get 503 quickly instead of
  // hanging). Start-up retries for about 30 s in all; if the database is still unreachable, the start-up fails
  // and Docker restarts the container.
  let lastErr = null;
  for (let attempt = 1; attempt <= 6; attempt++) {
    client = new MongoClient(cfg.MONGODB_URI, { serverSelectionTimeoutMS: 5000, maxPoolSize: 20, appName: 'iaf-safety-api' });
    try { await client.connect(); lastErr = null; break; }
    catch (e) { lastErr = e; await client.close().catch(() => {}); client = null; }
  }
  if (lastErr) throw lastErr;
  db = client.db(cfg.MONGODB_DB);
  return db;
}
function col(name) {
  if (!db) throw new Error('Database not connected');
  return db.collection(name);
}
async function close() { if (client) await client.close(); client = null; db = null; }
// the time of the last failed database operation, so callers with a fallback can skip the database for a while
// instead of each waiting for a timeout (see cached() below)
let lastFailure = 0;
const noteFailure = () => { lastFailure = Date.now(); };
const recentlyFailed = ms => Date.now() - lastFailure < ms;
async function ping() { try { await db.command({ ping: 1 }); return true; } catch (e) { noteFailure(); return false; } }

// A small read cache for the documents every signed-in request needs (accounts, sessions, administrators).
// Changes made by this process update it at once; a change made by a command in another process shows up within
// CACHE_MS. While the database is unreachable, a signed-in phone keeps working with the last known copies (so
// /api/rev and cached reads still answer, and writes get a clear 503 instead of "please sign in"): after any
// failed operation the database is not asked again for RETRY_MS, so requests do not each wait for a timeout.
const CACHE_MS = 15000, RETRY_MS = 15000, MAX = 20000;
function cached(load) {
  const map = new Map(); // id -> { doc, at }
  return {
    async get(id) {
      if (typeof id !== 'string') return null;
      const c = map.get(id);
      if (c && Date.now() - c.at < CACHE_MS) return c.doc;
      if (c && recentlyFailed(RETRY_MS)) return c.doc;
      let doc;
      try { doc = await load(id); }
      catch (e) { noteFailure(); if (c) return c.doc; throw e; }
      if (doc) this.put(id, doc); else map.delete(id);
      return doc || null;
    },
    put(id, doc) { if (map.size >= MAX) map.clear(); map.set(id, { doc, at: Date.now() }); return doc; },
    drop(id) { map.delete(id); },
    dropWhere(test) { for (const [id, c] of map) if (test(c.doc)) map.delete(id); },
  };
}
const strip = d => { if (!d) return null; const o = Object.assign({}, d); delete o._id; return o; };

module.exports = { connect, col, close, ping, noteFailure, recentlyFailed, cached, strip };
