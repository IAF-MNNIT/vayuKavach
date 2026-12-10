import React, { useRef, useState } from 'react';
import { Animated, ScrollView, View, Text, TextInput, Switch, Image, KeyboardAvoidingView, Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useData, newId } from '../store/DataContext';
import { C, F, S, R, FIRING_SEVERITY_COLOR } from '../theme';
import { AppHeader, Button, Icon, PressableScale, Chip, tap, Card } from '../components/ui';
import { Section, Field, Stepper, PHOTO_OPTS, photoFromAsset } from './ReportScreen';
import { MODULES } from '../modules';
import { SuccessCheck, useBackGuard } from '../components/motion';

const M = MODULES.firing;
const R_ = M.schema.report;
const FIELD = {}; R_.fields.forEach(f => { FIELD[f.id] = f; });
const SEV_META = {
  'No injury': { icon: 'check-circle-outline', desc: 'Round discharged, nobody hurt, no damage' },
  'Property damage': { icon: 'build', desc: 'Damage to equipment, vehicle or building' },
  'Minor injury': { icon: 'healing', desc: 'Injury treated without hospital admission' },
  'Serious injury': { icon: 'personal-injury', desc: 'Hospital admission or lasting harm' },
  'Fatal': { icon: 'emergency', desc: 'Loss of life' },
};
const CHIP_FIELDS = ['locationType', 'weaponType', 'activity', 'suspectedCause', 'weaponDefect', 'clearingDrill'];
const ICONS = { locationType: 'place', weaponType: 'gps-fixed', activity: 'pan-tool', suspectedCause: 'help-outline', weaponDefect: 'build', clearingDrill: 'fact-check' };
const fmt = d => d.toLocaleString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function FiringReportScreen({ go }) {
  const { addRecord } = useData();
  const init = { anonymous: false, witnessName: '', serviceId: '', place: '', rounds: 1, casualties: 0, description: '' };
  R_.fields.forEach(fd => { init[fd.id] = null; });
  const [f, setF] = useState(init);
  const [when, setWhen] = useState(() => { const d = new Date(); d.setSeconds(0, 0); return d; });
  const [photo, setPhoto] = useState(null);
  const [errors, setErrors] = useState({});
  const [done, setDone] = useState(null);
  const shake = useRef(new Animated.Value(0)).current;
  const scroller = useRef(null);
  const ys = useRef({}); // section positions, for scrolling to the first error
  const at = k => ev => { ys.current[k] = ev.nativeEvent.layout.y; };
  // leaving a half-filled report asks first (Android back and the header arrow)
  const dirty = !!(f.witnessName || f.place || f.description || photo || R_.fields.some(fd => f[fd.id]));
  const leave = () => {
    if (done || !dirty) { go(M.home); return; }
    Alert.alert('Discard this report?', 'What you have entered will be lost.', [{ text: 'Keep editing', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => go(M.home) }]);
  };
  useBackGuard(() => { if (done || !dirty) return false; leave(); return true; });
  const set = (k, v) => {
    setF(p => Object.assign({}, p, { [k]: v }));
    const clear = k === 'anonymous' && v ? [k, 'witnessName'] : [k];
    if (clear.some(c => errors[c])) setErrors(e => { const n = Object.assign({}, e); clear.forEach(c => delete n[c]); return n; });
  };
  const shift = ms => { tap('select'); const d = new Date(when.getTime() + ms); if (d.getTime() > Date.now() || d.getTime() < Date.now() - 365 * 86400000) { tap('error'); return; } setWhen(d); };
  const quick = mins => { const d = new Date(Date.now() - mins * 60000); d.setSeconds(0, 0); setWhen(d); tap('select'); };

  const pick = async camera => {
    try {
      const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { Alert.alert('Permission needed', 'Allow access to attach a photo of the scene or weapon.'); return; }
      const res = camera ? await ImagePicker.launchCameraAsync(PHOTO_OPTS) : await ImagePicker.launchImageLibraryAsync(PHOTO_OPTS);
      if (!res.canceled && res.assets && res.assets[0]) { setPhoto(photoFromAsset(res.assets[0])); tap('success'); }
    } catch (e) {
      // devices / emulators without a camera: attach a mock so the flow can still be tested
      setPhoto({ uri: 'mock://scene-photo.jpg', mock: true }); tap('success');
    }
  };

  const submit = () => {
    const e = {};
    if (!f.anonymous && !f.witnessName.trim()) e.witnessName = 'Enter your name or switch on anonymous reporting';
    for (const fd of R_.fields) if (!f[fd.id]) e[fd.id] = 'Select an option';
    if (f.description.trim().length < 10) e.description = 'Describe what happened (min 10 characters)';
    if (when.getTime() > Date.now() + 60000) e.when = 'Time cannot be in the future';
    setErrors(e);
    if (Object.keys(e).length) {
      tap('error');
      Animated.sequence([10, -10, 7, -7, 0].map(v => Animated.timing(shake, { toValue: v, duration: 55, useNativeDriver: true }))).start();
      // bring the first problem into view (the submit button sits below a long form)
      const first = ['witnessName', 'when'].concat(CHIP_FIELDS, ['severity', 'description']).find(k => e[k]);
      if (first && scroller.current && ys.current[first] !== undefined) scroller.current.scrollTo({ y: Math.max(0, ys.current[first] - 12), animated: true });
      return;
    }
    const rec = {
      id: newId(R_.idPrefix), incidentAt: when.toISOString(), reportedAt: new Date().toISOString(),
      anonymous: f.anonymous, witnessName: f.anonymous ? '' : f.witnessName.trim(), serviceId: f.anonymous ? '' : f.serviceId.trim(),
      place: f.place.trim(), rounds: f.rounds, casualties: f.casualties, description: f.description.trim(), source: 'app',
      photo: photo ? (photo.mock || photo.localOnly ? { uri: photo.uri } : { uri: photo.uri, base64: photo.base64, mime: photo.mime }) : null,
    };
    R_.fields.forEach(fd => { rec[fd.id] = f[fd.id]; });
    addRecord(M.reports, rec); tap('success');
    setDone({ id: rec.id, severity: rec.severity, defect: rec.weaponDefect, drill: rec.clearingDrill });
  };

  if (done) return <Done done={done} go={go} />;
  const nErr = Object.keys(errors).length;
  const sevOpts = FIELD.severity.options;
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker={R_.kicker} title={R_.title} onBack={leave}
        right={<View style={{ backgroundColor: C.alert, borderRadius: R.full, paddingHorizontal: S.sm, paddingVertical: 3 }}><Text style={[F.labelSm, { color: C.white }]}>INCIDENT</Text></View>} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView ref={scroller} contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Card accent={C.alert} style={{ backgroundColor: C.alertContainer, borderColor: '#FCA5A5' }}>
            <Text style={[F.body, { color: C.onAlertContainer }]}><Text style={{ fontWeight: '700' }}>If anyone is hurt, get medical help and call 112 first.</Text> Make the weapon safe and do not disturb it before inspection. Use this form to log any unintended discharge, with or without injury.</Text>
          </Card>

          <Section title="Reporter" icon="person" onLayout={at('witnessName')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.card, borderRadius: R.md, padding: S.md }}>
              <View style={{ flex: 1 }}><Text style={F.labelLg}>Report anonymously</Text><Text style={F.labelSm}>Your name and Service ID will not be stored</Text></View>
              <Switch value={f.anonymous} onValueChange={v => { tap('select'); set('anonymous', v); }} trackColor={{ true: C.primary, false: C.outlineVariant }} thumbColor={C.white} />
            </View>
            {!f.anonymous ? (
              <View style={{ gap: S.sm }}>
                <Field label="Your name *" value={f.witnessName} onChange={v => set('witnessName', v)} placeholder="e.g. Sgt A. Kumar" error={errors.witnessName} maxLength={80} />
                <Field label="Service ID" value={f.serviceId} onChange={v => set('serviceId', v)} placeholder="optional" autoCapitalize="characters" maxLength={40} />
              </View>
            ) : <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><Icon name="visibility-off" size={16} color={C.success} /><Text style={[F.label, { color: C.success }]}>Identity hidden</Text></View>}
          </Section>

          <Section title="Date & time *" icon="schedule" onLayout={at('when')}>
            <Text style={[F.titleLg, { color: C.primary }]}>{fmt(when)}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
              <Chip label="Just now" onPress={() => quick(0)} /><Chip label="30 min ago" onPress={() => quick(30)} /><Chip label="2 h ago" onPress={() => quick(120)} /><Chip label="Yesterday" onPress={() => quick(24 * 60)} />
            </View>
            <View style={{ flexDirection: 'row', gap: S.sm }}>
              <Stepper label="Day" onMinus={() => shift(-86400000)} onPlus={() => shift(86400000)} />
              <Stepper label="Hour" onMinus={() => shift(-3600000)} onPlus={() => shift(3600000)} />
              <Stepper label="15 min" onMinus={() => shift(-900000)} onPlus={() => shift(900000)} />
            </View>
            {errors.when ? <Text style={[F.labelSm, { color: C.alert }]}>{errors.when}</Text> : null}
          </Section>

          {CHIP_FIELDS.map(id => (
            <Section key={id} title={FIELD[id].label + ' *'} icon={ICONS[id]} error={errors[id]} onLayout={at(id)}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
                {FIELD[id].options.map(o => <Chip key={o} label={o} active={f[id] === o} onPress={() => set(id, o)} />)}
              </View>
              {id === 'locationType' ? <Field value={f.place} onChange={v => set('place', v)} placeholder="Unit / specific place (optional)" maxLength={120} /> : null}
            </Section>
          ))}

          <Section title={FIELD.severity.label + ' *'} icon="medical-services" error={errors.severity} onLayout={at('severity')}>
            {sevOpts.map(v => {
              const on = f.severity === v; const col = FIRING_SEVERITY_COLOR[v];
              return (
                <PressableScale key={v} onPress={() => set('severity', v)} haptic={v === 'Fatal' || v === 'Serious injury' ? 'error' : 'select'} scaleTo={0.97}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderRadius: R.lg, borderWidth: on ? 2 : 1, borderColor: on ? col : C.outlineVariant, backgroundColor: on ? col : C.white }}>
                  <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? 'rgba(255,255,255,0.2)' : C.card }}><Icon name={SEV_META[v].icon} color={on ? C.white : col} /></View>
                  <View style={{ flex: 1 }}><Text style={[F.title, { color: on ? C.white : C.text }]}>{v}</Text><Text style={[F.labelSm, { color: on ? C.white : C.textMuted, fontWeight: '400' }]}>{SEV_META[v].desc}</Text></View>
                  {on ? <Icon name="check-circle" color={C.white} /> : null}
                </PressableScale>
              );
            })}
            <Counter label="Rounds discharged" value={f.rounds} min={1} max={30} onChange={v => set('rounds', v)} />
            <Counter label="People injured" value={f.casualties} min={0} max={50} onChange={v => set('casualties', v)} />
          </Section>

          <Section title="What happened? *" icon="description" onLayout={at('description')}>
            <TextInput style={[inp, { minHeight: 110, textAlignVertical: 'top', paddingTop: S.md, borderColor: errors.description ? C.alert : C.outlineVariant }]} multiline maxLength={1500}
              placeholder="Sequence of events, weapon state, who was handling it (no names needed), anything unusual about the weapon…" placeholderTextColor={C.outline} value={f.description} onChangeText={v => set('description', v)} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {errors.description ? <Text style={[F.labelSm, { color: C.alert }]}>{errors.description}</Text> : <View />}
              <Text style={F.labelSm}>{f.description.length}/1500</Text>
            </View>
          </Section>

          <Section title="Photo (optional)" icon="add-a-photo">
            {photo ? (
              <View style={{ gap: S.sm }}>
                {photo.mock ? <View style={{ height: 140, borderRadius: R.lg, backgroundColor: C.surfaceDim, alignItems: 'center', justifyContent: 'center' }}><Icon name="image" size={40} color={C.outline} /><Text style={F.label}>Mock photo attached (no camera available)</Text></View>
                  : <Image source={{ uri: photo.uri }} style={{ width: '100%', height: 200, borderRadius: R.lg }} resizeMode="cover" />}
                {photo.localOnly ? <Text style={F.labelSm}>Too large to upload: kept on this device only.</Text> : null}
                <Button title="Remove photo" icon="delete" variant="danger" small onPress={() => setPhoto(null)} />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', gap: S.sm }}>
                <Button title="Camera" icon="photo-camera" variant="secondary" style={{ flex: 1 }} onPress={() => pick(true)} />
                <Button title="Gallery" icon="photo-library" variant="secondary" style={{ flex: 1 }} onPress={() => pick(false)} />
              </View>
            )}
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>
      <View style={{ padding: S.md, borderTopWidth: 1, borderTopColor: C.outlineVariant, backgroundColor: C.white }}>
        <Animated.View style={{ transform: [{ translateX: shake }] }}>
          <Button title={nErr ? `Fix ${nErr} field(s) to submit` : 'Submit Incident Report'} icon="send" variant="alert" onPress={submit} />
        </Animated.View>
      </View>
    </View>
  );
}

function Counter({ label, value, min, max, onChange }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
      <Text style={F.labelLg}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <PressableScale onPress={() => onChange(Math.max(min, value - 1))} style={stepBtn} accessibilityLabel={'decrease ' + label}><Icon name="remove" /></PressableScale>
        <Text style={[F.metric, { fontSize: 22, minWidth: 28, textAlign: 'center' }]}>{value}</Text>
        <PressableScale onPress={() => onChange(Math.min(max, value + 1))} style={stepBtn} accessibilityLabel={'increase ' + label}><Icon name="add" /></PressableScale>
      </View>
    </View>
  );
}

function Done({ done, go }) {
  const serious = done.severity === 'Serious injury' || done.severity === 'Fatal';
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker={R_.kicker} title="Report submitted" onBack={() => go(M.home)} />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, alignItems: 'center' }}>
        <SuccessCheck />
        <Text style={F.headline}>Incident logged</Text>
        <Text style={[F.body, { textAlign: 'center' }]}>Reference <Text style={F.mono}>{done.id}</Text>. Inadvertent-firing insights have been updated.</Text>
        <Card accent={serious ? C.alert : C.warning} style={{ alignSelf: 'stretch', gap: 4 }}>
          <Text style={F.label}>NEXT STEPS</Text>
          {done.defect !== 'No' ? <Text style={[F.body, { color: C.text }]}>• Keep the weapon aside for armourer inspection{done.defect === 'Yes' ? ' and check other weapons from the same batch' : ''}.</Text> : null}
          {done.drill !== 'Yes' ? <Text style={[F.body, { color: C.text }]}>• Re-brief the section on the clearing drill at the unloading bay.</Text> : null}
          {serious ? <Text style={[F.body, { color: C.alert, fontWeight: '700' }]}>• Serious outcome: inform the chain of command immediately.</Text> : null}
          <Text style={[F.body, { color: C.text }]}>• Follow your unit's formal reporting procedure as well; this app supports it, it does not replace it.</Text>
        </Card>
        <Button title="View Incident Insights" icon="insights" variant="alert" onPress={() => go(M.insights, { tab: 'incident' })} style={{ alignSelf: 'stretch' }} />
        <Button title="Report another" icon="add" variant="alertOutline" onPress={() => go(M.report, { n: Date.now() })} style={{ alignSelf: 'stretch' }} />
        <Button title="Return to Overview" variant="ghost" onPress={() => go(M.home)} style={{ alignSelf: 'stretch' }} />
      </ScrollView>
    </View>
  );
}
const inp = { minHeight: 46, borderWidth: 1, borderColor: C.outlineVariant, borderRadius: R.md, paddingHorizontal: S.md, backgroundColor: C.white, color: C.text, fontSize: 14 };
const stepBtn = { width: 40, height: 40, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.outlineVariant, alignItems: 'center', justifyContent: 'center' };
