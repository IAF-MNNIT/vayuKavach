import React, { useMemo, useRef, useState } from 'react';
import { Animated, ScrollView, View, Text, TextInput, Switch, Image, KeyboardAvoidingView, Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useData, newId } from '../store/DataContext';
import { normLoc, VEHICLE, SEVERITY, WEATHER, ROAD, CATEGORY } from '../engine/accident';
import { C, F, S, R, SEVERITY_COLOR } from '../theme';
import { AppHeader, Button, Icon, PressableScale, Chip, tap, Card } from '../components/ui';
import { SuccessCheck, useBackGuard } from '../components/motion';

const SEV_META = {
  'Minor': { icon: 'healing', desc: 'Property damage or scratches, no hospital visit' },
  'Moderate Injury': { icon: 'personal-injury', desc: 'Injury needing medical treatment' },
  'Critical': { icon: 'emergency', desc: 'Life-threatening injury or fatality' },
};
const VEH_ICON = { 'IAF Vehicle': 'shield', 'Civilian': 'directions-car', 'Both': 'compare-arrows' };
const WEATHER_ICON = { 'Clear': 'wb-sunny', 'Rain': 'grain', 'Fog / Mist': 'blur-on', 'Dust / Haze': 'air' };
export const PHOTO_OPTS = { quality: 0.35, base64: true, allowsEditing: false, mediaTypes: ['images'] };
const MAX_B64 = 1900000; // ~1.4 MB image: every stored row stays under Android's ~2 MB AsyncStorage row limit (server allows 2 MB)
// large photos stay on the device (preview only) so the report itself never gets rejected
export function photoFromAsset(as) {
  // label the photo by its actual bytes: pickers can re-encode PNGs as JPEG without updating mimeType
  const b64 = as.base64 || '';
  const mime = b64.indexOf('iVBORw0KGgo') === 0 ? 'image/png' : b64.indexOf('/9j/') === 0 ? 'image/jpeg' : null;
  if (!b64 || !mime || b64.length > MAX_B64) {
    const why = !b64 ? 'This photo could not be read for upload.' : !mime ? 'This image format cannot be uploaded (JPEG or PNG only).' : 'This photo is too large to upload (over about 1.4 MB).';
    Alert.alert('Photo kept on this device', why + ' The report will still be sent.');
    return { uri: as.uri, mime, width: as.width, height: as.height, localOnly: true };
  }
  return { uri: as.uri, base64: as.base64, mime, width: as.width, height: as.height };
}
const fmt = d => d.toLocaleString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function ReportScreen({ go }) {
  const { addAccident, accidents } = useData();
  const [f, setF] = useState({ anonymous: false, witnessName: '', serviceId: '', location: '', landmark: '', vehicleType: null, vehicleCategory: null, severity: null, weather: null, roadCondition: null, casualties: 0, description: '' });
  const [when, setWhen] = useState(() => { const d = new Date(); d.setSeconds(0, 0); return d; });
  const [photo, setPhoto] = useState(null);
  const [errors, setErrors] = useState({});
  const [done, setDone] = useState(null);
  const shake = useRef(new Animated.Value(0)).current;
  const scroller = useRef(null);
  const ys = useRef({}); // section positions, for scrolling to the first error
  const at = k => ev => { ys.current[k] = ev.nativeEvent.layout.y; };
  // leaving a half-filled report asks first (Android back and the header arrow)
  const dirty = !!(f.witnessName || f.location || f.landmark || f.vehicleType || f.severity || f.weather || f.roadCondition || f.description || photo);
  const leave = () => {
    if (done || !dirty) { go('dashboard'); return; }
    Alert.alert('Discard this report?', 'What you have entered will be lost.', [{ text: 'Keep editing', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => go('dashboard') }]);
  };
  useBackGuard(() => { if (done || !dirty) return false; leave(); return true; });
  const set = (k, v) => {
    setF(p => Object.assign({}, p, { [k]: v }));
    // switching to anonymous hides the name field, so its error must go too
    const clear = k === 'anonymous' && v ? [k, 'witnessName'] : [k];
    if (clear.some(c => errors[c])) setErrors(e => { const n = Object.assign({}, e); clear.forEach(c => delete n[c]); return n; });
  };

  const knownLocs = useMemo(() => {
    const m = {}; accidents.forEach(r => { const k = normLoc(r.location); if (!m[k]) m[k] = { label: r.location, n: 0 }; m[k].n++; });
    return Object.values(m).sort((a, b) => b.n - a.n).slice(0, 6);
  }, [accidents]);
  const matches = f.location.length >= 2 ? knownLocs.filter(l => normLoc(l.label).indexOf(normLoc(f.location)) >= 0 && normLoc(l.label) !== normLoc(f.location)) : [];

  const shift = ms => { tap('select'); const d = new Date(when.getTime() + ms); if (d.getTime() > Date.now() || d.getTime() < Date.now() - 365 * 86400000) { tap('error'); return; } setWhen(d); };
  const quick = mins => { const d = new Date(Date.now() - mins * 60000); d.setSeconds(0, 0); setWhen(d); tap('select'); };

  const pick = async camera => {
    try {
      const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { Alert.alert('Permission needed', 'Allow access to attach a photo of the scene.'); return; }
      const res = camera ? await ImagePicker.launchCameraAsync(PHOTO_OPTS) : await ImagePicker.launchImageLibraryAsync(PHOTO_OPTS);
      if (!res.canceled && res.assets && res.assets[0]) { setPhoto(photoFromAsset(res.assets[0])); tap('success'); }
    } catch (e) {
      // Emulators without a camera: fall back to a mock attachment so the flow can still be tested
      setPhoto({ uri: 'mock://scene-photo.jpg', mock: true }); tap('success');
    }
  };

  const submit = () => {
    const e = {};
    if (!f.anonymous && !f.witnessName.trim()) e.witnessName = 'Enter your name or switch on anonymous reporting';
    if (!f.location.trim()) e.location = 'Location is required';
    if (!f.vehicleType) e.vehicleType = 'Select vehicle type';
    if (!f.severity) e.severity = 'Select severity';
    if (!f.weather) e.weather = 'Select weather';
    if (!f.roadCondition) e.roadCondition = 'Select road condition';
    if (f.description.trim().length < 10) e.description = 'Describe what you saw (min 10 characters)';
    if (when.getTime() > Date.now() + 60000) e.when = 'Time cannot be in the future';
    setErrors(e);
    if (Object.keys(e).length) {
      tap('error');
      Animated.sequence([10, -10, 7, -7, 0].map(v => Animated.timing(shake, { toValue: v, duration: 55, useNativeDriver: true }))).start();
      // bring the first problem into view (the submit button sits below a long form)
      const first = [['witnessName', 'reporter'], ['when', 'when'], ['location', 'location'], ['vehicleType', 'vehicle'], ['severity', 'severity'], ['weather', 'weather'], ['roadCondition', 'weather'], ['description', 'description']].find(([k]) => e[k]);
      if (first && scroller.current && ys.current[first[1]] !== undefined) scroller.current.scrollTo({ y: Math.max(0, ys.current[first[1]] - 12), animated: true });
      return;
    }
    const rec = {
      id: newId('ACC'), incidentAt: when.toISOString(), reportedAt: new Date().toISOString(),
      anonymous: f.anonymous, witnessName: f.anonymous ? '' : f.witnessName.trim(), serviceId: f.anonymous ? '' : f.serviceId.trim(),
      location: f.location.trim(), landmark: f.landmark.trim(), vehicleType: f.vehicleType, vehicleCategory: f.vehicleCategory || 'Four-wheeler',
      severity: f.severity, weather: f.weather, roadCondition: f.roadCondition, casualties: f.casualties, description: f.description.trim(),
      photo: photo ? (photo.mock || photo.localOnly ? { uri: photo.uri } : { uri: photo.uri, base64: photo.base64, mime: photo.mime }) : null, source: 'app',
    };
    addAccident(rec); tap('success');
    const same = accidents.filter(r => normLoc(r.location) === normLoc(rec.location));
    const count = same.length + 1, crit = same.filter(r => r.severity === 'Critical').length + (rec.severity === 'Critical' ? 1 : 0);
    const tag = count >= 3 || (count >= 2 && crit >= 1) ? 'HIGH RISK' : (count >= 2 || crit >= 1) ? 'ELEVATED' : 'LOW';
    setDone({ id: rec.id, location: rec.location, count, tag, severity: rec.severity });
  };

  if (done) return <Done done={done} go={go} />;
  const E = ({ k }) => errors[k] ? <Text style={[F.labelSm, { color: C.alert }]}>{errors[k]}</Text> : null;

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="3rd-party witness report" title="Report a Road Accident" onBack={leave}
        right={<View style={{ backgroundColor: C.alert, borderRadius: R.full, paddingHorizontal: S.sm, paddingVertical: 3 }}><Text style={[F.labelSm, { color: C.white }]}>WITNESS</Text></View>} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView ref={scroller} contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Card accent={C.alert} style={{ backgroundColor: C.alertContainer, borderColor: '#FCA5A5' }}>
            <Text style={[F.body, { color: C.onAlertContainer }]}><Text style={{ fontWeight: '700' }}>In an emergency, call 112 first.</Text> Use this form to log an accident you witnessed involving IAF personnel, IAF vehicles or base roads.</Text>
          </Card>

          <Section title="Reporter" icon="person" onLayout={at('reporter')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.card, borderRadius: R.md, padding: S.md }}>
              <View style={{ flex: 1 }}><Text style={F.labelLg}>Report anonymously</Text><Text style={F.labelSm}>Your name and Service ID will not be stored</Text></View>
              <Switch value={f.anonymous} onValueChange={v => { tap('select'); set('anonymous', v); }} trackColor={{ true: C.primary, false: C.outlineVariant }} thumbColor={C.white} />
            </View>
            {!f.anonymous ? (
              <View style={{ gap: S.sm }}>
                <Field label="Witness name *" value={f.witnessName} onChange={v => set('witnessName', v)} placeholder="e.g. Cpl R. Sharma" error={errors.witnessName} maxLength={80} />
                <Field label="Service ID" value={f.serviceId} onChange={v => set('serviceId', v)} placeholder="e.g. 912345-K" autoCapitalize="characters" maxLength={40} />
              </View>
            ) : <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><Icon name="visibility-off" size={16} color={C.success} /><Text style={[F.label, { color: C.success }]}>Identity hidden</Text></View>}
          </Section>

          <Section title="Date & time of accident *" icon="schedule" onLayout={at('when')}>
            <Text style={[F.titleLg, { color: C.primary }]}>{fmt(when)}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
              <Chip label="Just now" onPress={() => quick(0)} /><Chip label="30 min ago" onPress={() => quick(30)} /><Chip label="2 h ago" onPress={() => quick(120)} /><Chip label="Yesterday" onPress={() => quick(24 * 60)} />
            </View>
            <View style={{ flexDirection: 'row', gap: S.sm }}>
              <Stepper label="Day" onMinus={() => shift(-86400000)} onPlus={() => shift(86400000)} />
              <Stepper label="Hour" onMinus={() => shift(-3600000)} onPlus={() => shift(3600000)} />
              <Stepper label="15 min" onMinus={() => shift(-900000)} onPlus={() => shift(900000)} />
            </View>
            <E k="when" />
          </Section>

          <Section title="Location / Landmark *" icon="place" onLayout={at('location')}>
            <Field value={f.location} onChange={v => set('location', v)} placeholder="Road, junction or area" error={errors.location} />
            {(matches.length ? matches : (f.location ? [] : knownLocs)).length ? (
              <View style={{ gap: 6 }}>
                <Text style={F.labelSm}>{matches.length ? 'Matching reported locations' : 'Previously reported locations: tap to reuse (keeps hotspot data clean)'}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
                  {(matches.length ? matches : knownLocs).map(l => <Chip key={l.label} icon="history" label={`${l.label} (${l.n})`} onPress={() => set('location', l.label)} />)}
                </View>
              </View>
            ) : null}
            <Field value={f.landmark} onChange={v => set('landmark', v)} placeholder="Nearest landmark (optional)" />
          </Section>

          <Section title="Vehicle type involved *" icon="directions-car" error={errors.vehicleType} onLayout={at('vehicle')}>
            <View style={{ flexDirection: 'row', gap: S.sm }}>
              {VEHICLE.map(v => <BigOption key={v} label={v} icon={VEH_ICON[v]} on={f.vehicleType === v} onPress={() => set('vehicleType', v)} />)}
            </View>
            <Text style={F.labelSm}>Vehicle category</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
              {CATEGORY.map(v => <Chip key={v} label={v} active={f.vehicleCategory === v} onPress={() => set('vehicleCategory', v)} />)}
            </View>
          </Section>

          <Section title="Severity level *" icon="medical-services" error={errors.severity} onLayout={at('severity')}>
            {SEVERITY.map(v => {
              const on = f.severity === v; const col = SEVERITY_COLOR[v];
              return (
                <PressableScale key={v} onPress={() => set('severity', v)} haptic={v === 'Critical' ? 'error' : 'select'} scaleTo={0.97}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderRadius: R.lg, borderWidth: on ? 2 : 1, borderColor: on ? col : C.outlineVariant, backgroundColor: on ? col : C.white }}>
                  <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? 'rgba(255,255,255,0.2)' : C.card }}><Icon name={SEV_META[v].icon} color={on ? C.white : col} /></View>
                  <View style={{ flex: 1 }}><Text style={[F.title, { color: on ? C.white : C.text }]}>{v}</Text><Text style={[F.labelSm, { color: on ? C.white : C.textMuted, fontWeight: '400' }]}>{SEV_META[v].desc}</Text></View>
                  {on ? <Icon name="check-circle" color={C.white} /> : null}
                </PressableScale>
              );
            })}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
              <Text style={F.labelLg}>People injured</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <PressableScale onPress={() => set('casualties', Math.max(0, f.casualties - 1))} style={stepBtn}><Icon name="remove" /></PressableScale>
                <Text style={[F.metric, { fontSize: 22, minWidth: 28, textAlign: 'center' }]}>{f.casualties}</Text>
                <PressableScale onPress={() => set('casualties', Math.min(50, f.casualties + 1))} style={stepBtn}><Icon name="add" /></PressableScale>
              </View>
            </View>
          </Section>

          <Section title="Weather / road condition *" icon="cloud" error={errors.weather || errors.roadCondition} onLayout={at('weather')}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
              {WEATHER.map(v => <Chip key={v} icon={WEATHER_ICON[v]} label={v} active={f.weather === v} onPress={() => set('weather', v)} />)}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
              {ROAD.map(v => <Chip key={v} label={v} active={f.roadCondition === v} onPress={() => set('roadCondition', v)} color={C.navy} />)}
            </View>
          </Section>

          <Section title="Incident description *" icon="description" onLayout={at('description')}>
            <TextInput style={[inp, { minHeight: 110, textAlignVertical: 'top', paddingTop: S.md, borderColor: errors.description ? C.alert : C.outlineVariant }]} multiline maxLength={1500}
              placeholder="What happened? Vehicles, direction of travel, helmet/seat-belt use, visible causes…" placeholderTextColor={C.outline} value={f.description} onChangeText={v => set('description', v)} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><E k="description" /><Text style={[F.labelSm, { marginLeft: 'auto' }]}>{f.description.length}/1500</Text></View>
          </Section>

          <Section title="Photo attachment" icon="add-a-photo">
            {photo ? (
              <View style={{ gap: S.sm }}>
                {photo.mock ? <View style={{ height: 140, borderRadius: R.lg, backgroundColor: C.surfaceDim, alignItems: 'center', justifyContent: 'center' }}><Icon name="image" size={40} color={C.outline} /><Text style={F.label}>Mock photo attached (no camera available)</Text></View>
                  : <Image source={{ uri: photo.uri }} style={{ width: '100%', height: 200, borderRadius: R.lg }} resizeMode="cover" />}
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
          <Button title={Object.keys(errors).length ? `Fix ${Object.keys(errors).length} field(s) to submit` : 'Submit Accident Report'} icon="send" variant="alert" onPress={submit} />
        </Animated.View>
      </View>
    </View>
  );
}

export function Section({ title, icon, children, error, onLayout }) {
  return (
    <View onLayout={onLayout} style={{ backgroundColor: C.white, borderRadius: R.lg, borderWidth: error ? 2 : 1, borderColor: error ? C.alert : C.outlineVariant, padding: S.lg, gap: S.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}><Icon name={icon} size={18} color={C.alert} /><Text style={F.title}>{title}</Text></View>
      {children}
      {error ? <Text style={[F.labelSm, { color: C.alert }]}>{error}</Text> : null}
    </View>
  );
}
export function Field({ label, value, onChange, placeholder, error, autoCapitalize, maxLength = 120 }) {
  return (
    <View style={{ gap: 4 }}>
      {label ? <Text style={F.label}>{label}</Text> : null}
      <TextInput style={[inp, error && { borderColor: C.alert }]} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={C.outline} autoCapitalize={autoCapitalize} maxLength={maxLength} />
      {error ? <Text style={[F.labelSm, { color: C.alert }]}>{error}</Text> : null}
    </View>
  );
}
export function Stepper({ label, onMinus, onPlus }) {
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: C.outlineVariant, borderRadius: R.md, backgroundColor: C.card }}>
      <PressableScale onPress={onMinus} style={{ padding: 8 }} accessibilityLabel={'minus ' + label}><Icon name="chevron-left" color={C.primary} /></PressableScale>
      <Text style={F.labelSm}>{label}</Text>
      <PressableScale onPress={onPlus} style={{ padding: 8 }} accessibilityLabel={'plus ' + label}><Icon name="chevron-right" color={C.primary} /></PressableScale>
    </View>
  );
}
function BigOption({ label, icon, on, onPress }) {
  return (
    <PressableScale onPress={onPress} haptic="select" style={{ flex: 1, alignItems: 'center', gap: 6, paddingVertical: S.md, borderRadius: R.lg, borderWidth: on ? 2 : 1, borderColor: on ? C.primary : C.outlineVariant, backgroundColor: on ? C.primaryContainer : C.card }}>
      <Icon name={icon} size={26} color={on ? C.primary : C.textMuted} />
      <Text style={[F.labelSm, { color: on ? C.primary : C.text, textAlign: 'center' }]}>{label}</Text>
    </PressableScale>
  );
}
function Done({ done, go }) {
  const hi = done.tag === 'HIGH RISK';
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="3rd-party witness report" title="Report submitted" onBack={() => go('dashboard')} />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, alignItems: 'center' }}>
        <SuccessCheck />
        <Text style={F.headline}>Report logged</Text>
        <Text style={[F.body, { textAlign: 'center' }]}>Reference <Text style={F.mono}>{done.id}</Text>. Accident insights have been updated.</Text>
        <Card accent={hi ? C.alert : C.warning} style={{ alignSelf: 'stretch', gap: 4 }}>
          <Text style={F.label}>LOCATION RISK STATUS</Text>
          <Text style={F.title}>{done.location}</Text>
          <Text style={[F.body, { color: C.text }]}>This location now has <Text style={{ fontWeight: '700' }}>{done.count}</Text> report(s) and is tagged <Text style={{ fontWeight: '700', color: hi ? C.alert : C.warning }}>{done.tag}</Text>.</Text>
        </Card>
        <Button title="View Accident Insights" icon="insights" variant="alert" onPress={() => go('insights', { tab: 'accident' })} style={{ alignSelf: 'stretch' }} />
        <Button title="Report another" icon="add" variant="alertOutline" onPress={() => go('report', { n: Date.now() })} style={{ alignSelf: 'stretch' }} />
        <Button title="Return to Dashboard" variant="ghost" onPress={() => go('dashboard')} style={{ alignSelf: 'stretch' }} />
      </ScrollView>
    </View>
  );
}
const inp = { minHeight: 46, borderWidth: 1, borderColor: C.outlineVariant, borderRadius: R.md, paddingHorizontal: S.md, backgroundColor: C.white, color: C.text, fontSize: 14 };
const stepBtn = { width: 40, height: 40, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.outlineVariant, alignItems: 'center', justifyContent: 'center' };
