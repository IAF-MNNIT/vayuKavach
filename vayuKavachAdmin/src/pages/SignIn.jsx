// Signing in to the portal: mobile number, then the one-time password sent to it, then the administrator's own password.
// With an assigned password, a new one must be chosen before anything else. The address of the page stays as it is, so
// after a session has ended people are back where they were.
import { useEffect, useState } from 'react';
import { mobileInput, mobileProblem, showMobile, codeInput, secondsTo, clockText, waitText } from '@app/store/authCore';
import Icon from '../components/Icon.jsx';
import { Button, Emblem, Field, MobileField, Notice, PasswordField } from '../components/ui.jsx';
import { OwnPassword, pairProblem, passwordPair } from '../components/NewPassword.jsx';
import { get, post } from '../lib/api.js';
import { useSession } from '../lib/session.jsx';

const STEPS = [['mobile', 'Mobile number'], ['code', 'One-time password'], ['password', 'Password']];
const SPENT = ['OTP_EXPIRED', 'OTP_ATTEMPTS'];

export default function SignIn() {
  const { status, notice, load, accept, signedIn, signOut } = useSession();
  const [config, setConfig] = useState(null);
  const [step, setStep] = useState('mobile');
  const [mobile, setMobile] = useState(''), [code, setCode] = useState(''), [password, setPassword] = useState(''), [pair, setPair] = useState(passwordPair);
  const [challenge, setChallenge] = useState(null), [spent, setSpent] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(null), [told, setTold] = useState(null);
  const [now, setNow] = useState(Date.now());
  const changing = status === 'change';

  useEffect(() => { document.title = 'Sign in · vayuKavachAdmin'; }, []);
  useEffect(() => { if (status === 'out') get('/auth/config').then(setConfig, () => {}); }, [status]);
  useEffect(() => { if (step !== 'code') return undefined; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [step]);

  const restart = message => { setStep('mobile'); setCode(''); setPassword(''); setChallenge(null); setSpent(false); setError(message || null); };
  const attempt = async fn => { setBusy(true); setError(null); setTold(null); try { await fn(); } catch (e) { handle(e); } setBusy(false); };
  function handle(e) {
    if (e.code === 'AUTH_REQUIRED') return restart('That took too long. Please start again with your mobile number.');
    if (['ADMIN_LOCKED', 'ADMIN_INACTIVE', 'SUPREME_MISMATCH', 'NO_PASSWORD'].includes(e.code)) return restart(e.message);
    if (SPENT.includes(e.code)) { setSpent(true); setCode(''); }
    if (e.code === 'OTP_INCORRECT') setCode('');
    if (e.code === 'WRONG_PASSWORD') setPassword('');
    return setError(e.data && e.data.retryAfterSeconds && /^OTP_/.test(e.code) ? `${e.message.replace(/\.$/, '')}. Try again in ${waitText(e.data.retryAfterSeconds)}.` : e.message);
  }

  const askForCode = () => attempt(async () => {
    const r = await post('/auth/otp/request', { mobile }), t = Date.now();
    setChallenge({ id: r.challengeId, expiresAt: t + r.expiresInSeconds * 1000, resendAt: t + r.resendInSeconds * 1000 });
    setNow(t); setCode(''); setSpent(false); setTold(r.message); setStep('code');
  });
  const sendMobile = e => { e.preventDefault(); const p = mobileProblem(mobile); if (p) setError(p); else askForCode(); };
  const sendCode = value => attempt(async () => { accept(await post('/auth/otp/verify', { mobile, challengeId: challenge.id, code: value })); setPassword(''); setStep('password'); });
  const typeCode = text => { const c = codeInput(text); setCode(c); setError(null); if (c.length === 6 && !busy && !spent) sendCode(c); };
  const sendPassword = e => { e.preventDefault(); if (!password) setError('Enter your password'); else attempt(async () => { const v = await post('/auth/password', { password }); restart(); setMobile(''); setPair(passwordPair); signedIn(v); }); };
  const sendPair = e => { e.preventDefault(); const p = pairProblem(pair); if (p) setError(p); else attempt(async () => { const v = await post('/auth/change-password', { next: pair.next }); setPair(passwordPair); signedIn(v); }); };

  const expires = challenge ? secondsTo(challenge.expiresAt, now) : 0, resend = challenge ? secondsTo(challenge.resendAt, now) : 0;
  const problem = error ? <Notice tone="critical" role="alert" title={error} /> : null;
  let form;
  if (status === 'loading') form = <div className="sign-wait"><Icon name="autorenew" size={28} className="spin" label="Loading" /></div>;
  else if (status === 'offline') form = <div className="stack"><h1>Not connected</h1><Notice tone="critical" role="alert" title={notice} /><Button icon="refresh" onClick={load}>Try again</Button></div>;
  else if (changing) {
    form = (
      <form onSubmit={sendPair} className="stack" key="change">
        <div><h1>Choose your own password</h1><p>The password you signed in with was set by someone else. Replace it to continue.</p></div>
        {problem}
        <OwnPassword value={pair} onChange={setPair} autoFocus />
        <Button type="submit" icon="lock" busy={busy}>Save and continue</Button>
        <Button kind="quiet" onClick={signOut} disabled={busy}>Sign out</Button>
      </form>
    );
  } else if (step === 'mobile') {
    form = (
      <form onSubmit={sendMobile} className="stack" key="mobile" noValidate>
        <div><h1>Sign in</h1><p>For administrators only. You need your registered mobile number, the one-time password sent to it, and your administrator password.</p></div>
        {notice && !error ? <Notice title={notice} /> : null}
        {config && !config.otp.ready ? <Notice tone="warning" title="One-time passwords cannot be sent yet">The SMS service is not set up on this server, so nobody can sign in.</Notice> : null}
        {problem}
        <MobileField value={mobile} onChange={v => { setMobile(mobileInput(v)); setError(null); }} autoComplete="tel-national" autoFocus />
        <Button type="submit" icon="sms" busy={busy}>Send one-time password</Button>
      </form>
    );
  } else if (step === 'code') {
    form = (
      <form onSubmit={e => { e.preventDefault(); if (code.length === 6) sendCode(code); else setError('Enter all 6 digits'); }} className="stack" key="code">
        <div><h1>Enter the code</h1><p>{told || 'If this number belongs to an administrator, a code has been sent to it.'} <strong>{showMobile(mobile)}</strong></p></div>
        {config && config.otp.testMode ? <Notice tone="warning" title="Test server">No SMS is sent. Use this server's test code.</Notice> : null}
        {problem}
        <Field label="One-time password" hint={spent ? 'This code can no longer be used.' : expires ? `Valid for ${clockText(expires)}` : 'This code has expired. Ask for a new one.'}>
          {a => <input {...a} className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={12} value={code} onChange={e => typeCode(e.target.value)} disabled={busy || spent} autoFocus placeholder="••••••" />}
        </Field>
        <Button type="submit" icon="check" busy={busy} disabled={spent || !expires}>Continue</Button>
        <div className="sign-more">
          <Button kind="quiet" icon="arrow-back" onClick={() => restart()} disabled={busy}>Other number</Button>
          <Button kind="quiet" icon="refresh" onClick={askForCode} disabled={busy || resend > 0}>{resend > 0 ? `New code in ${clockText(resend)}` : 'Send a new code'}</Button>
        </div>
      </form>
    );
  } else {
    form = (
      <form onSubmit={sendPassword} className="stack" key="password">
        <div><h1>Enter your password</h1><p>Your administrator password for this portal. It is not used in the app.</p></div>
        {problem}
        <input type="text" name="username" autoComplete="username" value={mobile} readOnly hidden />
        <PasswordField label="Password" value={password} onChange={v => { setPassword(v); setError(null); }} autoComplete="current-password" autoFocus />
        <Button type="submit" icon="login" busy={busy}>Sign in</Button>
        <Button kind="quiet" icon="arrow-back" onClick={() => restart()} disabled={busy}>Start again</Button>
      </form>
    );
  }

  const at = changing ? STEPS.length : STEPS.findIndex(x => x[0] === step);
  return (
    <div className="sign">
      <div className="sign-side">
        <div className="brand"><Emblem size={52} /><div><strong>vayuKavachAdmin</strong><span>Vayu Kavach administration</span></div></div>
        <p>Users, administrators, statistics and the activity log of the Indian Air Force safety and wellbeing app.</p>
        <p className="sign-note"><Icon name="shield" size={18} />What administrators do here is recorded in the activity log.</p>
      </div>
      <main className="sign-main">
        <div className="sign-card">
          {status === 'out' || changing ? <ol className="steps" aria-label="Steps">{STEPS.map(([id, label], i) => <li key={id} className={i < at ? 'is-done' : i === at ? 'is-now' : ''} aria-current={i === at ? 'step' : undefined}><i>{i < at ? <Icon name="check" size={14} /> : i + 1}</i><span>{label}</span></li>)}</ol> : null}
          {form}
        </div>
      </main>
    </div>
  );
}
