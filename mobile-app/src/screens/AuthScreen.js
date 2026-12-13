import React, { useRef, useState } from 'react';
import { View, Text } from 'react-native';
import { useData, DEFAULT_SERVER } from '../store/DataContext';
import { useAuth, authError } from '../store/AuthContext';
import { C, F, S, R } from '../theme';
import { Button, Icon, PressableScale, Chip, Emblem, Segmented, tap } from '../components/ui';
import { SkyBackdrop, FadeIn, Float } from '../components/motion';
import { TextField, CommandPicker, EMAIL_RE, passwordProblem, profileProblems } from '../components/Form';
import { KeyboardScroll } from '../components/KeyboardScroll';
import { APP_NAME, APP_NAME_HI, TAGLINE } from '../brand';

const validUrl = u => /^https?:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?(\/[^\s]*)?$/.test(u);

// Sign in / create account. Shown whenever there is no session.
export default function AuthScreen() {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ email: '', password: '', confirm: '', name: '', rank: '', serviceNo: '', unit: '', command: null });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const scroller = useRef(null);
  const rankRef = useRef(null), serviceRef = useRef(null), unitRef = useRef(null), emailRef = useRef(null), pwRef = useRef(null), confirmRef = useRef(null);
  const set = (k, v) => { setF(p => Object.assign({}, p, { [k]: v })); if (errors[k]) setErrors(e => Object.assign({}, e, { [k]: undefined })); setMsg(null); };
  const switchMode = m => { setMode(m); setErrors({}); setMsg(null); };

  const submit = async () => {
    const e = {};
    if (!EMAIL_RE.test(f.email.trim())) e.email = 'Enter a valid email address';
    if (mode === 'login') { if (!f.password) e.password = 'Enter your password'; }
    else {
      Object.assign(e, profileProblems(f));
      const pp = passwordProblem(f.password); if (pp) e.password = pp;
      if (f.confirm !== f.password) e.confirm = 'Passwords do not match';
    }
    setErrors(e);
    if (Object.keys(e).length) { tap('error'); return; }
    setBusy(true); setMsg(null);
    try {
      if (mode === 'login') await login(f.email, f.password);
      else await signup({ email: f.email.trim(), password: f.password, name: f.name.trim(), rank: f.rank.trim(), serviceNo: f.serviceNo.trim(), unit: f.unit.trim(), command: f.command });
      tap('success');
    } catch (err) {
      tap('error'); setMsg(authError(err));
      if (err.status === 409) setErrors({ email: 'Already registered' });
    } finally { setBusy(false); }
  };

  return (
    <KeyboardScroll ref={scroller} style={{ backgroundColor: '#F5F8FF' }} contentContainerStyle={{ padding: S.lg, paddingTop: S.xl + 24, gap: S.lg, paddingBottom: 40 }}>
      <FadeIn>
        <View style={{ borderRadius: R.xl, padding: S.lg, overflow: 'hidden', elevation: 4, flexDirection: 'row', alignItems: 'center', gap: S.lg }}>
          <SkyBackdrop />
          <Float amp={5}><Emblem size={64} /></Float>
          <View style={{ flex: 1 }}>
            <Text style={[F.display, { color: C.white }]}>{APP_NAME}</Text>
            <Text style={[F.labelSm, { color: '#E0F2FE' }]}>{APP_NAME_HI} · {TAGLINE}</Text>
          </View>
        </View>
      </FadeIn>

      <View style={{ backgroundColor: C.white, borderRadius: R.xl, borderWidth: 1, borderColor: C.outlineVariant, padding: S.lg, gap: S.md }}>
        <Segmented value={mode} onChange={switchMode} options={[{ value: 'login', label: 'Sign in', icon: 'login' }, { value: 'signup', label: 'Create account', icon: 'person-add' }]} />
        <Text style={F.body}>{mode === 'login' ? 'Sign in with the email and password you registered with.' : 'Anyone can register. Your details identify you to the app only: surveys and reports are never linked to your account.'}</Text>

        {mode === 'signup' ? (
          <>
            <TextField label="Full name *" icon="person" value={f.name} onChange={v => set('name', v)} error={errors.name} placeholder="e.g. Ravi Sharma" autoCapitalize="words" maxLength={80} textContentType="name" autoComplete="name" next={rankRef} />
            <View style={{ flexDirection: 'row', gap: S.sm }}>
              <TextField ref={rankRef} style={{ flex: 1 }} label="Rank *" value={f.rank} onChange={v => set('rank', v)} error={errors.rank} placeholder="e.g. Sgt" autoCapitalize="words" maxLength={40} next={serviceRef} />
              <TextField ref={serviceRef} style={{ flex: 1 }} label="Service no. *" value={f.serviceNo} onChange={v => set('serviceNo', v)} error={errors.serviceNo} placeholder="e.g. 912345-K" autoCapitalize="characters" autoCorrect={false} maxLength={20} next={unitRef} />
            </View>
            <TextField ref={unitRef} label="Unit *" icon="apartment" value={f.unit} onChange={v => set('unit', v)} error={errors.unit} placeholder="e.g. 12 Wing AF" maxLength={80} next={emailRef} />
            <CommandPicker value={f.command} onChange={v => set('command', v)} error={errors.command} />
          </>
        ) : null}

        <TextField ref={emailRef} label="Email *" icon="mail-outline" value={f.email} onChange={v => set('email', v)} error={errors.email} placeholder="name@example.com"
          keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" maxLength={254} next={pwRef} />
        <TextField ref={pwRef} label="Password *" icon="lock-outline" secure value={f.password} onChange={v => set('password', v)} error={errors.password}
          hint={mode === 'signup' ? 'At least 8 characters, with a letter and a number' : null} autoCapitalize="none" autoCorrect={false} maxLength={128}
          autoComplete={mode === 'login' ? 'password' : 'new-password'} textContentType={mode === 'login' ? 'password' : 'newPassword'}
          {...(mode === 'login' ? { returnKeyType: 'go', onSubmitEditing: submit } : { next: confirmRef })} />
        {mode === 'signup' ? <TextField ref={confirmRef} label="Confirm password *" icon="lock-outline" secure value={f.confirm} onChange={v => set('confirm', v)} error={errors.confirm} autoCapitalize="none" autoCorrect={false} maxLength={128} autoComplete="new-password" /> : null}

        {msg ? (
          <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'flex-start', backgroundColor: C.alertContainer, borderRadius: R.md, padding: S.md }}>
            <Icon name="error-outline" color={C.alert} /><Text style={[F.body, { flex: 1, color: C.onAlertContainer }]}>{msg}</Text>
          </View>
        ) : null}
        <Button title={busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'} icon={mode === 'login' ? 'login' : 'how-to-reg'} onPress={busy ? undefined : submit} disabled={busy} />
        {mode === 'login' ? <Text style={[F.labelSm, { textAlign: 'center' }]}>Forgot your password? Ask your administrator to reset it.</Text> : null}
      </View>

      <ServerPanel onOpen={() => setTimeout(() => scroller.current && scroller.current.scrollToEnd({ animated: true }), 60)} />
    </KeyboardScroll>
  );
}

// the server address must be set before signing in, so it is editable here as well as in Settings
function ServerPanel({ onOpen }) {
  const { settings, updateSettings, notify } = useData();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(settings.serverUrl);
  const [key, setKey] = useState(settings.apiKey || '');
  const keyRef = useRef(null);
  const u = url.trim();
  const save = () => {
    if (!validUrl(u)) { tap('error'); return; }
    updateSettings({ serverUrl: u, apiKey: key.trim() }); notify('Server saved', 'info'); setOpen(false);
  };
  return (
    <View style={{ gap: S.sm }}>
      <PressableScale onPress={() => { setUrl(settings.serverUrl); setKey(settings.apiKey || ''); setOpen(!open); if (!open && onOpen) onOpen(); }} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: S.md, borderRadius: R.lg, backgroundColor: C.card }}>
        <Icon name="dns" color={C.primary} />
        <View style={{ flex: 1 }}><Text style={F.labelLg}>Server</Text><Text style={F.mono} numberOfLines={1}>{settings.serverUrl}</Text></View>
        <Icon name={open ? 'expand-less' : 'expand-more'} color={C.outline} />
      </PressableScale>
      {open ? (
        <View style={{ gap: S.sm, padding: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, backgroundColor: C.white }}>
          <TextField label="Server address" value={url} onChange={setUrl} error={u && !validUrl(u) ? 'Start with http:// or https://' : null} autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={200} next={keyRef} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
            <Chip label="Emulator · 10.0.2.2" onPress={() => setUrl('http://10.0.2.2:4000')} />
            <Chip label="localhost" onPress={() => setUrl('http://localhost:4000')} />
            <Chip label="Default" onPress={() => setUrl(DEFAULT_SERVER)} />
          </View>
          <TextField ref={keyRef} label="Access key (only if the server requires one)" secure value={key} onChange={setKey} autoCapitalize="none" autoCorrect={false} maxLength={200} placeholder="leave empty if not required" />
          <Button title="Save server" icon="save" variant="secondary" onPress={save} />
        </View>
      ) : null}
    </View>
  );
}
