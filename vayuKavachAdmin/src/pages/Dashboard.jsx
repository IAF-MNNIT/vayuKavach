// The first page: people, the three modules and the latest activity. The server sends only the parts the administrator
// may see, and every figure is counted or computed for this request.
import { present } from '@app/display';
import { plainInsights } from '@app/plain';
import Icon from '../components/Icon.jsx';
import { Badge, Button, Card, CardHead, Empty, ErrorBox, Loading, PageHead, Stat } from '../components/ui.jsx';
import { Columns, MODULE_COLOR } from '../components/charts.jsx';
import { ActivityList } from './Audit.jsx';
import { TrendBadges, monthNames } from './Statistics.jsx';
import { get } from '../lib/api.js';
import { dateTime, person, plural, time } from '../lib/format.js';
import { useLoad, usePolling } from '../lib/load.js';
import { Link } from '../lib/router.jsx';
import { useSession } from '../lib/session.jsx';

const ICON = { road: 'directions-car', mental: 'psychology', firing: 'gps-fixed' };

function Module({ m }) {
  const top = m.insights ? plainInsights(present({ insights: m.insights }, m.id).insights.top).filter(i => !/-s-empty$|^[as]-empty$/.test(i.id))[0] : null;
  return (
    <Card className="module">
      <div className="module-head"><span className={`module-icon is-${m.id}`}><Icon name={ICON[m.id]} size={24} /></span><h3>{m.title}</h3></div>
      <div className="module-counts">
        <div><strong>{m.surveys}</strong><span>survey {m.surveys === 1 ? 'response' : 'responses'}</span></div>
        {m.reports !== null ? <div><strong>{m.reports}</strong><span>{m.reports === 1 ? 'report' : 'reports'}</span></div> : null}
      </div>
      {m.engineUnavailable ? <p className="muted">The statistics engine is not available, so there are no findings right now.</p> : null}
      {m.publishBatch ? <p className="muted">{m.published} of {m.surveys} are in the figures. They are published after every {m.publishBatch} responses, so nobody can be identified.</p> : null}
      {m.trend ? <div><h4>Reports per month</h4><Columns values={m.trend.counts} labels={monthNames(m.trend.months)} names={monthNames(m.trend.months, true)} unit="report" color={MODULE_COLOR[m.id]} height={84} label={`${m.title}: reports per month`} /><TrendBadges trend={m.trend} /></div> : null}
      {top ? <div className="module-top"><h4>Most important finding</h4><p>{top.title}</p></div> : null}
      <Link to={`/statistics/${m.id}`} className="more-link">Open the statistics<Icon name="chevron-right" size={18} /></Link>
    </Card>
  );
}

export default function Dashboard() {
  const { admin, poll, can } = useSession();
  const { data, error, loading, reload } = useLoad(() => get('/dashboard'), []);
  usePolling(reload, poll);
  const u = data && data.users, a = data && data.admins;
  return (
    <>
      <PageHead title="Dashboard" sub={`Signed in as ${person(admin)}${admin.lastLoginAt ? ` · last sign-in before this one: ${dateTime(admin.lastLoginAt)}` : ''}`}>
        {data ? <span className="as-of">As of {time(data.generatedAt)}</span> : null}
        <Button kind="secondary" icon="refresh" busy={loading} onClick={reload}>Refresh</Button>
      </PageHead>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {!data ? (error ? null : <Loading rows={4} />) : (
        <div className={`stack is-large ${loading ? 'is-busy' : ''}`} aria-busy={loading}>
          {u || a ? (
            <div className="stats">
              {u ? <><Stat label="Users" value={u.total} sub="active and deactivated" icon="group" to={can('users.view') ? '/users' : undefined} /><Stat label="Active" value={u.active} icon="check-circle-outline" tone="positive" /><Stat label="Deactivated" value={u.inactive} icon="block" tone="warning" /></> : null}
              {u && u.withoutMobile ? <Stat label="Without a number" value={u.withoutMobile} sub="cannot sign in until it is entered" icon="phone-android" tone="warning" /> : null}
              {a ? <Stat label="Administrators" value={a.total} sub={a.inactive ? `${a.active} active, ${a.inactive} deactivated` : 'all active'} icon="admin-panel-settings" to={can('admins.view') ? '/admins' : undefined} /> : null}
            </div>
          ) : null}
          {data.modules ? <section><h2 className="section">Surveys and reports</h2><div className="modules">{data.modules.map(m => <Module key={m.id} m={m} />)}</div></section> : null}
          {data.activity ? (
            <Card>
              <CardHead title="Latest activity" sub="What administrators did in this portal"><Link to="/activity" className="more-link">Open the activity log<Icon name="chevron-right" size={18} /></Link></CardHead>
              {data.activity.length ? <ActivityList items={data.activity} /> : <Empty icon="history" title="No activity yet" />}
            </Card>
          ) : null}
          {!u && !a && !data.modules && !data.activity ? <Empty icon="verified-user" title="You are signed in."><>Your permissions: {plural(admin.permissions.length, 'permission')}. Use the menu to open what you need, or see <Link to="/account">your account</Link>.</></Empty> : null}
          {can('settings.manage') && a && a.total === 1 && admin.role === 'supreme' ? <p className="muted">You are the only administrator so far. <Link to="/admins/new">Create another one</Link> <Badge tone="neutral">recommended</Badge></p> : null}
        </div>
      )}
    </>
  );
}
