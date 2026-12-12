import React, { useState, useRef, useEffect } from 'react';
import { ScrollView, View, Text, RefreshControl } from 'react-native';
import { useData } from '../store/DataContext';
import { COMMANDS } from '../store/AuthContext';
import { C, F, S, R, SEVERITY_COLOR, DIV } from '../theme';
import { plural } from '../display';
import { AppHeader, Card, Icon, Chip, Segmented, Sheet, KV, Badge, PressableScale, AnimatedNumber, PulseDot, SectionTitle } from '../components/ui';
import { RankedBars, BandBar, Dumbbell, Columns, DataTable } from '../charts';
import InsightCard from '../components/InsightCard';
import { plainInsights } from '../plain';
import { fx, pc } from '../engine/insights';
import { PERIODS, DOW } from '../engine/accident';
import { PAIRS } from '../engine/survey';

const CONTRIB = ['Not a cause', 'Minor', 'Moderate', 'Major', 'Very major'];
const FREQ = ['Always', 'Most', 'Sometimes', 'Rarely', 'Never'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const PERIOD_LABELS = PERIODS.map(p => p.replace(' (', '\n').replace(')', '').replace('-', '–'));
export const hh = h => String(h).padStart(2, '0') + ':00';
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
      <Text style={[F.labelSm, { color: C.white }]}>{online ? 'Live' : sync.status === 'syncing' ? 'Sync…' : 'Offline'}</Text>
    </View>
  );
}

// every finding, once, in plain language and most important first; `hide` drops findings a card above already shows
export function Findings({ list, hide, first = 6 }) {
  const [all, setAll] = useState(false);
  const L = plainInsights(list).filter(i => !(hide && hide(i.id))).sort((x, y) => y.priority - x.priority || (x.id < y.id ? -1 : 1));
  if (!L.length) return null;
  const shown = all ? L : L.slice(0, first);
  return (
    <View style={{ gap: S.md }}>
      <SectionTitle title="What the data says" sub="Most important first" />
      {shown.map(i => <InsightCard key={i.id} ins={i} />)}
      {L.length > first ? <MoreButton all={all} onPress={() => setAll(!all)} label={`Show all ${L.length} findings`} /> : null}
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
  const s = ins.survey, a = ins.accident, ri = s && s.n ? s.riskIndex : null;
  const L = ins.insights;
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Survey responses" value={s.n || 0} icon="fact-check" onPress={() => setTab('survey')} />
        <Kpi label="Accident reports" value={a.n || 0} icon="report" color={C.alert} onPress={() => setTab('accident')} />
      </View>
      {ri && ri.n ? <RiskCard ri={ri} /> : null}
      <Findings list={L.cross.concat(L.survey, L.accident)} hide={id => ri && ri.n && id === 's-risk'} />
    </View>
  );
}

function RiskCard({ ri }) {
  const seg = ri.segments, n = ri.n;
  return (
    <ChartCard title="Personal risk outside campus" sub={`Risk score of ${n} respondent${n === 1 ? '' : 's'} · 0 = always safe, 100 = always unsafe`}
      note="Each person's answers on helmet, pillion protection, phone use, alcohol and driving tired, scored from 0 (always safe) to 100 (always unsafe). Low: under 25. Moderate: 25 to under 50. High: 50 and above."
      table={{ head: ['Band', 'People', '%'], rows: [['Low (under 25)', seg.low, pc(seg.low / n)], ['Moderate (25 to under 50)', seg.moderate, pc(seg.moderate / n)], ['High (50 and above)', seg.high, pc(seg.high / n)]] }}>
      <View style={{ flexDirection: 'row', gap: S.md }}>
        <ScoreTile label="Outside campus" value={ri.mean} strong />
        <ScoreTile label="Inside campus" value={ri.insideMean} />
      </View>
      <BandBar bands={[{ label: 'Low', count: seg.low, tone: 'positive' }, { label: 'Moderate', count: seg.moderate, tone: 'warning' }, { label: 'High', count: seg.high, tone: 'critical' }]} />
    </ChartCard>
  );
}
// a 0-100 score to one decimal, rounded down: rounding up could put a Moderate 49.96 on the High side of the 50 cut-off
export const score = v => (v === null || v === undefined || !isFinite(v) ? '–' : (Math.floor(v * 10 + 1e-9) / 10).toFixed(1));

export function ScoreTile({ label, value, strong, suffix = '/100' }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.white, borderRadius: R.md, padding: S.md, borderWidth: 1, borderColor: C.outlineVariant }}>
      <Text style={[F.labelSm, { textTransform: 'uppercase' }]}>{label}</Text>
      <Text style={[F.metric, !strong && { color: C.textMuted }]}>{score(value)}<Text style={[F.label, { fontFamily: undefined }]}> {suffix}</Text></Text>
    </View>
  );
}

// ======================= SURVEY =======================
const DEMO = { q2: 'Vehicle', q3: 'Age', q5: 'Experience', q4: 'Gender', command: 'Command', q1: 'Licence', rankGroup: 'Rank group' };

function SurveyTab({ s, open, filtered }) {
  const [demo, setDemo] = useState('q2');
  if (!s || !s.n) return <Empty text={filtered ? 'No survey responses match these filters.' : 'No survey responses yet.'} />;
  const D = s.demographics[demo];
  const q6 = s.q6.order.map(i => s.q6.items[i]).sort((x, y) => y.t2b - x.t2b);
  const q17 = s.q17.order.map(i => s.q17.items[i]).sort((x, y) => y.t2b - x.t2b);
  const q18 = byCount(s.q18.items).filter(i => i.count > 0);
  const q19 = s.q19.ranking.map(i => s.q19.items[i]).filter(i => i.count > 0);

  // drill-in: the full answers to one statement and two plain numbers
  const openItem = (it, list, labels, kind, shareLabel) => open({
    title: it.label, subtitle: `${kind} · ${list.indexOf(it) + 1} of ${list.length}`,
    body: (
      <View style={{ gap: S.md }}>
        {/* warm colours on the end the percentage counts (the top two answers), cool on the other */}
        <Columns values={it.dist} labels={labels} height={120} colorFor={(v, i) => DIV[4 - i]} unit="answers" />
        <View>
          <KV k={shareLabel} v={pc(it.t2b)} mono />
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
        table={{ head: ['Behaviour', 'Major cause', 'People'], rows: q6.map(i => [i.label, pc(i.t2b), String(i.dist.reduce((x, y) => x + y, 0))]) }}>
        <RankedBars items={q6.map(i => ({ key: i.id, label: i.short, value: i.t2b, raw: i }))} onPress={it => openItem(it.raw, q6, CONTRIB, 'Behaviour', 'Major or very major cause')} limit={8} />
      </ChartCard>

      <ChartCard title="Safe habits inside and outside campus" sub="Share who follow each safe habit · tap a row for all answers"
        note="Safe means 'Always' or 'Most of the time' for helmet, seat belt and pillion protection; 'Rarely' or 'Never' for phone use and driving tired; and only 'Never' for drinking and driving."
        table={{ head: ['Habit', 'Inside', 'Outside'], rows: s.campusGap.map(g => [g.label, pc(g.complianceIn), pc(g.complianceOut)]) }}>
        <Dumbbell rows={s.campusGap.map(g => ({ label: g.label, a: g.complianceIn, b: g.complianceOut, raw: g }))} onPress={r => {
          const g = r.raw;
          // unsafe answers warm, safe answers cool: 'Always' is safe for helmets, 'Never' is safe for phone use
          const safeLow = !!(PAIRS.find(p => p.key === g.key) || {}).safeLow;
          const tone = (v, i) => (safeLow ? DIV[4 - i] : DIV[i]);
          open({
            title: g.label, subtitle: `${plural(g.n, 'person', 'people')} answered both`,
            body: (
              <View style={{ gap: S.md }}>
                <Text style={F.labelLg}>Inside campus</Text>
                <Columns values={g.distIn} labels={FREQ} height={90} colorFor={tone} unit="answers" />
                <Text style={F.labelLg}>Outside campus</Text>
                <Columns values={g.distOut} labels={FREQ} height={90} colorFor={tone} unit="answers" />
                <View>
                  <KV k="Safe inside campus" v={pc(g.complianceIn)} mono />
                  <KV k="Safe outside campus" v={pc(g.complianceOut)} mono />
                  <KV k="Safe inside but not outside" v={plural(g.mcnemar.lostOutside, 'person', 'people')} mono />
                  <KV k="Safe outside but not inside" v={plural(g.mcnemar.gainedOutside, 'person', 'people')} mono />
                </View>
              </View>),
          });
        }} />
      </ChartCard>

      <ChartCard title="Knowing but still doing" sub="Of those who call a behaviour a major cause, the share who still do it outside campus"
        table={{ head: ['Behaviour', 'Call it major', 'Still do it', '%'], rows: s.knowingDoing.map(k => [k.label, k.aware, k.stillDo, pc(k.pct)]) }}>
        <RankedBars items={s.knowingDoing.slice().sort((x, y) => y.pct - x.pct).map(k => ({ key: k.key, label: k.label, value: k.pct, sub: `${k.stillDo} of ${k.aware}` }))} />
      </ChartCard>

      <ChartCard title="Road conditions outside campus" sub="Share saying each adds to accidents always or most of the time · tap for all answers"
        table={{ head: ['Condition', 'Always or most', 'People'], rows: q17.map(i => [i.label, pc(i.t2b), String(i.dist.reduce((x, y) => x + y, 0))]) }}>
        <RankedBars items={q17.map(i => ({ key: i.id, label: i.short, value: i.t2b, raw: i }))} onPress={it => openItem(it.raw, q17, FREQ.map((f, i) => FREQ[4 - i]), 'Road condition', 'Always or most of the time')} limit={8} />
      </ChartCard>

      <ChartCard title="Single biggest reason for accidents" sub="Each person picked one"
        table={{ head: ['Reason', 'People', '%'], rows: byCount(s.q18.items).map(i => [i.label, i.count, pc(i.pct)]) }}>
        <RankedBars items={q18.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count) }))} />
        {s.q18.otherTexts.length ? <Text style={F.body}>"Other" answers: {s.q18.otherTexts.join(' · ')}</Text> : null}
      </ChartCard>

      <ChartCard title="Measures personnel want" sub={`Each person picked up to 3 · ${fx(s.q19.avgSelected, 1)} on average`}
        table={{ head: ['Measure', 'People', '%'], rows: s.q19.ranking.map(i => [s.q19.items[i].label, s.q19.items[i].count, pc(s.q19.items[i].pct)]) }}>
        <RankedBars items={q19.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count) }))} limit={8} />
      </ChartCard>

      {s.q20 && s.q20.themes.length ? (
        <ChartCard title="What personnel wrote" sub={`${s.q20.n} comment${s.q20.n === 1 ? '' : 's'}, grouped by theme`}
          table={{ head: ['Theme', 'Comments', '%'], rows: s.q20.themes.map(t => [t.theme, t.count, pc(t.pct)]) }}>
          <RankedBars items={s.q20.themes.slice(0, 8).map(t => ({ key: t.theme, label: t.theme, value: t.pct, sub: String(t.count) }))} />
          {s.q20.samples.slice(0, 3).map((t, i) => <Text key={i} style={[F.body, { fontStyle: 'italic' }]}>"{t}"</Text>)}
        </ChartCard>
      ) : null}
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
  const t = a.temporal, tr = a.trend, ar = a.adverseRisk;
  const peakDow = t.byDow.indexOf(Math.max(...t.byDow));
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Reported accidents" value={a.n} icon="report" color={C.alert} />
        <Kpi label="Critical" value={crit} icon="emergency" color={C.alert} sub={`${pc(a.injuryRate)} involved injury`} />
        <Kpi label="People injured" value={a.casualties} icon="personal-injury" color={C.warning} />
        <Kpi label="Days since last critical" value={tr.daysSinceLastCritical === null ? '–' : tr.daysSinceLastCritical} icon="timer" sub={tr.daysSinceLastCritical === null ? 'none recorded' : undefined} />
      </View>
      <ReportCta go={go} />

      <ChartCard title="Breakdown of reports" sub="Share of reports in each group"
        table={{ head: [SPLITS.find(x => x[0] === split)[1], 'Reports', '%'], rows: splitData.map(i => [i.label, i.count, pc(i.pct)]) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {SPLITS.map(([k, l]) => <Chip key={k} label={l} active={split === k} onPress={() => setSplit(k)} color={k === 'severity' ? C.alert : C.primary} />)}
        </ScrollView>
        <RankedBars key={split} items={splitData.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count), color: split === 'severity' ? SEVERITY_COLOR[i.label] : undefined }))} highlight={split === 'severity' ? -1 : 0} />
      </ChartCard>

      <ChartCard title="High-risk locations" sub={`${a.distinctLocations} location${a.distinctLocations === 1 ? '' : 's'}, most reports first · tap for details`}
        note="HIGH RISK: 3 or more reports, 2 or more with a critical one, or far more reports than other places. ELEVATED: 2 reports, or 1 critical report.">
        {a.distinctLocations >= 3 ? <Text style={[F.body, { color: C.text }]}>The top {a.concentration.topLocations} location{a.concentration.topLocations === 1 ? '' : 's'} account{a.concentration.topLocations === 1 ? 's' : ''} for <Text style={{ fontWeight: '700' }}>{pc(a.concentration.shareOfIncidents)}</Text> of reports.</Text> : null}
        {a.hotspots.map((h, i) => (
          <PressableScale key={h.key} scaleTo={0.98} accessibilityLabel={`${h.location}, ${plural(h.count, 'report')}, ${h.tag}`} onPress={() => open({
            title: h.location, subtitle: `${h.count} report${h.count === 1 ? '' : 's'} · ${h.tag}`,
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
          })} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, backgroundColor: C.white, borderRadius: R.md, padding: S.md, borderLeftWidth: 4, borderLeftColor: h.tag === 'HIGH RISK' ? C.alert : h.tag === 'ELEVATED' ? C.warning : C.outlineVariant }}>
            <Text style={[F.mono, { fontSize: 16, width: 22 }]}>{i + 1}</Text>
            <View style={{ flex: 1 }}>
              <Text style={F.labelLg} numberOfLines={1}>{h.location}</Text>
              <View style={{ height: 6, backgroundColor: C.surfaceDim, borderRadius: 3, marginTop: 4 }}><View style={{ width: (h.count / Math.max(1, ...a.hotspots.map(x => x.count))) * 100 + '%', height: 6, borderRadius: 3, backgroundColor: h.tag === 'HIGH RISK' ? C.alert : h.tag === 'ELEVATED' ? C.warning : C.outline }} /></View>
              <Text style={F.labelSm}>{h.count} report{h.count === 1 ? '' : 's'} · {h.critical} critical</Text>
            </View>
            <Badge text={h.tag} tone={h.tag === 'HIGH RISK' ? 'critical' : h.tag === 'ELEVATED' ? 'warning' : 'info'} icon={h.tag === 'LOW' ? 'place' : undefined} />
          </PressableScale>
        ))}
      </ChartCard>

      <ChartCard title="When accidents happen" sub={`Busiest 3 hours: ${hh(t.peakWindow.start)}–${hh(t.peakWindow.end)} · ${pc(t.peakWindow.share)} of accidents`}
        table={{ head: ['Time', 'Accidents'], rows: PERIODS.map((p, i) => [p, t.byPeriod[i]]).concat(DOW.map((d, i) => [d, t.byDow[i]])) }}>
        <Columns values={t.byPeriod} labels={PERIOD_LABELS} height={100} highlight={t.byPeriod.indexOf(Math.max(...t.byPeriod))} unit="accidents" />
        <Text style={F.labelLg}>Day of week</Text>
        <Columns values={t.byDow} labels={DOW} height={90} highlight={peakDow} unit="accidents" />
        <Text style={F.labelSm}>After dark (19:00–06:00): {pc(t.darkShare)} of accidents</Text>
      </ChartCard>

      <ChartCard title="Accidents per month" sub="Last 6 months"
        table={{ head: ['Month', 'Accidents'], rows: tr.months.map((m, i) => [m, tr.counts[i]]) }}>
        <Columns values={tr.counts} labels={tr.months.map(m => MONTHS[Number(m.slice(5)) - 1])} height={110} highlight={tr.counts.length - 1} unit="accidents" />
        <TrendBadges tr={tr} />
      </ChartCard>

      {ar.nAdverse >= 1 && ar.nClear >= 1 ? (
        <ChartCard title="Weather, road surface and injury" sub="Share of accidents that caused an injury"
          table={{ head: ['Conditions', 'Accidents', 'With injury', '%'], rows: [['Bad weather or road', ar.nAdverse, ar.a, pc(ar.riskExposed)], ['Clear and good', ar.nClear, ar.c, pc(ar.riskUnexposed)]] }}>
          <RankedBars items={[{ key: 'bad', label: 'Rain, fog, dust or a bad road', value: ar.riskExposed, sub: `${ar.a} of ${ar.nAdverse}` }, { key: 'good', label: 'Clear weather, good road', value: ar.riskUnexposed, sub: `${ar.c} of ${ar.nClear}` }]} highlight={-1} />
        </ChartCard>
      ) : null}

      {a.themes.length ? (
        <ChartCard title="What witnesses describe" sub="Accident descriptions, grouped by theme"
          table={{ head: ['Theme', 'Reports', '%'], rows: a.themes.map(th => [th.theme, th.count, pc(th.pct)]) }}>
          <RankedBars items={a.themes.slice(0, 6).map(th => ({ key: th.theme, label: th.theme, value: th.pct, sub: String(th.count) }))} />
          <Text style={F.labelSm}>{pc(a.reporting.anonymousPct)} reported anonymously · {pc(a.reporting.withPhotoPct)} with a photo{a.reporting.medianLagHours !== null && isFinite(a.reporting.medianLagHours) ? ` · reported after ${fx(a.reporting.medianLagHours, 1)} h (typical)` : ''}</Text>
        </ChartCard>
      ) : null}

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

export function TrendBadges({ tr }) {
  const up = tr.last30 > tr.prev30, same = tr.last30 === tr.prev30;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
      <Badge text={`${tr.last30} in the last 30 days`} tone={same ? 'info' : up ? 'warning' : 'positive'} icon={same ? 'trending-flat' : up ? 'trending-up' : 'trending-down'} />
      <Badge text={`${tr.prev30} in the 30 days before`} tone="info" icon="history" />
    </View>
  );
}

function ReportCta({ go }) {
  return (
    <Card style={{ backgroundColor: C.alertContainer, borderColor: '#FCA5A5', flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      <Icon name="add-alert" color={C.alert} />
      <Text style={[F.body, { flex: 1, color: C.onAlertContainer }]}>Witnessed an accident? File a report and these figures update straight away.</Text>
      <PressableScale onPress={() => go('report')} style={{ backgroundColor: C.alert, borderRadius: R.md, paddingHorizontal: S.md, paddingVertical: S.sm }}><Text style={[F.labelLg, { color: C.white }]}>Report</Text></PressableScale>
    </Card>
  );
}
