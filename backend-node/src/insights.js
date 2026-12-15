// Statistics for both APIs, all of them computed by the Java engine. The privacy rules live here, so the phone API
// and the admin portal cannot differ: whoever asks, mental-health results come only as published group figures.
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const store = require('./store');
const { runEngine } = require('./javaBridge');
const { fail } = require('./http');

const MODULES = {
  mental: { schema: path.join(cfg.DATA_DIR, 'mentalSchema.json'), surveys: 'mentalSurveys', reports: null },
  firing: { schema: path.join(cfg.DATA_DIR, 'firingSchema.json'), surveys: 'firingSurveys', reports: 'firingReports' },
};
const groupOptions = {};
for (const m of Object.keys(MODULES)) {
  const sc = JSON.parse(fs.readFileSync(MODULES[m].schema, 'utf8'));
  const ff = sc.analytics.filterField; let opts = [];
  sc.sections.forEach(s => s.questions.forEach(q => { if (q.id === ff) opts = q.options; }));
  groupOptions[m] = ['all'].concat(opts);
}
const ROAD_RANKS = ['all', 'Officers', 'Airmen'];
const ROAD_COMMANDS = ['all', 'WAC', 'SWAC', 'CAC', 'EAC', 'SAC', 'TC', 'MC'];
const SCHEMA_FILES = { road: path.join(cfg.DATA_DIR, 'surveySchema.json'), mental: MODULES.mental.schema, firing: MODULES.firing.schema };

// Mental-health results are computed only over complete batches of MENTAL_BATCH responses (oldest first), so the
// published figures change only when several new responses have arrived: comparing the dashboard before and after
// one person submits reveals nothing about that person's answers.
const MENTAL_BATCH = 5;
const publishedMental = () => store.writeTemp('mentalPublished', async () => {
  const all = await store.list('mentalSurveys');
  return all.slice(0, all.length - (all.length % MENTAL_BATCH));
});
function intDays(v) { const d = Number(v || 0); return [0, 30, 90].indexOf(d) >= 0 ? d : null; }
async function engine(opts) {
  try { return await runEngine(opts); }
  catch (e) { console.error('  ' + e.message); throw fail(503, 'ENGINE_UNAVAILABLE', 'Analytics engine unavailable', { hint: 'The app will fall back to its on-device engine.' }); }
}

// query: the request's filters, not trusted. road: rank, command, days; firing: group, days; mental: none
async function road(query) {
  const rank = query.rank || 'all', command = query.command || 'all', days = intDays(query.days);
  if (ROAD_RANKS.indexOf(rank) < 0 || ROAD_COMMANDS.indexOf(command) < 0 || days === null) throw fail(400, 'BAD_FILTER', 'Invalid filter');
  const rev = store.version();
  const files = { surveys: await store.kindFile('surveys'), accidents: await store.kindFile('accidents') };
  const out = await engine({ module: 'road', rev, rank, command, days, files });
  return Object.assign({ rev: store.getRev() }, out);
}
async function generic(m, query) {
  const M = MODULES[m];
  if (!M) throw fail(404, 'NOT_FOUND', 'Not found');
  const group = query.group === undefined ? 'all' : query.group, days = intDays(query.days);
  if (groupOptions[m].indexOf(group) < 0 || days === null) throw fail(400, 'BAD_FILTER', 'Invalid filter');
  // mental health: no filtered views (comparing them could isolate a person), and results are published in batches
  if (m === 'mental' && (group !== 'all' || days !== 0)) throw fail(400, 'BAD_FILTER', 'Mental-health results are not available by group or period (privacy)');
  const rev = store.version();
  const received = m === 'mental' ? ((await store.safeCounts()).mentalSurveys || 0) : null;
  const surveys = m === 'mental' ? await publishedMental() : await store.kindFile(M.surveys);
  const reports = M.reports ? await store.kindFile(M.reports) : null;
  let out = await engine({ module: m, rev, group, days, files: { schema: M.schema, surveys, reports } });
  if (m === 'mental') {
    out = structuredClone(out); // the engine's cached answer stays as it is
    // group results only: drop each respondent's index score, which nobody needs
    if (out.survey && Array.isArray(out.survey.indices)) out.survey.indices.forEach(ix => { delete ix.values; });
    // lets the app explain why the figures move only every MENTAL_BATCH responses (a counter, never content)
    out.publishBatch = MENTAL_BATCH;
    out.received = Math.max(received, (out.survey && out.survey.n) || 0);
  }
  return Object.assign({ rev: store.getRev() }, out);
}
const forModule = (m, query) => (m === 'road' ? road(query) : generic(m, query));

module.exports = { road, generic, forModule, SCHEMA_FILES, MENTAL_BATCH, filters: { ranks: ROAD_RANKS, commands: ROAD_COMMANDS, days: [0, 30, 90], groups: groupOptions } };
