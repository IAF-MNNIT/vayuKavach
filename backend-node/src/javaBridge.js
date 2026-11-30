// Runs the Java analytics engine as a child process and caches results per data revision + filters.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const JAVA = process.env.JAVA_BIN || 'java';
const CANDIDATES = [
  process.env.ANALYTICS_JAR,
  path.join(__dirname, '..', '..', 'analytics-java', 'build', 'iaf-analytics.jar'),
  path.join(__dirname, '..', '..', 'analytics-java', 'target', 'iaf-analytics.jar'),
].filter(Boolean);

function jarPath() { return CANDIDATES.find(p => fs.existsSync(p)) || null; }

const cache = new Map();

function runEngine({ surveysFile, accidentsFile, rank, command, days, rev }) {
  const jar = jarPath();
  if (!jar) return Promise.reject(new Error('Analytics JAR not found. Build it: cd analytics-java ; .\\build.ps1'));
  const key = [rev, rank, command, days].join('|');
  if (cache.has(key)) return Promise.resolve(Object.assign({}, cache.get(key), { cached: true }));
  const args = ['-jar', jar, '--surveys', surveysFile, '--accidents', accidentsFile,
    '--rank', rank || 'all', '--command', command || 'all', '--days', String(days || 0)];
  return new Promise((resolve, reject) => {
    execFile(JAVA, args, { maxBuffer: 32 * 1024 * 1024, timeout: 30000, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) return reject(new Error('Java engine failed: ' + (stderr || err.message).split('\n').filter(l => !/Picked up/.test(l)).join(' ').slice(0, 500)));
      try {
        const json = JSON.parse(stdout);
        if (cache.size > 50) cache.clear();
        cache.set(key, json);
        resolve(json);
      } catch (e) { reject(new Error('Could not parse engine output: ' + e.message)); }
    });
  });
}

function checkJava() {
  return new Promise(resolve => {
    execFile(JAVA, ['-version'], { timeout: 10000, windowsHide: true }, (err, so, se) => {
      if (err) return resolve({ available: false, error: err.message });
      const line = String(se || so).split('\n').find(l => /version/.test(l)) || '';
      resolve({ available: true, version: line.trim(), jar: jarPath() });
    });
  });
}

module.exports = { runEngine, checkJava, jarPath };
