// The statistics engine's results for the portal: as shown on its pages, and laid out as tables for export.
// No figure is computed here. Everything comes from the Java engine through insights.js, which also holds the
// privacy rules, so the portal can never show more about mental health than the published group results.
const fs = require('fs');
const insights = require('../insights');
const SCHEMAS = Object.fromEntries(Object.entries(insights.SCHEMA_FILES).map(([m, f]) => [m, JSON.parse(fs.readFileSync(f, 'utf8'))]));
const TITLES = { road: 'Road Safety', mental: 'Mental Health', firing: 'Inadvertent Firing' };

// Statistics are about groups. What the engine repeats from single records (the latest reports, quoted comments, the
// words used in them, one score per person) is left out: those belong to the record pages, which have their own
// permission.
async function result(module, query) {
  const out = structuredClone(await insights.forModule(module, query));
  const s = out.survey, reports = out.accident || out.incident;
  if (s && s.riskIndex) delete s.riskIndex.values;
  if (s && s.q6) delete s.q6.indexValues;
  if (s && s.q17) delete s.q17.indexValues;
  if (s && Array.isArray(s.indices)) s.indices.forEach(ix => { delete ix.values; });
  if (s && s.q18) delete s.q18.otherTexts;
  if (s && s.q19) delete s.q19.otherTexts;
  const quotes = t => (t || []).forEach(x => { delete x.examples; });
  if (s && s.q20) { delete s.q20.samples; delete s.q20.terms; quotes(s.q20.themes); }
  if (s && s.text) Object.values(s.text).forEach(t => quotes(t.themes));
  if (reports) { delete reports.recent; delete reports.terms; quotes(reports.themes); (reports.hotspots || []).forEach(h => { delete h.ids; }); }
  return out;
}

// ---------- tables ----------
const T = (label, type = 'text', width) => ({ label, type, width });
const SHARE = [T('Count', 'int'), T('Share %', 'pct'), T('95% CI from %', 'pct'), T('95% CI to %', 'pct')];
const share = i => [i.count, i.pct, i.ciLo, i.ciHi];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']; // the engine's order
const questionText = (schema, id) => { for (const s of schema.sections) for (const q of s.questions) if (q.id === id) return q.text; return id; };
const scaleOf = (schema, q) => ((schema.scales[q.scale] || {}).points || []).map(p => p.label);
const has = o => !!o && !!o.n;

function findings(out) {
  const L = Object.values(out.insights).flat().filter((x, i, a) => a.findIndex(y => y.id === x.id) === i).sort((a, b) => b.priority - a.priority || (a.id < b.id ? -1 : 1));
  return { title: 'Findings', columns: [T('Finding', 'text', 46), T('Explanation', 'text', 90), T('Statistical evidence', 'text', 60), T('Importance', 'int')], rows: L.map(i => [i.title, i.body, i.evidence || '', i.priority]) };
}
function statements(title, items, question, labels) {
  return {
    title,
    columns: [T('Question', 'text', 14), T('Statement', 'text', 48), T('Answers', 'int'), T('Mean (1-5)', 'num'), T('Standard deviation', 'num'), T('Median', 'num'), T('Answered 4 or 5 %', 'pct'), T('95% CI from %', 'pct'), T('95% CI to %', 'pct')]
      .concat([1, 2, 3, 4, 5].map(i => T(labels[i - 1] ? `${i} ${labels[i - 1]}` : `Answered ${i}`, 'int', 13))),
    rows: items.map(i => [question(i), i.label, i.n, i.mean, i.sd, i.median, i.t2b, i.t2bLo, i.t2bHi].concat(i.dist)),
  };
}
const shares = (title, what, blocks) => ({ title, columns: [T(what, 'text', 34), T('Answer', 'text', 40), T('Answers in all', 'int')].concat(SHARE), rows: blocks.flatMap(b => b.items.map(i => [b.label, i.label, b.n].concat(share(i)))) });
function timing(r) {
  const t = r.temporal, rows = t.byHour.map((n, h) => ['Hour of day', String(h).padStart(2, '0') + ':00', n]).concat(t.byDow.map((n, d) => ['Day of week', DAYS[d], n]), r.trend.months.map((m, i) => ['Month', m, r.trend.counts[i]]));
  return { title: 'Reports by time', columns: [T('By', 'text', 16), T('When', 'text', 16), T('Reports', 'int')], rows };
}
const themes = (title, blocks) => ({ title, columns: [T('Where', 'text', 34), T('Theme', 'text', 36), T('Mentions', 'int'), T('Share of texts %', 'pct')], rows: blocks.flatMap(([where, list]) => (list || []).map(x => [where, x.theme, x.count, x.pct])) });

function overview(module, out, extra) {
  const s = out.survey || {}, r = out.accident || out.incident, f = out.filters || {};
  const period = f.days ? `Last ${f.days} days` : 'All time';
  const group = module === 'road' ? `Rank: ${f.rankGroup === 'all' ? 'all' : f.rankGroup}; command: ${f.command}` : `Rank category: ${f.group}`;
  const rows = [['Module', TITLES[module]], ['Computed at', String(out.generatedAt)], ['Period', period], ['Selection', group], ['Survey responses', s.n || 0]];
  if (module === 'mental') rows.push(['Responses received', out.received], ['Published in batches of', out.publishBatch], ['Note', 'Anonymous group results only. Individual responses are never shown to anyone.']);
  if (s.suppressed) rows.push(['Note', `Survey results are hidden until there are at least ${s.minCell} responses.`]);
  if (isFinite(s.marginOfError) && s.n) rows.push(['Margin of error (95%, +/- percentage points)', Math.round(s.marginOfError * 1000) / 10]);
  if (r) rows.push(['Reports', r.n || 0]);
  return { title: 'Overview', columns: [T('Item', 'text', 46), T('Value', 'text', 60)], rows: rows.concat(extra).map(x => [x[0], x[1] === null || x[1] === undefined ? '' : x[1]]) };
}
const num = (v, d = 1) => (typeof v === 'number' && isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : '');

function roadTables(out) {
  const sc = SCHEMAS.road, s = out.survey, a = out.accident, extra = [], tables = [];
  const number = i => i.id.replace('q', 'Q').replace('_', '.');
  if (has(s)) {
    extra.push(['Personal risk score outside campus, mean (0-100)', num(s.riskIndex.mean)], ['Personal risk score inside campus, mean (0-100)', num(s.riskIndex.insideMean)]);
    const D = s.demographics;
    tables.push(shares('Respondents', 'Question', [['q1', 'Driving licence'], ['q2', 'Vehicle'], ['q3', 'Age group'], ['q4', 'Gender'], ['q5', 'Driving experience'], ['command', 'Command'], ['rankGroup', 'Rank group']].map(([k, label]) => ({ label, n: D[k].n, items: D[k].items }))));
    const q6 = sc.sections.flatMap(x => x.questions).find(q => q.id === 'q6'), q17 = sc.sections.flatMap(x => x.questions).find(q => q.id === 'q17');
    tables.push(statements('Q6 What drivers do', s.q6.items, number, scaleOf(sc, q6)), statements('Q17 Road and surroundings', s.q17.items, number, scaleOf(sc, q17)));
    tables.push({
      title: 'Inside and outside campus', columns: [T('Habit', 'text', 34), T('Answers', 'int'), T('Safe inside campus %', 'pct'), T('Safe outside campus %', 'pct'), T('Difference (points)', 'num'), T('Less safe outside (people)', 'int'), T('Safer outside (people)', 'int'), T('Wilcoxon p', 'num')],
      rows: s.campusGap.map(g => [g.label, g.n, g.complianceIn, g.complianceOut, num(g.gapPts * 100), g.wilcoxon.worseOutside, g.wilcoxon.betterOutside, g.wilcoxon.p]),
    });
    tables.push(shares('Q18 and Q19 Opinions', 'Question', [{ label: questionText(sc, 'q18'), n: s.q18.n, items: s.q18.items }, { label: questionText(sc, 'q19'), n: s.n, items: s.q19.items }]));
    const seg = s.riskIndex.segments;
    if (s.riskIndex.n) tables.push({ title: 'Personal risk score', columns: [T('Band', 'text', 34), T('People', 'int'), T('Share %', 'pct')], rows: [['Low (under 25)', seg.low], ['Moderate (25 to under 50)', seg.moderate], ['High (50 and above)', seg.high]].map(x => x.concat(x[1] / s.riskIndex.n)) });
  }
  if (has(a)) {
    extra.push(['Casualties in reports', a.casualties], ['Reports with injuries (%)', num(a.injuryRate * 100)], ['Reports after dark (%)', num(a.temporal.darkShare * 100)], ['Reported anonymously (%)', num(a.reporting.anonymousPct * 100)]);
    tables.push(shares('Accident reports', 'What', [['Severity', a.severity], ['Vehicle', a.vehicleType], ['Vehicle category', a.category], ['Weather', a.weather], ['Road condition', a.road]].map(([label, items]) => ({ label, n: a.n, items }))));
    tables.push({ title: 'Locations', columns: [T('Location', 'text', 40), T('Reports', 'int'), T('Critical', 'int'), T('Share %', 'pct'), T('Latest', 'text', 14)], rows: a.hotspots.map(h => [h.location, h.count, h.critical, h.share, String(h.latest).slice(0, 10)]) }, timing(a));
  }
  tables.push(themes('Themes in free text', [[questionText(sc, 'q20'), has(s) && s.q20.themes], ['Accident descriptions', has(a) && a.themes]]));
  return [overview('road', out, extra), findings(out)].concat(tables.filter(t => t.rows.length));
}

function genericTables(module, out) {
  const sc = SCHEMAS[module], s = out.survey, r = out.incident, extra = [], tables = [];
  const measures = id => { const q = sc.sections.flatMap(x => x.questions).find(x => x.id === id); return q ? q.text : id; };
  if (has(s) && !s.suppressed) {
    tables.push(shares('Answers', 'Question', Object.values(s.categorical).map(c => ({ label: measures(c.id), n: c.n, items: c.items })).concat(Object.values(s.multi).map(m => ({ label: measures(m.id), n: m.n, items: m.items })))));
    for (const g of s.groups) tables.push(statements(g.label, g.order.map(id => s.likert[id]), i => g.label, (sc.scales[g.scale] ? sc.scales[g.scale].points : []).map(p => p.label)));
    if (s.indices.length) {
      tables.push({
        title: 'Scores 0-100', columns: [T('Score', 'text', 28), T('Higher means', 'text', 40), T('Group', 'text', 28), T('People', 'int'), T('Mean', 'num'), T('Median', 'num'), T('Low band', 'int'), T('Moderate band', 'int'), T('High band', 'int')],
        // a group below the minimum size is listed with its size only (the engine already withholds its figures)
        rows: s.indices.flatMap(ix => [[ix.label, ix.higherMeans, 'Everyone', ix.n, ix.mean, ix.median].concat(ix.bands.map(b => b.count))].concat((ix.byDemo || []).flatMap(d => d.groups.filter(x => x.n).map(x => [ix.label, '', `${d.label}: ${x.label}${x.suppressed ? ' (too few to show)' : ''}`, x.n, x.suppressed ? '' : x.mean, x.suppressed ? '' : x.median, '', '', ''])))),
      });
    }
  }
  if (has(r)) {
    extra.push(['Casualties in reports', r.casualties], ['Reports with injuries (%)', num(r.injuryRate * 100)], ['Reports after dark (%)', num(r.temporal.darkShare * 100)], ['Reported anonymously (%)', num(r.reporting.anonymousPct * 100)]);
    tables.push(shares('Incident reports', 'What', [{ label: 'Outcome', n: r.n, items: r.severity }].concat(r.breakdowns.map(b => ({ label: b.label, n: r.n, items: b.items })))), timing(r));
  }
  tables.push(themes('Themes in free text', (has(s) && s.text ? Object.values(s.text).map(t => [measures(t.id), t.themes]) : []).concat([['Incident descriptions', has(r) && r.themes]])));
  return [overview(module, out, extra), findings(out)].concat(tables.filter(t => t.rows.length));
}
const tables = (module, out) => (module === 'road' ? roadTables(out) : genericTables(module, out));

module.exports = { SCHEMAS, TITLES, result, tables };
