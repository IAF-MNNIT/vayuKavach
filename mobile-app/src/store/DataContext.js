// Offline-first data store: AsyncStorage on the device + sync with backend-node (Java engine).
// Five independent collections (one per module and record type). Shared collections follow the server through
// incremental sync (see syncCore.js); mental-health responses are upload-only and leave the device once the
// server has them.
//
// Nothing is sent or downloaded without a live session (AuthContext.js reports it through onSession). While there
// is one, the phone syncs when something happens: signing in, submitting, pulling to refresh, opening the app again.
// By itself it only looks for other phones' records every 15 minutes (the server's polling interval), and repeats
// an upload that failed after growing pauses until nothing is waiting.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { analyze, ENGINE_VERSION } from '../engine';
import { analyzeModule } from '../engine/generic';
import { api, setApiKey, hasSession } from './api';
import { SIGNED_OUT, syncError, retryMinutes } from './authCore';
import { MODULES } from '../modules';
import { present } from '../display';
import seedSurveys from '../data/seedSurveys.json';
import seedAccidents from '../data/seedAccidents.json';
import { KINDS, SHARED, PHOTO_KINDS, START, markSynced, emptyData, isPending, cleanPos, posFor, buildPayload, applyV2, applyLegacy, validV2 } from './syncCore';

export { KINDS };
const MAX_ROUNDS = 20; // requests per sync run (500 changes each); a bigger backlog continues in the next run
const keyOf = kind => 'iaf.' + kind + '.v1';
const RECHECK_MS = 60000; // opening the app again within a minute of the last contact does not ask the server again
const K_SYNC = 'iaf.sync.v2'; // { server, cursor, epoch }: how far this phone has followed the server's changes
// Photos waiting for upload are stored under their own keys, never inside the collection rows:
// Android's AsyncStorage cannot read a row larger than ~2 MB, so rows must stay small.
const PHOTO_PREFIX = 'iaf.photo.';
const photoKey = (kind, id) => PHOTO_PREFIX + kind + '.' + id;
const K_SETTINGS = 'iaf.settings.v1';
// the last mental-health statistics the server published (group results only, never responses): shown offline
const K_MENTAL_PUBLISHED = 'iaf.mental.published.v1';
export const DEFAULT_SERVER = Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
const Ctx = createContext(null);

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
  // mental health: { data, at } = the server's published statistics and when they were received
  const [mentalPublished, setMentalPublished] = useState(null);
  const [toast, setToast] = useState(null);
  const [tick, setTick] = useState(Date.now());
  const busy = useRef(false);
  const again = useRef(false); // a sync was requested while another was running: run once more afterwards
  const saved = useRef({});
  const blocked = useRef({}); // stored copies that could not be read: they are never overwritten
  const photos = useRef(new Map()); // photoKey -> base64 of photos waiting for upload (memory copy of the storage keys)
  const lastWarn = useRef(0);
  const pos = useRef(Object.assign({}, START)); // sync position (persisted only after the data it describes)
  const [posTick, setPosTick] = useState(0);
  const savedPos = useRef(null);
  const writes = useRef(Promise.resolve());
  const legacyServer = useRef(false); // the server has no /api/v2/sync (older version): use the full sync
  const [poll, setPoll] = useState(0); // seconds between regular checks; 0 = nobody is signed in
  const retry = useRef({ n: 0, timer: null }); // repeating an upload that failed
  const contact = useRef(0); // when the server last answered
  const latest = useRef({});
  latest.current = { data, settings, filters, modFilters, sync };
  // every change to the data goes through here, so the sync always reads the newest copy
  const commit = useCallback(fn => { const next = fn(latest.current.data); latest.current.data = next; setData(next); return next; }, []);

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
      try { const raw = await AsyncStorage.getItem(K_SYNC); if (raw) { let p = null; try { p = JSON.parse(raw); } catch (e) { /* corrupt: start from 0 */ } pos.current = cleanPos(p); savedPos.current = raw; } }
      catch (e) { /* unreadable: start from 0, the first sync downloads everything again */ }
      try { const raw = await AsyncStorage.getItem(K_MENTAL_PUBLISHED); const p = raw ? JSON.parse(raw) : null; if (p && p.data && p.data.survey) setMentalPublished(p); }
      catch (e) { /* missing or corrupt: fetched again at the next sync */ }
      latest.current.data = d;
      setData(d);
      setReady(true);
      if (unreadable) notify('Some saved records could not be read; they were left untouched on this phone', 'warning');
    })();
  }, []);
  // persist only the collections that changed; a failed write is retried at the next change and reported.
  // The sync position is saved only after the data it describes is on disk: if the app stops in between, the
  // phone downloads those changes again (harmless, records merge by id) instead of skipping them.
  useEffect(() => {
    if (!ready) return;
    const jobs = [];
    KINDS.forEach(k => {
      if (blocked.current[k]) return;
      const json = JSON.stringify(data[k]);
      if (saved.current[k] !== json) {
        const prev = saved.current[k]; saved.current[k] = json;
        jobs.push(AsyncStorage.setItem(keyOf(k), json).then(() => true, () => { if (saved.current[k] === json) saved.current[k] = prev; warnStorage(); return false; }));
      }
    });
    const posJson = JSON.stringify(pos.current);
    const sharedBlocked = SHARED.some(k => blocked.current[k]); // its data is not being saved: never move the position
    writes.current = writes.current.then(() => Promise.all(jobs)).then(oks => {
      if (sharedBlocked || !oks.every(Boolean) || savedPos.current === posJson) return;
      return AsyncStorage.setItem(K_SYNC, posJson).then(() => { savedPos.current = posJson; }, () => {});
    });
  }, [data, ready, posTick]);
  useEffect(() => {
    if (ready && !blocked.current.settings) AsyncStorage.setItem(K_SETTINGS, JSON.stringify(settings)).catch(() => {});
    setApiKey(settings.apiKey || '');
    legacyServer.current = false; // another server (or an updated one): try the incremental sync again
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
  // records the server rejected stay on the phone for the user to fix, but they are not part of the statistics
  const valid = list => list.some(r => r._rejected) ? list.filter(r => !r._rejected) : list;
  const local = useMemo(() => {
    if (!ready) return null;
    return analyze(valid(data.surveys), valid(data.accidents), Object.assign({}, filters, { now: tick }));
  }, [data.surveys, data.accidents, filters, ready, tick]);
  const localFiring = useMemo(() => ready ? analyzeModule(MODULES.firing.schema, valid(data.firingSurveys), valid(data.firingReports), Object.assign({}, modFilters.firing, { now: tick }), ENGINE_VERSION) : null,
    [data.firingSurveys, data.firingReports, modFilters.firing, ready, tick]);
  // Mental health is never analysed on the phone: the only statistics shown are the ones the server publishes
  // (complete batches of 5 responses). Responses waiting here to upload would otherwise show up in the charts,
  // and on a shared phone that would reveal what someone just answered. Until the first download: no results.
  const noMental = useMemo(() => analyzeModule(MODULES.mental.schema, [], [], { group: 'all', days: 0, now: 0 }, ENGINE_VERSION), []);

  // a remote (Java) result is used only while it matches the current filters and the current local data
  const sigOf = useCallback((m, d) => {
    const M = MODULES[m]; const dd = d || latest.current.data;
    const n = k => dd[k].filter(r => !r._rejected).length;
    return [n(M.surveys), M.reports ? n(M.reports) : 0].join(':');
  }, []);
  const filterKeyOf = (m, f) => m === 'road' ? `${f.rankGroup}|${f.command}|${f.days}` : `${f.group}|${f.days}`;
  const pick = (m, localRes, f) => { const r = remote[m]; return r && r.key === filterKeyOf(m, f) && r.sig === sigOf(m, data) ? r.data : localRes; };
  // present() hides the metrics the screens no longer show (see src/display.js)
  const insights = present(pick('road', local, filters), 'road');
  const mentalInsights = present(mentalPublished ? mentalPublished.data : noMental, 'mental');
  const moduleInsights = m => m === 'mental' ? mentalInsights : m === 'firing' ? present(pick('firing', localFiring, modFilters.firing), 'firing') : insights;

  // ---------- server sync ----------
  const fetchRemote = useCallback(async (base, m) => {
    if (!hasSession()) return;
    const { filters: f, modFilters: mf } = latest.current;
    const flt = m === 'road' ? f : mf[m];
    const sig = sigOf(m); // the data the request describes: a record added meanwhile makes this result stale
    try {
      const res = m === 'road' ? await api.insights(base, flt) : await api.moduleInsights(base, m, flt);
      if (m === 'mental') {
        if (!res || !res.survey) return;
        // keep group results only (older servers also sent each respondent's index score)
        const data = Object.assign({}, res, { survey: Object.assign({}, res.survey, { indices: (res.survey.indices || []).map(ix => { const o = Object.assign({}, ix); delete o.values; return o; }) }) });
        const p = { data, at: Date.now() };
        setMentalPublished(p);
        AsyncStorage.setItem(K_MENTAL_PUBLISHED, JSON.stringify(p)).catch(() => {});
        return;
      }
      setRemote(r => Object.assign({}, r, { [m]: { key: filterKeyOf(m, flt), sig, data: res } }));
      if (m === 'road') setSync(s => Object.assign({}, s, { java: true }));
    } catch (e) {
      if (m === 'mental' || !hasSession()) return; // keep the last published statistics
      setRemote(r => Object.assign({}, r, { [m]: null }));
      if (m === 'road') setSync(s => Object.assign({}, s, { java: false, message: 'Server reachable, Java engine unavailable: using on-device engine' }));
    }
  }, [sigOf]);

  const doSync = useCallback(async (opts = {}) => {
    const { settings: st } = latest.current;
    if (!st.serverUrl) return false;
    // no session: records stay on the device until someone signs in (they are never tied to the account)
    if (!hasSession()) { setSync(s => Object.assign({}, s, { status: 'offline', message: SIGNED_OUT })); return false; }
    if (busy.current) { again.current = true; return false; }
    busy.current = true;
    clearTimeout(retry.current.timer);
    setSync(s => Object.assign({}, s, { status: 'syncing', message: 'Syncing…' }));
    try {
      let pushed = 0, nRej = 0, rev = null, more = true, rounds = 0;
      while (more) {
        if (++rounds > MAX_ROUNDS) { again.current = true; break; } // continue in a new run (keeps the UI responsive)
        // waiting records, photos attached from their own keys, within a byte budget (the rest goes next round)
        const p = await buildPayload(latest.current.data, getPhoto);
        let out = null;
        if (!legacyServer.current) {
          const at = posFor(pos.current, st.serverUrl);
          let res = null;
          try { res = await api.syncV2(st.serverUrl, { cursor: at.cursor, epoch: at.epoch || undefined, records: p.records }); }
          catch (e) { if (e && e.status === 404) legacyServer.current = true; else throw e; }
          if (res) {
            if (!validV2(res)) throw new Error('Unexpected reply from server');
            const fresh = res.reset === true || at.cursor === 0; // first sync or server data replaced: rebuild
            commit(cur => { out = applyV2(cur, res, p.records, fresh); return out.data; });
            pos.current = { server: at.server, cursor: res.cursor, epoch: res.epoch }; setPosTick(t => t + 1);
            rev = res.rev; more = res.hasMore || p.more;
          }
        }
        if (legacyServer.current) {
          const res = await api.sync(st.serverUrl, p.records);
          commit(cur => { out = applyLegacy(cur, res, p.records); return out.data; });
          rev = res.rev; more = p.more;
        }
        // the server now holds these records' photos: their local upload copies can go
        dropPhotos(out.photoDone.map(([k, id]) => photoKey(k, id)));
        pushed += p.pushed; nRej += out.nRejected;
      }
      contact.current = Date.now(); retry.current.n = 0;
      setSync({ status: 'online', message: `Synced · ${new Date().toLocaleTimeString('en-IN')}`, lastSync: Date.now(), serverRev: rev, java: latest.current.sync.java });
      if (nRej) notify(`${nRej} ${nRej === 1 ? 'record was' : 'records were'} rejected by server validation; kept on this device`, 'warning');
      else if (opts.announce && pushed) notify(`Uploaded ${pushed} ${pushed === 1 ? 'record' : 'records'} to the command server`);
      await Promise.all(['road', 'mental', 'firing'].map(m => fetchRemote(st.serverUrl, m)));
      return true;
    } catch (e) {
      setSync(s => Object.assign({}, s, { status: 'offline', message: syncError(e) }));
      if (hasSession() && hasPending()) retry.current.timer = setTimeout(() => doSyncRef.current(), retryMinutes(retry.current.n++) * 60000);
      return false;
    } finally {
      busy.current = false;
      if (again.current) { again.current = false; setTimeout(() => doSyncRef.current(), 100); }
    }
  }, [fetchRemote, notify, commit]);
  const doSyncRef = useRef(doSync); doSyncRef.current = doSync;
  const hasPending = () => KINDS.some(k => latest.current.data[k].some(isPending));

  // Reported by AuthContext.js: a session started (seconds between regular checks) or is over (0).
  const onSession = useCallback(seconds => {
    setPoll(seconds);
    if (seconds) return;
    clearTimeout(retry.current.timer); retry.current.n = 0;
    setSync(s => Object.assign({}, s, { status: 'offline', message: SIGNED_OUT }));
  }, []);

  // "Anything new?": one small request. The full sync follows only when another device changed the data (the server
  // is past this phone's position, or its data was replaced), after a lost connection, or with records waiting.
  const check = useCallback(async () => {
    const { settings: st, sync: sy } = latest.current;
    if (!st.serverUrl || busy.current || !hasSession()) return;
    if (sy.status !== 'online' || hasPending()) { doSyncRef.current(); return; }
    try {
      const r = await api.rev(st.serverUrl);
      contact.current = Date.now();
      const at = posFor(pos.current, st.serverUrl);
      if (legacyServer.current ? r.rev !== sy.serverRev : (!r || r.rev !== at.cursor || r.epoch !== at.epoch)) doSyncRef.current();
    } catch (e) { setSync(s => Object.assign({}, s, { status: 'offline', message: syncError(e) })); }
  }, []);
  const watching = ready && settings.autoSync && poll > 0;
  useEffect(() => {
    if (!watching) return undefined;
    const id = setInterval(check, poll * 1000);
    const sub = AppState.addEventListener('change', st => { if (st === 'active' && Date.now() - contact.current > RECHECK_MS) check(); });
    return () => { clearInterval(id); sub.remove(); };
  }, [watching, poll]);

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
        commit(cur => Object.assign({}, cur, { [kind]: cur[kind].map(x => x.id === rec.id && x.photo && x.photo.pending ? Object.assign({}, x, { photo: { uri: x.photo.uri, localOnly: true } }) : x) }));
      });
    }
    // commit updates the snapshot the sync reads right away, so the immediate sync below includes this record
    commit(cur => Object.assign({}, cur, { [kind]: cur[kind].concat([r2]) }));
    // the server's result no longer covers this module's data (mental health: the published batches still stand)
    const m = Object.keys(MODULES).find(k => MODULES[k].surveys === kind || MODULES[k].reports === kind);
    if (m && m !== 'mental') setRemote(r => Object.assign({}, r, { [m]: null }));
    setTick(Date.now());
    setTimeout(() => doSync({ announce: true }), 50);
  }, [doSync, commit]);
  const addSurvey = useCallback(rec => addRecord('surveys', rec), [addRecord]);
  const addAccident = useCallback(rec => addRecord('accidents', rec), [addRecord]);
  const setModFilter = useCallback((m, patch) => setModFilters(f => Object.assign({}, f, { [m]: Object.assign({}, f[m], patch) })), []);
  // clears this device only: server data is managed by the administrator (npm run reset-data)
  const clearDevice = useCallback(async () => {
    commit(() => emptyData()); setRemote({ road: null, mental: null, firing: null });
    setMentalPublished(null); AsyncStorage.removeItem(K_MENTAL_PUBLISHED).catch(() => {});
    // forget the sync position so the shared data downloads again from the start
    pos.current = Object.assign({}, START); setPosTick(t => t + 1);
    setSync(s => Object.assign({}, s, { serverRev: null }));
    try { await AsyncStorage.multiRemove(Object.keys(MODULES).map(k => MODULES[k].draftKey)); } catch (e) { /* ignore */ }
    try { const keys = await AsyncStorage.getAllKeys(); dropPhotos(keys.filter(k => k.indexOf(PHOTO_PREFIX) === 0)); } catch (e) { /* ignore */ }
    photos.current.clear();
    notify('All data on this device was deleted', 'info');
    if (latest.current.settings.serverUrl) setTimeout(() => doSyncRef.current(), 300);
  }, [notify, commit]);
  const updateSettings = useCallback(p => { blocked.current.settings = false; setSettings(s => Object.assign({}, s, p)); }, []);
  // records the server rejected stay on the device; the user can retry them (e.g. after a server update) or discard them
  const rejectedList = [];
  KINDS.forEach(k => data[k].forEach(r => { if (r._rejected) rejectedList.push({ kind: k, id: r.id, reason: r._rejected }); }));
  const retryRejected = useCallback(() => {
    commit(cur => { const n = Object.assign({}, cur); KINDS.forEach(k => { n[k] = cur[k].map(r => { if (!r._rejected) return r; const o = Object.assign({}, r); delete o._rejected; return o; }); }); return n; });
    setTimeout(() => doSyncRef.current({ announce: true }), 100);
  }, [commit]);
  const discardRejected = useCallback(() => {
    const gone = [];
    KINDS.forEach(k => latest.current.data[k].forEach(r => { if (r._rejected && PHOTO_KINDS.indexOf(k) >= 0) gone.push(photoKey(k, r.id)); }));
    dropPhotos(gone);
    commit(cur => { const n = Object.assign({}, cur); KINDS.forEach(k => { n[k] = cur[k].filter(r => !r._rejected); }); return n; });
    notify('Rejected records discarded', 'info');
  }, [notify, commit]);
  // tests a server address + access key without saving them (the saved key is restored afterwards); the session is
  // only ever shown to the server it belongs to (api.js)
  const testServer = useCallback(async (url, key) => {
    setApiKey(key || '');
    try {
      const h = await api.health(url);
      // a router page or any other web server can answer 200: only accept this server's health document
      if (!h || typeof h !== 'object' || h.ok !== true || typeof h.service !== 'string') return { ok: false, error: 'Not an IAF safety server (unexpected response)' };
      let keyOk = true;
      // a refusal with a code is about signing in, so the key itself was accepted
      if (h.auth && h.auth.apiKey) { try { await api.rev(url); } catch (e) { keyOk = e.status === 401 && !!e.code; } }
      return { ok: true, h, keyOk, otp: !!(h.auth && h.auth.method === 'mobile-otp') };
    } catch (e) { return { ok: false, error: e.name === 'AbortError' ? 'Timed out' : e.message }; }
    finally { setApiKey(latest.current.settings.apiKey || ''); }
  }, []);

  let pending = 0, rejected = 0;
  KINDS.forEach(k => data[k].forEach(r => { if (r._rejected) rejected++; else if (!r._synced) pending++; }));
  // mental health at a glance: responses waiting on this phone, and what the server has received and published
  const pub = mentalPublished ? mentalPublished.data : null;
  const mental = {
    pending: data.mentalSurveys.filter(r => !r._rejected).length,
    published: pub && pub.survey ? pub.survey.n || 0 : null, // null: not downloaded yet
    received: pub && typeof pub.received === 'number' ? pub.received : null, // older servers do not say
    batch: pub && pub.publishBatch ? pub.publishBatch : 5,
    at: mentalPublished ? mentalPublished.at : null,
  };
  const value = {
    ready, data, surveys: data.surveys, accidents: data.accidents, insights, local, filters, setFilters,
    modFilters, setModFilter, moduleInsights, mental, settings, updateSettings, sync, doSync, onSession, poll, pending, rejected, rejectedList, retryRejected, discardRejected,
    addRecord, addSurvey, addAccident, clearDevice, testServer, toast, notify,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useData = () => useContext(Ctx);
