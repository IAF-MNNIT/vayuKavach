// Deterministic fuzz-data generator for the generic modules (test-only).
// usage: node gen.mjs <schema.json> <seed> <nSurveys> <nReports> <outPrefix> [nowMs] [junk 0|1]
import fs from 'fs';
const [, , schemaPath, seedArg, nsArg, nrArg, outPrefix, nowArg, junkArg] = process.argv;
const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
let seed = Number(seedArg) >>> 0;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const now = Number(nowArg || 1796031522013);
const junk = junkArg === '1';
const WORDS = ['workload', 'leave', 'family', 'loan', 'superior', 'sleep', 'remote', 'stigma', 'health', 'counsellor', 'alcohol', 'career', 'the', 'and', 'faulty', 'spring', 'clearing', 'drill', 'training', 'tired', 'guard', 'horseplay', 'phone', 'stress', 'supervision', 'bay', 'light', 'ammo', 'magazine', 'unload', 'handing', 'night', 'clean', 'injury', 'hospital', 'Ünïcödé', 'x', '12345'];
const sentence = () => { const k = 3 + Math.floor(rnd() * 10); const w = []; for (let i = 0; i < k; i++) w.push(pick(WORDS)); return w.join(rnd() < 0.2 ? ', ' : ' '); };
const qs = []; schema.sections.forEach(s => s.questions.forEach(q => qs.push(q)));
const junkVal = () => pick([null, '', '7', 0, 6, 2.5, '3', ' 4 ', true, 'abc', [], {}, -1, '1e0', 'Other']);

const surveys = [];
for (let i = 0; i < Number(nsArg); i++) {
  const latent = rnd(); const r = { id: 'S' + i, timestamp: new Date(rnd() < 0.04 ? now + Math.floor(rnd() * 20 * 3600000) : now - Math.floor(rnd() * 140) * 86400000 - Math.floor(rnd() * 86400000)).toISOString(), source: 'fuzz' };
  for (const q of qs) {
    if (junk && rnd() < 0.03) { r[q.id] = junkVal(); continue; }
    if (rnd() < 0.02) continue; // skip
    if (q.type === 'single' || q.type === 'select') r[q.id] = rnd() < 0.5 ? q.options[Math.min(q.options.length - 1, Math.floor(latent * q.options.length))] : pick(q.options);
    else if (q.type === 'likertGroup') for (const it of q.items) {
      if (junk && rnd() < 0.03) { r[it.id] = junkVal(); continue; }
      const base = it.reverse ? 6 - (1 + latent * 4) : 1 + latent * 4; let v = Math.round(base + (rnd() - 0.5) * 2.5); v = Math.max(1, Math.min(5, v)); r[it.id] = v;
    }
    else if (q.type === 'multi') { const k = 1 + Math.floor(rnd() * (q.maxSelect || 3)); const s = []; while (s.length < k) { const o = pick(q.options); if (s.indexOf(o) < 0) s.push(o); } r[q.id] = s; if (s.indexOf('Other') >= 0) r[q.id + '_other'] = sentence(); }
    else if (q.type === 'text') { if (rnd() < 0.6) r[q.id] = sentence(); }
  }
  surveys.push(r);
}
const reports = [];
if (schema.report) {
  for (let i = 0; i < Number(nrArg); i++) {
    let t = now - Math.floor(rnd() * 200 * 86400000);
    if (rnd() < 0.06) t = now + Math.floor(rnd() * 20 * 3600000); // phone clock ahead of the server (accepted up to 24 h)
    const r = { id: 'R' + i, incidentAt: new Date(t).toISOString(), reportedAt: new Date(t + Math.floor(rnd() * 72 * 3600000)).toISOString(), anonymous: rnd() < 0.4, witnessName: rnd() < 0.5 ? 'Cpl Test' : '', description: sentence(), rounds: 1 + Math.floor(rnd() * 3), casualties: Math.floor(rnd() * 2), place: rnd() < 0.5 ? 'Bay ' + Math.floor(rnd() * 3) : '' };
    for (const f of schema.report.fields) r[f.id] = rnd() < 0.4 ? f.options[0] : pick(f.options);
    if (rnd() < 0.3) r.photo = { uri: 'file://x.jpg' };
    if (junk && rnd() < 0.05) { const f = pick(schema.report.fields); r[f.id] = junkVal(); }
    if (junk && rnd() < 0.03) r.incidentAt = pick(['not a date', '', null, 12345]);
    if (junk && rnd() < 0.03) r.casualties = pick(['2', 'abc', -5, null, 1e9]);
    reports.push(r);
  }
}
fs.writeFileSync(outPrefix + '_s.json', JSON.stringify(surveys));
fs.writeFileSync(outPrefix + '_r.json', JSON.stringify(reports));
console.log('generated', surveys.length, 'surveys', reports.length, 'reports');
