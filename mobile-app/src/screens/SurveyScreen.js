import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, ScrollView, View, Text, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import schema from '../data/surveySchema.json';
import { useData, newId } from '../store/DataContext';
import { PAIRS, riskOf } from '../engine/survey';
import { C, F, S, R, DIV } from '../theme';
import { AppHeader, Button, Icon, PressableScale, Chip, tap, Card } from '../components/ui';

const DRAFT = 'iaf.surveyDraft.v1';
const sections = schema.sections;

// list of answer keys a question needs, with required flag
function fieldsOf(q) {
  if (q.type === 'likertGroup') return q.items.map(it => ({ key: it.id, required: !!it.required, label: it.number }));
  return [{ key: q.id, required: !!q.required, label: q.number ? 'Q' + q.number : q.text }];
}
function isAnswered(q, key, a) {
  const v = a[key];
  if (q.type === 'multi') return Array.isArray(v) && v.length > 0 && (v.indexOf('Other') < 0 || String(a[q.id + '_other'] || '').trim().length > 0);
  if (q.type === 'text') return String(v || '').trim().length > 0;
  if (q.allowOther && v === 'Other') return String(a[q.id + '_other'] || '').trim().length > 0;
  return v !== undefined && v !== null && v !== '';
}

export default function SurveyScreen({ go }) {
  const { addSurvey, insights } = useData();
  const [step, setStep] = useState(0);
  const [a, setA] = useState({});
  const [missing, setMissing] = useState({});
  const [done, setDone] = useState(null);
  const scroller = useRef(null);
  const ys = useRef({});
  const prog = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(0)).current;

  useEffect(() => { AsyncStorage.getItem(DRAFT).then(d => { if (d) { const o = JSON.parse(d); setA(o.a || {}); setStep(o.step || 0); } }).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => AsyncStorage.setItem(DRAFT, JSON.stringify({ a, step })).catch(() => {}), 300); return () => clearTimeout(t); }, [a, step]);

  const sec = sections[step];
  const allFields = useMemo(() => sections.map(s => s.questions.reduce((acc, q) => acc.concat(fieldsOf(q).map(f => Object.assign({ q }, f))), [])), []);
  const stepFields = allFields[step];
  const answeredInStep = stepFields.filter(f => isAnswered(f.q, f.key, a)).length;
  const totalReq = allFields.flat().filter(f => f.required).length;
  const answeredReq = allFields.flat().filter(f => f.required && isAnswered(f.q, f.key, a)).length;
  useEffect(() => { Animated.spring(prog, { toValue: answeredReq / totalReq, useNativeDriver: false, speed: 12, bounciness: 4 }).start(); }, [answeredReq]);

  const set = (k, v) => { setA(p => Object.assign({}, p, { [k]: v })); if (missing[k]) setMissing(m => { const n = Object.assign({}, m); delete n[k]; return n; }); };

  const validate = () => {
    const miss = {}; stepFields.forEach(f => { if (f.required && !isAnswered(f.q, f.key, a)) miss[f.key] = true; });
    setMissing(miss);
    const first = stepFields.find(f => miss[f.key]);
    if (first) {
      tap('error');
      Animated.sequence([10, -10, 7, -7, 0].map(v => Animated.timing(shake, { toValue: v, duration: 55, useNativeDriver: true }))).start();
      const y = (ys.current[first.q.id] || 0) + (first.q.type === 'likertGroup' ? (ys.current[first.q.id + ':' + first.key] || 0) : 0);
      if (scroller.current) scroller.current.scrollTo({ y: Math.max(0, y - 12), animated: true });
      return false;
    }
    return true;
  };
  const move = d => {
    slide.setValue(d * 40);
    Animated.spring(slide, { toValue: 0, useNativeDriver: true, speed: 16, bounciness: 3 }).start();
    setStep(s => s + d); setMissing({}); ys.current = {};
    setTimeout(() => scroller.current && scroller.current.scrollTo({ y: 0, animated: false }), 10);
  };
  const next = () => {
    if (!validate()) return;
    if (step < sections.length - 1) { tap('select'); move(1); return; }
    const rec = Object.assign({ id: newId('SRV'), timestamp: new Date().toISOString(), source: 'app' }, a);
    if (!Array.isArray(rec.q19)) rec.q19 = [];
    addSurvey(rec); tap('success');
    AsyncStorage.removeItem(DRAFT).catch(() => {});
    // personal feedback vs cohort
    const mine = 100 * PAIRS.reduce((s, p) => s + riskOf(p, Number(rec[p.outside])), 0) / PAIRS.length;
    const vals = (insights.survey.riskIndex && insights.survey.riskIndex.values) || [];
    const lower = vals.filter(v => v < mine).length;
    setDone({ id: rec.id, mine, pctile: vals.length ? lower / vals.length : null, gaps: PAIRS.filter(p => riskOf(p, Number(rec[p.outside])) - riskOf(p, Number(rec[p.inside])) >= 0.25).map(p => p.label) });
  };

  if (done) return <Completion done={done} go={go} onAgain={() => { setDone(null); setA({}); setStep(0); }} />;

  const width = prog.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker={schema.meta.shortTitle} title={sec.title} onBack={() => (step > 0 ? move(-1) : go('dashboard'))}
        right={<Text style={[F.mono, { color: C.sky }]}>Step {step + 1} of {sections.length}</Text>}>
        <View style={{ marginTop: S.md, height: 8, borderRadius: 4, backgroundColor: 'rgba(0,48,143,0.6)', overflow: 'hidden' }}>
          <Animated.View style={{ width, height: '100%', backgroundColor: C.sky, borderRadius: 4 }} />
        </View>
        <View style={{ flexDirection: 'row', marginTop: S.sm, gap: 6 }}>
          {sections.map((s, i) => (
            <PressableScale key={s.id} onPress={() => { if (i < step) move(i - step); }} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? C.sky : 'rgba(255,255,255,0.15)' }}><View /></PressableScale>
          ))}
        </View>
        <Text style={[F.labelSm, { color: '#BAC7E1', marginTop: 6 }]}>{answeredReq}/{totalReq} mandatory answers · {sec.subtitle} · draft auto-saved</Text>
      </AppHeader>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView ref={scroller} contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Animated.View style={{ gap: S.lg, transform: [{ translateX: slide }] }}>
            {step === 0 ? (
              <Card><Text style={F.body}><Text style={{ fontWeight: '700', color: C.text }}>Purpose: </Text>{schema.meta.purpose}{'\n'}<Text style={{ fontWeight: '700', color: C.text }}>Confidentiality: </Text>{schema.meta.confidentiality} {schema.meta.instructions} An asterisk (*) indicates mandatory questions.</Text></Card>
            ) : null}
            {sec.questions.map(q => (
              <View key={q.id} onLayout={e => { ys.current[q.id] = e.nativeEvent.layout.y; }}>
                <Question q={q} a={a} set={set} missing={missing} ys={ys} />
              </View>
            ))}
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
      <View style={{ flexDirection: 'row', gap: S.md, padding: S.md, borderTopWidth: 1, borderTopColor: C.outlineVariant, backgroundColor: C.white }}>
        <Button title="Previous" icon="chevron-left" variant="secondary" disabled={step === 0} onPress={() => move(-1)} style={{ flex: 1 }} />
        <Animated.View style={{ flex: 1.4, transform: [{ translateX: shake }] }}>
          <Button title={step === sections.length - 1 ? 'Submit Survey' : `Next · ${answeredInStep}/${stepFields.length}`} icon={step === sections.length - 1 ? 'send' : 'chevron-right'} onPress={next} />
        </Animated.View>
      </View>
    </View>
  );
}

function Q({ q, missing, children, title, sub }) {
  return (
    <View style={{ backgroundColor: C.white, borderRadius: R.lg, borderWidth: missing ? 2 : 1, borderColor: missing ? C.alert : C.outlineVariant, padding: S.lg, gap: S.sm }}>
      <Text style={F.title}>{title}{q.required ? <Text style={{ color: C.alert }}> *</Text> : null}</Text>
      {sub}
      {children}
      {missing ? <Text style={[F.labelSm, { color: C.alert }]}>This question is mandatory</Text> : null}
    </View>
  );
}

function Question({ q, a, set, missing, ys }) {
  const title = (q.number ? q.number + '. ' : '') + q.text;
  if (q.type === 'select') {
    return (
      <Q q={q} title={title} missing={missing[q.id]}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
          {q.options.map(o => <Chip key={o} label={q.optionLabels ? `${o} · ${q.optionLabels[o]}` : o} active={a[q.id] === o} onPress={() => set(q.id, o)} />)}
        </View>
      </Q>
    );
  }
  if (q.type === 'single') {
    const grid = q.options.length > 3 && q.options.every(o => o.length < 12);
    return (
      <Q q={q} title={title} missing={missing[q.id]}>
        <View style={grid ? { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm } : { gap: S.sm }}>
          {q.options.map(o => <Option key={o} label={o} on={a[q.id] === o} onPress={() => set(q.id, o)} style={grid ? { width: '48%' } : null} />)}
        </View>
        {q.allowOther && a[q.id] === 'Other' ? <TextInput style={inp} placeholder="Enter your answer" placeholderTextColor={C.outline} value={a[q.id + '_other'] || ''} onChangeText={t => set(q.id + '_other', t)} /> : null}
      </Q>
    );
  }
  if (q.type === 'multi') {
    const sel = Array.isArray(a[q.id]) ? a[q.id] : [];
    const toggle = o => {
      if (sel.indexOf(o) >= 0) set(q.id, sel.filter(x => x !== o));
      else if (sel.length < q.maxSelect) set(q.id, sel.concat([o]));
      else tap('error');
    };
    return (
      <Q q={q} title={title} missing={missing[q.id]} sub={<Text style={[F.label, { color: sel.length === q.maxSelect ? C.warning : C.primary }]}>{sel.length} of {q.maxSelect} selected</Text>}>
        {q.options.map(o => <Option key={o} label={o} on={sel.indexOf(o) >= 0} onPress={() => toggle(o)} square badge={sel.indexOf(o) >= 0 ? sel.indexOf(o) + 1 : null} />)}
        {sel.indexOf('Other') >= 0 ? <TextInput style={inp} placeholder="Other: enter your answer" placeholderTextColor={C.outline} value={a[q.id + '_other'] || ''} onChangeText={t => set(q.id + '_other', t)} /> : null}
      </Q>
    );
  }
  if (q.type === 'text') {
    return (
      <Q q={q} title={title} missing={missing[q.id]}>
        <TextInput style={[inp, { minHeight: 100, textAlignVertical: 'top', paddingTop: S.md }]} multiline placeholder="Enter your answer" placeholderTextColor={C.outline} value={a[q.id] || ''} onChangeText={t => set(q.id, t)} maxLength={1000} />
        <Text style={[F.labelSm, { textAlign: 'right' }]}>{(a[q.id] || '').length}/1000</Text>
      </Q>
    );
  }
  const scale = schema.scales[q.scale];
  if (q.type === 'likert') {
    return (
      <Q q={q} title={title} missing={missing[q.id]} sub={
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <Tag icon={q.location === 'Inside Campus' ? 'domain' : 'directions'} text={q.location} strong={q.location !== 'Inside Campus'} />
          <Tag icon="person" text={q.subject} />
        </View>}>
        <Text style={F.labelSm}>{scale.label}</Text>
        <LikertRow value={a[q.id]} onChange={v => set(q.id, v)} scale={scale} />
      </Q>
    );
  }
  // likertGroup
  return (
    <View style={{ gap: S.md }}>
      <View style={{ backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, padding: S.md, gap: 4 }}>
        <Text style={F.title}>{title}<Text style={{ color: C.alert }}> *</Text></Text>
        <Text style={F.labelSm}>{scale.label}</Text>
      </View>
      {q.items.map(it => (
        <View key={it.id} onLayout={e => { ys.current[q.id + ':' + it.id] = e.nativeEvent.layout.y; }}
          style={{ backgroundColor: C.white, borderRadius: R.lg, borderWidth: missing[it.id] ? 2 : 1, borderColor: missing[it.id] ? C.alert : C.outlineVariant, padding: S.md, gap: S.sm }}>
          <Text style={[F.bodyLg, { fontWeight: '700' }]}>{it.number} {it.text}{it.required ? <Text style={{ color: C.alert }}> *</Text> : null}</Text>
          <LikertRow value={a[it.id]} onChange={v => set(it.id, v)} scale={scale} />
        </View>
      ))}
    </View>
  );
}

function LikertRow({ value, onChange, scale }) {
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {scale.points.map((p, i) => {
          const on = value === p.value;
          return (
            <PressableScale key={p.value} haptic="select" scaleTo={0.88} onPress={() => onChange(p.value)} accessibilityLabel={`${p.value} ${p.label}`}
              style={{ flex: 1, height: 46, borderRadius: R.md, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.primary : C.card, borderWidth: 1, borderColor: on ? C.primary : C.outlineVariant }}>
              <Text style={[F.mono, { fontSize: 16, color: on ? C.white : C.text }]}>{p.value}</Text>
              <View style={{ position: 'absolute', bottom: 4, width: 14, height: 3, borderRadius: 2, backgroundColor: DIV[i], opacity: on ? 1 : 0.6 }} />
            </PressableScale>
          );
        })}
      </View>
      <Text style={[F.labelSm, { marginTop: 4, color: value ? C.primary : C.outline, textAlign: 'center' }]}>{value ? `${value} = ${scale.points[value - 1].label}` : `${scale.points[0].label}  ←→  ${scale.points[4].label}`}</Text>
    </View>
  );
}

function Option({ label, on, onPress, square, style, badge }) {
  return (
    <PressableScale onPress={onPress} haptic="select" scaleTo={0.97} style={[{ flexDirection: 'row', alignItems: 'center', gap: S.md, minHeight: 46, paddingHorizontal: S.md, borderRadius: R.md, borderWidth: 1, backgroundColor: on ? 'rgba(220,225,255,0.5)' : C.card, borderColor: on ? C.primary : C.outlineVariant }, style]}>
      <View style={{ width: 20, height: 20, borderRadius: square ? 5 : 10, borderWidth: 2, borderColor: on ? C.primary : C.outline, backgroundColor: on ? C.primary : C.white, alignItems: 'center', justifyContent: 'center' }}>
        {on ? (badge ? <Text style={{ color: C.white, fontSize: 11, fontWeight: '700' }}>{badge}</Text> : <Icon name={square ? 'check' : 'circle'} size={square ? 14 : 8} color={C.white} />) : null}
      </View>
      <Text style={[F.body, { color: C.text, flex: 1, fontWeight: on ? '700' : '400' }]}>{label}</Text>
    </PressableScale>
  );
}

const Tag = ({ icon, text, strong }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S.sm, paddingVertical: 3, borderRadius: R.full, backgroundColor: strong ? C.warningContainer : C.primaryContainer }}>
    {/* letterSpacing 0: Android (Fabric) under-measures spaced bold text in a row and clips the last glyph ("Self" -> "Sel") */}
    <Icon name={icon} size={12} color={strong ? C.warning : C.primary} /><Text style={[F.labelSm, { color: strong ? C.warning : C.primary, letterSpacing: 0 }]}>{text}</Text>
  </View>
);

const inp = { minHeight: 46, borderWidth: 1, borderColor: C.outlineVariant, borderRadius: R.md, paddingHorizontal: S.md, backgroundColor: C.white, color: C.text, fontSize: 14 };

function Completion({ done, go, onAgain }) {
  const sc = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(sc, { toValue: 1, useNativeDriver: true, speed: 6, bounciness: 14 }).start(); }, []);
  const band = done.mine < 25 ? ['Low', C.success] : done.mine < 50 ? ['Moderate', C.warning] : ['High', C.alert];
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Road Traffic Accident Causes Survey" title="Submission complete" onBack={() => go('dashboard')} />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, alignItems: 'center' }}>
        <Animated.View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: C.successContainer, alignItems: 'center', justifyContent: 'center', transform: [{ scale: sc }] }}>
          <Icon name="check-circle" size={52} color={C.success} />
        </Animated.View>
        <Text style={F.headline}>Survey recorded</Text>
        <Text style={[F.body, { textAlign: 'center' }]}>Reference <Text style={F.mono}>{done.id}</Text>. Your response is saved on this device and is now part of the live analytics.</Text>
        <Card style={{ alignSelf: 'stretch', gap: S.sm }} accent={band[1]}>
          <Text style={F.label}>YOUR PERSONAL RISK INDEX (OUTSIDE CAMPUS)</Text>
          <Text style={[F.metric, { color: band[1] }]}>{Math.round(done.mine)}<Text style={F.label}> /100 · {band[0]}</Text></Text>
          {done.pctile !== null ? <Text style={F.body}>That is higher than {Math.round(done.pctile * 100)}% of colleagues who have responded so far.</Text> : null}
          {done.gaps.length ? <Text style={[F.body, { color: C.text }]}>Your habits slip outside campus for: <Text style={{ fontWeight: '700' }}>{done.gaps.join(', ')}</Text>. The same rules protect you on leave.</Text>
            : <Text style={[F.body, { color: C.success }]}>Your safety habits stay consistent inside and outside campus. Well done.</Text>}
        </Card>
        <Button title="View Data Insights" icon="insights" onPress={() => go('insights', { tab: 'survey' })} style={{ alignSelf: 'stretch' }} />
        <Button title="Fill another response" icon="refresh" variant="secondary" onPress={onAgain} style={{ alignSelf: 'stretch' }} />
        <Button title="Return to Dashboard" variant="ghost" onPress={() => go('dashboard')} style={{ alignSelf: 'stretch' }} />
      </ScrollView>
    </View>
  );
}
