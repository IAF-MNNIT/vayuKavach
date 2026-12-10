// IAF Safety API (Express). Bridges the React Native app <-> JSON storage <-> Java analytics engine.
// Modules: road safety (surveys + accident reports), mental health (surveys only),
// inadvertent firing (surveys + incident reports). Each module's data is stored separately.
//
// Security model (see README "Security"):
//  - API_KEY (optional env): when set, every /api route except /api/health needs header X-API-Key.
//  - ADMIN_TOKEN (optional env): required (header X-Admin-Token) for reset, delete, raw mental-health
//    records and their CSV export. When unset, those admin routes are disabled.
//  - Records are whitelisted + validated, insert-only (never overwritten), photos must be real JPEG/PNG.
//  - Mental-health responses are upload-only: they are never sent back to devices, only aggregated
//    statistics are, and results are suppressed below a minimum group size.
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const { runEngine, checkJava } = require('./javaBridge');
const { clean } = require('./validate');

const PORT = Number(process.env.PORT || 4000);
const API_KEY = process.env.API_KEY || '';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const CORS_ORIGIN = process.env.CORS_ORIGIN || ''; // e.g. http://localhost:8081 for the web build; empty = no CORS
const UPLOADS = path.join(store.DATA_DIR, 'uploads');
const MAX_PER_KIND = 200; // records per kind per sync request
const SHARED = ['surveys', 'accidents', 'firingSurveys', 'firingReports']; // returned to devices on sync
const PRIVATE = ['mentalSurveys']; // upload-only
const MODULES = {
  mental: { schema: path.join(store.DATA_DIR, 'mentalSchema.json'), surveys: 'mentalSurveys', reports: null },
  firing: { schema: path.join(store.DATA_DIR, 'firingSchema.json'), surveys: 'firingSurveys', reports: 'firingReports' },
};
const groupOptions = {};
for (const m of Object.keys(MODULES)) {
  const sc = JSON.parse(fs.readFileSync(MODULES[m].schema, 'utf8'));
  const ff = sc.analytics.filterField; let opts = [];
  sc.sections.forEach(s => s.questions.forEach(q => { if (q.id === ff) opts = q.options; }));
  groupOptions[m] = ['all'].concat(opts);
}
const ROAD_RANKS = ['all', 'Officers', 'Airmen'];
const ROAD_COMMANDS = ['all', 'WAC', 'SWAC', 'CAC', 'EAC', 'SAC', 'TC', 'MC'];

// deletes every stored record and every uploaded photo (photos are only ever named <id>.jpg / <id>.png)
function resetAll() {
  store.ensure(true);
  try { fs.unlinkSync(path.join(store.DATA_DIR, 'mentalSurveys.published.json')); } catch (e) { /* not there */ }
  if (fs.existsSync(UPLOADS)) for (const f of fs.readdirSync(UPLOADS)) if (/^[A-Za-z0-9_-]+\.(jpg|png)$/.test(f)) fs.unlinkSync(path.join(UPLOADS, f));
}
if (process.argv.includes('--reset-only')) { resetAll(); console.log('All data and uploaded photos deleted (road seed files are empty unless regenerated).'); process.exit(0); }
store.ensure(false);
if (!fs.existsSync(UPLOADS)) fs.mkdirSync(UPLOADS, { recursive: true });

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);
app.set('case sensitive routing', true); // '/api/insights/MENTAL' or '/api/MENTALSURVEYS' must not match the real routes
// async handlers: hand any error to the JSON error handler instead of crashing the process
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
process.on('unhandledRejection', e => console.error('  unhandled rejection:', e && e.message ? e.message : e));

// ---------- security headers ----------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; frame-ancestors 'none'");
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});
// ---------- CORS: off unless an origin is configured ----------
app.use((req, res, next) => {
  if (CORS_ORIGIN && req.headers.origin === CORS_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key, X-Admin-Token');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

// ---------- rate limiting (fixed 1-minute window per client IP) ----------
const hits = new Map();
function limiter(max) {
  return (req, res, next) => {
    const now = Date.now(); const key = (req.socket.remoteAddress || '?') + '|' + max;
    let h = hits.get(key);
    if (!h || now - h.start > 60000) { h = { start: now, n: 0 }; hits.set(key, h); }
    if (++h.n > max) { res.setHeader('Retry-After', '60'); return res.status(429).json({ error: 'Too many requests, slow down' }); }
    next();
  };
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (now - h.start > 120000) hits.delete(k); }, 60000).unref();

// ---------- auth ----------
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function requireKey(req, res, next) {
  if (!API_KEY || req.path === '/api/health') return next();
  if (safeEq(req.get('X-API-Key') || '', API_KEY)) return next();
  return res.status(401).json({ error: 'Missing or invalid API key' });
}
function requireAdmin(req, res, next) {
  if (!ADMIN_TOKEN) return res.status(403).json({ error: 'Admin actions are disabled on this server (set ADMIN_TOKEN to enable them)' });
  if (safeEq(req.get('X-Admin-Token') || '', ADMIN_TOKEN)) return next();
  return res.status(403).json({ error: 'Invalid admin token' });
}

app.use((req, res, next) => { const t = Date.now(); res.on('finish', () => console.log(`${req.method} ${req.path} -> ${res.statusCode} (${Date.now() - t} ms)`)); next(); });
// rate limit and access key are checked BEFORE any body is parsed, so unauthorised clients cannot make the server parse large bodies
app.use('/api', limiter(600));
app.use(requireKey);
// write endpoints only accept JSON bodies (415 otherwise), then parse them with a size cap
app.use((req, res, next) => {
  if ((req.method === 'POST' || req.method === 'PUT') && req.path.startsWith('/api/') && req.path !== '/api/reset' && !req.is('application/json')) return res.status(415).json({ error: 'Content-Type must be application/json' });
  next();
});
app.use('/api/sync', express.json({ limit: '12mb', strict: true }));            // batches of records, may include photos
app.use(['/api/accidents', '/api/firingReports'], express.json({ limit: '4mb', strict: true })); // one report + photo
app.use(express.json({ limit: '256kb', strict: true }));                           // everything else
app.use('/uploads', limiter(300), (req, res, next) => { if (API_KEY && !safeEq(req.get('X-API-Key') || '', API_KEY)) return res.status(401).end(); next(); },
  express.static(UPLOADS, { dotfiles: 'deny', index: false, setHeaders: r => r.setHeader('Content-Disposition', 'inline') }));

const counts = () => { const c = {}; store.KINDS.forEach(k => { c[k] = store.read(k).length; }); return c; };

// Health is reachable without a key, but only reveals counts / engine details to authorised callers
app.get('/api/health', wrap(async (req, res) => {
  const authorised = !API_KEY || safeEq(req.get('X-API-Key') || '', API_KEY);
  if (!authorised) return res.json({ ok: true, service: 'iaf-safety-api', auth: { apiKey: true }, time: new Date().toISOString() });
  const java = await checkJava();
  res.json({ ok: true, service: 'iaf-safety-api', rev: store.getRev(), counts: counts(), java: { available: java.available, version: java.version, jar: java.jar }, auth: { apiKey: !!API_KEY }, time: new Date().toISOString() });
}));
app.get('/api/rev', (req, res) => res.json({ rev: store.getRev(), counts: counts() }));
app.get('/api/schema', (req, res) => res.sendFile(path.join(store.DATA_DIR, 'surveySchema.json')));

// strip photo payloads and service IDs before sending records back to devices
function outbound(kind, list) {
  if (kind !== 'accidents' && kind !== 'firingReports') return list;
  return list.map(r => {
    const o = Object.assign({}, r); delete o.serviceId;
    if (o.photo) o.photo = { uri: o.photo.uri || '', serverPath: o.photo.serverPath || null, uploaded: !!o.photo.uploaded };
    return o;
  });
}
function savePhoto(kind, rec) {
  if (rec.photo && rec.photo.base64) {
    const ext = rec.photo.mime === 'image/png' ? 'png' : 'jpg';
    // the kind is part of the name: ids are only unique per kind, so a record of another kind with the same id
    // must never replace this photo (id is already whitelisted to [A-Za-z0-9_-])
    const name = kind + '-' + rec.id.replace(/[^A-Za-z0-9_-]/g, '') + '.' + ext;
    fs.writeFileSync(path.join(UPLOADS, name), Buffer.from(rec.photo.base64, 'base64'));
    rec.photo = { uri: rec.photo.uri || '', serverPath: '/uploads/' + name, uploaded: true };
  }
  return rec;
}
function ingest(kind, records) {
  const ok = [], rejected = [];
  let nRejected = 0;
  for (const r of records) {
    const v = clean(kind, r);
    if (v.errors.length) {
      const rid = r && typeof r.id === 'string' ? r.id.slice(0, 64) : null;
      // log a few per request for the administrator (id made log-safe: it was not validated)
      if (++nRejected <= 3) console.warn(`  rejected ${kind} ${String(rid).replace(/[^A-Za-z0-9_-]/g, '?')}: ${v.errors.slice(0, 3).join('; ')}`);
      if (rejected.length < 50) rejected.push({ id: rid, errors: v.errors.slice(0, 5) });
      continue;
    }
    ok.push(v.rec);
  }
  if (nRejected > 3) console.warn(`  ... ${nRejected - 3} more ${kind} rejected in this request`);
  // only new ids are stored (and only their photos written): existing records are never overwritten.
  // A repeated id inside one batch keeps its first copy, so a later duplicate cannot replace the photo file.
  const existing = new Set(store.read(kind).map(r => r.id)); const seen = new Set();
  const fresh = ok.filter(r => !existing.has(r.id) && !seen.has(r.id) && seen.add(r.id)).map(r => (kind === 'accidents' || kind === 'firingReports') ? savePhoto(kind, r) : r);
  const res = store.insertNew(kind, fresh);
  const known = ok.filter(r => existing.has(r.id)).map(r => r.id).concat(res.known);
  return { added: res.added, known, rejected };
}

const KIND_RE = '(surveys|accidents|mentalSurveys|firingSurveys|firingReports)';
app.get(`/api/:kind${KIND_RE}`, (req, res, next) => (PRIVATE.indexOf(req.params.kind) >= 0 ? requireAdmin(req, res, next) : next()),
  (req, res) => res.json(PRIVATE.indexOf(req.params.kind) >= 0 ? store.read(req.params.kind) : outbound(req.params.kind, store.read(req.params.kind))));
app.post(`/api/:kind${KIND_RE}`, limiter(120), (req, res) => {
  const r = ingest(req.params.kind, [req.body]);
  if (r.rejected.length) return res.status(400).json({ error: 'Validation failed', errors: r.rejected[0].errors });
  res.status(r.added.length ? 201 : 200).json({ ok: true, id: (r.added[0] || r.known[0]), duplicate: !r.added.length, rev: store.getRev() });
});
app.delete(`/api/:kind${KIND_RE}/:id`, requireAdmin, (req, res) => {
  const rec = store.read(req.params.kind).find(r => r.id === req.params.id);
  const ok = store.remove(req.params.kind, req.params.id);
  // a deleted report takes its photo with it
  const sp = ok && rec && rec.photo && typeof rec.photo.serverPath === 'string' ? rec.photo.serverPath : '';
  if (/^\/uploads\/[A-Za-z0-9_-]+\.(jpg|png)$/.test(sp)) { try { fs.unlinkSync(path.join(UPLOADS, path.basename(sp))); } catch (e) { /* already gone */ } }
  res.json({ ok, rev: store.getRev() });
});

// Two-way sync: the app pushes records it created offline; gets back the merged shared datasets
// (never the mental-health responses) plus the ids the server now holds, so the app can mark them synced.
app.post('/api/sync', limiter(120), (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Body must be a JSON object' });
  const accepted = {}, stored = {}, rejected = [];
  for (const kind of store.KINDS) {
    const list = body[kind];
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list)) return res.status(400).json({ error: kind + ' must be an array' });
    if (list.length > MAX_PER_KIND) return res.status(413).json({ error: `At most ${MAX_PER_KIND} ${kind} per request` });
    const r = ingest(kind, list);
    accepted[kind] = r.added.length; stored[kind] = r.added.concat(r.known);
    r.rejected.forEach(x => rejected.push(Object.assign({ kind }, x)));
  }
  const out = { ok: true, rev: store.getRev(), accepted, stored, rejected: rejected.slice(0, 50), counts: counts() };
  for (const kind of SHARED) out[kind] = outbound(kind, store.read(kind));
  res.json(out);
});

// ---------- insights (Java engine) ----------
// Mental-health results are computed only over complete batches of MENTAL_BATCH responses (oldest first), so the
// published figures change only when several new responses have arrived: comparing the dashboard before and after
// one person submits reveals nothing about that person's answers.
const MENTAL_BATCH = 5;
const PUBLISHED_MENTAL = path.join(store.DATA_DIR, 'mentalSurveys.published.json');
function publishedMental() {
  const all = store.read('mentalSurveys');
  const body = JSON.stringify(all.slice(0, all.length - (all.length % MENTAL_BATCH)));
  let cur = null; try { cur = fs.readFileSync(PUBLISHED_MENTAL, 'utf8'); } catch (e) { /* first time */ }
  if (cur !== body) { fs.writeFileSync(PUBLISHED_MENTAL + '.tmp', body); fs.renameSync(PUBLISHED_MENTAL + '.tmp', PUBLISHED_MENTAL); }
  return PUBLISHED_MENTAL;
}
function intDays(v) { const d = Number(v || 0); return [0, 30, 90].indexOf(d) >= 0 ? d : null; }
app.get('/api/insights', wrap(async (req, res) => {
  const rank = req.query.rank || 'all', command = req.query.command || 'all', days = intDays(req.query.days);
  if (ROAD_RANKS.indexOf(rank) < 0 || ROAD_COMMANDS.indexOf(command) < 0 || days === null) return res.status(400).json({ error: 'Invalid filter' });
  try {
    const out = await runEngine({ module: 'road', rev: store.getRev(), rank, command, days, files: { surveys: store.FILES.surveys, accidents: store.FILES.accidents } });
    res.json(Object.assign({ rev: store.getRev() }, out));
  } catch (e) { console.error(e.message); res.status(503).json({ error: 'Analytics engine unavailable', hint: 'The app will fall back to its on-device engine.' }); }
}));
app.get('/api/insights/:module(mental|firing)', wrap(async (req, res) => {
  const m = req.params.module, M = MODULES[m];
  if (!M) return res.status(404).json({ error: 'Not found' });
  const group = typeof req.query.group === 'string' ? req.query.group : 'all', days = intDays(req.query.days);
  if (groupOptions[m].indexOf(group) < 0 || days === null) return res.status(400).json({ error: 'Invalid filter' });
  // mental health: no filtered views (comparing them could isolate a person), and results are published in batches
  if (m === 'mental' && (group !== 'all' || days !== 0)) return res.status(400).json({ error: 'Mental-health results are not available by group or period (privacy)' });
  const surveysFile = m === 'mental' ? publishedMental() : store.FILES[M.surveys];
  try {
    const out = await runEngine({ module: m, rev: store.getRev(), group, days, files: { schema: M.schema, surveys: surveysFile, reports: M.reports ? store.FILES[M.reports] : null } });
    res.json(Object.assign({ rev: store.getRev() }, out));
  } catch (e) { console.error(e.message); res.status(503).json({ error: 'Analytics engine unavailable', hint: 'The app will fall back to its on-device engine.' }); }
}));

// ---------- CSV export (formula-injection safe) ----------
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = Array.isArray(v) ? v.join('; ') : (typeof v === 'object' ? JSON.stringify(v) : String(v));
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheets from executing formulas
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(rows) {
  const keys = []; rows.forEach(r => Object.keys(r).forEach(k => { if (keys.indexOf(k) < 0 && k !== 'photo' && k !== 'serviceId') keys.push(k); }));
  return [keys.map(csvCell).join(',')].concat(rows.map(r => keys.map(k => csvCell(r[k])).join(','))).join('\n');
}
app.get(`/api/export/:kind${KIND_RE}.csv`, (req, res, next) => (PRIVATE.indexOf(req.params.kind) >= 0 ? requireAdmin(req, res, next) : next()), (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${req.params.kind}.csv"`);
  res.send(toCsv(store.read(req.params.kind)));
});
app.post('/api/reset', requireAdmin, (req, res) => { resetAll(); res.json({ ok: true, rev: store.getRev(), counts: counts() }); });

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
// JSON errors only: never leak stack traces (e.g. malformed JSON bodies, payload too large)
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || err.statusCode || 500;
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: status === 413 ? 'Payload too large' : status === 400 ? 'Malformed request' : 'Server error' });
});

app.listen(PORT, '0.0.0.0', async () => {
  const ips = []; Object.values(os.networkInterfaces()).forEach(l => (l || []).forEach(i => { if (i.family === 'IPv4' && !i.internal) ips.push(i.address); }));
  const java = await checkJava(); const c = counts();
  console.log('\n  IAF Safety API running');
  console.log(`  Local:            http://localhost:${PORT}/api/health`);
  console.log(`  Android emulator: http://10.0.2.2:${PORT}`);
  ips.forEach(ip => console.log(`  Phone on Wi-Fi:   http://${ip}:${PORT}`));
  console.log(`  Data: road ${c.surveys} surveys / ${c.accidents} accidents · mental ${c.mentalSurveys} surveys · firing ${c.firingSurveys} surveys / ${c.firingReports} reports`);
  console.log(`  Java: ${java.available ? java.version : 'NOT FOUND'} · JAR ${java.jar ? 'ready' : 'not built yet: run analytics-java\\build.ps1'}`);
  console.log(`  API key: ${API_KEY ? 'required' : 'not set (open on this network)'} · Admin actions: ${ADMIN_TOKEN ? 'enabled' : 'disabled'}\n`);
});
