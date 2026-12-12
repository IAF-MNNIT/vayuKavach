import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Alert, RefreshControl, ActivityIndicator } from 'react-native';
import { useData } from '../store/DataContext';
import { useAuth, authError } from '../store/AuthContext';
import { api } from '../store/api';
import { C, F, S, R } from '../theme';
import { AppHeader, Card, Button, Icon, tap } from '../components/ui';
import { TextField } from '../components/Form';
import { KeyboardScroll } from '../components/KeyboardScroll';

// Admin only: list accounts and reset a forgotten password. The temporary password is shown once;
// the user must replace it at their next sign-in (the server blocks everything else until they do).
export default function AdminUsersScreen({ back }) {
  const { settings } = useData();
  const { user: me } = useAuth();
  const [list, setList] = useState(null);
  const [err, setErr] = useState(null);
  const [q, setQ] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [issued, setIssued] = useState(null); // { user, temporaryPassword }
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try { setErr(null); setList(await api.users(settings.serverUrl)); }
    catch (e) { setErr(authError(e)); }
  }, [settings.serverUrl]);
  useEffect(() => { load(); }, [load]);

  const reset = u => Alert.alert('Reset password?', `${u.rank} ${u.name} (${u.email}) will be signed out everywhere and must choose a new password after signing in with a temporary one.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Reset', style: 'destructive', onPress: async () => {
      setBusyId(u.id);
      try { const r = await api.resetPassword(settings.serverUrl, u.id); setIssued({ user: r.user, temporaryPassword: r.temporaryPassword }); tap('success'); load(); }
      catch (e) { tap('error'); Alert.alert('Could not reset', authError(e)); }
      finally { setBusyId(null); }
    } },
  ]);

  const term = q.trim().toLowerCase();
  const shown = (list || []).filter(u => !term || [u.name, u.email, u.serviceNo, u.unit, u.command, u.rank].some(v => String(v || '').toLowerCase().indexOf(term) >= 0));
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Administration" title="Manage users" onBack={back} />
      <KeyboardScroll contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        {issued ? (
          <Card style={{ gap: S.sm, backgroundColor: C.successContainer, borderColor: '#86EFAC' }}>
            <Text style={F.title}>Temporary password for {issued.user.name}</Text>
            <Text selectable style={[F.mono, { fontSize: 22, color: C.text, letterSpacing: 1 }]}>{issued.temporaryPassword}</Text>
            <Text style={F.body}>Give it to them in person or over a trusted channel. It is shown only now. They must set their own password when they sign in.</Text>
            <Button small title="Done" variant="secondary" onPress={() => setIssued(null)} />
          </Card>
        ) : null}
        <TextField icon="search" value={q} onChange={setQ} placeholder="Search name, email, service no., unit" autoCapitalize="none" autoCorrect={false} returnKeyType="search" />
        {err ? <Card style={{ backgroundColor: C.alertContainer, borderColor: '#FCA5A5' }}><Text style={[F.body, { color: C.onAlertContainer }]}>{err}</Text></Card> : null}
        {!list && !err ? <ActivityIndicator color={C.primary} /> : null}
        {list ? <Text style={F.labelSm}>{shown.length} of {list.length} accounts</Text> : null}
        {shown.map(u => (
          <View key={u.id} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, backgroundColor: C.white }}>
            <Icon name={u.role === 'admin' ? 'admin-panel-settings' : 'person'} color={u.role === 'admin' ? C.primary : C.outline} />
            <View style={{ flex: 1 }}>
              <Text style={F.labelLg} numberOfLines={1}>{u.rank} {u.name}{u.id === me.id ? ' (you)' : ''}</Text>
              <Text style={F.label} numberOfLines={1}>{u.email}</Text>
              <Text style={F.labelSm} numberOfLines={1}>{u.serviceNo} · {u.unit} · {u.command}{u.mustChangePassword ? ' · temporary password' : ''}</Text>
            </View>
            {u.id !== me.id ? <Button small title={busyId === u.id ? '…' : 'Reset'} icon="lock-reset" variant="secondary" onPress={() => reset(u)} disabled={!!busyId} /> : null}
          </View>
        ))}
        <Text style={F.labelSm}>To make someone an administrator, run on the server: npm run make-admin -- their@email</Text>
      </KeyboardScroll>
    </View>
  );
}
