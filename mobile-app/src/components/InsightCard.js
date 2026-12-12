import React from 'react';
import { View, Text } from 'react-native';
import { C, F, S, R, TONE } from '../theme';
import { Icon } from './ui';
import { plainInsight } from '../plain';

// One finding in plain language. The statistical working behind it stays with the analysts (API / engines).
export default function InsightCard({ ins, width }) {
  const p = plainInsight(ins);
  const t = TONE[p.tone] || TONE.info;
  return (
    <View accessible accessibilityLabel={`${t.label}. ${p.title}. ${p.body}`}
      style={[{ backgroundColor: C.white, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, borderLeftWidth: 4, borderLeftColor: t.fg, padding: S.md, gap: 6 }, width ? { width } : null]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}><Icon name={t.icon} size={15} color={t.fg} /></View>
        <Text style={[F.labelSm, { color: t.fg, textTransform: 'uppercase' }]}>{t.label}</Text>
      </View>
      <Text style={F.title}>{p.title}</Text>
      <Text style={[F.body, { color: C.text }]}>{p.body}</Text>
    </View>
  );
}
