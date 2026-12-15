// Single surveys and reports of Road Safety and Inadvertent Firing. Mental-health responses are not here: the server has
// no way to show or export them, for anybody. Records do not say which account they came from, and reporters' service
// numbers are never sent to the portal.
import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Badge, Button, Empty, ErrorBox, ExportButton, Facts, Loading, Modal, Notice, PageHead, Pager, Search, Table, TextField } from '../components/ui.jsx';
import { get, photo } from '../lib/api.js';
import { dateTime, dayStart, num, today } from '../lib/format.js';
import { useLoad, useSettled } from '../lib/load.js';
import { Link, usePageState } from '../lib/router.jsx';
import { useSession } from '../lib/session.jsx';

const ALARMING = ['Critical', 'Serious injury', 'Fatal'];
const Severity = ({ value }) => (value ? <Badge tone={ALARMING.includes(value) ? 'critical' : 'neutral'} icon={ALARMING.includes(value) ? 'emergency' : undefined}>{value}</Badge> : '–');
// what the list shows; the dialog shows everything, in the order of the form
const MAIN = {
  surveys: [['rankGroup', 'Rank group'], ['command', 'Command'], ['q2', 'Vehicle'], ['q3', 'Age'], ['q18', 'Biggest reason for accidents']],
  accidents: [['location', 'Location'], ['severity', 'Severity'], ['vehicleType', 'Vehicle'], ['weather', 'Weather'], ['casualties', 'Casualties']],
  firingSurveys: [['rankCat', 'Rank'], ['service', 'Service'], ['role', 'Role'], ['weapon', 'Weapon']],
  firingReports: [['locationType', 'Location'], ['severity', 'Outcome'], ['weaponType', 'Weapon'], ['activity', 'Activity'], ['casualties', 'Casualties']],
};
const show = v => (Array.isArray(v) ? v.join('; ') : v === true ? 'Yes' : v === false ? 'No' : v === null || v === undefined || v === '' ? null : v);

function Photo({ name }) {
  const [url, setUrl] = useState(null), [error, setError] = useState(null);
  useEffect(() => {
    let made = null, gone = false;
    photo(name).then(u => { if (gone) URL.revokeObjectURL(u); else { made = u; setUrl(u); } }, e => { if (!gone) setError(e.message); });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [name]);
  if (error) return <Notice tone="warning" title="The photo cannot be shown.">{error}</Notice>;
  return url ? <img className="record-photo" src={url} alt="Sent with the report" /> : <Loading rows={1} />;
}
function RecordDialog({ r, kind, onClose }) {
  const times = [kind.timeField, 'reportedAt', 'timestamp'];
  return (
    <Modal title={kind.label.replace(/s$/, '')} onClose={onClose} closeOutside wide>
      <div className="stack">
        {r.photo ? <Photo name={r.photo} /> : null}
        <Facts items={kind.columns.map(c => [c.label, times.includes(c.key) ? dateTime(r[c.key]) : c.key === 'id' ? <code key="i">{r.id}</code> : c.key === 'severity' ? <Severity key="s" value={r.severity} /> : show(r[c.key])])} />
      </div>
    </Modal>
  );
}

function List({ kind }) {
  const { can } = useSession();
  const [f, setF] = usePageState({ search: '', from: '', to: '', page: 1 }), [open, setOpen] = useState(null);
  const search = useSettled(f.search.trim()), filter = { search, from: dayStart(f.from), to: dayStart(f.to, 1) };
  const { data, error, loading, reload } = useLoad(() => get('/records/' + kind.id, { ...filter, page: f.page, pageSize: 25 }), [kind.id, search, f.from, f.to, f.page]);
  const set = k => v => setF({ [k]: v, page: 1 }), isReport = kind.timeField === 'incidentAt', filtered = !!(search || f.from || f.to);
  const columns = [{ key: 'time', label: isReport ? 'Happened' : 'Answered', strong: true, render: r => <><button type="button" className="link nowrap" onClick={() => setOpen(r)}>{dateTime(r[kind.timeField])}</button>{r.photo ? <small><Icon name="photo" size={14} /> with photo</small> : null}</> }]
    .concat(MAIN[kind.id].map(([key, label]) => ({ key, label, render: r => (key === 'severity' ? <Severity value={r[key]} /> : typeof r[key] === 'number' ? num(r[key]) : show(r[key]) ?? '–') })))
    .concat(isReport ? [{ key: 'who', label: 'Reported by', render: r => (r.anonymous ? <span className="muted">Anonymous</span> : r.witnessName || '–') }] : []);
  return (
    <>
      <div className="filters">
        <Search label={`Search ${kind.label.toLowerCase()}`} placeholder={isReport ? 'Place, description, outcome' : 'Comment, rank, ID'} value={f.search} onChange={set('search')} />
        <TextField label="From" type="date" value={f.from} max={f.to || today()} onChange={set('from')} />
        <TextField label="To" type="date" value={f.to} min={f.from || undefined} max={today()} onChange={set('to')} />
        <div className="filters-end">
          <Button kind="secondary" icon="refresh" busy={loading} onClick={reload}>Refresh</Button>
          {can('records.export') ? <ExportButton path={`/records/${kind.id}/export`} params={filter} /> : null}
        </div>
      </div>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {!data ? (error ? null : <Loading rows={6} />) : !data.items.length ? <Empty icon="assignment" title={filtered ? 'Nothing matches these filters.' : 'Nothing has been uploaded yet.'} /> : (
        <>
          <Table caption={kind.label} busy={loading} rows={data.items} columns={columns} onRow={setOpen} />
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} what={isReport ? (data.total === 1 ? 'report' : 'reports') : data.total === 1 ? 'survey' : 'surveys'} onPage={page => setF({ page })} />
        </>
      )}
      {open ? <RecordDialog r={open} kind={kind} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

export default function Records({ kind = 'surveys' }) {
  const { can } = useSession();
  const { data, error, reload } = useLoad(() => get('/records'), []);
  const k = data && data.kinds.find(x => x.id === kind);
  return (
    <>
      <PageHead title="Surveys and reports" sub="What people sent with the app, for Road Safety and Inadvertent Firing" />
      <Notice icon="verified-user">Mental-health responses are anonymous and are never shown one by one, to anybody.{can('stats.view') ? <> Their group results are under <Link to="/statistics/mental">Statistics</Link>.</> : null}</Notice>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading rows={5} /> : (
        <>
          <nav className="tabs" aria-label="Kinds of records">{data.kinds.map(x => <Link key={x.id} to={'/records/' + x.id} aria-current={x.id === kind ? 'page' : undefined}><Icon name={x.module === 'road' ? 'directions-car' : 'gps-fixed'} size={20} />{x.label}</Link>)}</nav>
          {k ? <List key={k.id} kind={k} /> : <Empty icon="search" title="There are no records at this address." />}
        </>
      )}
    </>
  );
}
