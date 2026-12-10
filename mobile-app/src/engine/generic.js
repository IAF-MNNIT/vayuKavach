// ============================================================================
// Generic, schema-driven analytics for the Mental Health and Inadvertent Firing
// modules. Questions, indices, alerts, themes and incident fields all come from
// the module's JSON schema, so the same code serves both modules.
// Mirrored 1:1 in Java: analytics-java/.../Generic.java (keep them in sync).
// Classical statistics only: no AI / ML.
// ============================================================================
import * as S from './stats';
import { istParts, binomUpper } from './accident';
import { fx, pc, fp, sig, fmtClock } from './insights';
import { tokens } from './text';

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
function cmpDesc(a, b) { const x = fin(a) ? a : -Infinity, y = fin(b) ? b : -Infinity; return x === y ? 0 : (x < y ? 1 : -1); }
function fill(t, pairs) { let s = t; for (const [k, v] of pairs) s = s.split('{' + k + '}').join(v); return s; }
function minOf(a) { if (!a.length) return NaN; let m = a[0]; for (const v of a) if (v < m) m = v; return m; }
function maxOf(a) { if (!a.length) return NaN; let m = a[0]; for (const v of a) if (v > m) m = v; return m; }
function nz(x) { return x === undefined ? null : x; }

export function allQuestions(schema) { const out = []; for (const s of schema.sections) for (const q of s.questions) out.push(q); return out; }
export function likertDefs(schema) {
  const out = [];
  for (const q of allQuestions(schema)) {
    if (q.type === 'likert') out.push({ id: q.id, qid: q.id, text: q.text, short: q.short || q.text, concernShort: q.concernShort || q.short || q.text, reverse: !!q.reverse });
    if (q.type === 'likertGroup') for (const it of q.items) out.push({ id: it.id, qid: q.id, text: it.text, short: it.short || it.text, concernShort: it.concernShort || it.short || it.text, reverse: !!it.reverse });
  }
  return out;
}
export function bandIndex(bands, v) { for (let i = 0; i < bands.length; i++) if (v < bands[i].max) return i; return bands.length - 1; }

// respondent-level index score 0..100 (null if any index item is unanswered)
export function indexScore(ix, r) {
  const row = [];
  for (const d of ix.items) { const v = num(r, d.id); if (v === null) return null; row.push(d.reverse ? 6 - v : v); }
  return (S.mean(row) - 1) / 4 * 100;
}

function catBlock(rows, q) {
  const n = rows.length;
  const items = q.options.map(o => {
    let k = 0; for (const r of rows) if (catStr(r, q.id) === o) k++;
    const ci = S.wilson(k, n);
    return { label: o, count: k, pct: n ? k / n : 0, ciLo: ci[0], ciHi: ci[1] };
  });
  return { id: q.id, label: q.short || q.text, n, items };
}

function likertStats(rows, it) {
  const a = []; for (const r of rows) { const v = num(r, it.id); if (v !== null) a.push(v); }
  const n = a.length; const dist = [0, 0, 0, 0, 0]; for (const v of a) dist[v - 1]++;
  const t2 = dist[3] + dist[4], b2 = dist[0] + dist[1], c = it.reverse ? b2 : t2;
  const ci = S.meanCI(a), t2ci = S.wilson(t2, n), cci = S.wilson(c, n);
  const risk = a.map(v => it.reverse ? 6 - v : v);
  return {
    id: it.id, qid: it.qid, label: it.text, short: it.short, concernShort: it.concernShort, reverse: it.reverse, n,
    mean: S.mean(a), sd: S.sd(a), median: S.median(a), q1: S.quantile(a, 0.25), q3: S.quantile(a, 0.75), ciLo: ci[0], ciHi: ci[1],
    t2b: n ? t2 / n : 0, t2bLo: t2ci[0], t2bHi: t2ci[1], b2b: n ? b2 / n : 0, netScore: n ? (t2 - b2) / n : 0,
    concern: n ? c / n : 0, concernLo: cci[0], concernHi: cci[1], riskMean: S.mean(risk), dist, consensus: S.consensus(dist),
    alphaIfDeleted: null, itemTotal: null,
  };
}

function groupBlock(rows, q, defs, likert) {
  const matrix = [];
  for (const r of rows) {
    const row = []; let ok = true;
    for (const d of defs) { const v = num(r, d.id); if (v === null) { ok = false; break; } row.push(d.reverse ? 6 - v : v); }
    if (ok) matrix.push(row);
  }
  const cr = S.cronbach(matrix);
  defs.forEach((d, i) => {
    likert[d.id].alphaIfDeleted = cr.ifDeleted && i < cr.ifDeleted.length ? cr.ifDeleted[i] : null;
    likert[d.id].itemTotal = cr.itemTotal && i < cr.itemTotal.length ? cr.itemTotal[i] : null;
  });
  const idx = defs.map((d, i) => i);
  idx.sort((x, y) => cmpDesc(likert[defs[x].id].riskMean, likert[defs[y].id].riskMean) || cmpDesc(likert[defs[x].id].concern, likert[defs[y].id].concern) || x - y);
  return {
    id: q.id, label: q.short || q.text, text: q.text, scale: q.scale, noun: q.noun || 'item', concernLabel: q.concernLabel || '',
    items: defs.map(d => d.id), order: idx.map(i => defs[i].id), alpha: cr.alpha, nComplete: matrix.length,
  };
}

// groups smaller than minCell are reported by size only, never by their scores (anonymity)
function groupSummary(label, a, minCell) {
  if (a.length > 0 && a.length < minCell) return { label, n: a.length, suppressed: true, mean: NaN, median: NaN, q1: NaN, q3: NaN, min: NaN, max: NaN };
  return { label, n: a.length, suppressed: false, mean: S.mean(a), median: S.median(a), q1: S.quantile(a, 0.25), q3: S.quantile(a, 0.75), min: minOf(a), max: maxOf(a) };
}

// complementary suppression: the hidden remainder (suppressed groups + people who skipped the question) must be 0 or
// at least minCell, otherwise it could be recovered as "overall minus the visible groups". Hides the smallest visible
// group (first one on ties) until that holds. Mirrored exactly in Generic.java.
function secondarySuppress(gs, total, minCell) {
  if (!minCell) return;
  for (;;) {
    let vis = 0; for (const g of gs) if (!g.suppressed) vis += g.n;
    const hidden = total - vis;
    if (hidden === 0 || hidden >= minCell) return;
    let pick = -1; for (let i = 0; i < gs.length; i++) if (!gs[i].suppressed && gs[i].n > 0 && (pick < 0 || gs[i].n < gs[pick].n)) pick = i;
    if (pick < 0) return;
    gs[pick] = { label: gs[pick].label, n: gs[pick].n, suppressed: true, mean: NaN, median: NaN, q1: NaN, q3: NaN, min: NaN, max: NaN };
  }
}

function indexBlock(rows, A, ix, Q) {
  const recs = [], matrix = [];
  for (const r of rows) {
    const row = []; let ok = true;
    for (const d of ix.items) { const v = num(r, d.id); if (v === null) { ok = false; break; } row.push(d.reverse ? 6 - v : v); }
    if (!ok) continue;
    recs.push({ r, v: (S.mean(row) - 1) / 4 * 100 }); matrix.push(row);
  }
  const vals = recs.map(x => x.v); const n = vals.length;
  const out = { id: ix.id, label: ix.label, short: ix.short, higherMeans: ix.higherMeans, n };
  if (n === 0) return out;
  const ci = S.meanCI(vals);
  out.mean = S.mean(vals); out.sd = S.sd(vals); out.median = S.median(vals);
  out.q1 = S.quantile(vals, 0.25); out.q3 = S.quantile(vals, 0.75); out.ciLo = ci[0]; out.ciHi = ci[1];
  out.alpha = S.cronbach(matrix).alpha;
  out.values = vals.slice().sort((a, b) => a - b);
  out.bands = ix.bands.map(b => ({ label: b.label, tone: b.tone, count: 0, pct: 0 }));
  for (const v of vals) out.bands[bandIndex(ix.bands, v)].count++;
  out.bands.forEach(b => { b.pct = b.count / n; });
  out.band = bandIndex(ix.bands, out.mean);

  out.byDemo = [];
  for (const qid of A.demographics || []) {
    const q = Q[qid]; if (!q || !q.options) continue;
    const groups = q.options.map(o => recs.filter(x => catStr(x.r, qid) === o).map(x => x.v));
    const kw = S.kruskalWallis(groups);
    const gs = q.options.map((o, i) => groupSummary(o, groups[i], A.minCell || 0));
    secondarySuppress(gs, n, A.minCell || 0);
    out.byDemo.push({ q: qid, label: q.short || q.text, groups: gs, h: kw.h, df: kw.df, p: kw.p, epsilon2: kw.epsilon2, qValue: null });
  }
  out.links = [];
  for (const L of A.ordinalLinks || []) {
    if (L.index !== ix.id) continue;
    const q = Q[L.q]; if (!q || !q.options) continue;
    const x = [], y = [];
    for (const rec of recs) { const s = catStr(rec.r, L.q); const oi = s === null ? -1 : q.options.indexOf(s); if (oi >= 0) { x.push(oi); y.push(rec.v); } }
    const sp = S.spearman(x, y);
    out.links.push({ q: L.q, label: L.label, first: q.options[0], last: q.options[q.options.length - 1], rho: sp.rho, p: sp.p, n: x.length, qValue: null });
  }
  out.drivers = [];
  for (const D of A.drivers || []) {
    if (D.index !== ix.id) continue;
    const q = Q[D.q]; if (!q || !q.items) continue;
    const list = q.items.map((it, i) => {
      const x = [], y = [];
      for (const rec of recs) { const v = num(rec.r, it.id); if (v !== null) { x.push(it.reverse ? 6 - v : v); y.push(rec.v); } }
      const sp = S.spearman(x, y);
      return { id: it.id, short: it.short || it.text, text: it.text, group: q.short || q.text, rho: sp.rho, p: sp.p, n: x.length, i };
    });
    list.sort((a, b) => cmpDesc(a.rho, b.rho) || a.i - b.i);
    list.forEach(d => { delete d.i; out.drivers.push(d); });
  }
  return out;
}

function multiBlock(rows, q) {
  const resp = rows.filter(r => Array.isArray(r[q.id]) && r[q.id].length > 0);
  const n = resp.length;
  const has = (r, o) => r[q.id].indexOf(o) >= 0;
  const counts = q.options.map(o => { let k = 0; for (const r of resp) if (has(r, o)) k++; return k; });
  const items = q.options.map((o, i) => { const ci = S.wilson(counts[i], n); return { label: o, count: counts[i], pct: n ? counts[i] / n : 0, ciLo: ci[0], ciHi: ci[1] }; });
  const pairs = [];
  for (let i = 0; i < q.options.length; i++) for (let j = i + 1; j < q.options.length; j++) {
    let c = 0; for (const r of resp) if (has(r, q.options[i]) && has(r, q.options[j])) c++;
    if (c > 0) pairs.push({ a: q.options[i], b: q.options[j], count: c, lift: c * n / (counts[i] * counts[j]), ia: i, ib: j });
  }
  pairs.sort((x, y) => (y.count - x.count) || cmpDesc(x.lift, y.lift) || (x.ia - y.ia) || (x.ib - y.ib));
  return { id: q.id, label: q.short || q.text, n, maxSelect: q.maxSelect || 0, items, pairs: pairs.slice(0, 5).map(p => ({ a: p.a, b: p.b, count: p.count, lift: p.lift })) };
}

export function themeCode(texts, themes) {
  const n = texts.length;
  const res = [];
  for (const th of themes || []) {
    let count = 0;
    for (const t of texts) { const tk = tokens(t); if (tk.some(w => th.keys.some(k => w.indexOf(k) === 0))) count++; }
    if (count > 0) res.push({ theme: th.theme, count, pct: n ? count / n : 0 });
  }
  res.sort((a, b) => (b.count - a.count) || (a.theme < b.theme ? -1 : (a.theme > b.theme ? 1 : 0)));
  return res;
}

// share of answering respondents whose answer is in `values` (Likert item or categorical question)
function shareOf(rows, id, values, isLikert) {
  let n = 0, k = 0;
  for (const r of rows) {
    if (isLikert) { const v = num(r, id); if (v === null) continue; n++; if (values.indexOf(v) >= 0) k++; }
    else { const s = catStr(r, id); if (s === null || s === '') continue; n++; if (values.indexOf(s) >= 0) k++; }
  }
  return { k, n };
}

export function analyzeGenericSurvey(schema, all, opts) {
  const A = schema.analytics || {};
  const rows = filterSurveyRows(schema, all, opts);
  const n = rows.length;
  const out = { n, nTotal: all.length };
  if (n === 0) return out;
  if (n < (A.minCell || 0)) { out.suppressed = true; out.minCell = A.minCell; return out; }
  out.marginOfError = 1.959964 * Math.sqrt(0.25 / n);
  const QS = allQuestions(schema); const Q = {}; QS.forEach(q => { Q[q.id] = q; });
  out.categorical = {}; out.likert = {}; out.groups = []; out.multi = {}; out.text = {};
  for (const d of likertDefs(schema)) out.likert[d.id] = likertStats(rows, d);
  for (const q of QS) {
    if (q.type === 'single' || q.type === 'select') out.categorical[q.id] = catBlock(rows, q);
    else if (q.type === 'likertGroup') out.groups.push(groupBlock(rows, q, q.items.map(it => ({ id: it.id, reverse: !!it.reverse })), out.likert));
    else if (q.type === 'multi') out.multi[q.id] = multiBlock(rows, q);
    else if (q.type === 'text') {
      const texts = []; for (const r of rows) { const s = catStr(r, q.id); if (s !== null && s.trim().length > 0) texts.push(s); }
      out.text[q.id] = { id: q.id, n: texts.length, themes: themeCode(texts, A.themes) };
    }
  }
  out.indices = (A.indices || []).map(ix => indexBlock(rows, A, ix, Q));
  // one test battery with Benjamini-Hochberg FDR control
  const tests = [];
  for (const ix of out.indices) {
    if (!ix.n) continue;
    for (const b of ix.byDemo) tests.push({ name: ix.short + ' by ' + b.label, p: fin(b.p) ? b.p : 1, effect: b.epsilon2, ref: b });
    for (const L of ix.links) tests.push({ name: ix.short + ' ~ ' + L.label, p: fin(L.p) ? L.p : 1, effect: L.rho, ref: L });
  }
  const q = S.benjaminiHochberg(tests.map(t => t.p));
  out.tests = tests.map((t, i) => { t.ref.qValue = q[i]; return { name: t.name, p: t.p, q: q[i], effect: nz(t.effect) }; });
  return out;
}

export function analyzeGenericIncidents(schema, all, opts) {
  const R = schema.report; const A = R.analytics; const now = opts.now;
  const rows = filterIncidentRows(all, opts);
  const n = rows.length;
  const out = { n, nTotal: all.length };
  if (n === 0) return out;
  const F = {}; R.fields.forEach(f => { F[f.id] = f; });
  const sv = A.severity; const sevIdx = r => sv.levels.indexOf(catStr(r, sv.field));
  out.severity = sv.levels.map((lv, i) => {
    let k = 0; for (const r of rows) if (sevIdx(r) === i) k++;
    const ci = S.wilson(k, n);
    return { label: lv, count: k, pct: k / n, ciLo: ci[0], ciHi: ci[1], weight: sv.weights[i] };
  });
  const w = rows.map(r => { const i = sevIdx(r); return i >= 0 ? sv.weights[i] : sv.weights[0]; });
  out.harmTotal = S.sum(w); out.harmMean = S.mean(w);
  let injured = 0, critical = 0;
  for (const r of rows) { const i = sevIdx(r); if (i >= sv.injuryFrom) injured++; if (i >= sv.criticalFrom) critical++; }
  const ici = S.wilson(injured, n);
  out.injured = injured; out.critical = critical; out.injuryRate = injured / n; out.injuryLo = ici[0]; out.injuryHi = ici[1];
  out.casualties = S.sum(rows.map(r => posNum(r.casualties)));
  out.rounds = S.sum(rows.map(r => posNum(r.rounds)));

  out.breakdowns = (A.breakdowns || []).map(b => {
    const f = F[b.field]; const opts2 = f ? f.options : [];
    const items = opts2.map(op => { let k = 0; for (const r of rows) if (catStr(r, b.field) === op) k++; const ci = S.wilson(k, n); return { label: op, count: k, pct: k / n, ciLo: ci[0], ciHi: ci[1] }; });
    return { field: b.field, label: b.label, items };
  });

  out.risk = null;
  if (A.risk) {
    const ex = r => catStr(r, A.risk.field) === A.risk.exposed, un = r => catStr(r, A.risk.field) === A.risk.unexposed;
    const inj = r => sevIdx(r) >= sv.injuryFrom;
    let a = 0, b = 0, c = 0, d = 0;
    for (const r of rows) { if (ex(r)) { if (inj(r)) a++; else b++; } else if (un(r)) { if (inj(r)) c++; else d++; } }
    if (a + b > 0 && c + d > 0) out.risk = Object.assign({ label: A.risk.label, field: A.risk.field, a, b, c, d, nExposed: a + b, nUnexposed: c + d, p: S.fisherExact(a, b, c, d) }, S.relativeRisk(a, b, c, d));
  }

  // temporal (IST)
  const parts = rows.map(r => istParts(parseTs(r.incidentAt)));
  const byHour = new Array(24).fill(0); parts.forEach(p => byHour[Math.floor(p.hour)]++);
  const byPeriod = [0, 0, 0, 0]; parts.forEach(p => byPeriod[Math.floor(p.hour / 6)]++);
  const byDow = new Array(7).fill(0); parts.forEach(p => byDow[p.dow]++);
  let best = -1, bestStart = 0;
  for (let h = 0; h < 24; h++) { const s = byHour[h] + byHour[(h + 1) % 24] + byHour[(h + 2) % 24]; if (s > best) { best = s; bestStart = h; } }
  const dark = parts.filter(p => p.hour < 6 || p.hour >= 19).length;
  out.temporal = {
    byHour, byPeriod, byDow, peakWindow: { start: bestStart, end: (bestStart + 3) % 24, count: best, share: best / n },
    circular: S.circularHours(parts.map(p => p.hour)), darkHours: dark, darkShare: dark / n, darkExpectedShare: 11 / 24, darkP: binomUpper(dark, n, 11 / 24),
  };

  // trend: last 6 IST months
  const nowP = istParts(now); const months = [];
  for (let i = 5; i >= 0; i--) months.push(nowP.monthIndex - i);
  const mc = months.map(mi => parts.filter(p => p.monthIndex === mi).length);
  const reg = S.linreg(months.map((m, i) => i), mc);
  const times = rows.map(r => parseTs(r.incidentAt)).sort((x, y) => x - y);
  const gaps = []; for (let i = 1; i < times.length; i++) gaps.push((times[i] - times[i - 1]) / DAY);
  let lastCrit = null; for (const r of rows) if (sevIdx(r) >= sv.criticalFrom) { const t = parseTs(r.incidentAt); if (lastCrit === null || t > lastCrit) lastCrit = t; }
  let last30 = 0, prev30 = 0; for (const r of rows) { const g = now - parseTs(r.incidentAt); if (g <= 30 * DAY) last30++; else if (g <= 60 * DAY) prev30++; }
  out.trend = {
    months: months.map(mi => Math.floor(mi / 12) + '-' + String(((mi % 12) + 12) % 12 + 1).padStart(2, '0')), counts: mc, slope: reg.slope, p: reg.p, r2: reg.r2,
    meanGapDays: gaps.length ? S.mean(gaps) : null,
    daysSinceLastCritical: lastCrit === null ? null : Math.max(0, Math.floor((now - lastCrit) / DAY)), // clamp: clocks ahead
    daysSinceLast: Math.max(0, Math.floor((now - times[times.length - 1]) / DAY)), last30, prev30,
  };

  // reporting quality
  const lags = []; let anon = 0, photo = 0;
  for (const r of rows) {
    const rp = parseTs(r.reportedAt), ic = parseTs(r.incidentAt);
    if (isFinite(rp)) { const lg = (rp - ic) / 3600000; if (lg >= 0) lags.push(lg); }
    if (r.anonymous === true) anon++;
    if (r.photo && typeof r.photo.uri === 'string' && r.photo.uri.length > 0) photo++;
  }
  out.reporting = { anonymousPct: anon / n, withPhotoPct: photo / n, medianLagHours: lags.length ? S.median(lags) : null };
  const texts = []; for (const r of rows) { const s = catStr(r, 'description'); if (s !== null && s.trim().length > 0) texts.push(s); }
  out.themes = themeCode(texts, A.themes);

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

// ============================ insights ============================
function mk(list, id, scope, tone, priority, title, body, evidence) { list.push({ id, scope, tone, priority, title, body, evidence: evidence || '' }); }
function lc(s) { return String(s).toLowerCase(); }

export function genSurveyInsights(schema, s) {
  const L = []; const m = schema.meta.module; const A = schema.analytics || {};
  if (!s || !s.n) { mk(L, m + '-s-empty', 'survey', 'info', 1, 'No survey responses yet', 'Submit the first questionnaire to unlock survey analytics.', ''); return L; }
  const n = s.n; const minCell = A.minCell || 3;
  if (s.suppressed) {
    mk(L, m + '-s-suppressed', 'survey', 'info', 15, 'Results hidden until ' + s.minCell + ' responses',
      'To protect anonymity, survey results are shown only once at least ' + s.minCell + ' responses match the current filters (currently ' + n + ').', '');
    return L;
  }
  if (n < 30) mk(L, m + '-s-sample', 'survey', 'info', 20, 'Small sample: treat results as directional',
    'Insights are based on ' + n + ' responses. Any percentage shown carries a margin of error of about ±' + Math.round(s.marginOfError * 100) + ' points at 95% confidence.',
    'MoE = 1.96·√(0.25/n)');

  (A.indices || []).forEach((def, k) => {
    const ix = s.indices[k]; if (!ix || !ix.n) return;
    const band = def.bands[ix.band]; const top = ix.bands[ix.bands.length - 1];
    const pr = band.tone === 'critical' ? 80 : band.tone === 'warning' ? 60 : 30;
    mk(L, m + '-ix-' + ix.id, 'survey', band.tone, pr, ix.label + ': ' + fx(ix.mean, 0) + '/100 (' + band.label + ')',
      'On a 0–100 scale where higher means ' + ix.higherMeans + ', the average respondent scores ' + fx(ix.mean, 1) + ' [95% CI ' + fx(ix.ciLo, 1) + '–' + fx(ix.ciHi, 1) + ']. ' + pc(top.pct) + ' of respondents fall in the ' + top.label + ' band.',
      'mean ' + fx(ix.mean, 1) + ' · SD ' + fx(ix.sd, 1) + ' · n = ' + ix.n + ' · Cronbach α = ' + fx(ix.alpha, 2));
    let bd = null;
    for (const b of ix.byDemo) if (b.qValue < 0.05 && (bd === null || b.p < bd.p)) bd = b;
    if (bd) {
      const b = bd; let best = null;
      for (const g of b.groups) if (g.n >= minCell && g.label !== 'Other' && (best === null || g.mean > best.mean)) best = g;
      if (best) mk(L, m + '-ixd-' + ix.id, 'survey', 'warning', 70, ix.short + ' is highest in the "' + best.label + '" group',
        best.label + ' average ' + fx(best.mean, 1) + '/100 against ' + fx(ix.mean, 1) + ' overall (' + lc(b.label) + '). The difference between groups is ' + sig(b.p) + ' (Kruskal–Wallis ' + fp(b.p) + ', ε² = ' + fx(b.epsilon2, 2) + ').',
        'H = ' + fx(b.h, 2) + ', df = ' + b.df + ', q (BH) = ' + fx(b.qValue, 3));
    }
    for (const lk of ix.links) {
      if (!(lk.p < 0.05) || !fin(lk.rho)) continue;
      const up = lk.rho > 0;
      mk(L, m + '-ixl-' + ix.id + '-' + lk.q, 'survey', up ? 'warning' : 'info', 58, ix.short + (up ? ' rises' : ' falls') + ' with ' + lk.label,
        'Moving from "' + lk.first + '" towards "' + lk.last + '", respondents report ' + (up ? 'higher' : 'lower') + ' ' + lc(ix.short) + ' scores (Spearman ρ = ' + fx(lk.rho, 2) + ', ' + sig(lk.p) + ').',
        'ρ = ' + fx(lk.rho, 2) + ', ' + fp(lk.p) + ', n = ' + lk.n);
    }
    const d0 = ix.drivers.length ? ix.drivers[0] : null;
    if (d0 && fin(d0.rho) && d0.rho > 0 && d0.p < 0.05) {
      mk(L, m + '-ixdr-' + ix.id, 'survey', 'warning', 65, 'Strongest link with ' + lc(ix.short) + ': ' + d0.short,
        'Of the ' + lc(d0.group) + ', "' + d0.text + '" moves most closely with ' + lc(ix.short) + ' (Spearman ρ = ' + fx(d0.rho, 2) + ', ' + sig(d0.p) + '). Addressing it is likely to help most.',
        'ρ = ' + fx(d0.rho, 2) + ', ' + fp(d0.p) + ', n = ' + d0.n);
    }
  });

  for (const g of s.groups) {
    const it = s.likert[g.order[0]]; if (!it || !it.n) continue;
    const pts = schema.scales[g.scale].points;
    const how = it.reverse ? 'answer "' + pts[0].label + '" or "' + pts[1].label + '" to "' + it.label + '"' : 'rate "' + it.label + '" as ' + g.concernLabel;
    mk(L, m + '-g-' + g.id, 'survey', it.concern >= 0.5 ? 'warning' : 'info', 55, 'Top ' + g.noun + ': ' + it.concernShort,
      pc(it.concern) + ' of respondents ' + how + ' (mean ' + fx(it.mean, 2) + ' on the 1–5 scale).',
      'concern ' + pc(it.concern) + ' [95% CI ' + pc(it.concernLo) + '–' + pc(it.concernHi) + '] · n = ' + it.n);
  }

  for (const al of A.alerts || []) {
    const c = s.alertCounts ? s.alertCounts[al.id] : null; if (!c || !c.n) continue;
    const p = c.k / c.n; if (c.k === 0 || p < al.minShare) continue;
    const ci = S.wilson(c.k, c.n);
    const vars = [['p', pc(p)], ['k', String(c.k)], ['n', String(c.n)], ['lo', pc(ci[0])], ['hi', pc(ci[1])]];
    mk(L, m + '-al-' + al.id, 'survey', al.tone, al.priority, fill(al.title, vars), fill(al.body, vars), pc(p) + ' [95% CI ' + pc(ci[0]) + '–' + pc(ci[1]) + '] · ' + c.k + ' of ' + c.n);
  }

  for (const id of Object.keys(s.multi)) {
    const mb = s.multi[id]; if (!mb.n) continue;
    const ranked = mb.items.map((x, i) => ({ x, i })).filter(e => e.x.label !== 'Other' && e.x.count > 0);
    ranked.sort((a, b) => (b.x.count - a.x.count) || (a.i - b.i));
    if (!ranked.length) continue;
    const t = ranked[0].x; const t2 = ranked.length > 1 ? ranked[1].x : null;
    mk(L, m + '-mu-' + id, 'survey', 'info', 35, 'Most backed: ' + t.label,
      pc(t.pct) + ' of respondents chose "' + t.label + '" among their top ' + mb.maxSelect + (t2 ? ', followed by "' + t2.label + '" (' + pc(t2.pct) + ').' : '.'),
      t.count + ' of ' + mb.n + ' respondents');
  }
  for (const id of Object.keys(s.text)) {
    const tb = s.text[id]; if (tb.n < 3 || !tb.themes.length || tb.themes[0].count < 2) continue;
    const th = tb.themes[0];
    mk(L, m + '-tx-' + id, 'survey', 'info', 25, 'Recurring theme: ' + th.theme, th.count + ' of ' + tb.n + ' written comments mention ' + lc(th.theme) + '.', 'dictionary theme coding');
  }
  return L;
}

export function genIncidentInsights(schema, a) {
  const L = []; const m = schema.meta.module; const A = schema.report.analytics;
  if (!a || !a.n) { mk(L, m + '-i-empty', 'incident', 'info', 1, 'No incident reports yet', 'Reported incidents will be analysed here as soon as they are filed.', ''); return L; }
  const n = a.n; const sv = A.severity;
  if (a.critical > 0) {
    mk(L, m + '-i-critical', 'incident', 'critical', 90, a.critical + ' serious or fatal incident' + (a.critical === 1 ? '' : 's'),
      a.critical + ' of ' + n + ' reports involved ' + (sv.criticalPhrase || lc(sv.levels.slice(sv.criticalFrom).join(' or '))) + '. ' + (a.trend.daysSinceLastCritical === null ? '' : a.trend.daysSinceLastCritical + ' days since the most recent. ') + 'People injured: ' + fx(a.casualties, 0) + '.',
      'harm score ' + fx(a.harmTotal, 0) + ' (weights ' + sv.levels.map((l, i) => l + ' ' + sv.weights[i]).join(', ') + ')');
  }
  for (const tp of A.top || []) {
    const b = a.breakdowns.find(x => x.field === tp.field); if (!b) continue;
    let best = null;
    for (const it of b.items) if (best === null || it.count > best.count) best = it;
    if (!best || best.count < 2 || best.pct < tp.minShare) continue;
    const vars = [['v', best.label], ['p', pc(best.pct)], ['k', String(best.count)], ['n', String(n)]];
    mk(L, m + '-it-' + tp.field, 'incident', tp.tone, tp.priority, fill(tp.title, vars), fill(tp.body, vars), pc(best.pct) + ' [95% CI ' + pc(best.ciLo) + '–' + pc(best.ciHi) + ']');
  }
  for (const al of A.alerts || []) {
    const c = a.alertCounts ? a.alertCounts[al.id] : null; if (!c || !c.n) continue;
    const p = c.k / c.n; if (c.k === 0 || p < al.minShare) continue;
    const ci = S.wilson(c.k, c.n);
    const vars = [['p', pc(p)], ['k', String(c.k)], ['n', String(c.n)], ['lo', pc(ci[0])], ['hi', pc(ci[1])]];
    mk(L, m + '-ia-' + al.id, 'incident', al.tone, al.priority, fill(al.title, vars), fill(al.body, vars), pc(p) + ' [95% CI ' + pc(ci[0]) + '–' + pc(ci[1]) + '] · ' + c.k + ' of ' + c.n);
  }
  const t = a.temporal;
  if (n >= 5 && t.peakWindow.share >= 0.4) {
    mk(L, m + '-i-time', 'incident', t.circular.p < 0.05 ? 'warning' : 'info', 45,
      'Incidents cluster ' + String(t.peakWindow.start).padStart(2, '0') + ':00–' + String(t.peakWindow.end).padStart(2, '0') + ':00',
      pc(t.peakWindow.share) + ' of incidents fall in this 3-hour window. Circular mean time ' + fmtClock(t.circular.meanHour) + ' (Rayleigh ' + fp(t.circular.p) + ').',
      'R = ' + fx(t.circular.R, 2) + ', n = ' + n);
  }
  const tr = a.trend;
  if (tr.last30 > tr.prev30 && tr.last30 >= 2) {
    mk(L, m + '-i-trend', 'incident', 'warning', 50, 'Incidents rising', tr.last30 + ' incidents in the last 30 days against ' + tr.prev30 + ' in the previous 30 days.', 'monthly OLS slope ' + fx(tr.slope, 2) + ' (' + fp(tr.p) + ')');
  }
  const rk = a.risk;
  if (rk && rk.p < 0.05 && rk.rr > 1) {
    mk(L, m + '-i-risk', 'incident', 'critical', 75, 'Injury ' + fx(rk.rr, 1) + '× more likely when ' + rk.label,
      pc(rk.riskExposed) + ' of incidents where ' + rk.label + ' caused injury, against ' + pc(rk.riskUnexposed) + ' otherwise (Fisher exact ' + fp(rk.p) + ').',
      'RR ' + fx(rk.rr, 2) + ' [95% CI ' + fx(rk.lo, 2) + '–' + fx(rk.hi, 2) + '] · ' + rk.nExposed + ' vs ' + rk.nUnexposed + ' incidents');
  }
  if (a.themes.length && a.themes[0].count >= 2) {
    const th = a.themes[0];
    mk(L, m + '-i-theme', 'incident', 'info', 25, 'Common in reports: ' + th.theme, th.count + ' of ' + n + ' incident descriptions mention ' + lc(th.theme) + '.', 'dictionary theme coding');
  }
  return L;
}

export function genCrossInsights(schema, s, a) {
  const L = []; const m = schema.meta.module; const A = schema.report ? schema.report.analytics : null;
  if (!A || !s || !s.n || s.suppressed || !a || !a.n) return L;
  for (const cr of A.cross || []) {
    const it = s.likert[cr.surveyItem]; const c = a.crossCounts ? a.crossCounts[cr.id] : null;
    if (!it || !it.n || !c || !c.n) continue;
    const vars = [['c', pc(it.concern)], ['p', pc(c.k / c.n)], ['k', String(c.k)], ['n', String(c.n)]];
    mk(L, m + '-x-' + cr.id, 'cross', cr.tone, cr.priority, fill(cr.title, vars), fill(cr.body, vars), 'survey n = ' + s.n + ' · reports n = ' + a.n);
  }
  return L;
}

function sortIns(list) { return list.sort((x, y) => (y.priority - x.priority) || (x.id < y.id ? -1 : (x.id > y.id ? 1 : 0))); }

export function analyzeModule(schema, surveys, reports, filters, version) {
  const f = filters || {}; const now = f.now || Date.now();
  const opts = { group: f.group || 'all', days: f.days || 0, now };
  const s = analyzeGenericSurvey(schema, surveys || [], opts);
  // alert counts are computed here (not inside the survey block) so the survey payload stays purely statistical
  if (s.n && !s.suppressed) {
    const rows = filterSurveyRows(schema, surveys || [], opts); const lik = {}; likertDefs(schema).forEach(d => { lik[d.id] = true; });
    s.alertCounts = {};
    for (const al of (schema.analytics || {}).alerts || []) s.alertCounts[al.id] = shareOf(rows, al.q, al.values, !!lik[al.q]);
  }
  let a = null;
  if (schema.report) {
    a = analyzeGenericIncidents(schema, reports || [], opts);
    if (a.n) {
      const rows = filterIncidentRows(reports || [], opts); const A = schema.report.analytics;
      a.alertCounts = {}; for (const al of A.alerts || []) a.alertCounts[al.id] = shareOf(rows, al.q, al.values, false);
      a.crossCounts = {}; for (const cr of A.cross || []) a.crossCounts[cr.id] = shareOf(rows, cr.field, cr.values, false);
    }
  }
  const si = genSurveyInsights(schema, s), ai = a ? genIncidentInsights(schema, a) : [], xi = a ? genCrossInsights(schema, s, a) : [];
  const all = sortIns(xi.concat(si, ai));
  return {
    engine: 'js', version: version || '1.1.0', module: schema.meta.module, generatedAt: new Date(now).toISOString(), filters: opts,
    survey: s, incident: a, insights: { survey: si, incident: ai, cross: xi, top: all.slice(0, 6) },
  };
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
