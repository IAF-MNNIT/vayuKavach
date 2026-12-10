// Property-based fuzzing of the server validator (no server needed). usage: node tests/validator-fuzz.test.mjs [iterations] [seed]
// 1. clean() never throws, whatever the input
// 2. anything clean() accepts satisfies the schema invariants (types, options, ranges, lengths, whitelist)
// 3. valid app-style records (random but legal answers) are always accepted (no false rejections)
// 4. the server's date parser and the engines' parser agree (accepted timestamps are never dropped by analytics)
// 5. no prototype pollution
import { createRequire } from 'module';
import path from 'path';
import { pathToFileURL } from 'url';
const require = createRequire(import.meta.url);
const { ROOT, prepareEngine } = require('./_engine.js');
const { parseTs } = await import(pathToFileURL(path.join(prepareEngine(), 'generic.mjs')).href);
const V = require(path.join(ROOT, 'backend-node/src/validate.js'));
const road = require(path.join(ROOT, 'backend-node/data/surveySchema.json'));
const mental = require(path.join(ROOT, 'backend-node/data/mentalSchema.json'));
const firing = require(path.join(ROOT, 'backend-node/data/firingSchema.json'));
const SCHEMAS = { surveys: road, mentalSurveys: mental, firingSurveys: firing };

const N = +(process.argv[2] || 100000);
let seed = +(process.argv[3] || 12345) >>> 0;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const NOW = Date.now();
const iso = ms => new Date(ms).toISOString();
const JPEG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]).toString('base64');
const PNG = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D, 0x49, 0x48, 0x44, 0x52]).toString('base64');
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00', 'binary').toString('base64');
const ACC = { vehicleType: ['IAF Vehicle', 'Civilian', 'Both'], severity: ['Minor', 'Moderate Injury', 'Critical'], weather: ['Clear', 'Rain', 'Fog / Mist', 'Dust / Haze'], roadCondition: ['Good / Dry', 'Wet / Slippery', 'Potholes / Damaged', 'Under Construction', 'Poorly Lit'] };
const CATEGORY = ['Two-wheeler', 'Four-wheeler', 'Heavy vehicle', 'Pedestrian involved'];
const LIM = { other: 200, text: 1000, name: 80, serviceId: 40, place: 120, description: 1500, uri: 500 };
const qsOf = s => { const q = []; s.sections.forEach(x => x.questions.forEach(y => q.push(y))); return q; };
const ALL_OPTIONS = [].concat(...Object.values(SCHEMAS).map(s => qsOf(s).filter(q => q.options).map(q => q.options)), firing.report.fields.map(f => f.options).flat(), Object.values(ACC).flat());

// ---------- valid (app-like) generators ----------
const words = ['bay', 'night', 'faulty', 'spring', 'ok', 'Ünïcödé', 'तनाव', '😀', 'drill', 'leave', 'family'];
const text = (min, max) => { let s = ''; const L = ri(min, max); while (s.length < L) s += pick(words) + ' '; s = s.slice(0, L); if (s.trim().length < min) s = 'x'.repeat(min); return s; };
const id = p => p + '-' + Math.floor(rnd() * 1e9).toString(36) + '-' + ri(0, 9999);
function validSurvey(kind) {
  const s = SCHEMAS[kind]; const r = { id: id('S'), timestamp: iso(NOW - ri(0, 400) * 86400000 - ri(0, 86399999)), source: 'app' };
  for (const q of qsOf(s)) {
    if (q.type === 'likertGroup') { for (const it of q.items) if (it.required || rnd() < 0.8) r[it.id] = ri(1, 5); continue; }
    if (!q.required && rnd() < 0.3) continue;
    if (q.type === 'single' || q.type === 'select') { r[q.id] = pick(q.options); if (q.allowOther && r[q.id] === 'Other') r[q.id + '_other'] = text(1, LIM.other); }
    else if (q.type === 'likert') r[q.id] = ri(1, 5);
    else if (q.type === 'multi') { const k = ri(1, q.maxSelect || q.options.length); const sel = []; while (sel.length < k) { const o = pick(q.options); if (sel.indexOf(o) < 0) sel.push(o); } r[q.id] = sel; if (sel.indexOf('Other') >= 0) r[q.id + '_other'] = text(1, LIM.other); }
    else if (q.type === 'text') r[q.id] = text(1, LIM.text);
  }
  return r;
}
function photo() { const r = rnd(); if (r < 0.5) return undefined; if (r < 0.6) return null; const b = rnd() < 0.5 ? JPEG : PNG; return { uri: 'file:///cache/' + id('p') + (rnd() < 0.5 ? '.png' : '.jpg'), base64: b + 'AAAA'.repeat(ri(0, 50)), mime: pick(['image/jpeg', 'image/png', undefined, 'image/heic']) }; }
function reporter(r) { r.anonymous = rnd() < 0.4; if (!r.anonymous) { r.witnessName = text(1, LIM.name); if (rnd() < 0.5) r.serviceId = text(1, LIM.serviceId); } return r; }
function validFiring() {
  const t = NOW - ri(0, 365) * 86400000;
  const r = reporter({ id: id('IFR'), incidentAt: iso(t), reportedAt: iso(Math.min(NOW, t + ri(0, 72) * 3600000)), source: 'app', description: text(10, LIM.description) });
  if (rnd() < 0.5) r.place = text(0, LIM.place);
  for (const f of firing.report.fields) r[f.id] = pick(f.options);
  if (rnd() < 0.8) r.rounds = ri(1, 30); if (rnd() < 0.8) r.casualties = ri(0, 50);
  const p = photo(); if (p !== undefined) r.photo = p;
  return r;
}
function validAccident() {
  const t = NOW - ri(0, 365) * 86400000;
  const r = reporter({ id: id('ACC'), incidentAt: iso(t), reportedAt: iso(Math.min(NOW, t + ri(0, 72) * 3600000)), source: 'app', location: text(1, LIM.place), description: text(10, LIM.description) });
  if (rnd() < 0.5) r.landmark = text(0, LIM.place);
  for (const k of Object.keys(ACC)) r[k] = pick(ACC[k]);
  r.vehicleCategory = pick(CATEGORY); if (rnd() < 0.8) r.casualties = ri(0, 50);
  const p = photo(); if (p !== undefined) r.photo = p;
  return r;
}
const VALID = { surveys: () => validSurvey('surveys'), mentalSurveys: () => validSurvey('mentalSurveys'), firingSurveys: () => validSurvey('firingSurveys'), firingReports: validFiring, accidents: validAccident };

// ---------- hostile values and mutations ----------
const longs = [199, 200, 201, 1000, 1001, 1500, 1501, 5000].map(n => 'a'.repeat(n));
const isoEdge = ['2026-02-29T10:00:00Z', '2024-02-29T10:00:00Z', '2026-02-31T00:00:00Z', '2026-13-01T00:00:00Z', '2026-06-01T24:00:00Z', '2026-06-01T23:59:60Z', '2026-06-01T10:00:00+05:30', '2026-06-01T10:00:00+19:00', '2026-06-01T10:00:00.1234Z', '2026-06-01 10:00:00Z', '2026-06-01T10:00:00', '2019-12-31T23:59:59Z', '2020-01-01T00:00:00Z', '+002026-06-01T10:00:00Z', '2026-06-01T10:00:00z', '2026-6-1T10:00:00Z', iso(NOW + 23 * 3600000), iso(NOW + 25 * 3600000), iso(NOW), '0', '', 'null'];
const scalars = [null, true, false, 0, -0, -1, 1, 2, 3, 4, 5, 6, 2.5, 1e21, 9007199254740993, 1e-7, '', ' ', 'a', '3', '5', 'Other', ' Other', 'other', '__proto__', 'constructor', 'toString', '=cmd|\' /C calc\'!A0', '<script>alert(1)</script>', '\u0000', '\u202e\u202d', '\u200b', '😀'.repeat(60), 'तनाव', 'A\nB\rC', ...longs, ...isoEdge];
function rv(d = 0) {
  const r = rnd();
  if (r < 0.55 || d > 2) return pick(scalars);
  if (r < 0.7) return pick(ALL_OPTIONS);
  if (r < 0.85) { const a = []; const n = ri(0, 6); for (let i = 0; i < n; i++) a.push(rnd() < 0.6 ? pick(ALL_OPTIONS) : rv(d + 1)); return a; }
  const o = {}; const n = ri(0, 4); for (let i = 0; i < n; i++) o[pick(['uri', 'base64', 'mime', 'x', 'id', '0'])] = rv(d + 1); return o;
}
function keysFor(kind) {
  if (kind === 'firingReports') return ['id', 'incidentAt', 'reportedAt', 'anonymous', 'witnessName', 'serviceId', 'place', 'rounds', 'casualties', 'description', 'photo', 'source'].concat(firing.report.fields.map(f => f.id));
  if (kind === 'accidents') return ['id', 'incidentAt', 'reportedAt', 'anonymous', 'witnessName', 'serviceId', 'location', 'landmark', 'vehicleType', 'vehicleCategory', 'severity', 'weather', 'roadCondition', 'casualties', 'description', 'photo', 'source'];
  const out = ['id', 'timestamp', 'source']; for (const q of qsOf(SCHEMAS[kind])) { if (q.type === 'likertGroup') q.items.forEach(it => out.push(it.id)); else { out.push(q.id); out.push(q.id + '_other'); } } return out;
}
function mutate(kind, r) {
  const keys = keysFor(kind); const n = ri(1, 4);
  for (let i = 0; i < n; i++) {
    const m = rnd(); const k = pick(keys);
    if (m < 0.2) delete r[k];
    else if (m < 0.6) r[k] = rv();
    else if (m < 0.7) r[pick(['evil', '_synced', '_rejected', 'serverPath', 'prototype', '0'])] = rv();
    else if (m < 0.8 && Array.isArray(r[k]) && r[k].length) r[k] = r[k].concat([r[k][0]]); // duplicate option
    else if (m < 0.85) r.photo = pick([{ uri: 'x', base64: GIF, mime: 'image/png' }, { uri: 'x', base64: 'PHNjcmlwdD4=', mime: 'image/jpeg' }, { uri: 'x', base64: JPEG + '!!', mime: 'image/jpeg' }, { uri: 'a'.repeat(501), base64: JPEG }, { base64: JPEG + 'A'.repeat(2800001) }, { uri: 'x', base64: ' ' + JPEG }, { uri: 'x', base64: '\n' + PNG }, 'file:///etc/passwd', [JPEG]]);
    else if (m < 0.9) r.anonymous = rv();
    else r[k] = pick(ALL_OPTIONS);
  }
  return r;
}

// ---------- invariants for accepted records ----------
const ISO_OK = v => typeof v === 'string' && isFinite(V.parseIso(v)) && V.parseIso(v) >= Date.parse('2020-01-01T00:00:00Z') && V.parseIso(v) <= Date.now() + 24 * 3600000 + 1000;
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const s = (v, max, min = 0) => typeof v === 'string' && v.length <= max && v.trim().length >= min;
function check(kind, rec) {
  const errs = [];
  const allowed = new Set(kind === 'firingReports' || kind === 'accidents' ? keysFor(kind).concat(['mime']) : keysFor(kind));
  for (const k of Object.keys(rec)) if (!allowed.has(k)) errs.push('unexpected key ' + k);
  if (Object.prototype.hasOwnProperty.call(rec, '__proto__')) errs.push('__proto__ own key');
  if (!(typeof rec.id === 'string' && V.ID_RE.test(rec.id))) errs.push('bad id');
  if (!/^[a-z]{1,12}$/.test(rec.source)) errs.push('bad source');
  if (SCHEMAS[kind]) {
    if (!ISO_OK(rec.timestamp)) errs.push('bad timestamp ' + rec.timestamp);
    if (!isFinite(parseTs(rec.timestamp))) errs.push('engine cannot parse accepted timestamp ' + rec.timestamp);
    for (const q of qsOf(SCHEMAS[kind])) {
      if (q.type === 'likertGroup') { for (const it of q.items) { const v = rec[it.id]; if (v === undefined) { if (it.required) errs.push('missing ' + it.id); } else if (!int(v, 1, 5)) errs.push('bad likert ' + it.id + '=' + JSON.stringify(v)); } continue; }
      const v = rec[q.id];
      if (v === undefined) { if (q.required) errs.push('missing required ' + q.id); if (rec[q.id + '_other'] !== undefined) errs.push('orphan _other ' + q.id); continue; }
      if (q.type === 'single' || q.type === 'select') { if (q.options.indexOf(v) < 0) errs.push('bad option ' + q.id); if ((rec[q.id + '_other'] !== undefined) !== (q.allowOther === true && v === 'Other')) errs.push('_other mismatch ' + q.id); }
      else if (q.type === 'likert') { if (!int(v, 1, 5)) errs.push('bad likert ' + q.id); }
      else if (q.type === 'multi') {
        if (!Array.isArray(v) || v.some(x => q.options.indexOf(x) < 0) || new Set(v).size !== v.length || v.length > (q.maxSelect || q.options.length) || (q.required && !v.length)) errs.push('bad multi ' + q.id + '=' + JSON.stringify(v));
        if (Array.isArray(v) && (rec[q.id + '_other'] !== undefined) !== (v.indexOf('Other') >= 0)) errs.push('_other mismatch ' + q.id);
      } else if (q.type === 'text') { if (!s(v, LIM.text, q.required ? 1 : 0)) errs.push('bad text ' + q.id); }
      if (rec[q.id + '_other'] !== undefined && !s(rec[q.id + '_other'], LIM.other, 1)) errs.push('bad _other ' + q.id);
    }
  } else {
    if (!ISO_OK(rec.incidentAt)) errs.push('bad incidentAt'); if (!ISO_OK(rec.reportedAt)) errs.push('bad reportedAt ' + rec.reportedAt);
    if (!isFinite(parseTs(rec.incidentAt))) errs.push('engine cannot parse incidentAt');
    if (typeof rec.anonymous !== 'boolean') errs.push('anonymous not boolean');
    if (rec.anonymous && (rec.witnessName !== '' || rec.serviceId !== '')) errs.push('anonymous report kept identity');
    if (!rec.anonymous && (!s(rec.witnessName, LIM.name, 1) || rec.witnessName !== rec.witnessName.trim())) errs.push('bad witnessName');
    if (!s(rec.serviceId, LIM.serviceId)) errs.push('bad serviceId');
    if (!int(rec.casualties, 0, 50)) errs.push('bad casualties');
    if (!s(rec.description, LIM.description, 10)) errs.push('bad description');
    if (kind === 'firingReports') {
      for (const f of firing.report.fields) if (f.options.indexOf(rec[f.id]) < 0) errs.push('bad field ' + f.id);
      if (!int(rec.rounds, 1, 100)) errs.push('bad rounds'); if (!s(rec.place, LIM.place)) errs.push('bad place');
    } else {
      for (const k of Object.keys(ACC)) if (ACC[k].indexOf(rec[k]) < 0) errs.push('bad ' + k);
      if (CATEGORY.indexOf(rec.vehicleCategory) < 0) errs.push('bad vehicleCategory');
      if (!s(rec.location, LIM.place, 1) || !s(rec.landmark, LIM.place)) errs.push('bad location/landmark');
    }
    const p = rec.photo;
    if (p !== null) {
      if (typeof p !== 'object' || Array.isArray(p)) errs.push('photo not object');
      else {
        for (const k of Object.keys(p)) if (['uri', 'base64', 'mime'].indexOf(k) < 0) errs.push('photo key ' + k);
        if (p.uri !== undefined && !s(p.uri, LIM.uri)) errs.push('bad photo uri');
        if (p.base64 !== undefined) {
          const head = Buffer.from(p.base64.replace(/\s/g, '').slice(0, 16), 'base64');
          const real = head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF ? 'image/jpeg' : head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47 ? 'image/png' : null;
          if (!real || p.mime !== real) errs.push('photo mime ' + p.mime + ' vs bytes ' + real);
          if (p.base64.length > 2800000) errs.push('photo too large');
        } else if (p.mime !== undefined) errs.push('mime without data');
      }
    }
  }
  try { JSON.stringify(rec); } catch (e) { errs.push('not serialisable'); }
  return errs;
}

// ---------- self-test: the checker must flag corrupted records (guards against a vacuous oracle) ----------
{
  const corrupt = {
    mentalSurveys: [r => { r.w1 = 6; }, r => { r.rankCat = 'General'; }, r => { r.evil = 1; }, r => { r.timestamp = '2026-02-31T00:00:00Z'; }, r => { r.id = '../x'; }, r => { r.measures = ['x']; }],
    firingReports: [r => { r.rounds = 0; }, r => { r.casualties = 51; }, r => { r.anonymous = true; r.witnessName = 'X'; }, r => { r.photo = { uri: 'x', base64: GIF, mime: 'image/png' }; }, r => { r.photo = { uri: 'x', base64: JPEG, mime: 'image/png' }; }, r => { r.description = 'short'; }, r => { r.severity = 'Bad'; }],
    accidents: [r => { r.vehicleCategory = 'Tank'; }, r => { r.location = ''; }, r => { r.reportedAt = iso(NOW + 30 * 3600000); }],
  };
  let missed = 0;
  for (const kind of Object.keys(corrupt)) for (const f of corrupt[kind]) {
    let rec; do { const res = V.clean(kind, JSON.parse(JSON.stringify(VALID[kind]()))); rec = res.rec; } while (!rec);
    if (check(kind, rec).length) { console.log('self-test: clean record flagged', kind, check(kind, rec)); missed++; continue; }
    f(rec); if (!check(kind, rec).length) { console.log('self-test: checker missed corruption in', kind, f.toString()); missed++; }
  }
  if (missed) process.exit(3);
  console.log('checker self-test passed (' + Object.values(corrupt).flat().length + ' corruptions detected)');
}

// ---------- run ----------
const KINDS = Object.keys(VALID);
const stats = {}; KINDS.forEach(k => { stats[k] = { validOk: 0, validRejected: 0, mutAccepted: 0, mutRejected: 0 }; });
let throws = 0, violations = 0, falseRejects = 0, isoDisagree = 0; const samples = [];
for (let i = 0; i < N; i++) {
  const kind = KINDS[i % KINDS.length];
  const isValid = rnd() < 0.25;
  let input = VALID[kind]();
  if (!isValid) {
    if (rnd() < 0.03) input = rv();
    else input = mutate(kind, input);
  }
  let json = JSON.stringify(input);
  if (!isValid && json && json[0] === '{' && rnd() < 0.05) json = json.replace(/^\{/, '{"__proto__":{"polluted":"yes","id":"P"},"constructor":{"prototype":{"bad":1}},');
  let parsed; try { parsed = JSON.parse(json === undefined ? 'null' : json); } catch (e) { continue; }
  let res;
  try { res = V.clean(kind, parsed); } catch (e) { throws++; if (samples.length < 8) samples.push('THROW ' + kind + ' ' + e.message + ' ' + String(json).slice(0, 200)); continue; }
  if (!res || !Array.isArray(res.errors)) { throws++; continue; }
  if (res.errors.length === 0) {
    const v = check(kind, res.rec);
    if (v.length) { violations++; if (samples.length < 8) samples.push('VIOLATION ' + kind + ' ' + v.slice(0, 3).join('; ') + ' <= ' + String(json).slice(0, 200)); }
    if (isValid) stats[kind].validOk++; else stats[kind].mutAccepted++;
  } else {
    if (isValid) { falseRejects++; stats[kind].validRejected++; if (samples.length < 8) samples.push('FALSE REJECT ' + kind + ' ' + res.errors.slice(0, 3).join('; ')); }
    else stats[kind].mutRejected++;
  }
  if (({}).polluted !== undefined || ({}).bad !== undefined || Object.keys(Object.prototype).length) { console.log('PROTOTYPE POLLUTED at iteration', i); process.exit(2); }
}
// server date parser vs engine date parser
for (let i = 0; i < 20000; i++) {
  const p = n => String(n).padStart(2, '0');
  const str = pick([
    () => `${ri(2019, 2027)}-${p(ri(0, 13))}-${p(ri(0, 32))}T${p(ri(0, 25))}:${p(ri(0, 61))}:${p(ri(0, 61))}${pick(['Z', '.5Z', '.123Z', '.1234Z', '+05:30', '-03:00', '+18:00', '+19:00', '+05:60', '', 'z'])}`,
    () => pick(isoEdge), () => iso(NOW - ri(0, 2e10)), () => pick(scalars),
  ])();
  const a = V.parseIso(str), b = parseTs(str);
  if (!(Number.isNaN(a) && Number.isNaN(b)) && a !== b) { isoDisagree++; if (samples.length < 12) samples.push('ISO DISAGREE ' + JSON.stringify(str) + ' server=' + a + ' engine=' + b); }
}
console.log(JSON.stringify(stats));
console.log(`iterations ${N}: throws ${throws}, invariant violations ${violations}, false rejections of valid records ${falseRejects}, date-parser disagreements ${isoDisagree}`);
samples.forEach(x => console.log('  ' + x));
process.exit(throws || violations || falseRejects || isoDisagree ? 1 : 0);
