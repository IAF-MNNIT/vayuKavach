// Installs the whole system in Docker the way INSTALL.md describes it, and uses it. Images, Compose files and scripts are
// the ones of this repository; the folder, the Compose project, the ports and the volumes are the test's own, so a Vayu
// Kavach server that already runs on this computer is not touched. Everything is removed at the end.
//   settings file, order of starting, what can be reached from outside and what cannot, restrictions of the containers,
//   production refusing the fixed code, test mode, app and portal through the published ports, statistics and exports,
//   photos, backup and restore, starting again with the same data, HTTPS
// usage: node tests/docker.test.mjs [--keep]      --keep leaves the system running, to look at it in a browser
// Needs Docker with Compose and Node 22; the HTTPS part also needs openssl. Takes a few minutes.
import { spawnSync } from 'child_process';
import fs from 'fs';
import https from 'https';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import harness from './_server.js';
import records from './_records.js';
import signin from './_signin.js';

const { ok, section, suite, sleep, call, Portal, freePort, SUPREME } = harness, { MAKERS, photo, JPEG } = records;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), WIN = process.platform === 'win32', KEEP = process.argv.includes('--keep');
const TAG = '0.0.0-test', PROJECT = 'vayu-docker-test', ROOT_PW = 'Monsoon-River-42', SUB_PW = 'Copper-Lantern-58';
const DIR = fs.mkdtempSync(path.join(process.env.VAYU_TEST_DIR || os.tmpdir(), 'vayudocker-')), file = (...p) => path.join(DIR, ...p);

// Docker commands block this program for seconds. Connections that the server closed in the meantime must be noticed
// before the next request, or it would be sent into one of them.
const request = globalThis.fetch;
globalThis.fetch = async (...a) => { await sleep(30); return request(...a); };

// ---------- commands, run in the installation folder ----------
const exec = (cmd, args, opts) => { const r = spawnSync(cmd, args, Object.assign({ cwd: DIR, encoding: 'utf8', maxBuffer: 1 << 28 }, opts)); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') + (r.error ? r.error.message : ''), only: r.stdout || '' }; };
const docker = (...a) => exec('docker', a), compose = (...a) => docker('compose', ...a);
const must = (r, what) => { if (r.code !== 0) throw new Error(`${what} failed (${r.code}): ${r.out.slice(-1500)}`); return r; };
// the script for this operating system; options are written as for Linux
const PS = { '--update': '-Update', '--testing': '-Testing', '--supreme-admin': '-SupremeAdmin', '--yes': '-Yes' };
const script = (name, ...a) => (WIN ? exec('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', `scripts\\${name}.ps1`, ...a.map(x => PS[x] || x)]) : exec('sh', [`scripts/${name}.sh`, ...a]));
const env = () => Object.fromEntries(fs.readFileSync(file('.env'), 'utf8').split(/\r?\n/).map(l => /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(l)).filter(Boolean).map(m => [m[1], m[2]]));
function set(values) {
  let t = fs.readFileSync(file('.env'), 'utf8');
  for (const [k, v] of Object.entries(values)) { const re = new RegExp(`^${k}=.*$`, 'm'), line = `${k}=${v}`; t = re.test(t) ? t.replace(re, () => line) : t.replace(/\n*$/, '\n') + line + '\n'; }
  fs.writeFileSync(file('.env'), t);
}
const services = () => Object.fromEntries(compose('ps', '-a', '--format', 'json').only.trim().split('\n').filter(Boolean).flatMap(l => JSON.parse(l)).map(s => [s.Service, s]));
const inspect = name => JSON.parse(must(docker('inspect', services()[name].ID), 'docker inspect').only)[0];
const published = () => Object.values(services()).flatMap(s => (s.Publishers || []).filter(p => p.PublishedPort).map(p => `${s.Service}:${p.TargetPort}`)).filter((x, i, a) => a.indexOf(x) === i).sort().join();
const up = () => compose('up', '-d');
const answers = url => fetch(url, { signal: AbortSignal.timeout(5000) }).then(() => true, () => false);
// "docker compose up" ends when the last container has started; its port answers a moment later
async function starts(...urls) {
  must(up(), 'docker compose up');
  for (const u of urls) for (let i = 0; !await answers(u); i++) { if (i > 60) throw new Error('no answer from ' + u); await sleep(500); }
}

suite('Docker tests', async () => {
  if (docker('compose', 'version').code !== 0) throw new Error('Docker with Compose is not available');
  try {
    // ---------- installing ----------
    section('images and settings');
    for (const f of ['docker-compose.yml', 'docker-compose.https.yml', 'docker-compose.testing.yml', '.env.example']) fs.copyFileSync(path.join(ROOT, f), file(f));
    for (const d of ['docker', 'scripts']) fs.cpSync(path.join(ROOT, d), file(d), { recursive: true });
    for (const [image, f] of [['vayu-api', 'Dockerfile'], ['vayu-admin', 'docker/portal/Dockerfile']]) {
      const r = exec('docker', ['build', '-t', `${image}:${TAG}`, '--build-arg', `VAYU_VERSION=${TAG}`, '-f', f, '.'], { cwd: ROOT }); ok(r.code === 0, `${image} can be built`, r.out.slice(-800)); must(r, 'docker build');
    }
    ok(up().code !== 0 && /Set MONGO_APP_PASSWORD in \.env/.test(compose('config').out), 'without settings nothing starts, and the message says what is missing');
    // Linux: files as some packages leave them after unzipping, open to everybody, and one that only its owner can read
    if (!WIN) must(exec('sh', ['-c', 'chmod -R a+rwX . && chmod 600 docker/mongo-init.js']), 'chmod');
    must(script('generate-env', '--supreme-admin', SUPREME), 'generate-env');
    if (!WIN) {
      const rights = f => fs.statSync(file(f)).mode & 0o777, all = ['', 'docker-compose.yml', 'docker', 'docker/nginx.conf', 'docker/portal', 'scripts', 'scripts/backup.sh', 'docker/mongo-init.js', '.env'].map(f => [f, rights(f).toString(8)]);
      ok(all.every(([, r]) => !(parseInt(r, 8) & 2)) && rights('docker/mongo-init.js') & 4 && !(rights('.env') & 7), 'other users of the computer can neither change the files nor read the settings; the database can read its setup file', all);
    }
    const ports = {}; for (const k of ['PORT', 'ADMIN_PORT', 'HTTPS_PORT', 'ADMIN_HTTPS_PORT']) ports[k] = await freePort();
    set({ VAYU_VERSION: TAG, COMPOSE_PROJECT_NAME: PROJECT, OTP_RESEND_SECONDS: '1', OTP_MAX_PER_HOUR: '100', ...ports });
    if (!new RegExp(`^name: ${PROJECT}$`, 'm').test(must(compose('config'), 'docker compose config').only)) throw new Error('the test would not run in a project of its own');
    const E = env(), api = `http://127.0.0.1:${E.PORT}`, portal = `http://127.0.0.1:${E.ADMIN_PORT}`, both = [api + '/api/health', portal + '/'], key = E.API_KEY, secrets = ['MONGO_ROOT_PASSWORD', 'MONGO_APP_PASSWORD', 'JWT_SECRET', 'AUDIT_SECRET', 'API_KEY'].map(k => E[k]);
    ok(secrets.every(s => s.length >= 32) && new Set(secrets).size === 5 && E.OTP_PROVIDER === 'smsc' && E.SUPREME_ADMIN_MOBILE_NUMBER === SUPREME, 'the settings file has its own secrets and is made for production');

    // ---------- production ----------
    section('a production server');
    await starts(...both);
    let s = services();
    ok(s.migrate.State === 'exited' && s.migrate.ExitCode === 0 && s.mongo.Health === 'healthy' && s.api.Health === 'healthy', 'database, migrations and server start in this order', s);
    for (let i = 0; i < 30 && services().portal.Health !== 'healthy'; i++) await sleep(1000);
    ok(services().portal.Health === 'healthy', 'the portal is healthy');
    ok(published() === 'api:4000,portal:8080', 'only the phones\' API and the portal have a port on this computer', published());
    ok(inspect('portal').HostConfig.PortBindings['8080/tcp'][0].HostIp === '127.0.0.1', 'and the portal, without HTTPS, only for this computer itself');
    { const v = Object.keys(s).flatMap(n => inspect(n).Mounts.filter(m => m.Type === 'volume').map(m => m.Name)).sort().join(); ok(v === ['api-data', 'mongo-config', 'mongo-data'].map(x => `${PROJECT}_${x}`).join(), 'the data is in three volumes with a name, and there are no others', v); }
    const health = (await call('GET', api + '/api/health')).json; ok(health.ok && health.db.ok && health.auth.apiKey, 'the phones\' API answers', health);
    for (const p of ['/api/admin/auth/config', '/api/admin/users']) { const r = await call('GET', api + p, undefined, { 'X-API-Key': key }); ok(r.status === 401 || r.status === 404, 'no admin API on the phones\' port: ' + p, r.status); }
    for (const n of ['api', 'portal']) {
      const c = inspect(n), h = c.HostConfig; ok(h.ReadonlyRootfs && (h.CapDrop || []).join() === 'ALL' && (h.SecurityOpt || []).some(o => /no-new-privileges/.test(o)), `${n}: read-only, no capabilities, no new privileges`, h.SecurityOpt);
      ok(compose('exec', '-T', n, 'id', '-u').only.trim() !== '0', `${n}: does not run as root`);
      const image = docker('image', 'inspect', c.Config.Image).only + docker('history', '--no-trunc', c.Config.Image).only; ok(!secrets.some(x => image.includes(x)), `${n}: no secret in the image`);
      ok(compose('exec', '-T', n, 'sh', '-c', 'find / -name ".env*" -not -path "/proc/*" 2>/dev/null').only.trim() === '', `${n}: no settings file in the image`);
    }
    ok(!secrets.some(x => JSON.stringify(inspect('portal')).includes(x)), 'the portal\'s container knows no secret');
    ok(compose('exec', '-T', 'portal', 'nc', '-z', '-w', '2', 'mongo', '27017').code !== 0, 'and cannot reach the database');
    {
      const r = await call('POST', api + '/api/auth/otp/request', { mobile: SUPREME }, { 'X-API-Key': key }); ok(r.status === 503 && r.json.code === 'OTP_UNAVAILABLE', 'without an SMSC nobody gets a code, and no code is accepted instead', r.text);
      const log = compose('logs', 'api').out; ok(/SMSC is NOT SET UP/.test(log) && !/TEST MODE/.test(log), 'the log says so');
    }
    for (const bad of [{ OTP_FIXED_TEST_MODE: 'true' }, { OTP_PROVIDER: 'fixed' }, { OTP_PROVIDER: 'fixed', OTP_FIXED_TEST_MODE: 'true', NODE_ENV: 'development' }]) {
      set(bad); const r = up(), log = compose('logs', '--tail', '8', 'migrate').out;
      ok(r.code !== 0 && /production server must use OTP_PROVIDER=smsc/.test(log) && services().api.State !== 'running', 'a leftover test setting stops the start: ' + Object.keys(bad), r.out.slice(-300));
      set({ OTP_FIXED_TEST_MODE: 'false', OTP_PROVIDER: 'smsc', NODE_ENV: '' });
    }

    // ---------- nginx ----------
    section('the portal\'s web server');
    await starts(...both);
    const page = await call('GET', portal + '/'), want = [...fs.readFileSync(path.join(ROOT, 'docker/portal/security-headers.conf'), 'utf8').matchAll(/^add_header (\S+) "(.*)" always;/gm)];
    ok(page.status === 200 && /<title>/.test(page.text) && want.length === 7 && want.every(([, k, v]) => page.headers.get(k) === v), 'the page comes with the security headers', [...page.headers]);
    ok(page.headers.get('cache-control') === 'no-cache', 'browsers always ask for a newer page');
    for (const p of ['/users', '/admins/ADM-1', '/statistics/road']) ok((await call('GET', portal + p)).text === page.text, 'the portal\'s own addresses lead to the page: ' + p);
    const asset = await call('GET', portal + /\/assets\/[^"]+\.js/.exec(page.text)[0], undefined, { 'Accept-Encoding': 'gzip' });
    ok(asset.status === 200 && /javascript/.test(asset.headers.get('content-type')) && asset.headers.get('content-encoding') === 'gzip' && /max-age=31536000/.test(asset.headers.get('cache-control')) && asset.headers.get('x-content-type-options') === 'nosniff', 'scripts are compressed and may be kept', [...asset.headers]);
    for (const p of ['/assets/none.js', '/api/health', '/api/sync', '/api/surveys']) ok((await call('GET', portal + p)).status === 404, 'not here: ' + p);
    { const r = await call('GET', portal + '/api/admin/auth/config'); ok(r.status === 200 && r.headers.get('cache-control') === 'no-store' && r.headers.get('x-frame-options') === 'DENY' && r.json.otp.testMode === false, 'the admin API answers through it', [...r.headers]); }
    { const r = await call('POST', portal + '/api/admin/auth/otp/request', { mobile: SUPREME }, { Origin: 'http://other.example' }); ok(r.status === 403 && r.json.code === 'ORIGIN', 'requests from other sites are refused', r.text); }

    // ---------- test mode ----------
    section('test mode, app and portal');
    ok(/TEST MODE is on/.test(must(script('generate-env', '--testing'), 'generate-env --testing').out) && /docker-compose\.testing\.yml$/.test(env().COMPOSE_FILE), 'it is switched on explicitly');
    await starts(...both); ok(/TEST MODE/.test(compose('logs', 'api').out), 'and shown in the log');
    const first = /Temporary password:\s+(\S+)/.exec(must(compose('exec', '-T', 'api', 'npm', 'run', 'supreme-admin'), 'npm run supreme-admin').out)[1];
    const root = new Portal({ admin: portal + '/api/admin' }), at = { Origin: portal };
    { const r = await root.signIn(SUPREME, first, ROOT_PW); ok(r.status === 200 && r.json.stage === 'full' && r.json.admin.role === 'supreme', 'the Supreme Admin signs in and chooses a password', r.text); }
    ok(/^vk_admin=/.test(root.cookie), 'the session is a cookie', root.cookie.split('=')[0]);
    const phone = await signin.signIn(api, key, { profile: { name: 'Asha Verma' } }), H = { 'X-API-Key': key, Authorization: 'Bearer ' + phone.token };
    const push = async r => { const x = await call('POST', api + '/api/v2/sync', { cursor: 0, records: r }, H); if (x.status !== 200 || x.json.rejected.length) throw new Error('sync: ' + x.text.slice(0, 400)); return x.json; };
    await push({ surveys: [1, 2, 3, 4].map(() => MAKERS.surveys()), accidents: [MAKERS.accidents({ photo: photo() })], firingSurveys: [1, 2, 3].map(() => MAKERS.firingSurveys()), firingReports: [1, 2, 3].map(() => MAKERS.firingReports()), mentalSurveys: Array.from({ length: 10 }, () => MAKERS.mentalSurveys()) });
    const users = (await root.get('/users?search=Asha')).json; ok(users.total === 1 && users.items[0].id === phone.user.id, 'who registers in the app is in the portal', users);
    for (const m of ['road', 'mental', 'firing']) { const r = await root.get('/stats/' + m); ok(r.status === 200, `statistics of the Java engine: ${m}`, r.text); }
    for (const [f, start] of [['xlsx', 'PK'], ['csv', ''], ['json', '{']]) { const r = await root.get('/stats/road/export?format=' + f); ok(r.status === 200 && r.buffer.toString('latin1').startsWith(start) && r.buffer.length > 500 && /attachment; filename="vayu-kavach-/.test(r.headers.get('content-disposition')), 'download as ' + f, r.status); }
    const photoName = async () => (await root.get('/records/accidents')).json.items.map(x => x.photoUrl || x.photo).filter(Boolean).map(x => path.posix.basename(String(x.url || x)))[0];
    const name = await photoName(); { const r = await root.get('/records/photo/' + name); ok(r.status === 200 && r.buffer.equals(JPEG), 'the photo of a report', { name, status: r.status }); }
    ok((await root.get('/records/mentalSurveys')).status >= 400, 'mental-health responses are not shown to anybody');
    const other = await signin.signIn(api, key, { profile: { name: 'Vikram Singh' } });
    { const r = await root.post('/admins', { mobile: other.mobile, password: SUB_PW + '-x', permissions: ['users.view'] }); ok(r.status === 201, 'an administrator is created', r.text); }
    const sub = new Portal({ admin: portal + '/api/admin' }); ok((await sub.signIn(other.mobile, SUB_PW + '-x', SUB_PW)).json.stage === 'full', 'and signs in');
    ok((await sub.get('/users')).status === 200 && (await sub.get('/stats/road')).status === 403 && (await sub.get('/audit')).status === 403 && (await sub.req('POST', '/admins', { mobile: phone.mobile, password: SUB_PW, permissions: [] }, at)).status === 403, 'with no more than the permission given');
    {
      const log = (await root.get('/audit')).json.items, own = inspect('portal').NetworkSettings.Networks, ips = Object.values(own).map(n => n.IPAddress).filter(Boolean);
      ok(log.length > 5 && log.filter(x => x.ip).length > 3 && !log.some(x => ips.some(ip => String(x.ip).includes(ip))), 'the activity log has the visitors\' address, not the one of the portal\'s container', { ips, seen: [...new Set(log.map(x => x.ip))] });
      ok((await root.get('/audit/verify')).json.ok === true, 'and is complete');
      const out = compose('logs', 'portal').out; ok(/"GET \/api\/admin\/users"/.test(out) && !/Asha/.test(out), 'the web server\'s log leaves out what was searched for');
      const all = compose('logs').out; ok(!secrets.concat(first, ROOT_PW, SUB_PW, phone.token, root.cookie.split('=')[1]).some(x => all.includes(x)) && !/\b123456\b/.test(all), 'no password, code, token or key in any log');
    }

    // ---------- backup and restore ----------
    section('backup and restore');
    const amounts = r => JSON.stringify(Object.entries(r.changes).map(([k, v]) => [k, v.length]));
    must(script('backup'), 'backup'); const folders = () => fs.readdirSync(file('backups')).sort(), saved = folders()[0], epoch = (await push({})).epoch;
    ok(fs.statSync(file('backups', saved, 'vayu-db.archive.gz')).size > 1000 && fs.statSync(file('backups', saved, 'api-data.tar.gz')).size > 100, 'a backup has the database and the photos');
    const before = amounts(await push({})); ok(amounts(await push({ surveys: [MAKERS.surveys(), MAKERS.surveys()] })) !== before, 'more records arrive after the backup', before);
    ok((await root.post(`/users/${phone.user.id}/deactivate`, { reason: 'Posted out' })).status === 200, 'and a user is deactivated');
    {
      const f = file('backups', 'damaged'); fs.mkdirSync(f); fs.writeFileSync(path.join(f, 'vayu-db.archive.gz'), fs.readFileSync(file('backups', saved, 'vayu-db.archive.gz')).subarray(0, 900));
      const r = script('restore', 'backups/damaged', '--yes'); ok(r.code !== 0 && /nothing was changed/.test(r.out) && (await root.get('/users?status=inactive')).json.total === 1, 'a damaged backup is refused before anything is deleted', r.out); fs.rmSync(f, { recursive: true });
    }
    await sleep(1100); { const r = script('restore', 'backups/' + saved, '--yes'); ok(r.code === 0, 'a backup is restored', r.out.slice(-1200)); }
    for (let i = 0; i < 60 && !(services().api.Health === 'healthy' && await answers(both[0])); i++) await sleep(1000);
    ok(folders().length === 2, 'the data from before was backed up first', folders());
    { const r = await call('POST', api + '/api/v2/sync', { cursor: 0, records: {} }, H); ok(r.status === 401, 'everybody is signed out in the app', r.text); ok((await root.get('/dashboard')).status === 401, 'and in the portal'); }
    ok((await root.signIn(SUPREME, ROOT_PW)).json.stage === 'full', 'passwords are the ones of the backup');
    const again = await signin.signIn(api, key, { mobile: phone.mobile }); ok(again.user.id === phone.user.id && again.user.name === 'Asha Verma', 'accounts too: the deactivated user is active again');
    H.Authorization = 'Bearer ' + again.token; { const r = await push({}); ok(amounts(r) === before && r.epoch !== epoch, 'the records are the ones of the backup, and phones are told to start over', { before, now: amounts(r), epoch: r.epoch !== epoch }); }
    ok((await root.get('/records/photo/' + name)).buffer.equals(JPEG), 'so is the photo'); ok((await root.get('/audit/verify')).json.ok === true, 'the activity log is still complete');

    // ---------- starting again ----------
    section('stopping and starting');
    must(compose('down'), 'docker compose down'); ok(!await answers(both[0]), 'stopped'); await starts(...both);
    ok(/is up to date/.test(compose('logs', 'migrate').out), 'the migrations have nothing to do', compose('logs', 'migrate').out);
    ok((await push({})).cursor > 0 && (await root.get('/records/photo/' + name)).status === 200, 'data, photos and sessions are still there');

    // ---------- HTTPS ----------
    section('HTTPS');
    const openssl = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe'].find(p => exec(p, ['version']).code === 0);
    if (!openssl) console.log('  skipped: no openssl on this computer');
    else {
      fs.mkdirSync(file('certs')); must(exec(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', 'certs/server.key', '-out', 'certs/server.crt', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { env: { ...process.env, MSYS_NO_PATHCONV: '1' } }), 'openssl');
      set({ COMPOSE_FILE: 'docker-compose.yml:docker-compose.https.yml:docker-compose.testing.yml' }); must(up(), 'docker compose up with HTTPS');
      const ca = fs.readFileSync(file('certs', 'server.crt'));
      const secure = (port, method, p, body, headers = {}) => new Promise((res, rej) => {
        const q = https.request({ host: '127.0.0.1', port, method, path: p, ca, headers: { Host: `localhost:${port}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers } }, r => { let t = ''; r.setEncoding('utf8'); r.on('data', x => { t += x; }); r.on('end', () => res({ status: r.statusCode, headers: r.headers, text: t })); });
        q.on('error', rej); q.end(body ? JSON.stringify(body) : undefined);
      });
      const soon = async f => { for (let i = 0; ; i++) { try { const r = await f(); if (r.status < 500 || i > 25) return r; } catch (e) { if (i > 25) throw e; } await sleep(1000); } };
      const A = E.ADMIN_HTTPS_PORT, P = E.HTTPS_PORT, site = { Origin: `https://localhost:${A}` };
      ok(published() === 'proxy:443,proxy:8443', 'only the HTTPS ports are open', published()); ok(!await answers(api + '/api/health') && !await answers(portal), 'the others are closed');
      const h = await soon(() => secure(P, 'GET', '/api/health')); ok(h.status === 200 && JSON.parse(h.text).ok && /max-age/.test(h.headers['strict-transport-security']), 'the phones\' API over HTTPS', h.headers);
      const w = await soon(() => secure(A, 'GET', '/users')); ok(w.status === 200 && w.text === page.text && /max-age/.test(w.headers['strict-transport-security']) && /script-src 'self'/.test(w.headers['content-security-policy']), 'the portal over HTTPS', w.headers);
      ok((await secure(A, 'GET', '/api/health')).status === 404 && (await secure(P, 'GET', '/api/admin/auth/config')).status !== 200, 'each port only serves its own');
      const c = JSON.parse((await secure(A, 'POST', '/api/admin/auth/otp/request', { mobile: SUPREME }, site)).text), v = await secure(A, 'POST', '/api/admin/auth/otp/verify', { mobile: SUPREME, challengeId: c.challengeId, code: '123456' }, site);
      ok(v.status === 200 && /^__Host-vk_admin=[^;]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/.test((v.headers['set-cookie'] || [])[0]), 'the session cookie is for HTTPS only', (v.headers['set-cookie'] || []).map(x => x.replace(/=[^;]+/, '=…')));
      const plain = await fetch(`http://127.0.0.1:${A}/users`, { redirect: 'manual', headers: { Host: `localhost:${A}` } }); ok(plain.status === 301 && /^https:\/\/[^/]+\/users$/.test(plain.headers.get('location')), 'http:// is sent to https://', plain.headers.get('location'));
      must(compose('up', '-d', '--force-recreate', '--no-deps', 'api'), 're-creating the api'); for (let i = 0; i < 60 && services().api.Health !== 'healthy'; i++) await sleep(1000); await sleep(11000);
      ok((await secure(P, 'GET', '/api/health')).status === 200 && (await secure(A, 'GET', '/api/admin/auth/config')).status === 200, 'a re-created server is found again without a restart of the proxy');
    }
    if (KEEP) console.log(`\n  Left running in ${DIR}\n  Portal: ${openssl ? `https://localhost:${E.ADMIN_HTTPS_PORT}` : portal}, Supreme Admin ${SUPREME}, code 123456, password ${ROOT_PW}\n  Remove it there with: docker compose down -v`);
  } finally {
    if (!KEEP) {
      if (fs.existsSync(file('.env')) && env().COMPOSE_PROJECT_NAME === PROJECT) compose('down', '-v', '--remove-orphans');
      docker('image', 'rm', `vayu-api:${TAG}`, `vayu-admin:${TAG}`);
      fs.rmSync(DIR, { recursive: true, force: true });
    }
  }
});
