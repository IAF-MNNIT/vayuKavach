// The statistics engine only counts answers: how many people gave each answer to each question, and how many reports
// gave each answer, where and when. This test runs the app's engine (the Java engine gives the same numbers, see
// parity.test.js) on many generated datasets of all three modules and checks that
//   - every figure adds up: answers per question, shares, answers per scale point, reports per hour, day and month;
//   - nothing else comes out: no means, scores, tests, confidence intervals, themes or findings (a list of the
//     allowed field names), and no written comment of a survey;
//   - small groups stay hidden (mental health and firing: fewer than `minCell` responses).
// No server needed. usage: node tests/counts.test.mjs
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
const require = createRequire(import.meta.url);
const { ROOT, prepareEngine } = require('./_engine.js');

const ENGINE = prepareEngine();
const imp = f => import(pathToFileURL(path.join(ENGINE, f)).href);
const { analyze } = await imp('index.mjs');
const { analyzeModule } = await imp('generic.mjs');
const { OPTIONS, PAIRS, isCompliant } = await imp('survey.mjs');
const SCH = { mental: path.join(ROOT, 'mobile-app/src/data/mentalSchema.json'), firing: path.join(ROOT, 'mobile-app/src/data/firingSchema.json') };
const schemas = Object.fromEntries(Object.entries(SCH).map(([m, f]) => [m, JSON.parse(fs.readFileSync(f, 'utf8'))]));

let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; if (fail <= 30) console.log('FAIL', name, extra === undefined ? '' : '\n     ' + String(extra).slice(0, 300)); } };
const near = (a, b) => Math.abs(a - b) < 1e-9;
const sum = a => a.reduce((x, y) => x + y, 0);

// every field name the engines may write; anything else would be a figure computed on top of the answers
const ALLOWED = new Set(`engine version generatedAt filters rankGroup command days now group module survey accident incident
  n nTotal suppressed minCell demographics q1 q2 q3 q4 q5 q6 q17 q18 q19 key items label count pct id short dist share habits
  inside outside safeLow distIn distOut safeIn safeOut categorical likert groups multi qid concernShort reverse concern text scale
  noun concernLabel maxSelect severity vehicleType weather road category casualties rounds locations location critical latest ids
  distinctLocations temporal byHour byPeriod byDow byMonth months counts recent incidentAt vehicleCategory roadCondition anonymous
  reporter description hasPhoto place fields breakdowns field`.split(/\s+/).filter(Boolean));
const keysOf = (x, out = new Set(), skip = new Set(['fields', 'demographics', 'categorical', 'likert', 'multi'])) => {
  if (Array.isArray(x)) x.forEach(v => keysOf(v, out, skip));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { out.add(k); if (skip.has(k) && v && typeof v === 'object') Object.values(v).forEach(w => keysOf(w, out, skip)); else keysOf(v, out, skip); }
  return out;
};
function onlyCounts(res, where) {
  const bad = [...keysOf(res)].filter(k => !ALLOWED.has(k));
  ok(!bad.length, 'only counts: ' + where, bad.join(', '));
}

// ---------- generated data ----------
let seed = 99;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = a => a[Math.floor(rnd() * a.length)];
const NOW = Date.UTC(2026, 11, 16, 6, 30);
const when = () => new Date(NOW - Math.floor(rnd() * 200 * 86400000)).toISOString();
const COMMENT = 'COMMENT-OF-ONE-PERSON';
function roadSurvey(i) {
  const r = { id: 'SRV-' + i, timestamp: when(), rank: pick(['Wing Commander', 'Corporal', 'Sergeant', 'Flying Officer']), command: pick(OPTIONS.command) };
  for (const q of ['q1', 'q2', 'q3', 'q4', 'q5', 'q18']) if (rnd() > 0.05) r[q] = pick(OPTIONS[q]);
  for (let k = 1; k <= 16; k++) if (rnd() > 0.05) r['q6_' + k] = 1 + Math.floor(rnd() * 5);
  for (let k = 1; k <= 13; k++) if (rnd() > 0.05) r['q17_' + k] = 1 + Math.floor(rnd() * 5);
  for (const p of PAIRS) { if (rnd() > 0.05) r[p.inside] = 1 + Math.floor(rnd() * 5); if (rnd() > 0.05) r[p.outside] = 1 + Math.floor(rnd() * 5); }
  r.q19 = OPTIONS.q19.filter(() => rnd() < 0.25).slice(0, 3);
  r.q20 = COMMENT + ' ' + i;
  return r;
}
const accident = i => ({ id: 'ACC-' + i, incidentAt: when(), reportedAt: new Date(NOW).toISOString(), location: pick(['Main Gate', 'main gate', 'NH-48 Junction', 'Ring Road']), severity: pick(['Minor', 'Moderate Injury', 'Critical']),
  vehicleType: pick(['IAF Vehicle', 'Civilian', 'Both']), weather: pick(['Clear', 'Rain', 'Fog / Mist', 'Dust / Haze']), roadCondition: pick(['Good / Dry', 'Wet / Slippery', 'Poorly Lit']), vehicleCategory: pick(['Two-wheeler', 'Four-wheeler']),
  casualties: Math.floor(rnd() * 3), anonymous: rnd() < 0.5, witnessName: 'Witness ' + i, description: 'Description ' + i });
function moduleRecords(m, ns, nr) {
  const qs = schemas[m].sections.flatMap(s => s.questions), surveys = [], reports = [];
  for (let i = 0; i < ns; i++) {
    const r = { id: 'S-' + i, timestamp: when() };
    for (const q of qs) {
      if (rnd() < 0.05) continue;
      if (q.type === 'single' || q.type === 'select') r[q.id] = pick(q.options);
      else if (q.type === 'likertGroup') q.items.forEach(it => { if (rnd() > 0.05) r[it.id] = 1 + Math.floor(rnd() * 5); });
      else if (q.type === 'multi') r[q.id] = q.options.filter(() => rnd() < 0.3).slice(0, q.maxSelect || 3);
      else if (q.type === 'text') r[q.id] = COMMENT + ' ' + i;
    }
    surveys.push(r);
  }
  const R = schemas[m].report;
  for (let i = 0; R && i < nr; i++) {
    const r = { id: 'R-' + i, incidentAt: when(), reportedAt: new Date(NOW).toISOString(), anonymous: rnd() < 0.5, witnessName: 'Reporter ' + i, place: 'Range ' + (i % 3), rounds: Math.floor(rnd() * 3), casualties: Math.floor(rnd() * 2), description: 'Description ' + i };
    for (const f of R.fields) r[f.id] = pick(f.options);
    reports.push(r);
  }
  return { surveys, reports };
}

// ---------- checks shared by all modules ----------
function block(b, n, where) { // { n, items: [{ count, pct }] } of a question with one answer per person
  ok(b.n === n, where + ': n', `${b.n} vs ${n}`);
  ok(sum(b.items.map(i => i.count)) <= n && b.items.every(i => near(i.pct, n ? i.count / n : 0)), where + ': counts and shares', JSON.stringify(b.items));
}
function times(t, bm, rows, now, where) {
  ok(sum(t.byHour) === rows.length && sum(t.byDow) === rows.length && sum(t.byPeriod) === rows.length, where + ': every report once by hour, day and part of the day');
  for (let h = 0; h < 24; h++) ok(sum(t.byHour.slice(Math.floor(h / 6) * 6, Math.floor(h / 6) * 6 + 6)) === t.byPeriod[Math.floor(h / 6)], where + ': parts of the day add up from the hours');
  const inIst = ms => new Date(ms + 19800000), mk = d => d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
  const expect = bm.months.map(m => rows.filter(r => mk(inIst(Date.parse(r.incidentAt))) === m).length);
  ok(JSON.stringify(expect) === JSON.stringify(bm.counts) && bm.months[5] === mk(inIst(now)), where + ': reports per month (Indian time)', JSON.stringify([bm, expect]));
  const dows = [0, 0, 0, 0, 0, 0, 0]; rows.forEach(r => dows[inIst(Date.parse(r.incidentAt)).getUTCDay()]++);
  ok(JSON.stringify(dows) === JSON.stringify(t.byDow), where + ': reports per weekday (Indian time)');
}

// ---------- road safety ----------
let roadRuns = 0, moduleRuns = 0;
for (const [ns, na] of [[0, 0], [1, 1], [7, 3], [40, 25], [150, 60]]) {
  const S = Array.from({ length: ns }, (_, i) => roadSurvey(i)), A = Array.from({ length: na }, (_, i) => accident(i));
  for (const f of [{}, { rankGroup: 'Officers' }, { command: 'WAC', days: 90 }, { days: 30 }]) {
    roadRuns++;
    const res = analyze(S, A, Object.assign({ now: NOW }, f)), s = res.survey, a = res.accident, where = `road ${ns}/${na} ${JSON.stringify(f)}`;
    onlyCounts(res, where);
    ok(!JSON.stringify(s).includes(COMMENT), where + ': no written comment in the survey figures');
    if (!s.n) { ok(Object.keys(s).join() === 'n,nTotal', where + ': empty survey'); }
    else {
      for (const k of Object.keys(s.demographics)) block(s.demographics[k], s.n, where + ' ' + k);
      block(s.q18, s.n, where + ' q18');
      for (const q of [...s.q6.items, ...s.q17.items]) {
        const high = q.id.startsWith('q6_');
        ok(sum(q.dist) === q.n && near(q.share, q.n ? (high ? q.dist[3] + q.dist[4] : q.dist[0] + q.dist[1]) / q.n : 0), where + ' ' + q.id + ': answers per scale point and share');
      }
      for (const g of s.habits) {
        const p = PAIRS.find(x => x.key === g.key), safe = d => sum(d.map((c, i) => (isCompliant(p, i + 1) ? c : 0)));
        ok(sum(g.distIn) === g.n && sum(g.distOut) === g.n && near(g.safeIn, g.n ? safe(g.distIn) / g.n : 0) && near(g.safeOut, g.n ? safe(g.distOut) / g.n : 0), where + ' ' + g.key + ': safe answers inside and outside campus');
      }
      ok(s.q19.items.every(i => near(i.pct, i.count / s.n)) && s.q19.n === s.n, where + ': q19');
    }
    if (a.n) {
      for (const k of ['severity', 'vehicleType', 'weather', 'road', 'category']) ok(a[k].every(i => near(i.pct, i.count / a.n)), where + ' ' + k);
      ok(sum(a.locations.map(l => l.count)) === a.n && a.locations.every((l, i) => !i || a.locations[i - 1].count >= l.count), where + ': every report at one location, most reports first');
      const rows = A.filter(r => !f.days || NOW - Date.parse(r.incidentAt) <= f.days * 86400000);
      ok(rows.length === a.n && near(a.casualties, sum(rows.map(r => r.casualties))), where + ': reports and people injured');
      times(a.temporal, a.byMonth, rows, NOW, where);
    }
  }
}

// ---------- mental health and inadvertent firing ----------
for (const m of ['mental', 'firing']) {
  const minCell = schemas[m].analytics.minCell;
  for (const [ns, nr] of [[0, 0], [minCell - 1, 1], [minCell, 2], [30, 12], [120, 40]]) {
    const { surveys, reports } = moduleRecords(m, ns, nr);
    for (const f of [{ group: 'all' }, { days: 30 }, { group: schemas[m].sections[0].questions.find(q => q.id === schemas[m].analytics.filterField).options[0] }]) {
      moduleRuns++;
      const res = analyzeModule(schemas[m], surveys, reports, Object.assign({ now: NOW }, f), '2.0.0'), s = res.survey, a = res.incident, where = `${m} ${ns}/${nr} ${JSON.stringify(f)}`;
      onlyCounts(res, where);
      ok(!JSON.stringify(s).includes(COMMENT), where + ': no written comment in the survey figures');
      if (s.n && s.n < minCell) ok(s.suppressed === true && Object.keys(s).join() === 'n,nTotal,suppressed,minCell', where + ': fewer than ' + minCell + ' responses: only their number', JSON.stringify(s));
      if (s.n >= minCell) {
        for (const c of Object.values(s.categorical)) block(c, s.n, where + ' ' + c.id);
        for (const it of Object.values(s.likert)) ok(sum(it.dist) === it.n && near(it.concern, it.n ? (it.reverse ? it.dist[0] + it.dist[1] : it.dist[3] + it.dist[4]) / it.n : 0), where + ' ' + it.id + ': answers per scale point and share at the worrying end');
        for (const g of s.groups) ok(g.items.every(id => s.likert[id]), where + ' ' + g.id + ': every statement of the group counted');
        for (const mb of Object.values(s.multi)) ok(mb.items.every(i => i.count <= mb.n && near(i.pct, mb.n ? i.count / mb.n : 0)), where + ' ' + mb.id);
      }
      if (a && a.n) {
        ok(sum(a.severity.map(i => i.count)) === a.n && a.breakdowns.every(b => sum(b.items.map(i => i.count)) === a.n), where + ': every report once per outcome and per field');
        const rows = reports.filter(r => !f.days || NOW - Date.parse(r.incidentAt) <= f.days * 86400000);
        ok(near(a.casualties, sum(rows.map(r => r.casualties))) && near(a.rounds, sum(rows.map(r => r.rounds))), where + ': people injured and rounds fired');
        times(a.temporal, a.byMonth, rows, NOW, where);
      }
      if (m === 'mental') ok(a === null, where + ': mental health has no reports');
    }
  }
}

// the Java engine prints the same field names (parity.test.js compares every number)
const jar = path.join(ROOT, 'analytics-java', 'build', 'iaf-analytics.jar');
if (fs.existsSync(jar)) {
  const r = spawnSync('java', ['-jar', jar, '--version'], { encoding: 'utf8' });
  ok(r.status === 0 && r.stdout.trim() === '2.0.0', 'the Java engine is version 2.0.0', r.stdout + r.stderr);
} else console.log('(the Java engine is not built: its version is not checked)');

console.log(`counts: ${roadRuns} road runs, ${moduleRuns} module runs`);
console.log(`counts: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
