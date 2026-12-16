import React from 'react';
import { View, Text, Linking } from 'react-native';
import { C, F, S, R, MOD } from '../theme';
import { Icon, PressableScale } from './ui';
import { GradientFill, Breathe } from './motion';
import { HELPLINE, EMERGENCY_NUMBER } from '../brand';

const TEAL = MOD.mental.color, INK = '#134E4A';
export const dial = tel => { Linking.openURL('tel:' + tel).catch(() => {}); };

// One tappable button per helpline number (opens the phone's dialer); a number marked `dial: false` is only shown
export function CallButtons({ solid }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
      {HELPLINE.numbers.map(n => n.dial === false ? (
        <View key={n.tel} accessible accessibilityLabel={`${HELPLINE.name} ${n.label}`}
          style={{ flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, paddingHorizontal: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: TEAL, backgroundColor: solid ? TEAL : C.white }}>
          <Icon name="phone" size={18} color={solid ? C.white : TEAL} />
          <Text style={[F.labelLg, { color: solid ? C.white : TEAL }]} selectable>{n.label}</Text>
        </View>
      ) : (
        <PressableScale key={n.tel} onPress={() => dial(n.tel)} accessibilityLabel={`Call ${HELPLINE.name} ${n.label}`}
          style={{ flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, paddingHorizontal: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: TEAL, backgroundColor: solid ? TEAL : C.white }}>
          <Icon name="call" size={18} color={solid ? C.white : TEAL} />
          <Text style={[F.labelLg, { color: solid ? C.white : TEAL }]}>Call {n.label}</Text>
        </PressableScale>
      ))}
    </View>
  );
}

// Helpline card: name, numbers as call buttons, and the emergency number
export function HelplineCard({ title = 'Need to talk?', body, solid, fancy }) {
  return (
    <View style={{ gap: S.sm, padding: S.md, borderRadius: R.lg, overflow: 'hidden', backgroundColor: MOD.mental.bg, borderWidth: 1, borderColor: '#99F6E4' }}>
      {fancy ? <GradientFill colors={['#CCFBF1', '#E0F2FE']} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: S.sm }}>
        {fancy ? <Breathe min={0.92} max={1.08} duration={3600}><Icon name="support-agent" size={28} color={TEAL} /></Breathe> : <Icon name="support-agent" size={24} color={TEAL} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[F.title, { color: INK }]}>{title}</Text>
          <Text style={[F.body, { color: INK }]}>{body || <>Call the <Text style={{ fontWeight: '700' }}>{HELPLINE.name}</Text>{HELPLINE.about ? ` (${HELPLINE.about})` : ''}. In an emergency call <Text style={{ fontWeight: '700' }}>{EMERGENCY_NUMBER}</Text>.</>}</Text>
        </View>
      </View>
      <CallButtons solid={solid} />
    </View>
  );
}
