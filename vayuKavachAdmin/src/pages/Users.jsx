// The people who use the app: list, details, and what an administrator with the permission can do with an account.
import { useEffect, useState } from 'react';
import { cleanProfile, mobileInput, mobileProblem, profileProblems, COMMANDS } from '@app/store/authCore';
import { Badge, Button, Card, CardHead, Confirm, Empty, ErrorBox, ExportButton, Facts, Loading, MobileField, Modal, Notice, PageHead, Pager, Search, SelectField, Table, TextArea, TextField, useToast } from '../components/ui.jsx';
import { del, get, patch, post } from '../lib/api.js';
import { command, dateTime, day, mobile, person } from '../lib/format.js';
import { useLoad, useSettled } from '../lib/load.js';
import { Link, navigate, usePageState } from '../lib/router.jsx';
import { useSession } from '../lib/session.jsx';

const VIA = { app: 'Registered in the app', admin: 'Added by an administrator', legacy: 'Taken over from version 1 (e-mail sign-in)', supreme: 'Set up from the server settings' };
export function UserStatus({ u }) {
  if (u.status === 'removed') return <Badge tone="neutral" icon="delete">Removed</Badge>;
  if (u.status === 'inactive') return <Badge tone="warning" icon="block">Deactivated</Badge>;
  if (!u.mobile) return <Badge tone="info" icon="phone-android">No number</Badge>;
  return <Badge tone="positive" icon="check">Active</Badge>;
}

// ---------- personal details and number, for adding and for editing ----------
const BLANK = { name: '', rank: '', serviceNo: '', unit: '', command: '' };
function UserForm({ user, onClose, onSaved }) {
  const { admin } = useSession();
  const [p, setP] = useState(() => (user ? Object.fromEntries(Object.keys(BLANK).map(k => [k, user[k] || ''])) : BLANK));
  const [number, setNumber] = useState(user && user.mobile ? mobileInput(user.mobile) : '');
  const [shown, setShown] = useState({}), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const fixed = !!user && user.adminRole === 'supreme'; // this number comes from the server settings
  const set = k => v => { setP({ ...p, [k]: v }); setShown({ ...shown, [k]: undefined }); };
  const save = async e => {
    e.preventDefault();
    const problems = profileProblems(p);
    // an account from version 1 can stay without a number until it is known
    if (number || !user || user.mobile) { const m = mobileProblem(number); if (m) problems.mobile = m; }
    setShown(problems); setError(null);
    if (Object.keys(problems).length) return;
    const body = cleanProfile(p); if (number && !fixed) body.mobile = number;
    setBusy(true);
    try { onSaved(user ? await patch('/users/' + user.id, body) : await post('/users', body)); onClose(); }
    catch (x) { setError(x); setBusy(false); }
  };
  const moved = user && user.mobile && number !== mobileInput(user.mobile);
  return (
    <Modal title={user ? 'Edit user' : 'Add a user'} onClose={onClose} busy={busy}>
      <form onSubmit={save} noValidate>
        <div className="stack">
          {!user ? <Notice>The person can sign in to the app with this number straight away. A one-time password proves that the phone is theirs.</Notice> : null}
          {error ? <Notice tone="critical" role="alert" title={error.message} /> : null}
          <MobileField value={number} onChange={v => { setNumber(mobileInput(v)); setShown({ ...shown, mobile: undefined }); }} error={shown.mobile} disabled={fixed} hint={fixed ? 'Set on the server (SUPREME_ADMIN_MOBILE_NUMBER).' : undefined} autoFocus={!user} />
          {moved && mobileProblem(number) === null ? <Notice tone="warning">With a new number the person is signed out and must confirm it with a one-time password.</Notice> : null}
          <div className="grid-2">
            <TextField label="Name" value={p.name} onChange={set('name')} error={shown.name} maxLength={80} autoComplete="off" />
            <TextField label="Rank" value={p.rank} onChange={set('rank')} error={shown.rank} maxLength={40} autoComplete="off" />
            <TextField label="Service number" value={p.serviceNo} onChange={set('serviceNo')} error={shown.serviceNo} maxLength={20} autoComplete="off" spellCheck="false" />
            <TextField label="Unit" value={p.unit} onChange={set('unit')} error={shown.unit} maxLength={80} autoComplete="off" />
          </div>
          <SelectField label="Command" value={p.command} onChange={set('command')} error={shown.command} options={[{ value: '', label: 'Choose…' }].concat(COMMANDS.map(c => ({ value: c, label: command(c) })))} />
          {user && user.adminRole && admin.role === 'supreme' ? <Notice>This person is also an administrator: the portal shows the same name and number.</Notice> : null}
        </div>
        <footer><Button kind="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" icon="check" busy={busy}>{user ? 'Save' : 'Add user'}</Button></footer>
      </form>
    </Modal>
  );
}

// ---------- list ----------
const STATUS = [{ value: '', label: 'All accounts' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Deactivated' }, { value: 'nomobile', label: 'Without a number' }, { value: 'removed', label: 'Removed' }];
const SORT = [{ value: 'name', label: 'By name' }, { value: 'newest', label: 'Newest first' }, { value: 'unit', label: 'By unit' }, { value: 'lastLogin', label: 'Last sign-in' }];
export function UserList() {
  const { can } = useSession(), toast = useToast();
  const [f, setF] = usePageState({ search: '', status: '', command: '', sort: 'name', page: 1 });
  const [adding, setAdding] = useState(false);
  const search = useSettled(f.search.trim()), filter = { search, status: f.status, command: f.command, sort: f.sort };
  const { data, error, loading, reload } = useLoad(() => get('/users', { ...filter, page: f.page, pageSize: 25 }), [search, f.status, f.command, f.sort, f.page]);
  const set = k => v => setF({ [k]: v, page: 1 });
  useEffect(() => { if (data && !data.items.length && data.total && f.page > 1) setF({ page: 1 }); }, [data, f.page, setF]);
  const open = u => navigate('/users/' + u.id), filtered = !!(search || f.status || f.command);
  return (
    <>
      <PageHead title="Users" sub="Everyone registered in the Vayu Kavach app">
        <Button kind="secondary" icon="refresh" busy={loading} onClick={reload}>Refresh</Button>
        {can('users.export') ? <ExportButton path="/users/export" params={filter} /> : null}
        {can('users.create') ? <Button icon="person-add" onClick={() => setAdding(true)}>Add user</Button> : null}
      </PageHead>
      <div className="filters">
        <Search label="Search users" placeholder="Name, number, service number, unit" value={f.search} onChange={set('search')} />
        <SelectField label="Status" value={f.status} onChange={set('status')} options={STATUS} />
        <SelectField label="Command" value={f.command} onChange={set('command')} options={[{ value: '', label: 'All commands' }].concat(COMMANDS.map(c => ({ value: c, label: command(c) })))} />
        <SelectField label="Order" value={f.sort} onChange={set('sort')} options={SORT} />
      </div>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {!data ? (error ? null : <Loading rows={6} />) : !data.items.length ? <Empty icon="group" title={filtered ? 'No user matches these filters.' : 'Nobody has registered yet.'}>{filtered ? null : 'People appear here after their first sign-in to the app.'}</Empty> : (
        <>
          <Table caption="Users" busy={loading} rows={data.items} onRow={open} columns={[
            { key: 'name', label: 'Name', strong: true, render: u => <><Link to={'/users/' + u.id}>{person(u)}</Link><small>{u.serviceNo || 'No service number'}</small></> },
            { key: 'mobile', label: 'Mobile number', render: u => <span className="nowrap">{u.mobile ? mobile(u.mobile) : '–'}</span> },
            { key: 'unit', label: 'Unit', render: u => <>{u.unit || '–'}<small>{u.command || ''}</small></> },
            { key: 'status', label: 'Status', render: u => <UserStatus u={u} /> },
            { key: 'last', label: 'Last sign-in', render: u => <span className="nowrap">{u.lastLoginOn ? day(u.lastLoginOn) : 'Never'}</span> },
          ]} />
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} what={data.total === 1 ? 'user' : 'users'} onPage={page => setF({ page })} />
        </>
      )}
      {adding ? <UserForm onClose={() => setAdding(false)} onSaved={u => { toast(`${person(u)} was added`); navigate('/users/' + u.id); }} /> : null}
    </>
  );
}

// ---------- one user ----------
export function UserPage({ id }) {
  const { can, admin } = useSession(), toast = useToast();
  const { data: u, error, reload, setData } = useLoad(() => get('/users/' + encodeURIComponent(id)), [id]);
  const [dialog, setDialog] = useState(null), [reason, setReason] = useState('');
  const back = { to: '/users', label: 'Users' };
  if (!u) return <><PageHead title="User" back={back} />{error ? <ErrorBox error={error} onRetry={reload} /> : <Loading rows={4} />}</>;
  const gone = u.status === 'removed', isAdmin = !!u.adminRole, mayEdit = can('users.edit') && !gone && (!isAdmin || admin.role === 'supreme');
  const ask = name => { setReason(''); setDialog(name); }, close = () => setDialog(null);
  const why = <TextArea label="Reason (optional)" hint="Kept with the account and in the activity log." value={reason} onChange={setReason} maxLength={200} />;
  return (
    <>
      <PageHead title={person(u)} tab="User" sub={u.mobile ? mobile(u.mobile) : u.formerMobile ? `Former number: ${mobile(u.formerMobile)}` : 'No mobile number'} back={back}>
        <UserStatus u={u} />
        {mayEdit ? <Button kind="secondary" icon="edit" onClick={() => ask('edit')}>Edit</Button> : null}
      </PageHead>
      <div className="stack is-large">
        {!u.mobile && !gone ? <Notice tone="warning" title="This account has no mobile number yet.">It was made with the e-mail sign-in of version 1. The person can sign in as soon as the number is entered here{can('users.edit') ? '' : ' by an administrator who may edit users'}.</Notice> : null}
        <div className="cards-2">
          <Card><CardHead title="Personal details" /><Facts items={[['Name', u.name], ['Rank', u.rank], ['Service number', u.serviceNo], ['Unit', u.unit], ['Command', command(u.command)], ['Mobile number', u.mobile ? mobile(u.mobile) : null]]} /></Card>
          <Card><CardHead title="Account" /><Facts items={[
            ['Status', <UserStatus key="s" u={u} />], u.statusReason ? ['Reason', u.statusReason] : null, u.statusChangedAt ? ['Changed', dateTime(u.statusChangedAt)] : null,
            ['Number confirmed', u.mobileVerified ? 'Yes, by one-time password' : 'Not yet'], ['Last sign-in', u.lastLoginOn ? day(u.lastLoginOn) : 'Never'],
            ['Registered', `${dateTime(u.createdAt)}`], ['How', VIA[u.registeredVia] || u.registeredVia], u.formerEmail ? ['Former e-mail address', u.formerEmail] : null,
            isAdmin ? ['Administrator', u.adminRole === 'supreme' ? 'Supreme Admin' : 'Sub-Admin'] : null, ['User ID', <code key="i">{u.id}</code>],
          ]} /></Card>
        </div>
        <p className="muted">Surveys and reports are not linked to accounts, so this page cannot show who answered what.</p>
        {!gone && (can('users.status') || can('users.remove')) ? (
          <Card>
            <CardHead title="Access to the app" />
            {isAdmin ? <Notice>This person is an administrator. The account can be deactivated or removed only after the administrator role has been taken away.</Notice> : (
              <div className="choices">
                {can('users.status') ? (u.status === 'active'
                  ? <div><div><strong>Deactivate</strong><p>The person is signed out and cannot sign in again until the account is activated. This is the way to keep somebody out.</p></div><Button kind="secondary" icon="block" onClick={() => ask('off')}>Deactivate</Button></div>
                  : <div><div><strong>Activate</strong><p>The person can sign in to the app again.</p></div><Button icon="check-circle" onClick={() => ask('on')}>Activate</Button></div>) : null}
                {can('users.remove') ? <div><div><strong>Remove</strong><p>For people who have left. Their number becomes free, and with self-registration on they could register again.</p></div><Button kind="danger-quiet" icon="delete" onClick={() => ask('remove')}>Remove</Button></div> : null}
              </div>
            )}
          </Card>
        ) : null}
      </div>
      {dialog === 'edit' ? <UserForm user={u} onClose={close} onSaved={x => { setData(x); toast('Saved'); }} /> : null}
      {dialog === 'off' ? <Confirm title={`Deactivate ${person(u)}?`} action="Deactivate" icon="block" danger onClose={close} onConfirm={async () => { setData(await post(`/users/${u.id}/deactivate`, { reason })); toast('The account is deactivated'); }}><p>The person is signed out at once. Entries they have not uploaded yet stay on their phone.</p>{why}</Confirm> : null}
      {dialog === 'on' ? <Confirm title={`Activate ${person(u)}?`} action="Activate" icon="check-circle" onClose={close} onConfirm={async () => { setData(await post(`/users/${u.id}/activate`)); toast('The account is active'); }}><p>The person can sign in again with {u.mobile ? mobile(u.mobile) : 'their mobile number, once it is entered'}.</p></Confirm> : null}
      {dialog === 'remove' ? (
        <Confirm title={`Remove ${person(u)}?`} action="Remove this user" icon="delete" danger onClose={close} onConfirm={async () => { await del('/users/' + u.id, { reason }); toast('The user was removed'); await reload(); }}>
          <p>This cannot be undone here. The person is signed out, and <strong>{mobile(u.mobile)}</strong> can be registered again. To keep somebody out, deactivate the account instead.</p>
          <p>The account stays in the records as removed, because the activity log refers to it. Surveys and reports are not affected.</p>
          {why}
        </Confirm>
      ) : null}
    </>
  );
}
