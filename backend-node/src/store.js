// JSON-file storage (prototype mode, no MongoDB). Writes are atomic (tmp file + rename).
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILES = { surveys: path.join(DATA_DIR, 'surveys.json'), accidents: path.join(DATA_DIR, 'accidents.json') };
const SEEDS = { surveys: path.join(DATA_DIR, 'seedSurveys.json'), accidents: path.join(DATA_DIR, 'seedAccidents.json') };

let rev = Date.now();
const cache = {};

function ensure(reset) {
  for (const k of Object.keys(FILES)) {
    if (reset || !fs.existsSync(FILES[k])) fs.copyFileSync(SEEDS[k], FILES[k]);
  }
  cache.surveys = null; cache.accidents = null; rev = Date.now();
}

function read(kind) {
  if (!cache[kind]) {
    try { cache[kind] = JSON.parse(fs.readFileSync(FILES[kind], 'utf8')); } catch (e) { cache[kind] = []; }
    if (!Array.isArray(cache[kind])) cache[kind] = [];
  }
  return cache[kind];
}

function write(kind, list) {
  const tmp = FILES[kind] + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, FILES[kind]);
  cache[kind] = list; rev = Date.now();
}

// insert or replace by id; returns true if anything changed
function upsert(kind, records) {
  const list = read(kind).slice(); let changed = false;
  const idx = {}; list.forEach((r, i) => { idx[r.id] = i; });
  for (const r of records) {
    if (!r || !r.id) continue;
    if (idx[r.id] === undefined) { idx[r.id] = list.length; list.push(r); changed = true; }
    else if (JSON.stringify(list[idx[r.id]]) !== JSON.stringify(r)) { list[idx[r.id]] = r; changed = true; }
  }
  if (changed) write(kind, list);
  return changed;
}

function remove(kind, id) {
  const list = read(kind); const next = list.filter(r => r.id !== id);
  if (next.length !== list.length) { write(kind, next); return true; }
  return false;
}

module.exports = { DATA_DIR, FILES, ensure, read, write, upsert, remove, getRev: () => rev };
