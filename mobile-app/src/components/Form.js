import React, { forwardRef, useState } from 'react';
import { StyleSheet, View, Text, TextInput } from 'react-native';
import { C, F, S, R } from '../theme';
import { Icon, PressableScale, Chip } from './ui';
import { COMMANDS, codeInput } from '../store/authCore';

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

// Labelled text input with inline error; `secure` adds a show/hide toggle (for the server's access key), `prefix` is
// fixed text in front of what is typed (+91)
export const TextField = forwardRef(function TextField({ label, value, onChange, error, secure, icon, prefix, hint, style, inputStyle, next, returnKeyType, onSubmitEditing, submitBehavior, ...rest }, ref) {
  const [show, setShow] = useState(false);
  return (
    <View style={[{ gap: 4 }, style]}>
      {label ? <Text style={F.label}>{label}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, borderWidth: error ? 2 : 1, borderColor: error ? C.alert : C.outlineVariant, borderRadius: R.md, backgroundColor: C.white, paddingLeft: icon ? S.sm : 0 }}>
        {icon ? <Icon name={icon} size={20} color={C.outline} /> : null}
        {prefix ? <Text style={[F.bodyLg, { fontWeight: '700', paddingLeft: S.sm }]}>{prefix}</Text> : null}
        <TextInput ref={ref} value={value} onChangeText={onChange} secureTextEntry={secure && !show} placeholderTextColor={C.outline} accessibilityLabel={label || rest.placeholder}
          style={[{ flex: 1, minHeight: 46, paddingHorizontal: S.md, color: C.text, fontSize: 15 }, inputStyle]} {...rest}
          {...keyProps(next, { returnKeyType, onSubmitEditing, submitBehavior, multiline: rest.multiline })} />
        {secure ? (
          <PressableScale onPress={() => setShow(!show)} haptic="select" style={{ padding: S.sm }} accessibilityLabel={show ? 'Hide' : 'Show'}>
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

// One-time password shown as separate boxes. A single, nearly invisible text field lies over them and takes the
// typing, so pasting, deleting and the phone's own "use the code from the SMS" suggestion work as in any text field.
// `onDone(code)` is called as soon as every box is filled.
export const CodeField = forwardRef(function CodeField({ value, onChange, digits = 6, error, disabled, onDone }, ref) {
  const [focused, setFocused] = useState(false);
  const change = text => {
    const v = codeInput(text, digits); if (v === value) return;
    onChange(v); if (v.length === digits && onDone) onDone(v);
  };
  return (
    <View style={{ gap: 4 }}>
      <View>
        <View style={{ flexDirection: 'row', gap: S.sm }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {Array.from({ length: digits }, (_, i) => {
            const here = focused && !disabled && i === Math.min(value.length, digits - 1);
            return (
              <View key={i} style={{ flex: 1, height: 56, borderRadius: R.md, alignItems: 'center', justifyContent: 'center', backgroundColor: disabled ? C.card : C.white, borderWidth: here || error ? 2 : 1, borderColor: error ? C.alert : here ? C.primary : C.outlineVariant }}>
                <Text style={[F.metric, { color: disabled ? C.textMuted : C.text }]}>{value[i] || ''}</Text>
              </View>
            );
          })}
        </View>
        {/* alpha 0 would hide it from the phone's autofill service; the tiny font keeps the cursor at the end */}
        <TextInput ref={ref} value={value} onChangeText={change} editable={!disabled} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          keyboardType="number-pad" inputMode="numeric" autoComplete="sms-otp" textContentType="oneTimeCode" autoCorrect={false} caretHidden accessibilityLabel={`One-time password, ${digits} digits`}
          selectionColor="transparent" underlineColorAndroid="transparent" style={[StyleSheet.absoluteFill, { opacity: 0.02, fontSize: 1, color: 'transparent', padding: 0 }]} />
      </View>
      {error ? <Text style={[F.labelSm, { color: C.alert }]} accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  );
});
