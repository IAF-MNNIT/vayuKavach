// Who is signed in (mobile number + one-time password; rules and messages in authCore.js).
// The session is kept in the phone's secure storage (Android Keystore via expo-secure-store). In the web build
// there is no such place, so there it lasts only until the page is reloaded.
// Accounts are never attached to surveys or reports.
//
// After about an hour the server ends the session. The app then asks for a new code, or lets the person keep
// recording on the phone: nothing is sent or downloaded until someone has signed in again.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, setApiSession, setAuthLostHandler } from './api';
import { useData } from './DataContext';
import { normUrl, newChallenge, newSession, readSession, isLive, ended as endedCopy, lossOf } from './authCore';

const K_SESSION = 'iaf.session.v2';
const K_OLD = 'iaf.session.v1'; // e-mail sign-in of the app versions before 2.0
const web = Platform.OS === 'web';
const store = web
  ? { get: async () => null, set: async () => {}, del: async () => {} }
  : { get: () => SecureStore.getItemAsync(K_SESSION), set: v => SecureStore.setItemAsync(K_SESSION, v), del: () => SecureStore.deleteItemAsync(K_SESSION) };
const forgetOld = () => (web ? AsyncStorage.removeItem(K_OLD) : SecureStore.deleteItemAsync(K_OLD));

const Ctx = createContext(null);
export function AuthProvider({ children }) {
  const { ready: dataReady, settings, doSync, onSession, notify } = useData();
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [offline, setOffline] = useState(false); // the session has ended and the person chose to keep recording
  const [notice, setNotice] = useState(null);    // why the sign-in screen is showing, when there is a reason
  const restored = useRef(false); // the session comes from storage, so the profile may be out of date
  const latest = useRef({}); latest.current = { session, settings };

  const keep = useCallback(s => {
    latest.current.session = s;
    setApiSession(isLive(s) ? s : null);
    setSession(s);
    (s ? store.set(JSON.stringify(s)) : store.del()).catch(() => { /* storage unavailable: the session lasts until the app closes */ });
  }, []);
  // the session is over: 'ended' still knows who was signed in, 'out' does not
  const lose = useCallback((how, why) => {
    const s = latest.current.session; if (!s) return;
    setOffline(false); setNotice(why || null);
    keep(how === 'ended' ? endedCopy(s) : null);
  }, [keep]);

  useEffect(() => {
    (async () => {
      let s = null; try { s = readSession(await store.get()); } catch (e) { /* unreadable: sign in again */ }
      if (s) { restored.current = true; keep(isLive(s) ? s : endedCopy(s)); }
      forgetOld().catch(() => {});
      setReady(true);
    })();
  }, [keep]);
  useEffect(() => {
    setAuthLostHandler((code, message) => lose(lossOf(code), code === 'SESSION_EXPIRED' ? null : code === 'ACCOUNT_INACTIVE' ? message : 'You have been signed out. Please sign in again.'));
    return () => setAuthLostHandler(null);
  }, [lose]);

  const live = !!(session && session.token);
  // time is up: noticed by the phone itself, also when the app comes back from the background
  useEffect(() => {
    if (!live) return undefined;
    const check = () => { if (!isLive(latest.current.session)) lose('ended'); };
    const timer = setTimeout(check, Math.max(0, session.expiresAt - Date.now()) + 250);
    const sub = AppState.addEventListener('change', st => { if (st === 'active') check(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [live, session && session.expiresAt]);
  // a session belongs to the server that issued it
  useEffect(() => {
    if (!dataReady || !live || normUrl(settings.serverUrl) === session.server) return;
    api.logout(session.server, session.token).catch(() => {});
    lose('ended', 'The server address has changed. Please sign in again.');
  }, [dataReady, live, settings.serverUrl]);
  // regular checks run only while there is a session; a new session sends what is waiting at once
  useEffect(() => { onSession(live ? session.pollSeconds : 0); }, [live, session && session.pollSeconds]);
  useEffect(() => { if (dataReady && ready && live) doSync({ announce: true }); }, [dataReady, ready, live, session && session.token]);
  // a stored session: an administrator may have corrected the profile since
  useEffect(() => {
    if (!dataReady || !live || !restored.current) return;
    restored.current = false;
    api.me(settings.serverUrl).then(r => {
      const s = latest.current.session;
      if (r && r.user && isLive(s) && s.user.id === r.user.id && JSON.stringify(r.user) !== JSON.stringify(s.user)) keep(Object.assign({}, s, { user: r.user }));
    }).catch(() => { /* offline: keep the stored profile */ });
  }, [dataReady, live]);

  const base = () => latest.current.settings.serverUrl;
  const begin = useCallback((res, server) => {
    const s = newSession(res, server, Date.now());
    setOffline(false); setNotice(null);
    keep(s);
  }, [keep]);

  const requestCode = useCallback(async mobile => newChallenge(await api.otpRequest(base(), mobile), mobile, Date.now()), []);
  // resolves to null when signed in, or to the registration token of a number without an account
  const verifyCode = useCallback(async (challenge, code) => {
    const server = base();
    const res = await api.otpVerify(server, challenge.mobile, challenge.challengeId, code);
    if (res && res.registrationRequired && typeof res.registrationToken === 'string') return res.registrationToken;
    begin(res, server);
    return null;
  }, [begin]);
  const register = useCallback(async (registrationToken, details) => {
    const server = base();
    begin(await api.register(server, Object.assign({ registrationToken }, details)), server);
  }, [begin]);
  const logout = useCallback(() => {
    const s = latest.current.session;
    // the server ends the session too; if it cannot be reached, it ends by itself when its time is up
    if (isLive(s)) api.logout(s.server, s.token).catch(() => {});
    setOffline(false); setNotice(null);
    keep(null);
    notify('Signed out', 'info');
  }, [keep, notify]);
  const updateProfile = useCallback(async patch => {
    if (!isLive(latest.current.session)) throw Object.assign(new Error('Sign in again to change your details.'), { status: 401, code: 'SESSION_EXPIRED' });
    const res = await api.updateMe(base(), patch);
    const s = latest.current.session; if (s) keep(Object.assign({}, s, { user: res.user }));
  }, [keep]);

  const value = {
    ready, live, user: session ? session.user : null,
    ended: !!session && !live, // signed in before, but the time is up
    until: live ? session.expiresAt : 0,
    offline, workOffline: () => setOffline(true), signInAgain: () => setOffline(false),
    notice, requestCode, verifyCode, register, logout, updateProfile,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);
