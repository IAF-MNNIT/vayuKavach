import React, { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Keyboard, View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { DataProvider, useData } from './src/store/DataContext';
import { AuthProvider, useAuth } from './src/store/AuthContext';
import { C, F, S } from './src/theme';
import { Button, Icon, PressableScale, Toast, Emblem } from './src/components/ui';
import { MODULES, moduleOf } from './src/modules';
import HomeScreen from './src/screens/HomeScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import SurveyScreen from './src/screens/SurveyScreen';
import ReportScreen from './src/screens/ReportScreen';
import InsightsScreen from './src/screens/InsightsScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import ModuleDashboard from './src/screens/ModuleDashboard';
import ModuleInsightsScreen from './src/screens/ModuleInsightsScreen';
import FiringReportScreen from './src/screens/FiringReportScreen';
import AuthScreen from './src/screens/AuthScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import { APP_NAME, TAGLINE } from './src/brand';
import { backGuard, Breathe, SkyBackdrop } from './src/components/motion';

// active tab icon pops up when selected
function TabIcon({ on, children }) {
  const a = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => { Animated.spring(a, { toValue: on ? 1 : 0, useNativeDriver: true, speed: 14, bounciness: 12 }).start(); }, [on]);
  return <Animated.View style={{ transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) }, { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) }] }}>{children}</Animated.View>;
}

// Bottom tabs per module (the Home screen and Settings have none)
const TABS = {
  road: [
    { key: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
    { key: 'survey', label: 'Survey', icon: 'assignment' },
    { key: 'report', label: 'Report', icon: 'report', alert: true },
    { key: 'insights', label: 'Insights', icon: 'insights' },
  ],
  mental: [
    { key: 'mh.home', label: 'Overview', icon: 'dashboard' },
    { key: 'mh.survey', label: 'Survey', icon: 'assignment' },
    { key: 'mh.insights', label: 'Insights', icon: 'insights' },
  ],
  firing: [
    { key: 'fw.home', label: 'Overview', icon: 'dashboard' },
    { key: 'fw.survey', label: 'Survey', icon: 'assignment' },
    { key: 'fw.report', label: 'Report', icon: 'report', alert: true },
    { key: 'fw.insights', label: 'Insights', icon: 'insights' },
  ],
};

const SCREENS = {
  home: HomeScreen, settings: SettingsScreen, profile: ProfileScreen,
  dashboard: DashboardScreen, survey: SurveyScreen, report: ReportScreen, insights: InsightsScreen,
  'mh.home': ModuleDashboard, 'mh.survey': SurveyScreen, 'mh.insights': ModuleInsightsScreen,
  'fw.home': ModuleDashboard, 'fw.survey': SurveyScreen, 'fw.report': FiringReportScreen, 'fw.insights': ModuleInsightsScreen,
};

// Back: a module's inner screen -> its overview -> Home; Settings -> where it was opened from
function parentOf(route, from) {
  if (route.name === 'home') return null;
  if (route.name === 'settings') return from || 'home';
  if (route.name === 'profile') return 'settings';
  const m = moduleOf(route.name);
  if (m && route.name !== MODULES[m].home) return MODULES[m].home;
  return 'home';
}

// Shown while someone keeps recording after their session has ended
function SessionBar({ onSignIn }) {
  return (
    <View style={styles.sessionBar}>
      <Icon name="lock-clock" size={18} color={C.warning} />
      <Text style={[F.labelSm, { flex: 1, color: C.text }]}>Session ended. New entries stay on this phone until you sign in.</Text>
      <Button small title="Sign in" onPress={onSignIn} />
    </View>
  );
}

function Shell() {
  const { ready: dataReady, toast, data } = useData();
  const auth = useAuth();
  const ready = dataReady && auth.ready;
  // The session has ended: the sign-in screen lies over the app, which stays as it was underneath, so nothing
  // being filled in is lost. Signing in again, or choosing to keep recording offline, uncovers it.
  const covered = auth.ended && !auth.offline;
  const [route, setRoute] = useState({ name: 'home', params: {} });
  const settingsFrom = useRef(null);
  const fade = useRef(new Animated.Value(1)).current;
  const ins = useSafeAreaInsets();

  const go = (name, params = {}) => {
    if (!SCREENS[name]) name = 'home';
    if (name === route.name && JSON.stringify(params) === JSON.stringify(route.params)) return;
    if (name === 'settings' && ['settings', 'profile'].indexOf(route.name) < 0) settingsFrom.current = route.name;
    Animated.timing(fade, { toValue: 0, duration: 90, useNativeDriver: true }).start(() => {
      setRoute({ name, params });
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    });
  };
  const back = () => { const p = parentOf(route, settingsFrom.current); if (p) go(p); };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!auth.user || covered) return !!(backGuard.over && backGuard.over()); // the sign-in screen: one step back, uncover the app, or leave it
      if (backGuard.current && backGuard.current()) return true; // the screen handled it (previous step, confirm discard)
      const p = parentOf(route, settingsFrom.current); if (p) { go(p); return true; } return false;
    });
    return () => sub.remove();
  }, [route.name, !auth.user || covered]);
  // signing out (or in as someone else) starts again from Home
  const who = auth.user ? auth.user.id : null;
  useEffect(() => { setRoute({ name: 'home', params: {} }); settingsFrom.current = null; }, [who]);
  useEffect(() => { if (covered) Keyboard.dismiss(); }, [covered]);

  if (!ready) return (
    <View style={{ flex: 1, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', gap: S.lg }}>
      <SkyBackdrop colors={[C.navy, '#0A2463', C.primary]} />
      <Breathe><Emblem size={96} /></Breathe>
      <Text style={[F.headline, { color: C.white }]}>{APP_NAME}</Text>
      <Text style={[F.labelSm, { color: '#BAE6FD' }]}>{TAGLINE}</Text>
      <ActivityIndicator color={C.sky} />
    </View>
  );

  const footer = <Text style={[F.labelSm, { color: C.textMuted }]}>Developed and maintained by 820 SU</Text>;
  const signIn = (
    <>
      <View style={{ flex: 1 }}><AuthScreen /></View>
      <View style={[styles.footer, { paddingBottom: Math.max(ins.bottom, 4) }]}>{footer}</View>
    </>
  );
  if (!auth.user) return (
    <View style={{ flex: 1, backgroundColor: C.white }}>
      <StatusBar style="dark" />
      {signIn}
      <Toast toast={toast} />
    </View>
  );

  const Screen = SCREENS[route.name];
  const mod = moduleOf(route.name);
  const tabs = mod ? TABS[mod] : null;
  // this module's records still waiting to upload (not yet in the server's figures); rejected ones are listed in Settings
  const waiting = mod ? [MODULES[mod].surveys, MODULES[mod].reports].filter(Boolean)
    .reduce((n, k) => n + (data[k] || []).filter(r => !r._synced && !r._rejected).length, 0) : 0;
  return (
    <View style={{ flex: 1, backgroundColor: C.white }}>
      <StatusBar style={covered ? 'dark' : 'light'} />
      <View style={{ flex: 1 }} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={covered}>
        <Animated.View style={{ flex: 1, opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
          <Screen go={go} back={back} params={route.params} module={mod} key={route.name + JSON.stringify(route.params)} />
        </Animated.View>
        {auth.ended ? <SessionBar onSignIn={auth.signInAgain} /> : null}
        <View style={styles.footer}>{footer}</View>
        {tabs ? (
          <View style={[styles.nav, { paddingBottom: Math.max(ins.bottom, S.sm) }]}>
            {tabs.map(t => {
              const on = route.name === t.key; const col = t.alert ? C.alert : C.primary;
              return (
                <PressableScale key={t.key} onPress={() => go(t.key)} haptic="select" scaleTo={0.9} style={[styles.navItem, on && { backgroundColor: t.alert ? C.alertContainer : 'rgba(220,225,255,0.6)' }]} accessibilityLabel={t.key.endsWith('insights') && waiting > 0 ? `${t.label}, ${waiting} waiting to upload` : t.label}>
                  <TabIcon on={on}>
                    <Icon name={t.icon} size={24} color={on ? col : (t.alert ? C.alert : C.textMuted)} />
                    {t.key.endsWith('insights') && waiting > 0 ? <View style={styles.dotBadge}><Text style={{ color: C.white, fontSize: 9, fontWeight: '700' }}>{waiting}</Text></View> : null}
                  </TabIcon>
                  <Text style={[F.labelSm, { color: on ? col : (t.alert ? C.alert : C.textMuted) }]}>{t.label}</Text>
                </PressableScale>
              );
            })}
          </View>
        ) : <View style={{ height: ins.bottom, backgroundColor: C.white }} />}
      </View>
      {covered ? <View style={[StyleSheet.absoluteFill, { backgroundColor: C.white }]}>{signIn}</View> : null}
      <Toast toast={toast} />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <DataProvider><AuthProvider><Shell /></AuthProvider></DataProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.outlineVariant, backgroundColor: C.white, paddingHorizontal: S.md, paddingTop: S.sm, gap: 4 },
  footer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 4, backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.outlineVariant },
  sessionBar: { flexDirection: 'row', alignItems: 'center', gap: S.sm, paddingHorizontal: S.md, paddingVertical: 6, backgroundColor: C.warningContainer, borderTopWidth: 1, borderTopColor: '#FCD34D' },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 6, borderRadius: 8 },
  dotBadge: { position: 'absolute', top: -4, right: -10, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: C.warning, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
});
