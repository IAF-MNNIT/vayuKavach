// Interactive chart kit built on react-native-svg + Views. Every chart animates in and responds to taps.
import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import Svg, { G, Path, Circle, Rect, Line, Text as SvgText } from 'react-native-svg';
import { C, F, S, R, SEQ, DIV } from '../theme';
import { useGrow, tap } from '../components/ui';

const pct = x => (x === null || x === undefined || !isFinite(x)) ? '–' : Math.round(x * 100) + '%';

// ---------------- Donut ----------------
function arc(cx, cy, r, a0, a1) {
  const p = a => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1); const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
}
export function Donut({ data, size = 150, stroke = 22, center, centerSub, onSelect }) {
  const [sel, setSel] = useState(-1);
  const g = useGrow([JSON.stringify(data.map(d => d.value))]);
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const r = (size - stroke) / 2 - 4, cx = size / 2, cy = size / 2;
  let a = -Math.PI / 2; const gap = data.filter(d => d.value > 0).length > 1 ? 0.03 : 0;
  const pick = i => { tap('select'); const n = sel === i ? -1 : i; setSel(n); onSelect && onSelect(n >= 0 ? data[n] : null); };
  const active = sel >= 0 ? data[sel] : null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.lg }}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Circle cx={cx} cy={cy} r={r} stroke={C.surfaceDim} strokeWidth={stroke} fill="none" />
          {data.map((d, i) => {
            if (d.value <= 0) return null;
            const sweep = (d.value / total) * 2 * Math.PI * g; const a0 = a + gap / 2, a1 = Math.max(a0 + 0.001, a + sweep - gap / 2); a += sweep;
            const on = sel === i;
            return <Path key={i} d={arc(cx, cy, r, a0, a1)} stroke={d.color} strokeWidth={on ? stroke + 8 : stroke} strokeLinecap="butt" fill="none" opacity={sel >= 0 && !on ? 0.35 : 1} onPress={() => pick(i)} />;
          })}
        </Svg>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={[F.metric, { fontSize: 22 }]}>{active ? pct(active.value / total) : center}</Text>
          <Text style={[F.labelSm, { textAlign: 'center', maxWidth: size - stroke * 2 - 8 }]} numberOfLines={2}>{active ? active.label : centerSub}</Text>
        </View>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        {data.map((d, i) => (
          <Pressable key={i} onPress={() => pick(i)} style={[ch.legendRow, sel === i && { backgroundColor: C.primaryContainer }]}>
            <View style={[ch.swatch, { backgroundColor: d.color }]} />
            <Text style={[F.label, { flex: 1, color: C.text, fontWeight: sel === i ? '700' : '400' }]} numberOfLines={1}>{d.label}</Text>
            <Text style={F.mono}>{d.display !== undefined ? d.display : pct(d.value / total)}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ---------------- Ranked horizontal bars with 95% CI whiskers ----------------
export function RankedBars({ items, max = 1, format = pct, color = C.royal, onPress, showCI = true, highlight }) {
  const g = useGrow([items.length, max, items.map(i => i.value).join(',')]);
  return (
    <View style={{ gap: S.sm }}>
      {items.map((it, i) => {
        const w = Math.max(0, Math.min(1, it.value / max)) * 100 * g;
        const hl = highlight === undefined ? i === 0 : highlight === i;
        return (
          <Pressable key={it.key || it.label} onPress={onPress ? () => { tap('select'); onPress(it, i); } : undefined} style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3, gap: S.sm }}>
              <Text style={[F.body, { color: C.text, flex: 1, fontWeight: hl ? '700' : '400' }]} numberOfLines={1}>{it.label}</Text>
              <Text style={[F.mono, { color: hl ? C.primary : C.text }]}>{format(it.value)}{it.sub ? '  ' + it.sub : ''}</Text>
            </View>
            <View style={ch.track}>
              <View style={[ch.fill, { width: w + '%', backgroundColor: it.color || (hl ? C.primary : color) }]} />
              {showCI && it.lo !== undefined && isFinite(it.lo) ? (
                <View pointerEvents="none" style={[ch.ci, { left: (it.lo / max) * 100 + '%', width: Math.max(0.5, ((it.hi - it.lo) / max) * 100) + '%', opacity: g }]}>
                  <View style={ch.ciLine} /><View style={[ch.ciCap, { left: 0 }]} /><View style={[ch.ciCap, { right: 0 }]} />
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------- Diverging stacked Likert ----------------
export function LikertStack({ items, labels, onPress, sortKey }) {
  const g = useGrow([items.length, sortKey]);
  return (
    <View style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginBottom: 2 }}>
        {labels.map((l, i) => (
          <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={[ch.swatch, { backgroundColor: DIV[i] }]} /><Text style={F.labelSm}>{i + 1} {l}</Text>
          </View>
        ))}
      </View>
      {items.map((it, k) => {
        const n = it.dist.reduce((a, b) => a + b, 0) || 1; const p = it.dist.map(v => v / n);
        const left = p[0] + p[1] + p[2] / 2; // share left of the neutral midline
        return (
          <Pressable key={it.id || it.label} onPress={onPress ? () => { tap('select'); onPress(it, k); } : undefined} style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: S.sm }}>
              <Text style={[F.label, { color: C.text, flex: 1 }]} numberOfLines={1}>{it.label}</Text>
              <Text style={F.mono}>{it.right}</Text>
            </View>
            <View style={{ height: 14, marginTop: 3, flexDirection: 'row' }}>
              <View style={{ width: (0.5 - left * 0.5 * g) * 100 + '%' }} />
              {p.map((v, i) => v > 0 ? <View key={i} style={{ width: v * 50 * g + '%', backgroundColor: DIV[i], borderRightWidth: 2, borderRightColor: C.card, borderTopLeftRadius: i === firstNz(p) ? 4 : 0, borderBottomLeftRadius: i === firstNz(p) ? 4 : 0, borderTopRightRadius: i === lastNz(p) ? 4 : 0, borderBottomRightRadius: i === lastNz(p) ? 4 : 0 }} /> : null)}
            </View>
          </Pressable>
        );
      })}
      <View style={{ position: 'absolute', left: '50%', top: 22, bottom: 0, width: 1, backgroundColor: C.outline, opacity: 0.6 }} pointerEvents="none" />
    </View>
  );
}
const firstNz = p => p.findIndex(v => v > 0);
const lastNz = p => { for (let i = p.length - 1; i >= 0; i--) if (p[i] > 0) return i; return -1; };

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
          <Pressable key={r.label} onPress={onPress ? () => { tap('select'); onPress(r, i); } : undefined}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: S.sm }}>
              <Text style={[F.label, { color: C.text, flex: 1 }]} numberOfLines={1}>{r.label}</Text>
              <Text style={[F.mono, { color: r.b < r.a - 0.1 ? '#C2410C' : C.text }]}>{pct(r.a)} → {pct(r.b)}</Text>
            </View>
            <Svg width={w} height={22}>
              <Line x1={pad} x2={w - pad} y1={11} y2={11} stroke={C.outlineVariant} strokeWidth={1} />
              {[0.25, 0.5, 0.75].map(t => <Line key={t} x1={pad + t * iw} x2={pad + t * iw} y1={6} y2={16} stroke={C.outlineVariant} strokeWidth={1} />)}
              <Line x1={xa} x2={xb} y1={11} y2={11} stroke={r.b < r.a ? '#F2B45A' : '#7FA3F0'} strokeWidth={4} strokeLinecap="round" />
              <Circle cx={xa} cy={11} r={7} fill={C.primary} />
              <Circle cx={xb} cy={11} r={6} fill={C.white} stroke="#C2410C" strokeWidth={3} />
            </Svg>
          </Pressable>
        );
      })}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: pad - 6 }}>
        {['0%', '25%', '50%', '75%', '100%'].map(t => <Text key={t} style={F.labelSm}>{t}</Text>)}
      </View>
    </View>
  );
}

// ---------------- Vertical columns (histogram / months / weekdays) ----------------
export function Columns({ values, labels, height = 120, colorFor, format = v => String(v), onPress, highlight }) {
  const g = useGrow([values.join(',')]);
  const [sel, setSel] = useState(-1);
  const max = Math.max(1, ...values);
  return (
    <View>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 4, borderBottomWidth: 1, borderBottomColor: C.outlineVariant }}>
        {values.map((v, i) => {
          const on = sel === i || (sel < 0 && highlight === i);
          return (
            <Pressable key={i} style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' }} onPress={() => { tap('select'); setSel(sel === i ? -1 : i); onPress && onPress(i); }}>
              <Text style={[F.mono, { fontSize: 10, marginBottom: 2, color: on ? C.primary : C.textMuted }]}>{v ? format(v) : ''}</Text>
              <View style={{ width: '100%', height: Math.max(v > 0 ? 3 : 0, (v / max) * (height - 18) * g), backgroundColor: colorFor ? colorFor(v, i, on) : (on ? C.primary : '#93A8F8'), borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 4, marginTop: 4 }}>
        {labels.map((l, i) => <Text key={i} style={[F.labelSm, { flex: 1, textAlign: 'center', fontSize: 10, color: sel === i ? C.primary : C.textMuted }]} numberOfLines={1}>{l}</Text>)}
      </View>
    </View>
  );
}

// ---------------- Gauge (0..100) ----------------
export function Gauge({ value, inside, size = 200, label, lowLabel = '0 safe', highLabel = '100 risky' }) {
  const g = useGrow([value]);
  const r = size / 2 - 16, cx = size / 2, cy = size / 2;
  const a = v => Math.PI + (Math.max(0, Math.min(100, v)) / 100) * Math.PI;
  const pt = v => [cx + r * Math.cos(a(v)), cy + r * Math.sin(a(v))];
  const band = (from, to, col) => { const [x0, y0] = pt(from), [x1, y1] = pt(to); return <Path d={`M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`} stroke={col} strokeWidth={14} fill="none" />; };
  const [nx, ny] = [cx + (r - 22) * Math.cos(a(value * g)), cy + (r - 22) * Math.sin(a(value * g))];
  const hasInside = typeof inside === 'number' && isFinite(inside);
  const [ix, iy] = hasInside ? pt(inside) : [0, 0];
  return (
    <View style={{ alignItems: 'center' }}>
      <Svg width={size} height={size / 2 + 20}>
        {band(0, 24.5, '#BBF7D0')}{band(25.5, 49.5, '#FDE68A')}{band(50.5, 100, '#FECACA')}
        {hasInside ? <Circle cx={ix} cy={iy} r={6} fill={C.primary} stroke={C.white} strokeWidth={2} /> : null}
        <Line x1={cx} y1={cy} x2={nx} y2={ny} stroke={C.navy} strokeWidth={4} strokeLinecap="round" />
        <Circle cx={cx} cy={cy} r={8} fill={C.navy} />
        <SvgText x={16} y={cy + 16} fontSize={10} fill={C.textMuted}>{lowLabel}</SvgText>
        <SvgText x={size - 16} y={cy + 16} fontSize={10} fill={C.textMuted} textAnchor="end">{highLabel}</SvgText>
      </Svg>
      <Text style={[F.metric, { marginTop: -6 }]}>{Math.round(value * g)}<Text style={F.label}> /100</Text></Text>
      {label ? <Text style={F.label}>{label}</Text> : null}
    </View>
  );
}

// ---------------- Box plots per group ----------------
export function BoxPlots({ groups, max = 100 }) {
  const [w, setW] = useState(300);
  const g = useGrow([groups.map(x => x.median).join(',')]);
  const lw = 124, iw = w - lw - 8; const X = v => lw + (v / max) * iw;
  const short = (t, n) => { const s = String(t); const lbl = s.length > 15 ? s.slice(0, 14) + '…' : s; return lbl + ' (' + n + ')'; };
  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)}>
      <Svg width={w} height={groups.length * 30 + 18}>
        {[0, 25, 50, 75, 100].map(t => (
          <G key={t}><Line x1={X(t)} x2={X(t)} y1={0} y2={groups.length * 30} stroke={C.outlineVariant} strokeWidth={1} strokeDasharray="3,3" />
            <SvgText x={X(t)} y={groups.length * 30 + 13} fontSize={10} fill={C.textMuted} textAnchor="middle">{t}</SvgText></G>
        ))}
        {groups.map((gr, i) => {
          const y = i * 30 + 15;
          return (
            <G key={gr.label}>
              <SvgText x={0} y={y + 4} fontSize={11} fill={C.text}>{short(gr.label, gr.n)}</SvgText>
              {gr.n > 0 ? (
                <G opacity={g}>
                  <Line x1={X(gr.min)} x2={X(gr.max)} y1={y} y2={y} stroke={C.outline} strokeWidth={1.5} />
                  <Rect x={X(gr.q1)} y={y - 8} width={Math.max(2, X(gr.q3) - X(gr.q1))} height={16} rx={4} fill="#C7D2FE" stroke={C.royal} strokeWidth={1.5} />
                  <Line x1={X(gr.median)} x2={X(gr.median)} y1={y - 9} y2={y + 9} stroke={C.primary} strokeWidth={3} />
                </G>
              ) : <SvgText x={lw} y={y + 4} fontSize={10} fill={C.textMuted}>no responses</SvgText>}
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

// ---------------- Correlation heatmap ----------------
export function Heatmap({ matrix, labels, onSelect }) {
  const [w, setW] = useState(300);
  const [sel, setSel] = useState(null);
  const n = labels.length, lw = 0, cell = Math.floor((w - lw) / n);
  const color = v => {
    if (v >= 0) { const i = Math.min(SEQ.length - 1, Math.floor(v * SEQ.length)); return SEQ[i]; }
    const a = Math.min(1, -v); return a > 0.5 ? '#C2410C' : a > 0.25 ? '#F2B45A' : '#FDE7C8';
  };
  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)}>
      <Svg width={cell * n} height={cell * n}>
        {matrix.map((row, i) => row.map((v, j) => (
          <Rect key={i + '-' + j} x={j * cell} y={i * cell} width={cell - 1.5} height={cell - 1.5} rx={2}
            fill={i === j ? C.navy : color(v)} stroke={sel && sel.i === i && sel.j === j ? C.alert : 'none'} strokeWidth={2}
            onPress={() => { if (i === j) return; tap('select'); const s = { i, j, v }; setSel(s); onSelect && onSelect(s); }} />
        )))}
      </Svg>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: S.sm, flexWrap: 'wrap' }}>
        <Text style={F.labelSm}>ρ:</Text>
        {[-0.6, -0.3, 0.1, 0.3, 0.5, 0.7, 0.9].map(v => <View key={v} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}><View style={[ch.swatch, { backgroundColor: color(v) }]} /><Text style={[F.labelSm, { fontSize: 9 }]}>{v}</Text></View>)}
      </View>
      {sel ? <Text style={[F.body, { marginTop: S.sm, color: C.text }]}><Text style={{ fontWeight: '700' }}>{labels[sel.i]}</Text> × <Text style={{ fontWeight: '700' }}>{labels[sel.j]}</Text>: Spearman ρ = {sel.v.toFixed(2)}</Text>
        : <Text style={[F.labelSm, { marginTop: S.sm }]}>Tap any cell to see the pair. Rows and columns follow the questionnaire order (6.1 → 6.16).</Text>}
    </View>
  );
}

// ---------------- 24-hour radial clock ----------------
export function Clock24({ byHour, meanHour, R: Rbar, size = 220 }) {
  const g = useGrow([byHour.join(',')]);
  const [sel, setSel] = useState(-1);
  const cx = size / 2, cy = size / 2, r0 = 34, r1 = size / 2 - 22; const max = Math.max(1, ...byHour);
  const ang = h => (h / 24) * 2 * Math.PI - Math.PI / 2;
  const wedge = (h, len) => {
    const a0 = ang(h) + 0.03, a1 = ang(h + 1) - 0.03, ro = r0 + len;
    const p = (a, rr) => (cx + rr * Math.cos(a)).toFixed(2) + ' ' + (cy + rr * Math.sin(a)).toFixed(2);
    return `M ${p(a0, r0)} L ${p(a0, ro)} A ${ro} ${ro} 0 0 1 ${p(a1, ro)} L ${p(a1, r0)} A ${r0} ${r0} 0 0 0 ${p(a0, r0)} Z`;
  };
  const night = h => h < 6 || h >= 19;
  return (
    <View style={{ alignItems: 'center' }}>
      <Svg width={size} height={size}>
        <Circle cx={cx} cy={cy} r={r1} fill="none" stroke={C.outlineVariant} strokeDasharray="2,4" />
        <Circle cx={cx} cy={cy} r={(r0 + r1) / 2} fill="none" stroke={C.outlineVariant} strokeDasharray="2,4" />
        {byHour.map((v, h) => (
          <Path key={h} d={wedge(h, Math.max(2, (v / max) * (r1 - r0) * g))} fill={v === 0 ? C.surfaceDim : (sel === h ? C.alert : night(h) ? C.navy : '#4F6FE6')}
            onPress={() => { tap('select'); setSel(sel === h ? -1 : h); }} />
        ))}
        {[0, 6, 12, 18].map(h => { const a = ang(h); return <SvgText key={h} x={cx + (r1 + 12) * Math.cos(a)} y={cy + (r1 + 12) * Math.sin(a) + 4} fontSize={11} fontWeight="700" fill={C.textMuted} textAnchor="middle">{String(h).padStart(2, '0')}</SvgText>; })}
        {isFinite(meanHour) ? (
          <G>
            <Line x1={cx} y1={cy} x2={cx + (r0 - 6 + (r1 - r0) * Rbar) * Math.cos(ang(meanHour))} y2={cy + (r0 - 6 + (r1 - r0) * Rbar) * Math.sin(ang(meanHour))} stroke={C.alert} strokeWidth={3} strokeLinecap="round" />
            <Circle cx={cx} cy={cy} r={5} fill={C.alert} />
          </G>
        ) : null}
      </Svg>
      <Text style={[F.label, { textAlign: 'center' }]}>
        {sel >= 0 ? `${String(sel).padStart(2, '0')}:00–${String((sel + 1) % 24).padStart(2, '0')}:00 → ${byHour[sel]} accident(s)` : 'Tap a wedge. Dark = night hours (19:00–06:00). Red arrow = circular mean time; its length = clustering strength (R).'}
      </Text>
    </View>
  );
}

// ---------------- 100% stacked bars (crosstab) ----------------
export function StackedRows({ rows, cols, table, colors }) {
  const g = useGrow([JSON.stringify(table)]);
  return (
    <View style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
        {cols.map((c, i) => <View key={c} style={ch.legendItem}><View style={[ch.swatch, { backgroundColor: colors[i] }]} /><Text style={F.labelSm}>{c}</Text></View>)}
      </View>
      {rows.map((r, i) => {
        const tot = table[i].reduce((a, b) => a + b, 0);
        return (
          <View key={r}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={[F.label, { color: C.text }]}>{r}</Text><Text style={F.mono}>n={tot}</Text></View>
            <View style={[ch.track, { height: 16, flexDirection: 'row', marginTop: 3, backgroundColor: C.surfaceDim }]}>
              {tot > 0 ? table[i].map((v, j) => v > 0 ? <View key={j} style={{ width: (v / tot) * 100 * g + '%', backgroundColor: colors[j], borderRightWidth: 2, borderRightColor: C.card, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.white, fontSize: 10, fontWeight: '700' }}>{v}</Text></View> : null) : null}
            </View>
          </View>
        );
      })}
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

// Accessible data table fallback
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
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingHorizontal: 6, borderRadius: R.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  track: { height: 10, borderRadius: R.full, backgroundColor: C.white, borderWidth: 1, borderColor: C.outlineVariant, overflow: 'visible', position: 'relative' },
  fill: { height: '100%', borderRadius: R.full },
  ci: { position: 'absolute', top: -3, height: 14, justifyContent: 'center' },
  ciLine: { height: 1.5, backgroundColor: C.navy },
  ciCap: { position: 'absolute', top: 2, width: 1.5, height: 10, backgroundColor: C.navy },
});
