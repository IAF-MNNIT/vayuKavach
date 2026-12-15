import React from 'react';
import { ScrollView, View, Text, RefreshControl } from 'react-native';
import { useData } from '../store/DataContext';
import { C, F, S, R, SEVERITY_COLOR } from '../theme';
import { plural } from '../display';
import { AppHeader, Card, Button, Icon, AnimatedNumber, PulseDot, PressableScale, Badge, SectionTitle } from '../components/ui';
import { Sparkline } from '../charts';
import { GradientFill, Glow, Stagger, Glide } from '../components/motion';

export default function DashboardScreen({ go }) {
  const { insights, surveys, accidents, sync, doSync, pending } = useData();
  const [refreshing, setRefreshing] = React.useState(false);
  const a = insights.accident;

  // submissions per week (last 8 weeks) for sparklines
  const weekly = (list, key) => {
    const now = Date.now(); const b = new Array(8).fill(0);
    list.forEach(r => { const t = Date.parse(r[key]); const w = Math.floor((now - t) / (7 * 86400000)); if (w >= 0 && w < 8) b[7 - w]++; });
    return b;
  };
  const thisWeek = surveys.filter(r => Date.now() - Date.parse(r.timestamp) < 7 * 86400000).length;
  const topHot = a.hotspots ? a.hotspots[0] : null;
  const critical = ((a.severity || []).find(x => x.label === 'Critical') || { count: 0 }).count;
  const online = sync.status === 'online';

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Module" title="Road Safety" onBack={() => go('home')} right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
          <PressableScale onPress={() => go('settings')} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: S.sm, height: 30, borderRadius: R.full, backgroundColor: C.primary, borderWidth: 1, borderColor: 'rgba(56,189,248,0.4)' }}>
            {online ? <PulseDot size={6} /> : <Icon name={sync.status === 'syncing' ? 'sync' : 'cloud-off'} size={14} color={sync.status === 'syncing' ? C.sky : '#FCD34D'} />}
            <Text style={[F.labelSm, { color: C.white }]}>{online ? 'Online' : sync.status === 'syncing' ? 'Sync…' : 'Offline'}</Text>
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
                <Text style={[F.labelSm, { color: C.success }]}>+{thisWeek} this week</Text>
              </View>
              <Sparkline values={weekly(surveys, 'timestamp')} color={C.royal} />
            </View>
          </Card>
          <View style={{ flexDirection: 'row', gap: S.md }}>
            <Card style={{ flex: 1 }} onPress={() => go('insights', { tab: 'accident' })}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={[F.label, { textTransform: 'uppercase' }]}>Accidents</Text><Icon name="report" size={18} color={C.alert} /></View>
              <AnimatedNumber value={accidents.length} style={[F.metric, { marginTop: 6 }]} />
              <Text style={[F.labelSm, { color: C.alert }]}>{critical} critical</Text>
            </Card>
          </View>
        </View>

        <View style={{ gap: S.md }}>
          <Button title="Start New Survey" icon="assignment-turned-in" onPress={() => go('survey')} />
          <Button title="Report a Road Accident" icon="report" variant="alert" onPress={() => go('report')} />
          <Button title="View Data Insights" icon="insights" variant="secondary" onPress={() => go('insights')} />
        </View>

        {topHot ? (
          <Card accent={C.alert} onPress={() => go('insights', { tab: 'accident' })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
              <Icon name="place" color={C.alert} />
              <View style={{ flex: 1 }}>
                <Text style={F.label}>TOP HOTSPOT</Text>
                <Text style={F.title}>{topHot.location}</Text>
                <Text style={F.body}>{plural(topHot.count, 'report')} · {topHot.critical} critical</Text>
              </View>
              <Badge text={topHot.tag} tone={topHot.tag === 'HIGH RISK' ? 'critical' : 'warning'} />
            </View>
          </Card>
        ) : null}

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
        <Text style={[F.labelSm, { textAlign: 'center' }]}>{sync.message}{pending ? ` · ${pending} pending upload` : ''}</Text>
        </Stagger>
      </ScrollView>
    </View>
  );
}
