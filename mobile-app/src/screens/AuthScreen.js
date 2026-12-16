import React, { useEffect, useRef, useState } from 'react';
import { View, Text } from 'react-native';
import { useData, DEFAULT_SERVER } from '../store/DataContext';
import { useAuth } from '../store/AuthContext';
import { authError, mobileInput, mobileProblem, showMobile, secondsTo, clockText, CODE_SPENT, START_AGAIN, profileProblems, cleanProfile } from '../store/authCore';
import { C, F, S, R } from '../theme';
import { Button, Icon, PressableScale, Chip, Emblem, tap } from '../components/ui';
import { SkyBackdrop, FadeIn, Float, useBackGuard } from '../components/motion';
import { TextField, CodeField, CommandPicker } from '../components/Form';
import { KeyboardScroll } from '../components/KeyboardScroll';
import { APP_NAME, APP_NAME_HI, TAGLINE } from '../brand';

const validUrl = u => /^https?:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?(\/[^\s]*)?$/.test(u);

function Note({ tone = 'error', children }) {
  const t = tone === 'error' ? { bg: C.alertContainer, fg: C.onAlertContainer, icon: 'error-outline', ic: C.alert } : { bg: C.warningContainer, fg: C.text, icon: 'info-outline', ic: C.warning };
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: S.sm, alignItems: 'flex-start', backgroundColor: t.bg, borderRadius: R.md, padding: S.md }}>
      <Icon name={t.icon} color={t.ic} /><Text style={[F.body, { flex: 1, color: t.fg }]}>{children}</Text>
    </View>
  );
}

// Signing in: mobile number -> one-time password -> personal details (only for a number without an account).
// Shown while nobody is signed in, and over the app when the session has ended.
export default function AuthScreen() {
  const { user, ended, notice, requestCode, verifyCode, register, workOffline } = useAuth();
  const { pending, settings } = useData();
  const [step, setStep] = useState('mobile'); // mobile | code | details
  const [mobile, setMobile] = useState(user ? mobileInput(user.mobile) : '');
  const [sent, setSent] = useState(null); // the code that was asked for; `spent` once it cannot be used any more
  const [code, setCode] = useState('');
  const [proof, setProof] = useState(''); // the server's confirmation of a number that has no account yet
  const [d, setD] = useState({ name: '', rank: '', serviceNo: '', unit: '', command: null });
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(notice);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const working = useRef(false);
  const scroller = useRef(null), codeRef = useRef(null);
  const rankRef = useRef(null), serviceRef = useRef(null), unitRef = useRef(null);

  useEffect(() => { if (notice) setMsg(notice); }, [notice]);
  useEffect(() => {
    if (step !== 'code') return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    const f = setTimeout(() => codeRef.current && codeRef.current.focus(), 350);
    return () => { clearInterval(id); clearTimeout(f); };
  }, [step, sent && sent.challengeId]);

  // a code is only good on the server that sent it
  const server = useRef(settings.serverUrl);
  useEffect(() => { if (server.current !== settings.serverUrl) { server.current = settings.serverUrl; setSent(null); toMobile(); } }, [settings.serverUrl]);

  const toMobile = text => { setStep('mobile'); setCode(''); setErrors({}); setMsg(text || null); };
  // Android's Back button: one step back; over the app it uncovers what was being done, so that nothing is lost
  useBackGuard(() => {
    if (step !== 'mobile') toMobile(); else if (ended) workOffline(); else return false;
    return true;
  }, 'over');

  const explain = e => {
    const text = authError(e);
    if (START_AGAIN.indexOf(e.code) >= 0) { setSent(null); toMobile(text); return; }
    if (e.code === 'BAD_MOBILE') { setErrors({ mobile: text }); return; }
    if (CODE_SPENT.indexOf(e.code) >= 0) { setSent(s => (s ? Object.assign({}, s, { spent: true }) : s)); setCode(''); setErrors({ code: text }); return; }
    if (e.code === 'OTP_INCORRECT' || e.code === 'OTP_FORMAT') { setCode(''); setErrors({ code: text }); setTimeout(() => codeRef.current && codeRef.current.focus(), 50); return; }
    if (e.code === 'OTP_RESEND_WAIT' && e.retryAfterSeconds) setSent(s => (s ? Object.assign({}, s, { resendAt: Date.now() + e.retryAfterSeconds * 1000 }) : s));
    setMsg(text);
  };
  // one request at a time, however often a button is pressed
  const run = async fn => {
    if (working.current) return;
    working.current = true; setBusy(true); setMsg(null); setErrors({});
    try { await fn(); tap('success'); } catch (e) { tap('error'); explain(e); } finally { working.current = false; setBusy(false); }
  };

  const send = () => run(async () => { const c = await requestCode(mobile); setSent(c); setCode(''); setStep('code'); });
  const ask = () => {
    const p = mobileProblem(mobile); if (p) { setErrors({ mobile: p }); tap('error'); return; }
    // the code sent to this number a moment ago is still good: back to it instead of asking for another
    if (sent && sent.mobile === mobile && !sent.spent && Date.now() < sent.resendAt) { setErrors({}); setMsg(null); setStep('code'); return; }
    send();
  };
  const verify = value => {
    if (value.length < sent.digits) { setErrors({ code: `Enter all ${sent.digits} digits` }); tap('error'); return; }
    run(async () => { const token = await verifyCode(sent, value); if (token) { setProof(token); setSent(null); setCode(''); setStep('details'); } });
  };
  const create = () => {
    const e = profileProblems(d); setErrors(e);
    if (Object.keys(e).length) { tap('error'); return; }
    run(() => register(proof, cleanProfile(d)));
  };
  const set = (k, v) => { setD(p => Object.assign({}, p, { [k]: v })); if (errors[k]) setErrors(e => Object.assign({}, e, { [k]: undefined })); setMsg(null); };

  const left = sent ? secondsTo(sent.expiresAt, now) : 0, wait = sent ? secondsTo(sent.resendAt, now) : 0;
  const dead = !!sent && (sent.spent || left === 0);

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
        {step === 'mobile' ? (
          <>
            <Text style={F.headlineMd}>{ended ? 'Sign in again' : 'Sign in'}</Text>
            <Text style={F.body}>{ended ? 'Your session has ended, as it does after a while for security. What you were doing is kept on this phone.' : 'Enter your mobile number to receive a one-time password (OTP) by SMS.'}</Text>
            <TextField label="Mobile number *" icon="phone-android" prefix="+91" value={mobile} onChange={v => { setMobile(mobileInput(v)); setErrors({}); setMsg(null); }} error={errors.mobile}
              placeholder="10-digit number" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" autoCorrect={false} maxLength={20} inputStyle={{ fontSize: 18, letterSpacing: 1 }}
              returnKeyType="go" onSubmitEditing={ask} />
            {msg ? <Note>{msg}</Note> : null}
            <Button title={busy ? 'Sending…' : 'Send one-time password'} icon="sms" onPress={ask} disabled={busy} />
            {!ended ? <Text style={[F.labelSm, { textAlign: 'center' }]}>First time here? Confirm your number, then enter your details.</Text> : null}
          </>
        ) : null}

        {step === 'code' && sent ? (
          <>
            <Text style={F.headlineMd}>Enter the one-time password</Text>
            <Text style={F.body}>{sent.testMode ? `Number: ` : /^If /.test(sent.message) ? 'If this number is registered, a code was sent to ' : `${sent.digits}-digit code sent to `}<Text style={{ color: C.text, fontWeight: '700' }}>{showMobile(sent.mobile)}</Text></Text>
            {sent.testMode ? <Note tone="info">Test server: no SMS is sent. Enter the test code you were given.</Note> : null}
            <CodeField ref={codeRef} value={code} digits={sent.digits} disabled={dead} error={errors.code}
              onChange={v => { if (working.current) return; setCode(v); if (errors.code) setErrors({}); }} onDone={v => { if (!working.current) verify(v); }} />
            {!errors.code ? <Text style={F.labelSm}>{dead ? 'This code has expired. Ask for a new one.' : `The code is valid for ${clockText(left)}`}</Text> : null}
            {msg ? <Note>{msg}</Note> : null}
            {!dead ? <Button title={busy ? 'Checking…' : 'Verify and continue'} icon="login" onPress={() => verify(code)} disabled={busy} /> : null}
            <Button title={wait ? `Send a new code in ${clockText(wait)}` : busy && dead ? 'Sending…' : 'Send a new code'} icon="refresh" variant={dead && !wait ? 'primary' : 'secondary'} onPress={send} disabled={busy || wait > 0} />
            <Button title="Use another number" icon="edit" variant="ghost" onPress={() => toMobile()} disabled={busy} />
          </>
        ) : null}

        {step === 'details' ? (
          <>
            <Text style={F.headlineMd}>Your details</Text>
            <Text style={F.body}><Text style={{ color: C.text, fontWeight: '700' }}>{showMobile(mobile)}</Text> is confirmed. These details identify you to the app only: surveys and reports are never linked to your account.</Text>
            <TextField label="Full name *" icon="person" value={d.name} onChange={v => set('name', v)} error={errors.name} placeholder="e.g. Ravi Sharma" autoCapitalize="words" maxLength={80} textContentType="name" autoComplete="name" next={rankRef} />
            <View style={{ flexDirection: 'row', gap: S.sm }}>
              <TextField ref={rankRef} style={{ flex: 1 }} label="Rank *" value={d.rank} onChange={v => set('rank', v)} error={errors.rank} placeholder="e.g. Sgt" autoCapitalize="words" maxLength={40} next={serviceRef} />
              <TextField ref={serviceRef} style={{ flex: 1 }} label="Service no. *" value={d.serviceNo} onChange={v => set('serviceNo', v)} error={errors.serviceNo} placeholder="e.g. 912345-K" autoCapitalize="characters" autoCorrect={false} maxLength={20} next={unitRef} />
            </View>
            <TextField ref={unitRef} label="Unit *" icon="apartment" value={d.unit} onChange={v => set('unit', v)} error={errors.unit} placeholder="e.g. 12 Wing AF" maxLength={80} />
            <CommandPicker value={d.command} onChange={v => set('command', v)} error={errors.command} />
            {msg ? <Note>{msg}</Note> : null}
            <Button title={busy ? 'Please wait…' : 'Create account'} icon="how-to-reg" onPress={create} disabled={busy} />
          </>
        ) : null}
      </View>

      {ended && step === 'mobile' ? (
        <View style={{ backgroundColor: C.white, borderRadius: R.xl, borderWidth: 1, borderColor: C.outlineVariant, padding: S.lg, gap: S.md }}>
          <Text style={F.body}>No connection, or no time now? You can keep recording surveys and reports. They stay on this phone{pending ? ` (${pending} waiting now)` : ''} and are sent after you sign in. Until then nothing is sent or downloaded.</Text>
          <Button title="Keep recording offline" icon="cloud-off" variant="secondary" onPress={workOffline} disabled={busy} />
        </View>
      ) : null}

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
