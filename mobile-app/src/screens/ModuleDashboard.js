import React from 'react';
import { ScrollView, View, Text, RefreshControl } from 'react-native';
import { useData } from '../store/DataContext';
import { C, F, S, R, FIRING_SEVERITY_COLOR } from '../theme';
import { AppHeader, Card, Button, Icon, AnimatedNumber, PulseDot, PressableScale, SectionTitle } from '../components/ui';
import { MODULES } from '../modules';
import { GradientFill, Glow, Stagger, Breathe, Spin } from '../components/motion';

const HERO = { mental: ['#0F766E', '#14B8A6', '#5EEAD4'], firing: ['#3F4A1C', '#4D5B23', '#A3A84B'] };
import { fx } from '../engine/insights';

// Overview page for the Mental Health and Inadvertent Firing modules
export default function ModuleDashboard({ go, module }) {
  const M = MODULES[module];
  const { moduleInsights, sync, doSync, pending } = useData();
  const [refreshing, setRefreshing] = React.useState(false);
  const ins = moduleInsights(module);
  const s = ins.survey || {}; const a = ins.incident;
  const meta = M.schema.meta; const online = sync.status === 'online';

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Module" title={M.title} onBack={() => go('home')} right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
          <PressableScale onPress={() => go('settings')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S.sm, height: 30, borderRadius: R.full, backgroundColor: C.primary, borderWidth: 1, borderColor: 'rgba(56,189,248,0.4)' }}>
            {online ? <PulseDot size={6} /> : <Icon name="cloud-off" size={14} color="#FCD34D" />}
            <Text style={[F.labelSm, { color: C.white }]}>{online ? 'Live' : sync.status === 'syncing' ? 'Sync…' : 'Offline'}</Text>
          </PressableScale>
          <PressableScale onPress={() => go('settings')} accessibilityLabel="Settings"><Icon name="settings" color={C.white} /></PressableScale>
        </View>
      } />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.xl, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await doSync({ announce: true }); setRefreshing(false); }} />}>
        <Stagger>
        <View style={{ flexDirection: 'row', gap: S.md, alignItems: 'center', padding: S.lg, borderRadius: R.xl, overflow: 'hidden', elevation: 3 }}>
          <GradientFill colors={HERO[module] || HERO.mental} />
          <Glow color="#FFFFFF" opacity={0.22} cx="90%" cy="0%" r="70%" />
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
            {module === 'firing'
              ? <Spin duration={5000} style={{ position: 'absolute', width: 56, height: 56 }}><View style={{ width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)', borderTopColor: C.white }} /></Spin>
              : <Breathe min={0.85} max={1.15} duration={4000} style={{ position: 'absolute', width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.2)' }} />}
            <Icon name={M.icon} size={32} color={C.white} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[F.headline, { color: C.white }]}>{meta.shortTitle}</Text>
            <Text style={[F.body, { color: '#F0FDF4' }]}>{meta.purpose}</Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
          <Card style={{ flexGrow: 1, flexBasis: '45%' }} onPress={() => go(M.insights, { tab: 'survey' })}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={[F.label, { textTransform: 'uppercase' }]}>Responses</Text><Icon name="fact-check" size={18} color={M.color} /></View>
            <AnimatedNumber value={s.n || 0} style={[F.metric, { marginTop: 6 }]} />
            <Text style={F.labelSm}>{module === 'mental' ? 'anonymous' : 'collected'}</Text>
          </Card>
          {a ? (
            <Card style={{ flexGrow: 1, flexBasis: '45%' }} onPress={() => go(M.insights, { tab: 'incident' })}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={[F.label, { textTransform: 'uppercase' }]}>Incidents</Text><Icon name="report" size={18} color={C.alert} /></View>
              <AnimatedNumber value={a.n || 0} style={[F.metric, { marginTop: 6 }]} />
              <Text style={[F.labelSm, { color: a.critical ? C.alert : C.textMuted }]}>{a.n ? `${a.critical} serious or fatal` : 'none reported'}</Text>
            </Card>
          ) : null}
        </View>
        {s.suppressed ? <Text style={F.labelSm}>Detailed results appear once at least {s.minCell} responses are in (anonymity protection).</Text> : null}

        <View style={{ gap: S.md }}>
          <Button title="Start Survey" icon="assignment-turned-in" onPress={() => go(M.survey)} />
          {M.report ? <Button title="Report an Inadvertent Firing" icon="report" variant="alert" onPress={() => go(M.report)} /> : null}
          <Button title="View Data Insights" icon="insights" variant="secondary" onPress={() => go(M.insights)} />
        </View>

        {module === 'mental' ? (
          <View style={{ flexDirection: 'row', gap: S.md, alignItems: 'flex-start', padding: S.md, borderRadius: R.lg, backgroundColor: M.bg }}>
            <Icon name="support-agent" color={M.color} />
            <Text style={[F.body, { flex: 1, color: C.text }]}>{meta.helpline}</Text>
          </View>
        ) : null}

        {a && a.recent && a.recent.length ? (
          <View style={{ gap: S.sm }}>
            <SectionTitle title="Latest incident reports" />
            {a.recent.slice(0, 3).map(r => (
              <PressableScale key={r.id || r.incidentAt} onPress={() => go(M.insights, { tab: 'incident' })} style={{ flexDirection: 'row', gap: S.md, alignItems: 'center', padding: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant }}>
                <View style={{ width: 10, height: 40, borderRadius: 5, backgroundColor: FIRING_SEVERITY_COLOR[r.fields.severity] || C.outline }} />
                <View style={{ flex: 1 }}>
                  <Text style={F.labelLg} numberOfLines={1}>{r.fields.locationType}{r.place ? ' · ' + r.place : ''}</Text>
                  <Text style={F.label} numberOfLines={1}>{new Date(r.incidentAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} · {r.fields.severity} · {r.fields.weaponType}</Text>
                </View>
                <Icon name="chevron-right" color={C.outline} />
              </PressableScale>
            ))}
          </View>
        ) : null}
        <Text style={[F.labelSm, { textAlign: 'center' }]}>{sync.message}{pending ? ` · ${pending} pending upload` : ''} · Engine: {ins.engine === 'java' ? 'Java (server)' : 'On-device'}{ins.computeMs !== undefined ? ` · ${fx(ins.computeMs, 0)} ms` : ''}</Text>
        </Stagger>
      </ScrollView>
    </View>
  );
}
