// Motion & effects toolkit. Everything animates transform/opacity on the native driver, loops stop on unmount,
// and the OS "remove animations" setting (reduce motion) turns loops, confetti and entrances off.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Stop, Rect, Path } from 'react-native-svg';
import { C } from '../theme';

// ---------- Android back-button guard: a screen may handle "back" itself (return true when handled) ----------
// The sign-in screen can lie over a screen that stays open underneath, so it has a guard of its own (`over`).
export const backGuard = { current: null, over: null };
export function useBackGuard(fn, slot = 'current') {
  useEffect(() => { backGuard[slot] = fn; return () => { if (backGuard[slot] === fn) backGuard[slot] = null; }; });
}

// ---------- reduce motion ----------
// The last known setting, shared and read once at startup, so that a component mounting while animations are off
// starts in that state. Every mount used to start from "animations on" and switch a moment later: each animation
// began and was stopped at once, and the success badge stayed frozen at a quarter of its size.
let reduceNow = false;
AccessibilityInfo.isReduceMotionEnabled().then(v => { reduceNow = !!v; }).catch(() => {});
export function useReduceMotion() {
  const [r, setR] = useState(reduceNow);
  useEffect(() => {
    let alive = true;
    const set = v => { reduceNow = !!v; if (alive) setR(!!v); };
    AccessibilityInfo.isReduceMotionEnabled().then(set).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', set);
    return () => { alive = false; if (sub && sub.remove) sub.remove(); };
  }, []);
  return r;
}

// Animations switched off part-way: jump to the end state now, and again once the native side confirms the stop.
// Its stop report carries the value it stopped at, which would otherwise overwrite the end state.
export function settle(value, to) {
  value.setValue(to);
  value.stopAnimation(() => value.setValue(to));
}

let gid = 0;
const useId = p => useRef(p + (++gid)).current;

// ---------- gradients (absolute fill behind content) ----------
export function GradientFill({ colors, vertical, radius = 0, style }) {
  const id = useId('g');
  const stops = colors.map((c, i) => <Stop key={i} offset={colors.length === 1 ? 0 : i / (colors.length - 1)} stopColor={c} />);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }, style]}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs><LinearGradient id={id} x1="0" y1="0" x2={vertical ? '0' : '1'} y2="1">{stops}</LinearGradient></Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

// soft glow spot (e.g. sky light in a header corner)
export function Glow({ color = C.sky, opacity = 0.35, cx = '20%', cy = '0%', r = '70%' }) {
  const id = useId('r');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs><RadialGradient id={id} cx={cx} cy={cy} r={r}><Stop offset="0" stopColor={color} stopOpacity={opacity} /><Stop offset="1" stopColor={color} stopOpacity="0" /></RadialGradient></Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

// ---------- entrances ----------
export function FadeIn({ delay = 0, from = 14, duration = 380, style, children }) {
  const reduce = useReduceMotion();
  const a = useRef(new Animated.Value(0)).current;
  // The same animated view stays mounted either way. Swapping it for a plain View while animations are off,
  // then back, showed it again at opacity 0 with nothing left to fade it in: the content stayed invisible
  // after the phone's animations (or battery saver) were switched back on.
  useEffect(() => {
    if (reduce) { settle(a, 1); return undefined; }
    const t = Animated.timing(a, { toValue: 1, duration, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    t.start(); return () => t.stop();
  }, [reduce]);
  return <Animated.View style={[style, { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }] }]}>{children}</Animated.View>;
}
// wraps each child in FadeIn with an increasing delay (first ~8 children only)
export function Stagger({ step = 70, start = 0, children }) {
  return React.Children.toArray(children).map((ch, i) => i < 8 ? <FadeIn key={ch.key || i} delay={start + i * step}>{ch}</FadeIn> : ch);
}

// ---------- gentle loops ----------
function useLoop(make, deps = []) {
  const reduce = useReduceMotion();
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) { settle(a, 0); return undefined; }
    const l = Animated.loop(make(a)); l.start(); return () => l.stop();
  }, [reduce].concat(deps));
  return a;
}
export function Float({ amp = 5, duration = 2600, style, children }) {
  const a = useLoop(v => Animated.sequence([
    Animated.timing(v, { toValue: 1, duration: duration / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    Animated.timing(v, { toValue: 0, duration: duration / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
  ]));
  return <Animated.View style={[style, { transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -amp] }) }] }]}>{children}</Animated.View>;
}
export function Breathe({ min = 0.94, max = 1.06, duration = 3200, style, children }) {
  const a = useLoop(v => Animated.sequence([
    Animated.timing(v, { toValue: 1, duration: duration / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    Animated.timing(v, { toValue: 0, duration: duration / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
  ]));
  return <Animated.View style={[style, { transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [min, max] }) }] }]}>{children}</Animated.View>;
}
export function Spin({ duration = 5000, style, children }) {
  const a = useLoop(v => Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }));
  return <Animated.View style={[style, { transform: [{ rotate: a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}>{children}</Animated.View>;
}
// moves children left -> right across `width` (e.g. a car along a road)
export function Glide({ width = 60, duration = 3000, style, children }) {
  const reduce = useReduceMotion();
  const a = useLoop(v => Animated.sequence([
    Animated.timing(v, { toValue: 1, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
  ]));
  if (reduce) return <View style={style}>{children}</View>; // at rest in the middle: the path starts and ends invisible
  return <Animated.View style={[style, { opacity: a.interpolate({ inputRange: [0, 0.1, 0.85, 1], outputRange: [0, 1, 1, 0] }), transform: [{ translateX: a.interpolate({ inputRange: [0, 1], outputRange: [-width / 2, width / 2] }) }] }]}>{children}</Animated.View>;
}

// ---------- hero backdrop: drifting contrails and twinkling stars on a deep-blue sky ----------
function Contrail({ top, delay, duration, width = 160 }) {
  const a = useLoop(v => Animated.sequence([
    Animated.delay(delay),
    Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }),
    Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
  ]));
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', top, left: 0, width, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.55)',
      opacity: a.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 0.9, 0.6, 0] }),
      transform: [{ translateX: a.interpolate({ inputRange: [0, 1], outputRange: [-width, 460] }) }, { rotate: '-8deg' }] }} />
  );
}
function Star({ x, y, size = 3, delay = 0 }) {
  const a = useLoop(v => Animated.sequence([
    Animated.delay(delay),
    Animated.timing(v, { toValue: 1, duration: 1200, useNativeDriver: true }),
    Animated.timing(v, { toValue: 0, duration: 1200, useNativeDriver: true }),
  ]));
  return <Animated.View pointerEvents="none" style={{ position: 'absolute', left: x, top: y, width: size, height: size, borderRadius: size, backgroundColor: C.white, opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.9] }) }} />;
}
export function SkyBackdrop({ colors = [C.royal, C.primary, C.navy] }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <GradientFill colors={colors} />
      <Glow color={C.sky} opacity={0.4} cx="85%" cy="10%" r="60%" />
      <Contrail top={34} delay={0} duration={5200} />
      <Contrail top={88} delay={2400} duration={6400} width={110} />
      <Star x="12%" y={22} delay={0} /><Star x="64%" y={14} size={2} delay={700} /><Star x="88%" y={70} delay={1400} /><Star x="40%" y={96} size={2} delay={300} />
    </View>
  );
}

// ---------- celebration ----------
const CONFETTI_COLORS = ['#38BDF8', '#1D4ED8', '#F59E0B', '#22C55E', '#A78BFA', '#2DD4BF', '#FFFFFF'];
function Piece({ i, width }) {
  const a = useRef(new Animated.Value(0)).current;
  const seed = (i * 9301 + 49297) % 233280 / 233280;
  const x0 = seed * width, drift = (seed - 0.5) * 140, rot = 360 + seed * 540, size = 6 + (i % 4) * 2;
  useEffect(() => { const t = Animated.timing(a, { toValue: 1, duration: 1500 + (i % 5) * 120, delay: (i % 6) * 40, easing: Easing.out(Easing.quad), useNativeDriver: true }); t.start(); return () => t.stop(); }, []);
  return (
    <Animated.View style={{ position: 'absolute', top: -20, left: x0, width: size, height: size * 1.6, borderRadius: 2, backgroundColor: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      opacity: a.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 1, 0] }),
      transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, 520 + seed * 200] }) }, { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, drift] }) }, { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', rot + 'deg'] }) }] }} />
  );
}
export function Confetti({ count = 28, width = 360 }) {
  const reduce = useReduceMotion();
  const [on, setOn] = useState(true);
  useEffect(() => { const t = setTimeout(() => setOn(false), 2200); return () => clearTimeout(t); }, []);
  if (reduce || !on) return null;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>{Array.from({ length: count }, (_, i) => <Piece key={i} i={i} width={width} />)}</View>;
}

// animated success badge: the disc springs in, a ring ripples out, the check pops
export function SuccessCheck({ size = 96, color = C.success, bg = '#DCFCE7' }) {
  const reduce = useReduceMotion();
  const a = useRef(new Animated.Value(reduce ? 1 : 0)).current, ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // animations off (possibly switched off mid-spring): show the finished badge, never a frozen half-size one
    if (reduce) { settle(a, 1); settle(ring, 1); return undefined; }
    const s = Animated.parallel([
      Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 9, bounciness: 12 }),
      Animated.timing(ring, { toValue: 1, duration: 900, delay: 120, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]);
    s.start(); return () => s.stop();
  }, [reduce]);
  const box = size * 1.6;
  return (
    <View style={{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: size, height: size, borderRadius: size, borderWidth: 3, borderColor: color, opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }] }} />
      <Animated.View style={{ width: box * 0.82, height: box * 0.82, borderRadius: box, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', transform: [{ scale: a }] }}>
        <View style={{ width: size * 0.78, height: size * 0.78, borderRadius: size, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={size * 0.46} height={size * 0.46} viewBox="0 0 24 24"><Path d="M4 12.5l5 5L20 6.5" stroke="#FFFFFF" strokeWidth={3.2} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Svg>
        </View>
      </Animated.View>
    </View>
  );
}
