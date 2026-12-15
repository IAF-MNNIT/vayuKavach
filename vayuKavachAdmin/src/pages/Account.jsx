// The signed-in administrator's own account: personal details, password and permissions.
import { useState } from 'react';
import { cleanProfile, profileProblems, COMMANDS } from '@app/store/authCore';
import { Badge, Button, Card, CardHead, ErrorBox, Facts, Loading, Notice, PageHead, PasswordField, SelectField, TextField, useToast } from '../components/ui.jsx';
import { OwnPassword, pairProblem, passwordPair } from '../components/NewPassword.jsx';
import PermissionPicker from '../components/PermissionPicker.jsx';
import { get, patch, post } from '../lib/api.js';
import { command, dateTime, mobile, person } from '../lib/format.js';
import { useLoad } from '../lib/load.js';
import { useSession } from '../lib/session.jsx';

const FIELDS = ['name', 'rank', 'serviceNo', 'unit', 'command'];

function Details() {
  const { admin, load } = useSession(), toast = useToast();
  const [p, setP] = useState(null), [shown, setShown] = useState({}), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const edit = () => { setP(Object.fromEntries(FIELDS.map(k => [k, admin[k] || '']))); setShown({}); setError(null); };
  const set = k => v => { setP({ ...p, [k]: v }); setShown({ ...shown, [k]: undefined }); };
  const save = async e => {
    e.preventDefault(); const problems = profileProblems(p); setShown(problems); setError(null);
    if (Object.keys(problems).length) return;
    setBusy(true);
    try { await patch('/account', cleanProfile(p)); await load(); setP(null); toast('Saved'); } catch (x) { setError(x.message); }
    setBusy(false);
  };
  if (!p) return <Card><CardHead title="Personal details" sub="The same as in the app">{<Button kind="secondary" icon="edit" onClick={edit}>Edit</Button>}</CardHead><Facts items={[['Name', admin.name], ['Rank', admin.rank], ['Service number', admin.serviceNo], ['Unit', admin.unit], ['Command', command(admin.command)], ['Mobile number', mobile(admin.mobile)], ['Last sign-in before this one', admin.lastLoginAt ? dateTime(admin.lastLoginAt) : 'None']]} />{admin.rank && admin.unit ? null : <Notice tone="warning">Please complete your details, so that others can see who you are.</Notice>}</Card>;
  return (
    <Card>
      <CardHead title="Personal details" sub="The same as in the app" />
      <form onSubmit={save} className="stack" noValidate>
        {error ? <Notice tone="critical" role="alert" title={error} /> : null}
        <div className="grid-2">
          <TextField label="Name" value={p.name} onChange={set('name')} error={shown.name} maxLength={80} autoComplete="name" autoFocus />
          <TextField label="Rank" value={p.rank} onChange={set('rank')} error={shown.rank} maxLength={40} />
          <TextField label="Service number" value={p.serviceNo} onChange={set('serviceNo')} error={shown.serviceNo} maxLength={20} />
          <TextField label="Unit" value={p.unit} onChange={set('unit')} error={shown.unit} maxLength={80} />
        </div>
        <SelectField label="Command" value={p.command} onChange={set('command')} error={shown.command} options={[{ value: '', label: 'Choose…' }].concat(COMMANDS.map(c => ({ value: c, label: command(c) })))} />
        <div className="form-end"><Button kind="secondary" onClick={() => setP(null)} disabled={busy}>Cancel</Button><Button type="submit" icon="check" busy={busy}>Save</Button></div>
      </form>
    </Card>
  );
}
function Password() {
  const { accept, load } = useSession(), toast = useToast();
  const [open, setOpen] = useState(false), [current, setCurrent] = useState(''), [pair, setPair] = useState(passwordPair), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const close = () => { setOpen(false); setCurrent(''); setPair(passwordPair); setError(null); };
  const save = async e => {
    e.preventDefault(); const p = !current ? 'Enter your current password' : pairProblem(pair);
    if (p) return setError(p);
    setBusy(true); setError(null);
    try { accept(await post('/auth/change-password', { current, next: pair.next })); await load(); close(); toast('Your password is changed. You are signed out everywhere else.'); }
    catch (x) { setError(x.message); if (x.code === 'WRONG_PASSWORD') setCurrent(''); }
    return setBusy(false);
  };
  return (
    <Card>
      <CardHead title="Password" sub="For this portal only, together with the one-time password">{open ? null : <Button kind="secondary" icon="lock-reset" onClick={() => setOpen(true)}>Change</Button>}</CardHead>
      {open ? (
        <form onSubmit={save} className="stack" noValidate>
          {error ? <Notice tone="critical" role="alert" title={error} /> : null}
          <PasswordField label="Current password" value={current} onChange={v => { setCurrent(v); setError(null); }} autoComplete="current-password" autoFocus />
          <OwnPassword value={pair} onChange={setPair} />
          <div className="form-end"><Button kind="secondary" onClick={close} disabled={busy}>Cancel</Button><Button type="submit" icon="check" busy={busy}>Change password</Button></div>
        </form>
      ) : null}
    </Card>
  );
}

export default function Account() {
  const { admin, until, signOut } = useSession(), groups = useLoad(() => get('/permissions'), []);
  return (
    <>
      <PageHead title="My account" sub={person(admin)}>
        {admin.role === 'supreme' ? <Badge tone="primary" icon="verified-user">Supreme Admin</Badge> : <Badge tone="neutral">Sub-Admin</Badge>}
        <Button kind="secondary" icon="logout" onClick={signOut}>Sign out</Button>
      </PageHead>
      <div className="stack is-large">
        <div className="cards-2"><Details /><div className="stack is-large"><Password /><Card><CardHead title="This session" /><Facts items={[['Ends at', dateTime(new Date(until).toISOString())], ['Afterwards', 'Sign in again with number, code and password']]} /></Card></div></div>
        <Card>
          <CardHead title="My permissions" sub={admin.role === 'supreme' ? 'The Supreme Admin holds every permission' : 'Only another administrator can change them'} />
          {groups.error ? <ErrorBox error={groups.error} onRetry={groups.reload} /> : !groups.data ? <Loading /> : <PermissionPicker groups={groups.data.groups} value={admin.permissions} readOnly />}
        </Card>
      </div>
    </>
  );
}
