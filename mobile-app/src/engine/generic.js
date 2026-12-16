// ============================================================================
// Schema-driven counts for the Mental Health and Inadvertent Firing modules: how many people gave each answer to
// each question, and how many incident reports gave each answer, where and when. Questions and report fields come
// from the module's JSON schema, so the same code serves both modules. Nothing is calculated on top of the answers.
// Mirrored 1:1 in Java: analytics-java/.../Generic.java (tests/parity.test.js compares the two).
// ============================================================================
import { istParts, timeCounts } from './accident';

const DAY = 86400000;

export function fin(x) { return typeof x === 'number' && isFinite(x); }
// strict readers: categorical answers must be strings, Likert answers integers 1..5
export function catStr(r, k) { const v = r[k]; return typeof v === 'string' ? v : null; }
export function num(r, k) {
  const x = r[k];
  if (typeof x === 'number') return (isFinite(x) && x >= 1 && x <= 5 && Math.floor(x) === x) ? x : null;
  if (typeof x === 'string' && /^\s*[1-5]\s*$/.test(x)) return Number(x);
  return null;
}
// strict ISO-8601 timestamps only (what the app writes), so JS and Java always agree on what is a valid date
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-](\d{2}):(\d{2}))$/;
export function parseTs(v) {
  if (typeof v !== 'string') return NaN;
  const m = ISO_RE.exec(v); if (!m) return NaN;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || +m[4] > 23 || +m[5] > 59 || +m[6] > 59) return NaN;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  if (d > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]) return NaN;
  if (m[9] !== undefined && (+m[9] > 18 || +m[10] > 59)) return NaN;
  return Date.parse(v);
}
function posNum(x) { return typeof x === 'number' && isFinite(x) && x > 0 ? x : 0; }

export function allQuestions(schema) { const out = []; for (const s of schema.sections) for (const q of s.questions) out.push(q); return out; }

// one question with fixed answers: people per answer
function catBlock(rows, q) {
  const n = rows.length;
  const items = q.options.map(o => { let k = 0; for (const r of rows) if (catStr(r, q.id) === o) k++; return { label: o, count: k, pct: n ? k / n : 0 }; });
  return { id: q.id, label: q.short || q.text, n, items };
}

// one statement on a 1-5 scale: people per answer (dist[0] = answer 1), and the share giving one of the two answers
// that mean concern (4 and 5; 1 and 2 for statements marked `reverse`)
function likertBlock(rows, q, it) {
  const dist = [0, 0, 0, 0, 0];
  for (const r of rows) { const v = num(r, it.id); if (v !== null) dist[v - 1]++; }
  const n = dist[0] + dist[1] + dist[2] + dist[3] + dist[4], reverse = !!it.reverse, c = reverse ? dist[0] + dist[1] : dist[3] + dist[4];
  return { id: it.id, qid: q.id, label: it.text, short: it.short || it.text, concernShort: it.concernShort || it.short || it.text, reverse, n, dist, concern: n ? c / n : 0 };
}

// several answers per person: people per answer
function multiBlock(rows, q) {
  const resp = rows.filter(r => Array.isArray(r[q.id]) && r[q.id].length > 0);
  const n = resp.length;
  const items = q.options.map(o => { let k = 0; for (const r of resp) if (r[q.id].indexOf(o) >= 0) k++; return { label: o, count: k, pct: n ? k / n : 0 }; });
  return { id: q.id, label: q.short || q.text, n, maxSelect: q.maxSelect || 0, items };
}

export function analyzeGenericSurvey(schema, all, opts) {
  const A = schema.analytics || {};
  const rows = filterSurveyRows(schema, all, opts);
  const n = rows.length;
  const out = { n, nTotal: all.length };
  if (n === 0) return out;
  // too few responses for the current filters: only their number is shown
  if (n < (A.minCell || 0)) { out.suppressed = true; out.minCell = A.minCell; return out; }
  out.categorical = {}; out.likert = {}; out.groups = []; out.multi = {};
  for (const q of allQuestions(schema)) {
    if (q.type === 'single' || q.type === 'select') out.categorical[q.id] = catBlock(rows, q);
    else if (q.type === 'likert') out.likert[q.id] = likertBlock(rows, q, q);
    else if (q.type === 'likertGroup') {
      for (const it of q.items) out.likert[it.id] = likertBlock(rows, q, it);
      out.groups.push({ id: q.id, label: q.short || q.text, text: q.text, scale: q.scale, noun: q.noun || 'item', concernLabel: q.concernLabel || '', items: q.items.map(it => it.id) });
    } else if (q.type === 'multi') out.multi[q.id] = multiBlock(rows, q);
  }
  return out;
}

export function analyzeGenericIncidents(schema, all, opts) {
  const R = schema.report; const A = R.analytics; const now = opts.now;
  const rows = filterIncidentRows(all, opts);
  const n = rows.length;
  const out = { n, nTotal: all.length };
  if (n === 0) return out;
  const F = {}; R.fields.forEach(f => { F[f.id] = f; });
  const sv = A.severity;
  out.severity = sv.levels.map(lv => { let k = 0; for (const r of rows) if (catStr(r, sv.field) === lv) k++; return { label: lv, count: k, pct: k / n }; });
  let cas = 0, rounds = 0; for (const r of rows) { cas += posNum(r.casualties); rounds += posNum(r.rounds); }
  out.casualties = cas; out.rounds = rounds;
  out.breakdowns = (A.breakdowns || []).map(b => {
    const f = F[b.field]; const options = f ? f.options : [];
    return { field: b.field, label: b.label, items: options.map(op => { let k = 0; for (const r of rows) if (catStr(r, b.field) === op) k++; return { label: op, count: k, pct: k / n }; }) };
  });
  Object.assign(out, timeCounts(rows.map(r => istParts(parseTs(r.incidentAt))), now));

  const sorted = rows.slice().sort((x, y) => parseTs(y.incidentAt) - parseTs(x.incidentAt));
  out.recent = sorted.slice(0, 12).map(r => {
    const fields = {}; for (const f of R.fields) fields[f.id] = catStr(r, f.id);
    const an = r.anonymous === true; const wn = catStr(r, 'witnessName');
    return {
      id: catStr(r, 'id'), incidentAt: catStr(r, 'incidentAt'), place: catStr(r, 'place') || '', fields,
      anonymous: an, reporter: an ? 'Anonymous reporter' : (wn ? wn : 'Reporter'), description: catStr(r, 'description') || '',
      hasPhoto: !!(r.photo && typeof r.photo.uri === 'string' && r.photo.uri.length > 0),
    };
  });
  return out;
}

export function analyzeModule(schema, surveys, reports, filters, version) {
  const f = filters || {}; const now = f.now || Date.now();
  const opts = { group: f.group || 'all', days: f.days || 0, now };
  const s = analyzeGenericSurvey(schema, surveys || [], opts);
  const a = schema.report ? analyzeGenericIncidents(schema, reports || [], opts) : null;
  return { engine: 'js', version: version || '2.0.0', module: schema.meta.module, generatedAt: new Date(now).toISOString(), filters: opts, survey: s, incident: a };
}

export function filterSurveyRows(schema, all, o) {
  const A = schema.analytics || {}; const now = o.now;
  return all.filter(r => {
    if (A.filterField && o.group && o.group !== 'all' && catStr(r, A.filterField) !== o.group) return false;
    if (o.days && o.days > 0) { const t = parseTs(r.timestamp); if (isFinite(t) && now - t > o.days * DAY) return false; }
    return true;
  });
}
export function filterIncidentRows(all, o) {
  const now = o.now;
  return all.filter(r => { const t = parseTs(r.incidentAt); if (!isFinite(t)) return false; if (o.days && o.days > 0 && now - t > o.days * DAY) return false; return true; });
}
