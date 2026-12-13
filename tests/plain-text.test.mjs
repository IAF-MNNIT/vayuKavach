// The app shows findings in plain language (mobile-app/src/plain.js): no test statistics, p-values, confidence
// intervals or evidence lines. This test runs the real JS engines on many generated datasets (road, mental health,
// inadvertent firing) and checks every finding the app would show. No server needed.
// usage: node tests/plain-text.test.mjs [--show]
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
const require = createRequire(import.meta.url);
const { ROOT, prepareEngine } = require('./_engine.js');

const ENGINE = prepareEngine();
fs.copyFileSync(path.join(ROOT, 'mobile-app', 'src', 'plain.js'), path.join(ENGINE, 'plain.mjs'));
const imp = f => import(pathToFileURL(path.join(ENGINE, f)).href);
const { plainInsights, plainText, STAT_TOKENS } = await imp('plain.mjs');
const { analyze } = await imp('index.mjs');
const { analyzeModule } = await imp('generic.mjs');
const SHOW = process.argv.includes('--show');

let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : '\n     ' + extra); } };

// ---------- fixed examples: exact output ----------
const EX = [
  ['Compliance falls from 92% inside campus to 60% outside (32 points). 8 of 25 personnel follow the safe practice inside but not outside, and 0 show the reverse. The shift is highly significant (p < 0.001) with a large effect.',
    'Compliance falls from 92% inside campus to 60% outside (32 points). 8 of 25 personnel follow the safe practice inside but not outside, and 0 show the reverse. The shift is unlikely to be chance.'],
  ['5 of the 8 personnel (62%, 95% CI 31%–86%) who rate phone use as a major cause still do it themselves outside campus.',
    '5 of the 8 personnel (62%) who rate phone use as a major cause still do it themselves outside campus.'],
  ['"Riding without a helmet" receives the lowest mean (2.10/5); only 12% consider it major.', '"Riding without a helmet" is rated lowest; only 12% consider it major.'],
  ['On a 0–100 scale where higher means more distress, the average respondent scores 42.3 [95% CI 38.0–46.5]. 20% of respondents fall in the High band.',
    'On a 0–100 scale where higher means more distress, the average respondent scores 42.3. 20% of respondents fall in the High band.'],
  ['Witnesses have filed 12 reports: 5 minor, 4 with moderate injury and 3 critical. 58% involved an injury. The severity-weighted harm score (EPDO) is 45.5, or 3.79 per incident.',
    'Witnesses have filed 12 reports: 5 minor, 4 with moderate injury and 3 critical. 58% involved an injury.'],
  ['25% of accidents happen in this 3-hour window. The circular mean time of incidents is 18:30. Clustering in time is not yet statistically significant (Rayleigh p = 0.210, R = 0.31).',
    '25% of accidents happen in this 3-hour window. Clustering in time could still be chance.'],
  ['50% of reports involve two-wheelers. Severity does not differ significantly by vehicle type (χ² p = 0.420, Cramér V = 0.31); with this few reports, treat the test as indicative.',
    '50% of reports involve two-wheelers. Severity does not clearly differ by vehicle type; with this few reports, this may still change.'],
  // words people typed (place names) are never touched
  ['3 of 12 reports (25%) come from Gate 2 (near the mean street), including 1 critical.', '3 of 12 reports (25%) come from Gate 2 (near the mean street), including 1 critical.'],
  ['Average 0 = safest (0 = safest), 2 respondent(s) in the high-risk band (50+).', 'Average 0 = safest (0 = safest), 2 respondent(s) in the high-risk band (50+).'],
];
for (const [inp, want] of EX) { const got = plainText(inp); ok(got === want, 'example: ' + inp.slice(0, 50), 'got  ' + got + '\n     want ' + want); ok(plainText(got) === got, 'idempotent: ' + inp.slice(0, 40)); }
ok(plainText('') === '' && plainText(undefined) === '' && plainText(null) === '', 'empty input gives empty text');
{
  const L = plainInsights([{ id: 's-alpha', title: 'Behaviour scale reliability: good', body: 'x (Cronbach α = 0.81).', evidence: 'Cronbach α' },
    { id: 's-sample', title: 'Small sample: treat results as directional', body: 'Insights are based on 14 responses. Any percentage shown carries a margin of error of about ±26 points at 95% confidence.', evidence: 'MoE' },
    { id: 's-sample', title: 'dup', body: 'dup', evidence: '' },
    { id: 's-attr', title: 'Personnel blame driver behaviour more than roads', body: 'Normalised attribution index: human factors 62% vs environmental factors 45%. The difference is highly significant (p < 0.001).', evidence: 'x' }]);
  ok(L.length === 2 && L[0].id === 's-sample' && L[1].id === 's-attr', 'technical finding and duplicates removed', JSON.stringify(L.map(i => i.id)));
  ok(L[0].title === 'Few responses so far' && /14 responses/.test(L[0].body) && !/margin of error|95%/.test(L[0].body), 'small-sample finding in plain words', L[0].body);
  ok(/driver behaviour as a bigger cause/.test(L[1].body) && /This difference is unlikely to be chance\.$/.test(L[1].body) && !/index|%/.test(L[1].body), 'attribution finding in plain words', L[1].body);
  ok(L.every(i => i.evidence === ''), 'evidence never shown');
}

// ---------- every finding from generated data ----------
let shown = 0; const seenIds = {};
function check(list, where) {
  const plain = plainInsights(list);
  ok(JSON.stringify(plainInsights(plain)) === JSON.stringify(plain), 'plainInsights is idempotent: ' + where);
  for (const p of plain) {
    const o = list.find(x => x.id === p.id); seenIds[p.id.replace(/^(mental|firing)-/, '')] = (seenIds[p.id.replace(/^(mental|firing)-/, '')] || 0) + 1;
    const txt = p.title + ' | ' + p.body;
    ok(!STAT_TOKENS.test(txt), 'no statistics in ' + p.id + ' (' + where + ')', txt + '\n     from: ' + o.body);
    ok(p.evidence === '', 'no evidence in ' + p.id);
    ok(p.body.length >= 20 && p.title.length >= 4, 'finding still says something: ' + p.id, txt);
    ok(!/\(\s*\)|\[\s*\]|\s{2}|\s[.,;:]|;\.|,\./.test(txt), 'tidy text: ' + p.id, txt);
    // the finding itself is kept: unless rewritten on purpose, the plain text starts like the original
    const start = o.body.slice(0, 15).replace(/^Median risk/, 'Typical risk');
    if (!/(^|-)(s-sample|s-attr)$/.test(p.id) && !/[([]/.test(start)) ok(p.body.startsWith(start), 'finding kept: ' + p.id, p.body + '\n     from: ' + o.body);
    if (SHOW && shown < 4000) { shown++; console.log('\n[' + p.id + '] ' + p.title + '\n  ' + p.body + '\n  (was: ' + o.body + ')'); }
  }
  ok(!plain.some(p => /(^|-)s-alpha$/.test(p.id)), 'technical findings hidden: ' + where);
}
const all = r => Object.values(r.insights).reduce((a, l) => a.concat(l), []);

// road: the demo seed data, then larger datasets made by recombining its answers (every value stays valid)
spawnSync('node', [path.join(ROOT, 'scripts', 'generate-seed.mjs'), path.join(ENGINE, 'road')], { encoding: 'utf8' });
const RS = JSON.parse(fs.readFileSync(path.join(ENGINE, 'road', 'seedSurveys.json'), 'utf8'));
const RA = JSON.parse(fs.readFileSync(path.join(ENGINE, 'road', 'seedAccidents.json'), 'utf8'));
let seed = 99;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const NOW = 1796031522013;
function remix(list, n, idKey, timeKeys) {
  const keys = Object.keys(list[0]).filter(k => k !== idKey && timeKeys.indexOf(k) < 0);
  const out = [];
  for (let i = 0; i < n; i++) {
    const base = pick(list), r = Object.assign({}, base); r[idKey] = 'X' + i;
    for (const k of keys) if (rnd() < 0.35) r[k] = pick(list)[k];
    const t = NOW - Math.floor(rnd() * 170 * 86400000);
    for (const k of timeKeys) if (k in r) r[k] = new Date(t + (k === 'reportedAt' ? Math.floor(rnd() * 48) * 3600000 : 0)).toISOString();
    out.push(r);
  }
  return out;
}
let roadRuns = 0;
for (const [ns, na] of [[RS.length, RA.length], [3, 1], [40, 2], [60, 25], [120, 60], [25, 9]]) {
  const S2 = ns === RS.length ? RS : remix(RS, ns, 'id', ['timestamp']);
  const A2 = na === RA.length ? RA : remix(RA, na, 'id', ['incidentAt', 'reportedAt']);
  for (const rankGroup of ['all', 'Officers', 'Airmen']) for (const days of [0, 90]) { check(all(analyze(S2, A2, { now: NOW, rankGroup, days })), `road ns=${ns} na=${na} ${rankGroup} ${days}`); roadRuns++; }
}
check(all(analyze([], [], { now: NOW })), 'road empty');

// mental health and inadvertent firing: the parity generator, many sizes and seeds
const SCH = { mental: path.join(ROOT, 'mobile-app/src/data/mentalSchema.json'), firing: path.join(ROOT, 'mobile-app/src/data/firingSchema.json') };
let modRuns = 0;
for (const m of ['mental', 'firing']) {
  const schema = JSON.parse(fs.readFileSync(SCH[m], 'utf8'));
  for (const [i, ns, nr] of [[1, 0, 0], [2, 4, 3], [3, 5, 5], [4, 12, 7], [5, 25, 12], [6, 60, 25], [7, 150, 60], [8, 150, 150], [9, 30, 2]]) {
    const pre = path.join(ENGINE, 'pt_' + m + i);
    spawnSync('node', [path.join(ROOT, 'tests', 'parity', 'gen.mjs'), SCH[m], String(7000 + i * 13), String(ns), String(nr), pre, String(NOW), i % 3 ? '0' : '1'], { encoding: 'utf8' });
    const s = JSON.parse(fs.readFileSync(pre + '_s.json', 'utf8')), r = fs.existsSync(pre + '_r.json') ? JSON.parse(fs.readFileSync(pre + '_r.json', 'utf8')) : [];
    check(all(analyzeModule(schema, s, r, { now: NOW, group: 'all', days: 0 }, '1.1.0')), `${m} ns=${ns} nr=${nr}`); modRuns++;
  }
}

console.log(`plain-text: ${roadRuns} road runs, ${modRuns} module runs, ${Object.keys(seenIds).length} different findings checked`);
console.log(`plain-text: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
