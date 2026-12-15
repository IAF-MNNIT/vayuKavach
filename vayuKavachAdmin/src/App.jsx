// The frame of the portal: menu, page for the current address, warning before the session ends.
// The menu shows what the administrator's permissions allow. That is a convenience only: the server checks every request.
import { Component, useEffect, useState } from 'react';
import { clockText } from '@app/store/authCore';
import Icon from './components/Icon.jsx';
import { Button, Emblem, Empty, IconButton, Notice, PageHead, ToastProvider } from './components/ui.jsx';
import { TipLayer } from './components/charts.jsx';
import { person } from './lib/format.js';
import { Link, match, usePath } from './lib/router.jsx';
import { SessionProvider, useSession } from './lib/session.jsx';
import SignIn from './pages/SignIn.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { UserList, UserPage } from './pages/Users.jsx';
import { AdminList, AdminNew, AdminPage } from './pages/Admins.jsx';
import Statistics from './pages/Statistics.jsx';
import Records from './pages/Records.jsx';
import Audit from './pages/Audit.jsx';
import Settings from './pages/Settings.jsx';
import Account from './pages/Account.jsx';

const ROUTES = [
  { path: '/', page: Dashboard, label: 'Dashboard', icon: 'dashboard' },
  { path: '/users', page: UserList, label: 'Users', icon: 'group', needs: 'users.view' },
  { path: '/users/:id', page: UserPage, needs: 'users.view' },
  { path: '/admins', page: AdminList, label: 'Administrators', icon: 'admin-panel-settings', needs: 'admins.view' },
  { path: '/admins/new', page: AdminNew, needs: 'admins.create' },
  { path: '/admins/:id', page: AdminPage, needs: 'admins.view' },
  { path: '/statistics', page: Statistics, label: 'Statistics', icon: 'insights', needs: 'stats.view' },
  { path: '/statistics/:module', page: Statistics, needs: 'stats.view' },
  { path: '/records', page: Records, label: 'Surveys and reports', icon: 'assignment', needs: 'records.view' },
  { path: '/records/:kind', page: Records, needs: 'records.view' },
  { path: '/activity', page: Audit, label: 'Activity log', icon: 'history', needs: 'audit.view' },
  { path: '/settings', page: Settings, label: 'Settings', icon: 'settings', needs: 'settings.manage' },
  { path: '/account', page: Account },
];
function find(path) {
  for (const r of ROUTES) { const params = match(r.path, path); if (params) return { ...r, params }; }
  return null;
}

// a fault in one page must not take the whole portal away
class Guard extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <><PageHead title="This page could not be shown" /><Notice tone="critical" title="Something went wrong on this page."><Button kind="quiet" icon="refresh" onClick={() => window.location.reload()}>Load it again</Button></Notice></>;
  }
}

function Page({ path }) {
  const { can } = useSession(), r = find(path);
  if (!r) return <><PageHead title="Page not found" /><Empty icon="search" title="There is no page at this address."><Link to="/">To the dashboard</Link></Empty></>;
  if (r.needs && !can(r.needs)) return <><PageHead title="No permission" /><Empty icon="lock" title="Your permissions do not include this page."><Link to="/account">See your permissions</Link></Empty></>;
  // a new page for every address, so nothing of one person's page can stay behind on the next
  return <Guard key={path}><r.page {...r.params} /></Guard>;
}

function Frame() {
  const { admin, can, left, signOut } = useSession(), path = usePath();
  const [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); }, [path]);
  useEffect(() => { const esc = e => { if (e.key === 'Escape') setMenu(false); }; document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc); }, []);
  const here = r => (r.path === '/' ? path === '/' : path === r.path || path.startsWith(r.path + '/'));
  return (
    <div className={`frame ${menu ? 'is-open' : ''}`}>
      <a className="skip" href="#content">Skip to the page</a>
      <header className="topbar"><IconButton icon="menu" label="Menu" aria-expanded={menu} onClick={() => setMenu(true)} /><Emblem size={28} /><strong>vayuKavachAdmin</strong></header>
      <div className="shade" onClick={() => setMenu(false)} />
      <aside className="side">
        <div className="brand"><Emblem size={40} /><div><strong>vayuKavachAdmin</strong><span>Administration</span></div><IconButton icon="close" label="Close the menu" className="side-close" onClick={() => setMenu(false)} /></div>
        <nav aria-label="Main menu">
          {ROUTES.filter(r => r.label && (!r.needs || can(r.needs))).map(r => <Link key={r.path} to={r.path} aria-current={here(r) ? 'page' : undefined}><Icon name={r.icon} size={22} />{r.label}</Link>)}
        </nav>
        <div className="side-me">
          <Link to="/account" aria-current={path === '/account' ? 'page' : undefined}><Icon name="account-circle" size={32} /><span><strong>{person(admin)}</strong><small>{admin.role === 'supreme' ? 'Supreme Admin' : 'Sub-Admin'}</small></span></Link>
          <button type="button" onClick={signOut}><Icon name="logout" size={20} />Sign out</button>
        </div>
      </aside>
      <main id="content" tabIndex={-1}>
        {left !== null ? <div className="ending" role="alert"><Icon name="timer" size={20} /><span>Your session ends in <strong>{clockText(left)}</strong>. Save your work, then sign in again.</span><Button kind="quiet" onClick={signOut}>Sign out now</Button></div> : null}
        <Page path={path} />
      </main>
    </div>
  );
}

const Gate = () => (useSession().status === 'in' ? <TipLayer><Frame /></TipLayer> : <SignIn />);
export default function App() {
  return <ToastProvider><SessionProvider><Gate /></SessionProvider></ToastProvider>;
}
