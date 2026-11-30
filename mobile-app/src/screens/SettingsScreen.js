import React, { useState } from 'react';
import { ScrollView, View, Text, TextInput, Switch, Share, Alert } from 'react-native';
import { useData, DEFAULT_SERVER } from '../store/DataContext';
import { C, F, S, R } from '../theme';
import { AppHeader, Card, Button, Icon, KV, tap, Chip } from '../components/ui';

function toCsv(rows) {
  const keys = []; rows.forEach(r => Object.keys(r).forEach(k => { if (keys.indexOf(k) < 0 && k !== 'photo' && k !== '_synced') keys.push(k); }));
  const esc = v => { if (v === null || v === undefined) return ''; const s = Array.isArray(v) ? v.join('; ') : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [keys.join(',')].concat(rows.map(r => keys.map(k => esc(r[k])).join(','))).join('\n');
}

export default function SettingsScreen({ go }) {
  const { settings, updateSettings, sync, doSync, testServer, surveys, accidents, pending, resetLocal, notify } = useData();
  const [url, setUrl] = useState(settings.serverUrl);
  const [test, setTest] = useState(null);

  const runTest = async () => {
    setTest({ busy: true });
    const r = await testServer(url.trim());
    setTest(r); tap(r.ok ? 'success' : 'error');
  };
  const save = async () => { updateSettings({ serverUrl: url.trim() }); notify('Server address saved', 'info'); setTimeout(() => doSync({ announce: true }), 100); };
  const exportCsv = async kind => {
    try { await Share.share({ title: `${kind}.csv`, message: toCsv(kind === 'surveys' ? surveys : accidents) }); } catch (e) { /* cancelled */ }
  };

  return (
    <View style={{ flex: 1 }}>
      <AppHeader kicker="Configuration" title="Settings & Sync" onBack={() => go('dashboard')} />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: S.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}><Icon name="dns" color={C.primary} /><Text style={F.title}>Command server (Node + Java)</Text></View>
          <Text style={F.body}>The app works fully offline. Point it to backend-node to sync records between devices and use the Java analytics engine.</Text>
          <TextInput value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url"
            style={{ minHeight: 46, borderWidth: 1, borderColor: C.outlineVariant, borderRadius: R.md, paddingHorizontal: S.md, backgroundColor: C.white, color: C.text, fontFamily: 'monospace' }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
            <Chip label="Emulator · 10.0.2.2" onPress={() => setUrl('http://10.0.2.2:4000')} />
            <Chip label="localhost" onPress={() => setUrl('http://localhost:4000')} />
            <Chip label="Default" onPress={() => setUrl(DEFAULT_SERVER)} />
          </View>
          <Text style={F.labelSm}>On a real phone use your PC's Wi-Fi IP, e.g. http://192.168.1.5:4000 (the server prints it at start-up).</Text>
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            <Button title={test && test.busy ? 'Testing…' : 'Test'} icon="network-check" variant="secondary" style={{ flex: 1 }} onPress={runTest} />
            <Button title="Save & sync" icon="sync" style={{ flex: 1 }} onPress={save} />
          </View>
          {test && !test.busy ? (
            test.ok ? (
              <View style={{ backgroundColor: C.successContainer, borderRadius: R.md, padding: S.md, gap: 2 }}>
                <Text style={[F.labelLg, { color: C.success }]}>Connected</Text>
                <Text style={F.label}>{test.h.counts.surveys} surveys · {test.h.counts.accidents} accidents on server</Text>
                <Text style={F.label}>Java engine: {test.h.java && test.h.java.available ? (test.h.java.jar ? 'ready ✓' : 'installed, but JAR not built') : 'not found'}</Text>
                {test.h.java && test.h.java.version ? <Text style={F.labelSm}>{test.h.java.version}</Text> : null}
              </View>
            ) : <View style={{ backgroundColor: C.alertContainer, borderRadius: R.md, padding: S.md }}><Text style={[F.labelLg, { color: C.alertDark }]}>Not reachable: {test.error}</Text><Text style={F.labelSm}>Is `npm start` running in backend-node? Is the firewall allowing port 4000?</Text></View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={F.labelLg}>Auto-sync every 10 s</Text>
            <Switch value={settings.autoSync} onValueChange={v => updateSettings({ autoSync: v })} trackColor={{ true: C.primary, false: C.outlineVariant }} thumbColor={C.white} />
          </View>
        </Card>

        <Card style={{ gap: 2 }}>
          <Text style={[F.title, { marginBottom: S.sm }]}>Status</Text>
          <KV k="Connection" v={sync.status} />
          <KV k="Last sync" v={sync.lastSync ? new Date(sync.lastSync).toLocaleTimeString('en-IN') : 'never'} />
          <KV k="Analytics engine" v={sync.java ? 'Java (server)' : 'On-device JS'} />
          <KV k="Surveys on device" v={String(surveys.length)} mono />
          <KV k="Accident reports on device" v={String(accidents.length)} mono />
          <KV k="Waiting to upload" v={String(pending)} mono />
        </Card>

        <Card style={{ gap: S.sm }}>
          <Text style={F.title}>Data</Text>
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            <Button title="Export surveys" icon="file-download" variant="secondary" small style={{ flex: 1 }} onPress={() => exportCsv('surveys')} />
            <Button title="Export reports" icon="file-download" variant="secondary" small style={{ flex: 1 }} onPress={() => exportCsv('accidents')} />
          </View>
          <Button title="Delete all data" icon="delete-sweep" variant="danger" small onPress={() => Alert.alert('Delete all data?', 'This permanently deletes every survey and accident report on this device (and on the server, if connected).', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: resetLocal }])} />
        </Card>
        <Text style={[F.labelSm, { textAlign: 'center' }]}>IAF Survey & Insights · prototype v1.0.0 · statistics engine: classical, deterministic (no AI/ML)</Text>
      </ScrollView>
    </View>
  );
}
