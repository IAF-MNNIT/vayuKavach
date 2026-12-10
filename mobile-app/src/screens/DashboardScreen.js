import React from 'react';
import { ScrollView, View, Text, RefreshControl, useWindowDimensions } from 'react-native';
import { useData } from '../store/DataContext';
import { C, F, S, R, SEVERITY_COLOR } from '../theme';
import { AppHeader, Card, Button, Icon, AnimatedNumber, PulseDot, PressableScale, Badge, SectionTitle } from '../components/ui';
import { Sparkline } from '../charts';
import InsightCard from '../components/InsightCard';
import { GradientFill, Glow, Stagger, Glide } from '../components/motion';

export default function DashboardScreen({ go }) {
  const { insights, surveys, accidents, sync, doSync, pending } = useData();
  const { width } = useWindowDimensions();
  const [refreshing, setRefreshing] = React.useState(false);
  const s = insights.survey, a = insights.accident;

  // submissions per week (last 8 weeks) for sparklines
  const weekly = (list, key) => {
    const now = Date.now(); const b = new Array(8).fill(0);
    list.forEach(r => { const t = Date.parse(r[key]); const w = Math.floor((now - t) / (7 * 86400000)); if (w >= 0 && w < 8) b[7 - w]++; });
    return b;
  };
  const thisWeek = surveys.filter(r => Date.now() - Date.parse(r.timestamp) < 7 * 86400000).length;
  const ri = s.riskIndex;
  const topHot = a.hotspots ? a.hotspots[0] : null;
  const online = sync.status === 'online';

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Module" title="Road Safety" onBack={() => go('home')} right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
          <PressableScale onPress={() => go('settings')} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: S.sm, height: 30, borderRadius: R.full, backgroundColor: C.primary, borderWidth: 1, borderColor: 'rgba(56,189,248,0.4)' }}>
            {online ? <PulseDot size={6} /> : <Icon name="cloud-off" size={14} color="#FCD34D" />}
            <Text style={[F.labelSm, { color: C.white }]}>{online ? 'Live' : sync.status === 'syncing' ? 'Sync…' : 'Offline'}</Text>
          </PressableScale>
          <PressableScale onPress={() => go('settings')} accessibilityLabel="Settings"><Icon name="settings" color={C.white} /></PressableScale>
        </View>
      } />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.xl, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await doSync({ announce: true }); setRefreshing(false); }} />}>
        <Stagger>
        <View style={{ gap: 4, padding: S.lg, borderRadius: R.xl, overflow: 'hidden', elevation: 3 }}>
          <GradientFill colors={['#00308F', '#1D4ED8', '#38BDF8']} />
          <Glow color="#FFFFFF" opacity={0.2} cx="95%" cy="0%" r="70%" />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, marginBottom: 4 }}>
            <View style={{ width: 70, height: 26, justifyContent: 'center' }}><Glide width={50} duration={3000}><Icon name="directions-car" size={22} color={C.white} /></Glide></View>
            <View style={{ flex: 1, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.35)' }} />
          </View>
          <Text style={[F.display, { color: C.white }]}>Personnel Survey & Road Safety Portal</Text>
          <Text style={[F.body, { color: '#E0F2FE' }]}>Standardised field data collection and command-level analytics for two-wheeler and four-wheeler safety outside AF Campus.</Text>
        </View>

        <View style={{ gap: S.md }}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={[F.label, { textTransform: 'uppercase' }]}>Total responses collected</Text>
              <Icon name="fact-check" color={C.primary} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 4 }}>
              <View>
                <AnimatedNumber value={surveys.length} style={F.metric} />
                <Text style={[F.labelSm, { color: C.success }]}>+{thisWeek} this week · ±{Math.round((s.marginOfError || 0) * 100)} pt margin</Text>
              </View>
              <Sparkline values={weekly(surveys, 'timestamp')} color={C.royal} />
            </View>
          </Card>
          <View style={{ flexDirection: 'row', gap: S.md }}>
            <Card style={{ flex: 1 }} onPress={() => go('insights', { tab: 'accident' })}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={[F.label, { textTransform: 'uppercase' }]}>Accidents</Text><Icon name="report" size={18} color={C.alert} /></View>
              <AnimatedNumber value={accidents.length} style={[F.metric, { marginTop: 6 }]} />
              <Text style={[F.labelSm, { color: C.alert }]}>{a.severity ? a.severity[2].count : 0} critical</Text>
            </Card>
            <Card style={{ flex: 1 }} onPress={() => go('insights', { tab: 'survey' })}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={[F.label, { textTransform: 'uppercase' }]}>Risk index</Text><Icon name="speed" size={18} color={C.warning} /></View>
              <AnimatedNumber value={ri ? ri.mean : 0} style={[F.metric, { marginTop: 6 }]} suffix="" />
              <Text style={F.labelSm}>outside vs {ri ? Math.round(ri.insideMean) : 0} inside</Text>
            </Card>
          </View>
        </View>

        <View style={{ gap: S.md }}>
          <Button title="Start New Survey" icon="assignment-turned-in" onPress={() => go('survey')} />
          <Button title="Report a Road Accident" icon="report" variant="alert" onPress={() => go('report')} />
          <Button title="View Data Insights" icon="insights" variant="secondary" onPress={() => go('insights')} />
        </View>

        <View>
          <SectionTitle title="Key findings" sub="Swipe · tap a card for the statistical evidence" right={<PressableScale onPress={() => go('insights')}><Text style={[F.labelLg, { color: C.primary }]}>All →</Text></PressableScale>} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={width * 0.82 + S.md} decelerationRate="fast" contentContainerStyle={{ gap: S.md, paddingRight: S.lg }}>
            {insights.insights.top.map(i => <InsightCard key={i.id} ins={i} compact width={width * 0.82} />)}
          </ScrollView>
        </View>

        {topHot ? (
          <Card accent={C.alert} onPress={() => go('insights', { tab: 'accident' })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
              <Icon name="place" color={C.alert} />
              <View style={{ flex: 1 }}>
                <Text style={F.label}>TOP HOTSPOT</Text>
                <Text style={F.title}>{topHot.location}</Text>
                <Text style={F.body}>{topHot.count} reports · EPDO {topHot.epdo} · {topHot.critical} critical</Text>
              </View>
              <Badge text={topHot.tag} tone={topHot.tag === 'HIGH RISK' ? 'critical' : 'warning'} />
            </View>
          </Card>
        ) : null}

        <View style={{ gap: S.sm }}>
          <SectionTitle title="Active questionnaire" right={<Text style={[F.label, { color: C.primary }]}>20 Questions · 4 Steps</Text>} />
          <Card style={{ backgroundColor: C.white }}>
            <View style={{ flexDirection: 'row', gap: S.sm }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={F.title}>Road Traffic Accident Causes Survey</Text>
                <Text style={F.body}>For two-wheeler and four-wheeler drivers outside AF Campus or while on leave.</Text>
              </View>
              <View style={{ backgroundColor: C.primaryContainer, borderRadius: R.full, paddingHorizontal: S.sm, height: 24, justifyContent: 'center' }}><Text style={[F.mono, { color: C.onPrimaryContainer }]}>RTA-26</Text></View>
            </View>
            <Text style={[F.body, { marginTop: S.sm }]}>Confidentiality: responses are used strictly for road-safety analysis. Mandatory fields are marked (*).</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: C.outlineVariant, marginTop: S.md, paddingTop: S.sm }}>
              <Text style={F.label}>Est. 4–5 mins</Text>
              <PressableScale onPress={() => go('survey')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text style={[F.labelLg, { color: C.primary }]}>Begin</Text><Icon name="arrow-forward" size={18} color={C.primary} /></PressableScale>
            </View>
          </Card>
        </View>

        <View style={{ gap: S.sm }}>
          <SectionTitle title="Latest witness reports" />
          {(a.recent || []).slice(0, 3).map(r => (
            <PressableScale key={r.id} onPress={() => go('insights', { tab: 'accident' })} style={{ flexDirection: 'row', gap: S.md, alignItems: 'center', padding: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant }}>
              <View style={{ width: 10, height: 40, borderRadius: 5, backgroundColor: SEVERITY_COLOR[r.severity] }} />
              <View style={{ flex: 1 }}>
                <Text style={F.labelLg} numberOfLines={1}>{r.location}</Text>
                <Text style={F.label}>{new Date(r.incidentAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} · {r.severity} · {r.vehicleType}</Text>
              </View>
              <Icon name="chevron-right" color={C.outline} />
            </PressableScale>
          ))}
        </View>
        <Text style={[F.labelSm, { textAlign: 'center' }]}>{sync.message}{pending ? ` · ${pending} pending upload` : ''} · Engine: {insights.engine === 'java' ? 'Java (server)' : 'On-device'}</Text>
        </Stagger>
      </ScrollView>
    </View>
  );
}
