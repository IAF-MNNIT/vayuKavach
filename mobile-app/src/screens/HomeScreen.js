import React from 'react';
import { ScrollView, View, Text, RefreshControl, StyleSheet } from 'react-native';
import { useData } from '../store/DataContext';
import { C, F, S, R } from '../theme';
import { AppHeader, Icon, PressableScale, PulseDot, Emblem } from '../components/ui';
import { SkyBackdrop, GradientFill, FadeIn, Float, Breathe, Spin, Glide } from '../components/motion';
import { MODULES } from '../modules';
import { APP_NAME, APP_NAME_HI, TAGLINE } from '../brand';

// module card palettes: gradient icon bubble + a soft tinted card
const PAL = {
  road: { grad: ['#38BDF8', '#1D4ED8', '#00308F'], tint: ['#FFFFFF', '#EEF4FF'] },
  mental: { grad: ['#5EEAD4', '#14B8A6', '#0F766E'], tint: ['#FFFFFF', '#ECFDF8'] },
  firing: { grad: ['#FCD34D', '#A3A84B', '#4D5B23'], tint: ['#FFFFFF', '#F6F8EC'] },
};

const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

// a tiny looping motif per module: a car gliding along a dashed road, a calm breathing glow, a slow radar sweep
function Motif({ k, color }) {
  if (k === 'road') return (
    <View style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}>
      <Glide width={30} duration={2800}><Icon name="directions-car" size={30} color={C.white} /></Glide>
      <View style={{ position: 'absolute', bottom: 12, flexDirection: 'row', gap: 4 }}>{[0, 1, 2, 3].map(i => <View key={i} style={{ width: 6, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.7)' }} />)}</View>
    </View>
  );
  if (k === 'mental') return (
    <View style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}>
      <Breathe min={0.85} max={1.2} duration={4000} style={{ position: 'absolute', width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.25)' }} />
      <Icon name="psychology" size={32} color={C.white} />
    </View>
  );
  return (
    <View style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}>
      <Spin duration={4200} style={{ position: 'absolute', width: 54, height: 54 }}>
        <View style={{ width: 54, height: 54, borderRadius: 27, borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)', borderTopColor: C.white }} />
      </Spin>
      <Icon name="gps-fixed" size={30} color={color} />
    </View>
  );
}

// Landing page: one big button per independent module
export default function HomeScreen({ go }) {
  const { data, sync, doSync, pending, moduleInsights } = useData();
  const [refreshing, setRefreshing] = React.useState(false);
  const online = sync.status === 'online';
  const mh = moduleInsights('mental');
  const stats = {
    road: `${data.surveys.length} surveys · ${data.accidents.length} accident reports`,
    mental: mh && mh.survey ? `${mh.survey.n} anonymous responses${online ? '' : ' on this device'}` : 'Anonymous survey',
    firing: `${data.firingSurveys.length} surveys · ${data.firingReports.length} incident reports`,
  };
  const order = ['road', 'mental', 'firing'];
  return (
    <View style={{ flex: 1, backgroundColor: '#F5F8FF' }}>
      <AppHeader title={APP_NAME} right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
          <PressableScale onPress={() => go('settings')} accessibilityLabel={online ? 'Connected to server' : 'Offline'} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S.sm, height: 30, borderRadius: R.full, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(56,189,248,0.5)' }}>
            {online ? <PulseDot size={6} color="#4ADE80" /> : <Icon name="cloud-off" size={14} color="#FCD34D" />}
            <Text style={[F.labelSm, { color: C.white }]}>{online ? 'Live' : sync.status === 'syncing' ? 'Sync…' : 'Offline'}</Text>
          </PressableScale>
          <PressableScale onPress={() => go('settings')} accessibilityLabel="Settings"><Icon name="settings" color={C.white} /></PressableScale>
        </View>
      } />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }}
        refreshControl={<RefreshControl colors={[C.primary, C.sky]} refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await doSync({ announce: true }); setRefreshing(false); }} />}>
        <FadeIn>
          <View style={st.hero}>
            <SkyBackdrop />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.lg }}>
              <Float amp={6}><Emblem size={76} /></Float>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[F.labelSm, { color: '#BAE6FD', letterSpacing: 1 }]}>{greeting().toUpperCase()}, AIR WARRIOR</Text>
                <Text style={[F.display, { color: C.white }]}>{APP_NAME}</Text>
                <Text style={[F.labelSm, { color: '#E0F2FE' }]}>{APP_NAME_HI} · {TAGLINE}</Text>
              </View>
            </View>
            <Text style={[F.body, { color: '#DBEAFE', marginTop: S.md }]}>Three independent modules, each with its own survey, records and live analytics. Works offline.</Text>
          </View>
        </FadeIn>

        {order.map((k, i) => {
          const M = MODULES[k]; const P = PAL[k];
          return (
            <FadeIn key={k} delay={120 + i * 90}>
              <PressableScale onPress={() => go(M.home)} scaleTo={0.97} accessibilityLabel={M.title}
                style={{ flexDirection: 'row', alignItems: 'center', gap: S.lg, padding: S.lg, minHeight: 112, borderRadius: R.xl, borderWidth: 1, borderColor: C.outlineVariant, overflow: 'hidden', elevation: 2 }}>
                <GradientFill colors={P.tint} />
                <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 6 }}><GradientFill colors={P.grad} vertical /></View>
                <View style={{ width: 64, height: 64, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                  <GradientFill colors={P.grad} />
                  <Motif k={k} color={C.white} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={F.headlineMd}>{M.title}</Text>
                  <Text style={F.body}>{M.subtitle}</Text>
                  <View style={{ alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: S.sm, paddingVertical: 2, borderRadius: R.full, backgroundColor: M.bg }}>
                    <Text style={[F.labelSm, { color: M.color }]}>{stats[k]}</Text>
                  </View>
                </View>
                <Icon name="chevron-right" size={28} color={M.color} />
              </PressableScale>
            </FadeIn>
          );
        })}

        <FadeIn delay={420}>
          <View style={{ flexDirection: 'row', gap: S.md, alignItems: 'center', padding: S.md, borderRadius: R.lg, overflow: 'hidden', borderWidth: 1, borderColor: '#99F6E4' }}>
            <GradientFill colors={['#CCFBF1', '#E0F2FE']} />
            <Breathe min={0.92} max={1.08} duration={3600}><Icon name="support-agent" size={28} color={MODULES.mental.color} /></Breathe>
            <Text style={[F.body, { flex: 1, color: C.text }]}>Need to talk? <Text style={{ fontWeight: '700' }}>Tele-MANAS 14416</Text> is free, confidential and open 24×7. In an emergency call <Text style={{ fontWeight: '700' }}>112</Text>.</Text>
          </View>
        </FadeIn>
        <Text style={[F.labelSm, { textAlign: 'center' }]}>{sync.message}{pending ? ` · ${pending} waiting to upload` : ''}</Text>
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  hero: { borderRadius: R.xl, padding: S.lg, overflow: 'hidden', minHeight: 170, justifyContent: 'center', elevation: 4 },
});
