import React, { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { DataProvider, useData } from './src/store/DataContext';
import { C, F, S } from './src/theme';
import { Icon, PressableScale, Toast, Emblem } from './src/components/ui';
import DashboardScreen from './src/screens/DashboardScreen';
import SurveyScreen from './src/screens/SurveyScreen';
import ReportScreen from './src/screens/ReportScreen';
import InsightsScreen from './src/screens/InsightsScreen';
import SettingsScreen from './src/screens/SettingsScreen';

const TABS = [
  { key: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { key: 'survey', label: 'Survey', icon: 'assignment' },
  { key: 'report', label: 'Report', icon: 'report', alert: true },
  { key: 'insights', label: 'Insights', icon: 'insights' },
];

function Shell() {
  const { ready, toast, pending } = useData();
  const [route, setRoute] = useState({ name: 'dashboard', params: {} });
  const fade = useRef(new Animated.Value(1)).current;
  const ins = useSafeAreaInsets();

  const go = (name, params = {}) => {
    if (name === route.name && JSON.stringify(params) === JSON.stringify(route.params)) return;
    Animated.timing(fade, { toValue: 0, duration: 90, useNativeDriver: true }).start(() => {
      setRoute({ name, params });
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    });
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (route.name !== 'dashboard') { go('dashboard'); return true; } return false; });
    return () => sub.remove();
  }, [route.name]);

  if (!ready) return (
    <View style={{ flex: 1, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', gap: S.lg }}>
      <Emblem size={72} /><Text style={[F.title, { color: C.white }]}>IAF Survey & Insights</Text><ActivityIndicator color={C.sky} />
    </View>
  );

  const Screen = { dashboard: DashboardScreen, survey: SurveyScreen, report: ReportScreen, insights: InsightsScreen, settings: SettingsScreen }[route.name];
  return (
    <View style={{ flex: 1, backgroundColor: C.white }}>
      <StatusBar style="light" />
      <Animated.View style={{ flex: 1, opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
        <Screen go={go} params={route.params} key={route.name + JSON.stringify(route.params)} />
      </Animated.View>
      <View style={[styles.nav, { paddingBottom: Math.max(ins.bottom, S.sm) }]}>
        {TABS.map(t => {
          const on = route.name === t.key; const col = t.alert ? C.alert : C.primary;
          return (
            <PressableScale key={t.key} onPress={() => go(t.key)} haptic="select" scaleTo={0.9} style={[styles.navItem, on && { backgroundColor: t.alert ? C.alertContainer : 'rgba(220,225,255,0.6)' }]} accessibilityLabel={t.label}>
              <View>
                <Icon name={t.icon} size={24} color={on ? col : (t.alert ? C.alert : C.textMuted)} />
                {t.key === 'insights' && pending > 0 ? <View style={styles.dotBadge}><Text style={{ color: C.white, fontSize: 9, fontWeight: '700' }}>{pending}</Text></View> : null}
              </View>
              <Text style={[F.labelSm, { color: on ? col : (t.alert ? C.alert : C.textMuted) }]}>{t.label}</Text>
            </PressableScale>
          );
        })}
      </View>
      <Toast toast={toast} />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <DataProvider><Shell /></DataProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.outlineVariant, backgroundColor: C.white, paddingHorizontal: S.md, paddingTop: S.sm, gap: 4 },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 6, borderRadius: 8 },
  dotBadge: { position: 'absolute', top: -4, right: -10, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: C.warning, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
});
