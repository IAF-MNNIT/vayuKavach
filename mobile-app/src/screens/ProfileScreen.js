import React, { useRef, useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { useData } from '../store/DataContext';
import { useAuth } from '../store/AuthContext';
import { authError, showMobile, profileProblems, cleanProfile, COMMAND_NAMES } from '../store/authCore';
import { C, F, S } from '../theme';
import { AppHeader, Card, Button, Icon, KV, tap } from '../components/ui';
import { TextField, CommandPicker } from '../components/Form';
import { KeyboardScroll } from '../components/KeyboardScroll';

export default function ProfileScreen({ back }) {
  const { user, live, updateProfile, logout, signInAgain } = useAuth();
  const { notify, pending } = useData();
  const [edit, setEdit] = useState(false);
  const [p, setP] = useState(() => ({ name: user.name, rank: user.rank, serviceNo: user.serviceNo, unit: user.unit, command: user.command }));
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const rankRef = useRef(null), serviceRef = useRef(null), unitRef = useRef(null);
  const set = (k, v) => { setP(x => Object.assign({}, x, { [k]: v })); setErrors(e => Object.assign({}, e, { [k]: undefined })); setMsg(null); };

  const save = async () => {
    const e = profileProblems(p); setErrors(e);
    if (Object.keys(e).length) { tap('error'); return; }
    setBusy(true);
    try {
      await updateProfile(cleanProfile(p));
      tap('success'); setEdit(false); notify('Profile updated');
    } catch (err) { tap('error'); setMsg(authError(err)); }
    finally { setBusy(false); }
  };
  const confirmLogout = () => Alert.alert('Sign out?',
    pending ? `${pending} ${pending === 1 ? 'record is' : 'records are'} still waiting to upload. They stay on this phone and upload after the next sign-in.` : 'To use the app again you need a new one-time password (OTP) by SMS.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: logout }]);

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Account" title="My profile" onBack={back} />
      <KeyboardScroll contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }}>
          <Card style={{ gap: S.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: C.primaryContainer, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={[F.titleLg, { color: C.primary }]}>{(user.name || '?').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={F.titleLg}>{user.rank} {user.name}</Text>
                <Text style={F.label}>{showMobile(user.mobile)}</Text>
              </View>
            </View>
            {!edit ? (
              <>
                <View>
                  <KV k="Service number" v={user.serviceNo} mono />
                  <KV k="Unit" v={user.unit} />
                  <KV k="Command" v={`${user.command} · ${COMMAND_NAMES[user.command] || ''}`} />
                </View>
                <Button title={live ? 'Edit details' : 'Sign in to edit your details'} icon="edit" variant="secondary" onPress={() => { if (!live) { signInAgain(); return; } setP({ name: user.name, rank: user.rank, serviceNo: user.serviceNo, unit: user.unit, command: user.command }); setErrors({}); setMsg(null); setEdit(true); }} />
              </>
            ) : (
              <View style={{ gap: S.md }}>
                <TextField label="Full name" value={p.name} onChange={v => set('name', v)} error={errors.name} autoCapitalize="words" maxLength={80} next={rankRef} />
                <View style={{ flexDirection: 'row', gap: S.sm }}>
                  <TextField ref={rankRef} style={{ flex: 1 }} label="Rank" value={p.rank} onChange={v => set('rank', v)} error={errors.rank} autoCapitalize="words" maxLength={40} next={serviceRef} />
                  <TextField ref={serviceRef} style={{ flex: 1 }} label="Service no." value={p.serviceNo} onChange={v => set('serviceNo', v)} error={errors.serviceNo} autoCapitalize="characters" autoCorrect={false} maxLength={20} next={unitRef} />
                </View>
                <TextField ref={unitRef} label="Unit" value={p.unit} onChange={v => set('unit', v)} error={errors.unit} maxLength={80} />
                <CommandPicker value={p.command} onChange={v => set('command', v)} error={errors.command} />
                {msg ? <Text style={[F.body, { color: C.alert }]}>{msg}</Text> : null}
                <View style={{ flexDirection: 'row', gap: S.sm }}>
                  <Button title="Cancel" variant="secondary" style={{ flex: 1 }} onPress={() => setEdit(false)} />
                  <Button title={busy ? 'Saving…' : 'Save'} icon="check" style={{ flex: 1 }} onPress={busy ? undefined : save} disabled={busy} />
                </View>
                <Text style={F.labelSm}>Your mobile number can only be changed by an administrator.</Text>
              </View>
            )}
          </Card>

          <Card style={{ flexDirection: 'row', gap: S.md, backgroundColor: C.secondaryContainer, borderColor: '#BAE6FD' }}>
            <Icon name="verified-user" color={C.primary} />
            <Text style={[F.body, { flex: 1, color: C.text }]}>Your account is used only to sign in. Surveys and reports you submit are not linked to it, and mental-health responses stay anonymous.</Text>
          </Card>
          <Button title="Sign out" icon="logout" variant="danger" onPress={confirmLogout} />
      </KeyboardScroll>
    </View>
  );
}
