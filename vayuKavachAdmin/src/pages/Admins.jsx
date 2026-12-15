// The administrators of this portal: one Supreme Admin, set on the server, and any number of Sub-Admins with their own
// permissions each. What the signed-in administrator can do here follows the server's rules; the server checks them
// again for every request (backend-node/src/admin/permissions.js).
import { useState } from 'react';
import { mobileInput, mobileProblem } from '@app/store/authCore';
import Icon from '../components/Icon.jsx';
import { Badge, Button, Card, CardHead, Confirm, Empty, ErrorBox, Facts, Loading, MobileField, Notice, PageHead, Table, useToast } from '../components/ui.jsx';
import { AssignedPassword } from '../components/NewPassword.jsx';
import PermissionPicker from '../components/PermissionPicker.jsx';
import { del, get, post, put } from '../lib/api.js';
import { dateTime, mobile, person, plural } from '../lib/format.js';
import { useLoad } from '../lib/load.js';
import { Link, navigate } from '../lib/router.jsx';
import { useSession } from '../lib/session.jsx';

const ROLE = { supreme: 'Supreme Admin', sub: 'Sub-Admin' };
const RoleBadge = ({ a }) => (a.role === 'supreme' ? <Badge tone="primary" icon="verified-user">Supreme Admin</Badge> : <Badge tone="neutral">Sub-Admin</Badge>);
function AdminStatus({ a }) {
  if (a.status === 'inactive') return <Badge tone="warning" icon="block">Deactivated</Badge>;
  if (a.lockedUntil) return <Badge tone="critical" icon="lock">Locked</Badge>;
  if (!a.hasPassword) return <Badge tone="warning" icon="vpn-key">No password</Badge>;
  return <Badge tone="positive" icon="check">Active</Badge>;
}

// ---------- list ----------
export function AdminList() {
  const { can, admin } = useSession();
  const { data, error, loading, reload } = useLoad(() => get('/admins'), []);
  return (
    <>
      <PageHead title="Administrators" sub="Who can use this portal, and what each of them may do">
        <Button kind="secondary" icon="refresh" busy={loading} onClick={reload}>Refresh</Button>
        {can('admins.create') ? <Button icon="person-add" onClick={() => navigate('/admins/new')}>Create administrator</Button> : null}
      </PageHead>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {!data ? (error ? null : <Loading rows={4} />) : (
        <Table caption="Administrators" busy={loading} rows={data.items} onRow={a => navigate('/admins/' + a.id)} columns={[
          { key: 'name', label: 'Name', strong: true, render: a => <><Link to={'/admins/' + a.id}>{person(a)}</Link><small>{a.id === admin.id ? 'You' : a.unit || ''}</small></> },
          { key: 'mobile', label: 'Mobile number', render: a => <span className="nowrap">{a.mobile ? mobile(a.mobile) : '–'}</span> },
          { key: 'role', label: 'Role', render: a => <RoleBadge a={a} /> },
          { key: 'permissions', label: 'Permissions', render: a => (a.role === 'supreme' ? 'All' : a.permissions.length ? plural(a.permissions.length, 'permission') : 'None') },
          { key: 'status', label: 'Status', render: a => <AdminStatus a={a} /> },
          { key: 'last', label: 'Last sign-in', render: a => <span className="nowrap">{a.lastLoginAt ? dateTime(a.lastLoginAt) : 'Never'}</span> },
        ]} />
      )}
    </>
  );
}

// ---------- create ----------
export function AdminNew() {
  const { admin } = useSession(), toast = useToast();
  const groups = useLoad(() => get('/permissions'), []);
  const [number, setNumber] = useState(''), [who, setWho] = useState(null), [password, setPassword] = useState(''), [permissions, setPermissions] = useState([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const attempt = async fn => { setBusy(true); setError(null); try { await fn(); } catch (e) { setError(e.message); } setBusy(false); };
  const lookUp = e => { e.preventDefault(); const p = mobileProblem(number); if (p) setError(p); else attempt(async () => setWho(await post('/admins/lookup', { mobile: number }))); };
  const create = () => attempt(async () => {
    const a = await post('/admins', { mobile: who.mobile, password, permissions });
    toast(`${person(a)} is now an administrator`); navigate('/admins/' + a.id, { replace: true });
  });
  const problem = error ? <Notice tone="critical" role="alert" title={error} /> : null;
  return (
    <>
      <PageHead title="Create administrator" sub="A registered user gets access to this portal, with the permissions you choose" back={{ to: '/admins', label: 'Administrators' }} />
      <div className="stack is-large is-narrow">
        <Card>
          <CardHead title="1. The person" sub="They must already be registered as a user of the app" />
          {!who ? (
            <form onSubmit={lookUp} className="stack" noValidate>
              <div className="inline-form"><MobileField value={number} onChange={v => { setNumber(mobileInput(v)); setError(null); }} autoFocus /><Button type="submit" icon="search" busy={busy}>Find</Button></div>
              {problem}
            </form>
          ) : (
            <div className="found"><Icon name="account-circle" size={40} /><div><strong>{person(who)}</strong><span>{mobile(who.mobile)} · {who.unit || 'no unit'} · {who.serviceNo || 'no service number'}</span></div><Button kind="quiet" onClick={() => { setWho(null); setError(null); }} disabled={busy}>Someone else</Button></div>
          )}
        </Card>
        {who ? (
          <>
            <Card><CardHead title="2. Initial password" sub="Needed at every sign-in, together with the one-time password" /><AssignedPassword value={password} onChange={setPassword} name={person(who)} /></Card>
            <Card>
              <CardHead title="3. Permissions" sub={admin.role === 'supreme' ? 'They can be changed at any time' : 'You can give only what you hold yourself'} />
              {groups.error ? <ErrorBox error={groups.error} onRetry={groups.reload} /> : !groups.data ? <Loading /> : <PermissionPicker groups={groups.data.groups} value={permissions} onChange={setPermissions} />}
            </Card>
            {permissions.length ? null : <Notice tone="warning">Without any permission this person can sign in but sees only their own account.</Notice>}
            {problem}
            <div className="form-end"><Button kind="secondary" onClick={() => navigate('/admins')} disabled={busy}>Cancel</Button><Button icon="person-add" busy={busy} disabled={password.length < 12} onClick={create}>Create administrator</Button></div>
          </>
        ) : null}
      </div>
    </>
  );
}

// ---------- one administrator ----------
export function AdminPage({ id }) {
  const { can, admin: me, load } = useSession(), toast = useToast();
  const { data: a, error, reload, setData } = useLoad(() => get('/admins/' + encodeURIComponent(id)), [id]);
  const groups = useLoad(() => get('/permissions'), []);
  const [draft, setDraft] = useState(null), [dialog, setDialog] = useState(null), [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false), [problem, setProblem] = useState(null);
  const back = { to: '/admins', label: 'Administrators' };
  if (!a) return <><PageHead title="Administrator" back={back} />{error ? <ErrorBox error={error} onRetry={reload} /> : <Loading rows={4} />}</>;

  // the server's rules, to explain them before a button is pressed rather than after
  const missing = me.role === 'supreme' ? [] : a.permissions.filter(p => !me.permissions.includes(p));
  const why = a.id === me.id ? 'This is your own account. Your permissions and status can only be changed by another administrator.'
    : a.role === 'supreme' ? 'The Supreme Admin holds every permission and can only be changed on the server itself.'
      : missing.length ? 'This administrator has permissions that you do not have, so you cannot change this account.' : null;
  const mayPermit = !why && can('admins.permissions'), held = draft || a.permissions, dirty = !!draft && draft.join() !== a.permissions.join();
  const close = () => setDialog(null);
  const savePermissions = async () => {
    setSaving(true); setProblem(null);
    try { setData(await put(`/admins/${a.id}/permissions`, { permissions: draft })); setDraft(null); toast('Permissions saved. They apply at once.'); load(); }
    catch (e) { setProblem(e.message); }
    setSaving(false);
  };
  return (
    <>
      <PageHead title={person(a)} tab="Administrator" sub={a.mobile ? mobile(a.mobile) : 'No mobile number'} back={back}><RoleBadge a={a} /><AdminStatus a={a} /></PageHead>
      <div className="stack is-large">
        {why ? <Notice>{why}</Notice> : null}
        <div className="cards-2">
          <Card>
            <CardHead title="Account" />
            <Facts items={[
              ['Role', ROLE[a.role]], ['Status', <AdminStatus key="s" a={a} />], a.lockedUntil ? ['Locked until', `${dateTime(a.lockedUntil)} (too many wrong passwords)`] : null, ['Unit', a.unit],
              ['Last sign-in', a.lastLoginAt ? dateTime(a.lastLoginAt) : 'Never'], ['Password', !a.hasPassword ? 'None yet' : a.mustChangePassword ? 'Assigned, must be changed at the next sign-in' : 'Chosen by the administrator'],
              ['Since', dateTime(a.createdAt)], ['Created by', a.createdBy ? a.createdBy.name || a.createdBy.id : 'Server settings'], ['Administrator ID', <code key="i">{a.id}</code>],
            ]} />
            {can('users.view') ? <Link className="more-link" to={'/users/' + a.userId}>Open the user account<Icon name="chevron-right" size={18} /></Link> : null}
          </Card>
          {!why && (can('admins.password') || can('admins.status') || can('admins.remove')) ? (
            <Card>
              <CardHead title="Access to this portal" />
              <div className="choices">
                {can('admins.password') ? <div><div><strong>New password</strong><p>For a forgotten password. The administrator is signed out and must choose an own one at the next sign-in.</p></div><Button kind="secondary" icon="lock-reset" onClick={() => { setPassword(''); setDialog('password'); }}>Set password</Button></div> : null}
                {can('admins.status') ? (a.status === 'active'
                  ? <div><div><strong>Deactivate</strong><p>Signed out at once and no access until activated again. Permissions are kept.</p></div><Button kind="secondary" icon="block" onClick={() => setDialog('off')}>Deactivate</Button></div>
                  : <div><div><strong>Activate</strong><p>Can sign in again with the same password and permissions.</p></div><Button icon="check-circle" onClick={() => setDialog('on')}>Activate</Button></div>) : null}
                {can('admins.remove') ? <div><div><strong>Remove</strong><p>Takes the administrator role away. The person stays a user of the app.</p></div><Button kind="danger-quiet" icon="delete" onClick={() => setDialog('remove')}>Remove</Button></div> : null}
              </div>
            </Card>
          ) : null}
        </div>
        <Card>
          <CardHead title="Permissions" sub={a.role === 'supreme' ? 'All of them, always' : mayPermit ? 'Changes apply as soon as they are saved' : undefined} />
          {groups.error ? <ErrorBox error={groups.error} onRetry={groups.reload} /> : !groups.data ? <Loading /> : <PermissionPicker groups={groups.data.groups} value={held} onChange={setDraft} readOnly={!mayPermit} />}
          {problem ? <Notice tone="critical" role="alert" title={problem} /> : null}
          {dirty ? <div className="save-bar"><span>Not saved yet</span><Button kind="secondary" onClick={() => { setDraft(null); setProblem(null); }} disabled={saving}>Discard</Button><Button icon="check" busy={saving} onClick={savePermissions}>Save permissions</Button></div> : null}
        </Card>
        {!a.permissions.length && a.role !== 'supreme' && !mayPermit ? <Empty icon="lock" title="This administrator has no permissions." /> : null}
      </div>
      {dialog === 'password' ? <Confirm title={`New password for ${person(a)}`} action="Set password" icon="lock-reset" disabled={password.length < 12} onClose={close} onConfirm={async () => { setData(await post(`/admins/${a.id}/password`, { password })); toast('The new password is set'); }}><AssignedPassword value={password} onChange={setPassword} name={person(a)} /></Confirm> : null}
      {dialog === 'off' ? <Confirm title={`Deactivate ${person(a)}?`} action="Deactivate" icon="block" danger onClose={close} onConfirm={async () => { setData(await post(`/admins/${a.id}/deactivate`)); toast('The administrator is deactivated'); }}><p>The administrator is signed out of the portal at once. The app account is not affected.</p></Confirm> : null}
      {dialog === 'on' ? <Confirm title={`Activate ${person(a)}?`} action="Activate" icon="check-circle" onClose={close} onConfirm={async () => { setData(await post(`/admins/${a.id}/activate`)); toast('The administrator is active'); }}><p>{person(a)} gets access to the portal again, with {plural(a.permissions.length, 'permission')}.</p></Confirm> : null}
      {dialog === 'remove' ? <Confirm title={`Remove ${person(a)}?`} action="Remove this administrator" icon="delete" danger onClose={close} onConfirm={async () => { await del('/admins/' + a.id); toast('The administrator was removed'); navigate('/admins', { replace: true }); }}><p>All permissions and the password are deleted, and the administrator is signed out at once. The activity log keeps what this administrator did.</p><p>The person stays a user of the app and can be made an administrator again later.</p></Confirm> : null}
    </>
  );
}
