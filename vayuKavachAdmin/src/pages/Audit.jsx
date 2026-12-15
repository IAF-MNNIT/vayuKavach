// The activity log: what administrators did in this portal. It can only be read; the server seals every entry, and
// "Check the log" proves that none was changed, removed or added behind its back.
import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Badge, Button, Empty, ErrorBox, ExportButton, Facts, Loading, Modal, Notice, PageHead, Pager, Search, SelectField, TextField } from '../components/ui.jsx';
import { get } from '../lib/api.js';
import { dateTime, dayStart, exactTime, mobile, num, today, withMobiles } from '../lib/format.js';
import { useLoad, useSettled } from '../lib/load.js';
import { usePageState } from '../lib/router.jsx';
import { useSession } from '../lib/session.jsx';

const OUTCOME = { success: ['Done', 'positive', 'check'], denied: ['Refused', 'warning', 'block'], failed: ['Failed', 'critical', 'error-outline'] };
export const OutcomeBadge = ({ value }) => { const [label, tone, icon] = OUTCOME[value] || [value, 'neutral']; return <Badge tone={tone} icon={icon}>{label}</Badge>; };
const ACTION_ICON = { auth: 'login', access: 'block', admin: 'admin-panel-settings', user: 'person', stats: 'insights', record: 'assignment', audit: 'history', settings: 'settings', supreme: 'verified-user' };
const who = a => a.name || 'Unnamed';
// what an entry is about, unless that is the administrator's own account
function about(e) {
  const t = e.target, own = t && t.id && (t.id === e.actor.adminId || t.id === e.actor.userId);
  return !t || own ? null : withMobiles(t.label || t.id || t.type);
}

// ---------- details of an entry in words ----------
const LABEL = {
  reason: 'Reason', triesLeft: 'Tries left', minutes: 'Locked for (minutes)', note: 'Note', permissions: 'Permissions', reappointed: 'Was an administrator before', added: 'Given', removed: 'Taken away', now: 'Permissions now', unit: 'Unit', command: 'Command',
  own: 'Own account', via: 'Through', from: 'Before', to: 'After', format: 'Format', filters: 'Filters', route: 'Request', intact: 'Log intact', entries: 'Entries', problem: 'Problem',
};
const FIELD = { name: 'Name', rank: 'Rank', serviceNo: 'Service number', unit: 'Unit', command: 'Command', selfRegistration: 'Self-registration', pollingIntervalSeconds: 'Seconds between checks for new data' };
function text(v) {
  if (v === null || v === undefined || v === '') return '–';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.map(text).join(', ') : 'None';
  if (typeof v === 'object') { const set = Object.entries(v).filter(([, x]) => x !== null && x !== undefined && x !== '' && x !== 'all' && x !== 0); return set.length ? set.map(([k, x]) => `${FIELD[k] || k}: ${text(x)}`).join(', ') : 'None'; }
  return withMobiles(v);
}
// the names of permissions, asked for once
let names = null;
const permissionNames = () => names || (names = get('/permissions').then(r => new Map(r.groups.flatMap(g => g.permissions.map(p => [p.id, p.label]))), () => { names = null; return new Map(); }));
const NAMED = ['permissions', 'added', 'removed', 'now'];
function Details({ meta }) {
  const [label, setLabel] = useState(new Map()), named = NAMED.some(k => meta && meta[k]);
  useEffect(() => { if (named) permissionNames().then(setLabel); }, [named]);
  const { changes, ...rest } = Object.fromEntries(Object.entries(meta || {}).map(([k, v]) => [k, NAMED.includes(k) && Array.isArray(v) ? v.map(x => label.get(x) || x) : v]));
  const items = (Array.isArray(changes) ? changes.map(c => [FIELD[c.field || c.setting] || c.field || c.setting, <span key="c">{text(c.from)} <Icon name="chevron-right" size={16} label="changed to" /> {text(c.to)}</span>]) : [])
    .concat(Object.entries(rest).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [LABEL[k] || k, text(v)]));
  return items.length ? <Facts items={items} /> : <p className="muted">No further details.</p>;
}
export function EntryDialog({ entry: e, onClose }) {
  return (
    <Modal title={e.label} onClose={onClose} closeOutside wide>
      <div className="stack">
        <Facts items={[
          ['Outcome', <OutcomeBadge key="o" value={e.outcome} />], ['Time', exactTime(e.at)], ['Administrator', who(e.actor)], e.actor.mobile ? ['Mobile number', mobile(e.actor.mobile)] : null,
          ['Role', { supreme: 'Supreme Admin', sub: 'Sub-Admin', system: 'Server command' }[e.actor.role] || e.actor.role], e.target ? ['Concerns', about(e) || 'Own account'] : null, e.target && e.target.id && e.target.id !== e.target.label ? ['ID', <code key="t">{e.target.id}</code>] : null,
        ]} />
        <h3>Details</h3><Details meta={e.meta} />
        <h3>Origin</h3><Facts items={[['Entry', `No. ${num(e.seq)}`], ['Entry ID', <code key="i">{e.id}</code>], ['Address', e.ip || '–'], ['Browser', e.userAgent || '–']]} />
      </div>
    </Modal>
  );
}

// also used on the dashboard
export function ActivityList({ items, busy }) {
  const [open, setOpen] = useState(null);
  return (
    <>
      <ul className={`activity ${busy ? 'is-busy' : ''}`}>
        {items.map(e => (
          <li key={e.id}>
            <button type="button" onClick={() => setOpen(e)}>
              <span className="activity-icon"><Icon name={ACTION_ICON[e.action.split('.')[0]] || 'history'} size={20} /></span>
              <span className="activity-text"><strong>{e.label}</strong><span>{[who(e.actor), about(e)].filter(Boolean).join(' · ')}</span></span>
              {e.outcome === 'success' ? null : <OutcomeBadge value={e.outcome} />}
              <time dateTime={e.at}>{dateTime(e.at)}</time>
            </button>
          </li>
        ))}
      </ul>
      {open ? <EntryDialog entry={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

export default function Audit() {
  const { can } = useSession();
  const [f, setF] = usePageState({ search: '', action: '', outcome: '', from: '', to: '', page: 1 });
  const search = useSettled(f.search.trim()), filter = { search, action: f.action, outcome: f.outcome, from: dayStart(f.from), to: dayStart(f.to, 1) };
  const { data, error, loading, reload } = useLoad(() => get('/audit', { ...filter, page: f.page, pageSize: 50 }), [search, f.action, f.outcome, f.from, f.to, f.page]);
  const [check, setCheck] = useState({ busy: false, result: null, error: null });
  const set = k => v => setF({ [k]: v, page: 1 });
  const verify = async () => {
    setCheck({ busy: true, result: null, error: null });
    try { setCheck({ busy: false, result: await get('/audit/verify'), error: null }); } catch (e) { setCheck({ busy: false, result: null, error: e }); }
  };
  const r = check.result, filtered = !!(search || f.action || f.outcome || f.from || f.to);
  return (
    <>
      <PageHead title="Activity log" sub="Everything administrators did in this portal. Entries cannot be changed or deleted.">
        <Button kind="secondary" icon="refresh" busy={loading} onClick={reload}>Refresh</Button>
        <Button kind="secondary" icon="verified-user" busy={check.busy} onClick={verify}>Check the log</Button>
        {can('audit.export') ? <ExportButton path="/audit/export" params={filter} /> : null}
      </PageHead>
      {check.error ? <ErrorBox error={check.error} onRetry={verify} /> : null}
      {r ? (r.ok
        ? <Notice tone="positive" role="status" title="The log is intact.">{num(r.entries)} entries were checked. None was changed, removed or added from outside.{r.otherKey ? ` ${num(r.otherKey)} of them were sealed with a former key (AUDIT_SECRET), so only their order could be checked.` : ''}</Notice>
        : <Notice tone="critical" role="alert" title={`The log was tampered with: ${r.problem.what}.`}>The first problem is at entry {num(r.problem.seq)}. Entries before it are intact. Inform the person responsible for the server.</Notice>) : null}
      <div className="filters">
        <Search label="Search the activity log" placeholder="Administrator, number, user, ID" value={f.search} onChange={set('search')} />
        <SelectField label="Action" value={f.action} onChange={set('action')} options={[{ value: '', label: 'All actions' }].concat(data ? Object.entries(data.actions).map(([value, label]) => ({ value, label })) : f.action ? [{ value: f.action, label: f.action }] : [])} />
        <SelectField label="Outcome" value={f.outcome} onChange={set('outcome')} options={[{ value: '', label: 'All' }].concat(Object.entries(OUTCOME).map(([value, [label]]) => ({ value, label })))} />
        <TextField label="From" type="date" value={f.from} max={f.to || today()} onChange={set('from')} />
        <TextField label="To" type="date" value={f.to} min={f.from || undefined} max={today()} onChange={set('to')} />
      </div>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {!data ? (error ? null : <Loading rows={6} />) : !data.items.length ? <Empty icon="history" title={filtered ? 'No entry matches these filters.' : 'No activity yet.'} /> : (
        <>
          <section className="card is-flush"><ActivityList items={data.items} busy={loading} /></section>
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} what={data.total === 1 ? 'entry' : 'entries'} onPage={page => setF({ page })} />
        </>
      )}
    </>
  );
}
