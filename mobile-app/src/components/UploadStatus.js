import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { useData } from '../store/DataContext';
import { useAuth } from '../store/AuthContext';
import { C, F, S, R, TONE } from '../theme';
import { Icon, Button } from './ui';

// Live upload state of a record just submitted on this phone: sending, sent, waiting (offline, or the session has
// ended) or rejected.
// Mental-health responses leave the phone once the server has them, so "no longer on the phone" means sent.
export function uploadState(data, sync, kind, id) {
  const r = (data[kind] || []).find(x => x.id === id);
  if (!r) return kind === 'mentalSurveys' ? { state: 'sent' } : { state: 'gone' };
  if (r._rejected) return { state: 'rejected', reason: String(r._rejected) };
  if (r._synced) return { state: 'sent' };
  return { state: sync.status === 'offline' ? 'offline' : 'sending' };
}

const GENERIC_OFFLINE = /^Offline|^Connection lost/;

export default function UploadStatus({ kind, id, go }) {
  const { data, sync } = useData();
  const { ended, signInAgain } = useAuth();
  const s = uploadState(data, sync, kind, id);
  if (ended && (s.state === 'offline' || s.state === 'sending')) s.state = 'signin';
  if (s.state === 'gone') return null;
  const what = kind === 'accidents' || kind === 'firingReports' ? 'Your report' : 'Your response';
  const look = {
    sending: { tone: TONE.info, title: 'Sending…', body: 'Sending to the command server.' },
    sent: { tone: TONE.positive, icon: 'cloud-done', title: `${what} was sent to the command server`, body: null },
    offline: { tone: TONE.warning, icon: 'cloud-off', title: 'Saved on this phone, it will be sent automatically when you are back online', body: sync.message && !GENERIC_OFFLINE.test(sync.message) ? sync.message : null },
    signin: { tone: TONE.warning, icon: 'lock-clock', title: 'Saved on this phone, it will be sent after you sign in again', body: 'Your session has ended.' },
    rejected: { tone: TONE.critical, icon: 'error-outline', title: `The server did not accept ${what.toLowerCase()}`, body: s.reason },
  }[s.state];
  return (
    <View accessibilityLiveRegion="polite" style={{ alignSelf: 'stretch', flexDirection: 'row', gap: S.md, alignItems: 'flex-start', padding: S.md, borderRadius: R.lg, backgroundColor: look.tone.bg, borderWidth: 1, borderColor: look.tone.fg + '55' }}>
      {s.state === 'sending' ? <ActivityIndicator color={look.tone.fg} style={{ width: 24, height: 24 }} /> : <Icon name={look.icon} size={24} color={look.tone.fg} />}
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[F.labelLg, { color: look.tone.fg }]}>{look.title}</Text>
        {look.body ? <Text style={[F.body, { color: C.text }]}>{look.body}</Text> : null}
        {s.state === 'signin' ? <Button small title="Sign in" icon="login" variant="secondary" onPress={signInAgain} style={{ alignSelf: 'flex-start', marginTop: 4 }} /> : null}
        {s.state === 'rejected' ? (
          <>
            <Text style={[F.labelSm, { color: C.text }]}>It is kept on this phone. Open Settings to retry or discard it.</Text>
            {go ? <Button small title="Open Settings" icon="settings" variant="secondary" onPress={() => go('settings')} style={{ alignSelf: 'flex-start', marginTop: 4 }} /> : null}
          </>
        ) : null}
      </View>
    </View>
  );
}
