import React, { forwardRef, useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { C, F, S, R } from '../theme';
import { Icon, PressableScale, Chip } from './ui';
import { COMMANDS } from '../store/AuthContext';

// Keyboard "next"/"done" handling shared by every text field: with `next` (a ref to the following field)
// the key says "next" and moves there without closing the keyboard; otherwise it says "done" and closes it.
export function keyProps(next, { returnKeyType, onSubmitEditing, submitBehavior, multiline } = {}) {
  if (multiline) return { returnKeyType, onSubmitEditing, submitBehavior };
  return {
    returnKeyType: returnKeyType || (next ? 'next' : 'done'),
    submitBehavior: submitBehavior || (next ? 'submit' : 'blurAndSubmit'),
    onSubmitEditing: next ? (e => { if (next.current && next.current.focus) next.current.focus(); if (onSubmitEditing) onSubmitEditing(e); }) : onSubmitEditing,
  };
}

// Labelled text input with inline error; `secure` adds a show/hide toggle for passwords
export const TextField = forwardRef(function TextField({ label, value, onChange, error, secure, icon, hint, style, inputStyle, next, returnKeyType, onSubmitEditing, submitBehavior, ...rest }, ref) {
  const [show, setShow] = useState(false);
  return (
    <View style={[{ gap: 4 }, style]}>
      {label ? <Text style={F.label}>{label}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, borderWidth: error ? 2 : 1, borderColor: error ? C.alert : C.outlineVariant, borderRadius: R.md, backgroundColor: C.white, paddingLeft: icon ? S.sm : 0 }}>
        {icon ? <Icon name={icon} size={20} color={C.outline} /> : null}
        <TextInput ref={ref} value={value} onChangeText={onChange} secureTextEntry={secure && !show} placeholderTextColor={C.outline} accessibilityLabel={label || rest.placeholder}
          style={[{ flex: 1, minHeight: 46, paddingHorizontal: S.md, color: C.text, fontSize: 15 }, inputStyle]} {...rest}
          {...keyProps(next, { returnKeyType, onSubmitEditing, submitBehavior, multiline: rest.multiline })} />
        {secure ? (
          <PressableScale onPress={() => setShow(!show)} haptic="select" style={{ padding: S.sm }} accessibilityLabel={show ? 'Hide password' : 'Show password'}>
            <Icon name={show ? 'visibility-off' : 'visibility'} size={20} color={C.outline} />
          </PressableScale>
        ) : null}
      </View>
      {error ? <Text style={[F.labelSm, { color: C.alert }]}>{error}</Text> : hint ? <Text style={F.labelSm}>{hint}</Text> : null}
    </View>
  );
});

export function CommandPicker({ value, onChange, error }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={F.label}>Command *</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
        {COMMANDS.map(c => <Chip key={c} label={c} active={value === c} onPress={() => onChange(c)} />)}
      </View>
      {error ? <Text style={[F.labelSm, { color: C.alert }]}>{error}</Text> : null}
    </View>
  );
}

// Client-side checks mirror the server's (backend-node/src/auth.js), so most mistakes show before sending
export const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[A-Za-z]{2,}$/;
export function passwordProblem(pw) {
  if (!pw || pw.length < 8) return 'At least 8 characters';
  if (pw.length > 128) return 'At most 128 characters';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Use at least one letter and one number';
  return null;
}
export function profileProblems(p) {
  const e = {};
  const t = v => (v || '').trim();
  // simple checks here (no Unicode-class regexes, for engine compatibility); the server applies the exact rules
  const bad = /[0-9<>@#$%^*_=+{}\[\]|\~`"!?;:]/;
  if (!t(p.name)) e.name = 'Enter your name'; else if (bad.test(t(p.name))) e.name = "Letters, spaces, . ' and - only";
  if (!t(p.rank)) e.rank = 'Enter your rank'; else if (/[<>@#$%^*_=+{}\[\]|\~`"!?;:,&']/.test(t(p.rank))) e.rank = 'Letters, digits, spaces, . ( ) / - only';
  if (!t(p.serviceNo)) e.serviceNo = 'Enter your service number'; else if (!/^[A-Za-z0-9/-]+$/.test(t(p.serviceNo))) e.serviceNo = 'Letters, digits, / and - only (no spaces)';
  if (!t(p.unit)) e.unit = 'Enter your unit'; else if (/[<>@#$%^*_=+{}\[\]|\~`"!?;:]/.test(t(p.unit))) e.unit = 'Contains characters that are not allowed';
  if (COMMANDS.indexOf(p.command) < 0) e.command = 'Choose your command';
  return e;
}
