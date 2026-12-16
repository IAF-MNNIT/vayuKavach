import React, { useState, useRef, useEffect } from 'react';
import { ScrollView, View, Text, RefreshControl } from 'react-native';
import { useData } from '../store/DataContext';
import { COMMANDS } from '../store/authCore';
import { C, F, S, R, SEVERITY_COLOR, DIV } from '../theme';
import { plural } from '../display';
import { AppHeader, Card, Icon, Chip, Segmented, Sheet, KV, PressableScale, AnimatedNumber, PulseDot, SectionTitle } from '../components/ui';
import { RankedBars, Dumbbell, Columns, DataTable } from '../charts';
import { pc } from '../display';
import { PERIODS, DOW } from '../engine/accident';

const CONTRIB = ['Not a cause', 'Minor', 'Moderate', 'Major', 'Very major'];
const FREQ = ['Always', 'Most', 'Sometimes', 'Rarely', 'Never'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const PERIOD_LABELS = PERIODS.map(p => p.replace(' (', '\n').replace(')', '').replace('-', '–'));
const byCount = list => list.slice().sort((x, y) => y.count - x.count);

// Card around every chart: a descriptive title, an optional plain note ("i") and a table view of the same numbers
export function ChartCard({ title, sub, note, table, children, right }) {
  const [mode, setMode] = useState('chart');
  return (
    <Card style={{ gap: S.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: S.sm }}>
        <View style={{ flex: 1 }}>
          <Text style={F.title}>{title}</Text>
          {sub ? <Text style={[F.label, { fontWeight: '400' }]}>{sub}</Text> : null}
        </View>
        {right}
        {note ? <PressableScale onPress={() => setMode(mode === 'note' ? 'chart' : 'note')} style={iconChip(mode === 'note')} accessibilityLabel="About this chart"><Icon name="info-outline" size={16} color={mode === 'note' ? C.white : C.primary} /></PressableScale> : null}
        {table ? <PressableScale onPress={() => setMode(mode === 'table' ? 'chart' : 'table')} style={iconChip(mode === 'table')} accessibilityLabel="Table view"><Icon name="table-chart" size={16} color={mode === 'table' ? C.white : C.primary} /></PressableScale> : null}
      </View>
      {mode === 'note' ? <View style={{ backgroundColor: C.white, borderRadius: R.md, padding: S.md }}><Text style={[F.body, { color: C.text }]}>{note}</Text></View> : null}
      {mode === 'table' && table ? <DataTable head={table.head} rows={table.rows} /> : children}
    </Card>
  );
}
const iconChip = on => ({ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.primary : C.white, borderWidth: 1, borderColor: C.outlineVariant });

export function Kpi({ label, value, icon, color = C.primary, decimals = 0, sub, onPress }) {
  return (
    <Card onPress={onPress} style={{ width: '100%', minWidth: 140, flexGrow: 1, flexBasis: '45%', gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}><Text style={[F.labelSm, { textTransform: 'uppercase', flex: 1 }]}>{label}</Text><Icon name={icon} size={18} color={color} /></View>
      {typeof value === 'number' ? <AnimatedNumber value={value} decimals={decimals} style={F.metric} /> : <Text style={F.metric}>{value}</Text>}
      {sub ? <Text style={F.labelSm}>{sub}</Text> : null}
    </Card>
  );
}

// connection state in the header, the same pill as on the module dashboards
export function LivePill({ sync }) {
  const online = sync.status === 'online';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S.sm, height: 28, borderRadius: R.full, backgroundColor: C.primary, borderWidth: 1, borderColor: 'rgba(56,189,248,0.4)' }}>
      {online ? <PulseDot size={5} /> : <Icon name={sync.status === 'syncing' ? 'sync' : 'cloud-off'} size={14} color={sync.status === 'syncing' ? C.sky : '#FCD34D'} />}
      <Text style={[F.labelSm, { color: C.white }]}>{online ? 'Online' : sync.status === 'syncing' ? 'Sync…' : 'Offline'}</Text>
    </View>
  );
}

export function MoreButton({ all, onPress, label }) {
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} accessibilityLabel={all ? 'Show fewer' : label} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, backgroundColor: C.white }}>
      <Text style={[F.labelLg, { color: C.primary }]}>{all ? 'Show fewer' : label}</Text>
      <Icon name={all ? 'expand-less' : 'expand-more'} color={C.primary} />
    </PressableScale>
  );
}

export function Empty({ text }) { return <Card><Text style={F.body}>{text}</Text></Card>; }

export default function InsightsScreen({ go, params }) {
  const { insights, filters, setFilters, sync, doSync } = useData();
  const [tab, setTab] = useState(params && params.tab ? params.tab : 'overview');
  const [refreshing, setRefreshing] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [sheet, setSheet] = useState(null);
  const scroll = useRef(null);
  // a new tab starts at its top, not at the scroll position of the previous tab
  useEffect(() => { if (scroll.current) scroll.current.scrollTo({ y: 0, animated: false }); }, [tab]);
  const nf = (filters.rankGroup !== 'all' ? 1 : 0) + (filters.command !== 'all' ? 1 : 0) + (filters.days ? 1 : 0);
  const setF = p => setFilters(Object.assign({}, filters, p));

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Command-level analytics" title="Road Safety Data Insights" right={<LivePill sync={sync} />}>
        <View style={{ marginTop: S.md }}>
          <Segmented value={tab} onChange={setTab} options={[{ value: 'overview', label: 'Overview', icon: 'dashboard' }, { value: 'survey', label: 'Survey', icon: 'assignment' }, { value: 'accident', label: 'Accidents', icon: 'report' }]} accent={tab === 'accident' ? C.alert : C.primary} />
        </View>
      </AppHeader>

      <ScrollView ref={scroll} contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 48 }} stickyHeaderIndices={[0]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await doSync({ announce: true }); setRefreshing(false); }} />}>
        <View style={{ backgroundColor: C.white, paddingBottom: S.sm }}>
          <PressableScale onPress={() => setShowFilters(!showFilters)} scaleTo={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: S.md, borderRadius: R.lg, backgroundColor: C.card, borderWidth: 1, borderColor: C.outlineVariant }}>
            <Icon name="filter-list" color={C.primary} />
            <Text style={[F.labelLg, { flex: 1 }]}>Filters{nf ? ` · ${nf} active` : ''}</Text>
            <Icon name={showFilters ? 'expand-less' : 'expand-more'} color={C.outline} />
          </PressableScale>
          {showFilters ? (
            <View style={{ gap: S.sm, paddingTop: S.sm }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
                {['all', 'Officers', 'Airmen'].map(v => <Chip key={v} label={v === 'all' ? 'All ranks' : v} active={filters.rankGroup === v} onPress={() => setF({ rankGroup: v })} />)}
                <View style={{ width: 1, backgroundColor: C.outlineVariant }} />
                {[0, 90, 30].map(v => <Chip key={v} label={v ? `Last ${v} days` : 'All time'} active={filters.days === v} onPress={() => setF({ days: v })} icon="event" />)}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
                {['all'].concat(COMMANDS).map(v => <Chip key={v} label={v === 'all' ? 'All commands' : v} active={filters.command === v} onPress={() => setF({ command: v })} color={C.navy} />)}
              </ScrollView>
              <Text style={F.labelSm}>Rank and command filters apply to the survey; the date filter applies to both.</Text>
            </View>
          ) : null}
        </View>
        {tab === 'overview' ? <Overview ins={insights} setTab={setTab} /> : null}
        {tab === 'survey' ? <SurveyTab s={insights.survey} open={setSheet} filtered={nf > 0} /> : null}
        {tab === 'accident' ? <AccidentTab a={insights.accident} open={setSheet} go={go} dated={!!filters.days} /> : null}
        {sync.message ? <Text style={[F.labelSm, { textAlign: 'center' }]}>{sync.message}</Text> : null}
      </ScrollView>
      <Sheet visible={!!sheet} onClose={() => setSheet(null)} title={sheet && sheet.title} subtitle={sheet && sheet.subtitle}>{sheet && sheet.body}</Sheet>
    </View>
  );
}

// ======================= OVERVIEW =======================
function Overview({ ins, setTab }) {
  const s = ins.survey, a = ins.accident;
  const crit = a.n ? (a.severity.find(x => x.label === 'Critical') || { count: 0 }).count : 0;
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Survey responses" value={s.n || 0} icon="fact-check" onPress={() => setTab('survey')} />
        <Kpi label="Accident reports" value={a.n || 0} icon="report" color={C.alert} onPress={() => setTab('accident')} />
        {a.n ? <Kpi label="Critical" value={crit} icon="emergency" color={C.alert} onPress={() => setTab('accident')} /> : null}
        {a.n ? <Kpi label="People injured" value={a.casualties} icon="personal-injury" color={C.warning} onPress={() => setTab('accident')} /> : null}
      </View>
      {s.n ? <Card onPress={() => setTab('survey')} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}><Icon name="assignment" color={C.primary} /><Text style={[F.body, { flex: 1, color: C.text }]}>See how people answered each question</Text><Icon name="chevron-right" color={C.outline} /></Card> : null}
      {a.n ? <Card onPress={() => setTab('accident')} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}><Icon name="report" color={C.alert} /><Text style={[F.body, { flex: 1, color: C.text }]}>See the accident reports by severity, place and time</Text><Icon name="chevron-right" color={C.outline} /></Card> : null}
    </View>
  );
}

// ======================= SURVEY =======================
const DEMO = { q2: 'Vehicle', q3: 'Age', q5: 'Experience', q4: 'Gender', command: 'Command', q1: 'Licence', rankGroup: 'Rank group' };

function SurveyTab({ s, open, filtered }) {
  const [demo, setDemo] = useState('q2');
  if (!s || !s.n) return <Empty text={filtered ? 'No survey responses match these filters.' : 'No survey responses yet.'} />;
  const D = s.demographics[demo];
  const q6 = s.q6.items.slice().sort((x, y) => y.share - x.share);
  const q17 = s.q17.items.slice().sort((x, y) => y.share - x.share);
  const q18 = byCount(s.q18.items).filter(i => i.count > 0);
  const q19 = byCount(s.q19.items).filter(i => i.count > 0);

  // drill-in: the full answers to one statement and two plain numbers
  // high: the share counts the last two answers (Q6), else the first two (Q17: always, most of the time)
  const openItem = (it, list, labels, kind, shareLabel, high = true) => open({
    title: it.label, subtitle: `${kind} · ${list.indexOf(it) + 1} of ${list.length}`,
    body: (
      <View style={{ gap: S.md }}>
        {/* warm colours on the two answers the percentage counts, cool on the other end */}
        <Columns values={it.dist} labels={labels} height={120} colorFor={(v, i) => (high ? DIV[4 - i] : DIV[i])} unit="answers" />
        <View>
          <KV k={shareLabel} v={pc(it.share)} mono />
          <KV k="Answers" v={String(it.dist.reduce((x, y) => x + y, 0))} mono />
        </View>
      </View>),
  });

  return (
    <View style={{ gap: S.lg }}>
      <ChartCard title="Who responded" sub={`${s.n} response${s.n === 1 ? '' : 's'}`}
        table={{ head: [DEMO[demo], 'People', '%'], rows: D.items.map(i => [i.label, i.count, pc(i.pct)]) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {Object.keys(DEMO).map(k => <Chip key={k} label={DEMO[k]} active={demo === k} onPress={() => setDemo(k)} />)}
        </ScrollView>
        <RankedBars key={demo} items={D.items.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count) }))} highlight={-1} />
      </ChartCard>

      <ChartCard title="Behaviours seen as causes of accidents" sub="Share rating each a major or very major cause · tap a bar for all answers"
        table={{ head: ['Behaviour', 'Major cause', 'People'], rows: q6.map(i => [i.label, pc(i.share), String(i.n)]) }}>
        <RankedBars items={q6.map(i => ({ key: i.id, label: i.short, value: i.share, raw: i }))} onPress={it => openItem(it.raw, q6, CONTRIB, 'Behaviour', 'Major or very major cause')} limit={8} />
      </ChartCard>

      <ChartCard title="Safe habits inside and outside campus" sub="Share who follow each safe habit · tap a row for all answers"
        note="Safe means 'Always' or 'Most of the time' for helmet, seat belt and pillion protection; 'Rarely' or 'Never' for phone use and driving tired; and only 'Never' for drinking and driving."
        table={{ head: ['Habit', 'Inside', 'Outside'], rows: s.habits.map(g => [g.label, pc(g.safeIn), pc(g.safeOut)]) }}>
        <Dumbbell rows={s.habits.map(g => ({ label: g.label, a: g.safeIn, b: g.safeOut, raw: g }))} onPress={r => {
          const g = r.raw;
          // unsafe answers warm, safe answers cool: 'Always' is safe for helmets, 'Never' is safe for phone use
          const tone = (v, i) => (g.safeLow ? DIV[4 - i] : DIV[i]);
          open({
            title: g.label, subtitle: `${plural(g.n, 'person', 'people')} answered both`,
            body: (
              <View style={{ gap: S.md }}>
                <Text style={F.labelLg}>Inside campus</Text>
                <Columns values={g.distIn} labels={FREQ} height={90} colorFor={tone} unit="answers" />
                <Text style={F.labelLg}>Outside campus</Text>
                <Columns values={g.distOut} labels={FREQ} height={90} colorFor={tone} unit="answers" />
                <View>
                  <KV k="Safe inside campus" v={pc(g.safeIn)} mono />
                  <KV k="Safe outside campus" v={pc(g.safeOut)} mono />
                </View>
              </View>),
          });
        }} />
      </ChartCard>

      <ChartCard title="Road conditions outside campus" sub="Share saying each adds to accidents always or most of the time · tap for all answers"
        table={{ head: ['Condition', 'Always or most', 'People'], rows: q17.map(i => [i.label, pc(i.share), String(i.n)]) }}>
        <RankedBars items={q17.map(i => ({ key: i.id, label: i.short, value: i.share, raw: i }))} onPress={it => openItem(it.raw, q17, FREQ, 'Road condition', 'Always or most of the time', false)} limit={8} />
      </ChartCard>

      <ChartCard title="Single biggest reason for accidents" sub="Each person picked one"
        table={{ head: ['Reason', 'People', '%'], rows: byCount(s.q18.items).map(i => [i.label, i.count, pc(i.pct)]) }}>
        <RankedBars items={q18.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count) }))} />
      </ChartCard>

      <ChartCard title="Measures personnel want" sub="Each person picked up to 3"
        table={{ head: ['Measure', 'People', '%'], rows: byCount(s.q19.items).map(i => [i.label, i.count, pc(i.pct)]) }}>
        <RankedBars items={q19.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count) }))} limit={8} />
      </ChartCard>

    </View>
  );
}

// ======================= ACCIDENTS =======================
const SPLITS = [['severity', 'Severity'], ['vehicleType', 'Vehicle type'], ['category', 'Category'], ['weather', 'Weather'], ['road', 'Road']];

function AccidentTab({ a, open, go, dated }) {
  const [split, setSplit] = useState('severity');
  const [expanded, setExpanded] = useState(null);
  const [allRecent, setAllRecent] = useState(false);
  if (!a || !a.n) return (
    <View style={{ gap: S.lg }}>
      <Empty text={dated ? 'No accident reports in this period.' : 'No accident reports yet.'} />
      <ReportCta go={go} />
    </View>
  );
  const crit = (a.severity.find(x => x.label === 'Critical') || { count: 0 }).count;
  const splitData = split === 'severity' ? a.severity : byCount(a[split]);
  const t = a.temporal, tr = a.byMonth;
  const peakDow = t.byDow.indexOf(Math.max(...t.byDow));
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Reported accidents" value={a.n} icon="report" color={C.alert} />
        <Kpi label="Critical" value={crit} icon="emergency" color={C.alert} />
        <Kpi label="People injured" value={a.casualties} icon="personal-injury" color={C.warning} />
      </View>
      <ReportCta go={go} />

      <ChartCard title="Breakdown of reports" sub="Share of reports in each group"
        table={{ head: [SPLITS.find(x => x[0] === split)[1], 'Reports', '%'], rows: splitData.map(i => [i.label, i.count, pc(i.pct)]) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {SPLITS.map(([k, l]) => <Chip key={k} label={l} active={split === k} onPress={() => setSplit(k)} color={k === 'severity' ? C.alert : C.primary} />)}
        </ScrollView>
        <RankedBars key={split} items={splitData.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count), color: split === 'severity' ? SEVERITY_COLOR[i.label] : undefined }))} highlight={split === 'severity' ? -1 : 0} />
      </ChartCard>

      <ChartCard title="Locations" sub={`${a.distinctLocations} location${a.distinctLocations === 1 ? '' : 's'}, most reports first · tap for details`}>
        {a.locations.map((h, i) => (
          <PressableScale key={h.key} scaleTo={0.98} accessibilityLabel={`${h.location}, ${plural(h.count, 'report')}, ${h.critical} critical`} onPress={() => open({
            title: h.location, subtitle: `${h.count} report${h.count === 1 ? '' : 's'}`,
            body: (
              <View style={{ gap: S.md }}>
                <View>
                  <KV k="Share of all reports" v={pc(h.share)} mono />
                  <KV k="Critical" v={String(h.critical)} mono />
                  <KV k="Most recent" v={new Date(h.latest).toLocaleDateString('en-IN')} mono />
                </View>
                <Text style={F.labelLg}>Accidents here</Text>
                {a.recent.filter(r => h.ids.indexOf(r.id) >= 0).map(r => <Text key={r.id} style={F.body}>• {new Date(r.incidentAt).toLocaleDateString('en-IN')}: {r.severity}. {r.description}</Text>)}
              </View>),
          })} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, backgroundColor: C.white, borderRadius: R.md, padding: S.md, borderLeftWidth: 4, borderLeftColor: h.critical ? C.alert : C.outlineVariant }}>
            <Text style={[F.mono, { fontSize: 16, width: 22 }]}>{i + 1}</Text>
            <View style={{ flex: 1 }}>
              <Text style={F.labelLg} numberOfLines={1}>{h.location}</Text>
              <View style={{ height: 6, backgroundColor: C.surfaceDim, borderRadius: 3, marginTop: 4 }}><View style={{ width: (h.count / Math.max(1, ...a.locations.map(x => x.count))) * 100 + '%', height: 6, borderRadius: 3, backgroundColor: h.critical ? C.alert : C.outline }} /></View>
              <Text style={F.labelSm}>{h.count} report{h.count === 1 ? '' : 's'} · {h.critical} critical</Text>
            </View>
          </PressableScale>
        ))}
      </ChartCard>

      <ChartCard title="When accidents happen" sub="Reports by part of the day and by day of the week (Indian time)"
        table={{ head: ['Time', 'Accidents'], rows: PERIODS.map((p, i) => [p, t.byPeriod[i]]).concat(DOW.map((d, i) => [d, t.byDow[i]])) }}>
        <Columns values={t.byPeriod} labels={PERIOD_LABELS} height={100} highlight={t.byPeriod.indexOf(Math.max(...t.byPeriod))} unit="accidents" />
        <Text style={F.labelLg}>Day of week</Text>
        <Columns values={t.byDow} labels={DOW} height={90} highlight={peakDow} unit="accidents" />
      </ChartCard>

      <ChartCard title="Accidents per month" sub="Last 6 months"
        table={{ head: ['Month', 'Accidents'], rows: tr.months.map((m, i) => [m, tr.counts[i]]) }}>
        <Columns values={tr.counts} labels={tr.months.map(m => MONTHS[Number(m.slice(5)) - 1])} height={110} highlight={tr.counts.length - 1} unit="accidents" />
      </ChartCard>

      <SectionTitle title="Recent witness reports" sub="Tap to read in full" />
      {a.recent.slice(0, allRecent ? undefined : RECENT).map(r => (
        <PressableScale key={r.id} scaleTo={0.98} onPress={() => setExpanded(expanded === r.id ? null : r.id)} style={{ borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, padding: S.md, gap: 6, backgroundColor: C.white }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: SEVERITY_COLOR[r.severity] }} />
            <Text style={[F.labelLg, { flex: 1 }]} numberOfLines={1}>{r.location}</Text>
            <Text style={[F.labelSm, { color: C.text }]}>{String(r.severity || '').toUpperCase()}</Text>
          </View>
          <Text style={F.label}>{new Date(r.incidentAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · {r.vehicleType} · {r.vehicleCategory || '–'} · {r.weather} · {r.roadCondition}</Text>
          <Text style={[F.body, { color: C.text }]} numberOfLines={expanded === r.id ? undefined : 2}>{r.description}</Text>
          <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'center' }}>
            <Icon name={r.anonymous ? 'visibility-off' : 'person'} size={14} color={C.outline} /><Text style={F.labelSm}>{r.reporter}</Text>
            {r.hasPhoto ? <><Icon name="photo" size={14} color={C.outline} /><Text style={F.labelSm}>Photo</Text></> : null}
            <Text style={[F.mono, { marginLeft: 'auto', color: C.outline, fontSize: 10 }]}>{r.id}</Text>
          </View>
        </PressableScale>
      ))}
      {a.recent.length > RECENT ? <MoreButton all={allRecent} onPress={() => setAllRecent(!allRecent)} label={`Show all ${a.recent.length} recent reports`} /> : null}
    </View>
  );
}
export const RECENT = 4;

function ReportCta({ go }) {
  return (
    <Card style={{ backgroundColor: C.alertContainer, borderColor: '#FCA5A5', flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      <Icon name="add-alert" color={C.alert} />
      <Text style={[F.body, { flex: 1, color: C.onAlertContainer }]}>Witnessed an accident? File a report and these figures update straight away.</Text>
      <PressableScale onPress={() => go('report')} style={{ backgroundColor: C.alert, borderRadius: R.md, paddingHorizontal: S.md, paddingVertical: S.sm }}><Text style={[F.labelLg, { color: C.white }]}>Report</Text></PressableScale>
    </Card>
  );
}
