// Who is signed in. The server keeps the session; this only follows it:
//   loading   asking the server whether there is a session
//   offline   the server could not be asked
//   out       nobody is signed in: the sign-in page (mobile number, code, password)
//   change    signed in with an assigned password that must be replaced first
//   in        signed in
// Windows of the same browser share one session, so signing out in one of them is announced to the others.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as api from './api.js';

const Context = createContext(null);
export const useSession = () => useContext(Context);

const WARN_SECONDS = 120;
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('vayuKavachAdmin') : null;

export function SessionProvider({ children }) {
  const [s, setS] = useState({ status: 'loading', admin: null, until: 0, poll: 900, notice: null });
  const [left, setLeft] = useState(null); // seconds to the end of the session, once it is near
  const now = useRef(s); now.current = s;

  const out = useCallback(notice => {
    api.setToken(null); setLeft(null);
    setS(o => ({ ...o, status: 'out', admin: null, until: 0, notice: notice || null }));
  }, []);
  // takes over what the server says about the session (the answer to every sign-in step and to /auth/session)
  const accept = useCallback(v => {
    api.setToken(v.csrfToken);
    if (v.stage === 'password') return; // not signed in yet: the sign-in page continues
    setLeft(null);
    setS(o => ({
      status: v.stage === 'full' ? 'in' : 'change', admin: v.admin, notice: null, poll: v.pollingIntervalSeconds || o.poll,
      // the server's time, so a wrong clock on this computer does not matter
      until: Date.now() + (Date.parse(v.expiresAt) - Date.parse(v.serverTime)),
    }));
  }, []);
  const load = useCallback(async () => {
    try { accept(await api.get('/auth/session')); }
    catch (e) {
      if (e.status === 401) out(now.current.status === 'in' ? 'Your session has ended. Please sign in again.' : null);
      else if (now.current.status !== 'in') setS(o => ({ ...o, status: 'offline', notice: e.message }));
    }
  }, [accept, out]);

  useEffect(() => {
    api.connect({
      // during the steps of signing in, the sign-in page deals with it
      onLost: () => { if (now.current.status === 'in' || now.current.status === 'change') out('Your session has ended. Please sign in again.'); },
      onRefused: () => load(),
      onForeign: async () => {
        const before = now.current.admin && now.current.admin.id;
        try { const v = await api.get('/auth/session'); accept(v); return !!v.admin && v.admin.id === before; } catch { return false; }
      },
    });
    load();
    const heard = e => { if (e.data === 'out' && now.current.status !== 'out') out('You signed out in another window.'); if (e.data === 'in' && now.current.status !== 'in') load(); };
    if (channel) channel.addEventListener('message', heard);
    return () => { if (channel) channel.removeEventListener('message', heard); };
  }, [accept, load, out]);

  // The server ends the session at `until` in any case. The portal shows it in time and leaves the pages by itself,
  // also when the computer slept meanwhile.
  useEffect(() => {
    if (s.status !== 'in' && s.status !== 'change') return undefined;
    const check = () => {
      const seconds = Math.ceil((s.until - Date.now()) / 1000);
      if (seconds <= 0) out('Your session has ended. Please sign in again.');
      else setLeft(seconds <= WARN_SECONDS ? seconds : null);
    };
    check();
    const t = setInterval(check, 1000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, [s.status, s.until, out]);

  const signOut = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* not reachable: the session ends on the server when its time is up */ }
    out('You are signed out.');
    if (channel) channel.postMessage('out');
  }, [out]);
  const signedIn = useCallback(v => { accept(v); if (v.stage === 'full') { load(); if (channel) channel.postMessage('in'); } }, [accept, load]);

  const value = useMemo(() => ({
    ...s, left, load, accept, signedIn, signOut,
    // for showing or hiding things only: the server checks every request itself
    can: p => !!s.admin && s.admin.permissions.includes(p),
  }), [s, left, load, accept, signedIn, signOut]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
