import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, ScrollView, View, Text, TextInput, KeyboardAvoidingView, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useData, newId } from '../store/DataContext';
import { PAIRS, riskOf } from '../engine/survey';
import { indexScore, bandIndex } from '../engine/generic';
import { C, F, S, R, DIV, BAND_COLOR } from '../theme';
import { AppHeader, Button, Icon, PressableScale, Chip, tap, Card } from '../components/ui';
import { MODULES } from '../modules';
import { Confetti, SuccessCheck, useBackGuard } from '../components/motion';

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

// Renders any module's questionnaire from its JSON schema (road, mental health, inadvertent firing)
export default function SurveyScreen({ go, module = 'road' }) {
  const M = MODULES[module] || MODULES.road;
  const schema = M.schema; const sections = schema.sections; const DRAFT = M.draftKey;
  const { addSurvey, addRecord, insights, moduleInsights } = useData();
  const [step, setStep] = useState(0);
  const loaded = useRef(false);
  const [a, setA] = useState({});
  const [missing, setMissing] = useState({});
  const [done, setDone] = useState(null);
  const scroller = useRef(null);
  const ys = useRef({});
  const prog = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(0)).current;

  // Drafts: road and firing answers are saved as you go (restored after a crash or interruption).
  // Mental-health answers are never written to the phone: on a shared phone the next person must not see them.
  const persist = module !== 'mental';
  const draftTimer = useRef(null);
  useEffect(() => {
    if (!persist) { AsyncStorage.removeItem(DRAFT).catch(() => {}); loaded.current = true; return; } // also clears drafts left by older versions
    // restore the draft (defensively: a corrupt draft or one from an older survey version must not crash the screen)
    AsyncStorage.getItem(DRAFT).then(d => {
      if (d) {
        const o = JSON.parse(d);
        if (o && typeof o.a === 'object' && o.a !== null && !Array.isArray(o.a)) setA(o.a);
        const st = Number.isInteger(o && o.step) ? o.step : 0;
        setStep(Math.max(0, Math.min(sections.length - 1, st)));
      }
    }).catch(() => {}).finally(() => { loaded.current = true; });
  }, []);
  useEffect(() => {
    if (!persist || !loaded.current) return undefined;
    // the callback re-checks `loaded`: a save still pending when the survey is submitted must not write the answers back
    draftTimer.current = setTimeout(() => { if (loaded.current) AsyncStorage.setItem(DRAFT, JSON.stringify({ a, step })).catch(() => {}); }, 300);
    return () => clearTimeout(draftTimer.current);
  }, [a, step]);

  useBackGuard(() => { if (!done && step > 0) { move(-1); return true; } return false; });
  const sec = sections[step];
  const allFields = useMemo(() => sections.map(s => s.questions.reduce((acc, q) => acc.concat(fieldsOf(q).map(f => Object.assign({ q }, f))), [])), [sections]);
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
    const rec = Object.assign({ id: newId(M.idPrefix), timestamp: new Date().toISOString(), source: 'app' }, a);
    // only keep "Other" free text when Other is actually selected
    schema.sections.forEach(sc => sc.questions.forEach(q => {
      const k = q.id + '_other'; const v = rec[q.id];
      if (k in rec && !(v === 'Other' || (Array.isArray(v) && v.indexOf('Other') >= 0))) delete rec[k];
      if (q.type === 'multi' && !Array.isArray(v)) rec[q.id] = [];
    }));
    loaded.current = false;
    clearTimeout(draftTimer.current);
    AsyncStorage.removeItem(DRAFT).catch(() => {});
    tap('success');
    if (module !== 'road') {
      const before = moduleInsights(module);
      addRecord(M.surveys, rec);
      const ixs = (schema.analytics && schema.analytics.indices) || [];
      setDone({
        id: rec.id, rec,
        scores: ixs.map((ix, k) => {
          const mine = indexScore(ix, rec);
          const cohort = before && before.survey && before.survey.indices && before.survey.indices[k] ? before.survey.indices[k].values || [] : [];
          return { ix, mine, band: mine === null ? null : ix.bands[bandIndex(ix.bands, mine)], pctile: mine !== null && cohort.length ? cohort.filter(v => v < mine).length / cohort.length : null };
        }),
      });
      return;
    }
    addSurvey(rec);
    // personal feedback vs cohort
    const mine = 100 * PAIRS.reduce((s, p) => s + riskOf(p, Number(rec[p.outside])), 0) / PAIRS.length;
    const vals = (insights.survey.riskIndex && insights.survey.riskIndex.values) || [];
    const lower = vals.filter(v => v < mine).length;
    setDone({ id: rec.id, mine, pctile: vals.length ? lower / vals.length : null, gaps: PAIRS.filter(p => riskOf(p, Number(rec[p.outside])) - riskOf(p, Number(rec[p.inside])) >= 0.25).map(p => p.label) });
  };

  const again = () => { loaded.current = true; setDone(null); setA({}); setStep(0); };
  if (done && module !== 'road') return <GenericCompletion done={done} go={go} M={M} module={module} onAgain={again} />;
  if (done) return <Completion done={done} go={go} onAgain={again} />;

  const width = prog.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker={schema.meta.shortTitle} title={sec.title} onBack={() => (step > 0 ? move(-1) : go(M.home))}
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
              <View style={{ gap: S.md }}>
                <Card><Text style={F.body}><Text style={{ fontWeight: '700', color: C.text }}>Purpose: </Text>{schema.meta.purpose}{'\n'}<Text style={{ fontWeight: '700', color: C.text }}>Confidentiality: </Text>{schema.meta.confidentiality} {schema.meta.instructions} An asterisk (*) indicates mandatory questions.</Text></Card>
                {schema.meta.helpline ? <HelpCard text={schema.meta.helpline} /> : null}
              </View>
            ) : null}
            {sec.questions.map(q => (
              <View key={q.id} onLayout={e => { ys.current[q.id] = e.nativeEvent.layout.y; }}>
                <Question q={q} a={a} set={set} missing={missing} ys={ys} scales={schema.scales} />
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
      {q.note ? <HelpCard text={q.note} compact /> : null}
      {sub}
      {children}
      {missing ? <Text style={[F.labelSm, { color: C.alert }]}>This question is mandatory</Text> : null}
    </View>
  );
}

function Question({ q, a, set, missing, ys, scales }) {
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
        {q.allowOther && a[q.id] === 'Other' ? <TextInput style={inp} placeholder="Enter your answer" placeholderTextColor={C.outline} value={a[q.id + '_other'] || ''} onChangeText={t => set(q.id + '_other', t)} maxLength={200} /> : null}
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
        {sel.indexOf('Other') >= 0 ? <TextInput style={inp} placeholder="Other: enter your answer" placeholderTextColor={C.outline} value={a[q.id + '_other'] || ''} onChangeText={t => set(q.id + '_other', t)} maxLength={200} /> : null}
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
  const scale = scales[q.scale];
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
  const band = done.mine < 25 ? ['Low', C.success] : done.mine < 50 ? ['Moderate', C.warning] : ['High', C.alert];
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Road Traffic Accident Causes Survey" title="Submission complete" onBack={() => go('dashboard')} />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, alignItems: 'center' }}>
        <SuccessCheck />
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
      <Confetti />
    </View>
  );
}

// Support / helpline note (Mental Health module)
function HelpCard({ text, compact }) {
  return (
    <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'flex-start', backgroundColor: '#CCFBF1', borderRadius: R.md, padding: compact ? S.sm : S.md }}>
      <Icon name="support-agent" size={compact ? 18 : 22} color="#0F766E" />
      <Text style={[F.body, { flex: 1, color: '#134E4A' }]}>{text}</Text>
    </View>
  );
}

function GenericCompletion({ done, go, M, module, onAgain }) {
  const r = done.rec;
  const selfHarm = module === 'mental' && typeof r.selfharm === 'string' && r.selfharm !== 'No, not at all';
  const high = done.scores.some(x => x.band && x.band.tone === 'critical');
  const needSupport = module === 'mental' && (selfHarm || high);
  const call = () => { Linking.openURL('tel:14416').catch(() => {}); };
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker={M.schema.meta.shortTitle} title="Submission complete" onBack={() => go(M.home)} />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, alignItems: 'center' }}>
        {needSupport ? (
          <View style={{ alignSelf: 'stretch', backgroundColor: '#CCFBF1', borderRadius: R.lg, padding: S.lg, gap: S.sm, borderLeftWidth: 4, borderLeftColor: '#0F766E' }}>
            <Text style={[F.titleLg, { color: '#134E4A' }]}>You don't have to deal with this alone</Text>
            <Text style={[F.body, { color: '#134E4A' }]}>Your answers suggest things are hard right now. Talking to someone helps. Tele-MANAS is free, confidential and open 24×7, or speak to your unit Medical Officer. If you are in immediate danger, call 112.</Text>
            <Button title="Call Tele-MANAS 14416" icon="call" onPress={call} />
          </View>
        ) : null}
        <SuccessCheck color={module === 'mental' ? '#0F766E' : C.success} bg={module === 'mental' ? '#CCFBF1' : C.successContainer} />
        <Text style={F.headline}>Response recorded</Text>
        <Text style={[F.body, { textAlign: 'center' }]}>Reference <Text style={F.mono}>{done.id}</Text>. {module === 'mental' ? 'Your response is anonymous: it is uploaded without your name and only ever reported as group statistics.' : 'Your response is saved on this device and is now part of the live analytics.'}</Text>
        {done.scores.filter(x => x.mine !== null).map(x => (
          <Card key={x.ix.id} style={{ alignSelf: 'stretch', gap: S.sm }} accent={BAND_COLOR[x.band.tone] || C.primary}>
            <Text style={F.label}>{('Your ' + x.ix.label).toUpperCase()}</Text>
            <Text style={[F.metric, { color: BAND_COLOR[x.band.tone] || C.text }]}>{Math.round(x.mine)}<Text style={F.label}> /100 · {x.band.label}</Text></Text>
            <Text style={F.body}>Higher means {x.ix.higherMeans}.{x.pctile !== null ? ` That is higher than ${Math.round(x.pctile * 100)}% of earlier respondents.` : ''}</Text>
          </Card>
        ))}
        {module === 'mental' ? <Text style={[F.labelSm, { textAlign: 'center' }]}>This is a self-check to help you reflect, not a medical diagnosis.</Text> : null}
        <Button title="View Data Insights" icon="insights" onPress={() => go(M.insights, { tab: 'survey' })} style={{ alignSelf: 'stretch' }} />
        {M.report ? <Button title="Report an Inadvertent Firing" icon="report" variant="alert" onPress={() => go(M.report)} style={{ alignSelf: 'stretch' }} /> : null}
        <Button title="Fill another response" icon="refresh" variant="secondary" onPress={onAgain} style={{ alignSelf: 'stretch' }} />
        <Button title="Return to Overview" variant="ghost" onPress={() => go(M.home)} style={{ alignSelf: 'stretch' }} />
      </ScrollView>
      {module === 'firing' ? <Confetti /> : null}
    </View>
  );
}
