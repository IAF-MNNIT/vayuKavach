// Signed-in session (email + password -> JWT from backend-node).
// The token and profile are kept in the platform's secure storage (Android Keystore via expo-secure-store;
// browser storage on the web build). Accounts are never attached to surveys or reports.
// Once signed in, the app keeps working offline; the session ends only when the server rejects the token
// (expired after 30 days, password changed or reset elsewhere) or the user logs out.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, setAuthToken, setAuthLostHandler } from './api';
import { useData } from './DataContext';

const K_SESSION = 'iaf.session.v1';
const web = Platform.OS === 'web';
const store = {
  get: () => (web ? AsyncStorage.getItem(K_SESSION) : SecureStore.getItemAsync(K_SESSION)),
  set: v => (web ? AsyncStorage.setItem(K_SESSION, v) : SecureStore.setItemAsync(K_SESSION, v)),
  del: () => (web ? AsyncStorage.removeItem(K_SESSION) : SecureStore.deleteItemAsync(K_SESSION)),
};

export const COMMANDS = ['WAC', 'SWAC', 'CAC', 'EAC', 'SAC', 'TC', 'MC'];
export const COMMAND_NAMES = { WAC: 'Western Air Command', SWAC: 'South Western Air Command', CAC: 'Central Air Command', EAC: 'Eastern Air Command', SAC: 'Southern Air Command', TC: 'Training Command', MC: 'Maintenance Command' };

// friendly text for network failures (the server's own messages are already user-facing)
export function authError(e) {
  if (!e) return 'Something went wrong';
  if (e.name === 'AbortError') return 'The server did not respond. Check the server address and your connection.';
  if (!e.status) return 'Cannot reach the server. Check the server address (tap "Server") and your connection.';
  if (e.status === 429) return 'Too many attempts. Wait a minute and try again.';
  if (e.status === 401 && /API key/i.test(e.message)) return 'This server needs an access key (tap "Server").';
  return e.message;
}

const Ctx = createContext(null);
export function AuthProvider({ children }) {
  const { ready: dataReady, settings, doSync, notify } = useData();
  const [session, setSession] = useState(null); // { token, user }
  const [ready, setReady] = useState(false);
  const latest = useRef(null); latest.current = { session, settings };

  const persist = useCallback(async s => {
    setAuthToken(s ? s.token : '');
    setSession(s);
    try { if (s) await store.set(JSON.stringify(s)); else await store.del(); } catch (e) { /* storage unavailable: session lasts until the app closes */ }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const raw = await store.get();
        const s = raw ? JSON.parse(raw) : null;
        if (s && typeof s.token === 'string' && s.user && typeof s.user.id === 'string') { setAuthToken(s.token); setSession(s); }
      } catch (e) { /* unreadable: sign in again */ }
      setReady(true);
    })();
  }, []);

  // the server rejected the session: sign out, or (temporary password) ask for a new password
  useEffect(() => {
    setAuthLostHandler(code => {
      const s = latest.current.session; if (!s) return;
      if (code === 'PASSWORD_CHANGE_REQUIRED') { persist(Object.assign({}, s, { user: Object.assign({}, s.user, { mustChangePassword: true }) })); return; }
      persist(null);
      notify('Your session has ended. Please sign in again.', 'warning');
    });
    return () => setAuthLostHandler(null);
  }, [persist, notify]);

  const begin = useCallback(res => persist({ token: res.token, user: res.user }), [persist]);
  // sync as soon as there is a usable session (app start with a saved one, sign-in, new password)
  const usable = !!(session && !session.user.mustChangePassword);
  useEffect(() => { if (dataReady && ready && usable) doSync({ announce: true }); }, [dataReady, ready, usable, session && session.token]);
  const base = () => latest.current.settings.serverUrl;

  const signup = useCallback(async form => begin(await api.signup(base(), form)), [begin]);
  const login = useCallback(async (email, password) => begin(await api.login(base(), email.trim(), password)), [begin]);
  const logout = useCallback(async () => { await persist(null); notify('Signed out', 'info'); }, [persist, notify]);
  const updateProfile = useCallback(async patch => {
    const res = await api.updateMe(base(), patch);
    const s = latest.current.session; await persist(Object.assign({}, s, { user: res.user }));
    return res.user;
  }, [persist]);
  // a new token comes back (older ones, on every device, stop working)
  const changePassword = useCallback(async (current, next) => begin(await api.changePassword(base(), current, next)), [begin]);
  // refresh the profile (role, details) when the app starts online; a rejected token signs out via the handler
  useEffect(() => {
    if (!ready || !session || !settings.serverUrl) return;
    api.me(settings.serverUrl).then(r => {
      const s = latest.current.session;
      if (r && r.user && s && s.user.id === r.user.id && JSON.stringify(r.user) !== JSON.stringify(s.user)) persist(Object.assign({}, s, { user: r.user }));
    }).catch(() => { /* offline: keep the cached profile */ });
  }, [ready, session && session.token, settings.serverUrl]);

  const value = { ready, session, user: session ? session.user : null, signup, login, logout, updateProfile, changePassword };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);
