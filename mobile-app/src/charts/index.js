// Chart kit built on react-native-svg + Views. Every chart animates in and has a table view in its card.
// Kept deliberately small: ranked bars, a band bar, a dumbbell, columns, a sparkline and a data table.
import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import Svg, { Path, Circle, Line } from 'react-native-svg';
import { C, F, S, R, TONE } from '../theme';
import { useGrow, tap, Icon } from '../components/ui';

const pct = x => (x === null || x === undefined || !isFinite(x)) ? '–' : Math.round(x * 100) + '%';

// ---------------- Ranked horizontal bars ----------------
// items: [{ key, label, value, sub, color }] in display order. Values and labels use text colours; the bar carries the colour.
// limit: show the first n rows and a "Show all" control for the rest (the card's table view always has every row)
export function RankedBars({ items, max = 1, format = pct, color = C.royal, onPress, highlight, limit }) {
  const g = useGrow([items.length, max, items.map(i => i.value).join(',')]);
  const [all, setAll] = useState(false);
  const cut = limit && items.length > limit + 1 && !all;
  const shown = cut ? items.slice(0, limit) : items;
  return (
    <View style={{ gap: S.md }}>
      {shown.map((it, i) => {
        const w = Math.max(0, Math.min(1, it.value / max)) * 100 * g;
        const hl = highlight === undefined ? i === 0 : highlight === i;
        return (
          <Pressable key={it.key || it.label} disabled={!onPress} onPress={onPress ? () => { tap('select'); onPress(it, i); } : undefined}
            accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${it.label}: ${format(it.value)}${it.sub ? ', ' + it.sub : ''}`}
            style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 4, gap: S.sm }}>
              <Text style={[F.body, { color: C.text, flex: 1, fontWeight: hl ? '700' : '400' }]} numberOfLines={2}>{it.label}</Text>
              <Text style={[F.mono, { fontSize: 13 }]}>{format(it.value)}{it.sub ? <Text style={{ color: C.outline, fontWeight: '400' }}>{'  ' + it.sub}</Text> : null}</Text>
            </View>
            <View style={ch.track}>
              <View style={[ch.fill, { width: w + '%', backgroundColor: it.color || color, opacity: it.color || hl ? 1 : 0.72 }]} />
            </View>
          </Pressable>
        );
      })}
      {limit && items.length > limit + 1 ? (
        <Pressable onPress={() => { tap('select'); setAll(!all); }} accessibilityRole="button" hitSlop={8}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 4, opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[F.labelLg, { color: C.primary }]}>{all ? 'Show fewer' : `Show all ${items.length}`}</Text>
          <Icon name={all ? 'expand-less' : 'expand-more'} size={18} color={C.primary} />
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------------- Band bar: one bar split into Low / Moderate / High ----------------
// bands: [{ label, count, tone }] with tone positive | warning | critical. Each band carries its status colour,
// icon and label, so the meaning never rests on colour alone.
export function BandBar({ bands, height = 16 }) {
  const g = useGrow([bands.map(b => b.count).join(',')]);
  const n = bands.reduce((a, b) => a + b.count, 0) || 1;
  const shown = bands.filter(b => b.count > 0);
  return (
    <View style={{ gap: S.sm }} accessible accessibilityLabel={bands.map(b => `${b.label} ${pct(b.count / n)}`).join(', ')}>
      <View style={{ height, flexDirection: 'row', borderRadius: R.full, overflow: 'hidden', backgroundColor: C.surfaceDim }}>
        {shown.map((b, i) => <View key={b.label} style={{ width: (b.count / n) * 100 * g + '%', backgroundColor: (TONE[b.tone] || TONE.info).fg, borderRightWidth: i < shown.length - 1 ? 2 : 0, borderRightColor: C.card }} />)}
      </View>
      <View style={{ flexDirection: 'row', gap: S.sm }}>
        {bands.map(b => {
          const t = TONE[b.tone] || TONE.info;
          return (
            <View key={b.label} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon name={t.icon} size={14} color={t.fg} />
              <Text style={[F.labelSm, { flexShrink: 1 }]} numberOfLines={1}>{b.label}</Text>
              <Text style={[F.mono, { marginLeft: 'auto' }]}>{pct(b.count / n)}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

// ---------------- Dumbbell: inside vs outside campus ----------------
export function Dumbbell({ rows, onPress, width = 320 }) {
  const g = useGrow([rows.map(r => r.b).join(',')]);
  const [w, setW] = useState(width);
  const pad = 14, iw = w - pad * 2;
  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)} style={{ gap: S.md }}>
      <View style={{ flexDirection: 'row', gap: S.lg }}>
        <View style={ch.legendItem}><View style={[ch.dot, { backgroundColor: C.primary }]} /><Text style={F.labelSm}>Inside campus</Text></View>
        <View style={ch.legendItem}><View style={[ch.dot, { backgroundColor: C.white, borderWidth: 3, borderColor: '#C2410C' }]} /><Text style={F.labelSm}>Outside campus</Text></View>
      </View>
      {rows.map((r, i) => {
        const xa = pad + r.a * iw, xb = pad + (r.a + (r.b - r.a) * g) * iw;
        return (
          <Pressable key={r.label} onPress={onPress ? () => { tap('select'); onPress(r, i); } : undefined}
            accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${r.label}: ${pct(r.a)} inside, ${pct(r.b)} outside`}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: S.sm }}>
              <Text style={[F.label, { color: C.text, flex: 1 }]} numberOfLines={1}>{r.label}</Text>
              <Text style={F.mono}>{pct(r.a)} → {pct(r.b)}</Text>
            </View>
            <Svg width={w} height={22}>
              <Line x1={pad} x2={w - pad} y1={11} y2={11} stroke={C.outlineVariant} strokeWidth={1} />
              <Line x1={xa} x2={xb} y1={11} y2={11} stroke={r.b < r.a ? '#F2B45A' : '#7FA3F0'} strokeWidth={4} strokeLinecap="round" />
              <Circle cx={xa} cy={11} r={7} fill={C.primary} />
              <Circle cx={xb} cy={11} r={6} fill={C.white} stroke="#C2410C" strokeWidth={3} />
            </Svg>
          </Pressable>
        );
      })}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: pad - 6 }}>
        {['0%', '50%', '100%'].map(t => <Text key={t} style={F.labelSm}>{t}</Text>)}
      </View>
    </View>
  );
}

// ---------------- Vertical columns (answers / months / weekdays) ----------------
export function Columns({ values, labels, height = 120, colorFor, format = v => String(v), onPress, highlight, unit = '' }) {
  const g = useGrow([values.join(',')]);
  const [sel, setSel] = useState(-1);
  const max = Math.max(1, ...values);
  return (
    <View>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 4, borderBottomWidth: 1, borderBottomColor: C.outlineVariant }}>
        {values.map((v, i) => {
          const on = sel === i || (sel < 0 && highlight === i);
          return (
            <Pressable key={i} style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' }} onPress={() => { tap('select'); setSel(sel === i ? -1 : i); onPress && onPress(i); }}
              accessibilityLabel={`${labels[i]}: ${v}${unit ? ' ' + unit : ''}`}>
              <Text style={[F.mono, { fontSize: 10, marginBottom: 2, color: on ? C.text : C.textMuted, fontWeight: on ? '700' : '600' }]}>{v ? format(v) : ''}</Text>
              <View style={{ width: '100%', height: Math.max(v > 0 ? 3 : 0, (v / max) * (height - 18) * g), backgroundColor: colorFor ? colorFor(v, i, on) : (on ? C.primary : '#93A8F8'), borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 4, marginTop: 4 }}>
        {labels.map((l, i) => <Text key={i} style={[F.labelSm, { flex: 1, textAlign: 'center', fontSize: 10, color: sel === i ? C.text : C.textMuted }]} numberOfLines={2}>{l}</Text>)}
      </View>
    </View>
  );
}

// ---------------- Mini sparkline ----------------
export function Sparkline({ values, width = 120, height = 36, color = C.sky }) {
  const max = Math.max(1, ...values), n = values.length;
  const pts = values.map((v, i) => [(i / Math.max(1, n - 1)) * (width - 4) + 2, height - 4 - (v / max) * (height - 8)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  return (
    <Svg width={width} height={height}>
      <Path d={d + ` L ${width - 2} ${height} L 2 ${height} Z`} fill={color} opacity={0.18} />
      <Path d={d} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      {pts.length ? <Circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={3.5} fill={color} /> : null}
    </Svg>
  );
}

// Accessible data table: the table view of every chart
export function DataTable({ head, rows }) {
  return (
    <View style={{ borderWidth: 1, borderColor: C.outlineVariant, borderRadius: R.md, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', backgroundColor: C.surfaceDim }}>
        {head.map((h, i) => <Text key={i} style={[F.labelSm, { flex: i === 0 ? 2.2 : 1, padding: 6, textAlign: i ? 'right' : 'left', color: C.text }]}>{h}</Text>)}
      </View>
      {rows.map((r, k) => (
        <View key={k} style={{ flexDirection: 'row', backgroundColor: k % 2 ? C.card : C.white }}>
          {r.map((c, i) => <Text key={i} style={[i ? F.mono : F.label, { flex: i === 0 ? 2.2 : 1, padding: 6, textAlign: i ? 'right' : 'left', color: C.text, fontWeight: i ? '600' : '400' }]} numberOfLines={2}>{c}</Text>)}
        </View>
      ))}
    </View>
  );
}

const ch = StyleSheet.create({
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  track: { height: 10, borderRadius: R.full, backgroundColor: C.white, borderWidth: 1, borderColor: C.outlineVariant, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: R.full },
});
