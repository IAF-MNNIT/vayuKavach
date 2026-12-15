// Application settings that administrators may change, and the state of the server. Security settings (one-time passwords,
// sessions, the Supreme Admin's number) are shown for information only: they can be changed only on the server itself.
import { useState } from 'react';
import { Badge, Button, Card, CardHead, ErrorBox, Facts, Loading, Notice, PageHead, SelectField, Switch, useToast } from '../components/ui.jsx';
import { get, patch } from '../lib/api.js';
import { dateTime, duration, num } from '../lib/format.js';
import { useLoad } from '../lib/load.js';
import { useSession } from '../lib/session.jsx';

const INTERVALS = [300, 600, 900, 1800, 3600, 7200, 14400];
const State = ({ ok, yes, no, tone = 'critical' }) => <Badge tone={ok ? 'positive' : tone} icon={ok ? 'check' : 'warning-amber'}>{ok ? yes : no}</Badge>;

export default function Settings() {
  const { load } = useSession(), toast = useToast();
  const { data, error, loading, reload, setData } = useLoad(() => get('/settings'), []);
  const [draft, setDraft] = useState(null), [saving, setSaving] = useState(false), [problem, setProblem] = useState(null);
  const head = <PageHead title="Settings" sub="For the app and this portal"><Button kind="secondary" icon="refresh" busy={loading} onClick={reload}>Refresh</Button></PageHead>;
  if (!data) return <>{head}{error ? <ErrorBox error={error} onRetry={reload} /> : <Loading rows={5} />}</>;
  const v = { ...data.values, ...draft }, D = data.definitions, s = data.server, dirty = Object.keys(v).some(k => v[k] !== data.values[k]);
  const save = async () => {
    setSaving(true); setProblem(null);
    const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== data.values[k]));
    try { setData(await patch('/settings', changed)); setDraft(null); toast('Settings saved'); load(); } catch (e) { setProblem(e.message); }
    setSaving(false);
  };
  const intervals = [...new Set(INTERVALS.concat(v.pollingIntervalSeconds))].sort((a, b) => a - b).map(x => ({ value: String(x), label: `Every ${duration(x)}` }));
  return (
    <>
      {head}
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      <div className="stack is-large">
        {s.otp.testMode ? <Notice tone="warning" title="This is a test server.">Every one-time password is the same test code and no SMS is sent. Never use such a server for real data. On a production server this mode cannot be switched on.</Notice> : null}
        <Card>
          <CardHead title="Application" sub="Changes apply at once and are recorded in the activity log" />
          <div className="stack">
            <Switch label={D.selfRegistration.label} hint="After confirming their mobile number by one-time password. When this is off, only administrators can add people, under Users." checked={v.selfRegistration} onChange={x => setDraft({ ...draft, selfRegistration: x })} />
            <SelectField className="is-short" label={D.pollingIntervalSeconds.label} hint="New entries are sent straight away in any case. Phones take over a change at their next sign-in." value={String(v.pollingIntervalSeconds)} onChange={x => setDraft({ ...draft, pollingIntervalSeconds: Number(x) })} options={intervals} />
            {problem ? <Notice tone="critical" role="alert" title={problem} /> : null}
          </div>
          {dirty ? <div className="save-bar"><span>Not saved yet</span><Button kind="secondary" disabled={saving} onClick={() => { setDraft(null); setProblem(null); }}>Discard</Button><Button icon="check" busy={saving} onClick={save}>Save settings</Button></div> : null}
        </Card>
        <div className="cards-2">
          <Card>
            <CardHead title="Server" sub="For information" />
            <Facts items={[
              ['Version', s.version], ['Environment', s.environment], ['Database', <State key="d" ok={s.database} yes="Connected" no="Not available" />], ['Statistics engine', <State key="e" ok={s.engine} yes="Ready" no="Not available" />],
              ['Access key for phones', <State key="k" ok={s.accessKey} yes="Required" no="Not set" tone="warning" />], ['Supreme Admin', <State key="a" ok={s.supremeAdmin} yes="Set up" no="Not set up" />],
            ]} />
          </Card>
          <Card>
            <CardHead title="Sign-in" sub="Can be changed only on the server itself" />
            <Facts items={[
              ['One-time passwords', <State key="o" ok={s.otp.ready && !s.otp.testMode} yes="Sent by SMS (SMSC)" no={s.otp.testMode ? 'Test mode' : 'SMSC not set up'} tone={s.otp.testMode ? 'warning' : 'critical'} />],
              s.otp.lastSentAt ? ['Last one sent', dateTime(s.otp.lastSentAt)] : null, s.otp.lastFailedAt ? ['Last failure', `${dateTime(s.otp.lastFailedAt)}: ${s.otp.lastError}`] : null,
              ['Valid for', duration(s.otpExpirySeconds)], ['Tries per code', num(s.otpMaxAttempts)], ['Codes per number', `${num(s.otpMaxPerHour)} an hour, ${num(s.otpMaxPerDay)} a day`], ['Session in the app', duration(s.sessionSeconds)], ['Session in this portal', duration(s.adminSessionSeconds)],
            ]} />
          </Card>
        </div>
      </div>
    </>
  );
}
