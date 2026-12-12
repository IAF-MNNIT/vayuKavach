// MongoDB connection and indexes (the Docker Compose `mongo` container, or Atlas for development). One client per process; every module gets collections from here.
//   records  : every survey and report, all five kinds. { _id: "<kind>:<id>", kind, id, seq, data, createdAt }
//              seq is one global, strictly increasing number: the sync cursor of every device.
//   users    : accounts (never synced, never exported, never linked to records)
//   meta     : counters and settings ({ _id: 'seq' }, { _id: 'epoch' }, { _id: 'jwtSecret' })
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
  await Promise.all([
    db.collection('records').createIndex({ kind: 1, id: 1 }, { unique: true, name: 'kind_id_unique' }),
    db.collection('records').createIndex({ seq: 1 }, { unique: true, name: 'seq_unique' }),
    db.collection('records').createIndex({ kind: 1, seq: 1 }, { name: 'kind_seq' }),
    db.collection('users').createIndex({ email: 1 }, { unique: true, name: 'email_unique' }),
    db.collection('users').createIndex({ id: 1 }, { unique: true, name: 'id_unique' }),
  ]);
  return db;
}
function col(name) {
  if (!db) throw new Error('Database not connected');
  return db.collection(name);
}
async function close() { if (client) await client.close(); client = null; db = null; }
// the time of the last failed database operation, so callers with a fallback can skip the database for a while
// instead of each waiting for a timeout (see users.byId)
let lastFailure = 0;
const noteFailure = () => { lastFailure = Date.now(); };
const recentlyFailed = ms => Date.now() - lastFailure < ms;
async function ping() { try { await db.command({ ping: 1 }); return true; } catch (e) { noteFailure(); return false; } }

module.exports = { connect, col, close, ping, noteFailure, recentlyFailed };
