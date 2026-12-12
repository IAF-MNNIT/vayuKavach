// Incremental sync (POST /api/v2/sync) convergence test: simulated phones push records and pull changes, and
// every phone must end up holding exactly the server's shared data (no duplicates, nothing missing).
// Run against a TEST server (it writes test records).
// usage: node tests/sync-v2.test.js [apiKey|-]          (server URL: env IAF_API, default http://localhost:4000)
const path = require('path');
const BASE = process.env.IAF_API || 'http://localhost:4000';
const KEY = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : '';
const DATA = path.join(__dirname, '..', 'backend-node', 'data');
const road = require(DATA + '/surveySchema.json'), mental = require(DATA + '/mentalSchema.json'), firing = require(DATA + '/firingSchema.json');
const SHARED = ['surveys', 'accidents', 'firingSurveys', 'firingReports'];

let pass = 0, fail = 0; const fails = [];
const ok = (c, name, extra) => { if (c) pass++; else { fail++; fails.push(name + (extra ? ' :: ' + extra : '')); } };
let TOKEN = '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function req(method, p, body) {
  for (let attempt = 0; ; attempt++) {
    const h = { 'Content-Type': 'application/json' };
    if (KEY) h['X-API-Key'] = KEY;
    if (TOKEN) h.Authorization = 'Bearer ' + TOKEN;
    const r = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const txt = await r.text(); let json = null; try { json = JSON.parse(txt); } catch (e) { /* not json */ }
    // the server allows 120 writes a minute per client; wait for the window instead of failing the test
    if (r.status === 429 && attempt < 2) { console.log('  (write budget used up: waiting 61 s)'); await sleep(61000); continue; }
    return { status: r.status, json, txt };
  }
}

// ---------- valid records ----------
const RUN = Date.now().toString(36); let n = 0;
const id = p => `${p}-${RUN}-${String(++n).padStart(5, '0')}`;
const iso = (msAgo = 3600000) => new Date(Date.now() - msAgo).toISOString();
function survey(schema, prefix) {
  const r = { id: id(prefix), timestamp: iso(), source: 'app' };
  schema.sections.forEach(s => s.questions.forEach(q => {
    // vary the answers, but never pick "Other" (it needs a description the test does not write)
    if (q.type === 'single' || q.type === 'select') { const opts = q.options.filter(o => !/^other/i.test(o)); r[q.id] = opts[n % opts.length]; }
    else if (q.type === 'likertGroup') q.items.forEach(it => { r[it.id] = 1 + (n % 5); });
    else if (q.type === 'likert') r[q.id] = 1 + (n % 5);
    else if (q.type === 'multi') r[q.id] = [q.options[0]];
    else if (q.type === 'text' && q.required) r[q.id] = 'Comment ' + n;
  }));
  return r;
}
const JPEG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xFF, 0xD9]).toString('base64');
function firingReport(photo) {
  const r = { id: id('IFR'), incidentAt: iso(7200000), reportedAt: iso(), anonymous: false, witnessName: 'Cpl Test', serviceId: 'SVC123', place: 'Bay 2', rounds: 1, casualties: 0, description: 'Round discharged during unloading at the bay.', source: 'app' };
  firing.report.fields.forEach(f => { r[f.id] = f.options[0]; });
  if (photo) r.photo = { uri: 'file://p.jpg', base64: JPEG, mime: 'image/jpeg' };
  return r;
}
const accident = () => ({ id: id('ACC'), incidentAt: iso(7200000), reportedAt: iso(), anonymous: true, location: 'Main Gate', landmark: '', vehicleType: 'Civilian', vehicleCategory: 'Two-wheeler', severity: 'Minor', weather: 'Clear', roadCondition: 'Good / Dry', casualties: 0, description: 'Two-wheeler skidded near the gate.', source: 'app' });
const MAKERS = { surveys: () => survey(road, 'SRV'), accidents: accident, firingSurveys: () => survey(firing, 'WHS'), firingReports: () => firingReport(n % 3 === 0), mentalSurveys: () => survey(mental, 'MHS') };

// ---------- a simulated phone ----------
class Phone {
  constructor(name) { this.name = name; this.cursor = 0; this.epoch = null; this.data = {}; SHARED.forEach(k => { this.data[k] = new Map(); }); this.pending = {}; this.calls = 0; this.pages = []; }
  add(kind, count) { this.pending[kind] = (this.pending[kind] || []).concat(Array.from({ length: count }, MAKERS[kind])); }
  pendingCount() { return Object.values(this.pending).reduce((s, l) => s + l.length, 0); }
  // one full sync: push pending records (first request), then pull until hasMore is false
  async sync() {
    for (let first = true; ; first = false) {
      const records = {}; if (first) for (const k of Object.keys(this.pending)) if (this.pending[k].length) records[k] = this.pending[k].slice(0, 200);
      const r = await req('POST', '/api/v2/sync', { cursor: this.cursor, epoch: this.epoch, records });
      this.calls++;
      if (r.status !== 200) throw new Error(`${this.name}: sync ${r.status} ${r.txt.slice(0, 160)}`);
      const res = r.json;
      if (res.reset) SHARED.forEach(k => this.data[k].clear());
      let got = 0;
      for (const k of Object.keys(res.changes)) for (const rec of res.changes[k]) { if (!this.data[k]) throw new Error('unexpected kind in changes: ' + k); this.data[k].set(rec.id, rec); got++; }
      this.pages.push({ got, hasMore: res.hasMore });
      for (const k of Object.keys(res.accepted)) { const acc = new Set(res.accepted[k]); this.pending[k] = (this.pending[k] || []).filter(x => !acc.has(x.id)); }
      this.cursor = res.cursor; this.epoch = res.epoch; this.last = res;
      if (!res.hasMore) return res;
    }
  }
  snapshot() { const o = {}; SHARED.forEach(k => { o[k] = [...this.data[k].values()].sort((a, b) => (a.id < b.id ? -1 : 1)); }); return JSON.stringify(o); }
}
async function serverSnapshot() {
  const o = {};
  for (const k of SHARED) { const r = await req('GET', '/api/' + k); o[k] = (r.json || []).slice().sort((a, b) => (a.id < b.id ? -1 : 1)); }
  return JSON.stringify(o);
}
const rev = async () => (await req('GET', '/api/rev')).json;

(async () => {
  const su = await req('POST', '/api/auth/signup', { email: 'synctest-' + RUN + '@example.com', password: 'SyncPassw0rd', name: 'Sync Test', rank: 'Sergeant', serviceNo: 'S-' + RUN, unit: 'Test Unit', command: 'CAC' });
  TOKEN = su.json && su.json.token ? su.json.token : '';
  if (!TOKEN) { console.log('Cannot create a test account (' + su.status + ' ' + su.txt.slice(0, 120) + '); stopping.'); process.exit(2); }

  // 1. input checks: nothing stored, clear 400
  const before = (await rev()).rev;
  for (const c of [-1, 'abc', 1.5, {}, null, '5']) { const r = await req('POST', '/api/v2/sync', { cursor: c, records: { surveys: [MAKERS.surveys()] } }); ok(r.status === 400 && r.json && r.json.error, 'cursor ' + JSON.stringify(c) + ' -> 400', r.status + ' ' + r.txt.slice(0, 80)); }
  { const r = await req('POST', '/api/v2/sync', { cursor: 0, records: { evil: [] } }); ok(r.status === 400, 'unknown kind -> 400', String(r.status)); }
  { const r = await req('POST', '/api/v2/sync', { cursor: 0, records: { surveys: new Array(201).fill(0).map(MAKERS.surveys) } }); ok(r.status === 413, '201 records of one kind -> 413', String(r.status)); }
  { const r = await req('POST', '/api/v2/sync', { cursor: 0, epoch: 'not-an-epoch' }); ok(r.status === 400, 'bad epoch -> 400', String(r.status)); }
  ok((await rev()).rev === before, 'rejected requests stored nothing');

  // 2. basic convergence: three phones, 20 records each, then everyone syncs again
  const A = new Phone('A'), B = new Phone('B'), C = new Phone('C');
  A.add('surveys', 10); A.add('accidents', 10);
  B.add('firingSurveys', 10); B.add('firingReports', 10);
  C.add('surveys', 5); C.add('firingReports', 5); C.add('accidents', 10);
  await A.sync(); await B.sync(); await C.sync();
  await A.sync(); await B.sync(); await C.sync();
  const truth1 = await serverSnapshot();
  ok(A.pendingCount() === 0 && B.pendingCount() === 0 && C.pendingCount() === 0, 'every record accepted');
  ok(A.snapshot() === truth1 && B.snapshot() === truth1 && C.snapshot() === truth1, 'three phones hold exactly the server data');
  ok(A.cursor === B.cursor && B.cursor === C.cursor && A.cursor === (await rev()).rev, 'same cursor on every phone = server rev', `${A.cursor}/${B.cursor}/${C.cursor}`);
  ok(SHARED.every(k => [...A.data[k].values()].every(x => x.serviceId === undefined && !(x.photo && x.photo.base64))), 'changes carry no serviceId or photo data');
  const withPhoto = [...A.data.firingReports.values()].find(x => x.photo && x.photo.serverPath);
  if (withPhoto) { const ph = await fetch(BASE + withPhoto.photo.serverPath, { headers: Object.assign({ Authorization: 'Bearer ' + TOKEN }, KEY ? { 'X-API-Key': KEY } : {}) }); ok(ph.status === 200, 'photo from another phone downloads', String(ph.status)); }
  else ok(false, 'a synced report carries a photo');

  // 3. retry: the same batch twice stores nothing the second time and uses no seq
  { const batch = Array.from({ length: 5 }, MAKERS.surveys); const r1 = await req('POST', '/api/v2/sync', { cursor: A.cursor, records: { surveys: batch } }); const after1 = r1.json.rev;
    const r2 = await req('POST', '/api/v2/sync', { cursor: A.cursor, records: { surveys: batch } });
    ok(r2.status === 200 && r2.json.accepted.surveys.length === 5 && r2.json.rev === after1, 'retried batch: accepted again, nothing new stored', r2.txt.slice(0, 120));
    ok(after1 - A.cursor === 5, 'five new records used exactly five seqs', `${A.cursor} -> ${after1}`); }

  // 4. simultaneous sync: ten phones push at the same moment, four rounds
  const fleet = Array.from({ length: 10 }, (_, i) => new Phone('P' + i));
  const r0 = (await rev()).rev; let sent = 0;
  for (let round = 0; round < 4; round++) {
    fleet.forEach((p, i) => { const k = SHARED[(i + round) % 4]; p.add(k, 3); p.add('mentalSurveys', i % 2); sent += 3 + (i % 2); });
    await Promise.all(fleet.map(p => p.sync()));
  }
  await Promise.all(fleet.map(p => p.sync())); // everyone catches up on what the others sent last
  const r1 = (await rev()).rev; const truth2 = await serverSnapshot();
  ok(fleet.every(p => p.pendingCount() === 0), 'simultaneous: every record accepted');
  ok(r1 - r0 === sent + 0, 'simultaneous: seq advanced by exactly the records stored (no gaps, no repeats)', `${r1 - r0} vs ${sent}`);
  ok(fleet.every(p => p.snapshot() === truth2), 'simultaneous: all ten phones identical to the server');
  ok(fleet.every(p => p.cursor === r1), 'simultaneous: every cursor = server rev');

  // 5. mental-health responses: stored, never sent back, cursor moves past them
  { const P = new Phone('M'); P.cursor = r1; P.epoch = fleet[0].epoch; P.add('mentalSurveys', 6); const res = await P.sync();
    ok(res.accepted.mentalSurveys && res.accepted.mentalSurveys.length === 6, 'six mental-health responses accepted');
    ok(res.changes.mentalSurveys === undefined && Object.keys(res.changes).every(k => SHARED.indexOf(k) >= 0), 'changes never include mental-health responses');
    ok(res.cursor === r1 + 6 && res.cursor === res.rev, 'cursor moves past private records', `${res.cursor} vs ${r1 + 6}`); }

  // 6. paging: a brand-new phone downloads everything in pages of at most 500
  { const big = new Phone('big'); big.add('surveys', 200); big.add('firingSurveys', 200); await big.sync();
    big.add('surveys', 200); big.add('firingSurveys', 200); await big.sync();
    big.add('surveys', 200); big.add('accidents', 200); await big.sync();
    const counts = (await rev()).counts;
    const total = SHARED.reduce((s, k) => s + counts[k], 0);
    ok(total >= 1200, 'at least 1,200 shared records on the server', String(total));
    const fresh = new Phone('fresh'); await fresh.sync();
    const pages = fresh.pages;
    ok(pages.length === Math.ceil(total / 500), `${total} records arrive in ${Math.ceil(total / 500)} pages`, String(pages.length));
    ok(pages.slice(0, -1).every(p => p.got === 500 && p.hasMore) && !pages[pages.length - 1].hasMore, 'full pages of 500 say hasMore; the last does not', JSON.stringify(pages));
    ok(fresh.snapshot() === await serverSnapshot(), 'paged download identical to the server'); }

  // 7. server reset detection: a cursor ahead of the server, or another epoch, means "start again"
  { const cur = (await rev()).rev;
    const x = await req('POST', '/api/v2/sync', { cursor: cur + 1000 }); ok(x.status === 200 && x.json.reset === true, 'cursor ahead of the server -> reset', x.txt.slice(0, 100));
    const y = await req('POST', '/api/v2/sync', { cursor: 0, epoch: 'ffffffffffffffff' }); ok(y.status === 200 && y.json.reset === true && y.json.epoch !== 'ffffffffffffffff', 'other epoch -> reset', y.txt.slice(0, 100));
    const z = await req('POST', '/api/v2/sync', { cursor: cur, epoch: y.json.epoch }); ok(z.status === 200 && z.json.reset === false && z.json.hasMore === false, 'matching epoch and cursor -> no reset, nothing new', z.txt.slice(0, 100)); }

  // 8. old app builds (POST /api/sync) and v2 phones see the same shared data
  { const old = await req('POST', '/api/sync', { surveys: [MAKERS.surveys()] });
    ok(old.status === 200 && old.json.accepted.surveys === 1, 'old sync still stores records', old.txt.slice(0, 120));
    await A.sync();
    const oldView = {}; SHARED.forEach(k => { oldView[k] = (old.json[k] || []).slice().sort((a, b) => (a.id < b.id ? -1 : 1)); });
    ok(JSON.stringify(oldView) === A.snapshot(), 'old-sync view identical to a v2 phone');
    ok(old.json.rev === A.cursor, 'old sync rev = v2 cursor', `${old.json.rev} vs ${A.cursor}`); }

  console.log(`\nSync v2 tests: ${pass} passed, ${fail} failed`);
  fails.forEach(f => console.log('  FAIL ' + f));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
