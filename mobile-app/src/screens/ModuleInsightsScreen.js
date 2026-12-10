import React, { useState } from 'react';
import { ScrollView, View, Text, RefreshControl } from 'react-native';
import { useData } from '../store/DataContext';
import { C, F, S, R, CAT, DIV, FIRING_SEVERITY_COLOR, BAND_COLOR } from '../theme';
import { AppHeader, Card, Icon, Chip, Segmented, Sheet, KV, Badge, PressableScale, PulseDot, SectionTitle } from '../components/ui';
import { Donut, RankedBars, LikertStack, Columns, Gauge, BoxPlots, Clock24, DataTable } from '../charts';
import InsightCard from '../components/InsightCard';
import { ChartCard, Kpi } from './InsightsScreen';
import { MODULES } from '../modules';
import { fx, fp, pc, sig, fmtClock } from '../engine/insights';
import { PERIODS, DOW } from '../engine/accident';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Analytics for the Mental Health and Inadvertent Firing modules (generic, schema-driven)
export default function ModuleInsightsScreen({ go, module, params }) {
  const M = MODULES[module]; const schema = M.schema; const A = schema.analytics;
  const { moduleInsights, modFilters, setModFilter, sync, doSync } = useData();
  const ins = moduleInsights(module); const flt = modFilters[module];
  const [tab, setTab] = useState(params && params.tab && (params.tab !== 'incident' || M.reports) ? params.tab : 'overview');
  const [refreshing, setRefreshing] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [sheet, setSheet] = useState(null);
  const java = ins.engine === 'java';
  const groupQ = schema.sections.reduce((acc, s) => acc.concat(s.questions), []).find(q => q.id === A.filterField);
  const nf = (flt.group !== 'all' ? 1 : 0) + (flt.days ? 1 : 0);
  const tabs = [{ value: 'overview', label: 'Overview', icon: 'dashboard' }, { value: 'survey', label: 'Survey', icon: 'assignment' }];
  if (M.reports) tabs.push({ value: 'incident', label: 'Incidents', icon: 'report' });

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker={M.title + ' analytics'} title="Data Insights" onBack={() => go(M.home)} right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S.sm, height: 28, borderRadius: R.full, backgroundColor: java ? '#14532D' : C.primary }}>
          {sync.status === 'online' ? <PulseDot size={5} color={java ? '#4ADE80' : C.sky} /> : <Icon name="smartphone" size={14} color={C.sky} />}
          <Text style={[F.labelSm, { color: C.white }]}>{java ? 'Java engine' : 'On-device'}</Text>
        </View>}>
        <View style={{ marginTop: S.md }}>
          <Segmented value={tab} onChange={setTab} options={tabs} accent={tab === 'incident' ? C.alert : C.primary} />
        </View>
      </AppHeader>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 48 }} stickyHeaderIndices={[0]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await doSync({ announce: true }); setRefreshing(false); }} />}>
        {module === 'mental' ? (
          // no filters for mental health: comparing a filtered view with the unfiltered one could isolate one person's answers
          <View style={{ backgroundColor: C.white, paddingBottom: S.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: S.md, borderRadius: R.lg, backgroundColor: '#CCFBF1', borderWidth: 1, borderColor: '#99F6E4' }}>
              <Icon name="verified-user" color="#0F766E" />
              <Text style={[F.labelSm, { flex: 1, color: '#134E4A' }]}>All responses, all time. Results update in groups of {A.minCell || 5} new responses and no filters are offered, so no individual can be identified.</Text>
              <Text style={F.mono}>n = {ins.survey.n}</Text>
            </View>
          </View>
        ) : (
        <View style={{ backgroundColor: C.white, paddingBottom: S.sm }}>
          <PressableScale onPress={() => setShowFilters(!showFilters)} scaleTo={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: S.md, borderRadius: R.lg, backgroundColor: C.card, borderWidth: 1, borderColor: C.outlineVariant }}>
            <Icon name="filter-list" color={C.primary} />
            <Text style={[F.labelLg, { flex: 1 }]}>Filters{nf ? ` · ${nf} active` : ''}</Text>
            <Text style={F.mono}>n = {ins.survey.n} surveys{ins.incident ? ` · ${ins.incident.n} reports` : ''}</Text>
            <Icon name={showFilters ? 'expand-less' : 'expand-more'} color={C.outline} />
          </PressableScale>
          {showFilters ? (
            <View style={{ gap: S.sm, paddingTop: S.sm }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
                {['all'].concat(groupQ ? groupQ.options : []).map(v => <Chip key={v} label={v === 'all' ? 'All ranks' : v} active={flt.group === v} onPress={() => setModFilter(module, { group: v })} />)}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
                {[0, 90, 30].map(v => <Chip key={v} label={v ? `Last ${v} days` : 'All time'} active={flt.days === v} onPress={() => setModFilter(module, { days: v })} icon="event" color={C.navy} />)}
              </ScrollView>
              <Text style={F.labelSm}>The rank filter applies to survey analytics; the date filter applies to {M.reports ? 'surveys and incident reports' : 'surveys'}.</Text>
            </View>
          ) : null}
        </View>
        )}
        {tab === 'overview' ? <Overview ins={ins} M={M} setTab={setTab} /> : null}
        {tab === 'survey' ? <SurveyTab s={ins.survey} list={ins.insights.survey} schema={schema} M={M} open={setSheet} /> : null}
        {tab === 'incident' && M.reports ? <IncidentTab a={ins.incident} list={ins.insights.incident} schema={schema} M={M} go={go} open={setSheet} /> : null}
        <Text style={[F.labelSm, { textAlign: 'center' }]}>Engine {java ? 'Java (backend-node → analytics-java)' : 'on-device JavaScript (identical algorithms)'} · v{ins.version}{ins.computeMs !== undefined ? ` · computed in ${fx(ins.computeMs, 0)} ms` : ''} · {sync.message}</Text>
      </ScrollView>
      <Sheet visible={!!sheet} onClose={() => setSheet(null)} title={sheet && sheet.title} subtitle={sheet && sheet.subtitle}>{sheet && sheet.body}</Sheet>
    </View>
  );
}

// ======================= OVERVIEW =======================
function Overview({ ins, M, setTab }) {
  const s = ins.survey, a = ins.incident; const ixs = (s.indices || []).filter(x => x.n > 0);
  const list = ins.insights.cross.concat(ins.insights.top).filter((x, i, arr) => arr.findIndex(y => y.id === x.id) === i);
  const tests = s.tests || [];
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Survey responses" value={s.n || 0} icon="fact-check" onPress={() => setTab('survey')} />
        {ixs.map(ix => <Kpi key={ix.id} label={ix.label} value={ix.mean} decimals={1} icon="speed" color={BAND_COLOR[ix.bands[ix.band].tone]} sub={`/100 · ${ix.bands[ix.band].label}`} onPress={() => setTab('survey')} />)}
        {a ? <Kpi label="Incident reports" value={a.n || 0} icon="report" color={C.alert} onPress={() => setTab('incident')} /> : null}
        {a && a.n ? <Kpi label="Serious or fatal" value={a.critical} icon="emergency" color={C.alert} sub={`${pc(a.injuryRate)} caused injury`} onPress={() => setTab('incident')} /> : null}
      </View>
      {s.suppressed ? <Card><Text style={F.body}>Survey results are hidden until at least {s.minCell} responses match the filters (currently {s.n}). This protects respondents' anonymity.</Text></Card> : null}
      <SectionTitle title="What the data says" sub="Ranked by priority · tap to see the evidence" />
      {list.map(i => <InsightCard key={i.id} ins={i} />)}
      {tests.length ? (
        <ChartCard title="Hypothesis-test battery" sub="Group differences and trends, with Benjamini–Hochberg false-discovery-rate control"
          method="Kruskal–Wallis tests compare index scores across groups (ε² effect size); Spearman ρ checks whether scores rise along an ordered answer scale. The q-value is the Benjamini–Hochberg adjusted p-value across every test in this battery.">
          <DataTable head={['Test', 'p', 'q (BH)', 'Effect']} rows={tests.map(t => [t.name, fx(t.p, 3), fx(t.q, 3), t.effect === null || t.effect === undefined ? '–' : fx(t.effect, 2)])} />
          <Text style={F.labelSm}>{tests.filter(t => t.q < 0.05).length} of {tests.length} findings survive FDR correction at 5%.</Text>
        </ChartCard>
      ) : null}
    </View>
  );
}

// ======================= SURVEY =======================
function SurveyTab({ s, list, schema, M, open }) {
  const A = schema.analytics;
  const [demo, setDemo] = useState(A.demographics[0]);
  const [byDemo, setByDemo] = useState({});
  const [gmode, setGmode] = useState({});
  const singles = Object.keys(s.categorical || {}).filter(k => A.demographics.indexOf(k) < 0);
  const [singlePick, setSingle] = useState(null);
  const single = singlePick && singles.indexOf(singlePick) >= 0 ? singlePick : singles[0];
  if (!s || !s.n) return <Card><Text style={F.body}>No survey responses match these filters yet.</Text></Card>;
  if (s.suppressed) return <Card><Text style={F.body}>Results are hidden until at least {s.minCell} responses match these filters (currently {s.n}). This protects respondents' anonymity.</Text></Card>;
  const D = s.categorical[demo];
  const scaleLabels = sc => schema.scales[sc].points.map(p => p.label);
  const openItem = (it, g) => open({
    title: it.short, subtitle: `${g.label} · rank ${g.order.indexOf(it.id) + 1} of ${g.items.length}`,
    body: (
      <View style={{ gap: S.md }}>
        <Text style={[F.body, { color: C.text }]}>{it.label}</Text>
        <Columns values={it.dist} labels={scaleLabels(g.scale)} height={110} colorFor={(v, i) => DIV[i]} format={v => v} />
        <View>
          <KV k="Mean (95% CI)" v={`${fx(it.mean, 2)}  [${fx(it.ciLo, 2)}, ${fx(it.ciHi, 2)}]`} mono />
          <KV k="Median · IQR" v={`${fx(it.median, 1)} · ${fx(it.q1, 1)}–${fx(it.q3, 1)}`} mono />
          <KV k={it.reverse ? 'Concern (bottom-2 answers)' : 'Concern (top-2 answers)'} v={`${pc(it.concern)}  [${pc(it.concernLo)}, ${pc(it.concernHi)}]`} mono />
          <KV k="Consensus (Tastle–Wierman)" v={fx(it.consensus, 2)} mono />
          <KV k="Corrected item–total r" v={fx(it.itemTotal, 2)} mono />
          <KV k="Scale α if item deleted" v={fx(it.alphaIfDeleted, 2)} mono />
          <KV k="Answers" v={String(it.n)} mono />
        </View>
        <Text style={F.labelSm}>Concern is the share of answers on the worrying end of the scale. For positively worded statements that is the bottom two answers.</Text>
      </View>),
  });
  return (
    <View style={{ gap: S.lg }}>
      <ChartCard title="Who responded" sub={`n = ${s.n} · margin of error ±${Math.round(s.marginOfError * 100)} pts (95%)`}
        table={{ head: ['Group', 'n', '%'], rows: D.items.map(i => [i.label, i.count, pc(i.pct)]) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {A.demographics.map(k => <Chip key={k} label={s.categorical[k].label} active={demo === k} onPress={() => setDemo(k)} />)}
        </ScrollView>
        <Donut key={demo} data={D.items.filter(i => i.count > 0).map((i, k) => ({ label: i.label, value: i.count, color: CAT[k % CAT.length] }))} center={String(s.n)} centerSub="responses" />
      </ChartCard>

      {s.indices.filter(ix => ix.n > 0).map(ix => {
        const bd = ix.byDemo.find(b => b.q === (byDemo[ix.id] || A.demographics[0])) || ix.byDemo[0];
        const shown = bd ? bd.groups.filter(g => g.n > 0 && !g.suppressed) : [];
        const hidden = bd ? bd.groups.filter(g => g.suppressed) : [];
        return (
          <ChartCard key={ix.id} title={ix.label} sub={`Mean ${fx(ix.mean, 1)} [95% CI ${fx(ix.ciLo, 1)}–${fx(ix.ciHi, 1)}] · n = ${ix.n} · Cronbach α ${fx(ix.alpha, 2)}`}
            method={`A 0–100 composite of the respondent's answers (higher means ${ix.higherMeans}). Positively worded items are reversed so every item points the same way. Bands: ${ix.bands.map(b => b.label).join(' / ')}. Cronbach α measures how consistently the items hang together (0.7 or more is acceptable). Group differences use the Kruskal–Wallis test; groups with fewer than ${A.minCell} responses are hidden to protect anonymity.`}
            table={{ head: ['Band', 'n', '%'], rows: ix.bands.map(b => [b.label, b.count, pc(b.pct)]) }}>
            <Gauge value={ix.mean} label={`${ix.bands[ix.band].label} · median ${fx(ix.median, 0)} · IQR ${fx(ix.q1, 0)}–${fx(ix.q3, 0)}`} lowLabel="0 low" highLabel="100 high" />
            <RankedBars items={ix.bands.map(b => ({ key: b.label, label: b.label + ' band', value: b.pct, sub: String(b.count), color: BAND_COLOR[b.tone] }))} showCI={false} highlight={-1} />
            {ix.byDemo.length ? (
              <View style={{ gap: S.sm }}>
                <Text style={F.labelLg}>By group</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {ix.byDemo.map(b => <Chip key={b.q} label={b.label} active={bd && bd.q === b.q} onPress={() => setByDemo(Object.assign({}, byDemo, { [ix.id]: b.q }))} />)}
                </ScrollView>
                {shown.length ? <BoxPlots groups={shown} /> : <Text style={F.labelSm}>Not enough responses in any group yet.</Text>}
                {hidden.length ? <Text style={F.labelSm}>Hidden (fewer than {A.minCell} responses): {hidden.map(g => g.label).join(', ')}</Text> : null}
                {bd ? <Text style={F.labelSm}>Kruskal–Wallis {fp(bd.p)} · ε² {fx(bd.epsilon2, 2)} · q (BH) {fx(bd.qValue, 3)}: difference is {sig(bd.p)}.</Text> : null}
              </View>
            ) : null}
            {ix.links.map(l => <Text key={l.q} style={F.labelSm}>{ix.short} vs {l.label}: Spearman ρ = {fx(l.rho, 2)} ({fp(l.p)}, n = {l.n})</Text>)}
            {ix.drivers.length ? (
              <View style={{ gap: S.sm }}>
                <Text style={F.labelLg}>What moves with {ix.short.toLowerCase()}</Text>
                <RankedBars items={ix.drivers.slice(0, 6).map(d => ({ key: d.id, label: d.short, value: Math.max(0, d.rho || 0), sub: fp(d.p) }))} max={1} format={v => 'ρ ' + fx(v, 2)} showCI={false} color={M.color} />
                <Text style={F.labelSm}>Spearman rank correlation between each {ix.drivers[0].group.toLowerCase()} item and the index.</Text>
              </View>
            ) : null}
          </ChartCard>
        );
      })}

      {s.groups.map(g => {
        const mode = gmode[g.id] || 'concern';
        // sort by the number actually shown (concern share or raw mean), ties keep the engine's risk order
        const items = g.order.map((id, k) => ({ it: s.likert[id], k })).sort((x, y) => mode === 'mean'
          ? (y.it.mean - x.it.mean) || (x.k - y.k) : (y.it.concern - x.it.concern) || (x.k - y.k)).map(e => e.it);
        return (
          <ChartCard key={g.id} title={g.label} sub={`Tap a bar to drill in · Cronbach α ${fx(g.alpha, 2)} · ${g.nComplete} complete responses`}
            method={`Each bar is one statement. "Concern" is the share of answers on the worrying end of the scale (${g.concernLabel || 'top two answers'}; for positively worded statements, the bottom two answers), with a Wilson 95% interval. "Mean" is the average on the 1–5 scale with a t-based 95% interval. Bars are sorted by the value shown.`}
            table={{ head: ['Statement', 'Mean', 'Concern', 'Cons.'], rows: items.map(i => [i.short, fx(i.mean, 2), pc(i.concern), fx(i.consensus, 2)]) }}
            right={<View style={{ width: 150 }}><Segmented value={mode} onChange={v => setGmode(Object.assign({}, gmode, { [g.id]: v }))} options={[{ value: 'concern', label: 'Concern' }, { value: 'mean', label: 'Mean' }]} /></View>}>
            <RankedBars items={items.map(i => mode === 'mean'
              ? { key: i.id, label: i.concernShort, value: i.mean, lo: i.ciLo, hi: i.ciHi, raw: i }
              : { key: i.id, label: i.concernShort, value: i.concern, lo: i.concernLo, hi: i.concernHi, raw: i })}
              max={mode === 'mean' ? 5 : 1} format={mode === 'mean' ? v => fx(v, 2) : pc} color={M.color} onPress={it => openItem(it.raw, g)} />
            <Text style={F.labelLg}>Full answer distribution</Text>
            <LikertStack items={items.map(i => ({ id: i.id, label: i.short, dist: i.dist, right: pc(i.concern) }))} labels={scaleLabels(g.scale)} onPress={it => openItem(s.likert[it.id], g)} />
          </ChartCard>
        );
      })}

      {singles.length ? (
        <ChartCard title="Other answers" sub="Share of respondents choosing each option, with 95% intervals"
          table={single ? { head: ['Answer', 'n', '%', '95% CI'], rows: s.categorical[single].items.map(i => [i.label, i.count, pc(i.pct), `${pc(i.ciLo)}–${pc(i.ciHi)}`]) } : null}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {singles.map(k => <Chip key={k} label={s.categorical[k].label} active={single === k} onPress={() => setSingle(k)} />)}
          </ScrollView>
          {single ? <RankedBars key={single} items={s.categorical[single].items.map(i => ({ key: i.label, label: i.label, value: i.pct, lo: i.ciLo, hi: i.ciHi, sub: String(i.count) }))} color={M.color} highlight={-1} /> : null}
        </ChartCard>
      ) : null}

      {Object.keys(s.multi).map(k => {
        const mb = s.multi[k]; const ranked = mb.items.slice().sort((x, y) => y.count - x.count);
        return (
          <ChartCard key={k} title={mb.label} sub={`${mb.n} respondents · up to ${mb.maxSelect} choices each`}
            method="Share of respondents who picked each option. Pairs shows options most often chosen together; lift above 1 means they are picked together more often than chance."
            table={{ head: ['Option', 'n', '%'], rows: ranked.map(i => [i.label, i.count, pc(i.pct)]) }}>
            <RankedBars items={ranked.filter(i => i.count > 0).map(i => ({ key: i.label, label: i.label, value: i.pct, lo: i.ciLo, hi: i.ciHi, sub: String(i.count) }))} color={CAT[3]} />
            {mb.pairs.length ? <Text style={F.labelSm}>Often chosen together: {mb.pairs.slice(0, 3).map(p => `${p.a} + ${p.b} (${p.count}, lift ${fx(p.lift, 1)})`).join(' · ')}</Text> : null}
          </ChartCard>
        );
      })}

      {Object.keys(s.text).filter(k => s.text[k].themes.length).map(k => (
        <ChartCard key={k} title="Themes in written comments" sub={`${s.text[k].n} comments · dictionary-based theme coding (comments themselves are not shown)`}>
          <RankedBars items={s.text[k].themes.slice(0, 8).map(t => ({ key: t.theme, label: t.theme, value: t.pct, sub: String(t.count) }))} color={CAT[2]} showCI={false} />
        </ChartCard>
      ))}

      <SectionTitle title="Survey insights" sub={`${list.length} findings`} />
      {list.map(i => <InsightCard key={i.id} ins={i} />)}
    </View>
  );
}

// ======================= INCIDENTS (inadvertent firing) =======================
function IncidentTab({ a, list, schema, M, go, open }) {
  const [split, setSplit] = useState('severity');
  const [expanded, setExpanded] = useState(null);
  if (!a || !a.n) return (
    <View style={{ gap: S.lg }}>
      <Card><Text style={F.body}>No incident reports in this period.</Text></Card>
      <ReportCta go={go} M={M} />
    </View>
  );
  const fields = {}; schema.report.fields.forEach(f => { fields[f.id] = f; });
  const splitData = split === 'severity' ? a.severity : (a.breakdowns.find(b => b.field === split) || a.breakdowns[0]).items;
  const colorOf = (lbl, k) => split === 'severity' ? FIRING_SEVERITY_COLOR[lbl] : CAT[k % CAT.length];
  const t = a.temporal, tr = a.trend, rk = a.risk;
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Reported incidents" value={a.n} icon="report" color={C.alert} />
        <Kpi label="Serious or fatal" value={a.critical} icon="emergency" color={C.alert} sub={`${pc(a.injuryRate)} caused injury`} />
        <Kpi label="People injured" value={a.casualties} icon="personal-injury" color={C.warning} sub={`${a.rounds} rounds discharged`} />
        <Kpi label="Days since last serious" value={tr.daysSinceLastCritical === null ? '–' : tr.daysSinceLastCritical} icon="timer" sub={tr.daysSinceLastCritical === null ? 'none recorded' : `a report every ${fx(tr.meanGapDays, 1)} days`} />
      </View>
      <ReportCta go={go} M={M} />

      <ChartCard title="Breakdown" sub="Tap a category"
        table={{ head: ['Category', 'n', '%', '95% CI'], rows: splitData.map(i => [i.label, i.count, pc(i.pct), `${pc(i.ciLo)}–${pc(i.ciHi)}`]) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          <Chip label="Outcome" active={split === 'severity'} onPress={() => setSplit('severity')} color={C.alert} />
          {a.breakdowns.map(b => <Chip key={b.field} label={b.label} active={split === b.field} onPress={() => setSplit(b.field)} />)}
        </ScrollView>
        <Donut key={split} data={splitData.filter(i => i.count > 0).map((i, k) => ({ label: i.label, value: i.count, color: colorOf(i.label, k) }))} center={String(a.n)} centerSub="reports" />
        <Text style={F.labelSm}>Severity-weighted harm = {fx(a.harmTotal, 0)} ({a.severity.map(s => `${s.label} ${s.weight}`).join(' · ')})</Text>
      </ChartCard>

      {rk ? (
        <ChartCard title="Clearing drill and injury" sub={`Relative risk ${fx(rk.rr, 2)} [95% CI ${fx(rk.lo, 2)}–${fx(rk.hi, 2)}] · Fisher ${fp(rk.p)}`}
          method="Compares the share of incidents that caused injury when the clearing drill was skipped against when it was done (incidents marked Unknown are excluded). Relative risk uses the Katz log interval; Fisher's exact test suits small counts.">
          <Text style={[F.body, { color: C.text }]}>Injury in {pc(rk.riskExposed)} of incidents where {rk.label} ({rk.nExposed} incidents) against {pc(rk.riskUnexposed)} where it was done ({rk.nUnexposed}).</Text>
          <Text style={F.labelSm}>{rk.p < 0.05 ? 'The difference is statistically significant.' : 'Not statistically significant yet: more reports are needed.'}</Text>
        </ChartCard>
      ) : null}

      <ChartCard title="When do incidents happen?" sub={`Circular mean ${fmtClock(t.circular.meanHour)} · Rayleigh ${fp(t.circular.p)} · peak ${String(t.peakWindow.start).padStart(2, '0')}:00–${String(t.peakWindow.end).padStart(2, '0')}:00`}
        method="Time of day is circular (23:00 is next to 01:00), so the circular mean and the Rayleigh test are used. The after-dark share is compared with the 11/24 expected if incidents were spread evenly over the day."
        table={{ head: ['Period', 'Incidents'], rows: PERIODS.map((p, i) => [p, t.byPeriod[i]]).concat(DOW.map((d, i) => [d, t.byDow[i]])) }}>
        <Clock24 byHour={t.byHour} meanHour={t.circular.meanHour} R={t.circular.R} />
        <Columns values={t.byPeriod} labels={['Night', 'Morning', 'Afternoon', 'Evening']} height={90} highlight={t.byPeriod.indexOf(Math.max(...t.byPeriod))} />
        <Text style={F.labelSm}>After-dark share {pc(t.darkShare)} vs {pc(t.darkExpectedShare)} expected ({fp(t.darkP)})</Text>
      </ChartCard>

      <ChartCard title="Monthly trend" sub={`Last 6 months · slope ${tr.slope >= 0 ? '+' : ''}${fx(tr.slope, 2)}/month (${fp(tr.p)})`}
        method="Ordinary-least-squares line through monthly counts; with few months it is indicative only. Last-30 against previous-30 days gives an early warning."
        table={{ head: ['Month', 'Incidents'], rows: tr.months.map((m, i) => [m, tr.counts[i]]) }}>
        <Columns values={tr.counts} labels={tr.months.map(m => MONTHS[Number(m.slice(5)) - 1])} height={110} highlight={tr.counts.length - 1} />
        <View style={{ flexDirection: 'row', gap: S.sm }}>
          <Badge text={`${tr.last30} in last 30 days`} tone={tr.last30 > tr.prev30 ? 'warning' : 'positive'} icon={tr.last30 > tr.prev30 ? 'trending-up' : 'trending-down'} />
          <Badge text={`${tr.prev30} in previous 30`} tone="info" />
        </View>
      </ChartCard>

      {a.themes.length ? (
        <ChartCard title="What reports describe" sub="Theme coding of incident narratives">
          <RankedBars items={a.themes.slice(0, 6).map(th => ({ key: th.theme, label: th.theme, value: th.pct, sub: String(th.count) }))} color={CAT[2]} showCI={false} />
          <Text style={F.labelSm}>Reporting: {pc(a.reporting.anonymousPct)} anonymous · {pc(a.reporting.withPhotoPct)} with photo{a.reporting.medianLagHours !== null ? ` · median delay ${fx(a.reporting.medianLagHours, 1)} h` : ''}</Text>
        </ChartCard>
      ) : null}

      <SectionTitle title="Recent incident reports" sub="Tap to expand" />
      {a.recent.map(r => (
        <PressableScale key={r.id || r.incidentAt} scaleTo={0.98} onPress={() => setExpanded(expanded === r.id ? null : r.id)} style={{ borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, padding: S.md, gap: 6, backgroundColor: C.white }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: FIRING_SEVERITY_COLOR[r.fields.severity] || C.outline }} />
            <Text style={[F.labelLg, { flex: 1 }]} numberOfLines={1}>{r.fields.locationType}{r.place ? ' · ' + r.place : ''}</Text>
            <Text style={[F.labelSm, { color: FIRING_SEVERITY_COLOR[r.fields.severity] || C.outline }]}>{String(r.fields.severity || '').toUpperCase()}</Text>
          </View>
          <Text style={F.label}>{new Date(r.incidentAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · {r.fields.weaponType} · {r.fields.activity}</Text>
          <Text style={F.label}>Cause: {r.fields.suspectedCause} · defect found: {r.fields.weaponDefect} · clearing drill: {r.fields.clearingDrill}</Text>
          <Text style={[F.body, { color: C.text }]} numberOfLines={expanded === r.id ? undefined : 2}>{r.description}</Text>
          <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'center' }}>
            <Icon name={r.anonymous ? 'visibility-off' : 'person'} size={14} color={C.outline} /><Text style={F.labelSm}>{r.reporter}</Text>
            {r.hasPhoto ? <><Icon name="photo" size={14} color={C.outline} /><Text style={F.labelSm}>Photo</Text></> : null}
            <Text style={[F.mono, { marginLeft: 'auto', color: C.outline, fontSize: 10 }]}>{r.id}</Text>
          </View>
        </PressableScale>
      ))}

      <SectionTitle title="Incident insights" sub={`${list.length} findings`} />
      {list.map(i => <InsightCard key={i.id} ins={i} />)}
    </View>
  );
}

function ReportCta({ go, M }) {
  return (
    <Card style={{ backgroundColor: C.alertContainer, borderColor: '#FCA5A5', flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      <Icon name="add-alert" color={C.alert} />
      <Text style={[F.body, { flex: 1, color: C.onAlertContainer }]}>Inadvertent discharge? File a report and these insights update instantly.</Text>
      <PressableScale onPress={() => go(M.report)} style={{ backgroundColor: C.alert, borderRadius: R.md, paddingHorizontal: S.md, paddingVertical: S.sm }}><Text style={[F.labelLg, { color: C.white }]}>Report</Text></PressableScale>
    </Card>
  );
}
