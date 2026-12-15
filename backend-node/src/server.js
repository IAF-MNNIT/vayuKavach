// IAF Safety API (Express). Bridges the React Native app <-> MongoDB <-> Java analytics engine.
// Modules: road safety (surveys + accident reports), mental health (surveys only),
// inadvertent firing (surveys + incident reports). Each module's data is kept apart.
//
// Sync: every stored record gets a global sequence number (seq) from one in-order write queue (store.js).
//  - POST /api/v2/sync  incremental: the phone sends { cursor, records } and gets every shared record with
//    seq > cursor (at most 500 per reply, hasMore says "ask again"). Every phone converges to identical data.
//  - POST /api/sync     the original full sync, kept unchanged for app builds that do not use v2 yet.
//  - GET  /api/rev      the latest seq, for the app's periodic "anything new?" check (every 15 minutes).
//
// Security model (see README "Security" and docs/AUTHENTICATION.md):
//  - API_KEY (optional env): when set, every /api route except /api/health needs header X-API-Key.
//  - Sign-in: mobile number and one-time password (signin.js). Every other /api route needs a live session,
//    header "Authorization: Bearer <token>" (sessions.js). Accounts are never linked to surveys or reports.
//  - Nothing here is for administrators. The admin portal has its own API on its own port (adminApi.js), its own
//    sign-in and its own sessions; being an administrator gives no extra rights in the app.
//  - Records are whitelisted + validated, insert-only (never overwritten or deleted through the API),
//    photos must be real JPEG/PNG.
//  - Mental-health responses are upload-only: they are never sent back to anyone, only aggregated
//    statistics are, and results are suppressed below a minimum group size.
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('./config');
const db = require('./db');
const store = require('./store');
const secrets = require('./secrets');
const { checkJava } = require('./javaBridge');
const { clean } = require('./validate');
const auth = require('./auth');
const users = require('./users');
const sessions = require('./sessions');
const signin = require('./signin');
const insights = require('./insights');
const migrate = require('./migrate');
const admins = require('./admin/admins');
const audit = require('./admin/audit');
const otp = require('./otp');
const mobiles = require('./mobile');
const { cleanProfile } = require('./profile');
const { wrap, isObj, safeEq, limiter, jsonOnly, requestLog, notFound, errorHandler } = require('./http');

const { PORT, API_KEY, CORS_ORIGIN, UPLOADS } = cfg;
const MAX_PER_KIND = 200; // records per kind per sync request
const V2_PAGE = 500; // records per v2 sync reply
const { SHARED, PRIVATE } = store;
const PHOTO_RE = /^[A-Za-z0-9_-]+\.(jpg|png)$/;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', cfg.TRUST_PROXY ? 1 : false); // see config.js: only behind the HTTPS proxy
app.set('case sensitive routing', true); // '/api/insights/MENTAL' or '/api/MENTALSURVEYS' must not match the real routes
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
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

const writeLimit = limiter(120, 'write'); // all record writes share one budget per client

// ---------- access key and session ----------
function requireKey(req, res, next) {
  if (!API_KEY || req.path === '/api/health') return next();
  if (safeEq(req.get('X-API-Key') || '', API_KEY)) return next();
  return res.status(401).json({ error: 'Missing or invalid API key' });
}
const OPEN = ['/api/health', '/api/auth/otp/request', '/api/auth/otp/verify', '/api/auth/register'].concat(signin.RETIRED);
// the signed-in account for a request, or why there is none: { user, sid } | { expired } | { inactive } | null
async function accountOf(req) {
  const s = await sessions.readApp(auth.bearer(req));
  if (!s || s.expired) return s;
  const u = await users.byId(s.userId);
  if (u && u.status !== 'active') return { inactive: true };
  return u && !s.ended ? { user: u, sid: s.sid } : null;
}
const requireAuth = wrap(async (req, res, next) => {
  if (!req.path.startsWith('/api/') && !req.path.startsWith('/uploads/')) return next();
  if (OPEN.indexOf(req.path) >= 0) return next();
  const a = await accountOf(req);
  if (a && a.user) { req.user = a.user; req.sid = a.sid; return next(); }
  if (a && a.expired) return res.status(401).json({ error: 'Your session has ended. Please sign in again.', code: 'SESSION_EXPIRED' });
  if (a && a.inactive) return res.status(401).json({ error: 'This account has been deactivated. Please contact your unit administrator.', code: 'ACCOUNT_INACTIVE' });
  return res.status(401).json({ error: 'Please sign in', code: 'AUTH_REQUIRED' });
});

app.use(requestLog);
// rate limit and access key are checked BEFORE any body is parsed, so unauthorised clients cannot make the server parse large bodies
app.use('/api', limiter(600));
app.use(requireKey);
app.use(requireAuth); // session checked before any body is parsed, too
app.use(jsonOnly); // then bodies are parsed with a size cap
app.use(['/api/sync', '/api/v2/sync'], express.json({ limit: '12mb', strict: true })); // batches of records, may include photos
app.use(['/api/accidents', '/api/firingReports'], express.json({ limit: '4mb', strict: true })); // one report + photo
app.use(express.json({ limit: '256kb', strict: true }));                                       // everything else
app.use('/uploads', limiter(300), (req, res, next) => (req.user ? next() : res.status(401).end()),
  express.static(UPLOADS, { dotfiles: 'deny', index: false, setHeaders: r => r.setHeader('Content-Disposition', 'inline') }));

// Health is reachable without a key or login (Docker uses it), but only reveals counts / engine details to
// signed-in callers. 503 while the database cannot be reached.
app.get('/api/health', wrap(async (req, res) => {
  const keyOk = !API_KEY || safeEq(req.get('X-API-Key') || '', API_KEY);
  const a = { apiKey: !!API_KEY, login: true, method: 'mobile-otp' };
  const dbOk = await db.ping();
  const who = keyOk && dbOk ? await accountOf(req).catch(() => null) : null;
  const base = { ok: dbOk, service: 'iaf-safety-api', version: cfg.VERSION, db: { ok: dbOk }, auth: a, time: new Date().toISOString() };
  if (!who || !who.user) return res.status(dbOk ? 200 : 503).json(base);
  const java = await checkJava();
  await store.refreshEpoch();
  res.json(Object.assign(base, { rev: store.getRev(), epoch: store.getEpoch(), counts: await store.safeCounts(), java: { available: java.available, version: java.version, jar: java.jar } }));
}));

// ---------- signing in (signin.js) ----------
app.post('/api/auth/otp/request', limiter(cfg.OTP.maxPerIpPerMinute, 'otp'), limiter(cfg.OTP.maxPerIpPerHour, 'otp-hour', 3600000), wrap(async (req, res) => res.json(await signin.requestCode(req.body))));
app.post('/api/auth/otp/verify', limiter(60, 'otp-verify'), wrap(async (req, res) => res.json(await signin.verifyCode(req.body))));
app.post('/api/auth/register', limiter(30, 'register'), wrap(async (req, res) => res.status(201).json(await signin.register(req.body))));
app.post('/api/auth/logout', wrap(async (req, res) => { await sessions.end(req.sid); res.json({ ok: true }); }));
app.get('/api/auth/me', (req, res) => res.json({ user: users.appView(req.user) }));
app.patch('/api/auth/me', wrap(async (req, res) => {
  const p = cleanProfile(req.body, true);
  if (p.errors.length) return res.status(400).json({ error: p.errors[0], errors: p.errors });
  res.json({ user: users.appView(await users.change(req.user.id, { set: p.value }, null, { status: 'active' })) });
}));
// the e-mail and password sign-in of app versions before 2.0
app.all(signin.RETIRED, (req, res) => res.status(410).json({ error: signin.RETIRED_MESSAGE, code: 'UPDATE_REQUIRED' }));

app.get('/api/rev', wrap(async (req, res) => { await store.refreshEpoch(); res.json({ rev: store.getRev(), epoch: store.getEpoch(), counts: await store.safeCounts() }); }));
app.get('/api/schema', (req, res) => res.sendFile(path.join(cfg.DATA_DIR, 'surveySchema.json')));

// ---------- records ----------
// strip photo payloads and service IDs before sending records back to devices
function outboundOne(kind, r) {
  if (kind !== 'accidents' && kind !== 'firingReports') return r;
  const o = Object.assign({}, r); delete o.serviceId;
  if (o.photo) o.photo = { uri: o.photo.uri || '', serverPath: o.photo.serverPath || null, uploaded: !!o.photo.uploaded };
  return o;
}
const outbound = (kind, list) => list.map(r => outboundOne(kind, r));
// Photos are written to UPLOADS just before their record is inserted (inside the write queue, so only records
// that are really new ever write a file); removePhoto undoes that if the database write fails.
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
function removePhoto(rec) {
  const sp = rec && rec.photo && typeof rec.photo.serverPath === 'string' ? rec.photo.serverPath : '';
  const name = sp.startsWith('/uploads/') ? sp.slice('/uploads/'.length) : '';
  if (PHOTO_RE.test(name)) { try { fs.unlinkSync(path.join(UPLOADS, name)); } catch (e) { /* already gone */ } }
}
const HAS_PHOTO = ['accidents', 'firingReports'];
async function ingest(kind, list) {
  const ok = [], rejected = [];
  let nRejected = 0;
  for (const r of list) {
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
  const photos = HAS_PHOTO.indexOf(kind) >= 0;
  const res = await store.insertNew(kind, ok, photos ? r => savePhoto(kind, r) : null, photos ? removePhoto : null);
  return { added: res.added, known: res.known, rejected };
}

const KIND_RE = '(surveys|accidents|mentalSurveys|firingSurveys|firingReports)';
// mental-health responses go in, never out: there is no way to read them back, for anyone
app.get(`/api/:kind${KIND_RE}`, wrap(async (req, res) => {
  if (PRIVATE.indexOf(req.params.kind) >= 0) return res.status(403).json({ error: 'Mental-health responses are anonymous and are never shown. Only group statistics are available.' });
  res.json(outbound(req.params.kind, await store.list(req.params.kind)));
}));
app.post(`/api/:kind${KIND_RE}`, writeLimit, wrap(async (req, res) => {
  const r = await ingest(req.params.kind, [req.body]);
  if (r.rejected.length) return res.status(400).json({ error: 'Validation failed', errors: r.rejected[0].errors });
  res.status(r.added.length ? 201 : 200).json({ ok: true, id: (r.added[0] || r.known[0]), duplicate: !r.added.length, rev: store.getRev() });
}));

// Original two-way sync (kept for app builds without v2): the app pushes records it created offline and gets
// back the complete shared datasets (never the mental-health responses) plus the ids the server now holds.
app.post('/api/sync', writeLimit, wrap(async (req, res) => {
  const body = req.body;
  if (!isObj(body)) return res.status(400).json({ error: 'Body must be a JSON object' });
  for (const kind of store.KINDS) {
    const list = body[kind];
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list)) return res.status(400).json({ error: kind + ' must be an array' });
    if (list.length > MAX_PER_KIND) return res.status(413).json({ error: `At most ${MAX_PER_KIND} ${kind} per request` });
  }
  const accepted = {}, stored = {}, rejected = [];
  for (const kind of store.KINDS) {
    const list = body[kind];
    if (!Array.isArray(list)) continue;
    const r = await ingest(kind, list);
    accepted[kind] = r.added.length; stored[kind] = r.added.concat(r.known);
    r.rejected.forEach(x => rejected.push(Object.assign({ kind }, x)));
  }
  const out = { ok: true, rev: store.getRev(), accepted, stored, rejected: rejected.slice(0, 50), counts: await store.counts() };
  for (const kind of SHARED) out[kind] = outbound(kind, await store.list(kind));
  res.json(out);
}));

// Incremental sync.
//   request : { cursor: <int >= 0>, epoch?: <string from the last reply>, records?: { <kind>: [records...] } }
//   reply   : { ok, accepted: { <kind>: [ids] }, rejected: [...], changes: { <shared kind>: [records...] },
//               cursor, hasMore, reset, epoch, rev }
// The phone saves `cursor` (and `epoch`) after storing `changes`, and asks again while hasMore is true.
// reset: true means the server's data was wiped since the phone's last sync: the phone must drop its copy of
// the shared data before applying `changes` (which then start from the beginning).
const EPOCH_RE = /^[0-9a-f]{16}$/;
app.post('/api/v2/sync', writeLimit, wrap(async (req, res) => {
  const body = req.body;
  if (!isObj(body)) return res.status(400).json({ error: 'Body must be a JSON object' });
  const cursor = body.cursor;
  if (typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 0) return res.status(400).json({ error: 'cursor must be a whole number from 0 upward' });
  if (body.epoch !== undefined && body.epoch !== null && !(typeof body.epoch === 'string' && EPOCH_RE.test(body.epoch))) return res.status(400).json({ error: 'epoch is invalid' });
  const recs = body.records === undefined || body.records === null ? {} : body.records;
  if (!isObj(recs)) return res.status(400).json({ error: 'records must be an object' });
  for (const kind of Object.keys(recs)) {
    if (store.KINDS.indexOf(kind) < 0) return res.status(400).json({ error: 'Unknown record kind: ' + kind.slice(0, 40) });
    if (!Array.isArray(recs[kind])) return res.status(400).json({ error: kind + ' must be an array' });
    if (recs[kind].length > MAX_PER_KIND) return res.status(413).json({ error: `At most ${MAX_PER_KIND} ${kind} per request` });
  }
  await store.refreshEpoch();
  const accepted = {}, rejected = [];
  for (const kind of store.KINDS) {
    if (!recs[kind]) continue;
    const r = await ingest(kind, recs[kind]);
    accepted[kind] = r.added.concat(r.known);
    r.rejected.forEach(x => rejected.push(Object.assign({ kind }, x)));
  }
  const reset = (typeof body.epoch === 'string' && body.epoch !== store.getEpoch()) || cursor > store.getRev();
  const page = await store.changesSince(reset ? 0 : cursor, V2_PAGE);
  const changes = {}; SHARED.forEach(k => { changes[k] = []; });
  page.changes.forEach(d => changes[d.kind].push(outboundOne(d.kind, d.data)));
  res.json({ ok: true, accepted, rejected: rejected.slice(0, 50), changes, cursor: page.cursor, hasMore: page.hasMore, reset, epoch: store.getEpoch(), rev: store.getRev() });
}));

// ---------- insights (Java engine, insights.js) ----------
app.get('/api/insights', wrap(async (req, res) => res.json(await insights.road(req.query))));
app.get('/api/insights/:module(mental|firing)', wrap(async (req, res) => res.json(await insights.generic(req.params.module, req.query))));

app.use(notFound);
app.use(errorHandler);

// ---------- start / developer reset ----------
function deletePhotos() {
  if (!fs.existsSync(UPLOADS)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(UPLOADS)) if (PHOTO_RE.test(f)) { fs.unlinkSync(path.join(UPLOADS, f)); n++; }
  return n;
}

// what the person starting the server should know about the two sign-ins
function signinNotes(sup) {
  const L = [], o = otp.status();
  if (o.testMode) L.push(`!! TEST MODE (NODE_ENV=${cfg.NODE_ENV}): every one-time password is the fixed test code and no SMS is sent.`, '!! Never use these settings for real data.');
  else L.push(o.ready ? 'One-time passwords: sent through the SMSC' : 'One-time passwords: the SMSC is NOT SET UP (SMSC_ENDPOINT, SMSC_API_KEY): nobody can sign in yet');
  if (!o.testMode && /^http:/i.test(cfg.SMSC.endpoint)) L.push('   SMSC_ENDPOINT uses http://: codes travel unencrypted to the SMSC. Use https:// if the SMSC offers it.');
  const n = mobiles.mask(cfg.SUPREME_ADMIN_MOBILE);
  if (sup.state === 'unset') L.push('Admin portal: no Supreme Admin. Set SUPREME_ADMIN_MOBILE_NUMBER and restart.');
  else if (sup.state === 'mismatch') L.push(`Admin portal: SUPREME_ADMIN_MOBILE_NUMBER (${n}) is not the number of the present Supreme Admin, who can no longer sign in.`, '   Run "npm run supreme-admin -- --transfer" to move the role to the new number.');
  else L.push(`Admin portal: Supreme Admin ${n}${sup.admin && sup.admin.passwordHash ? '' : ' has no password yet: run "npm run supreme-admin"'}`);
  return L;
}

async function main() {
  cfg.check();
  await db.connect();
  await store.init();
  if (process.argv.includes('--reset-only')) {
    await store.resetAll();
    const n = deletePhotos();
    console.log(`All records deleted and ${n} uploaded photo(s) removed. Accounts are kept. Phones will download the data again from the start.`);
    await db.close();
    process.exit(0);
  }
  await migrate.assertCurrent();
  await secrets.init();
  const moved = await audit.recover(); // log entries of changes made just before the server stopped last time
  if (moved) console.log(`  activity log: ${moved} waiting entr${moved === 1 ? 'y' : 'ies'} written`);
  const sup = await admins.ensureSupreme();
  fs.mkdirSync(UPLOADS, { recursive: true });

  const listen = (a, port, host) => new Promise((ok, no) => { const srv = a.listen(port, host, () => ok(srv)); srv.on('error', no); });
  const servers = [await listen(require('./adminApi').app, cfg.ADMIN_API_PORT, cfg.ADMIN_API_HOST), await listen(app, PORT, '0.0.0.0')];
  const ips = []; Object.values(os.networkInterfaces()).forEach(l => (l || []).forEach(i => { if (i.family === 'IPv4' && !i.internal) ips.push(i.address); }));
  const [java, c, u, ad] = await Promise.all([checkJava(), store.safeCounts(), users.counts(), admins.counts()]);
  console.log(`\n  Vayu Kavach API ${cfg.VERSION} running`);
  if (fs.existsSync('/.dockerenv')) {
    // inside a container its own addresses are not reachable from phones: point at the host instead
    console.log('  In Docker:        phones use http://<this server\'s IP address>:<PORT from .env, default 4000>');
    console.log('  Check:            http://<server IP>:<PORT>/api/health');
  } else {
    console.log(`  Local:            http://localhost:${PORT}/api/health`);
    console.log(`  Android emulator: http://10.0.2.2:${PORT}`);
    ips.forEach(ip => console.log(`  Phone on Wi-Fi:   http://${ip}:${PORT}`));
    console.log(`  Admin API:        http://${cfg.ADMIN_API_HOST}:${cfg.ADMIN_API_PORT}/api/admin (for the vayuKavachAdmin portal)`);
  }
  console.log(`  Database: ${cfg.MONGODB_DB} · seq ${store.getRev()} · epoch ${store.getEpoch()}`);
  console.log(`  Data: road ${c.surveys} surveys / ${c.accidents} accidents · mental ${c.mentalSurveys} surveys · firing ${c.firingSurveys} surveys / ${c.firingReports} reports`);
  console.log(`  Java: ${java.available ? java.version : 'NOT FOUND'} · JAR ${java.jar ? 'ready' : 'not built yet: run analytics-java\\build.ps1'}`);
  console.log(`  Accounts: ${u.active} active, ${u.inactive} deactivated${u.withoutMobile ? `, ${u.withoutMobile} without a mobile number` : ''} · ${ad.total} administrator${ad.total === 1 ? '' : 's'}`);
  console.log(`  Sessions: ${Math.round(cfg.SESSION_SECONDS / 60)} min · keys from ${secrets.source()} · access key ${API_KEY ? 'required' : 'not set'}`);
  signinNotes(sup).forEach(l => console.log('  ' + l));
  console.log('');

  // docker stop / Ctrl+C: stop taking requests, let queued writes finish, then close the database
  let stopping = false;
  const stop = sig => {
    if (stopping) return; stopping = true;
    console.log(`  ${sig}: shutting down`);
    servers.forEach(s => s.close());
    setTimeout(() => process.exit(0), 8000).unref();
    store.drain().then(() => db.close()).finally(() => process.exit(0));
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

main().catch(e => {
  console.error('\n  Could not start: ' + (e && e.message ? e.message : e) + '\n');
  process.exit(1);
});
