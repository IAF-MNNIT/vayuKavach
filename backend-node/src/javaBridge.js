// Runs the Java analytics engine as a child process and caches results per data revision + filters.
// execFile (no shell) is used, all arguments are whitelisted by the caller, and at most MAX_JOBS
// engine processes run at once so a burst of requests cannot exhaust the server.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const JAVA = process.env.JAVA_BIN || 'java';
const MAX_JOBS = 2;
const MAX_QUEUE = 20; // beyond this, requests get 503 at once (the app then uses its on-device engine)
const CANDIDATES = [
  process.env.ANALYTICS_JAR,
  path.join(__dirname, '..', '..', 'analytics-java', 'build', 'iaf-analytics.jar'),
  path.join(__dirname, '..', '..', 'analytics-java', 'target', 'iaf-analytics.jar'),
].filter(Boolean);

function jarPath() { return CANDIDATES.find(p => fs.existsSync(p)) || null; }

const cache = new Map();
const inflight = new Map(); // identical requests share one engine run
let running = 0; const queue = [];
function acquire() {
  return new Promise((res, rej) => {
    if (running < MAX_JOBS) { running++; res(); }
    else if (queue.length >= MAX_QUEUE) { const e = new Error('Analytics engine busy'); e.busy = true; rej(e); }
    else queue.push(res);
  });
}
function release() { const next = queue.shift(); if (next) next(); else running--; }

function exec(args) {
  return new Promise((resolve, reject) => {
    execFile(JAVA, args, { maxBuffer: 32 * 1024 * 1024, timeout: 30000, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) return reject(new Error('Java engine failed: ' + (stderr || err.message).split('\n').filter(l => !/Picked up/.test(l)).join(' ').slice(0, 300)));
      try { resolve(JSON.parse(stdout)); } catch (e) { reject(new Error('Could not parse engine output')); }
    });
  });
}

// opts: { module: 'road'|'mental'|'firing', rev, days, rank, command, group, files: { surveys, accidents, reports, schema } }
async function runEngine(opts) {
  const jar = jarPath();
  if (!jar) throw new Error('Analytics JAR not found. Build it: cd analytics-java ; .\\build.ps1');
  const key = [opts.module, opts.rev, opts.rank, opts.command, opts.group, opts.days].join('|');
  if (cache.has(key)) return Object.assign({}, cache.get(key), { cached: true });
  if (inflight.has(key)) return inflight.get(key);
  const p = run(jar, key, opts);
  inflight.set(key, p);
  try { return await p; } finally { inflight.delete(key); }
}
async function run(jar, key, opts) {
  const f = opts.files; const days = String(opts.days || 0);
  const args = opts.module === 'road'
    ? ['-jar', jar, '--surveys', f.surveys, '--accidents', f.accidents, '--rank', opts.rank, '--command', opts.command, '--days', days]
    : ['-jar', jar, '--module', opts.module, '--schema', f.schema, '--surveys', f.surveys, '--group', opts.group, '--days', days].concat(f.reports ? ['--reports', f.reports] : []);
  await acquire();
  try {
    const json = await exec(args);
    if (cache.size > 100) cache.clear();
    cache.set(key, json);
    return json;
  } finally { release(); }
}

// the Java check spawns a JVM, so its result is shared for a minute (and between concurrent callers)
let javaCheck = null, javaCheckAt = 0;
function checkJava() {
  if (!javaCheck || Date.now() - javaCheckAt > 60000) { javaCheckAt = Date.now(); javaCheck = probeJava(); }
  return javaCheck;
}
function probeJava() {
  return new Promise(resolve => {
    execFile(JAVA, ['-version'], { timeout: 10000, windowsHide: true }, (err, so, se) => {
      if (err) return resolve({ available: false });
      const line = String(se || so).split('\n').find(l => /version/.test(l)) || '';
      resolve({ available: true, version: line.trim(), jar: !!jarPath() });
    });
  });
}

module.exports = { runEngine, checkJava, jarPath };
