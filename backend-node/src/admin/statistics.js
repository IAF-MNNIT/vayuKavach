// The statistics engine's results for the portal: as shown on its pages, and laid out as tables for export.
// No figure is computed here. Everything comes from the Java engine through insights.js, which also holds the
// privacy rules, so the portal can never show more about mental health than the published group results.
// The engine only counts answers: how many people gave each answer, and how many reports, where and when.
const fs = require('fs');
const insights = require('../insights');
const SCHEMAS = Object.fromEntries(Object.entries(insights.SCHEMA_FILES).map(([m, f]) => [m, JSON.parse(fs.readFileSync(f, 'utf8'))]));
const TITLES = { road: 'Road Safety', mental: 'Mental Health', firing: 'Inadvertent Firing' };

// Statistics are about groups. The latest reports, which the engine also lists for the app, and the record ids
// behind each location are left out: single records belong to the record pages, which have their own permission.
async function result(module, query) {
  const out = structuredClone(await insights.forModule(module, query));
  const reports = out.accident || out.incident;
  if (reports) { delete reports.recent; (reports.locations || []).forEach(l => { delete l.ids; }); }
  return out;
}

// ---------- tables ----------
const T = (label, type = 'text', width) => ({ label, type, width });
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']; // the engine's order
const allQ = schema => schema.sections.flatMap(s => s.questions);
const questionText = (schema, id) => { const q = allQ(schema).find(x => x.id === id); return q ? q.text : id; };
const scaleOf = (schema, q) => ((q && schema.scales[q.scale]) || {}).points ? schema.scales[q.scale].points.map(p => p.label) : [];
const has = o => !!o && !!o.n;

// statements answered on a 1-5 scale: people per answer, and the share of the answers the charts count
function statements(title, items, question, labels, counted, share) {
  return {
    title,
    columns: [T('Question', 'text', 14), T('Statement', 'text', 48), T('Answers', 'int'), T(counted + ' %', 'pct')]
      .concat([1, 2, 3, 4, 5].map(i => T(labels[i - 1] ? `${i} ${labels[i - 1]}` : `Answered ${i}`, 'int', 13))),
    rows: items.map(i => [question(i), i.label, i.n, share(i)].concat(i.dist)),
  };
}
const shares = (title, what, blocks) => ({ title, columns: [T(what, 'text', 34), T('Answer', 'text', 40), T('Answers in all', 'int'), T('Count', 'int'), T('Share %', 'pct')], rows: blocks.flatMap(b => b.items.map(i => [b.label, i.label, b.n, i.count, i.pct])) });
function timing(r) {
  const t = r.temporal, rows = t.byHour.map((n, h) => ['Hour of day', String(h).padStart(2, '0') + ':00', n]).concat(t.byDow.map((n, d) => ['Day of week', DAYS[d], n]), r.byMonth.months.map((m, i) => ['Month', m, r.byMonth.counts[i]]));
  return { title: 'Reports by time', columns: [T('By', 'text', 16), T('When', 'text', 16), T('Reports', 'int')], rows };
}

function overview(module, out, extra) {
  const s = out.survey || {}, r = out.accident || out.incident, f = out.filters || {};
  const period = f.days ? `Last ${f.days} days` : 'All time';
  const group = module === 'road' ? `Rank: ${f.rankGroup === 'all' ? 'all' : f.rankGroup}; command: ${f.command}` : `Rank category: ${f.group}`;
  const rows = [['Module', TITLES[module]], ['Computed at', String(out.generatedAt)], ['Period', period], ['Selection', group], ['Survey responses', s.n || 0]];
  if (module === 'mental') rows.push(['Responses received', out.received], ['Published in batches of', out.publishBatch], ['Note', 'Group results only. Individual responses are never shown to anyone.']);
  if (s.suppressed) rows.push(['Note', `Survey results are hidden until there are at least ${s.minCell} responses.`]);
  if (r) rows.push(['Reports', r.n || 0]);
  return { title: 'Overview', columns: [T('Item', 'text', 46), T('Value', 'text', 60)], rows: rows.concat(extra).map(x => [x[0], x[1] === null || x[1] === undefined ? '' : x[1]]) };
}

function roadTables(out) {
  const sc = SCHEMAS.road, s = out.survey, a = out.accident, extra = [], tables = [];
  const number = i => i.id.replace('q', 'Q').replace('_', '.');
  if (has(s)) {
    const D = s.demographics;
    tables.push(shares('Respondents', 'Question', [['q1', 'Driving licence'], ['q2', 'Vehicle'], ['q3', 'Age group'], ['q4', 'Gender'], ['q5', 'Driving experience'], ['command', 'Command'], ['rankGroup', 'Rank group']].map(([k, label]) => ({ label, n: D[k].n, items: D[k].items }))));
    const q6 = allQ(sc).find(q => q.id === 'q6'), q17 = allQ(sc).find(q => q.id === 'q17');
    tables.push(statements('Q6 What drivers do', s.q6.items, number, scaleOf(sc, q6), 'Answered 4 or 5', i => i.share), statements('Q17 Road and surroundings', s.q17.items, number, scaleOf(sc, q17), 'Answered 1 or 2', i => i.share));
    tables.push({
      title: 'Inside and outside campus', columns: [T('Habit', 'text', 34), T('Answered both', 'int'), T('Safe inside campus %', 'pct'), T('Safe outside campus %', 'pct')],
      rows: s.habits.map(g => [g.label, g.n, g.safeIn, g.safeOut]),
    });
    tables.push(shares('Q18 and Q19 Opinions', 'Question', [{ label: questionText(sc, 'q18'), n: s.q18.n, items: s.q18.items }, { label: questionText(sc, 'q19'), n: s.n, items: s.q19.items }]));
  }
  if (has(a)) {
    extra.push(['People injured (from the reports)', a.casualties]);
    tables.push(shares('Accident reports', 'What', [['Severity', a.severity], ['Vehicle', a.vehicleType], ['Vehicle category', a.category], ['Weather', a.weather], ['Road condition', a.road]].map(([label, items]) => ({ label, n: a.n, items }))));
    tables.push({ title: 'Locations', columns: [T('Location', 'text', 40), T('Reports', 'int'), T('Critical', 'int'), T('Share %', 'pct'), T('Latest', 'text', 14)], rows: a.locations.map(h => [h.location, h.count, h.critical, h.share, String(h.latest).slice(0, 10)]) }, timing(a));
  }
  return [overview('road', out, extra)].concat(tables.filter(t => t.rows.length));
}

function genericTables(module, out) {
  const sc = SCHEMAS[module], s = out.survey, r = out.incident, extra = [], tables = [];
  const measures = id => questionText(sc, id);
  if (has(s) && !s.suppressed) {
    tables.push(shares('Answers', 'Question', Object.values(s.categorical).map(c => ({ label: measures(c.id), n: c.n, items: c.items })).concat(Object.values(s.multi).map(m => ({ label: measures(m.id), n: m.n, items: m.items })))));
    for (const g of s.groups) {
      const labels = (sc.scales[g.scale] ? sc.scales[g.scale].points : []).map(p => p.label);
      tables.push(statements(g.label, g.items.map(id => s.likert[id]), () => g.label, labels, g.concernLabel ? `Answered ${g.concernLabel}` : 'Concern', i => i.concern));
    }
    const single = Object.values(s.likert).filter(i => i.qid === i.id);
    if (single.length) tables.push(statements('Other statements', single, i => i.short, [], 'Concern', i => i.concern));
  }
  if (has(r)) {
    extra.push(['People injured (from the reports)', r.casualties], ['Rounds fired (from the reports)', r.rounds]);
    tables.push(shares('Incident reports', 'What', [{ label: 'Outcome', n: r.n, items: r.severity }].concat(r.breakdowns.map(b => ({ label: b.label, n: r.n, items: b.items })))), timing(r));
  }
  return [overview(module, out, extra)].concat(tables.filter(t => t.rows.length));
}
const tables = (module, out) => (module === 'road' ? roadTables(out) : genericTables(module, out));

module.exports = { SCHEMAS, TITLES, result, tables };
