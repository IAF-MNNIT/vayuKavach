// Runs every test suite. usage: node tests/run-all.js [name ...]     e.g. node tests/run-all.js sync-v2 parity
// Needs a MongoDB in which test databases may be created and dropped (TEST_MONGODB_URI, see _server.js), Java 17 and the
// built statistics engine; the portal suite also needs the built portal and Chrome or Edge. The suites marked "live" test
// a running server: each gets a fresh one of its own here. The docker suite (needs Docker, takes minutes) only runs when it
// is named: node tests/run-all.js docker
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { start, client, suite, ok } = require('./_server');

const SUITES = [
  // [file, arguments, live, only if named]
  ['permissions.test.js'], ['auth-otp.test.js'], ['smsc.test.js'], ['admin-portal.test.js'], ['portal.test.mjs'], ['migrations.test.js'],
  ['app-auth.test.mjs'], ['validator-fuzz.test.mjs'], ['plain-text.test.mjs'], ['parity.test.js', ['60']],
  ['api-security.test.js', ['test-key', '--ratelimit'], true], ['sync-v2.test.js', ['test-key'], true], ['app-sync.test.mjs', ['test-key'], true], ['http-abuse.test.js', ['test-key'], true],
  ['docker.test.mjs', [], false, true],
];
const only = process.argv.slice(2);
const runFile = (file, args, env) => new Promise(res => {
  const c = spawn(process.execPath, [path.join(__dirname, file)].concat(args || []), { env: Object.assign({}, process.env, env), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; c.stdout.on('data', x => { out += x; process.stdout.write(x); }); c.stderr.on('data', x => { out += x; process.stderr.write(x); });
  c.on('exit', code => res({ code, out }));
});

suite('All suites', async () => {
  await client(); const rows = [];
  for (const [file, args, live, named] of SUITES) {
    const name = file.replace(/\.test\.m?js$/, '');
    if ((only.length ? !only.includes(name) : named) || !fs.existsSync(path.join(__dirname, file))) continue;
    console.log(`\n========== ${name} ==========`);
    const t = Date.now(), srv = live ? await start() : null;
    const r = await runFile(file, args, srv ? { IAF_API: srv.base } : {});
    if (srv) await srv.stop();
    const last = r.out.trim().split('\n').filter(l => /passed|mismatches|disagree|failed/.test(l)).pop() || '';
    rows.push(`${r.code === 0 ? 'ok    ' : 'FAILED'} ${name.padEnd(16)} ${String(Math.round((Date.now() - t) / 1000)).padStart(4)} s   ${last.trim()}`);
    ok(r.code === 0, name);
  }
  console.log('\n' + rows.join('\n'));
});
