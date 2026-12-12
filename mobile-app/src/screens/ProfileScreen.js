import React, { useRef, useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { useData } from '../store/DataContext';
import { useAuth, authError, COMMAND_NAMES } from '../store/AuthContext';
import { C, F, S, R } from '../theme';
import { AppHeader, Card, Button, Icon, KV, tap } from '../components/ui';
import { TextField, CommandPicker, passwordProblem, profileProblems } from '../components/Form';
import { KeyboardScroll } from '../components/KeyboardScroll';

// Current password + new password + confirm. Used in the profile and on the forced change after an admin reset.
function PasswordForm({ temporary, onDone }) {
  const { changePassword } = useAuth();
  const [p, setP] = useState({ current: '', next: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const newRef = useRef(null), confirmRef = useRef(null);
  const set = (k, v) => { setP(x => Object.assign({}, x, { [k]: v })); setErrors(e => Object.assign({}, e, { [k]: undefined })); setMsg(null); };
  const submit = async () => {
    const e = {};
    if (!p.current) e.current = temporary ? 'Enter the temporary password' : 'Enter your current password';
    const pp = passwordProblem(p.next); if (pp) e.next = pp; else if (p.next === p.current) e.next = 'Choose a different password';
    if (p.confirm !== p.next) e.confirm = 'Passwords do not match';
    setErrors(e); if (Object.keys(e).length) { tap('error'); return; }
    setBusy(true);
    try { await changePassword(p.current, p.next); tap('success'); setP({ current: '', next: '', confirm: '' }); onDone && onDone(); }
    catch (err) { tap('error'); setMsg(authError(err)); }
    finally { setBusy(false); }
  };
  return (
    <View style={{ gap: S.md }}>
      <TextField label={temporary ? 'Temporary password (from your administrator)' : 'Current password'} secure value={p.current} onChange={v => set('current', v)} error={errors.current} autoCapitalize="none" autoCorrect={false} maxLength={128} autoComplete="password" next={newRef} />
      <TextField ref={newRef} label="New password" secure value={p.next} onChange={v => set('next', v)} error={errors.next} hint="At least 8 characters, with a letter and a number" autoCapitalize="none" autoCorrect={false} maxLength={128} autoComplete="new-password" next={confirmRef} />
      <TextField ref={confirmRef} label="Confirm new password" secure value={p.confirm} onChange={v => set('confirm', v)} error={errors.confirm} autoCapitalize="none" autoCorrect={false} maxLength={128} autoComplete="new-password" returnKeyType="go" onSubmitEditing={busy ? undefined : submit} />
      {msg ? <Text style={[F.body, { color: C.alert }]}>{msg}</Text> : null}
      <Button title={busy ? 'Saving…' : 'Change password'} icon="lock-reset" onPress={busy ? undefined : submit} disabled={busy} />
      {!temporary ? <Text style={F.labelSm}>Changing your password signs you out on every other device.</Text> : null}
    </View>
  );
}

// Shown instead of the app while an admin-issued temporary password is in use
export function ForcePasswordScreen() {
  const { user, logout } = useAuth();
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker={user ? user.email : 'Account'} title="Set a new password" />
      <KeyboardScroll contentContainerStyle={{ padding: S.lg, gap: S.lg }}>
        <Card style={{ backgroundColor: C.warningContainer, borderColor: '#FCD34D', flexDirection: 'row', gap: S.md }}>
          <Icon name="lock-reset" color={C.warning} />
          <Text style={[F.body, { flex: 1, color: C.text }]}>Your password was reset by an administrator. Choose your own password to continue.</Text>
        </Card>
        <PasswordForm temporary />
        <Button title="Sign out" icon="logout" variant="ghost" onPress={logout} />
      </KeyboardScroll>
    </View>
  );
}

export default function ProfileScreen({ back, go }) {
  const { user, updateProfile, logout } = useAuth();
  const { notify, pending } = useData();
  const [edit, setEdit] = useState(false);
  const [p, setP] = useState(() => ({ name: user.name, rank: user.rank, serviceNo: user.serviceNo, unit: user.unit, command: user.command }));
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const rankRef = useRef(null), serviceRef = useRef(null), unitRef = useRef(null);
  const set = (k, v) => { setP(x => Object.assign({}, x, { [k]: v })); setErrors(e => Object.assign({}, e, { [k]: undefined })); setMsg(null); };

  const save = async () => {
    const e = profileProblems(p); setErrors(e);
    if (Object.keys(e).length) { tap('error'); return; }
    setBusy(true);
    try {
      await updateProfile({ name: p.name.trim(), rank: p.rank.trim(), serviceNo: p.serviceNo.trim(), unit: p.unit.trim(), command: p.command });
      tap('success'); setEdit(false); notify('Profile updated');
    } catch (err) { tap('error'); setMsg(authError(err)); }
    finally { setBusy(false); }
  };
  const confirmLogout = () => Alert.alert('Sign out?',
    pending ? `${pending} ${pending === 1 ? 'record is' : 'records are'} still waiting to upload. They stay on this phone and upload after the next sign-in.` : 'You can sign in again at any time.',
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
                <Text style={F.label}>{user.email}</Text>
              </View>
              {user.role === 'admin' ? <View style={{ backgroundColor: C.primary, borderRadius: R.full, paddingHorizontal: S.sm, paddingVertical: 2 }}><Text style={[F.labelSm, { color: C.white }]}>ADMIN</Text></View> : null}
            </View>
            {!edit ? (
              <>
                <View>
                  <KV k="Service number" v={user.serviceNo} mono />
                  <KV k="Unit" v={user.unit} />
                  <KV k="Command" v={`${user.command} · ${COMMAND_NAMES[user.command] || ''}`} />
                </View>
                <Button title="Edit details" icon="edit" variant="secondary" onPress={() => { setP({ name: user.name, rank: user.rank, serviceNo: user.serviceNo, unit: user.unit, command: user.command }); setErrors({}); setMsg(null); setEdit(true); }} />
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
                <Text style={F.labelSm}>Your email cannot be changed here.</Text>
              </View>
            )}
          </Card>

          <Card style={{ gap: S.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
              <Icon name="lock" color={C.primary} /><Text style={[F.title, { flex: 1 }]}>Password</Text>
              {!pwOpen ? <Button small title="Change" variant="secondary" onPress={() => setPwOpen(true)} /> : null}
            </View>
            {pwOpen ? <PasswordForm onDone={() => { setPwOpen(false); notify('Password changed'); }} /> : null}
          </Card>

          {user.role === 'admin' ? <Button title="Manage users" icon="manage-accounts" variant="secondary" onPress={() => go('admin.users')} /> : null}
          <Card style={{ flexDirection: 'row', gap: S.md, backgroundColor: C.secondaryContainer, borderColor: '#BAE6FD' }}>
            <Icon name="verified-user" color={C.primary} />
            <Text style={[F.body, { flex: 1, color: C.text }]}>Your account is used only to sign in. Surveys and reports you submit are not linked to it, and mental-health responses stay anonymous.</Text>
          </Card>
          <Button title="Sign out" icon="logout" variant="danger" onPress={confirmLogout} />
      </KeyboardScroll>
    </View>
  );
}
