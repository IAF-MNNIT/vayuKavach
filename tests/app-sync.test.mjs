// App sync test: runs the mobile app's own sync code (mobile-app/src/store/syncCore.js, the same functions
// DataContext.js uses) as several simulated phones against a running TEST server (it writes test records).
// Checks that every phone ends up holding exactly the server's shared data, that waiting records upload,
// mental-health responses leave the phone, rejected records stay flagged, a replaced server copy (new epoch)
// is rebuilt, paging (hasMore) works from an empty phone, and the fallback to the original /api/sync works.
// usage: node tests/app-sync.test.mjs [apiKey|-]          (server URL: env IAF_API, default http://localhost:4000)
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const BASE = process.env.IAF_API || 'http://localhost:4000';
const KEY = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : '';
// load the app module as ESM (the app's .js files use import/export)
const OUT = path.join(HERE, '.engine'); fs.mkdirSync(OUT, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'mobile-app', 'src', 'store', 'syncCore.js'), path.join(OUT, 'syncCore.mjs'));
const S = await import(pathToFileURL(path.join(OUT, 'syncCore.mjs')).href);
const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const DATA = path.join(ROOT, 'backend-node', 'data');
const road = readJson(path.join(DATA, 'surveySchema.json')), mental = readJson(path.join(DATA, 'mentalSchema.json')), firing = readJson(path.join(DATA, 'firingSchema.json'));
const seedSurveys = readJson(path.join(ROOT, 'mobile-app', 'src', 'data', 'seedSurveys.json'));
const seedAccidents = readJson(path.join(ROOT, 'mobile-app', 'src', 'data', 'seedAccidents.json'));

let pass = 0, fail = 0; const fails = [];
const ok = (c, name, extra) => { if (c) pass++; else { fail++; fails.push(name + (extra ? ' :: ' + extra : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '';
async function req(method, p, body) {
  for (let attempt = 0; ; attempt++) {
    const h = { 'Content-Type': 'application/json' };
    if (KEY) h['X-API-Key'] = KEY;
    if (TOKEN) h.Authorization = 'Bearer ' + TOKEN;
    const r = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const txt = await r.text(); let json = null; try { json = JSON.parse(txt); } catch (e) { /* not json */ }
    if (r.status === 429 && attempt < 2) { console.log('  (write budget used up: waiting 61 s)'); await sleep(61000); continue; }
    if (!r.ok) { const e = new Error((json && json.error) || 'HTTP ' + r.status); e.status = r.status; throw e; }
    return json;
  }
}

// ---------- records (same shapes the app's forms produce) ----------
const RUN = Date.now().toString(36); let n = 0;
const id = p => `${p}-${RUN}-${String(++n).padStart(5, '0')}`;
const iso = (msAgo = 3600000) => new Date(Date.now() - msAgo).toISOString();
function survey(schema, prefix) {
  const r = { id: id(prefix), timestamp: iso(), source: 'app' };
  schema.sections.forEach(s => s.questions.forEach(q => {
    if (q.type === 'single' || q.type === 'select') { const opts = q.options.filter(o => !/^other/i.test(o)); r[q.id] = opts[n % opts.length]; }
    else if (q.type === 'likertGroup') q.items.forEach(it => { r[it.id] = 1 + (n % 5); });
    else if (q.type === 'likert') r[q.id] = 1 + (n % 5);
    else if (q.type === 'multi') r[q.id] = [q.options[0]];
    else if (q.type === 'text' && q.required) r[q.id] = 'Comment ' + n;
  }));
  return r;
}
const JPEG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xFF, 0xD9]).toString('base64');
const accident = () => ({ id: id('ACC'), incidentAt: iso(7200000), reportedAt: iso(), anonymous: true, location: 'Main Gate', landmark: '', vehicleType: 'Civilian', vehicleCategory: 'Two-wheeler', severity: 'Minor', weather: 'Clear', roadCondition: 'Good / Dry', casualties: 0, description: 'Two-wheeler skidded near the gate.', source: 'app' });
function firingReport() {
  const r = { id: id('IFR'), incidentAt: iso(7200000), reportedAt: iso(), anonymous: false, witnessName: 'Cpl Test', serviceId: 'SVC123', place: 'Bay 2', rounds: 1, casualties: 0, description: 'Round discharged during unloading at the bay.', source: 'app' };
  firing.report.fields.forEach(f => { r[f.id] = f.options[0]; });
  return r;
}
const MAKERS = { surveys: () => survey(road, 'SRV'), accidents: accident, firingSurveys: () => survey(firing, 'WHS'), firingReports: firingReport, mentalSurveys: () => survey(mental, 'MHS') };

// ---------- a simulated phone running the app's sync loop (mirrors DataContext.doSync) ----------
class Phone {
  constructor(name, legacy = false) {
    this.name = name; this.legacy = legacy; this.pos = Object.assign({}, S.START); this.photos = new Map(); this.requests = 0;
    this.data = S.emptyData();
    this.data.surveys = S.markSynced(seedSurveys); this.data.accidents = S.markSynced(seedAccidents); // first start: seed copy
  }
  // what addRecord does: the record waits with _synced false; photo data lives under its own key
  add(kind, count, opts = {}) {
    const made = [];
    for (let i = 0; i < count; i++) {
      const r = Object.assign(MAKERS[kind](), { _synced: false });
      if (opts.photo && S.PHOTO_KINDS.includes(kind)) { this.photos.set(kind + '.' + r.id, JPEG); r.photo = { uri: 'file://local/' + r.id + '.jpg', mime: 'image/jpeg', pending: true }; }
      if (opts.mutate) opts.mutate(r);
      this.data[kind] = this.data[kind].concat([r]); made.push(r);
    }
    return made;
  }
  async sync(opts = {}) {
    let more = true, rounds = 0, nRej = 0;
    while (more) {
      if (++rounds > 20) throw new Error('too many rounds');
      const p = await S.buildPayload(this.data, async (k, rid) => this.photos.get(k + '.' + rid) || null);
      let out;
      this.requests++;
      if (!this.legacy) {
        const at = S.posFor(this.pos, BASE);
        const res = await req('POST', '/api/v2/sync', { cursor: at.cursor, epoch: at.epoch || undefined, records: p.records });
        if (!S.validV2(res)) throw new Error('invalid v2 reply');
        if (opts.during) { opts.during(this); opts.during = null; } // a record added while the request was running
        out = S.applyV2(this.data, res, p.records, res.reset === true || at.cursor === 0);
        this.pos = { server: at.server, cursor: res.cursor, epoch: res.epoch };
        this.lastReset = this.lastReset || res.reset === true;
        more = res.hasMore || p.more;
      } else {
        const res = await req('POST', '/api/sync', p.records);
        out = S.applyLegacy(this.data, res, p.records);
        more = p.more;
      }
      this.data = out.data; nRej += out.nRejected;
      out.photoDone.forEach(([k, rid]) => this.photos.delete(k + '.' + rid));
    }
    return { rounds, nRej };
  }
  shared(k) { return this.data[k].filter(r => !r._rejected); }
}

async function serverIds(kind) { return (await req('GET', '/api/' + kind)).map(r => r.id).sort(); }
async function checkConverged(label, phones) {
  for (const k of S.SHARED) {
    const want = await serverIds(k);
    for (const ph of phones) {
      const have = ph.shared(k).map(r => r.id).sort();
      const dup = have.length !== new Set(have).size;
      ok(!dup, `${label}: ${ph.name} ${k} has no duplicates`);
      ok(have.length === want.length && have.every((x, i) => x === want[i]), `${label}: ${ph.name} ${k} equals server`, `phone ${have.length} vs server ${want.length}`);
      ok(ph.shared(k).every(r => r._synced === true), `${label}: ${ph.name} ${k} all marked synced`);
    }
  }
}

// ---------- pure checks ----------
ok(S.cleanPos(null).cursor === 0 && S.cleanPos({ cursor: -1, epoch: '0123456789abcdef' }).cursor === 0, 'cleanPos: bad cursor -> 0');
ok(S.cleanPos({ cursor: 7, epoch: 'nope' }).cursor === 0, 'cleanPos: no valid epoch -> cursor 0');
ok(S.cleanPos({ server: 'http://a:4000', cursor: 7, epoch: '0123456789abcdef' }).cursor === 7, 'cleanPos keeps a valid position');
ok(S.posFor({ server: 'http://a:4000', cursor: 7, epoch: '0123456789abcdef' }, 'http://b:4000/').cursor === 0, 'posFor: another server starts from 0');
ok(S.posFor({ server: 'http://a:4000', cursor: 7, epoch: '0123456789abcdef' }, 'http://a:4000/').cursor === 7, 'posFor: same server (trailing slash) keeps position');
ok(!S.validV2({ ok: true }) && !S.validV2(null) && !S.validV2({ ok: true, cursor: 1, hasMore: false, epoch: 'x', changes: {} }), 'validV2 rejects malformed replies');

// ---------- live server ----------
const h = await req('GET', '/api/health');
ok(h && h.ok === true, 'server healthy');
const su = await req('POST', '/api/auth/signup', { email: 'appsync-' + RUN + '@example.com', password: 'SyncPassw0rd', name: 'App Sync Test', rank: 'Sergeant', serviceNo: 'A-' + RUN, unit: 'Test Unit', command: 'CAC' });
TOKEN = su.token;
ok(!!TOKEN, 'signed up');

const A = new Phone('A'), B = new Phone('B'), C = new Phone('C-legacy', true);
// 1. first sync of three phones with their own records (photos, mental, one invalid record)
A.add('surveys', 3); A.add('accidents', 2, { photo: true }); A.add('mentalSurveys', 2); A.add('firingReports', 1, { photo: true });
const bad = A.add('accidents', 1, { mutate: r => { r.severity = 'Catastrophic-not-an-option'; } })[0];
B.add('firingSurveys', 4); B.add('surveys', 1);
C.add('surveys', 2); C.add('mentalSurveys', 1);
const rA = await A.sync(); await B.sync(); await C.sync();
// a second pass lets A and B see what was uploaded after their own sync
await A.sync(); await B.sync(); await C.sync();
await checkConverged('first sync', [A, B, C]);
ok(rA.nRej === 1, 'A: one record rejected', 'got ' + rA.nRej);
const badNow = A.data.accidents.find(r => r.id === bad.id);
ok(badNow && typeof badNow._rejected === 'string' && !badNow._synced, 'rejected record stays on the phone, flagged');
ok(A.data.mentalSurveys.length === 0 && C.data.mentalSurveys.length === 0, 'mental-health responses removed after upload');
ok(A.photos.size === 0, 'uploaded photo copies dropped from the phone', 'left ' + A.photos.size);
const accA = A.data.accidents.find(r => r.photo && r.photo.serverPath);
ok(accA && accA.photo.uri.startsWith('file://local/') && accA.photo.serverPath.startsWith('/uploads/') && !accA.photo.base64, 'own photo keeps local uri + gets server path, no base64 kept');
const accOnB = B.data.accidents.find(r => accA && r.id === accA.id);
ok(accOnB && accOnB.photo && !accOnB.photo.base64 && accOnB.photo.serverPath === accA.photo.serverPath, 'other phone gets the photo reference');
const rev = await req('GET', '/api/rev');
ok(A.pos.cursor === rev.rev && A.pos.epoch === rev.epoch, 'phone cursor equals server rev after sync', `${A.pos.cursor} vs ${rev.rev}`);
ok(!S.SHARED.some(k => A.data[k].some(r => r.serviceId)), 'serviceId never comes back to phones');

// 2. idempotent: a sync with nothing new changes nothing and needs one request
const before = JSON.stringify(A.data); const q0 = A.requests;
await A.sync();
ok(JSON.stringify(A.data) === before && A.requests - q0 === 1, 'quiet sync is a no-op single request');

// 3. a record added while a request is in flight stays waiting and uploads next time
let late;
B.add('surveys', 1);
await B.sync({ during: ph => { late = ph.add('accidents', 1)[0]; } });
const lateNow = B.data.accidents.find(r => r.id === late.id);
ok(lateNow && lateNow._synced === false, 'record added mid-request still waiting');
await B.sync();
ok(B.data.accidents.find(r => r.id === late.id)._synced === true, 'record added mid-request uploaded on next sync');
await A.sync(); await C.sync();
await checkConverged('after mid-request add', [A, B, C]);

// 4. epoch mismatch (server data replaced): the phone drops its old copy and rebuilds, keeps waiting records
const ghost = { id: 'SRV-GHOST-' + RUN, timestamp: iso(), source: 'app', _synced: true };
A.data.surveys = A.data.surveys.concat([ghost]);
A.pos = Object.assign({}, A.pos, { epoch: A.pos.epoch === '0123456789abcdef' ? 'fedcba9876543210' : '0123456789abcdef' });
const waiting = A.add('firingSurveys', 1)[0];
A.lastReset = false;
await A.sync();
ok(A.lastReset === true, 'server answered reset for a foreign epoch');
ok(!A.data.surveys.some(r => r.id === ghost.id), 'record not on the server is dropped on reset');
ok(A.data.firingSurveys.some(r => r.id === waiting.id && r._synced), 'waiting record survived the reset and uploaded');
// cursor ahead of the server (restored backup) also rebuilds
A.pos = Object.assign({}, A.pos, { cursor: A.pos.cursor + 100000 }); A.lastReset = false;
await A.sync();
ok(A.lastReset === true, 'cursor ahead of server -> reset');
await B.sync(); await C.sync();
await checkConverged('after reset', [A, B, C]);

// 5. paging: 600 new records, then a brand-new phone downloads everything in pages of 500
const D = new Phone('D');
B.add('surveys', 200); B.add('firingSurveys', 200); B.add('accidents', 200);
await B.sync();
const before2 = D.requests;
await D.sync();
ok(D.requests - before2 >= 2, 'new phone needed several pages', 'requests ' + (D.requests - before2));
await A.sync(); await C.sync();
await checkConverged('after paging', [A, B, C, D]);

// 6. byte budget: photo-heavy backlog goes in several rounds (budget 8 MB, ~1.5 MB photos)
const E = new Phone('E');
const big = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(1100 * 1024, 7), Buffer.from([0xFF, 0xD9])]).toString('base64');
E.add('accidents', 8, { photo: true });
for (const k of E.photos.keys()) E.photos.set(k, big);
const e0 = E.requests;
await E.sync();
ok(E.requests - e0 >= 2, 'photo backlog split across requests', 'requests ' + (E.requests - e0));
ok(E.photos.size === 0 && E.data.accidents.every(r => r._synced), 'all photo reports uploaded');
await A.sync(); await B.sync(); await C.sync(); await D.sync();
await checkConverged('final', [A, B, C, D, E]);

console.log(`\nApp sync tests: ${pass} passed, ${fail} failed`);
if (fail) { fails.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
