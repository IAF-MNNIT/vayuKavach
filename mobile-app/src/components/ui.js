import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, Modal, ScrollView, Platform } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { C, F, R, S, TONE } from '../theme';
import { GradientFill, Glow, useReduceMotion, settle } from './motion';

export const Icon = ({ name, size = 20, color = C.text, style }) => <MaterialIcons name={name} size={size} color={color} style={style} />;

export function tap(kind) {
  try {
    if (Platform.OS === 'web') return;
    if (kind === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (kind === 'error') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    else if (kind === 'select') Haptics.selectionAsync();
    else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch (e) { /* haptics unsupported */ }
}

const OUTER_KEYS = ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'width', 'minWidth', 'maxWidth',
  'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical',
  'position', 'top', 'bottom', 'left', 'right', 'zIndex'];
function splitLayout(style) {
  const flat = StyleSheet.flatten(style) || {};
  const outer = {}, inner = {};
  Object.keys(flat).forEach(k => { (OUTER_KEYS.indexOf(k) >= 0 ? outer : inner)[k] = flat[k]; });
  // let the animated view fill the space the outer Pressable was given
  if (outer.flex !== undefined || outer.flexGrow !== undefined) inner.flexGrow = 1;
  if (outer.width !== undefined) inner.width = '100%';
  return { outer, inner };
}

// Pressable that springs down slightly on press (tactile feel)
export function PressableScale({ children, onPress, style, disabled, haptic = 'light', scaleTo = 0.96, accessibilityLabel, hitSlop }) {
  const s = useRef(new Animated.Value(1)).current;
  const to = v => Animated.spring(s, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  // Props that size/position the element in its parent must sit on the outer Pressable, otherwise
  // flex: 1 / width: '48%' / alignSelf are ignored and rows of buttons collapse to content width.
  const { outer, inner } = splitLayout(style);
  return (
    <Pressable disabled={disabled} hitSlop={hitSlop} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      onPressIn={() => to(scaleTo)} onPressOut={() => to(1)} style={outer}
      onPress={e => { if (haptic) tap(haptic); onPress && onPress(e); }}>
      <Animated.View style={[inner, { transform: [{ scale: s }] }, disabled && { opacity: 0.5 }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Button({ title, icon, onPress, variant = 'primary', style, disabled, small }) {
  const v = {
    primary: { bg: C.primary, fg: C.white, bd: C.primary },
    secondary: { bg: C.white, fg: C.primary, bd: C.primary },
    alert: { bg: C.alert, fg: C.white, bd: C.alert },
    alertOutline: { bg: C.white, fg: C.alert, bd: C.alert },
    ghost: { bg: 'transparent', fg: C.primary, bd: 'transparent' },
    danger: { bg: C.alertContainer, fg: C.onAlertContainer, bd: '#FCA5A5' },
  }[variant];
  const grad = variant === 'primary' ? [C.royal, C.primary] : variant === 'alert' ? ['#EF4444', C.alertDark] : null;
  return (
    <PressableScale disabled={disabled} onPress={onPress} accessibilityLabel={title}
      style={[st.btn, small && st.btnSmall, { backgroundColor: v.bg, borderColor: v.bd, overflow: 'hidden' }, style]}>
      {grad ? <GradientFill colors={grad} /> : null}
      {icon ? <Icon name={icon} size={small ? 16 : 20} color={v.fg} /> : null}
      <Text style={[F.labelLg, { color: v.fg }, small && { fontSize: 13 }]}>{title}</Text>
    </PressableScale>
  );
}

export function Card({ children, style, onPress, accent }) {
  const cardStyle = [st.card, accent && { borderLeftWidth: 4, borderLeftColor: accent }, style];
  if (!onPress) return <View style={cardStyle}>{children}</View>;
  return <PressableScale onPress={onPress} scaleTo={0.98} style={cardStyle}>{children}</PressableScale>;
}

export function SectionTitle({ title, right, sub }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: S.sm, gap: S.sm }}>
      <View style={{ flex: 1 }}>
        <Text style={F.title}>{title}</Text>
        {sub ? <Text style={[F.label, { fontWeight: '400' }]}>{sub}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Chip({ label, active, onPress, color = C.primary, icon, style }) {
  return (
    <PressableScale onPress={onPress} haptic="select" scaleTo={0.94}
      style={[st.chip, active ? { backgroundColor: color, borderColor: color } : null, style]}>
      {icon ? <Icon name={icon} size={14} color={active ? C.white : C.textMuted} /> : null}
      <Text style={[F.label, { color: active ? C.white : C.textMuted }]} numberOfLines={1}>{label}</Text>
    </PressableScale>
  );
}

export function Badge({ text, tone = 'info', icon }) {
  const t = TONE[tone] || TONE.info;
  return (
    <View style={[st.badge, { backgroundColor: t.bg }]}>
      <Icon name={icon || t.icon} size={12} color={t.fg} />
      <Text style={[F.labelSm, { color: t.fg }]}>{text || t.label}</Text>
    </View>
  );
}

// Segmented control with a sliding indicator
export function Segmented({ options, value, onChange, accent = C.primary }) {
  const [w, setW] = useState(0);
  const idx = Math.max(0, options.findIndex(o => o.value === value));
  const x = useRef(new Animated.Value(0)).current;
  const segW = w / options.length;
  useEffect(() => { Animated.spring(x, { toValue: idx * segW, useNativeDriver: true, speed: 18, bounciness: 6 }).start(); }, [idx, segW]);
  return (
    <View style={st.seg} onLayout={e => setW(e.nativeEvent.layout.width - 8)}>
      {w > 0 ? <Animated.View style={[st.segInd, { width: segW, backgroundColor: accent, transform: [{ translateX: x }] }]} /> : null}
      {options.map(o => (
        <Pressable key={o.value} style={st.segItem} onPress={() => { tap('select'); onChange(o.value); }} accessibilityRole="tab" accessibilityState={{ selected: o.value === value }}>
          {o.icon ? <Icon name={o.icon} size={16} color={o.value === value ? C.white : C.textMuted} /> : null}
          <Text style={[F.label, { color: o.value === value ? C.white : C.textMuted }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Counts up to the value when it appears or changes
export function AnimatedNumber({ value, decimals = 0, suffix = '', style, duration = 900 }) {
  const [shown, setShown] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const from = prev.current, to = Number(value) || 0; let raf, start;
    const step = ts => {
      if (!start) start = ts; const p = Math.min(1, (ts - start) / duration); const e = 1 - Math.pow(1 - p, 3);
      setShown(from + (to - from) * e);
      if (p < 1) raf = requestAnimationFrame(step); else prev.current = to;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  const txt = decimals ? shown.toFixed(decimals) : Math.round(shown).toLocaleString('en-IN');
  return <Text style={style}>{txt}{suffix}</Text>;
}

// 0 -> 1 progress used to animate charts on mount / data change
export function useGrow(deps, duration = 700) {
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf, start; setP(0);
    const step = ts => { if (!start) start = ts; const t = Math.min(1, (ts - start) / duration); setP(1 - Math.pow(1 - t, 3)); if (t < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, deps);
  return p;
}

export function PulseDot({ color = C.sky, size = 8 }) {
  const a = useRef(new Animated.Value(0)).current;
  // like the other loops, it stays still when the phone's "remove animations" setting is on
  const reduce = useReduceMotion();
  useEffect(() => {
    if (reduce) { settle(a, 1); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: 1, duration: 1100, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(a, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start(); return () => loop.stop();
  }, [reduce]);
  return (
    <View style={{ width: size * 2, height: size * 2, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: size * 2, height: size * 2, borderRadius: size, backgroundColor: color, opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }), transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.4] }) }] }} />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

export function AppHeader({ title, kicker = 'Indian Air Force', right, onBack, children, accent = C.sky }) {
  const ins = useSafeAreaInsets();
  return (
    <View style={[st.header, { paddingTop: ins.top + S.md, overflow: 'hidden' }]}>
      <GradientFill colors={[C.navy, '#0A2463', '#00308F']} />
      <Glow color={accent} opacity={0.32} cx="92%" cy="0%" r="75%" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        {onBack ? (
          <PressableScale onPress={onBack} style={st.iconBtn} accessibilityLabel="Back"><Icon name="arrow-back" color={C.white} /></PressableScale>
        ) : <Emblem />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[F.labelSm, { color: C.sky, textTransform: 'uppercase', letterSpacing: 1 }]} numberOfLines={1}>{kicker}</Text>
          <Text style={[F.title, { color: C.white }]} numberOfLines={1}>{title}</Text>
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

// Vayu Kavach emblem ("air shield"): the same artwork as the launcher icon (original design, not an official insignia)
const SHIELD = 'M512 250 C584 292 646 302 708 300 L708 518 C708 642 622 726 512 778 C402 726 316 642 316 518 L316 300 C378 302 440 292 512 250 Z';
const ARROW = 'M512 352 L612 598 L512 546 L412 598 Z';
const CHEVRON = 'M512 600 L592 664 L512 640 L432 664 Z';
export function Emblem({ size = 40 }) {
  return (
    <Svg width={size} height={size} viewBox="262 236 500 560" accessibilityLabel="Vayu Kavach">
      <Path d={SHIELD} fill="#F4F8FF" />
      <Path d={ARROW} fill={C.primary} />
      <Path d={CHEVRON} fill={C.sky} />
    </Svg>
  );
}

// Bottom sheet modal used for drill-downs
export function Sheet({ visible, onClose, title, subtitle, children }) {
  const ins = useSafeAreaInsets();
  const y = useRef(new Animated.Value(600)).current;
  useEffect(() => { if (visible) Animated.spring(y, { toValue: 0, useNativeDriver: true, speed: 16, bounciness: 4 }).start(); else y.setValue(600); }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={st.backdrop} onPress={onClose} />
      <Animated.View style={[st.sheet, { paddingBottom: ins.bottom + S.lg, transform: [{ translateY: y }] }]}>
        <View style={st.grabber} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: S.sm, marginBottom: S.md }}>
          <View style={{ flex: 1 }}>
            <Text style={F.titleLg}>{title}</Text>
            {subtitle ? <Text style={F.body}>{subtitle}</Text> : null}
          </View>
          <PressableScale onPress={onClose} style={[st.iconBtn, { backgroundColor: C.card }]} accessibilityLabel="Close"><Icon name="close" /></PressableScale>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: S.lg }}>{children}</ScrollView>
      </Animated.View>
    </Modal>
  );
}

// Transient toast banner
export function Toast({ toast }) {
  const y = useRef(new Animated.Value(-120)).current;
  useEffect(() => {
    // signing in or out mounts this anew: a notice from before that must not play again
    if (!toast || Date.now() - toast.id > 3000) return;
    Animated.sequence([
      Animated.spring(y, { toValue: 0, useNativeDriver: true, speed: 16 }),
      Animated.delay(2400),
      Animated.timing(y, { toValue: -140, duration: 220, useNativeDriver: true }),
    ]).start();
  }, [toast && toast.id]);
  if (!toast) return null;
  const t = TONE[toast.tone || 'positive'];
  return (
    <Animated.View pointerEvents="none" style={[st.toast, { backgroundColor: t.bg, borderColor: t.fg, transform: [{ translateY: y }] }]}>
      <Icon name={t.icon} color={t.fg} />
      <Text style={[F.labelLg, { color: t.fg, flex: 1 }]}>{toast.text}</Text>
    </Animated.View>
  );
}

export function KV({ k, v, mono }) {
  return (
    <View style={st.kv}>
      <Text style={[F.body, { flex: 1 }]}>{k}</Text>
      <Text style={[mono ? F.mono : F.labelLg, { color: C.text }]}>{v}</Text>
    </View>
  );
}

export const st = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: R.lg, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: S.sm, paddingHorizontal: S.xl, paddingVertical: S.md },
  btnSmall: { minHeight: 36, paddingHorizontal: S.md, paddingVertical: S.xs, borderRadius: R.md },
  card: { backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, padding: S.lg },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S.md, height: 34, borderRadius: R.full, borderWidth: 1, borderColor: C.outlineVariant, backgroundColor: C.white },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S.sm, paddingVertical: 3, borderRadius: R.full, alignSelf: 'flex-start' },
  seg: { flexDirection: 'row', backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, padding: 4, position: 'relative' },
  segInd: { position: 'absolute', top: 4, bottom: 4, left: 4, borderRadius: R.md },
  segItem: { flex: 1, height: 38, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4 },
  header: { backgroundColor: C.navy, paddingHorizontal: S.lg, paddingBottom: S.md, borderBottomWidth: 1, borderBottomColor: 'rgba(0,48,143,0.3)' },
  iconBtn: { width: 40, height: 40, borderRadius: R.lg, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(11,25,44,0.55)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '88%', backgroundColor: C.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: S.lg, paddingTop: S.sm },
  grabber: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: C.outlineVariant, marginBottom: S.md },
  toast: { position: 'absolute', top: 54, left: S.lg, right: S.lg, zIndex: 100, flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: S.md, borderRadius: R.lg, borderWidth: 1, elevation: 6 },
  kv: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.outlineVariant, gap: S.sm },
});
