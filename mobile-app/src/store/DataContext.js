// Offline-first data store: AsyncStorage on the device + optional sync with backend-node (Java engine).
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { analyze } from '../engine';
import { api } from './api';
import seedSurveys from '../data/seedSurveys.json';
import seedAccidents from '../data/seedAccidents.json';

const K = { surveys: 'iaf.surveys.v1', accidents: 'iaf.accidents.v1', settings: 'iaf.settings.v1' };
export const DEFAULT_SERVER = Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
const Ctx = createContext(null);

const markSynced = list => list.map(r => Object.assign({}, r, { _synced: true }));
const strip = r => { const o = Object.assign({}, r); delete o._synced; return o; };

export function newId(prefix) {
  const d = new Date(); const p = n => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

export function DataProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [surveys, setSurveys] = useState([]);
  const [accidents, setAccidents] = useState([]);
  const [settings, setSettings] = useState({ serverUrl: DEFAULT_SERVER, autoSync: true });
  const [filters, setFilters] = useState({ rankGroup: 'all', command: 'all', days: 0 });
  const [sync, setSync] = useState({ status: 'idle', message: 'Not synced yet', lastSync: null, java: null, serverRev: null });
  const [remote, setRemote] = useState(null);
  const [toast, setToast] = useState(null);
  const [tick, setTick] = useState(Date.now());
  const busy = useRef(false);
  const latest = useRef({});
  latest.current = { surveys, accidents, settings, filters, sync };

  const notify = useCallback((text, tone = 'positive') => setToast({ id: Date.now(), text, tone }), []);

  // ---------- load ----------
  useEffect(() => {
    (async () => {
      try {
        const [s, a, st] = await Promise.all([AsyncStorage.getItem(K.surveys), AsyncStorage.getItem(K.accidents), AsyncStorage.getItem(K.settings)]);
        setSurveys(s ? JSON.parse(s) : markSynced(seedSurveys));
        setAccidents(a ? JSON.parse(a) : markSynced(seedAccidents));
        if (st) setSettings(prev => Object.assign({}, prev, JSON.parse(st)));
      } catch (e) {
        setSurveys(markSynced(seedSurveys)); setAccidents(markSynced(seedAccidents));
      }
      setReady(true);
    })();
  }, []);
  useEffect(() => { if (ready) AsyncStorage.setItem(K.surveys, JSON.stringify(surveys)).catch(() => {}); }, [surveys, ready]);
  useEffect(() => { if (ready) AsyncStorage.setItem(K.accidents, JSON.stringify(accidents)).catch(() => {}); }, [accidents, ready]);
  useEffect(() => { if (ready) AsyncStorage.setItem(K.settings, JSON.stringify(settings)).catch(() => {}); }, [settings, ready]);

  // ---------- on-device engine (always available, recomputes instantly) ----------
  const local = useMemo(() => {
    if (!ready) return null;
    const t0 = Date.now();
    const r = analyze(surveys, accidents, Object.assign({}, filters, { now: tick }));
    r.computeMs = Date.now() - t0;
    return r;
  }, [surveys, accidents, filters, ready, tick]);

  const filterKey = `${filters.rankGroup}|${filters.command}|${filters.days}`;
  const dataSig = `${surveys.length}:${accidents.length}`;
  const insights = remote && remote.key === filterKey && remote.sig === dataSig ? remote.data : local;

  // ---------- server sync ----------
  const fetchRemoteInsights = useCallback(async (base, f, sig) => {
    try {
      const data = await api.insights(base, f);
      setRemote({ key: `${f.rankGroup}|${f.command}|${f.days}`, sig, data });
      setSync(s => Object.assign({}, s, { java: true }));
    } catch (e) {
      setRemote(null);
      setSync(s => Object.assign({}, s, { java: false, message: 'Server reachable, Java engine unavailable: using on-device engine' }));
    }
  }, []);

  const doSync = useCallback(async (opts = {}) => {
    const { settings: st, surveys: sv, accidents: ac, filters: f } = latest.current;
    if (!st.serverUrl || busy.current) return false;
    busy.current = true;
    setSync(s => Object.assign({}, s, { status: 'syncing', message: 'Syncing…' }));
    try {
      const pushS = sv.filter(r => !r._synced).map(strip);
      const pushA = ac.filter(r => !r._synced).map(strip);
      const res = await api.sync(st.serverUrl, pushS, pushA);
      // keep local photo previews for records created on this device
      const localPhoto = {}; ac.forEach(r => { if (r.photo && r.photo.uri) localPhoto[r.id] = r.photo; });
      const ns = markSynced(res.surveys || []);
      const na = markSynced((res.accidents || []).map(r => localPhoto[r.id] ? Object.assign({}, r, { photo: Object.assign({}, r.photo, { uri: localPhoto[r.id].uri }) }) : r));
      setSurveys(ns); setAccidents(na);
      setSync({ status: 'online', message: `Synced · ${ns.length} surveys · ${na.length} reports`, lastSync: Date.now(), serverRev: res.rev, java: latest.current.sync.java });
      if (res.rejected && res.rejected.length) notify(`${res.rejected.length} record(s) rejected by server validation`, 'warning');
      else if (opts.announce && (pushS.length || pushA.length)) notify(`Uploaded ${pushS.length + pushA.length} record(s) to command server`);
      await fetchRemoteInsights(st.serverUrl, f, `${ns.length}:${na.length}`);
      return true;
    } catch (e) {
      setSync(s => Object.assign({}, s, { status: 'offline', message: 'Offline: data saved on device, will sync later' }));
      return false;
    } finally { busy.current = false; }
  }, [fetchRemoteInsights, notify]);

  // initial sync + live polling for other devices' submissions
  useEffect(() => {
    if (!ready || !settings.autoSync) return;
    doSync();
    const id = setInterval(async () => {
      const { settings: st, sync: sy } = latest.current;
      if (!st.serverUrl || busy.current) return;
      try {
        const r = await api.rev(st.serverUrl);
        if (sy.status !== 'online' || r.rev !== sy.serverRev) doSync();
      } catch (e) { if (sy.status === 'online') setSync(s => Object.assign({}, s, { status: 'offline', message: 'Connection lost: working offline' })); }
    }, 10000);
    return () => clearInterval(id);
  }, [ready, settings.autoSync, settings.serverUrl]);

  // refetch Java insights when filters change while online
  useEffect(() => {
    if (sync.status === 'online' && settings.serverUrl) fetchRemoteInsights(settings.serverUrl, filters, dataSig);
  }, [filterKey]);

  // ---------- mutations ----------
  const addSurvey = useCallback(rec => {
    setSurveys(list => list.concat([Object.assign({}, rec, { _synced: false })]));
    setRemote(null); setTick(Date.now());
    setTimeout(() => doSync({ announce: true }), 50);
  }, [doSync]);
  const addAccident = useCallback(rec => {
    setAccidents(list => list.concat([Object.assign({}, rec, { _synced: false })]));
    setRemote(null); setTick(Date.now());
    setTimeout(() => doSync({ announce: true }), 50);
  }, [doSync]);
  const resetLocal = useCallback(async () => {
    setSurveys(markSynced(seedSurveys)); setAccidents(markSynced(seedAccidents)); setRemote(null);
    const st = latest.current.settings;
    if (st.serverUrl) { try { await api.reset(st.serverUrl); } catch (e) { /* offline */ } }
    notify('All data deleted', 'info');
  }, [notify]);
  const updateSettings = useCallback(p => setSettings(s => Object.assign({}, s, p)), []);
  const testServer = useCallback(async url => {
    try { const h = await api.health(url); return { ok: true, h }; } catch (e) { return { ok: false, error: e.name === 'AbortError' ? 'Timed out' : e.message }; }
  }, []);

  const pending = surveys.filter(r => !r._synced).length + accidents.filter(r => !r._synced).length;
  const value = { ready, surveys, accidents, insights, local, filters, setFilters, settings, updateSettings, sync, doSync, pending, addSurvey, addAccident, resetLocal, testServer, toast, notify };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useData = () => useContext(Ctx);
