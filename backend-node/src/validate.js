// Server-side validation + sanitisation, driven by the same schemas the app renders.
// Every record is rebuilt from a whitelist of known fields with strict types and length
// limits, so unknown keys (including __proto__ tricks), oversized strings and wrong types never reach storage.
const road = require('../data/surveySchema.json');
const mental = require('../data/mentalSchema.json');
const firing = require('../data/firingSchema.json');

const SCHEMAS = { surveys: road, mentalSurveys: mental, firingSurveys: firing };
const ID_RE = /^[A-Za-z0-9_-]{3,64}$/;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-](\d{2}):(\d{2}))$/;
const MIN_TIME = Date.parse('2020-01-01T00:00:00Z');
const LIMITS = { other: 200, text: 1000, name: 80, serviceId: 40, place: 120, description: 1500, uri: 500 };

function parseIso(v) {
  if (typeof v !== 'string') return NaN;
  const m = ISO_RE.exec(v); if (!m) return NaN;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || +m[4] > 23 || +m[5] > 59 || +m[6] > 59) return NaN;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  if (d > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]) return NaN;
  if (m[9] !== undefined && (+m[9] > 18 || +m[10] > 59)) return NaN;
  return Date.parse(v);
}
const isObj = r => r !== null && typeof r === 'object' && !Array.isArray(r);
const str = (v, max) => typeof v === 'string' && v.length <= max ? v : null;
const own = (r, k) => Object.prototype.hasOwnProperty.call(r, k);
const likert = v => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5;
const intIn = (v, lo, hi) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

// common timestamp check: ISO, not before 2020, not more than a day ahead of the server clock.
// The slack is deliberately generous: a phone whose clock was set by hand in the wrong time zone runs hours
// ahead in UTC, and a tight limit would reject every record from it permanently (the timestamp is part of the record).
const FUTURE_SLACK_MS = 24 * 3600000;
function checkTime(e, label, v, required) {
  if (v === undefined || v === null) { if (required) e.push(label + ' is required'); return null; }
  const t = parseIso(v);
  if (!isFinite(t)) { e.push(label + ' must be an ISO-8601 date-time'); return null; }
  if (t < MIN_TIME) { e.push(label + ' is too far in the past'); return null; }
  if (t > Date.now() + FUTURE_SLACK_MS) { e.push(label + ' cannot be in the future'); return null; }
  return v;
}
function checkId(e, r) { if (!(typeof r.id === 'string' && ID_RE.test(r.id))) { e.push('id must be 3-64 letters, digits, - or _'); return null; } return r.id; }
function source(r) { return typeof r.source === 'string' && /^[a-z]{1,12}$/.test(r.source) ? r.source : 'app'; }

// ---------------- surveys (all three modules) ----------------
function cleanSurvey(kind, r) {
  const schema = SCHEMAS[kind]; const e = [];
  if (!schema) return { errors: ['unknown survey kind'] };
  if (!isObj(r)) return { errors: ['record must be a JSON object'] };
  const out = {};
  out.id = checkId(e, r);
  out.timestamp = checkTime(e, 'timestamp', r.timestamp, true);
  out.source = source(r);
  for (const sec of schema.sections) for (const q of sec.questions) {
    const label = q.number ? 'Q' + q.number : q.text;
    const v = own(r, q.id) ? r[q.id] : undefined;
    if (q.type === 'likertGroup') {
      for (const it of q.items) {
        const iv = own(r, it.id) ? r[it.id] : undefined;
        if (iv === undefined || iv === null) { if (it.required) e.push(it.number + ' is required'); continue; }
        if (!likert(iv)) e.push(it.number + ' must be an integer 1-5'); else out[it.id] = iv;
      }
    } else if (q.type === 'likert') {
      if (v === undefined || v === null) { if (q.required) e.push(label + ' is required'); continue; }
      if (!likert(v)) e.push(label + ' must be an integer 1-5'); else out[q.id] = v;
    } else if (q.type === 'multi') {
      if (v === undefined || v === null) { if (q.required) e.push(label + ': select at least one'); else out[q.id] = []; continue; }
      if (!Array.isArray(v)) { e.push(label + ' must be a list'); continue; }
      if (q.required && v.length === 0) { e.push(label + ': select at least one'); continue; }
      if (v.length > (q.maxSelect || q.options.length)) { e.push(label + ': select up to ' + q.maxSelect); continue; }
      if (v.some(x => typeof x !== 'string' || q.options.indexOf(x) < 0)) { e.push(label + ': unknown option'); continue; }
      if (new Set(v).size !== v.length) { e.push(label + ': duplicate option'); continue; }
      out[q.id] = v.slice();
      if (v.indexOf('Other') >= 0) {
        const o = str(r[q.id + '_other'], LIMITS.other);
        if (!o || !o.trim()) e.push(label + ': describe "Other" (max ' + LIMITS.other + ' characters)'); else out[q.id + '_other'] = o;
      }
    } else if (q.type === 'single' || q.type === 'select') {
      if (v === undefined || v === null || v === '') { if (q.required) e.push(label + ' is required'); continue; }
      if (typeof v !== 'string' || q.options.indexOf(v) < 0) { e.push(label + ': invalid option'); continue; }
      out[q.id] = v;
      if (q.allowOther && v === 'Other') {
        const o = str(r[q.id + '_other'], LIMITS.other);
        if (!o || !o.trim()) e.push(label + ': describe "Other" (max ' + LIMITS.other + ' characters)'); else out[q.id + '_other'] = o;
      }
    } else if (q.type === 'text') {
      if (v === undefined || v === null || v === '') { if (q.required) e.push(label + ' is required'); continue; }
      const t = str(v, LIMITS.text);
      if (t === null) e.push(label + ' must be text of at most ' + LIMITS.text + ' characters');
      else if (q.required && !t.trim()) e.push(label + ' is required');
      else out[q.id] = t;
    }
  }
  return e.length ? { errors: e } : { errors: [], rec: out };
}

// ---------------- photo (optional, both report kinds) ----------------
const MAX_PHOTO_B64 = 2800000; // ~2 MB decoded
function cleanPhoto(e, p) {
  if (p === undefined || p === null) return null;
  if (!isObj(p)) { e.push('photo must be an object'); return null; }
  const out = {};
  if (p.uri !== undefined) { const u = str(p.uri, LIMITS.uri); if (u === null) { e.push('photo.uri is invalid'); return null; } out.uri = u; }
  if (p.base64 !== undefined && p.base64 !== null) {
    if (typeof p.base64 !== 'string' || p.base64.length > MAX_PHOTO_B64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(p.base64)) { e.push('photo must be a base64 JPEG or PNG under 2 MB'); return null; }
    // the real type comes from the file's magic bytes (pickers may re-encode a PNG as JPEG but keep the old label);
    // anything that is not actually a JPEG or PNG is rejected
    const head = Buffer.from(p.base64.replace(/\s/g, '').slice(0, 16), 'base64');
    const isJpeg = head.length >= 3 && head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF;
    const isPng = head.length >= 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47;
    if (!isJpeg && !isPng) { e.push('photo must be a JPEG or PNG image'); return null; }
    out.base64 = p.base64; out.mime = isPng ? 'image/png' : 'image/jpeg';
  }
  return out;
}
function cleanReporter(e, r, out) {
  out.anonymous = r.anonymous === true;
  if (out.anonymous) { out.witnessName = ''; out.serviceId = ''; return; }
  const name = str(r.witnessName, LIMITS.name);
  if (name === null || !name.trim()) e.push('witnessName is required unless reporting anonymously (max ' + LIMITS.name + ' characters)'); else out.witnessName = name.trim();
  if (r.serviceId === undefined || r.serviceId === null || r.serviceId === '') out.serviceId = '';
  else { const sid = str(r.serviceId, LIMITS.serviceId); if (sid === null) e.push('serviceId is too long'); else out.serviceId = sid.trim(); }
}
function cleanText(e, r, key, min, max, required) {
  const v = r[key];
  if (v === undefined || v === null || v === '') { if (required) e.push(key + ' is required'); return ''; }
  const t = str(v, max);
  if (t === null) { e.push(key + ' must be text of at most ' + max + ' characters'); return ''; }
  if (t.trim().length < min) { e.push(key + ' must be at least ' + min + ' characters'); return ''; }
  return t.trim();
}

// ---------------- road accident reports ----------------
const ACC = {
  vehicleType: ['IAF Vehicle', 'Civilian', 'Both'],
  severity: ['Minor', 'Moderate Injury', 'Critical'],
  weather: ['Clear', 'Rain', 'Fog / Mist', 'Dust / Haze'],
  roadCondition: ['Good / Dry', 'Wet / Slippery', 'Potholes / Damaged', 'Under Construction', 'Poorly Lit'],
};
const CATEGORY = ['Two-wheeler', 'Four-wheeler', 'Heavy vehicle', 'Pedestrian involved'];
function cleanAccident(r) {
  const e = [];
  if (!isObj(r)) return { errors: ['record must be a JSON object'] };
  const out = {};
  out.id = checkId(e, r);
  out.incidentAt = checkTime(e, 'incidentAt', r.incidentAt, true);
  out.reportedAt = checkTime(e, 'reportedAt', r.reportedAt, false) || new Date().toISOString();
  cleanReporter(e, r, out);
  out.location = cleanText(e, r, 'location', 1, LIMITS.place, true);
  out.landmark = cleanText(e, r, 'landmark', 0, LIMITS.place, false);
  for (const k of Object.keys(ACC)) { if (ACC[k].indexOf(r[k]) < 0) e.push(k + ' must be one of: ' + ACC[k].join(', ')); else out[k] = r[k]; }
  out.vehicleCategory = CATEGORY.indexOf(r.vehicleCategory) >= 0 ? r.vehicleCategory : 'Four-wheeler';
  if (r.casualties === undefined || r.casualties === null) out.casualties = 0; else if (!intIn(r.casualties, 0, 50)) e.push('casualties must be a whole number 0-50'); else out.casualties = r.casualties;
  out.description = cleanText(e, r, 'description', 10, LIMITS.description, true);
  out.photo = cleanPhoto(e, r.photo);
  out.source = source(r);
  return e.length ? { errors: e } : { errors: [], rec: out };
}

// ---------------- inadvertent-firing incident reports ----------------
function cleanFiringReport(r) {
  const e = [];
  if (!isObj(r)) return { errors: ['record must be a JSON object'] };
  const out = {};
  out.id = checkId(e, r);
  out.incidentAt = checkTime(e, 'incidentAt', r.incidentAt, true);
  out.reportedAt = checkTime(e, 'reportedAt', r.reportedAt, false) || new Date().toISOString();
  cleanReporter(e, r, out);
  out.place = cleanText(e, r, 'place', 0, LIMITS.place, false);
  for (const f of firing.report.fields) {
    const v = r[f.id];
    if (typeof v !== 'string' || f.options.indexOf(v) < 0) e.push(f.id + ' must be one of: ' + f.options.join(', ')); else out[f.id] = v;
  }
  if (r.rounds === undefined || r.rounds === null) out.rounds = 1; else if (!intIn(r.rounds, 1, 100)) e.push('rounds must be a whole number 1-100'); else out.rounds = r.rounds;
  if (r.casualties === undefined || r.casualties === null) out.casualties = 0; else if (!intIn(r.casualties, 0, 50)) e.push('casualties must be a whole number 0-50'); else out.casualties = r.casualties;
  out.description = cleanText(e, r, 'description', 10, LIMITS.description, true);
  out.photo = cleanPhoto(e, r.photo);
  out.source = source(r);
  return e.length ? { errors: e } : { errors: [], rec: out };
}

function clean(kind, r) {
  if (kind === 'accidents') return cleanAccident(r);
  if (kind === 'firingReports') return cleanFiringReport(r);
  return cleanSurvey(kind, r);
}

// backwards-compatible helpers used by older callers / tests
function validateSurvey(r) { return cleanSurvey('surveys', r).errors; }
function validateAccident(r) { return cleanAccident(r).errors; }

module.exports = { clean, cleanSurvey, cleanAccident, cleanFiringReport, validateSurvey, validateAccident, parseIso, SCHEMAS, ID_RE };
