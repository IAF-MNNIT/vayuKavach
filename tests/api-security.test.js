// API functional + security test suite. Run against a TEST server (it writes test records), then reset its data.
// usage: node tests/api-security.test.js [apiKey|-] [adminToken|-] [--ratelimit]     (server URL: env IAF_API, default http://localhost:4000)
const fs = require('fs'), path = require('path');
const BASE = process.env.IAF_API || 'http://localhost:4000';
const KEY = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : '';
const ADMIN = process.argv[3] && process.argv[3] !== '-' ? process.argv[3] : '';
const RATE = process.argv.includes('--ratelimit');
const DATA = path.join(__dirname, '..', 'backend-node', 'data');
const road = require(DATA + '/surveySchema.json'), mental = require(DATA + '/mentalSchema.json'), firing = require(DATA + '/firingSchema.json');
let pass = 0, fail = 0; const fails = [];
let TOKEN = ''; // a test account's JWT, sent on every request unless a test sets its own Authorization header
function ok(cond, name, extra) { if (cond) pass++; else { fail++; fails.push(name + (extra ? ' :: ' + extra : '')); } }
async function req(method, p, body, headers = {}, raw) {
  const h = Object.assign({}, headers); if (KEY && !('X-API-Key' in h)) h['X-API-Key'] = KEY;
  if (TOKEN && !('Authorization' in h)) h.Authorization = 'Bearer ' + TOKEN;
  let b;
  if (raw !== undefined) b = raw; else if (body !== undefined) { b = JSON.stringify(body); h['Content-Type'] = 'application/json'; }
  const r = await fetch(BASE + p, { method, headers: h, body: b });
  const txt = await r.text(); let json = null; try { json = JSON.parse(txt); } catch (e) { /* not json */ }
  return { status: r.status, json, txt, headers: r.headers };
}
const iso = (msAgo = 3600000) => new Date(Date.now() - msAgo).toISOString();
let seq = 0; const RUN = Date.now().toString(36); const id = p => p + '-' + RUN + '-' + String(++seq).padStart(4, '0');
function validSurvey(schema, prefix) {
  const r = { id: id(prefix), timestamp: iso(), source: 'app' };
  schema.sections.forEach(s => s.questions.forEach(q => {
    if (q.type === 'single' || q.type === 'select') r[q.id] = q.options[0];
    else if (q.type === 'likertGroup') q.items.forEach(it => { r[it.id] = 3; });
    else if (q.type === 'likert') r[q.id] = 2;
    else if (q.type === 'multi') r[q.id] = [q.options[0]];
    else if (q.type === 'text' && q.required) r[q.id] = 'Some honest comment';
  }));
  return r;
}
const JPEG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xFF, 0xD9]).toString('base64');
function validFiring(extra) {
  const r = { id: id('IFR'), incidentAt: iso(7200000), reportedAt: iso(), anonymous: false, witnessName: 'Cpl Test', serviceId: 'SVC123', place: 'Bay 2', rounds: 1, casualties: 0, description: 'Round discharged during unloading at the bay.', source: 'app' };
  firing.report.fields.forEach(f => { r[f.id] = f.options[0]; });
  return Object.assign(r, extra || {});
}
function validAccident(extra) {
  return Object.assign({ id: id('ACC'), incidentAt: iso(7200000), reportedAt: iso(), anonymous: true, location: 'Main Gate', landmark: '', vehicleType: 'Civilian', vehicleCategory: 'Two-wheeler', severity: 'Minor', weather: 'Clear', roadCondition: 'Good / Dry', casualties: 0, description: 'Two-wheeler skidded near the gate.', source: 'app' }, extra || {});
}

(async () => {
  // ---------- health / headers ----------
  let r = await req('GET', '/api/health', undefined, { 'X-API-Key': '' });
  ok(r.status === 200 && r.json.ok, 'health 200 without key');
  ok(!/[A-Z]:\\|\/c\/|iaf-analytics\.jar/i.test(r.txt), 'health does not leak file paths', r.txt.slice(0, 200));
  ok(!r.headers.get('x-powered-by'), 'no x-powered-by');
  ok(r.headers.get('x-content-type-options') === 'nosniff', 'nosniff header');
  ok(r.headers.get('x-frame-options') === 'DENY', 'frame DENY');
  ok(/no-store/.test(r.headers.get('cache-control') || ''), 'api no-store');
  r = await req('OPTIONS', '/api/sync', undefined, { Origin: 'http://evil.example', 'Access-Control-Request-Method': 'POST' });
  ok(!r.headers.get('access-control-allow-origin'), 'CORS closed to arbitrary origins');

  // ---------- login (every data route needs a signed-in account; records are never linked to it) ----------
  r = await req('GET', '/api/rev'); ok(r.status === 401, 'data routes need login', String(r.status));
  r = await req('POST', '/api/sync', {}); ok(r.status === 401, 'sync needs login');
  r = await req('GET', '/uploads/x.jpg'); ok(r.status === 401, 'uploads need login');
  const acct = { email: 'apitest-' + RUN + '@example.com', password: 'TestPassw0rd', name: 'API Test', rank: 'Sergeant', serviceNo: 'T-' + RUN, unit: 'Test Unit', command: 'CAC' };
  r = await req('POST', '/api/auth/signup', acct); ok(r.status === 201 && typeof r.json.token === 'string', 'signup', r.txt.slice(0, 120));
  TOKEN = r.json && r.json.token ? r.json.token : '';
  if (!TOKEN) { console.log('Cannot create a test account; stopping.'); process.exit(2); }
  r = await req('GET', '/api/rev', undefined, { Authorization: 'Bearer ' + TOKEN.slice(0, -2) + 'xx' }); ok(r.status === 401, 'tampered token -> 401');
  r = await req('GET', '/api/rev'); ok(r.status === 200, 'signed-in -> 200');
  r = await req('GET', '/api/admin/users'); ok(r.status === 403, 'user list needs admin');

  if (KEY) {
    r = await req('GET', '/api/rev', undefined, { 'X-API-Key': '' }); ok(r.status === 401, 'no key -> 401');
    r = await req('GET', '/api/rev', undefined, { 'X-API-Key': 'wrong' }); ok(r.status === 401, 'wrong key -> 401');
    r = await req('GET', '/api/rev'); ok(r.status === 200, 'right key -> 200');
    r = await req('GET', '/uploads/x.jpg', undefined, { 'X-API-Key': '' }); ok(r.status === 401, 'uploads need key');
  }

  // ---------- valid inserts ----------
  const ms = validSurvey(mental, 'MHS');
  r = await req('POST', '/api/mentalSurveys', ms); ok(r.status === 201, 'valid mental survey 201', r.txt);
  r = await req('POST', '/api/mentalSurveys', ms); ok(r.status === 200 && r.json.duplicate === true, 'duplicate id -> 200 duplicate', r.txt);
  const fs1 = validSurvey(firing, 'WHS'); r = await req('POST', '/api/firingSurveys', fs1); ok(r.status === 201, 'valid firing survey 201', r.txt);
  const rs1 = validSurvey(road, 'SRV'); r = await req('POST', '/api/surveys', rs1); ok(r.status === 201, 'valid road survey 201', r.txt);
  const fr1 = validFiring({ photo: { uri: 'file://a.jpg', base64: JPEG, mime: 'image/jpeg' } });
  r = await req('POST', '/api/firingReports', fr1); ok(r.status === 201, 'valid firing report with JPEG 201', r.txt);
  const ac1 = validAccident(); r = await req('POST', '/api/accidents', ac1); ok(r.status === 201, 'valid accident 201', r.txt);
  // a phone whose clock runs 5.5 h ahead in UTC (IST set by hand with a UTC time zone) must not be locked out
  const skew = validSurvey(firing, 'WHS'); skew.timestamp = new Date(Date.now() + 5.5 * 3600000).toISOString();
  r = await req('POST', '/api/firingSurveys', skew); ok(r.status === 201, 'clock 5.5 h ahead accepted', r.txt);
  // the stored type follows the bytes, not the label (gallery pickers re-encode PNG -> JPEG but keep mimeType)
  const PNG = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D, 0x49, 0x48, 0x44, 0x52]).toString('base64');
  const frJ = validFiring({ photo: { uri: 'x.png', base64: JPEG, mime: 'image/png' } });
  r = await req('POST', '/api/firingReports', frJ); ok(r.status === 201, 'JPEG labelled PNG accepted', r.txt);
  const frP = validFiring({ photo: { uri: 'x.jpg', base64: PNG, mime: 'image/jpeg' } });
  r = await req('POST', '/api/firingReports', frP); ok(r.status === 201, 'PNG labelled JPEG accepted', r.txt);
  r = await req('GET', '/api/firingReports');
  const gJ = (r.json || []).find(x => x.id === frJ.id), gP = (r.json || []).find(x => x.id === frP.id);
  ok(gJ && /\.jpg$/.test(gJ.photo.serverPath), 'mislabelled JPEG stored as .jpg', gJ && JSON.stringify(gJ.photo));
  ok(gP && /\.png$/.test(gP.photo.serverPath), 'mislabelled PNG stored as .png', gP && JSON.stringify(gP.photo));
  if (gP) { r = await req('GET', gP.photo.serverPath); ok(r.status === 200 && /image\/png/.test(r.headers.get('content-type')), 'PNG served as image/png'); }

  // ---------- tampering: existing records are never overwritten ----------
  r = await req('POST', '/api/firingReports', Object.assign({}, fr1, { severity: 'Fatal', description: 'tampered tampered tampered', photo: null }));
  ok(r.status === 200 && r.json.duplicate, 'overwrite attempt treated as duplicate');
  r = await req('GET', '/api/firingReports');
  const stored = (r.json || []).find(x => x.id === fr1.id);
  ok(stored && stored.severity === firing.report.fields.find(f => f.id === 'severity').options[0] && stored.description === fr1.description, 'original record unchanged after overwrite attempt');
  ok(stored && stored.serviceId === undefined, 'serviceId never returned to clients');
  ok(stored && stored.photo && !stored.photo.base64 && stored.photo.serverPath, 'photo base64 stripped, stored on disk');
  const sync2 = await req('POST', '/api/sync', { firingReports: [Object.assign({}, fr1, { severity: 'Fatal' })] });
  ok(sync2.status === 200 && sync2.json.stored.firingReports.indexOf(fr1.id) >= 0 && sync2.json.accepted.firingReports === 0, 'sync overwrite attempt ignored', sync2.txt.slice(0, 200));

  // ---------- whitelisting / prototype pollution ----------
  const evil = JSON.parse(JSON.stringify(validAccident()));
  const evilRaw = JSON.stringify(evil).replace(/^\{/, '{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"bad":1}},"evilField":"<script>alert(1)</script>","_synced":true,');
  r = await req('POST', '/api/accidents', undefined, { 'Content-Type': 'application/json' }, evilRaw);
  ok(r.status === 201, 'record with extra keys accepted (keys stripped)', r.txt);
  r = await req('GET', '/api/accidents');
  const ev = (r.json || []).find(x => x.id === evil.id);
  ok(ev && ev.evilField === undefined && ev._synced === undefined && !Object.prototype.hasOwnProperty.call(ev, '__proto__') && ev.polluted === undefined, 'unknown keys and __proto__ stripped', JSON.stringify(ev).slice(0, 200));
  r = await req('GET', '/api/rev'); ok(r.json && r.json.polluted === undefined, 'no global prototype pollution');

  // ---------- strict type validation ----------
  const bad = [];
  const m1 = validSurvey(mental, 'MHS'); m1.w1 = true; bad.push(['likert boolean', '/api/mentalSurveys', m1]);
  const m2 = validSurvey(mental, 'MHS'); m2.w1 = '3'; bad.push(['likert string', '/api/mentalSurveys', m2]);
  const m3 = validSurvey(mental, 'MHS'); m3.w1 = 3.5; bad.push(['likert fractional', '/api/mentalSurveys', m3]);
  const m4 = validSurvey(mental, 'MHS'); m4.w1 = 6; bad.push(['likert out of range', '/api/mentalSurveys', m4]);
  const m5 = validSurvey(mental, 'MHS'); m5.rankCat = 'General'; bad.push(['unknown option', '/api/mentalSurveys', m5]);
  const m6 = validSurvey(mental, 'MHS'); delete m6.selfharm; bad.push(['missing required', '/api/mentalSurveys', m6]);
  const m7 = validSurvey(mental, 'MHS'); m7.measures = ['A confidential helpline', 'A confidential helpline']; bad.push(['duplicate multi option', '/api/mentalSurveys', m7]);
  const m8 = validSurvey(mental, 'MHS'); m8.measures = mental.sections[3].questions[3].options.slice(0, 4); bad.push(['too many multi options', '/api/mentalSurveys', m8]);
  const m9 = validSurvey(mental, 'MHS'); m9.measures = ['Other']; bad.push(['Other without text', '/api/mentalSurveys', m9]);
  const m10 = validSurvey(mental, 'MHS'); m10.comments = 'x'.repeat(1001); bad.push(['text too long', '/api/mentalSurveys', m10]);
  const m11 = validSurvey(mental, 'MHS'); m11.timestamp = new Date(Date.now() + 2 * 86400000).toISOString(); bad.push(['future timestamp (2 days ahead)', '/api/mentalSurveys', m11]);
  const m12 = validSurvey(mental, 'MHS'); m12.timestamp = '2026-02-31T00:00:00Z'; bad.push(['impossible date', '/api/mentalSurveys', m12]);
  const m13 = validSurvey(mental, 'MHS'); m13.timestamp = 1796031522013; bad.push(['numeric timestamp', '/api/mentalSurveys', m13]);
  const m14 = validSurvey(mental, 'MHS'); m14.timestamp = '1999-01-01T00:00:00Z'; bad.push(['ancient timestamp', '/api/mentalSurveys', m14]);
  for (const badId of ['../../etc/passwd', 'a b c', 'x'.repeat(65), 'ab', '', null]) { const mm = validSurvey(mental, 'MHS'); mm.id = badId; bad.push(['bad id ' + JSON.stringify(badId).slice(0, 20), '/api/mentalSurveys', mm]); }
  const mo = validSurvey(mental, 'MHS'); mo.id = { $ne: 1 }; bad.push(['object id', '/api/mentalSurveys', mo]);
  bad.push(['body is array', '/api/mentalSurveys', [validSurvey(mental, 'MHS')]]);
  bad.push(['body is string', '/api/mentalSurveys', 'hello']);
  bad.push(['firing: bad field option', '/api/firingReports', validFiring({ weaponType: 'Bazooka' })]);
  bad.push(['firing: rounds negative', '/api/firingReports', validFiring({ rounds: -1 })]);
  bad.push(['firing: casualties huge', '/api/firingReports', validFiring({ casualties: 1e9 })]);
  bad.push(['firing: casualties string', '/api/firingReports', validFiring({ casualties: '2' })]);
  bad.push(['firing: description short', '/api/firingReports', validFiring({ description: 'short' })]);
  bad.push(['firing: description huge', '/api/firingReports', validFiring({ description: 'a'.repeat(1501) })]);
  bad.push(['firing: name too long', '/api/firingReports', validFiring({ witnessName: 'n'.repeat(81) })]);
  bad.push(['firing: no name, not anonymous', '/api/firingReports', validFiring({ witnessName: '   ' })]);
  bad.push(['firing: future incident (2 days ahead)', '/api/firingReports', validFiring({ incidentAt: new Date(Date.now() + 2 * 86400000).toISOString() })]);
  bad.push(['photo: HTML disguised as JPEG', '/api/firingReports', validFiring({ photo: { uri: 'x', base64: Buffer.from('<html><script>alert(1)</script></html>').toString('base64'), mime: 'image/jpeg' } })]);
  bad.push(['photo: non-base64 chars', '/api/firingReports', validFiring({ photo: { uri: 'x', base64: '../../../<>"', mime: 'image/jpeg' } })]);

  bad.push(['photo: too large', '/api/firingReports', validFiring({ photo: { uri: 'x', base64: JPEG + 'A'.repeat(2900000), mime: 'image/jpeg' } })]);
  bad.push(['photo: not an object', '/api/firingReports', validFiring({ photo: 'file:///etc/passwd' })]);
  bad.push(['accident: bad severity', '/api/accidents', validAccident({ severity: 'Apocalyptic' })]);
  bad.push(['road survey: likert as text', '/api/surveys', Object.assign(validSurvey(road, 'SRV'), { q7: 'always' })]);
  for (const [name, p, body] of bad) { const x = await req('POST', p, body); ok(x.status === 400 && x.json && x.json.error, 'reject: ' + name, x.status + ' ' + x.txt.slice(0, 120)); }

  // ---------- malformed requests: JSON errors, no stack traces ----------
  r = await req('POST', '/api/sync', undefined, { 'Content-Type': 'application/json' }, '{"surveys": [ broken');
  ok(r.status === 400 && r.json && !/at \w+ \(|node_modules|SyntaxError/.test(r.txt), 'malformed JSON -> clean 400', r.txt.slice(0, 160));
  r = await req('POST', '/api/sync', undefined, { 'Content-Type': 'text/plain' }, 'surveys=1');
  ok(r.status === 415, 'non-JSON content type rejected', r.status + ' ' + r.txt.slice(0, 100));
  r = await req('POST', '/api/sync', { surveys: 'not an array' }); ok(r.status === 400, 'sync kind not array -> 400');
  r = await req('POST', '/api/sync', { firingSurveys: new Array(201).fill(0).map(() => validSurvey(firing, 'WHS')) }); ok(r.status === 413, 'too many records -> 413', String(r.status));
  r = await req('POST', '/api/sync', undefined, { 'Content-Type': 'application/json' }, '{"x":"' + 'a'.repeat(13 * 1024 * 1024) + '"}');
  ok(r.status === 413 && r.json && r.json.error === 'Payload too large', 'oversized body -> 413 JSON', r.status + ' ' + r.txt.slice(0, 80));
  r = await req('GET', '/api/does-not-exist'); ok(r.status === 404 && r.json, 'unknown route -> JSON 404');

  // ---------- sync: shape + privacy ----------
  const ms2 = validSurvey(mental, 'MHS');
  r = await req('POST', '/api/sync', { mentalSurveys: [ms2], firingSurveys: [validSurvey(firing, 'WHS')], firingReports: [validFiring()], surveys: [], accidents: [] });
  ok(r.status === 200 && r.json.stored.mentalSurveys.indexOf(ms2.id) >= 0, 'sync stores mental survey', r.txt.slice(0, 200));
  ok(r.json && r.json.mentalSurveys === undefined, 'sync never returns mental-health responses');
  ok(r.json && Array.isArray(r.json.firingReports) && r.json.firingReports.every(x => x.serviceId === undefined && !(x.photo && x.photo.base64)), 'sync strips serviceId and photo data');
  r = await req('POST', '/api/sync', { mentalSurveys: [Object.assign(validSurvey(mental, 'MHS'), { w1: 9 })] });
  ok(r.status === 200 && r.json.rejected.length === 1 && r.json.rejected[0].kind === 'mentalSurveys', 'sync reports rejected records');
  // a repeated id inside one batch: the first copy wins, and the second cannot replace its photo file
  const dupId = id('IFR'), JPEG2 = JPEG + 'AAAAAAAA';
  const d1 = validFiring({ id: dupId, photo: { uri: 'a', base64: JPEG, mime: 'image/jpeg' } });
  const d2 = validFiring({ id: dupId, description: 'Second copy that must not replace the first.', photo: { uri: 'b', base64: JPEG2, mime: 'image/jpeg' } });
  r = await req('POST', '/api/sync', { firingReports: [d1, d2] });
  const dd = r.json && (r.json.firingReports || []).find(x => x.id === dupId);
  ok(r.status === 200 && r.json.accepted.firingReports === 1 && dd && dd.description === d1.description, 'in-batch duplicate stored once (first copy)', r.txt.slice(0, 160));
  if (dd) { const ph = await fetch(BASE + dd.photo.serverPath, { headers: Object.assign({ Authorization: 'Bearer ' + TOKEN }, KEY ? { 'X-API-Key': KEY } : {}) }); const buf = Buffer.from(await ph.arrayBuffer()); ok(buf.equals(Buffer.from(JPEG, 'base64')), 'first copy keeps its own photo bytes'); }
  // a hostile id in a rejected record must not be able to forge server log lines
  r = await req('POST', '/api/sync', { firingSurveys: [{ id: 'x\nFAKE-LOG-LINE injected', timestamp: 'bad' }] });
  ok(r.status === 200 && r.json.rejected.length === 1, 'record with newline in id rejected');

  // ---------- admin-only routes ----------
  r = await req('GET', '/api/mentalSurveys', undefined, ADMIN ? { 'X-Admin-Token': 'nope' } : {}); ok(r.status === 403, 'raw mental records need admin', String(r.status));
  r = await req('GET', '/api/export/mentalSurveys.csv'); ok(r.status === 403, 'mental CSV export needs admin');
  // records are never deleted through the API, and the data can only be wiped by the developer command
  r = await req('POST', '/api/reset', {}); ok(r.status === 404, 'reset route removed', String(r.status));
  r = await req('DELETE', '/api/firingReports/' + fr1.id); ok(r.status === 404, 'delete route removed', String(r.status));
  if (ADMIN) {
    r = await req('GET', '/api/mentalSurveys', undefined, { 'X-Admin-Token': ADMIN }); ok(r.status === 200 && Array.isArray(r.json), 'admin can read mental records');
    r = await req('POST', '/api/reset', {}, { 'X-Admin-Token': ADMIN }); ok(r.status === 404, 'reset route removed even for admin', String(r.status));
    r = await req('DELETE', '/api/firingReports/' + fr1.id, undefined, { 'X-Admin-Token': ADMIN }); ok(r.status === 404, 'delete route removed even for admin', String(r.status));
    r = await req('GET', '/api/firingReports'); ok((r.json || []).some(x => x.id === fr1.id), 'report still stored after delete attempt');
  }

  // ---------- CSV formula injection ----------
  const inj = validFiring({ description: '=HYPERLINK("http://evil","click me please")', place: '+cmd|calc' });
  r = await req('POST', '/api/firingReports', inj); ok(r.status === 201, 'formula-like text accepted as data');
  r = await req('GET', '/api/export/firingReports.csv');
  ok(r.status === 200 && r.txt.indexOf("\"'=HYPERLINK") >= 0 && r.txt.indexOf("'+cmd|calc") >= 0 && !/,=HYPERLINK/.test(r.txt), 'CSV cells neutralised', r.txt.slice(0, 300));
  ok(r.txt.indexOf('SVC123') < 0, 'CSV omits service IDs');

  // ---------- insights: whitelist + engine ----------
  for (const q of ['/api/insights?days=abc', '/api/insights?rank=--surveys', '/api/insights?command=../../x', '/api/insights/mental?group=evil', '/api/insights/firing?days=7', '/api/insights/mental?group=--schema'])
  { const x = await req('GET', q); ok(x.status === 400, 'reject filter ' + q, String(x.status)); }
  r = await req('GET', '/api/insights/mental');
  ok(r.status === 200 && r.json.engine === 'java' && (r.json.survey.n < 5) === (r.json.survey.suppressed === true), 'mental insights suppressed exactly when < 5 responses', r.txt.slice(0, 160));
  for (const g of mental.analytics ? (mental.sections[0].questions.find(q => q.id === 'rankCat') || { options: [] }).options : []) {
    const x = await req('GET', '/api/insights/mental?group=' + encodeURIComponent(g));
    ok(x.status === 400, 'mental results not available per group "' + g + '" (privacy)', String(x.status));
  }
  ok(!/"comments"\s*:\s*"/.test(r.txt) && r.txt.indexOf(ms.id) < 0, 'mental insights expose no raw answers or ids');
  { const x = await req('GET', '/api/insights/mental?days=30'); ok(x.status === 400, 'mental results not available per period (privacy)', String(x.status)); }
  { const rv = await req('GET', '/api/rev'); const total = rv.json.counts.mentalSurveys; const x = await req('GET', '/api/insights/mental');
    ok(x.json && x.json.survey.n === total - (total % 5), 'mental results published in batches of 5 (' + (x.json && x.json.survey.n) + ' of ' + total + ')');
    ok(x.json && x.json.publishBatch === 5 && x.json.received === total, 'mental results say the batch size and how many responses arrived', x.json && (x.json.publishBatch + '/' + x.json.received));
    ok(x.json && (x.json.survey.indices || []).every(ix => ix.values === undefined), 'mental results carry no per-respondent index scores'); }
  { const x = await req('GET', '/api/insights/MENTAL'); const h = await req('GET', '/api/health'); ok(x.status === 404 && h.status === 200, 'uppercase module path is 404 and the server stays up', x.status + '/' + h.status); }
  { const x = await req('GET', '/api/MENTALSURVEYS'); ok(x.status === 404, 'routes are case-sensitive (no admin-gate bypass)', String(x.status)); }
  r = await req('GET', '/api/insights/firing'); ok(r.status === 200 && r.json.engine === 'java' && r.json.incident.n >= 1, 'firing insights OK', r.txt.slice(0, 160));
  r = await req('GET', '/api/insights/firing?group=' + encodeURIComponent('SNCO (Sgt–MWO)') + '&days=30'); ok(r.status === 200, 'firing filter with unicode group');
  r = await req('GET', '/api/insights?rank=Officers&days=90'); ok(r.status === 200 && r.json.engine === 'java', 'road insights OK');

  // ---------- path traversal on uploads ----------
  for (const p of ['/uploads/../data/surveys.json', '/uploads/..%2f..%2fsrc%2fserver.js', '/uploads/%2e%2e/%2e%2e/package.json', '/uploads/.env'])
  { const x = await req('GET', p); ok(x.status === 404 || x.status === 403 || x.status === 400, 'traversal blocked ' + p, x.status + ' ' + x.txt.slice(0, 60)); }
  r = await req('GET', (stored && stored.photo && stored.photo.serverPath) || '/uploads/missing.jpg'); ok(r.status === 200 && /image\/jpeg/.test(r.headers.get('content-type')), 'uploaded photo served as image/jpeg');

  // ---------- rate limiting (last: it exhausts this client's write budget for a minute) ----------
  if (RATE) {
    let limited = false;
    for (let i = 0; i < 130 && !limited; i++) { const x = await req('POST', '/api/firingSurveys', validSurvey(firing, 'WHS')); if (x.status === 429) limited = true; }
    ok(limited, 'write rate limit triggers (429)');
  }

  console.log(`\nAPI tests: ${pass} passed, ${fail} failed`);
  fails.forEach(f => console.log('  FAIL ' + f));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
