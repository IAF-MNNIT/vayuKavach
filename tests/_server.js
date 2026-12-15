// Starts the real server as a child process on its own throwaway database, for the suites that need to control it
// (settings, time, direct look into the database). Every suite drops its databases at the end.
//
// Needs a MongoDB in which databases may be created and dropped: env TEST_MONGODB_URI, default
// mongodb://127.0.0.1:27117. The quickest way:  docker run --rm -d -p 127.0.0.1:27117:27017 mongo:7.0.50
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'backend-node');
const { MongoClient } = require(path.join(ROOT, 'node_modules', 'mongodb'));
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27117';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- checks ----------
let pass = 0; const fails = [];
function ok(cond, name, extra) { if (cond) pass++; else { fails.push(name + (extra === undefined ? '' : ' :: ' + String(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 300))); console.log('  FAIL ' + fails[fails.length - 1]); } return !!cond; }
const section = t => console.log('- ' + t);

// ---------- servers ----------
const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const running = [], clients = [], databases = new Set();
let mongo = null;
async function client() { if (!mongo) { mongo = new MongoClient(URI, { serverSelectionTimeoutMS: 4000 }); await mongo.connect().catch(e => { console.error(`No test database at ${URI} (${e.message}). Set TEST_MONGODB_URI, see tests/_server.js.`); process.exit(2); }); } return mongo; }
async function newDb(prefix = 'vayutest') { const name = `${prefix}_${crypto.randomBytes(5).toString('hex')}`; databases.add(name); return { name, db: (await client()).db(name) }; }

// nothing from this computer's own .env or environment may leak into a test server: every setting the server
// knows is set here, empty unless the test says otherwise
const BLANK = Object.fromEntries(['NODE_ENV', 'MONGO_HOST', 'MONGO_USER', 'MONGO_PASSWORD', 'API_KEY', 'ADMIN_TOKEN', 'CORS_ORIGIN', 'JWT_SECRET', 'AUDIT_SECRET', 'TRUST_PROXY', 'ADMIN_TRUST_PROXY', 'ADMIN_API_HOST', 'SESSION_EXPIRY_SECONDS', 'ADMIN_SESSION_EXPIRY_SECONDS', 'POLLING_INTERVAL_SECONDS',
  'OTP_PROVIDER', 'OTP_FIXED_TEST_MODE', 'OTP_TEST_VALUE', 'OTP_EXPIRY_SECONDS', 'OTP_RESEND_SECONDS', 'OTP_MAX_ATTEMPTS', 'OTP_MAX_PER_HOUR', 'OTP_MAX_PER_DAY', 'OTP_MAX_PER_IP_PER_MINUTE', 'OTP_MAX_PER_IP_PER_HOUR', 'SMSC_ENDPOINT', 'SMSC_API_KEY', 'SMSC_SENDER_ID', 'SMSC_TEMPLATE_ID', 'SMSC_TIMEOUT_MS', 'SUPREME_ADMIN_MOBILE_NUMBER'].map(k => [k, ' ']));
const TEST_MODE = { NODE_ENV: 'test', OTP_PROVIDER: 'fixed', OTP_FIXED_TEST_MODE: 'true', OTP_TEST_VALUE: '123456' };
const SUPREME = '9876500001';
const envFor = (dbName, extra) => Object.assign({}, process.env, BLANK, { MONGODB_URI: URI, MONGODB_DB: dbName, JWT_SECRET: 'test-secret-'.repeat(4), AUDIT_SECRET: 'test-audit-secret-'.repeat(3), API_KEY: 'test-key', SUPREME_ADMIN_MOBILE_NUMBER: SUPREME, OTP_MAX_PER_IP_PER_MINUTE: '10000', OTP_MAX_PER_IP_PER_HOUR: '100000' }, extra);
// runs a server command (src/<script>) to its end: { code, out }
function run(script, args, env) { const r = spawnSync(process.execPath, [path.join(ROOT, 'src', script)].concat(args), { env, cwd: ROOT, encoding: 'utf8', timeout: 60000 }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; }

async function start({ env = {}, dbName, migrate = true } = {}) {
  const d = dbName ? { name: dbName, db: (await client()).db(dbName) } : await newDb();
  const [port, adminPort] = [await freePort(), await freePort()];
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'vayutest-'));
  const full = envFor(d.name, Object.assign({}, TEST_MODE, { OTP_RESEND_SECONDS: '1', PORT: String(port), ADMIN_API_PORT: String(adminPort), UPLOADS_DIR: uploads }, env));
  if (migrate) { const m = run('migrate.js', [], full); if (m.code) throw new Error('migration failed: ' + m.out); }
  const child = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], { env: full, cwd: ROOT });
  const srv = { base: `http://127.0.0.1:${port}`, admin: `http://127.0.0.1:${adminPort}/api/admin`, adminPort, db: d.db, dbName: d.name, env: full, child, log: '', uploads, run: (s, a = []) => run(s, a, full) };
  child.stdout.on('data', x => { srv.log += x; }); child.stderr.on('data', x => { srv.log += x; });
  srv.exited = new Promise(r => child.on('exit', code => { srv.code = code; r(code); }));
  srv.stop = async () => { if (srv.code === undefined) { child.kill(); await srv.exited; } };
  running.push(srv);
  for (let i = 0; i < 150; i++) {
    if (srv.code !== undefined) throw new Error('the server stopped: ' + srv.log);
    // ready when it answers and has printed its whole banner (the line about the Supreme Admin is the last one)
    try { if (/Admin portal:/.test(srv.log) && (await fetch(srv.base + '/api/health')).status === 200) return srv; } catch (e) { /* not yet */ }
    await sleep(100);
  }
  throw new Error('the server did not start: ' + srv.log);
}

// ---------- requests ----------
async function call(method, url, body, headers = {}) {
  const h = Object.assign({ 'X-API-Key': 'test-key' }, body === undefined ? {} : { 'Content-Type': 'application/json' }, headers);
  Object.keys(h).forEach(k => { if (h[k] === undefined) delete h[k]; });
  const r = await fetch(url, { method, headers: h, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), redirect: 'manual' });
  const buffer = Buffer.from(await r.arrayBuffer()), text = buffer.toString('utf8');
  let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ }
  return { status: r.status, json: json || {}, text, buffer, headers: r.headers, cookie: r.headers.get('set-cookie') || '' };
}

// a browser signed in to the portal: keeps the cookie and the CSRF token like the real one does
class Portal {
  constructor(srv) { this.srv = srv; this.cookie = ''; this.csrf = ''; }
  async req(method, p, body, headers = {}) {
    const h = Object.assign({ 'X-API-Key': undefined }, this.cookie ? { Cookie: this.cookie } : {}, method === 'GET' ? {} : { 'X-CSRF-Token': this.csrf }, headers);
    const r = await call(method, this.srv.admin + p, body, h);
    if (r.cookie) this.cookie = r.cookie.split(';')[0];
    if (r.json && r.json.csrfToken) this.csrf = r.json.csrfToken;
    return r;
  }
  get(p) { return this.req('GET', p); }
  post(p, body = {}) { return this.req('POST', p, body); }
  async code(mobile, code = '123456') {
    const c = await this.post('/auth/otp/request', { mobile });
    if (c.status !== 200) return c;
    this.mobile = mobile;
    return this.post('/auth/otp/verify', { mobile, challengeId: c.json.challengeId, code });
  }
  // all three steps; with an assigned password also the forced change to `next`
  async signIn(mobile, password, next) {
    let r = await this.code(mobile);
    if (r.status === 200) r = await this.post('/auth/password', { password });
    if (r.status === 200 && r.json.stage === 'change' && next) r = await this.post('/auth/change-password', { next });
    if (r.json && r.json.admin) this.me = r.json.admin;
    return r;
  }
}
// the Supreme Admin of a test server, signed in with a password of their own
async function supreme(srv, password = 'Monsoon-River-42') {
  const out = srv.run('supremeAdmin.js').out, m = /Temporary password:\s+(\S+)/.exec(out);
  if (!m) throw new Error('no one-time password: ' + out);
  const p = new Portal(srv), r = await p.signIn(SUPREME, m[1], password);
  if (r.status !== 200 || r.json.stage !== 'full') throw new Error('Supreme Admin sign-in failed: ' + r.text);
  p.password = password;
  return p;
}

async function finish(name) {
  for (const s of running) await s.stop().catch(() => {});
  for (const s of running) fs.rmSync(s.uploads, { recursive: true, force: true });
  if (mongo) { for (const d of databases) await mongo.db(d).dropDatabase().catch(() => {}); await mongo.close(); }
  console.log(`\n${name}: ${pass} passed, ${fails.length} failed`);
  fails.forEach(f => console.log('  FAIL ' + f));
  process.exit(fails.length ? 1 : 0);
}
// runs a suite; whatever happens, servers are stopped and databases dropped
function suite(name, fn) { fn().catch(e => { fails.push('CRASH ' + (e && e.stack ? e.stack : e)); }).then(() => finish(name)); }

module.exports = { ok, section, start, run, envFor, newDb, client, call, Portal, supreme, suite, sleep, freePort, SUPREME, TEST_MODE, ROOT, URI };
