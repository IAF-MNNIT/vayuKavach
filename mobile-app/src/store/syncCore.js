// Pure sync logic shared by the app (DataContext.js) and the Node tests (tests/app-sync.test.mjs).
// No React Native imports here: every function takes the phone's data and returns new data.
//
// Incremental sync (server POST /api/v2/sync):
//  - every record the server stores gets a global sequence number (seq);
//  - the phone remembers `cursor` (the last seq it has) and `epoch` (which copy of the server data it holds);
//  - each request uploads waiting records and downloads the shared records with seq > cursor, at most 500 per
//    reply; while `hasMore` is true the phone asks again;
//  - `reset: true` (or a first sync, cursor 0) means "start from scratch": the phone drops its copy of the
//    server's shared data, keeps only the records still waiting to upload, and rebuilds from the changes.
// Every phone therefore ends up holding exactly the server's shared data, plus its own records not yet uploaded.

export const KINDS = ['surveys', 'accidents', 'mentalSurveys', 'firingSurveys', 'firingReports'];
export const SHARED = ['surveys', 'accidents', 'firingSurveys', 'firingReports'];
export const PRIVATE = ['mentalSurveys'];
export const PHOTO_KINDS = ['accidents', 'firingReports'];
export const BATCH = 200; // server accepts at most 200 records per kind per request
export const SYNC_BUDGET = 8 * 1024 * 1024; // bytes per request (server limit 12 MB): photo-heavy backlogs go in rounds
const EPOCH_RE = /^[0-9a-f]{16}$/;

export const markSynced = list => list.map(r => Object.assign({}, r, { _synced: true }));
export const strip = r => { const o = Object.assign({}, r); delete o._synced; delete o._rejected; return o; };
export const emptyData = () => { const d = {}; KINDS.forEach(k => { d[k] = []; }); return d; };
export const isPending = r => !!r && !r._synced && !r._rejected;

// ---------- sync position ----------
// The position belongs to one server address: pointing the phone at another server starts again from 0.
export const START = Object.freeze({ server: '', cursor: 0, epoch: null });
export function cleanPos(p) {
  if (!p || typeof p !== 'object') return Object.assign({}, START);
  const cursor = Number.isSafeInteger(p.cursor) && p.cursor >= 0 ? p.cursor : 0;
  const epoch = typeof p.epoch === 'string' && EPOCH_RE.test(p.epoch) ? p.epoch : null;
  return { server: typeof p.server === 'string' ? p.server : '', cursor: epoch ? cursor : 0, epoch };
}
const normUrl = u => String(u || '').trim().replace(/\/+$/, '');
export function posFor(pos, serverUrl) {
  const p = cleanPos(pos);
  return p.server === normUrl(serverUrl) ? p : { server: normUrl(serverUrl), cursor: 0, epoch: null };
}

// ---------- upload payload ----------
// Waiting records, photo data attached from their own storage keys (getPhoto), within a byte budget.
// `more` is true when records were left for the next round.
export async function buildPayload(data, getPhoto) {
  const records = {}; let pushed = 0, bytes = 0, more = false;
  for (const k of KINDS) {
    const list = [];
    for (const r of data[k]) {
      if (!isPending(r)) continue;
      if (list.length >= BATCH) { more = true; break; }
      const o = strip(r);
      if (o.photo && o.photo.pending) {
        const b64 = getPhoto ? await getPhoto(k, r.id) : null;
        o.photo = b64 ? { uri: o.photo.uri, base64: b64, mime: o.photo.mime } : { uri: o.photo.uri };
      }
      const size = JSON.stringify(o).length;
      if (pushed + list.length > 0 && bytes + size > SYNC_BUDGET) { more = true; break; }
      bytes += size; list.push(o);
    }
    if (list.length) records[k] = list;
    pushed += list.length;
  }
  return { records, pushed, more };
}

// rejected: [{ kind, id, errors }] -> { kind: { id: reason } }
function rejectedMap(rejected) {
  const m = {};
  (Array.isArray(rejected) ? rejected : []).forEach(x => {
    if (!x || typeof x.kind !== 'string' || typeof x.id !== 'string') return;
    (m[x.kind] = m[x.kind] || {})[x.id] = (Array.isArray(x.errors) ? x.errors : []).join('; ') || 'rejected by server';
  });
  return m;
}
const flag = (r, reason) => Object.assign({}, r, { _rejected: reason });
// a server copy keeps this phone's own photo file path (the server copy has no photo data, only its server path)
function withLocalUri(server, local) {
  if (!local || !local.photo || !local.photo.uri || !server.photo) return server;
  return Object.assign({}, server, { photo: Object.assign({}, server.photo, { uri: local.photo.uri }) });
}

// ---------- apply one v2 reply ----------
// cur: the phone's data now; sent: the payload's records (what this request uploaded); fresh: start from scratch.
// Returns { data, photoKeysDone: [[kind, id]...], nRejected }.
export function applyV2(cur, res, sent, fresh) {
  const acc = res && res.accepted && typeof res.accepted === 'object' ? res.accepted : {};
  const rej = rejectedMap(res && res.rejected);
  const changes = res && res.changes && typeof res.changes === 'object' ? res.changes : {};
  const next = Object.assign({}, cur); const photoDone = []; let nRejected = 0;
  // only records this request really sent are marked: a record added while the request was running stays waiting
  const sentIds = {};
  KINDS.forEach(k => { sentIds[k] = new Set(((sent && sent[k]) || []).map(r => r.id)); });

  for (const k of SHARED) {
    const accSet = new Set((Array.isArray(acc[k]) ? acc[k] : []).filter(id => sentIds[k].has(id)));
    if (PHOTO_KINDS.indexOf(k) >= 0) accSet.forEach(id => photoDone.push([k, id]));
    let list = cur[k];
    if (fresh) list = list.filter(r => !r._synced); // the server copy is rebuilt from `changes`
    list = list.map(r => {
      if (r._synced) return r;
      if (accSet.has(r.id)) {
        const o = Object.assign({}, r, { _synced: true });
        if (o.photo && o.photo.pending) o.photo = { uri: o.photo.uri, mime: o.photo.mime };
        return o;
      }
      if (sentIds[k].has(r.id) && rej[k] && rej[k][r.id] !== undefined) { nRejected++; return flag(r, rej[k][r.id]); }
      return r;
    });
    const incoming = Array.isArray(changes[k]) ? changes[k] : [];
    if (incoming.length) {
      list = list.slice();
      const at = new Map(); list.forEach((r, i) => at.set(r.id, i));
      for (const s of incoming) {
        if (!s || typeof s.id !== 'string') continue;
        const i = at.get(s.id);
        const rec = Object.assign({}, withLocalUri(s, i === undefined ? null : list[i]), { _synced: true });
        if (i === undefined) { at.set(s.id, list.length); list.push(rec); } else list[i] = rec;
      }
    }
    next[k] = list;
  }
  for (const k of PRIVATE) {
    // upload-only: once the server holds a response it is removed from the phone
    const accSet = new Set((Array.isArray(acc[k]) ? acc[k] : []).filter(id => sentIds[k].has(id)));
    next[k] = cur[k].filter(r => !accSet.has(r.id)).map(r => {
      if (sentIds[k].has(r.id) && rej[k] && rej[k][r.id] !== undefined) { nRejected++; return flag(r, rej[k][r.id]); }
      return r;
    });
  }
  return { data: next, photoDone, nRejected };
}

// ---------- apply one reply of the original full sync (servers without /api/v2/sync) ----------
export function applyLegacy(cur, res, sent) {
  const stored = res && res.stored && typeof res.stored === 'object' ? res.stored : {};
  const rej = rejectedMap(res && res.rejected);
  const next = Object.assign({}, cur); const photoDone = []; let nRejected = 0;
  PHOTO_KINDS.forEach(k => (stored[k] || []).forEach(id => photoDone.push([k, id])));
  const sentIds = {};
  KINDS.forEach(k => { sentIds[k] = new Set(((sent && sent[k]) || []).map(r => r.id)); });
  for (const k of SHARED) {
    if (!Array.isArray(res[k])) continue;
    const mine = new Map(); cur[k].forEach(r => mine.set(r.id, r));
    const server = res[k].map(s => Object.assign({}, withLocalUri(s, mine.get(s.id)), { _synced: true }));
    const onServer = new Set(res[k].map(r => r.id));
    const leftover = cur[k].filter(r => !r._synced && !onServer.has(r.id)).map(r => {
      if (sentIds[k].has(r.id) && rej[k] && rej[k][r.id] !== undefined) { nRejected++; return flag(r, rej[k][r.id]); }
      return r;
    });
    next[k] = server.concat(leftover);
  }
  for (const k of PRIVATE) {
    const done = new Set(stored[k] || []);
    next[k] = cur[k].filter(r => !done.has(r.id)).map(r => {
      if (sentIds[k].has(r.id) && rej[k] && rej[k][r.id] !== undefined) { nRejected++; return flag(r, rej[k][r.id]); }
      return r;
    });
  }
  return { data: next, photoDone, nRejected };
}

// Is the reply a usable v2 reply? (a proxy or an old server could answer something else)
export function validV2(res) {
  return !!res && typeof res === 'object' && res.ok === true && Number.isSafeInteger(res.cursor) && res.cursor >= 0
    && typeof res.hasMore === 'boolean' && typeof res.epoch === 'string' && EPOCH_RE.test(res.epoch)
    && !!res.changes && typeof res.changes === 'object';
}
