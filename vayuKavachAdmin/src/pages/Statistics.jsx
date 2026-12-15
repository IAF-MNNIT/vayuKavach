// Statistics of the three modules, with the same sections and words as in the app. Every figure comes from the statistics
// engine through the server; this page only draws them. Mental health has no filters and no single answers, for anybody.
import { useState } from 'react';
import { present } from '@app/display';
import { plainInsights } from '@app/plain';
import Icon from '../components/Icon.jsx';
import { Badge, Button, Card, CardHead, Empty, ErrorBox, ExportButton, Loading, Notice, PageHead, Segmented, SelectField, Stat } from '../components/ui.jsx';
import { Bands, Bars, ChartCard, Columns, DataTable, InsideOutside, MODULE_COLOR, RAMP } from '../components/charts.jsx';
import { get } from '../lib/api.js';
import { command, day, num, pct, plural, score, time } from '../lib/format.js';
import { useLoad, usePolling } from '../lib/load.js';
import { Link, usePageState } from '../lib/router.jsx';
import { useSession } from '../lib/session.jsx';

const MODULES = { road: ['Road Safety', 'directions-car'], mental: ['Mental Health', 'psychology'], firing: ['Inadvertent Firing', 'gps-fixed'] };
const FREQ = ['Always', 'Most of the time', 'Sometimes', 'Rarely', 'Never'];
const CONTRIB = ['Not a cause', 'Minor', 'Moderate', 'Major', 'Very major'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']; // the engine's order
const hh = h => String(h).padStart(2, '0') + ':00';
const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')), HOUR_NAMES = HOURS.map((_, h) => `${hh(h)}–${hh((h + 1) % 24)}`);
const byCount = list => [...list].sort((x, y) => y.count - x.count);
const sum = a => a.reduce((x, y) => x + y, 0);
// ['2026-12'] -> ['Dec'], or ['December 2026']
export const monthNames = (months, long) => months.map(m => new Date(m + '-15T00:00:00Z').toLocaleDateString('en-IN', long ? { month: 'long', year: 'numeric' } : { month: 'short' }));

export function TrendBadges({ trend: t }) {
  const up = t.last30 > t.prev30, same = t.last30 === t.prev30;
  return <p className="badges"><Badge tone={same ? 'info' : up ? 'warning' : 'positive'} icon={same ? 'trending-flat' : up ? 'trending-up' : 'trending-down'}>{num(t.last30)} in the last 30 days</Badge><Badge tone="neutral">{num(t.prev30)} in the 30 days before</Badge></p>;
}

// ---------- findings ----------
const TONE = { critical: ['Critical', 'report'], warning: ['Watch', 'warning-amber'], positive: ['Positive', 'check-circle-outline'], info: ['Insight', 'insights'] };
function Findings({ insights, first = 6 }) {
  const [all, setAll] = useState(false);
  const raw = Object.values(insights).flat(), evidence = new Map(raw.map(i => [i.id, i.evidence]));
  const list = plainInsights(raw).sort((x, y) => y.priority - x.priority || (x.id < y.id ? -1 : 1));
  if (!list.length) return null;
  return (
    <section>
      <h2 className="section">What the data says <small>most important first</small></h2>
      <div className="findings">
        {(all ? list : list.slice(0, first)).map(i => (
          <article key={i.id} className={`finding tone-${i.tone}`}>
            <span className="finding-tone"><Icon name={(TONE[i.tone] || TONE.info)[1]} size={18} />{(TONE[i.tone] || TONE.info)[0]}</span>
            <h3>{i.title}</h3><p>{i.body}</p>
            {evidence.get(i.id) ? <details><summary>Statistical evidence</summary><p>{evidence.get(i.id)}</p></details> : null}
          </article>
        ))}
      </div>
      {list.length > first ? <button type="button" className="more" onClick={() => setAll(!all)}><Icon name={all ? 'expand-less' : 'expand-more'} size={18} />{all ? 'Show fewer' : `Show all ${list.length} findings`}</button> : null}
    </section>
  );
}

// ---------- pieces used by several modules ----------
const answered = (dist, labels) => ({ lines: [plural(sum(dist), 'answer')], parts: labels.map((l, i) => [l, dist[i]]) });
const people = (items, color, label, limit) => <Bars items={items.map(i => ({ key: i.label, label: i.label, value: i.pct, count: i.count, alert: i.alert, tip: { lines: [plural(i.count, 'person', 'people')] } }))} color={color} label={label} limit={limit} />;
const Choice = ({ label, options, value, onChange }) => (options.length > 1 ? <div className="chips" role="group" aria-label={label}>{options.map(([id, text]) => <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>{text}</button>)}</div> : null);

// answers to several questions, one at a time
function Picked({ title, sub, what, groups, color, wide }) {
  const [pick, setPick] = useState(groups[0] && groups[0].id), g = groups.find(x => x.id === pick) || groups[0];
  if (!g) return null;
  return (
    <ChartCard title={title} sub={sub} wide={wide} table={{ head: [g.label, what, '%'], rows: g.items.map(i => [i.label, i.count, pct(i.pct)]) }}>
      <Choice label={title} options={groups.map(x => [x.id, x.short || x.label])} value={g.id} onChange={setPick} />
      {people(g.items, color, `${title}: ${g.label}`)}
    </ChartCard>
  );
}
function When({ t, unit, color }) {
  return (
    <ChartCard wide title={`When ${unit}s happen`} sub={`Busiest 3 hours: ${hh(t.peakWindow.start)}–${hh(t.peakWindow.end)}, with ${pct(t.peakWindow.share)} of all ${unit}s. After dark (19:00–06:00): ${pct(t.darkShare)}`}
      table={{ head: ['Time', unit === 'accident' ? 'Accidents' : 'Incidents'], rows: HOUR_NAMES.map((h, i) => [h, t.byHour[i]]).concat(DAY_NAMES.map((d, i) => [d, t.byDow[i]])) }}>
      <div className="when">
        <div><h4>Hour of the day</h4><Columns values={t.byHour} labels={HOURS} names={HOUR_NAMES} every={3} unit={unit} color={color} label={`${unit}s by hour`} /></div>
        <div><h4>Day of the week</h4><Columns values={t.byDow} labels={DAYS} names={DAY_NAMES} unit={unit} color={color} label={`${unit}s by day of the week`} /></div>
      </div>
    </ChartCard>
  );
}
const Monthly = ({ t, unit, color }) => (
  <ChartCard title={`${unit === 'accident' ? 'Accidents' : 'Incidents'} per month`} sub="Last 6 months" table={{ head: ['Month', unit === 'accident' ? 'Accidents' : 'Incidents'], rows: monthNames(t.months, true).map((m, i) => [m, t.counts[i]]) }}>
    <Columns values={t.counts} labels={monthNames(t.months)} names={monthNames(t.months, true)} unit={unit} color={color} label={`${unit}s per month`} /><TrendBadges trend={t} />
  </ChartCard>
);
const Themes = ({ title, sub, themes, what, color }) => (themes && themes.length ? (
  <ChartCard title={title} sub={sub} table={{ head: ['Theme', what, '%'], rows: themes.map(t => [t.theme, t.count, pct(t.pct)]) }}>
    <Bars items={themes.map(t => ({ key: t.theme, label: t.theme, value: t.pct, count: t.count, tip: { lines: [`${num(t.count)} ${what.toLowerCase()}`] } }))} color={color} label={title} />
  </ChartCard>
) : null);
const Reporting = ({ r }) => <p className="muted">{pct(r.anonymousPct)} of the reports are anonymous, {pct(r.withPhotoPct)} have a photo{Number.isFinite(r.medianLagHours) ? `, and they are typically sent ${r.medianLagHours < 1 ? 'within the hour' : `after ${plural(Math.round(r.medianLagHours), 'hour')}`}` : ''}.</p>;
const lastCritical = (t, what) => <Stat label={`Days since the last ${what}`} value={t.daysSinceLastCritical === null ? '–' : t.daysSinceLastCritical} sub={t.daysSinceLastCritical === null ? 'none recorded' : undefined} icon="timer" />;

// ---------- road safety ----------
function RoadRisk({ ri }) {
  const b = [['Low', 'under 25', ri.segments.low], ['Moderate', '25 to under 50', ri.segments.moderate], ['High', '50 and above', ri.segments.high]];
  return (
    <ChartCard title="Personal risk outside campus" sub={`Risk score of ${plural(ri.n, 'respondent')}: 0 means always safe, 100 always unsafe`}
      note="Each person's answers on helmet, pillion protection, phone use, alcohol and driving tired, scored from 0 (always safe) to 100 (always unsafe)."
      table={{ head: ['Band', 'People', '%'], rows: b.map(([l, r, n]) => [`${l} (${r})`, n, pct(n / ri.n)]) }}>
      <div className="scores"><div><span>Outside campus</span><strong>{score(ri.mean)}</strong><small>of 100, average</small></div><div><span>Inside campus</span><strong>{score(ri.insideMean)}</strong><small>of 100, average</small></div></div>
      <Bands label="People by risk band" colors={RAMP.road} parts={b.map(([label, range, count]) => ({ label, range, count }))} />
    </ChartCard>
  );
}
const DEMO = [['q2', 'Vehicle'], ['q3', 'Age'], ['q5', 'Experience'], ['q4', 'Gender'], ['command', 'Command'], ['q1', 'Licence'], ['rankGroup', 'Rank group']];
function RoadSurvey({ s }) {
  const color = MODULE_COLOR.road, worst = q => q.order.map(i => q.items[i]).sort((x, y) => y.t2b - x.t2b), q6 = worst(s.q6), q17 = worst(s.q17), often = [...FREQ].reverse();
  const still = [...s.knowingDoing].sort((x, y) => y.pct - x.pct);
  const statements = (list, labels, label) => <Bars color={color} label={label} items={list.map(i => ({ key: i.id, label: i.short, value: i.t2b, tip: { label: i.label, ...answered(i.dist, labels) } }))} />;
  return (
    <div className="charts">
      <Picked title="Who responded" sub={plural(s.n, 'response')} what="People" color={color} groups={DEMO.map(([id, label]) => ({ id, label, items: s.demographics[id].items }))} />
      <ChartCard title="Safe habits inside and outside campus" sub="Share of people who follow each safe habit"
        note="Safe means 'Always' or 'Most of the time' for helmet, seat belt and pillion protection; 'Rarely' or 'Never' for phone use and driving tired; and only 'Never' for drinking and driving."
        table={{ head: ['Habit', 'Inside', 'Outside', 'Safe inside but not outside', 'Safe outside but not inside'], rows: s.campusGap.map(g => [g.label, pct(g.complianceIn), pct(g.complianceOut), g.mcnemar.lostOutside, g.mcnemar.gainedOutside]) }}>
        <InsideOutside label="Safe habits inside and outside campus" rows={s.campusGap.map(g => ({ key: g.key, label: g.label, inside: g.complianceIn, outside: g.complianceOut, tip: { lines: [`${plural(g.n, 'person', 'people')} answered both`, `Safe inside but not outside: ${num(g.mcnemar.lostOutside)}`, `Safe outside but not inside: ${num(g.mcnemar.gainedOutside)}`] } }))} />
      </ChartCard>
      <ChartCard title="Behaviours seen as causes of accidents" sub="Share of people who call each a major or very major cause" table={{ head: ['Behaviour', 'Major cause', ...CONTRIB], rows: q6.map(i => [i.label, pct(i.t2b), ...i.dist]) }}>{statements(q6, CONTRIB, 'Behaviours seen as causes')}</ChartCard>
      <ChartCard title="Road conditions outside campus" sub="Share who say each adds to accidents always or most of the time" table={{ head: ['Condition', 'Always or most', ...often], rows: q17.map(i => [i.label, pct(i.t2b), ...i.dist]) }}>{statements(q17, often, 'Road conditions outside campus')}</ChartCard>
      <ChartCard title="Knowing but still doing" sub="Of those who call a behaviour a major cause, the share who still do it outside campus" table={{ head: ['Behaviour', 'Call it major', 'Still do it', '%'], rows: still.map(k => [k.label, k.aware, k.stillDo, pct(k.pct)]) }}>
        <Bars color={color} label="Knowing but still doing" items={still.map(k => ({ key: k.key, label: k.label, value: k.pct, count: k.stillDo, tip: { lines: [`${num(k.stillDo)} of ${num(k.aware)} people`] } }))} />
      </ChartCard>
      <ChartCard title="Single biggest reason for accidents" sub="Each person picked one" table={{ head: ['Reason', 'People', '%'], rows: byCount(s.q18.items).map(i => [i.label, i.count, pct(i.pct)]) }}>{people(byCount(s.q18.items).filter(i => i.count), color, 'Single biggest reason')}</ChartCard>
      <ChartCard title="Measures personnel want" sub={`Each person picked up to 3, ${s.q19.avgSelected.toFixed(1)} on average`} table={{ head: ['Measure', 'People', '%'], rows: s.q19.ranking.map(i => s.q19.items[i]).map(i => [i.label, i.count, pct(i.pct)]) }}>{people(s.q19.ranking.map(i => s.q19.items[i]).filter(i => i.count), color, 'Measures personnel want')}</ChartCard>
      <Themes title="What personnel wrote" sub={`${plural(s.q20.n, 'comment')}, grouped by theme`} themes={s.q20.themes} what="Comments" color={color} />
    </div>
  );
}
const TAG = { 'HIGH RISK': ['critical', 'report', 'High risk'], ELEVATED: ['warning', 'warning-amber', 'Elevated'], LOW: ['neutral', 'place', 'Low'] };
function RoadReports({ a }) {
  const color = MODULE_COLOR.road, critical = (a.severity.find(x => x.label === 'Critical') || { count: 0 }).count, r = a.adverseRisk;
  const split = [['severity', 'Severity'], ['vehicleType', 'Vehicle type'], ['category', 'Category'], ['weather', 'Weather'], ['road', 'Road']].map(([id, label]) => ({ id, label, items: id === 'severity' ? a.severity.map(i => ({ ...i, alert: i.label === 'Critical' })) : byCount(a[id]) }));
  return (
    <>
      <div className="stats"><Stat label="Accident reports" value={a.n} icon="report" /><Stat label="Critical" value={critical} sub={`${pct(a.injuryRate)} of all involved an injury`} icon="emergency" tone="critical" /><Stat label="People injured" value={a.casualties} icon="person" tone="warning" />{lastCritical(a.trend, 'critical')}</div>
      <div className="charts">
        <Picked title="Breakdown of reports" sub="Share of reports in each group" what="Reports" color={color} groups={split} />
        <Monthly t={a.trend} unit="accident" color={color} />
        <When t={a.temporal} unit="accident" color={color} />
        <ChartCard wide title="High-risk locations" sub={`${plural(a.distinctLocations, 'location')}, most reports first${a.distinctLocations >= 3 ? `. The top ${a.concentration.topLocations} account for ${pct(a.concentration.shareOfIncidents)} of reports` : ''}`}
          note="High risk: 3 or more reports, 2 or more with a critical one, or far more reports than other places. Elevated: 2 reports, or 1 critical report.">
          <DataTable head={['Location', 'Risk', 'Reports', 'Critical', 'Latest']} rows={a.hotspots.map(h => [h.location, <Badge key="t" tone={(TAG[h.tag] || TAG.LOW)[0]} icon={(TAG[h.tag] || TAG.LOW)[1]}>{(TAG[h.tag] || TAG.LOW)[2]}</Badge>, h.count, h.critical, day(h.latest)])} />
        </ChartCard>
        {r.nAdverse && r.nClear ? (
          <ChartCard title="Weather, road surface and injury" sub="Share of accidents that caused an injury" table={{ head: ['Conditions', 'Accidents', 'With injury', '%'], rows: [['Bad weather or road', r.nAdverse, r.a, pct(r.riskExposed)], ['Clear and good', r.nClear, r.c, pct(r.riskUnexposed)]] }}>
            <Bars color={color} label="Injury by conditions" items={[{ key: 'bad', label: 'Rain, fog, dust or a bad road', value: r.riskExposed, count: r.a, tip: { lines: [`${num(r.a)} of ${num(r.nAdverse)} accidents`] } }, { key: 'good', label: 'Clear weather, good road', value: r.riskUnexposed, count: r.c, tip: { lines: [`${num(r.c)} of ${num(r.nClear)} accidents`] } }]} />
          </ChartCard>
        ) : null}
        <Themes title="What witnesses describe" sub="Accident descriptions, grouped by theme" themes={a.themes} what="Reports" color={color} />
      </div>
      <Reporting r={a.reporting} />
    </>
  );
}

// ---------- mental health and inadvertent firing (drawn from their schemas) ----------
function ScoreCard({ ix, def, module }) {
  const cut = def ? def.bands.map(b => b.max) : [], range = i => (!cut.length ? '' : i === 0 ? `under ${cut[0]}` : i === ix.bands.length - 1 ? `${cut[i - 1]} and above` : `${cut[i - 1]} to under ${cut[i]}`);
  return (
    <ChartCard title={ix.label} sub={`0 to 100, higher means ${ix.higherMeans}. ${plural(ix.n, 'respondent')}`} note={`Each respondent's answers to ${def ? def.items.length + ' questions' : 'the questions'} behind this score, scaled from 0 to 100.`}
      table={{ head: ['Band', 'People', '%'], rows: ix.bands.map((b, i) => [`${b.label} (${range(i)})`, b.count, pct(b.pct)]) }}>
      <div className="scores"><div><span>Average</span><strong>{score(ix.mean)}</strong><small>of 100, {(ix.bands[ix.band] || ix.bands[0]).label.toLowerCase()}</small></div></div>
      <Bands label={ix.label} colors={RAMP[module]} parts={ix.bands.map((b, i) => ({ label: b.label, range: range(i), count: b.count }))} />
    </ChartCard>
  );
}
function ModuleSurvey({ s, schema, module }) {
  const color = MODULE_COLOR[module], first = schema.analytics.demographics.filter(k => s.categorical[k]), rest = Object.keys(s.categorical).filter(k => !first.includes(k));
  const groups = keys => keys.map(id => ({ id, label: s.categorical[id].label, items: s.categorical[id].items }));
  return (
    <div className="charts">
      <Picked title="Who responded" sub={plural(s.n, 'response')} what="People" color={color} groups={groups(first)} />
      {s.groups.map(g => {
        const labels = schema.scales[g.scale].points.map(p => p.label), items = g.order.map((id, k) => ({ i: s.likert[id], k })).sort((x, y) => y.i.concern - x.i.concern || x.k - y.k).map(x => x.i);
        return (
          <ChartCard key={g.id} title={g.label} sub="Share of respondents at the worrying end" note={`Counted as worrying: ${g.concernLabel || 'the two answers at the worrying end'}. For positively worded statements, the two answers at the other end count instead.`}
            table={{ head: ['Statement', 'Worrying', ...labels], rows: items.map(i => [i.short, pct(i.concern), ...i.dist]) }}>
            <Bars color={color} label={g.label} items={items.map(i => ({ key: i.id, label: i.concernShort, value: i.concern, tip: { label: i.label, ...answered(i.dist, labels) } }))} />
          </ChartCard>
        );
      })}
      <Picked title="Other answers" sub="Share of respondents choosing each answer" what="People" color={color} groups={groups(rest)} />
      {Object.entries(s.multi).map(([k, m]) => <ChartCard key={k} title={m.label} sub={`${plural(m.n, 'respondent')}, up to ${m.maxSelect} choices each`} table={{ head: ['Option', 'People', '%'], rows: byCount(m.items).map(i => [i.label, i.count, pct(i.pct)]) }}>{people(byCount(m.items).filter(i => i.count), color, m.label)}</ChartCard>)}
      {Object.entries(s.text).map(([k, t]) => <Themes key={k} title="Themes in written comments" sub={`${plural(t.n, 'comment')}, grouped by theme. The comments themselves are not shown`} themes={t.themes} what="Comments" color={color} />)}
    </div>
  );
}
function ModuleReports({ a, module }) {
  const color = MODULE_COLOR[module], r = a.risk, alarming = ['Serious injury', 'Fatal'];
  const split = [{ id: 'severity', label: 'Outcome', items: a.severity.map(i => ({ ...i, alert: alarming.includes(i.label) })) }].concat(a.breakdowns.map(b => ({ id: b.field, label: b.label, items: byCount(b.items) })));
  return (
    <>
      <div className="stats"><Stat label="Incident reports" value={a.n} icon="report" /><Stat label="Serious or fatal" value={a.critical} sub={`${pct(a.injuryRate)} of all caused an injury`} icon="emergency" tone="critical" /><Stat label="People injured" value={a.casualties} sub={`${plural(a.rounds, 'round')} fired`} icon="person" tone="warning" />{lastCritical(a.trend, 'serious')}</div>
      <div className="charts">
        <Picked title="Breakdown of reports" sub="Share of reports in each group" what="Reports" color={color} groups={split} />
        <Monthly t={a.trend} unit="incident" color={color} />
        <When t={a.temporal} unit="incident" color={color} />
        {r ? (
          <ChartCard title="Clearing drill and injury" sub="Share of incidents that caused an injury. Incidents marked Unknown are left out" table={{ head: ['Clearing drill', 'Incidents', 'With injury', '%'], rows: [['When ' + r.label, r.nExposed, r.a, pct(r.riskExposed)], ['Otherwise', r.nUnexposed, r.c, pct(r.riskUnexposed)]] }}>
            <Bars color={color} label="Clearing drill and injury" items={[{ key: 'x', label: 'When ' + r.label, value: r.riskExposed, count: r.a, tip: { lines: [`${num(r.a)} of ${num(r.nExposed)} incidents`] } }, { key: 'u', label: 'Otherwise', value: r.riskUnexposed, count: r.c, tip: { lines: [`${num(r.c)} of ${num(r.nUnexposed)} incidents`] } }]} />
            <p className="muted">{r.p < 0.05 ? 'This difference is unlikely to be chance.' : 'There are not enough reports yet to be sure of this difference.'}</p>
          </ChartCard>
        ) : null}
        <Themes title="What reports describe" sub="Incident descriptions, grouped by theme" themes={a.themes} what="Reports" color={color} />
      </div>
      <Reporting r={a.reporting} />
    </>
  );
}

// ---------- the page ----------
function Overview({ out, module, schema, go }) {
  const s = out.survey, a = out.accident || out.incident, road = module === 'road', shown = s.n && !s.suppressed;
  const indices = !road && shown ? (s.indices || []).filter(ix => ix.n && ix.bands) : [];
  return (
    <>
      <div className="stats">
        <Stat label="Survey responses" value={s.n || 0} icon="fact-check" sub={module === 'mental' ? `${num(out.received)} received` : undefined} />
        {a ? <Stat label={road ? 'Accident reports' : 'Incident reports'} value={a.n || 0} icon="report" tone="critical" /> : null}
        {a && a.n ? <Stat label={road ? 'Critical' : 'Serious or fatal'} value={road ? (a.severity.find(x => x.label === 'Critical') || { count: 0 }).count : a.critical} sub={`${pct(a.injuryRate)} involved an injury`} icon="emergency" tone="critical" /> : null}
      </div>
      {road && shown && s.riskIndex.n ? <div className="charts"><RoadRisk ri={s.riskIndex} /><Card><CardHead title="More in detail" /><div className="choices"><div><div><strong>Survey</strong><p>Who took part, habits, causes and wishes</p></div><Button kind="secondary" icon="assignment" onClick={() => go('survey')}>Open</Button></div>{a && a.n ? <div><div><strong>Accident reports</strong><p>Places, times, weather and severity</p></div><Button kind="secondary" icon="report" onClick={() => go('reports')}>Open</Button></div> : null}</div></Card></div> : null}
      {indices.length ? <div className="charts">{indices.map(ix => <ScoreCard key={ix.id} ix={ix} def={(schema.analytics.indices || []).find(d => d.id === ix.id)} module={module} />)}</div> : null}
      <Findings insights={present(out, module).insights} />
    </>
  );
}
function mentalNotYet(out) {
  const got = out.received - (out.survey.n || 0), batch = out.publishBatch;
  return `They are published after every ${batch} responses, so that nobody's answers can be singled out.` + (got > 0 && got < batch ? ` ${got} received so far, ${batch - got} more needed.` : '');
}

export default function Statistics({ module = 'road' }) {
  const { can, poll } = useSession(), known = !!MODULES[module];
  const meta = useLoad(() => get('/stats/schemas'), []);
  const [f, setF] = usePageState({ part: 'overview', rank: 'all', command: 'all', group: 'all', days: 0 });
  const filter = module === 'road' ? { rank: f.rank, command: f.command, days: f.days } : module === 'firing' ? { group: f.group, days: f.days } : {};
  const { data: out, error, loading, reload } = useLoad(() => (known ? get('/stats/' + module, filter) : Promise.reject(new Error('There are no statistics at this address.'))), [module, f.rank, f.command, f.group, f.days]);
  usePolling(reload, poll);
  const F = meta.data && meta.data.filters, s = out && out.survey, a = out && (out.accident || out.incident), schema = meta.data && meta.data.schemas[module];
  const active = module !== 'mental' && (f.days || (module === 'road' ? f.rank !== 'all' || f.command !== 'all' : f.group !== 'all'));
  const parts = (
    <Segmented label="Show" value={f.part} onChange={part => setF({ part })} options={[{ value: 'overview', label: 'Overview', icon: 'dashboard' }, { value: 'survey', label: 'Survey', icon: 'assignment' }]
      .concat(module === 'mental' ? [] : [{ value: 'reports', label: module === 'road' ? 'Accident reports' : 'Incident reports', icon: 'report' }])} />
  );
  let body = null;
  if (out && schema) {
    if (f.part === 'reports' && a) body = a.n ? (module === 'road' ? <RoadReports a={present(out, 'road').accident} /> : <ModuleReports a={a} module={module} />) : <Empty icon="report" title={f.days ? 'No reports in this period.' : 'No reports yet.'} />;
    else if (!s.n && module === 'mental') body = <><Empty icon="lock" title="No figures yet">{mentalNotYet(out)}</Empty></>;
    else if (s.suppressed) body = <><Empty icon="lock" title={`Results are hidden until at least ${s.minCell} responses ${active ? 'match these filters' : 'are in'}.`}>Currently {s.n}. This protects the anonymity of the people who answered.</Empty>{f.part === 'overview' ? <Findings insights={present(out, module).insights} /> : null}</>;
    else if (f.part === 'survey') body = !s.n ? <Empty icon="assignment" title={active ? 'No survey responses match these filters.' : 'No survey responses yet.'} /> : module === 'road' ? <RoadSurvey s={s} /> : <ModuleSurvey s={s} schema={schema} module={module} />;
    else body = <Overview out={out} module={module} schema={schema} go={part => setF({ part })} />;
  }
  return (
    <>
      <PageHead title="Statistics" sub="Computed by the statistics engine from everything the app has uploaded">
        {out ? <span className="as-of">As of {time(out.generatedAt)}</span> : null}
        <Button kind="secondary" icon="refresh" busy={loading} onClick={reload}>Refresh</Button>
        {can('stats.export') && known ? <ExportButton path={`/stats/${module}/export`} params={filter} formats={['xlsx', 'csv', 'json']} /> : null}
      </PageHead>
      <nav className="tabs" aria-label="Modules">{Object.entries(MODULES).map(([id, [title, icon]]) => <Link key={id} to={'/statistics/' + id} aria-current={id === module ? 'page' : undefined}><Icon name={icon} size={20} />{title}</Link>)}</nav>
      {module === 'mental' ? <Notice icon="verified-user" tone="positive">All responses, all time. The figures change only after every {out && out.publishBatch ? out.publishBatch : 5} new responses and there are no filters, so nobody can be identified. Single answers are not shown to anybody.</Notice> : null}
      {module === 'mental' ? parts : known ? (
        <div className="filters">
          {parts}
          <SelectField label="Period" value={String(f.days)} onChange={v => setF({ days: Number(v) })} options={(F ? F.days : [0]).map(d => ({ value: String(d), label: d ? `Last ${d} days` : 'All time' }))} />
          {module === 'road' && F ? <><SelectField label="Rank" value={f.rank} onChange={rank => setF({ rank })} options={F.ranks.map(r => ({ value: r, label: r === 'all' ? 'All ranks' : r }))} /><SelectField label="Command" value={f.command} onChange={c => setF({ command: c })} options={F.commands.map(c => ({ value: c, label: c === 'all' ? 'All commands' : command(c) }))} /></> : null}
          {module === 'firing' && F ? <SelectField label="Rank" value={f.group} onChange={group => setF({ group })} options={F.groups.firing.map(g => ({ value: g, label: g === 'all' ? 'All ranks' : g }))} /> : null}
          {active ? <Button kind="quiet" icon="close" onClick={() => setF({ rank: 'all', command: 'all', group: 'all', days: 0 })}>Clear filters</Button> : null}
        </div>
      ) : null}
      {active && f.part !== 'survey' ? <p className="muted">{module === 'road' ? 'Rank and command apply to the survey only' : 'The rank applies to the survey only'}; the period applies to the survey and the reports.</p> : null}
      {error ? <ErrorBox error={error} onRetry={known ? reload : undefined} /> : null}
      {meta.error ? <ErrorBox error={meta.error} onRetry={meta.reload} /> : null}
      {body ? <div className={`stack is-large ${loading ? 'is-busy' : ''}`} aria-busy={loading}>{body}</div> : error || meta.error ? null : <Loading rows={5} />}
    </>
  );
}
