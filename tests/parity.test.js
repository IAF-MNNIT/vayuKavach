// JS <-> Java engine parity. usage: node tests/parity.test.js [runs=100] [startSeed=5000]
// Needs Java 17 and the built engine (analytics-java: build.ps1 / build.sh). For each run it generates a random dataset
// (sizes 0..150, optional junk values, some future-dated records), runs both engines with random filters
// and compares every number to 1e-9. Also checks road parity on the original seed data.
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { ROOT, prepareEngine } = require('./_engine.js');
const ENGINE = prepareEngine(), P = path.join(__dirname, 'parity'), JAR = path.join(ROOT, 'analytics-java', 'build', 'iaf-analytics.jar');
if (!fs.existsSync(JAR)) { console.error('Build the Java engine first: analytics-java/build.ps1 (Windows) or build.sh'); process.exit(2); }
const SCH = { mental: path.join(ROOT, 'mobile-app/src/data/mentalSchema.json'), firing: path.join(ROOT, 'mobile-app/src/data/firingSchema.json') };
const groupsOf = m => { const s = JSON.parse(fs.readFileSync(SCH[m], 'utf8')); const q = []; s.sections.forEach(x => x.questions.forEach(y => q.push(y))); return ['all'].concat(q.find(y => y.id === s.analytics.filterField).options); };
const G = { mental: groupsOf('mental'), firing: groupsOf('firing') };
function run(cmd, args) { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 << 20 }); if (r.status !== 0) throw new Error(cmd + ' failed: ' + (r.stderr || '').slice(0, 400)); return JSON.parse(r.stdout); }
function diff(j, n) {
  for (const o of [j, n]) { delete o.engine; delete o.computeMs; }
  const out = [];
  (function cmp(a, b, p) {
    if (typeof a === 'number' && typeof b === 'number') { if (Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a))) out.push(p + ' ' + a + ' | ' + b); return; }
    if (a && b && typeof a === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) cmp(a[k], b[k], p + '.' + k); return; }
    if (a !== b && !(a == null && b == null)) out.push(p + ' ' + JSON.stringify(a)?.slice(0, 80) + ' | ' + JSON.stringify(b)?.slice(0, 80));
  })(j, n, '');
  return out;
}
const runs = +(process.argv[2] || 100), start = +(process.argv[3] || 5000);
let bad = 0, negDays = 0, futureSeen = 0;
const SIZES = [0, 1, 2, 3, 4, 5, 7, 12, 25, 60, 150];
for (let i = 0; i < runs; i++) {
  const seed = start + i, m = i % 2 ? 'firing' : 'mental';
  const ns = SIZES[seed % SIZES.length], nr = SIZES[(seed * 7) % SIZES.length], junk = i % 3 === 0 ? '1' : '0';
  const now = 1796031522013 + i * 7 * 3600000 + (i % 5) * 61000;
  const group = G[m][seed % G[m].length], days = [0, 30, 90][seed % 3];
  const pre = path.join(ENGINE, 'fz');
  spawnSync('node', [path.join(P, 'gen.mjs'), SCH[m], String(seed), String(ns), String(nr), pre, String(now), junk], { encoding: 'utf8' });
  const js = run('node', [path.join(P, 'run-module.mjs'), SCH[m], pre + '_s.json', pre + '_r.json', String(now), group, String(days)]);
  const jv = run('java', ['-jar', JAR, '--module', m, '--schema', SCH[m], '--surveys', pre + '_s.json', '--reports', pre + '_r.json', '--now', new Date(now).toISOString(), '--group', group, '--days', String(days)]);
  const t = js.incident && js.incident.trend;
  if (t && (t.daysSinceLast < 0 || (t.daysSinceLastCritical !== null && t.daysSinceLastCritical < 0))) negDays++;
  if (JSON.parse(fs.readFileSync(pre + '_r.json', 'utf8')).some(r => Date.parse(r.incidentAt) > now)) futureSeen++;
  const d = diff(js, jv);
  if (d.length) { bad++; console.log(`MISMATCH run ${i} seed ${seed} ${m} ns=${ns} nr=${nr} junk=${junk} group=${group} days=${days}`); d.slice(0, 4).forEach(x => console.log('   ', x)); }
}
// road parity on the deterministic demo dataset (scripts/generate-seed.mjs, written to the temp folder only)
spawnSync('node', [path.join(ROOT, 'scripts', 'generate-seed.mjs'), path.join(ENGINE, 'road')], { encoding: 'utf8' });
const RS = path.join(ENGINE, 'road', 'seedSurveys.json'), RA = path.join(ENGINE, 'road', 'seedAccidents.json');
let roadBad = 0, roadRuns = 0;
for (const rank of ['all', 'Officers', 'Airmen']) for (const days of [0, 30, 90]) {
  const now = 1796031522013; roadRuns++;
  const js = run('node', [path.join(P, 'run-road.mjs'), RS, RA, String(now), rank, String(days)]);
  const jv = run('java', ['-jar', JAR, '--surveys', RS, '--accidents', RA, '--now', new Date(now).toISOString(), '--rank', rank, '--days', String(days)]);
  const d = diff(js, jv); if (d.length) { roadBad++; console.log('ROAD MISMATCH', rank, days); d.slice(0, 4).forEach(x => console.log('   ', x)); }
}
console.log(`generic modules: ${runs} runs, ${bad} mismatches; runs with future-dated reports: ${futureSeen}; negative day counts: ${negDays}`);
console.log(`road (seed data): ${roadRuns} runs, ${roadBad} mismatches`);
process.exit(bad || roadBad || negDays ? 1 : 0);
