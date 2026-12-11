// Offline-first data store: AsyncStorage on the device + optional sync with backend-node (Java engine).
// Five independent collections (one per module and record type). Shared collections are merged with the
// server; mental-health responses are upload-only and are removed from the device once the server has them.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { analyze, ENGINE_VERSION } from '../engine';
import { analyzeModule } from '../engine/generic';
import { api, setApiKey, hasAuthToken } from './api';
import { MODULES } from '../modules';
import { present } from '../display';
import seedSurveys from '../data/seedSurveys.json';
import seedAccidents from '../data/seedAccidents.json';

export const KINDS = ['surveys', 'accidents', 'mentalSurveys', 'firingSurveys', 'firingReports'];
const SHARED = ['surveys', 'accidents', 'firingSurveys', 'firingReports'];
const PRIVATE = ['mentalSurveys'];
const PHOTO_KINDS = ['accidents', 'firingReports'];
const BATCH = 200; // server accepts at most 200 records per kind per sync
const SYNC_BUDGET = 8 * 1024 * 1024; // bytes per sync request (server limit 12 MB): photo-heavy backlogs go in several rounds
const keyOf = kind => 'iaf.' + kind + '.v1';
// Photos waiting for upload are stored under their own keys, never inside the collection rows:
// Android's AsyncStorage cannot read a row larger than ~2 MB, so rows must stay small.
const PHOTO_PREFIX = 'iaf.photo.';
const photoKey = (kind, id) => PHOTO_PREFIX + kind + '.' + id;
const K_SETTINGS = 'iaf.settings.v1';
export const DEFAULT_SERVER = Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
const Ctx = createContext(null);

const markSynced = list => list.map(r => Object.assign({}, r, { _synced: true }));
const strip = r => { const o = Object.assign({}, r); delete o._synced; delete o._rejected; return o; };
const emptyData = () => { const d = {}; KINDS.forEach(k => { d[k] = []; }); return d; };

export function newId(prefix) {
  const d = new Date(); const p = n => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

export function DataProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [data, setData] = useState(emptyData);
  const [settings, setSettings] = useState({ serverUrl: DEFAULT_SERVER, autoSync: true, apiKey: '' });
  const [filters, setFilters] = useState({ rankGroup: 'all', command: 'all', days: 0 });
  const [modFilters, setModFilters] = useState({ mental: { group: 'all', days: 0 }, firing: { group: 'all', days: 0 } });
  const [sync, setSync] = useState({ status: 'idle', message: 'Not synced yet', lastSync: null, java: null, serverRev: null });
  const [remote, setRemote] = useState({ road: null, mental: null, firing: null });
  const [toast, setToast] = useState(null);
  const [tick, setTick] = useState(Date.now());
  const busy = useRef(false);
  const again = useRef(false); // a sync was requested while another was running: run once more afterwards
  const saved = useRef({});
  const blocked = useRef({}); // stored copies that could not be read: they are never overwritten
  const photos = useRef(new Map()); // photoKey -> base64 of photos waiting for upload (memory copy of the storage keys)
  const lastWarn = useRef(0);
  const latest = useRef({});
  latest.current = { data, settings, filters, modFilters, sync };

  const notify = useCallback((text, tone = 'positive') => setToast({ id: Date.now(), text, tone }), []);
  const warnStorage = useCallback(() => {
    if (Date.now() - lastWarn.current < 60000) return;
    lastWarn.current = Date.now();
    notify('Phone storage is full or unavailable: connect to the server so pending records can upload', 'warning');
  }, [notify]);

  // ---------- load ----------
  // Each collection is read on its own: one unreadable or corrupt row must not wipe the others,
  // and a row that could not be read is left untouched on disk (never replaced by an empty list).
  useEffect(() => {
    (async () => {
      const d = emptyData(); let unreadable = 0;
      for (const k of KINDS) {
        let raw = null;
        try { raw = await AsyncStorage.getItem(keyOf(k)); } catch (e) { blocked.current[k] = true; unreadable++; continue; }
        let v = null; try { v = raw ? JSON.parse(raw) : null; } catch (e) { v = null; }
        if (Array.isArray(v)) d[k] = v;
        else if (raw) { blocked.current[k] = true; unreadable++; continue; }
        else if (k === 'surveys') d[k] = markSynced(seedSurveys);
        else if (k === 'accidents') d[k] = markSynced(seedAccidents);
        saved.current[k] = raw || null;
      }
      // older versions kept photo data inside the rows: move it to its own key
      for (const k of PHOTO_KINDS) {
        if (blocked.current[k]) continue;
        d[k] = await Promise.all(d[k].map(async r => {
          if (!r || !r.photo || typeof r.photo.base64 !== 'string') return r;
          const pk = photoKey(k, r.id);
          try { await AsyncStorage.setItem(pk, r.photo.base64); photos.current.set(pk, r.photo.base64); return Object.assign({}, r, { photo: { uri: r.photo.uri, mime: r.photo.mime, pending: !r._synced } }); }
          catch (e) { return r; }
        }));
      }
      try {
        const st = await AsyncStorage.getItem(K_SETTINGS);
        if (st) { try { const p = JSON.parse(st); setSettings(prev => Object.assign({}, prev, p)); setApiKey(p.apiKey || ''); } catch (e) { /* corrupt settings: keep defaults */ } }
      } catch (e) { blocked.current.settings = true; }
      setData(d);
      setReady(true);
      if (unreadable) notify('Some saved records could not be read; they were left untouched on this phone', 'warning');
    })();
  }, []);
  // persist only the collections that changed; a failed write is retried at the next change and reported
  useEffect(() => {
    if (!ready) return;
    KINDS.forEach(k => {
      if (blocked.current[k]) return;
      const json = JSON.stringify(data[k]);
      if (saved.current[k] !== json) {
        const prev = saved.current[k]; saved.current[k] = json;
        AsyncStorage.setItem(keyOf(k), json).catch(() => { if (saved.current[k] === json) saved.current[k] = prev; warnStorage(); });
      }
    });
  }, [data, ready]);
  useEffect(() => {
    if (ready && !blocked.current.settings) AsyncStorage.setItem(K_SETTINGS, JSON.stringify(settings)).catch(() => {});
    setApiKey(settings.apiKey || '');
  }, [settings, ready]);
  // photo data waiting for upload: from memory, else from its storage key
  const getPhoto = async (kind, id) => {
    const pk = photoKey(kind, id);
    if (photos.current.has(pk)) return photos.current.get(pk);
    try { const v = await AsyncStorage.getItem(pk); if (v) photos.current.set(pk, v); return v; } catch (e) { return null; }
  };
  const dropPhotos = keys => {
    if (!keys.length) return;
    keys.forEach(k => photos.current.delete(k));
    AsyncStorage.multiRemove(keys).catch(() => {});
  };

  // ---------- on-device engines (always available, recompute instantly) ----------
  const local = useMemo(() => {
    if (!ready) return null;
    const t0 = Date.now();
    const r = analyze(data.surveys, data.accidents, Object.assign({}, filters, { now: tick }));
    r.computeMs = Date.now() - t0;
    return r;
  }, [data.surveys, data.accidents, filters, ready, tick]);
  const localMental = useMemo(() => ready ? analyzeModule(MODULES.mental.schema, data.mentalSurveys, [], Object.assign({}, modFilters.mental, { now: tick }), ENGINE_VERSION) : null,
    [data.mentalSurveys, modFilters.mental, ready, tick]);
  const localFiring = useMemo(() => ready ? analyzeModule(MODULES.firing.schema, data.firingSurveys, data.firingReports, Object.assign({}, modFilters.firing, { now: tick }), ENGINE_VERSION) : null,
    [data.firingSurveys, data.firingReports, modFilters.firing, ready, tick]);

  // a remote (Java) result is used only while it matches the current filters and the current local data
  const sigOf = useCallback((m, d) => {
    const M = MODULES[m]; const dd = d || latest.current.data;
    return [dd[M.surveys].length, M.reports ? dd[M.reports].length : 0].join(':');
  }, []);
  const filterKeyOf = (m, f) => m === 'road' ? `${f.rankGroup}|${f.command}|${f.days}` : `${f.group}|${f.days}`;
  const pick = (m, localRes, f) => { const r = remote[m]; return r && r.key === filterKeyOf(m, f) && r.sig === sigOf(m, data) ? r.data : localRes; };
  // present() hides the metrics the screens no longer show (see src/display.js)
  const insights = present(pick('road', local, filters), 'road');
  const moduleInsights = m => m === 'mental' ? present(pick('mental', localMental, modFilters.mental), 'mental') : m === 'firing' ? present(pick('firing', localFiring, modFilters.firing), 'firing') : insights;

  // ---------- server sync ----------
  const fetchRemote = useCallback(async (base, m) => {
    const { filters: f, modFilters: mf } = latest.current;
    const flt = m === 'road' ? f : mf[m];
    const sig = sigOf(m); // the data the request describes: a record added meanwhile makes this result stale
    try {
      const res = m === 'road' ? await api.insights(base, flt) : await api.moduleInsights(base, m, flt);
      setRemote(r => Object.assign({}, r, { [m]: { key: filterKeyOf(m, flt), sig, data: res } }));
      if (m === 'road') setSync(s => Object.assign({}, s, { java: true }));
    } catch (e) {
      setRemote(r => Object.assign({}, r, { [m]: null }));
      if (m === 'road') setSync(s => Object.assign({}, s, { java: false, message: 'Server reachable, Java engine unavailable: using on-device engine' }));
    }
  }, [sigOf]);

  const doSync = useCallback(async (opts = {}) => {
    const { settings: st, data: d } = latest.current;
    if (!st.serverUrl) return false;
    // no session: records stay on the device until someone signs in (they are never tied to the account)
    if (!hasAuthToken()) { setSync(s => Object.assign({}, s, { status: 'offline', message: 'Sign in to sync with the server' })); return false; }
    if (busy.current) { again.current = true; return false; }
    busy.current = true;
    setSync(s => Object.assign({}, s, { status: 'syncing', message: 'Syncing…' }));
    try {
      // pending records, photos attached from their own keys, within a byte budget (the rest goes next round)
      const payload = {}; let pushed = 0, bytes = 0, more = false;
      for (const k of KINDS) {
        const list = [];
        for (const r of d[k]) {
          if (r._synced || r._rejected) continue;
          if (list.length >= BATCH) { more = true; break; }
          const o = strip(r);
          if (o.photo && o.photo.pending) {
            const b64 = await getPhoto(k, r.id);
            o.photo = b64 ? { uri: o.photo.uri, base64: b64, mime: o.photo.mime } : { uri: o.photo.uri };
          }
          const size = JSON.stringify(o).length;
          if (pushed + list.length > 0 && bytes + size > SYNC_BUDGET) { more = true; break; }
          bytes += size; list.push(o);
        }
        payload[k] = list; pushed += list.length;
      }
      const res = await api.sync(st.serverUrl, payload);
      if (more) again.current = true; // only after a successful round: never a fast retry loop while offline
      const stored = res.stored || {}; const rejectedIds = {};
      // the server now holds these records' photos: their local upload copies can go
      dropPhotos([].concat(...PHOTO_KINDS.map(k => (stored[k] || []).map(id => photoKey(k, id)))));
      (res.rejected || []).forEach(x => { (rejectedIds[x.kind] = rejectedIds[x.kind] || {})[x.id] = (x.errors || []).join('; '); });
      setData(cur => {
        const next = Object.assign({}, cur);
        for (const k of SHARED) {
          if (!Array.isArray(res[k])) continue;
          const keep = {}; if (PHOTO_KINDS.indexOf(k) >= 0) cur[k].forEach(r => { if (r.photo && r.photo.uri) keep[r.id] = r.photo.uri; });
          const server = markSynced(res[k].map(r => keep[r.id] && r.photo ? Object.assign({}, r, { photo: Object.assign({}, r.photo, { uri: keep[r.id] }) }) : r));
          const onServer = new Set(res[k].map(r => r.id));
          // records the server did not take stay on the device (flagged if the server rejected them)
          const leftover = cur[k].filter(r => !r._synced && !onServer.has(r.id)).map(r => rejectedIds[k] && rejectedIds[k][r.id] !== undefined ? Object.assign({}, r, { _rejected: rejectedIds[k][r.id] || 'rejected by server' }) : r);
          next[k] = server.concat(leftover);
        }
        for (const k of PRIVATE) {
          const done = new Set(stored[k] || []);
          next[k] = cur[k].filter(r => !done.has(r.id)).map(r => rejectedIds[k] && rejectedIds[k][r.id] !== undefined ? Object.assign({}, r, { _rejected: rejectedIds[k][r.id] || 'rejected by server' }) : r);
        }
        latest.current.data = next;
        return next;
      });
      const nRej = (res.rejected || []).length;
      setSync({ status: 'online', message: `Synced · ${new Date().toLocaleTimeString('en-IN')}`, lastSync: Date.now(), serverRev: res.rev, java: latest.current.sync.java });
      if (nRej) notify(`${nRej} record(s) rejected by server validation; kept on this device`, 'warning');
      else if (opts.announce && pushed) notify(`Uploaded ${pushed} record(s) to command server`);
      await Promise.all(['road', 'mental', 'firing'].map(m => fetchRemote(st.serverUrl, m)));
      return true;
    } catch (e) {
      const msg = e && e.code === 'AUTH_REQUIRED' ? 'Sign in again to sync' : e && e.code === 'PASSWORD_CHANGE_REQUIRED' ? 'Set a new password to sync' : e && e.status === 401 ? 'Server needs a valid access key (Settings)' : 'Offline: data saved on device, will sync later';
      setSync(s => Object.assign({}, s, { status: 'offline', message: msg }));
      return false;
    } finally {
      busy.current = false;
      if (again.current) { again.current = false; setTimeout(() => doSyncRef.current(), 100); }
    }
  }, [fetchRemote, notify]);
  const doSyncRef = useRef(doSync); doSyncRef.current = doSync;
  const hasPending = () => KINDS.some(k => latest.current.data[k].some(r => !r._synced && !r._rejected));

  // initial sync + live polling for other devices' submissions
  useEffect(() => {
    if (!ready || !settings.autoSync) return;
    doSync();
    const id = setInterval(async () => {
      const { settings: st, sync: sy } = latest.current;
      if (!st.serverUrl || busy.current || !hasAuthToken()) return;
      try {
        const r = await api.rev(st.serverUrl);
        // sync when offline before, when another device changed the data, or when records are still waiting to upload
        if (sy.status !== 'online' || r.rev !== sy.serverRev || hasPending()) doSync();
      } catch (e) { if (sy.status === 'online') setSync(s => Object.assign({}, s, { status: 'offline', message: 'Connection lost: working offline' })); }
    }, 10000);
    return () => clearInterval(id);
  }, [ready, settings.autoSync, settings.serverUrl, settings.apiKey]);

  // refetch Java insights when a module's filters change while online
  const roadKey = filterKeyOf('road', filters), mentalKey = filterKeyOf('mental', modFilters.mental), firingKey = filterKeyOf('firing', modFilters.firing);
  useEffect(() => { if (sync.status === 'online' && settings.serverUrl) fetchRemote(settings.serverUrl, 'road'); }, [roadKey]);
  useEffect(() => { if (sync.status === 'online' && settings.serverUrl) fetchRemote(settings.serverUrl, 'mental'); }, [mentalKey]);
  useEffect(() => { if (sync.status === 'online' && settings.serverUrl) fetchRemote(settings.serverUrl, 'firing'); }, [firingKey]);

  // ---------- mutations ----------
  const addRecord = useCallback((kind, rec) => {
    const r2 = Object.assign({}, rec, { _synced: false });
    if (PHOTO_KINDS.indexOf(kind) >= 0 && rec.photo && typeof rec.photo.base64 === 'string') {
      // keep the photo data out of the collection row (see PHOTO_PREFIX); the memory copy serves the immediate sync
      const pk = photoKey(kind, rec.id), b64 = rec.photo.base64;
      photos.current.set(pk, b64);
      r2.photo = { uri: rec.photo.uri, mime: rec.photo.mime, pending: true };
      AsyncStorage.setItem(pk, b64).catch(() => {
        // could not store it: the report stays, the photo is kept on this phone only (unless the immediate sync already sent it)
        warnStorage();
        setData(cur => Object.assign({}, cur, { [kind]: cur[kind].map(x => x.id === rec.id && x.photo && x.photo.pending ? Object.assign({}, x, { photo: { uri: x.photo.uri, localOnly: true } }) : x) }));
      });
    }
    // update the snapshot the sync reads right away, so the immediate sync below already includes this record
    latest.current.data = Object.assign({}, latest.current.data, { [kind]: latest.current.data[kind].concat([r2]) });
    setData(cur => Object.assign({}, cur, { [kind]: cur[kind].concat([r2]) }));
    const m = Object.keys(MODULES).find(k => MODULES[k].surveys === kind || MODULES[k].reports === kind);
    if (m) setRemote(r => Object.assign({}, r, { [m]: null }));
    setTick(Date.now());
    setTimeout(() => doSync({ announce: true }), 50);
  }, [doSync]);
  const addSurvey = useCallback(rec => addRecord('surveys', rec), [addRecord]);
  const addAccident = useCallback(rec => addRecord('accidents', rec), [addRecord]);
  const setModFilter = useCallback((m, patch) => setModFilters(f => Object.assign({}, f, { [m]: Object.assign({}, f[m], patch) })), []);
  // clears this device only: server data is managed by the administrator (npm run reset-data)
  const clearDevice = useCallback(async () => {
    const empty = emptyData();
    latest.current.data = empty; setData(empty); setRemote({ road: null, mental: null, firing: null });
    // forget the server revision so the shared data downloads again right away (the poll only syncs on changes)
    setSync(s => Object.assign({}, s, { serverRev: null }));
    try { await AsyncStorage.multiRemove(Object.keys(MODULES).map(k => MODULES[k].draftKey)); } catch (e) { /* ignore */ }
    try { const keys = await AsyncStorage.getAllKeys(); dropPhotos(keys.filter(k => k.indexOf(PHOTO_PREFIX) === 0)); } catch (e) { /* ignore */ }
    photos.current.clear();
    notify('All data on this device was deleted', 'info');
    if (latest.current.settings.serverUrl) setTimeout(() => doSyncRef.current(), 300);
  }, [notify]);
  const updateSettings = useCallback(p => { blocked.current.settings = false; setSettings(s => Object.assign({}, s, p)); }, []);
  // records the server rejected stay on the device; the user can retry them (e.g. after a server update) or discard them
  const rejectedList = [];
  KINDS.forEach(k => data[k].forEach(r => { if (r._rejected) rejectedList.push({ kind: k, id: r.id, reason: r._rejected }); }));
  const retryRejected = useCallback(() => {
    setData(cur => { const n = Object.assign({}, cur); KINDS.forEach(k => { n[k] = cur[k].map(r => { if (!r._rejected) return r; const o = Object.assign({}, r); delete o._rejected; return o; }); }); latest.current.data = n; return n; });
    setTimeout(() => doSyncRef.current({ announce: true }), 100);
  }, []);
  const discardRejected = useCallback(() => {
    const gone = [];
    KINDS.forEach(k => latest.current.data[k].forEach(r => { if (r._rejected && PHOTO_KINDS.indexOf(k) >= 0) gone.push(photoKey(k, r.id)); }));
    dropPhotos(gone);
    setData(cur => { const n = Object.assign({}, cur); KINDS.forEach(k => { n[k] = cur[k].filter(r => !r._rejected); }); return n; });
    notify('Rejected records discarded', 'info');
  }, [notify]);
  // tests a server address + access key without saving them (the saved key is restored afterwards)
  const testServer = useCallback(async (url, key) => {
    setApiKey(key || '');
    try {
      const h = await api.health(url);
      // a router page or any other web server can answer 200: only accept this server's health document
      if (!h || typeof h !== 'object' || h.ok !== true || typeof h.service !== 'string') return { ok: false, error: 'Not an IAF safety server (unexpected response)' };
      let keyOk = true;
      if (h && h.auth && h.auth.apiKey) { try { await api.rev(url); } catch (e) { keyOk = false; } }
      return { ok: true, h, keyOk };
    } catch (e) { return { ok: false, error: e.name === 'AbortError' ? 'Timed out' : e.message }; }
    finally { setApiKey(latest.current.settings.apiKey || ''); }
  }, []);

  let pending = 0, rejected = 0;
  KINDS.forEach(k => data[k].forEach(r => { if (r._rejected) rejected++; else if (!r._synced) pending++; }));
  const value = {
    ready, data, surveys: data.surveys, accidents: data.accidents, insights, local, filters, setFilters,
    modFilters, setModFilter, moduleInsights, settings, updateSettings, sync, doSync, pending, rejected, rejectedList, retryRejected, discardRejected,
    addRecord, addSurvey, addAccident, clearDevice, testServer, toast, notify,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useData = () => useContext(Ctx);
