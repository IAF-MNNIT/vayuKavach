// The admin API, used by the vayuKavachAdmin portal. It runs in the same process and on the same data as the phone
// API (server.js) but listens on its own port (ADMIN_API_PORT), which is never published to the phones' network:
// the portal's web server passes /api/admin/* on to it.
//
// Every route is declared with route(), which says who may call it. Nothing is decided in the portal: whatever it
// shows or hides, the checks below are the ones that count, and they read the administrator's current status and
// permissions from the database for every request.
//   'open'            no session needed (the two steps before one exists, and signing out)
//   'password'        a session that has passed the one-time password and still needs the password
//   'own-password'    signed in, or signed in with an assigned password that must be changed first
//   'signed-in'       any administrator, for their own account and the parts of the dashboard they may see
//   <permission id>   an administrator who holds that permission (admin/permissions.js)
const express = require('express');
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const db = require('./db');
const store = require('./store');
const users = require('./users');
const settings = require('./settings');
const otp = require('./otp');
const { checkJava } = require('./javaBridge');
const { COMMANDS, cleanProfile } = require('./profile');
const { parseIso } = require('./validate');
const { wrap, isObj, fail, limiter, jsonOnly, requestLog, notFound, errorHandler } = require('./http');
const P = require('./admin/permissions');
const admins = require('./admin/admins');
const audit = require('./admin/audit');
const signin = require('./admin/signin');
const userAdmin = require('./admin/userAdmin');
const recordAdmin = require('./admin/recordAdmin');
const statistics = require('./admin/statistics');
const exportsOut = require('./admin/exports');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', cfg.ADMIN_TRUST_PROXY ? 1 : false); // the portal's web server, see config.js
app.set('case sensitive routing', true);
app.set('query parser', 'simple');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(requestLog);
app.use(limiter(600, 'admin'));
// A browser names the page a request comes from. Anything that changes something must come from the portal itself
// (together with the SameSite cookie and the CSRF token of the session, admin/signin.js).
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.get('Origin'), site = req.get('Sec-Fetch-Site');
  let host = null; try { host = origin ? new URL(origin).host : null; } catch (e) { /* not an address: refused below */ }
  if ((origin && host !== req.get('Host')) || (site && site !== 'same-origin')) return res.status(403).json({ error: 'Requests from other sites are not allowed', code: 'ORIGIN' });
  next();
});
app.use(jsonOnly);
app.use(express.json({ limit: '64kb', strict: true }));

// ---------- declaring routes ----------
const ROUTES = []; // { method, path, access }: the tests check from this list that no route is left unguarded
const STAGES = { 'password': ['password'], 'own-password': ['change', 'full'], 'signed-in': ['full'] };
function route(method, p, access, ...handlers) {
  const permission = P.DEFS.has(access) ? access : null;
  if (!permission && access !== 'open' && !STAGES[access]) throw new Error('route without a valid access rule: ' + p);
  ROUTES.push({ method, path: p, access });
  const guards = [];
  if (access !== 'open') guards.push(signin.requireStage(permission ? STAGES['signed-in'] : STAGES[access]));
  if (permission) {
    guards.push(wrap(async (req, res, next) => {
      if (req.me.can(permission)) return next();
      await audit.denied(req.ctx, P.DEFS.get(permission), method.toUpperCase() + ' ' + p);
      throw fail(403, 'FORBIDDEN', 'You do not have permission to do this', { permission });
    }));
  }
  const last = handlers.pop();
  app[method]('/api/admin' + p, ...guards, ...handlers, wrap(async (req, res) => {
    const out = await last(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  }));
}
const body = req => (isObj(req.body) ? req.body : {});
const ID = kind => `:id(${kind}-[A-Za-z0-9_-]{6,40})`;

// ---------- reading query strings ----------
const one = v => (typeof v === 'string' ? v : undefined); // a repeated parameter counts as missing
function paging(q) {
  const n = (v, def, max) => { const x = /^\d{1,7}$/.test(one(v) || '') ? Number(v) : def; return Math.min(Math.max(x, 1), max); };
  return { page: n(q.page, 1, 1000000), pageSize: n(q.pageSize, 25, 100) };
}
const searchOf = q => (one(q.search) || '').trim().slice(0, 80) || null;
function choice(q, name, allowed) {
  const v = one(q[name]);
  if (v === undefined || v === '') return null;
  if (allowed.indexOf(v) < 0) throw fail(400, 'BAD_FILTER', `Unknown ${name}`);
  return v;
}
function time(q, name) {
  const v = one(q[name]);
  if (v === undefined || v === '') return null;
  const t = parseIso(v);
  if (!isFinite(t)) throw fail(400, 'BAD_FILTER', `${name} must be a date and time`);
  return new Date(t).toISOString();
}

// ============================== signing in ==============================
const perMinute = (n, name) => limiter(n, 'admin-' + name);
const view = async me => Object.assign(signin.sessionView(me), { pollingIntervalSeconds: (await settings.get()).pollingIntervalSeconds });

// what the sign-in page needs to know before anybody is signed in
route('get', '/auth/config', 'open', () => ({ otp: { digits: otp.DIGITS, ready: otp.status().ready, testMode: otp.testMode }, sessionSeconds: cfg.ADMIN_SESSION_SECONDS }));
route('post', '/auth/otp/request', 'open', perMinute(cfg.OTP.maxPerIpPerMinute, 'otp'), limiter(cfg.OTP.maxPerIpPerHour, 'admin-otp-hour', 3600000), async req => Object.assign(await signin.requestCode(body(req)), { message: 'If this number belongs to an administrator, a code has been sent to it.' }));
route('post', '/auth/otp/verify', 'open', perMinute(60, 'verify'), (req, res) => signin.verifyCode(req, res, body(req)));
route('post', '/auth/password', 'password', perMinute(60, 'password'), (req, res) => signin.password(req, res, body(req)));
route('post', '/auth/change-password', 'own-password', perMinute(60, 'password'), (req, res) => signin.changePassword(req, res, body(req)));
route('post', '/auth/logout', 'open', async (req, res) => { await signin.signOut(req, res); return { ok: true }; });
// the portal asks this when it opens: 401 means "show the sign-in page"
route('get', '/auth/session', 'own-password', req => view(req.me));

// ============================== own account ==============================
route('patch', '/account', 'signed-in', async req => {
  const p = cleanProfile(body(req), true), u = req.me.user;
  if (p.errors.length) throw fail(400, 'INVALID', p.errors[0], { errors: p.errors });
  const changed = Object.keys(p.value).filter(k => p.value[k] !== u[k]);
  if (changed.length) {
    req.me.user = await users.change(u.id, { set: Object.fromEntries(changed.map(k => [k, p.value[k]])) },
      audit.entry(req.ctx, 'user.edit', userAdmin.target(u), { own: true, changes: changed.map(k => ({ field: k, from: u[k] || null, to: p.value[k] })) })) || u;
  }
  return view(req.me);
});
route('get', '/permissions', 'signed-in', req => ({ groups: P.describe(req.me.admin) }));

// ============================== dashboard ==============================
// Each part is filled in only when the administrator may see it. Every figure is counted or computed for this
// request from the stored data; nothing is estimated.
route('get', '/dashboard', 'signed-in', async req => {
  const can = req.me.can, out = { generatedAt: new Date().toISOString() };
  if (can('users.view') || can('stats.view')) out.users = await users.counts();
  if (can('admins.view') || can('stats.view')) out.admins = await admins.counts();
  if (can('stats.view')) {
    const counts = await store.counts();
    const kinds = { road: ['surveys', 'accidents'], mental: ['mentalSurveys', null], firing: ['firingSurveys', 'firingReports'] };
    out.modules = await Promise.all(Object.keys(kinds).map(async m => {
      const [s, r] = kinds[m], base = { id: m, title: statistics.TITLES[m], surveys: counts[s], reports: r ? counts[r] : null };
      try {
        const x = await statistics.result(m, {}), rep = x.accident || x.incident;
        return Object.assign(base, { insights: x.insights, trend: rep && rep.trend ? { months: rep.trend.months, counts: rep.trend.counts, last30: rep.trend.last30, prev30: rep.trend.prev30 } : null, published: m === 'mental' ? (x.survey && x.survey.n) || 0 : null, publishBatch: x.publishBatch || null });
      } catch (e) { if (e.code !== 'ENGINE_UNAVAILABLE') throw e; return Object.assign(base, { engineUnavailable: true }); }
    }));
  }
  if (can('audit.view')) out.activity = (await audit.list({}, 1, 8)).items;
  return out;
});

// ============================== users ==============================
const STATUSES = ['active', 'inactive', 'removed', 'nomobile'];
const userFilter = q => ({ search: searchOf(q), status: choice(q, 'status', STATUSES), command: choice(q, 'command', COMMANDS), sort: choice(q, 'sort', Object.keys(users.SORTS)) });
route('get', '/users', 'users.view', async req => {
  const f = userFilter(req.query), p = paging(req.query);
  await audit.viewed(req.ctx, 'user.list', null);
  const r = await users.list(f, p.page, p.pageSize);
  return Object.assign({ items: r.items.map(users.adminView), total: r.total, commands: COMMANDS }, p);
});
route('post', '/users', 'users.create', async (req, res) => { res.status(201); return userAdmin.create(req.ctx, body(req)); });
route('get', '/users/export', 'users.export', async (req, res) => {
  const format = exportsOut.parseFormat(one(req.query.format)), f = userFilter(req.query);
  await audit.record(req.ctx, 'user.export', { type: 'user', id: null, label: 'User list' }, { format, filters: f });
  async function* rows() { for await (const u of users.each(f)) yield userAdmin.EXPORT.map(c => c[1](u)); }
  await exportsOut.send(res, { name: 'users', format, tables: [{ title: 'Users', columns: userAdmin.EXPORT.map(c => ({ label: c[0], type: 'text', width: 22 })), rows: rows() }] });
});
route('get', '/users/' + ID('USR'), 'users.view', async req => {
  const u = await userAdmin.detail(req.params.id);
  await audit.viewed(req.ctx, 'user.view', userAdmin.target(u));
  return u;
});
route('patch', '/users/' + ID('USR'), 'users.edit', req => userAdmin.edit(req.ctx, req.me, req.params.id, body(req)));
route('post', '/users/' + ID('USR') + '/activate', 'users.status', req => userAdmin.setStatus(req.ctx, req.params.id, true));
route('post', '/users/' + ID('USR') + '/deactivate', 'users.status', req => userAdmin.setStatus(req.ctx, req.params.id, false, body(req).reason));
route('delete', '/users/' + ID('USR'), 'users.remove', async req => { await userAdmin.remove(req.ctx, req.params.id, body(req).reason); return { ok: true }; });

// ============================== administrators ==============================
// admin/admins.js checks the right to act on this particular administrator and to give these permissions
route('get', '/admins', 'admins.view', async () => ({ items: await admins.list() }));
route('post', '/admins', 'admins.create', async (req, res) => { const a = await admins.create(req.ctx, body(req)); res.status(201); return a; });
// a POST, so that the mobile number does not end up in the address of a request
route('post', '/admins/lookup', 'admins.create', perMinute(30, 'lookup'), async req => {
  const { user } = await admins.candidate(body(req).mobile);
  return { name: user.name, rank: user.rank, unit: user.unit, serviceNo: user.serviceNo, mobile: user.mobile };
});
route('get', '/admins/' + ID('ADM'), 'admins.view', async req => {
  const a = await admins.get(req.params.id);
  await audit.viewed(req.ctx, 'admin.view', { type: 'admin', id: a.id, label: `${a.name} (${a.mobile || 'no number'})` });
  return a;
});
route('put', '/admins/' + ID('ADM') + '/permissions', 'admins.permissions', req => admins.setPermissions(req.ctx, req.params.id, body(req).permissions));
route('post', '/admins/' + ID('ADM') + '/activate', 'admins.status', req => admins.setStatus(req.ctx, req.params.id, true));
route('post', '/admins/' + ID('ADM') + '/deactivate', 'admins.status', req => admins.setStatus(req.ctx, req.params.id, false));
route('post', '/admins/' + ID('ADM') + '/password', 'admins.password', req => admins.setPassword(req.ctx, req.params.id, body(req).password));
route('delete', '/admins/' + ID('ADM'), 'admins.remove', async req => { await admins.remove(req.ctx, req.params.id); return { ok: true }; });

// ============================== statistics ==============================
const MODULE = ':module(road|mental|firing)';
const statsTarget = m => ({ type: 'statistics', id: m, label: statistics.TITLES[m] });
const statsFilter = (m, q) => (m === 'road' ? { rank: one(q.rank), command: one(q.command), days: one(q.days) } : { group: one(q.group), days: one(q.days) });
route('get', '/stats/schemas', 'stats.view', () => ({ schemas: statistics.SCHEMAS, filters: require('./insights').filters }));
route('get', '/stats/' + MODULE, 'stats.view', async req => {
  const m = req.params.module;
  await audit.viewed(req.ctx, 'stats.view', statsTarget(m));
  return statistics.result(m, statsFilter(m, req.query));
});
route('get', '/stats/' + MODULE + '/export', 'stats.export', async (req, res) => {
  const m = req.params.module, format = exportsOut.parseFormat(one(req.query.format), ['xlsx', 'csv', 'json']), f = statsFilter(m, req.query);
  const out = await statistics.result(m, f); // an unknown filter or a missing engine fails here, before the log entry
  await audit.record(req.ctx, 'stats.export', statsTarget(m), { format, filters: f });
  if (format !== 'json') return exportsOut.send(res, { name: 'statistics-' + m, format, tables: statistics.tables(m, out) });
  exportsOut.start(res, 'statistics-' + m, format);
  res.end(JSON.stringify(out, null, 2));
});

// ============================== survey and report records ==============================
const KIND = ':kind(surveys|accidents|firingSurveys|firingReports)'; // never mentalSurveys
const recordFilter = q => ({ search: searchOf(q), from: time(q, 'from'), to: time(q, 'to') });
const recordTarget = k => ({ type: 'records', id: k, label: recordAdmin.of(k).label });
route('get', '/records', 'records.view', () => ({ kinds: recordAdmin.describe() }));
const PHOTO_RE = /^(?:accidents|firingReports)-[A-Za-z0-9_-]{3,64}\.(?:jpg|png)$/;
route('get', '/records/photo/:name', 'records.view', async (req, res) => {
  const name = req.params.name, file = path.join(cfg.UPLOADS, name);
  if (!PHOTO_RE.test(name) || !fs.existsSync(file)) throw fail(404, 'NOT_FOUND', 'Photo not found');
  await audit.viewed(req.ctx, 'record.photo', { type: 'photo', id: name, label: name });
  res.setHeader('Content-Type', name.endsWith('.png') ? 'image/png' : 'image/jpeg');
  await new Promise((ok, no) => fs.createReadStream(file).on('error', no).pipe(res).on('finish', ok).on('close', ok));
});
route('get', '/records/' + KIND, 'records.view', async req => {
  const k = req.params.kind, p = paging(req.query), f = recordFilter(req.query);
  await audit.viewed(req.ctx, 'record.list', recordTarget(k));
  return Object.assign(await recordAdmin.list(k, f, p.page, p.pageSize), p);
});
route('get', '/records/' + KIND + '/export', 'records.export', async (req, res) => {
  const k = req.params.kind, format = exportsOut.parseFormat(one(req.query.format)), f = recordFilter(req.query);
  await audit.record(req.ctx, 'record.export', recordTarget(k), { format, filters: f });
  await exportsOut.send(res, { name: k, format, tables: [recordAdmin.table(k, f)] });
});

// ============================== activity log ==============================
const auditFilter = q => ({ action: choice(q, 'action', Object.keys(audit.ACTIONS)), outcome: choice(q, 'outcome', audit.OUTCOMES), adminId: one(q.adminId) && /^ADM-[A-Za-z0-9_-]{6,40}$/.test(q.adminId) ? q.adminId : null, search: searchOf(q), from: time(q, 'from'), to: time(q, 'to') });
route('get', '/audit', 'audit.view', async req => {
  const p = paging(req.query), f = auditFilter(req.query);
  await audit.viewed(req.ctx, 'audit.view', null);
  return Object.assign(await audit.list(f, p.page, p.pageSize), p, { actions: audit.ACTIONS, outcomes: audit.OUTCOMES });
});
route('get', '/audit/verify', 'audit.view', perMinute(10, 'audit-verify'), async req => {
  const r = await audit.verify();
  await audit.record(req.ctx, 'audit.verify', null, { intact: r.ok, entries: r.entries, problem: r.problem ? `${r.problem.what} (entry ${r.problem.seq})` : undefined }, r.ok ? 'success' : 'failed');
  return r;
});
const AUDIT_COLUMNS = [['Entry', 'int'], ['Entry ID', 'text', 40], ['Time (UTC)', 'text', 24], ['Administrator', 'text', 24], ['Mobile number', 'text', 16], ['Role', 'text', 12], ['Administrator ID', 'text', 18], ['Action', 'text', 34], ['Action code', 'text', 20], ['Outcome', 'text', 10], ['Target type', 'text', 12], ['Target', 'text', 34], ['Target ID', 'text', 22], ['Details', 'text', 60], ['IP address', 'text', 16], ['Browser', 'text', 40], ['Seal', 'text', 46]].map(([label, type, width]) => ({ label, type, width }));
route('get', '/audit/export', 'audit.export', async (req, res) => {
  const format = exportsOut.parseFormat(one(req.query.format)), f = auditFilter(req.query);
  await audit.record(req.ctx, 'audit.export', { type: 'audit', id: null, label: 'Activity log' }, { format, filters: f });
  async function* rows() {
    for await (const e of audit.each(f)) {
      const t = e.target || {}, details = e.meta && Object.keys(e.meta).length ? JSON.stringify(e.meta) : '';
      yield [e.seq, e.id, e.at, e.actor.name, e.actor.mobile ? e.actor.mobile.slice(3) : '', e.actor.role, e.actor.adminId, e.label, e.action, e.outcome, t.type, t.label, t.id, details, e.ip, e.userAgent, e.seal];
    }
  }
  await exportsOut.send(res, { name: 'activity-log', format, tables: [{ title: 'Activity log', columns: AUDIT_COLUMNS, rows: rows() }] });
});

// ============================== settings ==============================
// `server` is for information only: these values can be changed only on the server itself
async function settingsView() {
  const [values, java, dbOk, sup] = await Promise.all([settings.get(), checkJava(), db.ping(), admins.supreme()]);
  return {
    values,
    definitions: Object.fromEntries(Object.entries(settings.DEFS).map(([k, d]) => [k, { label: d.label, initial: d.initial }])),
    server: {
      version: cfg.VERSION, environment: cfg.NODE_ENV, database: dbOk, engine: !!(java.available && java.jar), otp: otp.status(),
      otpExpirySeconds: cfg.OTP.expirySeconds, otpMaxAttempts: cfg.OTP.maxAttempts, otpMaxPerHour: cfg.OTP.maxPerHour, otpMaxPerDay: cfg.OTP.maxPerDay,
      sessionSeconds: cfg.SESSION_SECONDS, adminSessionSeconds: cfg.ADMIN_SESSION_SECONDS, accessKey: !!cfg.API_KEY, supremeAdmin: !!sup,
    },
  };
}
route('get', '/settings', 'settings.manage', settingsView);
route('patch', '/settings', 'settings.manage', async req => { await settings.update(req.ctx, body(req)); return settingsView(); });

app.use(notFound);
app.use(errorHandler);

module.exports = { app, ROUTES };
