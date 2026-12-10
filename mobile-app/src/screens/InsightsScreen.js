import React, { useState } from 'react';
import { ScrollView, View, Text, RefreshControl } from 'react-native';
import { useData } from '../store/DataContext';
import { C, F, S, R, CAT, SEVERITY_COLOR, DIV } from '../theme';
import { AppHeader, Card, Icon, Chip, Segmented, Sheet, KV, Badge, PressableScale, AnimatedNumber, PulseDot, SectionTitle } from '../components/ui';
import { Donut, RankedBars, LikertStack, Dumbbell, Columns, Gauge, BoxPlots, Heatmap, Clock24, StackedRows, DataTable } from '../charts';
import InsightCard from '../components/InsightCard';
import { fx, fp, pc, sig, eff, fmtClock } from '../engine/insights';
import { PERIODS, DOW } from '../engine/accident';

const CONTRIB = ['Not a cause', 'Minor', 'Moderate', 'Major', 'Very major'];
const FREQ = ['Always', 'Most', 'Sometimes', 'Rarely', 'Never'];

// Card wrapper: title, method note, and a table-view toggle for every chart
export function ChartCard({ title, sub, method, table, children, right }) {
  const [mode, setMode] = useState('chart');
  return (
    <Card style={{ gap: S.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: S.sm }}>
        <View style={{ flex: 1 }}>
          <Text style={F.title}>{title}</Text>
          {sub ? <Text style={[F.label, { fontWeight: '400' }]}>{sub}</Text> : null}
        </View>
        {right}
        {method ? <PressableScale onPress={() => setMode(mode === 'method' ? 'chart' : 'method')} style={iconChip(mode === 'method')} accessibilityLabel="Method"><Icon name="functions" size={16} color={mode === 'method' ? C.white : C.primary} /></PressableScale> : null}
        {table ? <PressableScale onPress={() => setMode(mode === 'table' ? 'chart' : 'table')} style={iconChip(mode === 'table')} accessibilityLabel="Table view"><Icon name="table-chart" size={16} color={mode === 'table' ? C.white : C.primary} /></PressableScale> : null}
      </View>
      {mode === 'method' ? <View style={{ backgroundColor: C.white, borderRadius: R.md, padding: S.md }}><Text style={[F.body, { color: C.text }]}>{method}</Text></View> : null}
      {mode === 'table' && table ? <DataTable head={table.head} rows={table.rows} /> : children}
    </Card>
  );
}
const iconChip = on => ({ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.primary : C.white, borderWidth: 1, borderColor: C.outlineVariant });

export default function InsightsScreen({ go, params }) {
  const { insights, filters, setFilters, sync, doSync, local } = useData();
  const [tab, setTab] = useState(params && params.tab ? params.tab : 'overview');
  const [refreshing, setRefreshing] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [sheet, setSheet] = useState(null);
  const nf = (filters.rankGroup !== 'all' ? 1 : 0) + (filters.command !== 'all' ? 1 : 0) + (filters.days ? 1 : 0);
  const setF = p => setFilters(Object.assign({}, filters, p));
  const java = insights.engine === 'java';

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Command-level analytics" title="Road Safety Data Insights" right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S.sm, height: 28, borderRadius: R.full, backgroundColor: java ? '#14532D' : C.primary }}>
          {sync.status === 'online' ? <PulseDot size={5} color={java ? '#4ADE80' : C.sky} /> : <Icon name="smartphone" size={14} color={C.sky} />}
          <Text style={[F.labelSm, { color: C.white }]}>{java ? 'Java engine' : 'On-device'}</Text>
        </View>}>
        <View style={{ marginTop: S.md }}>
          <Segmented value={tab} onChange={setTab} options={[{ value: 'overview', label: 'Overview', icon: 'dashboard' }, { value: 'survey', label: 'Survey', icon: 'assignment' }, { value: 'accident', label: 'Accidents', icon: 'report' }]} accent={tab === 'accident' ? C.alert : C.primary} />
        </View>
      </AppHeader>

      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 48 }} stickyHeaderIndices={[0]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await doSync({ announce: true }); setRefreshing(false); }} />}>
        <View style={{ backgroundColor: C.white, paddingBottom: S.sm }}>
          <PressableScale onPress={() => setShowFilters(!showFilters)} scaleTo={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: S.md, borderRadius: R.lg, backgroundColor: C.card, borderWidth: 1, borderColor: C.outlineVariant }}>
            <Icon name="filter-list" color={C.primary} />
            <Text style={[F.labelLg, { flex: 1 }]}>Filters{nf ? ` · ${nf} active` : ''}</Text>
            <Text style={F.mono}>n = {insights.survey.n} surveys · {insights.accident.n} reports</Text>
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
                {['all', 'WAC', 'SWAC', 'CAC', 'EAC', 'SAC', 'TC', 'MC'].map(v => <Chip key={v} label={v === 'all' ? 'All commands' : v} active={filters.command === v} onPress={() => setF({ command: v })} color={C.navy} />)}
              </ScrollView>
              <Text style={F.labelSm}>Rank and command filters apply to survey analytics; the date filter applies to both.</Text>
            </View>
          ) : null}
        </View>
        {tab === 'overview' ? <Overview ins={insights} local={local} setTab={setTab} /> : null}
        {tab === 'survey' ? <SurveyTab s={insights.survey} list={insights.insights.survey} open={setSheet} /> : null}
        {tab === 'accident' ? <AccidentTab a={insights.accident} list={insights.insights.accident} open={setSheet} go={go} /> : null}
        <Text style={[F.labelSm, { textAlign: 'center' }]}>Engine {insights.engine === 'java' ? 'Java (backend-node → analytics-java)' : 'on-device JavaScript (identical algorithms)'} · v{insights.version}{insights.computeMs !== undefined ? ` · computed in ${fx(insights.computeMs, 0)} ms` : ''} · {sync.message}</Text>
      </ScrollView>
      <Sheet visible={!!sheet} onClose={() => setSheet(null)} title={sheet && sheet.title} subtitle={sheet && sheet.subtitle}>{sheet && sheet.body}</Sheet>
    </View>
  );
}

// ======================= OVERVIEW =======================
function Overview({ ins, setTab }) {
  const s = ins.survey, a = ins.accident;
  const tests = s.tests || [];
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Survey responses" value={s.n} icon="fact-check" onPress={() => setTab('survey')} />
        <Kpi label="Accident reports" value={a.n || 0} icon="report" color={C.alert} onPress={() => setTab('accident')} />
        <Kpi label="Risk index (outside)" value={s.riskIndex ? s.riskIndex.mean : 0} decimals={1} icon="speed" color={C.warning} sub={s.riskIndex ? `vs ${fx(s.riskIndex.insideMean, 1)} inside` : ''} />
        <Kpi label="Severity-weighted harm" value={a.epdoTotal || 0} decimals={1} icon="monitor-heart" color={C.alert} sub="EPDO score" />
      </View>
      <SectionTitle title="What the data says" sub="Ranked by priority · tap to see the evidence" />
      {ins.insights.cross.concat(ins.insights.top).filter((x, i, arr) => arr.findIndex(y => y.id === x.id) === i).map(i => <InsightCard key={i.id} ins={i} />)}
      {tests.length ? (
        <ChartCard title="Hypothesis-test battery" sub="All formal tests run on the survey, with Benjamini–Hochberg false-discovery-rate control"
          method="Running many tests inflates false positives. The q-value is the Benjamini–Hochberg adjusted p-value: a finding with q < 0.05 stays significant even after accounting for every other test in this battery. Effect sizes: r for Wilcoxon / Mann–Whitney, ε² for Kruskal–Wallis, Cramér V for chi-square.">
          <DataTable head={['Test', 'p', 'q (BH)', 'Effect']} rows={tests.map(t => [t.name, fx(t.p, 3), fx(t.q, 3), t.effect === null || t.effect === undefined ? '–' : fx(t.effect, 2)])} />
          <Text style={F.labelSm}>{tests.filter(t => t.q < 0.05).length} of {tests.length} findings survive FDR correction at 5%.</Text>
        </ChartCard>
      ) : null}
    </View>
  );
}
export function Kpi({ label, value, icon, color = C.primary, decimals = 0, sub, onPress }) {
  return (
    <Card onPress={onPress} style={{ width: '100%', minWidth: 150, flexGrow: 1, flexBasis: '45%', gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={[F.labelSm, { textTransform: 'uppercase', flex: 1 }]}>{label}</Text><Icon name={icon} size={18} color={color} /></View>
      {typeof value === 'number' ? <AnimatedNumber value={value} decimals={decimals} style={F.metric} /> : <Text style={F.metric}>{value}</Text>}
      {sub ? <Text style={F.labelSm}>{sub}</Text> : null}
    </Card>
  );
}

// ======================= SURVEY =======================
function SurveyTab({ s, list, open }) {
  const [demo, setDemo] = useState('q2');
  const [q6mode, setQ6mode] = useState('mean');
  const [ageBy, setAgeBy] = useState('byAge');
  if (!s || !s.n) return <Card><Text style={F.body}>No survey responses match these filters.</Text></Card>;
  const D = s.demographics[demo];
  const demoLabel = { q2: 'Vehicle', q3: 'Age', q5: 'Experience', q4: 'Gender', command: 'Command', q1: 'Licence', rankGroup: 'Rank group' };
  const q6items = s.q6.order.map(i => s.q6.items[i]);
  const q17items = s.q17.order.map(i => s.q17.items[i]);
  const ri = s.riskIndex;

  const openItem = (it, scaleLabels, kind) => open({
    title: it.label, subtitle: `${kind} · rank ${it.rank} of ${kind === 'Behavioural factor' ? 16 : 13}`,
    body: (
      <View style={{ gap: S.md }}>
        <Columns values={it.dist} labels={scaleLabels} height={110} colorFor={(v, i) => DIV[i]} format={v => v} />
        <View>
          <KV k="Mean (95% CI)" v={`${fx(it.mean, 2)}  [${fx(it.ciLo, 2)}, ${fx(it.ciHi, 2)}]`} mono />
          <KV k="Median · IQR" v={`${fx(it.median, 1)} · ${fx(it.q1, 1)}–${fx(it.q3, 1)}`} mono />
          <KV k="Std deviation" v={fx(it.sd, 2)} mono />
          <KV k={kind === 'Behavioural factor' ? 'Major / very major (T2B)' : 'Always / most of the time'} v={`${pc(it.t2b)}  [${pc(it.t2bLo)}, ${pc(it.t2bHi)}]`} mono />
          <KV k="Net score (T2B − B2B)" v={fx(it.netScore * 100, 0) + ' pts'} mono />
          <KV k="Consensus (Tastle–Wierman)" v={fx(it.consensus, 2)} mono />
          <KV k="Corrected item–total r" v={fx(it.itemTotal, 2)} mono />
          <KV k="Scale α if item deleted" v={fx(it.alphaIfDeleted, 2)} mono />
        </View>
        <Text style={F.labelSm}>Consensus is 1 when everyone gives the same answer and 0 when opinion is split between the extremes. A positive item–total r means the item moves with the rest of the scale.</Text>
      </View>),
  });

  return (
    <View style={{ gap: S.lg }}>
      <ChartCard title="Who responded" sub={`n = ${s.n} · margin of error ±${Math.round(s.marginOfError * 100)} pts (95%)`}
        table={{ head: [demoLabel[demo], 'n', '%', '95% CI'], rows: D.items.map(i => [i.label, i.count, pc(i.pct), `${pc(i.ciLo)}–${pc(i.ciHi)}`]) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {Object.keys(demoLabel).map(k => <Chip key={k} label={demoLabel[k]} active={demo === k} onPress={() => setDemo(k)} />)}
        </ScrollView>
        <Donut key={demo} data={D.items.filter(i => i.count > 0).map((i, k) => ({ label: i.label, value: i.count, color: CAT[k % CAT.length] }))} center={String(s.n)} centerSub="responses" />
      </ChartCard>

      <ChartCard title="Q6 · Behavioural causes ranked" sub="Tap a bar to drill in · whiskers = 95% confidence interval"
        method={'Mean on the 1–5 scale (1 = not a cause, 5 = very major cause) with a t-based 95% CI, or top-2-box share (4 + 5) with a Wilson 95% CI. Bars are sorted by mean, ties broken by top-2-box. Overlapping whiskers mean two factors are not reliably different with the current sample. Scale reliability: Cronbach α = ' + fx(s.q6.alpha, 2) + '.'}
        table={{ head: ['Factor', 'Mean', 'T2B', 'Cons.'], rows: q6items.map(i => [i.label, fx(i.mean, 2), pc(i.t2b), fx(i.consensus, 2)]) }}
        right={<View style={{ width: 136 }}><Segmented value={q6mode} onChange={setQ6mode} options={[{ value: 'mean', label: 'Mean' }, { value: 't2b', label: 'T2B' }]} /></View>}>
        <RankedBars items={(q6mode === 'mean' ? q6items : q6items.slice().sort((x, y) => y.t2b - x.t2b)).map(i => q6mode === 'mean'
          ? { key: i.id, label: i.short, value: i.mean, lo: i.ciLo, hi: i.ciHi, raw: i } : { key: i.id, label: i.short, value: i.t2b, lo: i.t2bLo, hi: i.t2bHi, raw: i })}
          max={q6mode === 'mean' ? 5 : 1} format={q6mode === 'mean' ? v => fx(v, 2) : pc} onPress={it => openItem(it.raw, CONTRIB, 'Behavioural factor')} />
      </ChartCard>

      <ChartCard title="Q6 · Full answer distribution" sub="Diverging bars centred on 'Moderate'. Right of the line = rated as a bigger cause."
        method="Each bar shows all five answers. The neutral midpoint (3) is split across the centre line, so the length to the right is the share leaning 'major' and to the left the share leaning 'minor'. This reveals polarisation that a mean alone hides.">
        <LikertStack items={q6items.map(i => ({ id: i.id, label: i.short, dist: i.dist, right: `net ${i.netScore >= 0 ? '+' : ''}${Math.round(i.netScore * 100)}` }))} labels={CONTRIB} onPress={it => openItem(s.q6.items.find(x => x.id === it.id), CONTRIB, 'Behavioural factor')} />
      </ChartCard>

      <ChartCard title="Which causes are perceived together?" sub="Spearman rank-correlation matrix of the 16 Q6 factors"
        method={'Each cell is Spearman ρ between two factors across respondents. Dark blue: people who rate one high also rate the other high. Orange: they move in opposite directions. Strongest pairs: ' + s.q6.topPairs.slice(0, 3).map(p => `${p.a} × ${p.b} (ρ = ${fx(p.rho, 2)})`).join('; ') + '.'}>
        <Heatmap matrix={s.q6.corr} labels={s.q6.items.map(i => i.short)} />
      </ChartCard>

      <ChartCard title="Safety compliance: inside vs outside campus" sub="Q7–Q16 · share answering the safe way · tap a row for the test"
        method="Compliant means 'Always / Most of the time' for helmet, seat-belt and pillion protection, 'Rarely / Never' for phone use and fatigue, and only 'Never' for alcohol (zero tolerance). Each person answers both settings, so we use paired tests: the Wilcoxon signed-rank test on the risk scale and the exact McNemar test on compliant/non-compliant. p-values are FDR-adjusted across the five behaviours."
        table={{ head: ['Behaviour', 'Inside', 'Outside', 'p'], rows: s.campusGap.map(g => [g.label, pc(g.complianceIn), pc(g.complianceOut), fx(g.wilcoxon.p, 3)]) }}>
        <Dumbbell rows={s.campusGap.map(g => ({ label: g.label, a: g.complianceIn, b: g.complianceOut, raw: g }))} onPress={r => {
          const g = r.raw;
          open({
            title: g.label, subtitle: `Q${g.inside.slice(1)} (inside) vs Q${g.outside.slice(1)} (outside) · n = ${g.n}`,
            body: (
              <View style={{ gap: S.md }}>
                <Text style={F.labelLg}>Inside campus</Text>
                <Columns values={g.distIn} labels={FREQ} height={90} colorFor={(v, i) => DIV[4 - i]} />
                <Text style={F.labelLg}>Outside campus</Text>
                <Columns values={g.distOut} labels={FREQ} height={90} colorFor={(v, i) => DIV[4 - i]} />
                <View>
                  <KV k="Compliance inside [95% CI]" v={`${pc(g.complianceIn)} [${pc(g.complianceInLo)}, ${pc(g.complianceInHi)}]`} mono />
                  <KV k="Compliance outside [95% CI]" v={`${pc(g.complianceOut)} [${pc(g.complianceOutLo)}, ${pc(g.complianceOutHi)}]`} mono />
                  <KV k="Worse outside / better outside" v={`${g.wilcoxon.worseOutside} / ${g.wilcoxon.betterOutside}`} mono />
                  <KV k="Wilcoxon z · p · q(BH)" v={`${fx(g.wilcoxon.z, 2)} · ${fx(g.wilcoxon.p, 3)} · ${fx(g.wilcoxon.q, 3)}`} mono />
                  <KV k="Effect size r" v={`${fx(g.wilcoxon.r, 2)} (${eff(g.wilcoxon.r)})`} mono />
                  <KV k="Exact sign test p" v={fx(g.wilcoxon.signP, 3)} mono />
                  <KV k="McNemar: lost / gained compliance" v={`${g.mcnemar.lostOutside} / ${g.mcnemar.gainedOutside} · ${fp(g.mcnemar.p)}`} mono />
                </View>
                <Text style={[F.body, { color: C.text }]}>Verdict: the change is {sig(g.wilcoxon.p)} with a {eff(g.wilcoxon.r)} effect.</Text>
              </View>),
          });
        }} />
      </ChartCard>

      {ri && ri.n ? (
        <ChartCard title="Personal Risk Index" sub="Composite 0–100 from helmet, pillion, phone, alcohol and fatigue habits outside campus"
          method={'Each behaviour is rescaled to 0 (safest answer) to 1 (riskiest), averaged and multiplied by 100. The blue dot on the gauge marks the inside-campus average. The rise from inside to outside is tested with a paired Wilcoxon test: ' + fp(ri.shift.p) + ', r = ' + fx(ri.shift.r, 2) + '.'}
          table={{ head: ['Band', 'Respondents'], rows: [['Low (<25)', ri.segments.low], ['Moderate (25–49)', ri.segments.moderate], ['High (50+)', ri.segments.high]] }}>
          <Gauge value={ri.mean} inside={ri.insideMean} label={`Median ${fx(ri.median, 1)} · IQR ${fx(ri.q1, 1)}–${fx(ri.q3, 1)} · SD ${fx(ri.sd, 1)}`} />
          <Columns values={ri.histogram} labels={['0–19', '20–39', '40–59', '60–79', '80–100']} height={100} colorFor={(v, i) => ['#16A34A', '#65A30D', '#CA8A04', '#EA580C', '#DC2626'][i]} />
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            <Badge text={`${ri.segments.low} low`} tone="positive" /><Badge text={`${ri.segments.moderate} moderate`} tone="warning" /><Badge text={`${ri.segments.high} high`} tone="critical" />
          </View>
        </ChartCard>
      ) : null}

      {ri && ri.n ? (
        <ChartCard title="Who is most at risk?" sub="Risk index distribution by group · box = middle 50%, line = median"
          method="Kruskal–Wallis H tests whether at least one group differs (a rank-based test that is robust to small samples and skew). ε² is the effect size. The Spearman ρ trend tests whether risk changes steadily across ordered groups (age bands, experience bands)."
          right={<View />}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {[['byAge', 'Age'], ['byExperience', 'Experience'], ['byVehicle', 'Vehicle']].map(([k, l]) => <Chip key={k} label={l} active={ageBy === k} onPress={() => setAgeBy(k)} />)}
          </ScrollView>
          <BoxPlots groups={ri[ageBy].groups} />
          <Text style={[F.body, { color: C.text }]}>Kruskal–Wallis H = {fx(ri[ageBy].h, 2)}, {fp(ri[ageBy].p)}, ε² = {fx(ri[ageBy].epsilon2, 2)}: {sig(ri[ageBy].p)}.
            {ageBy === 'byExperience' ? ` Trend ρ = ${fx(ri.experienceTrend.rho, 2)} (${fp(ri.experienceTrend.p)}).` : ageBy === 'byAge' ? ` Trend ρ = ${fx(ri.ageTrend.rho, 2)} (${fp(ri.ageTrend.p)}).` : ''}</Text>
          <Text style={F.labelSm}>Officers median {fx(ri.byRank.officers, 1)} vs Airmen {fx(ri.byRank.airmen, 1)} (Mann–Whitney {fp(ri.byRank.p)})</Text>
        </ChartCard>
      ) : null}

      <ChartCard title="Knowing–doing gap" sub="Of those who rate a behaviour as a MAJOR cause, the share who still do it outside campus"
        method="Conditional proportion: among respondents scoring the Q6 item 4 or 5, the share who are non-compliant on the matching outside-campus habit (Q12 phone, Q14 alcohol, Q16 fatigue). Whiskers are Wilson 95% CIs. A high value means awareness is not turning into behaviour."
        table={{ head: ['Behaviour', 'Aware', 'Still do', '%'], rows: s.knowingDoing.map(k => [k.label, k.aware, k.stillDo, pc(k.pct)]) }}>
        <RankedBars items={s.knowingDoing.map(k => ({ key: k.key, label: k.label, value: k.pct, lo: k.ciLo, hi: k.ciHi, sub: `${k.stillDo}/${k.aware}`, color: k.pct >= 0.4 ? C.alert : C.warning }))} />
      </ChartCard>

      <ChartCard title="Q17 · Environmental factors outside campus" sub="Share saying 'Always' or 'Most of the time' · tap for detail"
        table={{ head: ['Factor', 'Always/Most', 'Score'], rows: q17items.map(i => [i.label, pc(i.t2b), fx(i.mean, 2)]) }}
        method={'Q17 uses 1 = Always … 5 = Never, so it is reverse-coded (6 − answer) to make higher mean "contributes more often". Scale reliability α = ' + fx(s.q17.alpha, 2) + '. Human vs environment attribution: ' + pc(s.attribution.human) + ' vs ' + pc(s.attribution.environment) + ' (' + fp(s.attribution.p) + ').'}>
        <RankedBars items={q17items.slice().sort((x, y) => y.t2b - x.t2b).map(i => ({ key: i.id, label: i.short, value: i.t2b, lo: i.t2bLo, hi: i.t2bHi, raw: i }))} color={CAT[1]} onPress={it => openItem(it.raw, FREQ.map((f, i) => FREQ[4 - i]), 'Environmental factor')} />
      </ChartCard>

      <ChartCard title="Q18 · Single biggest reason" sub={`χ² goodness-of-fit ${fp(s.q18.gof.p)} · evenness ${fx(s.q18.evenness, 2)}`}
        table={{ head: ['Reason', 'n', '%', '95% CI'], rows: s.q18.items.map(i => [i.label, i.count, pc(i.pct), `${pc(i.ciLo)}–${pc(i.ciHi)}`]) }}
        method="The goodness-of-fit test asks whether answers are concentrated on a few reasons (small p) or spread evenly (large p). Evenness is normalised Shannon entropy: 1 = perfectly spread, 0 = everyone chose the same reason. The cross-tab below tests whether two-wheeler and four-wheeler drivers blame different things.">
        <Donut data={s.q18.items.filter(i => i.count > 0).map((i, k) => ({ label: i.label, value: i.count, color: CAT[k % CAT.length] }))} center={pc(s.q18.items.slice().sort((a, b) => b.count - a.count)[0].pct)} centerSub="top reason" />
        <Text style={F.labelLg}>By vehicle type</Text>
        <StackedRows rows={s.q18.byVehicle.rows} cols={s.q18.byVehicle.cols} table={s.q18.byVehicle.table} colors={CAT} />
        <Text style={F.labelSm}>χ² = {fx(s.q18.byVehicle.chi2, 2)}, df = {s.q18.byVehicle.df}, {fp(s.q18.byVehicle.p)}, Cramér V = {fx(s.q18.byVehicle.cramersV, 2)}{s.q18.byVehicle.lowExpectedPct > 0.2 ? ' · many cells have expected count < 5, so treat this as indicative' : ''}</Text>
        {s.q18.otherTexts.length ? <Text style={F.body}>"Other" answers: {s.q18.otherTexts.join(' · ')}</Text> : null}
      </ChartCard>

      <ChartCard title="Q19 · Most effective measures" sub={`Up to 3 choices · average ${fx(s.q19.avgSelected, 1)} selected`}
        table={{ head: ['Measure', 'n', '%'], rows: s.q19.ranking.map(i => [s.q19.items[i].label, s.q19.items[i].count, pc(s.q19.items[i].pct)]) }}
        method="Endorsement rate with Wilson 95% CIs. 'Bundles' are pairs of measures chosen together by at least 2 people. Lift > 1 means the pair is chosen together more often than chance would predict, which makes it a natural policy package.">
        <RankedBars items={s.q19.ranking.filter(i => s.q19.items[i].count > 0).map(i => ({ key: s.q19.items[i].label, label: s.q19.items[i].label, value: s.q19.items[i].pct, lo: s.q19.items[i].ciLo, hi: s.q19.items[i].ciHi }))} color={CAT[3]} />
        {s.q19.topPairs.length ? (
          <View style={{ gap: 6 }}>
            <Text style={F.labelLg}>Popular bundles</Text>
            {s.q19.topPairs.map(p => (
              <View key={p.a + p.b} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, backgroundColor: C.white, borderRadius: R.md, padding: S.sm }}>
                <Icon name="link" size={16} color={C.primary} />
                <Text style={[F.label, { flex: 1, color: C.text }]}>{p.a} + {p.b}</Text>
                <Text style={F.mono}>{p.count}× · lift {fx(p.lift, 2)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </ChartCard>

      <ChartCard title="Q20 · What personnel wrote" sub={`${s.q20.n} comments coded into themes (dictionary-based, no AI)`}
        table={{ head: ['Theme', 'Comments', '%'], rows: s.q20.themes.map(t => [t.theme, t.count, pc(t.pct)]) }}>
        <RankedBars items={s.q20.themes.slice(0, 8).map(t => ({ key: t.theme, label: t.theme, value: t.pct }))} color={CAT[4]} showCI={false} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {s.q20.terms.map(t => <View key={t.term} style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: R.full, backgroundColor: C.white, borderWidth: 1, borderColor: C.outlineVariant }}><Text style={[F.labelSm, { fontSize: 10 + Math.min(6, t.count * 1.5) }]}>{t.term} · {t.count}</Text></View>)}
        </View>
        {s.q20.samples.slice(0, 3).map((t, i) => <Text key={i} style={[F.body, { fontStyle: 'italic' }]}>"{t}"</Text>)}
      </ChartCard>

      <SectionTitle title="Survey insights" sub={`${list.length} findings generated in plain English`} />
      {list.map(i => <InsightCard key={i.id} ins={i} />)}
    </View>
  );
}

// ======================= ACCIDENTS =======================
function AccidentTab({ a, list, open, go }) {
  const [split, setSplit] = useState('severity');
  const [cross, setCross] = useState('vehicle');
  const [expanded, setExpanded] = useState(null);
  if (!a || !a.n) return <Card><Text style={F.body}>No accident reports in this period.</Text></Card>;
  const splitData = { severity: a.severity, vehicleType: a.vehicleType, category: a.category, weather: a.weather, road: a.road }[split];
  const splitColor = (lbl, k) => split === 'severity' ? SEVERITY_COLOR[lbl] : CAT[k % CAT.length];
  const t = a.temporal, tr = a.trend, ar = a.adverseRisk;
  const cx = cross === 'vehicle' ? a.severityByVehicle : a.severityByWeather;
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Reported incidents" value={a.n} icon="report" color={C.alert} />
        <Kpi label="Critical" value={a.severity[2].count} icon="emergency" color={C.alert} sub={`${pc(a.injuryRate)} involved injury`} />
        <Kpi label="People injured" value={a.casualties} icon="personal-injury" color={C.warning} />
        <Kpi label="Days since last critical" value={tr.daysSinceLastCritical === null ? '–' : tr.daysSinceLastCritical} icon="timer" sub={tr.daysSinceLastCritical === null ? 'none recorded' : `a report every ${fx(tr.meanGapDays, 1)} days`} />
      </View>
      <Card style={{ backgroundColor: C.alertContainer, borderColor: '#FCA5A5', flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <Icon name="add-alert" color={C.alert} />
        <Text style={[F.body, { flex: 1, color: C.onAlertContainer }]}>Witnessed an accident? File a report and these insights update instantly.</Text>
        <PressableScale onPress={() => go('report')} style={{ backgroundColor: C.alert, borderRadius: R.md, paddingHorizontal: S.md, paddingVertical: S.sm }}><Text style={[F.labelLg, { color: C.white }]}>Report</Text></PressableScale>
      </Card>

      <ChartCard title="Breakdown" sub="Tap a slice or legend row"
        table={{ head: ['Category', 'n', '%', '95% CI'], rows: splitData.map(i => [i.label, i.count, pc(i.pct), `${pc(i.ciLo)}–${pc(i.ciHi)}`]) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {[['severity', 'Severity'], ['vehicleType', 'Vehicle type'], ['category', 'Category'], ['weather', 'Weather'], ['road', 'Road']].map(([k, l]) => <Chip key={k} label={l} active={split === k} onPress={() => setSplit(k)} color={k === 'severity' ? C.alert : C.primary} />)}
        </ScrollView>
        <Donut key={split} data={splitData.filter(i => i.count > 0).map((i, k) => ({ label: i.label, value: i.count, color: splitColor(i.label, k) }))} center={String(a.n)} centerSub="reports" />
        <Text style={F.labelSm}>EPDO severity-weighted harm = {fx(a.epdoTotal, 1)} (Minor 1 · Moderate 3.5 · Critical 9.5)</Text>
      </ChartCard>

      <ChartCard title="High-risk locations" sub={`${a.distinctLocations} distinct locations · ranked by severity-weighted harm`}
        method="Locations are matched case- and punctuation-insensitively. Each is tested against a uniform expectation (n ÷ locations) with a Poisson upper-tail test. Tags: HIGH RISK = 3 or more reports, or 2 or more with a critical one, or a significant excess; ELEVATED = a repeat location or any critical. Concentration: the top 20% of locations hold the share of harm shown.">
        <Text style={[F.body, { color: C.text }]}>Top {a.concentration.topLocations} location(s) = <Text style={{ fontWeight: '700' }}>{pc(a.concentration.shareOfIncidents)}</Text> of incidents, <Text style={{ fontWeight: '700' }}>{pc(a.concentration.shareOfEpdo)}</Text> of harm</Text>
        {a.hotspots.map((h, i) => (
          <PressableScale key={h.key} scaleTo={0.98} onPress={() => open({
            title: h.location, subtitle: `${h.count} report(s) · ${h.tag}`,
            body: (
              <View style={{ gap: S.md }}>
                <KV k="Share of all incidents" v={pc(h.share)} mono /><KV k="Critical" v={h.critical} mono /><KV k="EPDO harm score" v={fx(h.epdo, 1)} mono />
                <KV k="Poisson P(≥ count | uniform)" v={fx(h.poissonP, 3)} mono /><KV k="Most recent" v={new Date(h.latest).toLocaleDateString('en-IN')} mono />
                <Text style={F.labelLg}>Incidents here</Text>
                {a.recent.filter(r => h.ids.indexOf(r.id) >= 0).map(r => <Text key={r.id} style={F.body}>• {new Date(r.incidentAt).toLocaleDateString('en-IN')}: {r.severity}. {r.description}</Text>)}
              </View>),
          })} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, backgroundColor: C.white, borderRadius: R.md, padding: S.md, borderLeftWidth: 4, borderLeftColor: h.tag === 'HIGH RISK' ? C.alert : h.tag === 'ELEVATED' ? C.warning : C.outlineVariant }}>
            <Text style={[F.mono, { fontSize: 16, width: 22 }]}>{i + 1}</Text>
            <View style={{ flex: 1 }}>
              <Text style={F.labelLg} numberOfLines={1}>{h.location}</Text>
              <View style={{ height: 6, backgroundColor: C.surfaceDim, borderRadius: 3, marginTop: 4 }}><View style={{ width: (h.epdo / a.hotspots[0].epdo) * 100 + '%', height: 6, borderRadius: 3, backgroundColor: h.tag === 'HIGH RISK' ? C.alert : C.warning }} /></View>
              <Text style={F.labelSm}>{h.count} reports · {h.critical} critical · EPDO {fx(h.epdo, 1)}</Text>
            </View>
            <Badge text={h.tag} tone={h.tag === 'HIGH RISK' ? 'critical' : h.tag === 'ELEVATED' ? 'warning' : 'info'} icon={h.tag === 'LOW' ? 'place' : undefined} />
          </PressableScale>
        ))}
      </ChartCard>

      <ChartCard title="When do accidents happen?" sub={`Circular mean ${fmtClock(t.circular.meanHour)} · Rayleigh ${fp(t.circular.p)} · peak ${String(t.peakWindow.start).padStart(2, '0')}:00–${String(t.peakWindow.end).padStart(2, '0')}:00`}
        method="Time of day is circular (23:00 is next to 01:00), so ordinary averages mislead. We use circular statistics: the mean direction and the resultant length R (0 = spread evenly round the clock, 1 = all at the same time). The Rayleigh test checks whether accidents cluster in time. The dark-hours test compares the share of accidents between 19:00 and 06:00 with the 11/24 expected under uniformity."
        table={{ head: ['Period', 'Accidents'], rows: PERIODS.map((p, i) => [p, t.byPeriod[i]]).concat(DOW.map((d, i) => [d, t.byDow[i]])) }}>
        <Clock24 byHour={t.byHour} meanHour={t.circular.meanHour} R={t.circular.R} />
        <Columns values={t.byPeriod} labels={['Night', 'Morning', 'Afternoon', 'Evening']} height={90} highlight={t.byPeriod.indexOf(Math.max(...t.byPeriod))} />
        <Text style={F.labelLg}>Day of week</Text>
        <Columns values={t.byDow} labels={DOW} height={90} colorFor={(v, i, on) => on ? C.primary : (i === 0 || i === 6 ? C.warning : '#93A8F8')} />
        <Text style={F.labelSm}>Weekend daily-rate ratio {t.weekendRateRatio === null ? '–' : fx(t.weekendRateRatio, 2) + '×'} · after-dark share {pc(t.darkShare)} vs {pc(t.darkExpectedShare)} expected ({fp(t.darkP)})</Text>
      </ChartCard>

      <ChartCard title="Monthly trend" sub={`Last 6 months · slope ${tr.slope >= 0 ? '+' : ''}${fx(tr.slope, 2)}/month (${fp(tr.p)}, R² ${fx(tr.r2, 2)})`}
        method="An ordinary-least-squares line fitted to monthly counts. A small p would indicate a real upward or downward trend. With few months it is indicative only. The last-30 vs previous-30-days comparison gives an early warning."
        table={{ head: ['Month', 'Accidents'], rows: tr.months.map((m, i) => [m, tr.counts[i]]) }}>
        <Columns values={tr.counts} labels={tr.months.map(m => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5)) - 1])} height={110} highlight={tr.counts.length - 1} />
        <View style={{ flexDirection: 'row', gap: S.sm }}>
          <Badge text={`${tr.last30} in last 30 days`} tone={tr.last30 > tr.prev30 ? 'warning' : 'positive'} icon={tr.last30 > tr.prev30 ? 'trending-up' : 'trending-down'} />
          <Badge text={`${tr.prev30} in previous 30`} tone="info" />
        </View>
      </ChartCard>

      <ChartCard title="Severity by condition" sub={`χ² ${fp(cx.p)} · Cramér V ${fx(cx.cramersV, 2)}`}
        method="A chi-square test of independence asks whether severity depends on the vehicle type or the weather. Cramér V (0–1) measures how strong the association is. When many expected cell counts are below 5, the test is approximate.">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          <Chip label="Vehicle type" active={cross === 'vehicle'} onPress={() => setCross('vehicle')} /><Chip label="Weather" active={cross === 'weather'} onPress={() => setCross('weather')} />
        </ScrollView>
        <StackedRows rows={cx.rows} cols={cx.cols} table={cx.table} colors={cx.cols.map(c => SEVERITY_COLOR[c])} />
        <View style={{ backgroundColor: C.white, borderRadius: R.md, padding: S.md, gap: 4 }}>
          <Text style={F.labelLg}>Adverse conditions → injury</Text>
          <Text style={[F.body, { color: C.text }]}>Injury rate {pc(ar.riskExposed)} in rain, fog, dust or on bad surfaces vs {pc(ar.riskUnexposed)} in clear, good conditions.</Text>
          <Text style={F.mono}>RR = {fx(ar.rr, 2)}  [95% CI {fx(ar.lo, 2)}–{fx(ar.hi, 2)}] · Fisher {fp(ar.p)}</Text>
        </View>
      </ChartCard>

      {a.themes.length ? (
        <ChartCard title="What witnesses describe" sub="Theme coding of incident narratives">
          <RankedBars items={a.themes.slice(0, 6).map(t => ({ key: t.theme, label: t.theme, value: t.pct, sub: String(t.count) }))} color={CAT[2]} showCI={false} />
          <Text style={F.labelSm}>Reporting: {pc(a.reporting.anonymousPct)} anonymous · {pc(a.reporting.withPhotoPct)} with photo · median delay {fx(a.reporting.medianLagHours, 1)} h</Text>
        </ChartCard>
      ) : null}

      <SectionTitle title="Recent 3rd-party reports" sub="Tap to expand" />
      {a.recent.map(r => (
        <PressableScale key={r.id} scaleTo={0.98} onPress={() => setExpanded(expanded === r.id ? null : r.id)} style={{ borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, padding: S.md, gap: 6, backgroundColor: C.white }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: SEVERITY_COLOR[r.severity] }} />
            <Text style={[F.labelLg, { flex: 1 }]} numberOfLines={1}>{r.location}</Text>
            <Text style={[F.labelSm, { color: SEVERITY_COLOR[r.severity] }]}>{r.severity.toUpperCase()}</Text>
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

      <SectionTitle title="Accident insights" sub={`${list.length} findings`} />
      {list.map(i => <InsightCard key={i.id} ins={i} />)}
    </View>
  );
}
