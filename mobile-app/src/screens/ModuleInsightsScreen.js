import React, { useState, useRef, useEffect } from 'react';
import { ScrollView, View, Text, RefreshControl } from 'react-native';
import { useData } from '../store/DataContext';
import { C, F, S, R, DIV, FIRING_SEVERITY_COLOR } from '../theme';
import { AppHeader, Card, Icon, Chip, Segmented, Sheet, KV, Badge, PressableScale, SectionTitle } from '../components/ui';
import { RankedBars, BandBar, Columns } from '../charts';
import { ChartCard, Kpi, LivePill, Findings, Empty, TrendBadges, MoreButton, RECENT, MONTHS, PERIOD_LABELS, hh, score } from './InsightsScreen';
import { MODULES } from '../modules';
import { fx, pc } from '../engine/insights';
import { PERIODS, DOW } from '../engine/accident';

const byCount = list => list.slice().sort((x, y) => y.count - x.count);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Analytics for the Mental Health and Inadvertent Firing modules (generic, schema-driven)
export default function ModuleInsightsScreen({ go, module, params }) {
  const M = MODULES[module]; const schema = M.schema; const A = schema.analytics;
  const { moduleInsights, modFilters, setModFilter, sync, doSync, mental } = useData();
  const ins = moduleInsights(module); const flt = modFilters[module];
  const [tab, setTab] = useState(params && params.tab && (params.tab !== 'incident' || M.reports) ? params.tab : 'overview');
  const [refreshing, setRefreshing] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [sheet, setSheet] = useState(null);
  const scroll = useRef(null);
  // a new tab starts at its top, not at the scroll position of the previous tab
  useEffect(() => { if (scroll.current) scroll.current.scrollTo({ y: 0, animated: false }); }, [tab]);
  const groupQ = schema.sections.reduce((acc, s) => acc.concat(s.questions), []).find(q => q.id === A.filterField);
  const nf = (flt.group !== 'all' ? 1 : 0) + (flt.days ? 1 : 0);
  // no survey results: mental-health figures are published only in complete batches, so after 1 to 4 new
  // responses "no responses yet" would look as if they had been lost
  const noSurvey = module === 'mental' ? mentalNotYet(mental) : nf ? 'No survey responses match these filters.' : 'No survey responses yet.';
  const tabs = [{ value: 'overview', label: 'Overview', icon: 'dashboard' }, { value: 'survey', label: 'Survey', icon: 'assignment' }];
  if (M.reports) tabs.push({ value: 'incident', label: 'Incidents', icon: 'report' });

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker={M.title + ' analytics'} title="Data Insights" onBack={() => go(M.home)} right={<LivePill sync={sync} />}>
        <View style={{ marginTop: S.md }}>
          <Segmented value={tab} onChange={setTab} options={tabs} accent={tab === 'incident' ? C.alert : C.primary} />
        </View>
      </AppHeader>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 48 }} stickyHeaderIndices={[0]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await doSync({ announce: true }); setRefreshing(false); }} />}>
        {module === 'mental' ? (
          // no filters for mental health: comparing a filtered view with the unfiltered one could isolate one person's answers
          <View style={{ backgroundColor: C.white, paddingBottom: S.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: S.md, borderRadius: R.lg, backgroundColor: '#CCFBF1', borderWidth: 1, borderColor: '#99F6E4' }}>
              <Icon name="verified-user" color="#0F766E" />
              <Text style={[F.labelSm, { flex: 1, color: '#134E4A' }]}>All responses, all time. Figures update after every {mental.batch} new responses and there are no filters, so no one can be identified.</Text>
            </View>
          </View>
        ) : (
        <View style={{ backgroundColor: C.white, paddingBottom: S.sm }}>
          <PressableScale onPress={() => setShowFilters(!showFilters)} scaleTo={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: S.md, borderRadius: R.lg, backgroundColor: C.card, borderWidth: 1, borderColor: C.outlineVariant }}>
            <Icon name="filter-list" color={C.primary} />
            <Text style={[F.labelLg, { flex: 1 }]}>Filters{nf ? ` · ${nf} active` : ''}</Text>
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
              <Text style={F.labelSm}>The rank filter applies to the survey; the date filter applies to {M.reports ? 'the survey and incident reports' : 'the survey'}.</Text>
            </View>
          ) : null}
        </View>
        )}
        {tab === 'overview' ? <Overview ins={ins} M={M} schema={schema} setTab={setTab} filtered={nf > 0} mentalEmpty={module === 'mental' ? noSurvey : null} /> : null}
        {tab === 'survey' ? <SurveyTab s={ins.survey} schema={schema} M={M} open={setSheet} filtered={nf > 0} emptyText={noSurvey} /> : null}
        {tab === 'incident' && M.reports ? <IncidentTab a={ins.incident} M={M} go={go} open={setSheet} dated={!!flt.days} /> : null}
        {sync.message ? <Text style={[F.labelSm, { textAlign: 'center' }]}>{sync.message}</Text> : null}
      </ScrollView>
      <Sheet visible={!!sheet} onClose={() => setSheet(null)} title={sheet && sheet.title} subtitle={sheet && sheet.subtitle}>{sheet && sheet.body}</Sheet>
    </View>
  );
}

// mental health before its first published batch; m is useData().mental (received/published are null until known)
function mentalNotYet(m) {
  const got = m.received !== null && m.published !== null ? m.received - m.published : 0;
  return `No figures yet. They are published after every ${m.batch} responses, so no one's answers can be singled out.` +
    (got > 0 && got < m.batch ? ` ${got} received so far; ${m.batch - got} more needed.` : '');
}

// ======================= OVERVIEW =======================
function Overview({ ins, M, schema, setTab, filtered, mentalEmpty }) {
  const s = ins.survey, a = ins.incident, L = ins.insights, m = schema.meta.module;
  const defs = schema.analytics.indices || [];
  const ixs = s.n && !s.suppressed ? (s.indices || []).filter(ix => ix.n && ix.bands) : [];
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Survey responses" value={s.n || 0} icon="fact-check" color={M.color} onPress={() => setTab('survey')} />
        {a ? <Kpi label="Incident reports" value={a.n || 0} icon="report" color={C.alert} onPress={() => setTab('incident')} /> : null}
        {a && a.n ? <Kpi label="Serious or fatal" value={a.critical} icon="emergency" color={C.alert} sub={`${pc(a.injuryRate)} caused injury`} onPress={() => setTab('incident')} /> : null}
      </View>
      {s.suppressed ? <Empty text={`Survey results are hidden until at least ${s.minCell} responses ${filtered ? 'match the filters' : 'are in'} (currently ${s.n}). This protects respondents' anonymity.`} /> : null}
      {!s.n && mentalEmpty ? <Empty text={mentalEmpty} /> : null}
      {ixs.map(ix => <IndexCard key={ix.id} ix={ix} def={defs.find(d => d.id === ix.id)} M={M} />)}
      <Findings list={L.cross.concat(L.survey, L.incident)} hide={id => (!!mentalEmpty && id === m + '-s-empty') || ixs.some(ix => id === m + '-ix-' + ix.id)} />
    </View>
  );
}

// one 0-100 score with its Low / Moderate / High bands; the band limits come from the module schema
function IndexCard({ ix, def, M }) {
  const cut = def ? def.bands.map(b => b.max) : [];
  const ranges = ix.bands.map((b, i) => i === 0 ? `${b.label}: under ${cut[0]}` : i === ix.bands.length - 1 ? `${b.label}: ${cut[i - 1]} and above` : `${b.label}: ${cut[i - 1]} to under ${cut[i]}`);
  const band = ix.bands[ix.band] || ix.bands[0];
  return (
    <ChartCard title={ix.label} sub={`0 to 100 · higher means ${ix.higherMeans} · ${plural(ix.n, 'respondent')}`}
      note={`Each respondent's answers to ${def ? def.items.length + ' questions' : 'the questions'} behind this score, scaled from 0 to 100. ${cut.length ? ranges.join('. ') + '.' : ''}`}
      table={{ head: ['Band', 'People', '%'], rows: ix.bands.map(b => [b.label, b.count, pc(b.pct)]) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, flexWrap: 'wrap' }}>
        <Text style={[F.metric, { color: M.color }]}>{score(ix.mean)}<Text style={[F.label, { fontFamily: undefined }]}> /100 average</Text></Text>
        <Badge text={band.label} tone={band.tone} />
      </View>
      <BandBar bands={ix.bands} />
    </ChartCard>
  );
}

// ======================= SURVEY =======================
function SurveyTab({ s, schema, M, open, filtered, emptyText }) {
  const A = schema.analytics;
  const [demo, setDemo] = useState(A.demographics[0]);
  const singles = Object.keys((s && s.categorical) || {}).filter(k => A.demographics.indexOf(k) < 0);
  const [singlePick, setSingle] = useState(null);
  const single = singlePick && singles.indexOf(singlePick) >= 0 ? singlePick : singles[0];
  if (!s || !s.n) return <Empty text={emptyText} />;
  if (s.suppressed) return <Empty text={`Results are hidden until at least ${s.minCell} responses ${filtered ? 'match these filters' : 'are in'} (currently ${s.n}). This protects respondents' anonymity.`} />;
  const demos = A.demographics.filter(k => s.categorical[k]);
  const D = s.categorical[demos.indexOf(demo) >= 0 ? demo : demos[0]];
  const scaleLabels = sc => schema.scales[sc].points.map(p => p.label);
  const openItem = (it, list, g) => open({
    title: it.short, subtitle: `${g.label} · ${list.indexOf(it) + 1} of ${list.length}`,
    body: (
      <View style={{ gap: S.md }}>
        <Text style={[F.body, { color: C.text }]}>{it.label}</Text>
        {/* warm colours on the worrying end (the top two answers, or the bottom two for a reversed item), cool on the other */}
        <Columns values={it.dist} labels={scaleLabels(g.scale)} height={120} colorFor={(v, i) => (it.reverse ? DIV[i] : DIV[4 - i])} unit="answers" />
        <View>
          <KV k="At the worrying end" v={pc(it.concern)} mono />
          <KV k="Answers" v={String(it.n)} mono />
        </View>
      </View>),
  });
  return (
    <View style={{ gap: S.lg }}>
      {D ? (
        <ChartCard title="Who responded" sub={plural(s.n, 'response')}
          table={{ head: [D.label, 'People', '%'], rows: D.items.map(i => [i.label, i.count, pc(i.pct)]) }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {demos.map(k => <Chip key={k} label={s.categorical[k].label} active={D.id === k} onPress={() => setDemo(k)} />)}
          </ScrollView>
          <RankedBars key={D.id} items={D.items.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count) }))} color={M.color} highlight={-1} />
        </ChartCard>
      ) : null}

      {s.groups.map(g => {
        // most worrying first; ties keep the engine's order
        const items = g.order.map((id, k) => ({ it: s.likert[id], k })).sort((x, y) => (y.it.concern - x.it.concern) || (x.k - y.k)).map(e => e.it);
        return (
          <ChartCard key={g.id} title={g.label} sub="Share of respondents at the worrying end · tap a bar for all answers"
            note={`Counted as worrying: ${g.concernLabel || 'the two answers at the worrying end'}. For positively worded statements, the two answers at the other end count instead.`}
            table={{ head: ['Statement', 'Worrying', 'Answers'], rows: items.map(i => [i.short, pc(i.concern), String(i.n)]) }}>
            <RankedBars items={items.map(i => ({ key: i.id, label: i.concernShort, value: i.concern, raw: i }))} color={M.color} onPress={it => openItem(it.raw, items, g)} limit={8} />
          </ChartCard>
        );
      })}

      {single ? (
        <ChartCard title="Other answers" sub="Share of respondents choosing each answer"
          table={{ head: ['Answer', 'People', '%'], rows: s.categorical[single].items.map(i => [i.label, i.count, pc(i.pct)]) }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {singles.map(k => <Chip key={k} label={s.categorical[k].label} active={single === k} onPress={() => setSingle(k)} />)}
          </ScrollView>
          <RankedBars key={single} items={s.categorical[single].items.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count) }))} color={M.color} highlight={-1} />
        </ChartCard>
      ) : null}

      {Object.keys(s.multi).map(k => {
        const mb = s.multi[k]; const ranked = byCount(mb.items);
        return (
          <ChartCard key={k} title={mb.label} sub={`${plural(mb.n, 'respondent')} · up to ${mb.maxSelect} choices each`}
            table={{ head: ['Option', 'People', '%'], rows: ranked.map(i => [i.label, i.count, pc(i.pct)]) }}>
            <RankedBars items={ranked.filter(i => i.count > 0).map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count) }))} color={M.color} limit={8} />
          </ChartCard>
        );
      })}

      {Object.keys(s.text).filter(k => s.text[k].themes.length).map(k => (
        <ChartCard key={k} title="Themes in written comments" sub={`${plural(s.text[k].n, 'comment')}, grouped by theme · the comments themselves are not shown`}
          table={{ head: ['Theme', 'Comments', '%'], rows: s.text[k].themes.map(t => [t.theme, t.count, pc(t.pct)]) }}>
          <RankedBars items={s.text[k].themes.slice(0, 8).map(t => ({ key: t.theme, label: t.theme, value: t.pct, sub: String(t.count) }))} color={M.color} />
        </ChartCard>
      ))}
    </View>
  );
}

// ======================= INCIDENTS (inadvertent firing) =======================
function IncidentTab({ a, M, go, open, dated }) {
  const [split, setSplit] = useState('severity');
  const [expanded, setExpanded] = useState(null);
  const [allRecent, setAllRecent] = useState(false);
  if (!a || !a.n) return (
    <View style={{ gap: S.lg }}>
      <Empty text={dated ? 'No incident reports in this period.' : 'No incident reports yet.'} />
      <ReportCta go={go} M={M} />
    </View>
  );
  const bd = a.breakdowns.find(b => b.field === split);
  const splitData = split === 'severity' || !bd ? a.severity : byCount(bd.items);
  const splitLabel = split === 'severity' || !bd ? 'Outcome' : bd.label;
  const t = a.temporal, tr = a.trend, rk = a.risk;
  return (
    <View style={{ gap: S.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        <Kpi label="Reported incidents" value={a.n} icon="report" color={C.alert} />
        <Kpi label="Serious or fatal" value={a.critical} icon="emergency" color={C.alert} sub={`${pc(a.injuryRate)} caused injury`} />
        <Kpi label="People injured" value={a.casualties} icon="personal-injury" color={C.warning} sub={`${a.rounds} round${a.rounds === 1 ? '' : 's'} fired`} />
        <Kpi label="Days since last serious" value={tr.daysSinceLastCritical === null ? '–' : tr.daysSinceLastCritical} icon="timer" sub={tr.daysSinceLastCritical === null ? 'none recorded' : undefined} />
      </View>
      <ReportCta go={go} M={M} />

      <ChartCard title="Breakdown of reports" sub="Share of reports in each group"
        table={{ head: [splitLabel, 'Reports', '%'], rows: splitData.map(i => [i.label, i.count, pc(i.pct)]) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          <Chip label="Outcome" active={split === 'severity'} onPress={() => setSplit('severity')} color={C.alert} />
          {a.breakdowns.map(b => <Chip key={b.field} label={b.label} active={split === b.field} onPress={() => setSplit(b.field)} />)}
        </ScrollView>
        <RankedBars key={split} items={splitData.map(i => ({ key: i.label, label: i.label, value: i.pct, sub: String(i.count), color: split === 'severity' ? FIRING_SEVERITY_COLOR[i.label] : undefined }))} color={M.color} highlight={split === 'severity' ? -1 : 0} />
      </ChartCard>

      {rk ? (
        <ChartCard title="Clearing drill and injury" sub="Share of incidents that caused an injury · incidents marked Unknown are left out"
          table={{ head: ['Clearing drill', 'Incidents', 'With injury', '%'], rows: [['When ' + rk.label, rk.nExposed, rk.a, pc(rk.riskExposed)], ['Otherwise', rk.nUnexposed, rk.c, pc(rk.riskUnexposed)]] }}>
          <RankedBars items={[{ key: 'x', label: 'When ' + rk.label, value: rk.riskExposed, sub: `${rk.a} of ${rk.nExposed}` }, { key: 'u', label: 'Otherwise', value: rk.riskUnexposed, sub: `${rk.c} of ${rk.nUnexposed}` }]} color={M.color} highlight={-1} />
          <Text style={F.labelSm}>{rk.p < 0.05 ? 'This difference is unlikely to be chance.' : 'There are not enough reports yet to be sure of this difference.'}</Text>
        </ChartCard>
      ) : null}

      <ChartCard title="When incidents happen" sub={`Busiest 3 hours: ${hh(t.peakWindow.start)}–${hh(t.peakWindow.end)} · ${pc(t.peakWindow.share)} of incidents`}
        table={{ head: ['Time', 'Incidents'], rows: PERIODS.map((p, i) => [p, t.byPeriod[i]]).concat(DOW.map((d, i) => [d, t.byDow[i]])) }}>
        <Columns values={t.byPeriod} labels={PERIOD_LABELS} height={100} highlight={t.byPeriod.indexOf(Math.max(...t.byPeriod))} unit="incidents" />
        <Text style={F.labelLg}>Day of week</Text>
        <Columns values={t.byDow} labels={DOW} height={90} highlight={t.byDow.indexOf(Math.max(...t.byDow))} unit="incidents" />
        <Text style={F.labelSm}>After dark (19:00–06:00): {pc(t.darkShare)} of incidents</Text>
      </ChartCard>

      <ChartCard title="Incidents per month" sub="Last 6 months"
        table={{ head: ['Month', 'Incidents'], rows: tr.months.map((m, i) => [m, tr.counts[i]]) }}>
        <Columns values={tr.counts} labels={tr.months.map(m => MONTHS[Number(m.slice(5)) - 1])} height={110} highlight={tr.counts.length - 1} unit="incidents" />
        <TrendBadges tr={tr} />
      </ChartCard>

      {a.themes.length ? (
        <ChartCard title="What reports describe" sub="Incident descriptions, grouped by theme"
          table={{ head: ['Theme', 'Reports', '%'], rows: a.themes.map(th => [th.theme, th.count, pc(th.pct)]) }}>
          <RankedBars items={a.themes.slice(0, 6).map(th => ({ key: th.theme, label: th.theme, value: th.pct, sub: String(th.count) }))} color={M.color} />
          <Text style={F.labelSm}>{pc(a.reporting.anonymousPct)} reported anonymously · {pc(a.reporting.withPhotoPct)} with a photo{a.reporting.medianLagHours !== null && isFinite(a.reporting.medianLagHours) ? ` · reported after ${fx(a.reporting.medianLagHours, 1)} h (typical)` : ''}</Text>
        </ChartCard>
      ) : null}

      <SectionTitle title="Recent incident reports" sub="Tap to read in full" />
      {a.recent.slice(0, allRecent ? undefined : RECENT).map(r => (
        <PressableScale key={r.id || r.incidentAt} scaleTo={0.98} onPress={() => setExpanded(expanded === (r.id || r.incidentAt) ? null : (r.id || r.incidentAt))} style={{ borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, padding: S.md, gap: 6, backgroundColor: C.white }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: FIRING_SEVERITY_COLOR[r.fields.severity] || C.outline }} />
            <Text style={[F.labelLg, { flex: 1 }]} numberOfLines={1}>{r.fields.locationType}{r.place ? ' · ' + r.place : ''}</Text>
            <Text style={[F.labelSm, { color: C.text }]}>{String(r.fields.severity || '').toUpperCase()}</Text>
          </View>
          <Text style={F.label}>{new Date(r.incidentAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · {r.fields.weaponType} · {r.fields.activity}</Text>
          <Text style={F.label}>Cause: {r.fields.suspectedCause} · defect found: {r.fields.weaponDefect} · clearing drill: {r.fields.clearingDrill}</Text>
          <Text style={[F.body, { color: C.text }]} numberOfLines={expanded === (r.id || r.incidentAt) ? undefined : 2}>{r.description}</Text>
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

function ReportCta({ go, M }) {
  return (
    <Card style={{ backgroundColor: C.alertContainer, borderColor: '#FCA5A5', flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      <Icon name="add-alert" color={C.alert} />
      <Text style={[F.body, { flex: 1, color: C.onAlertContainer }]}>Inadvertent discharge? File a report and these figures update straight away.</Text>
      <PressableScale onPress={() => go(M.report)} style={{ backgroundColor: C.alert, borderRadius: R.md, paddingHorizontal: S.md, paddingVertical: S.sm }}><Text style={[F.labelLg, { color: C.white }]}>Report</Text></PressableScale>
    </Card>
  );
}
