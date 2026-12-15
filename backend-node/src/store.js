// Survey / report storage in MongoDB. Five kinds share one `records` collection:
//   { _id: "<kind>:<id>", kind, id, seq, data, createdAt }   (data = the validated record exactly as devices see it)
//
// Records are insert-only: once an id is stored for a kind it is never overwritten or deleted through the API.
// Every insert goes through ONE in-order write queue in this process, which hands out the global sequence
// number (seq). `committed` is the highest seq whose write has finished, and every read is capped at it, so a
// device that has seen seq N can never later miss a record with seq <= N: this is what lets every phone
// converge to identical data with "give me everything after my cursor".
//
// The epoch is a random id that changes only when the developer wipes the data (npm run reset-data). A device
// that sees a new epoch (or a server seq below its own cursor) throws its shared data away and syncs from 0.
//
// Run ONE server process per database: the queue is what keeps seq ordered.
//
// Mental-health responses are stored with their date only. Since version 2 the server knows who is signed in at
// any moment (sessions.js), so an exact time of arrival would be a clue to who sent an anonymous response.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');
const cfg = require('./config');

const KINDS = ['surveys', 'accidents', 'mentalSurveys', 'firingSurveys', 'firingReports'];
const SHARED = ['surveys', 'accidents', 'firingSurveys', 'firingReports']; // sent back to devices
const PRIVATE = ['mentalSurveys']; // upload-only: never sent to devices
const SEEDS = { surveys: path.join(cfg.DATA_DIR, 'seedSurveys.json'), accidents: path.join(cfg.DATA_DIR, 'seedAccidents.json') };

let committed = 0;
let epoch = '';
const records = () => db.col('records');
const meta = () => db.col('meta');
const newEpoch = () => crypto.randomBytes(8).toString('hex');

async function init() {
  const top = await records().find({}, { projection: { seq: 1 } }).sort({ seq: -1 }).limit(1).next();
  const maxSeq = top ? top.seq : 0;
  // the counter must never fall below a stored seq (e.g. after a manual import)
  const c = await meta().findOneAndUpdate({ _id: 'seq' }, { $max: { value: maxSeq } }, { upsert: true, returnDocument: 'after' });
  committed = Math.max(maxSeq, 0);
  const e = await meta().findOneAndUpdate({ _id: 'epoch' }, { $setOnInsert: { value: newEpoch() } }, { upsert: true, returnDocument: 'after' });
  epoch = e.value;
  return { seq: committed, counter: c.value, epoch };
}
// A developer reset run from another process (e.g. `docker compose exec api npm run reset-data`) changes the
// epoch in the database; the running server notices when a phone next asks for anything that depends on it
// (at most one look every EPOCH_CHECK_MS, and none at all while nobody asks).
const EPOCH_CHECK_MS = 5000;
let epochCheckedAt = 0;
async function refreshEpoch() {
  if (Date.now() - epochCheckedAt < EPOCH_CHECK_MS || db.recentlyFailed(15000)) return;
  epochCheckedAt = Date.now();
  let e;
  try { e = await meta().findOne({ _id: 'epoch' }); } catch (x) { db.noteFailure(); return; }
  if (e && e.value && e.value !== epoch) { epoch = e.value; countsCache = null; console.log('  data was reset by another process: new epoch ' + epoch); }
}

const dayOf = ms => new Date(Math.floor(ms / 86400000) * 86400000); // midnight UTC

// ---------- the write queue ----------
let tail = Promise.resolve();
function enqueue(fn) {
  const p = tail.then(fn);
  tail = p.catch(() => {}); // one failed write must not block the ones after it
  return p;
}

// Insert the records whose id is new for this kind; ids already stored are left untouched.
// beforeInsert(rec) runs only for records that will really be inserted (used to save photo files) and returns
// the record to store; onFail(rec) undoes it if the database write then fails.
// Returns { added, known } lists of ids.
function insertNew(kind, list, beforeInsert, onFail) {
  return enqueue(async () => {
    const seen = new Set(), batch = [];
    for (const r of list) if (r && typeof r.id === 'string' && !seen.has(r.id)) { seen.add(r.id); batch.push(r); }
    if (!batch.length) return { added: [], known: [] };
    const have = new Set((await records().find({ kind, id: { $in: batch.map(r => r.id) } }, { projection: { id: 1 } }).toArray()).map(d => d.id));
    const fresh = batch.filter(r => !have.has(r.id));
    const known = batch.filter(r => have.has(r.id)).map(r => r.id);
    if (!fresh.length) return { added: [], known };
    const n = fresh.length;
    const c = await meta().findOneAndUpdate({ _id: 'seq' }, { $inc: { value: n } }, { upsert: true, returnDocument: 'after' });
    const first = c.value - n + 1, anonymous = PRIVATE.indexOf(kind) >= 0, now = anonymous ? dayOf(Date.now()) : new Date();
    const docs = [];
    try {
      fresh.forEach((r, i) => {
        let data = beforeInsert ? beforeInsert(r) : r;
        if (anonymous && typeof data.timestamp === 'string') data = Object.assign({}, data, { timestamp: dayOf(Date.parse(data.timestamp)).toISOString() });
        docs.push({ _id: kind + ':' + data.id, kind, id: data.id, seq: first + i, data, createdAt: now });
      });
    } catch (e) {
      if (onFail) docs.forEach(d => { try { onFail(d.data); } catch (x) { /* best effort */ } });
      throw e;
    }
    const added = [];
    try {
      await records().insertMany(docs, { ordered: false });
      docs.forEach(d => added.push(d.id));
    } catch (e) {
      // a duplicate id is only possible if another process wrote it meanwhile: report those ids as known
      const errs = e && e.writeErrors ? [].concat(e.writeErrors) : null;
      if (!errs || errs.some(w => w.code !== 11000)) {
        // the write failed: remove the photo files written for records that may not have been stored
        // (a retry writes them again)
        if (onFail) {
          const stored = new Set((await records().find({ _id: { $in: docs.map(d => d._id) } }, { projection: { _id: 1 } }).toArray().catch(() => docs)).map(d => d._id));
          docs.forEach(d => { if (!stored.has(d._id)) { try { onFail(d.data); } catch (x) { /* best effort */ } } });
        }
        throw e;
      }
      const failed = new Set(errs.map(w => w.index));
      docs.forEach((d, i) => (failed.has(i) ? known : added).push(d.id));
    } finally {
      committed = Math.max(committed, c.value); // seq gaps are harmless; seq never goes back
      countsCache = null;
    }
    return { added, known };
  });
}

// ---------- reads (always capped at `committed`) ----------
async function list(kind) {
  const docs = await records().find({ kind, seq: { $lte: committed } }, { projection: { data: 1 } }).sort({ seq: 1 }).toArray();
  return docs.map(d => d.data);
}
// counts per kind; cached until the next write or epoch change, because every phone asks for them
let countsCache = null; // { key, value }
async function counts() {
  const key = epoch + ':' + committed;
  if (countsCache && countsCache.key === key) return countsCache.value;
  const c = {}; KINDS.forEach(k => { c[k] = 0; });
  const rows = await records().aggregate([{ $match: { seq: { $lte: committed } } }, { $group: { _id: '$kind', n: { $sum: 1 } } }]).toArray();
  rows.forEach(r => { if (r._id in c) c[r._id] = r.n; });
  countsCache = { key, value: c };
  return c;
}
// for screens that only inform: the last known counts while the database is down
async function safeCounts() {
  try { return await counts(); } catch (e) { return countsCache ? countsCache.value : {}; }
}
// Records of a shared kind for the admin portal, the latest date first: one page, or one after the other for an
// export. Indexes: migration 007.
// Mental-health responses have no such view.
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function filterFor(kind, { search, fields, from, to, timeField }) {
  if (SHARED.indexOf(kind) < 0) throw new Error('not a shared kind: ' + kind);
  const q = { kind, seq: { $lte: committed } };
  if (from || to) q['data.' + timeField] = Object.assign({}, from ? { $gte: from } : {}, to ? { $lt: to } : {});
  if (search) q.$or = fields.map(f => ({ ['data.' + f]: { $regex: esc(search), $options: 'i' } }));
  return q;
}
const byTime = f => ({ ['data.' + f.timeField]: -1, seq: -1 }); // seq keeps records of the same moment in a fixed order
async function page(kind, f) {
  const q = filterFor(kind, f);
  const [total, docs] = await Promise.all([records().countDocuments(q), records().find(q, { projection: { data: 1 } }).sort(byTime(f)).skip((f.page - 1) * f.pageSize).limit(f.pageSize).toArray()]);
  return { total, items: docs.map(d => d.data) };
}
async function* each(kind, f) { for await (const d of records().find(filterFor(kind, f), { projection: { data: 1 } }).sort(byTime(f))) yield d.data; }
// shared records with cursor < seq <= committed, oldest first, at most `limit`
async function changesSince(cursor, limit) {
  const upTo = committed;
  const docs = await records().find({ kind: { $in: SHARED }, seq: { $gt: cursor, $lte: upTo } }, { projection: { kind: 1, seq: 1, data: 1 } })
    .sort({ seq: 1 }).limit(limit + 1).toArray();
  const hasMore = docs.length > limit;
  const page = hasMore ? docs.slice(0, limit) : docs;
  // with nothing more to send, the device may jump straight to upTo (it skips private records it never gets)
  return { changes: page, hasMore, cursor: hasMore ? page[page.length - 1].seq : Math.max(upTo, cursor) };
}

// ---------- files for the Java engine ----------
// The engine reads JSON files, so a list is written to a temp file named after the data version it reflects
// (epoch + seq). The same version reuses the same file; the newest few are kept so a running engine never
// loses its input.
const TMP = path.join(os.tmpdir(), 'iaf-engine');
const dumps = new Map(); // name -> { version, pending }
const KEEP = 3;
function writeTemp(name, makeList) {
  const version = epoch + '-' + committed;
  const cur = dumps.get(name);
  if (cur && cur.version === version) return cur.pending;
  const file = path.join(TMP, `${name}-${version}.json`);
  const pending = (async () => {
    fs.mkdirSync(TMP, { recursive: true });
    if (!fs.existsSync(file)) {
      const data = await makeList();
      const tmp = file + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    }
    // tidy older dumps of this name (newest kept)
    const old = fs.readdirSync(TMP).filter(f => f.startsWith(name + '-') && f.endsWith('.json') && f !== path.basename(file))
      .map(f => { let t = 0; try { t = fs.statSync(path.join(TMP, f)).mtimeMs; } catch (e) { /* gone */ } return { f, t }; })
      .sort((a, b) => b.t - a.t);
    old.slice(KEEP - 1).forEach(o => { try { fs.unlinkSync(path.join(TMP, o.f)); } catch (e) { /* in use */ } });
    return file;
  })();
  dumps.set(name, { version, pending });
  pending.catch(() => dumps.delete(name));
  return pending;
}
const kindFile = kind => writeTemp(kind, () => list(kind));

// ---------- developer reset (npm run reset-data) ----------
// Deletes every record, starts a new epoch (devices then sync from 0) and loads the road seed files if they
// hold any records. The seq counter keeps counting up, so old cursors can never point into the new data.
async function resetAll() {
  await enqueue(async () => {
    await records().deleteMany({});
    epoch = newEpoch();
    countsCache = null;
    await meta().updateOne({ _id: 'epoch' }, { $set: { value: epoch } }, { upsert: true });
  });
  for (const k of Object.keys(SEEDS)) {
    let seed = [];
    try { seed = JSON.parse(fs.readFileSync(SEEDS[k], 'utf8')); } catch (e) { /* no seed */ }
    if (Array.isArray(seed) && seed.length) await insertNew(k, seed);
  }
}

module.exports = {
  KINDS, SHARED, PRIVATE, init, refreshEpoch, insertNew, list, page, each, counts, safeCounts, changesSince, writeTemp, kindFile, resetAll,
  getRev: () => committed, getEpoch: () => epoch, version: () => epoch + ':' + committed, drain: () => tail,
};
