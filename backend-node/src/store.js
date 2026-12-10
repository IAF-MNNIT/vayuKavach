// JSON-file storage (prototype mode, no database). Writes are atomic (tmp file + rename).
// Five independent collections, one per module and record type. Records are insert-only:
// once stored, a record can never be overwritten through the API (prevents tampering).
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const KINDS = ['surveys', 'accidents', 'mentalSurveys', 'firingSurveys', 'firingReports'];
const FILES = {}; KINDS.forEach(k => { FILES[k] = path.join(DATA_DIR, k + '.json'); });
// Only the road module has seed files (they are empty by default; scripts/generate-seed.mjs can fill them).
const SEEDS = { surveys: path.join(DATA_DIR, 'seedSurveys.json'), accidents: path.join(DATA_DIR, 'seedAccidents.json') };

let rev = Date.now();
const bump = () => { rev = Math.max(rev + 1, Date.now()); }; // strictly increasing, even for two writes in one millisecond
const cache = {};

function ensure(reset) {
  for (const k of KINDS) {
    if (reset || !fs.existsSync(FILES[k])) {
      if (SEEDS[k] && fs.existsSync(SEEDS[k])) fs.copyFileSync(SEEDS[k], FILES[k]);
      else fs.writeFileSync(FILES[k], '[]');
    }
    cache[k] = null;
  }
  bump();
}

function read(kind) {
  if (!cache[kind]) {
    let txt = null;
    try { txt = fs.readFileSync(FILES[kind], 'utf8'); } catch (e) { /* missing file: empty collection */ }
    let list = [];
    if (txt !== null) {
      try { list = JSON.parse(txt); } catch (e) { list = null; }
      if (!Array.isArray(list)) {
        // never silently overwrite a damaged file: keep a copy before the collection restarts empty
        const bak = FILES[kind] + '.corrupt-' + Date.now();
        try { fs.copyFileSync(FILES[kind], bak); } catch (e) { /* ignore */ }
        console.error(`  ${kind}.json is not a valid JSON list; saved a copy as ${path.basename(bak)} and started this collection empty`);
        list = [];
      }
    }
    cache[kind] = list;
  }
  return cache[kind];
}

function write(kind, list) {
  const tmp = FILES[kind] + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, FILES[kind]);
  cache[kind] = list; bump();
}

// insert records whose id is new; existing ids are left untouched. Returns { added, known } id lists.
function insertNew(kind, records) {
  const list = read(kind); const ids = new Set(list.map(r => r.id));
  const added = [], known = [], next = list.slice();
  for (const r of records) {
    if (!r || typeof r.id !== 'string') continue;
    if (ids.has(r.id)) { known.push(r.id); continue; }
    ids.add(r.id); next.push(r); added.push(r.id);
  }
  if (added.length) write(kind, next);
  return { added, known };
}

function remove(kind, id) {
  const list = read(kind); const next = list.filter(r => r.id !== id);
  if (next.length !== list.length) { write(kind, next); return true; }
  return false;
}

module.exports = { DATA_DIR, KINDS, FILES, ensure, read, write, insertNew, remove, getRev: () => rev };
