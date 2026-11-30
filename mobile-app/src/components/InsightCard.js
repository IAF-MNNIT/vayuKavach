import React, { useState } from 'react';
import { View, Text, LayoutAnimation, Platform, UIManager } from 'react-native';
import { C, F, S, R, TONE } from '../theme';
import { Icon, PressableScale } from './ui';

// Only needed on the legacy architecture; under Fabric (newArchEnabled) LayoutAnimation is always on and this call just warns.
if (Platform.OS === 'android' && !global.nativeFabricUIManager && !global.RN$Bridgeless &&UIManager.setLayoutAnimationEnabledExperimental) UIManager.setLayoutAnimationEnabledExperimental(true);

// Expandable plain-English insight with the statistical evidence behind it
export default function InsightCard({ ins, compact, width }) {
  const [open, setOpen] = useState(false);
  const t = TONE[ins.tone] || TONE.info;
  const toggle = () => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setOpen(!open); };
  return (
    <PressableScale onPress={toggle} scaleTo={0.98} style={[{ backgroundColor: C.white, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, borderLeftWidth: 4, borderLeftColor: t.fg, padding: S.md, gap: 6 }, width ? { width } : null]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
        <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}><Icon name={t.icon} size={16} color={t.fg} /></View>
        <Text style={[F.labelSm, { color: t.fg, textTransform: 'uppercase' }]}>{t.label} · {ins.scope}</Text>
        <View style={{ flex: 1 }} />
        <Icon name={open ? 'expand-less' : 'expand-more'} color={C.outline} />
      </View>
      <Text style={F.title}>{ins.title}</Text>
      <Text style={[F.body, { color: C.text }]} numberOfLines={open || !compact ? undefined : 3}>{ins.body}</Text>
      {open && ins.evidence ? (
        <View style={{ backgroundColor: C.card, borderRadius: R.md, padding: S.sm, flexDirection: 'row', gap: 6 }}>
          <Icon name="functions" size={16} color={C.primary} />
          <Text style={[F.mono, { flex: 1, color: C.textMuted }]}>{ins.evidence}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}
