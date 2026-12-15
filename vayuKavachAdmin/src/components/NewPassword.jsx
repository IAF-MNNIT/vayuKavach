// Entering a new administrator password, for oneself (twice) or for someone else (with a generator, shown once to be
// passed on). The server checks the rules; the text here only names them.
import { useState } from 'react';
import { Button, IconButton, Notice, PasswordField, useToast } from './ui.jsx';

const RULES = 'At least 12 characters, with letters and at least one number. Not the name or the mobile number.';

// the same alphabet as the server's one-time passwords: nothing that looks alike (0/O, 1/l/I)
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz', DIGITS = '23456789', ALL = LETTERS + DIGITS;
function pick(from) { // without favouring some characters
  const limit = 256 - (256 % from.length), b = new Uint8Array(1);
  do crypto.getRandomValues(b); while (b[0] >= limit);
  return from[b[0] % from.length];
}
export function randomPassword() {
  for (;;) {
    const s = Array.from({ length: 16 }, () => pick(ALL)).join('');
    if (/\d/.test(s) && /[A-Za-z]/.test(s) && new Set(s).size >= 8) return s.match(/.{4}/g).join('-');
  }
}

// value: { next, again }; `problem(value)` -> message or null
export const passwordPair = { next: '', again: '' };
export const pairProblem = v => (!v.next ? 'Enter a new password' : v.next.length < 12 ? 'The password must be at least 12 characters' : v.next !== v.again ? 'The two passwords are not the same' : null);
export function OwnPassword({ value, onChange, autoFocus }) {
  const differs = value.again && !value.next.startsWith(value.again);
  return (
    <>
      <PasswordField label="New password" hint={RULES} value={value.next} onChange={next => onChange({ ...value, next })} autoComplete="new-password" autoFocus={autoFocus} />
      <PasswordField label="New password again" error={differs ? 'This is not the same as above' : null} value={value.again} onChange={again => onChange({ ...value, again })} autoComplete="new-password" />
    </>
  );
}

export function AssignedPassword({ value, onChange, name }) {
  const toast = useToast(), [made, setMade] = useState(null);
  const make = () => { const p = randomPassword(); setMade(p); onChange(p); };
  const copy = async () => { try { await navigator.clipboard.writeText(value); toast('Password copied'); } catch { toast('Copying is not allowed here. Select the text instead.', 'critical'); } };
  return (
    <div className="stack">
      <div className="assign">
        <PasswordField label="Initial password" hint={RULES} value={value} onChange={v => { setMade(null); onChange(v); }} autoComplete="new-password" />
        <Button kind="secondary" icon="autorenew" onClick={make}>Make one</Button>
      </div>
      {made && made === value ? <div className="made-password"><code>{made}</code><IconButton icon="content-copy" label="Copy the password" onClick={copy} /></div> : null}
      <Notice>Give it to {name || 'the person'} yourself, not by SMS or e-mail. It is not shown again, and they must replace it at their first sign-in.</Notice>
    </div>
  );
}
