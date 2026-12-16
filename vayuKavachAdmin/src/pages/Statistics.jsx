// Statistics of the three modules, with the same sections and words as in the app. Every figure comes from the statistics
// engine through the server; this page only draws them. The engine only counts answers: how many people gave each
// answer, and how many reports, where and when. Mental health has no filters and no single answers, for anybody.
import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Button, Card, CardHead, Empty, ErrorBox, ExportButton, Loading, Notice, PageHead, Segmented, SelectField, Stat } from '../components/ui.jsx';
import { Bars, ChartCard, Columns, DataTable, InsideOutside, MODULE_COLOR } from '../components/charts.jsx';
import { get } from '../lib/api.js';
import { command, day, num, pct, plural, time } from '../lib/format.js';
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
// reports at the serious end of the severity scale: from `criticalFrom` in the module's schema
export const seriousCount = (severity, from) => severity.slice(from).reduce((x, i) => x + i.count, 0);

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
    <ChartCard wide title={`When ${unit}s happen`} sub={`Reports by hour of the day and by day of the week (Indian time)`}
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
    <Columns values={t.counts} labels={monthNames(t.months)} names={monthNames(t.months, true)} unit={unit} color={color} label={`${unit}s per month`} />
  </ChartCard>
);

// ---------- road safety ----------
const DEMO = [['q2', 'Vehicle'], ['q3', 'Age'], ['q5', 'Experience'], ['q4', 'Gender'], ['command', 'Command'], ['q1', 'Licence'], ['rankGroup', 'Rank group']];
function RoadSurvey({ s }) {
  const color = MODULE_COLOR.road, most = q => [...q.items].sort((x, y) => y.share - x.share), q6 = most(s.q6), q17 = most(s.q17);
  const statements = (list, labels, label) => <Bars color={color} label={label} items={list.map(i => ({ key: i.id, label: i.short, value: i.share, tip: { label: i.label, ...answered(i.dist, labels) } }))} />;
  const q19 = byCount(s.q19.items);
  return (
    <div className="charts">
      <Picked title="Who responded" sub={plural(s.n, 'response')} what="People" color={color} groups={DEMO.map(([id, label]) => ({ id, label, items: s.demographics[id].items }))} />
      <ChartCard title="Safe habits inside and outside campus" sub="Share of people who follow each safe habit"
        note="Safe means 'Always' or 'Most of the time' for helmet, seat belt and pillion protection; 'Rarely' or 'Never' for phone use and driving tired; and only 'Never' for drinking and driving."
        table={{ head: ['Habit', 'Answered both', 'Inside', 'Outside'], rows: s.habits.map(g => [g.label, g.n, pct(g.safeIn), pct(g.safeOut)]) }}>
        <InsideOutside label="Safe habits inside and outside campus" rows={s.habits.map(g => ({ key: g.key, label: g.label, inside: g.safeIn, outside: g.safeOut, tip: { lines: [`${plural(g.n, 'person', 'people')} answered both`] } }))} />
      </ChartCard>
      <ChartCard title="Behaviours seen as causes of accidents" sub="Share of people who call each a major or very major cause" table={{ head: ['Behaviour', 'Major cause', ...CONTRIB], rows: q6.map(i => [i.label, pct(i.share), ...i.dist]) }}>{statements(q6, CONTRIB, 'Behaviours seen as causes')}</ChartCard>
      <ChartCard title="Road conditions outside campus" sub="Share who say each adds to accidents always or most of the time" table={{ head: ['Condition', 'Always or most', ...FREQ], rows: q17.map(i => [i.label, pct(i.share), ...i.dist]) }}>{statements(q17, FREQ, 'Road conditions outside campus')}</ChartCard>
      <ChartCard title="Single biggest reason for accidents" sub="Each person picked one" table={{ head: ['Reason', 'People', '%'], rows: byCount(s.q18.items).map(i => [i.label, i.count, pct(i.pct)]) }}>{people(byCount(s.q18.items).filter(i => i.count), color, 'Single biggest reason')}</ChartCard>
      <ChartCard title="Measures personnel want" sub="Each person picked up to 3" table={{ head: ['Measure', 'People', '%'], rows: q19.map(i => [i.label, i.count, pct(i.pct)]) }}>{people(q19.filter(i => i.count), color, 'Measures personnel want')}</ChartCard>
    </div>
  );
}
function RoadReports({ a }) {
  const color = MODULE_COLOR.road, critical = (a.severity.find(x => x.label === 'Critical') || { count: 0 }).count;
  const split = [['severity', 'Severity'], ['vehicleType', 'Vehicle type'], ['category', 'Category'], ['weather', 'Weather'], ['road', 'Road']].map(([id, label]) => ({ id, label, items: id === 'severity' ? a.severity.map(i => ({ ...i, alert: i.label === 'Critical' })) : byCount(a[id]) }));
  return (
    <>
      <div className="stats"><Stat label="Accident reports" value={a.n} icon="report" /><Stat label="Critical" value={critical} icon="emergency" tone="critical" /><Stat label="People injured" value={a.casualties} icon="person" tone="warning" /></div>
      <div className="charts">
        <Picked title="Breakdown of reports" sub="Share of reports in each group" what="Reports" color={color} groups={split} />
        <Monthly t={a.byMonth} unit="accident" color={color} />
        <When t={a.temporal} unit="accident" color={color} />
        <ChartCard wide title="Locations" sub={`${plural(a.distinctLocations, 'location')}, most reports first`}>
          <DataTable head={['Location', 'Reports', 'Critical', 'Latest']} rows={a.locations.map(h => [h.location, h.count, h.critical, day(h.latest)])} />
        </ChartCard>
      </div>
    </>
  );
}

// ---------- mental health and inadvertent firing (drawn from their schemas) ----------
function ModuleSurvey({ s, schema, module }) {
  const color = MODULE_COLOR[module], first = schema.analytics.demographics.filter(k => s.categorical[k]), rest = Object.keys(s.categorical).filter(k => !first.includes(k));
  const groups = keys => keys.map(id => ({ id, label: s.categorical[id].label, items: s.categorical[id].items }));
  return (
    <div className="charts">
      <Picked title="Who responded" sub={plural(s.n, 'response')} what="People" color={color} groups={groups(first)} />
      {s.groups.map(g => {
        const labels = schema.scales[g.scale].points.map(p => p.label), items = g.items.map((id, k) => ({ i: s.likert[id], k })).sort((x, y) => y.i.concern - x.i.concern || x.k - y.k).map(x => x.i);
        return (
          <ChartCard key={g.id} title={g.label} sub="Share of respondents at the worrying end" note={`Counted as worrying: ${g.concernLabel || 'the two answers at the worrying end'}. For positively worded statements, the two answers at the other end count instead.`}
            table={{ head: ['Statement', 'Worrying', ...labels], rows: items.map(i => [i.short, pct(i.concern), ...i.dist]) }}>
            <Bars color={color} label={g.label} items={items.map(i => ({ key: i.id, label: i.concernShort, value: i.concern, tip: { label: i.label, ...answered(i.dist, labels) } }))} />
          </ChartCard>
        );
      })}
      <Picked title="Other answers" sub="Share of respondents choosing each answer" what="People" color={color} groups={groups(rest)} />
      {Object.entries(s.multi).map(([k, m]) => <ChartCard key={k} title={m.label} sub={`${plural(m.n, 'respondent')}, up to ${m.maxSelect} choices each`} table={{ head: ['Option', 'People', '%'], rows: byCount(m.items).map(i => [i.label, i.count, pct(i.pct)]) }}>{people(byCount(m.items).filter(i => i.count), color, m.label)}</ChartCard>)}
    </div>
  );
}
function ModuleReports({ a, module, schema }) {
  const color = MODULE_COLOR[module], from = schema.report.analytics.severity.criticalFrom;
  const split = [{ id: 'severity', label: 'Outcome', items: a.severity.map((i, k) => ({ ...i, alert: k >= from })) }].concat(a.breakdowns.map(b => ({ id: b.field, label: b.label, items: byCount(b.items) })));
  return (
    <>
      <div className="stats"><Stat label="Incident reports" value={a.n} icon="report" /><Stat label="Serious or fatal" value={seriousCount(a.severity, from)} icon="emergency" tone="critical" /><Stat label="People injured" value={a.casualties} sub={`${plural(a.rounds, 'round')} fired`} icon="person" tone="warning" /></div>
      <div className="charts">
        <Picked title="Breakdown of reports" sub="Share of reports in each group" what="Reports" color={color} groups={split} />
        <Monthly t={a.byMonth} unit="incident" color={color} />
        <When t={a.temporal} unit="incident" color={color} />
      </div>
    </>
  );
}

// ---------- the page ----------
function Overview({ out, module, schema, go, hidden }) {
  const s = out.survey, a = out.accident || out.incident, road = module === 'road';
  const serious = a && a.n ? (road ? (a.severity.find(x => x.label === 'Critical') || { count: 0 }).count : seriousCount(a.severity, schema.report.analytics.severity.criticalFrom)) : 0;
  return (
    <>
      <div className="stats">
        <Stat label="Survey responses" value={s.n || 0} icon="fact-check" sub={module === 'mental' ? `${num(out.received)} received` : undefined} />
        {a ? <Stat label={road ? 'Accident reports' : 'Incident reports'} value={a.n || 0} icon="report" tone="critical" /> : null}
        {a && a.n ? <Stat label={road ? 'Critical' : 'Serious or fatal'} value={serious} icon="emergency" tone="critical" /> : null}
      </div>
      {hidden ? <Notice icon="lock">{hidden}</Notice> : null}
      <Card>
        <CardHead title="More in detail" />
        <div className="choices">
          <div><div><strong>Survey</strong><p>{road ? 'Who took part, habits, causes and wishes' : 'Who took part and how they answered'}</p></div><Button kind="secondary" icon="assignment" onClick={() => go('survey')}>Open</Button></div>
          {a && a.n ? <div><div><strong>{road ? 'Accident reports' : 'Incident reports'}</strong><p>{road ? 'Places, times, weather and severity' : 'Outcome, weapon, activity and times'}</p></div><Button kind="secondary" icon="report" onClick={() => go('reports')}>Open</Button></div> : null}
        </div>
      </Card>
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
    if (f.part === 'reports' && a) body = a.n ? (module === 'road' ? <RoadReports a={a} /> : <ModuleReports a={a} module={module} schema={schema} />) : <Empty icon="report" title={f.days ? 'No reports in this period.' : 'No reports yet.'} />;
    else if (!s.n && module === 'mental') body = <><Empty icon="lock" title="No figures yet">{mentalNotYet(out)}</Empty></>;
    // too few survey responses: the survey figures are hidden, the overview still shows the reports
    else if (s.suppressed && f.part === 'survey') body = <Empty icon="lock" title={`Results are hidden until at least ${s.minCell} responses ${active ? 'match these filters' : 'are in'}.`}>Currently {s.n}. This protects the anonymity of the people who answered.</Empty>;
    else if (f.part === 'survey') body = !s.n ? <Empty icon="assignment" title={active ? 'No survey responses match these filters.' : 'No survey responses yet.'} /> : module === 'road' ? <RoadSurvey s={s} /> : <ModuleSurvey s={s} schema={schema} module={module} />;
    else body = <Overview out={out} module={module} schema={schema} go={part => setF({ part })} hidden={s.suppressed ? `Survey results are hidden until at least ${s.minCell} responses ${active ? 'match these filters' : 'are in'} (currently ${s.n}).` : null} />;
  }
  return (
    <>
      <PageHead title="Statistics" sub="Counts of the answers in everything the app has uploaded">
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
