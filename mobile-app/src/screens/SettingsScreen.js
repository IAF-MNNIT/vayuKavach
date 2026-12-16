import React, { useRef, useState } from 'react';
import { View, Text, Switch, Share, Alert } from 'react-native';
import { useData, DEFAULT_SERVER } from '../store/DataContext';
import { C, F, S, R } from '../theme';
import { plural } from '../display';
import { AppHeader, Card, Button, Icon, KV, tap, Chip, PressableScale } from '../components/ui';
import { TextField } from '../components/Form';
import { KeyboardScroll } from '../components/KeyboardScroll';
import { useAuth } from '../store/AuthContext';
import { showMobile, DEFAULT_POLL } from '../store/authCore';
import { APP_NAME } from '../brand';
import appJson from '../../app.json';

const APP_VERSION = appJson.expo.version;

// CSV for sharing from the device. Cells starting with = + - @ are prefixed with ' so spreadsheets
// never execute them as formulas (CSV injection); internal flags, photos and service IDs are left out.
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = Array.isArray(v) ? v.join('; ') : (typeof v === 'object' ? JSON.stringify(v) : String(v));
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(rows) {
  const skip = ['photo', '_synced', '_rejected', 'serviceId'];
  const keys = []; rows.forEach(r => Object.keys(r).forEach(k => { if (keys.indexOf(k) < 0 && skip.indexOf(k) < 0) keys.push(k); }));
  return [keys.map(csvCell).join(',')].concat(rows.map(r => keys.map(k => csvCell(r[k])).join(','))).join('\n');
}
const validUrl = u => /^https?:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?(\/[^\s]*)?$/.test(u);
const EXPORTS = [['surveys', 'Road surveys'], ['accidents', 'Road accidents'], ['firingSurveys', 'Firing surveys'], ['firingReports', 'Firing incidents']];

export default function SettingsScreen({ back, go }) {
  const { user, until } = useAuth();
  const { settings, updateSettings, sync, doSync, poll, testServer, data, pending, mental, rejected, rejectedList, retryRejected, discardRejected, clearDevice, notify } = useData();
  const [url, setUrl] = useState(settings.serverUrl);
  const [key, setKey] = useState(settings.apiKey || '');
  const [test, setTest] = useState(null);
  const keyRef = useRef(null);
  const u = url.trim();

  const runTest = async () => {
    if (!validUrl(u)) { setTest({ ok: false, error: 'Enter a valid address starting with http:// or https://' }); tap('error'); return; }
    setTest({ busy: true });
    const r = await testServer(u, key.trim());
    setTest(r); tap(r.ok && r.keyOk ? 'success' : 'error');
  };
  const save = () => {
    if (!validUrl(u)) { Alert.alert('Invalid address', 'Enter an address like http://192.168.1.5:4000'); return; }
    updateSettings({ serverUrl: u, apiKey: key.trim() }); notify('Server settings saved', 'info');
    setTimeout(() => doSync({ announce: true }), 150);
  };
  const exportCsv = async (kind, label) => {
    if (!data[kind].length) { notify('No ' + label.toLowerCase() + ' on this device', 'info'); return; }
    try { await Share.share({ title: `${kind}.csv`, message: toCsv(data[kind]) }); } catch (e) { /* cancelled */ }
  };
  const confirmClear = () => Alert.alert('Delete all data on this device?',
    'This permanently deletes every survey, report and draft stored on this phone, including anything not yet uploaded. Data already on the command server is not affected and will download again at the next sync.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: clearDevice }]);

  const h = test && test.ok ? test.h : null;
  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Configuration" title="Settings & Sync" onBack={back} />
      <KeyboardScroll contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }}>
        <PressableScale onPress={() => go('profile')} scaleTo={0.98} accessibilityLabel="My profile"
          style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: C.outlineVariant, backgroundColor: C.card }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.primaryContainer, alignItems: 'center', justifyContent: 'center' }}><Icon name="person" color={C.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={F.labelLg} numberOfLines={1}>{user.rank} {user.name}</Text>
            <Text style={F.label} numberOfLines={1}>{showMobile(user.mobile)}</Text>
          </View>
          <Text style={[F.labelLg, { color: C.primary }]}>Profile</Text><Icon name="chevron-right" color={C.primary} />
        </PressableScale>
        <Card style={{ gap: S.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}><Icon name="dns" color={C.primary} /><Text style={F.title}>Command server (Node + Java)</Text></View>
          <Text style={F.body}>The app works fully offline. Point it to backend-node to sync records between devices and use the Java analytics engine.</Text>
          <TextField label="Server address" value={url} onChange={t => { setUrl(t); setTest(null); }} error={u && !validUrl(u) ? 'Start with http:// or https://' : null}
            autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={200} inputStyle={{ fontFamily: 'monospace', fontSize: 14 }} next={keyRef} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
            <Chip label="Emulator · 10.0.2.2" onPress={() => { setUrl('http://10.0.2.2:4000'); setTest(null); }} />
            <Chip label="localhost" onPress={() => { setUrl('http://localhost:4000'); setTest(null); }} />
            <Chip label="Default" onPress={() => { setUrl(DEFAULT_SERVER); setTest(null); }} />
          </View>
          <Text style={F.labelSm}>On a real phone use your PC's Wi-Fi IP, e.g. http://192.168.1.5:4000 (the server prints it at start-up).</Text>
          <TextField ref={keyRef} label="Access key (only if the server requires one)" secure value={key} onChange={t => { setKey(t); setTest(null); }}
            autoCapitalize="none" autoCorrect={false} maxLength={200} placeholder="leave empty if not required" inputStyle={{ fontFamily: 'monospace', fontSize: 14 }} />
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            <Button title={test && test.busy ? 'Testing…' : 'Test'} icon="network-check" variant="secondary" style={{ flex: 1 }} onPress={runTest} />
            <Button title="Save & sync" icon="sync" style={{ flex: 1 }} onPress={save} />
          </View>
          {test && !test.busy ? (
            test.ok ? (
              <View style={{ backgroundColor: test.keyOk ? C.successContainer : C.warningContainer, borderRadius: R.md, padding: S.md, gap: 2 }}>
                <Text style={[F.labelLg, { color: test.keyOk ? C.success : C.warning }]}>{test.keyOk ? 'Connected' : 'Connected, but the access key was rejected'}</Text>
                {h.counts ? <Text style={F.label}>Road {plural(h.counts.surveys, 'survey')} · {plural(h.counts.accidents, 'accident')}</Text> : null}
                {h.counts ? <Text style={F.label}>Mental health {plural(h.counts.mentalSurveys, 'response')} · Firing {plural(h.counts.firingSurveys, 'survey')} · {plural(h.counts.firingReports, 'incident')}</Text> : null}
                {h.java ? <Text style={F.label}>Java engine: {h.java.available ? (h.java.jar ? 'ready ✓' : 'installed, but JAR not built') : 'not found'}</Text> : null}
                {h.java && h.java.version ? <Text style={F.labelSm}>{h.java.version}</Text> : null}
                <Text style={F.labelSm}>Access key {h.auth && h.auth.apiKey ? 'required by this server' : 'not required'}{h.version ? ` · server version ${h.version}` : ''}</Text>
                {!test.otp ? <Text style={[F.label, { color: C.warning }]}>This server is an older version: signing in with a mobile number will not work until it is updated.</Text> : null}
              </View>
            ) : <View style={{ backgroundColor: C.alertContainer, borderRadius: R.md, padding: S.md }}><Text style={[F.labelLg, { color: C.alertDark }]}>Not reachable: {test.error}</Text><Text style={F.labelSm}>Is the server running (docker compose up -d, or npm start in backend-node)? Does the firewall allow its port?</Text></View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1, paddingRight: S.md }}>
              <Text style={F.labelLg}>Look for new data every {Math.round((poll || DEFAULT_POLL) / 60)} min</Text>
              <Text style={[F.labelSm, { fontWeight: '400' }]}>While you are signed in. What you submit is sent at once.</Text>
            </View>
            <Switch value={settings.autoSync} onValueChange={v => { updateSettings({ autoSync: v }); if (v) setTimeout(() => doSync(), 150); }} trackColor={{ true: C.primary, false: C.outlineVariant }} thumbColor={C.white} />
          </View>
        </Card>

        <Card style={{ gap: 2 }}>
          <Text style={[F.title, { marginBottom: S.sm }]}>Status</Text>
          <KV k="Connection" v={sync.status} />
          <KV k="Signed in until" v={until ? new Date(until).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'session ended'} />
          <KV k="Last sync" v={sync.lastSync ? new Date(sync.lastSync).toLocaleTimeString('en-IN') : 'never'} />
          <KV k="Analytics engine" v={sync.java ? 'Java (server)' : 'On-device JS'} />
          <KV k="Road: surveys · accidents" v={`${data.surveys.length} · ${data.accidents.length}`} mono />
          <KV k="Firing: surveys · incidents" v={`${data.firingSurveys.length} · ${data.firingReports.length}`} mono />
          <KV k="Waiting to upload" v={`${pending}${mental.pending ? ` (${mental.pending} mental health)` : ''}`} mono />
          {rejected ? <KV k="Rejected by server (kept here)" v={String(rejected)} mono /> : null}
        </Card>

        {rejectedList.length ? (
          <Card style={{ gap: S.sm, backgroundColor: C.warningContainer, borderColor: '#FCD34D' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}><Icon name="warning-amber" color={C.warning} /><Text style={F.title}>Not accepted by the server</Text></View>
            <Text style={F.body}>These records are kept on this phone. Retry after the issue is fixed, or discard them.</Text>
            {rejectedList.slice(0, 10).map(x => (
              <View key={x.kind + x.id} style={{ gap: 2 }}>
                <Text style={F.mono}>{x.id}</Text>
                <Text style={F.labelSm}>{String(x.reason).slice(0, 200)}</Text>
              </View>
            ))}
            <View style={{ flexDirection: 'row', gap: S.sm }}>
              <Button title="Retry" icon="sync" variant="secondary" small style={{ flex: 1 }} onPress={retryRejected} />
              <Button title="Discard" icon="delete" variant="danger" small style={{ flex: 1 }} onPress={() => Alert.alert('Discard rejected records?', 'They will be deleted from this phone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: discardRejected }])} />
            </View>
          </Card>
        ) : null}

        <Card style={{ gap: S.sm }}>
          <Text style={F.title}>Data on this device</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
            {EXPORTS.map(([k, l]) => <Button key={k} title={l} icon="file-download" variant="secondary" small style={{ flexGrow: 1, flexBasis: '45%' }} onPress={() => exportCsv(k, l)} />)}
          </View>
          <Text style={F.labelSm}>Mental-health responses are never exported from the phone; they leave the device only through anonymous upload.</Text>
          <Button title="Delete all data on this device" icon="delete-sweep" variant="danger" small onPress={confirmClear} />
          <Text style={F.labelSm}>Server data is managed by the administrator (backend-node: npm run reset-data).</Text>
        </Card>
        <Text style={[F.labelSm, { textAlign: 'center' }]}>{APP_NAME} · v{APP_VERSION} · statistics engine: classical, deterministic (no AI/ML)</Text>
      </KeyboardScroll>
    </View>
  );
}
