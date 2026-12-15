// HTTP-layer abuse tests: query pollution, compression bombs, deep nesting, odd methods, random bodies, concurrency.
// usage: node tests/http-abuse.test.js [apiKey|-] [iterations]     (server URL: env IAF_API, default http://localhost:4000)
// Runs against a TEST server in the fixed one-time-password mode; tests/run-all.js starts one. It uses up this client's
// write-rate budget: wait a minute before another suite uses the same server.
// Every response must be a non-5xx JSON (or image for /uploads) and the server must stay up.
const zlib = require('zlib');
const { signIn } = require('./_signin');
const BASE = process.env.IAF_API || 'http://localhost:4000';
const KEY = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : '';
const N = +(process.argv[3] || 80);
let pass = 0, fail = 0; const fails = [];
let TOKEN = ''; // signed in first, so the abuse reaches the routes behind the login check
const ok = (c, name, extra) => { if (c) pass++; else { fail++; fails.push(name + (extra ? ' :: ' + extra : '')); } };
async function send(method, p, { body, headers = {} } = {}) {
  const h = Object.assign({}, KEY ? { 'X-API-Key': KEY } : {}, TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {}, headers);
  try {
    const r = await fetch(BASE + p, { method, headers: h, body });
    const txt = await r.text(); let json = null; try { json = JSON.parse(txt); } catch (e) { /* not json */ }
    return { status: r.status, json, txt, ct: r.headers.get('content-type') || '' };
  } catch (e) { return { status: 0, err: e.message }; }
}
const alive = async () => (await send('GET', '/api/health')).status === 200;
let seed = 4242; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = a => a[Math.floor(rnd() * a.length)];

(async () => {
  // 0. broken bodies on the sign-in routes, before anybody is signed in
  for (const p of ['/api/auth/otp/request', '/api/auth/otp/verify', '/api/auth/register']) {
    for (const b of ['', '[]', 'null', '"x"', '5', '{"mobile":', '{"mobile":{"$ne":""}}', '{"mobile":["9876543210"]}', '{"__proto__":{"mobile":"9876543210"}}', '{"mobile":"9876543210\\u0000"}', JSON.stringify({ mobile: '9'.repeat(100000) }), JSON.stringify({ mobile: '9876543210', challengeId: { $gt: '' }, code: { $gt: '' } }), JSON.stringify({ registrationToken: { $ne: 1 }, name: ['x'] })]) {
      if (p.endsWith('/request') && b.includes('challengeId')) continue; // the number is fine, the rest is not looked at there
      const x = await send('POST', p, { body: b, headers: { 'Content-Type': 'application/json' } });
      ok(x.status >= 400 && x.status < 500 && x.json && x.json.error, `${p} refuses ${b.slice(0, 40)}`, x.status + ' ' + (x.txt || '').slice(0, 80));
    }
  }
  TOKEN = (await signIn(BASE, KEY)).token;
  ok(!!TOKEN, 'test person signed in');
  // 1. query-string pollution on the insight filters (arrays, nested objects, prototype keys)
  for (const q of ['/api/insights?days=30&days=90', '/api/insights?rank[]=Officers', '/api/insights?rank[$ne]=x', '/api/insights?__proto__[x]=1',
    '/api/insights/mental?group=all&group=Officer', '/api/insights/firing?group[0]=all', '/api/insights/firing?days[]=30', '/api/insights?command=WAC%00',
    '/api/insights?days=1e3', '/api/insights?days=-30', '/api/insights?days=30.5', '/api/insights?days=%20%2030', '/api/insights/mental?group=' + encodeURIComponent('Officer\n')]) {
    const r = await send('GET', q);
    ok(r.status === 400 || r.status === 200, 'filter pollution handled ' + q, String(r.status) + ' ' + (r.txt || '').slice(0, 80));
    ok(r.json !== null, 'JSON response for ' + q);
  }
  // 2. body-level abuse on the write endpoints
  const big = Buffer.alloc(40 * 1024 * 1024, 0x20); // 40 MB of spaces
  const gz = zlib.gzipSync(Buffer.concat([Buffer.from('{"x":"'), big, Buffer.from('"}')]));
  let r = await send('POST', '/api/sync', { body: gz, headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' } });
  ok(r.status === 413 || r.status === 415 || r.status === 400, 'gzip bomb (' + Math.round(gz.length / 1024) + ' KB -> 40 MB) refused', String(r.status) + ' ' + (r.txt || '').slice(0, 80));
  r = await send('POST', '/api/sync', { body: zlib.deflateSync(Buffer.from('{"surveys":[]}')), headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'deflate' } });
  ok(r.status < 500 && r.status !== 0, 'deflate body handled', String(r.status));
  r = await send('POST', '/api/sync', { body: '{"surveys":[]}', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'zstd-bogus' } });
  ok(r.status === 415 || r.status === 400, 'unknown content-encoding refused', String(r.status));
  r = await send('POST', '/api/sync', { body: Buffer.from('{"surveys":[]}', 'utf16le'), headers: { 'Content-Type': 'application/json; charset=utf-16' } });
  ok(r.status === 415 || r.status === 400 || (r.status === 200 && r.json && r.json.ok === true), 'utf-16 charset refused or decoded correctly', String(r.status));
  const deep = '['.repeat(200000) + ']'.repeat(200000);
  r = await send('POST', '/api/sync', { body: '{"surveys":' + deep + '}', headers: { 'Content-Type': 'application/json' } });
  ok(r.status > 0 && r.status < 500, '200k-deep nesting handled', String(r.status) + ' ' + (r.txt || '').slice(0, 80));
  ok(await alive(), 'server alive after deep nesting');
  r = await send('POST', '/api/sync', { body: '{"surveys": [1,2,', headers: { 'Content-Type': 'application/json' } });
  ok(r.status === 400 && r.json, 'truncated JSON -> 400 JSON', String(r.status));
  r = await send('POST', '/api/sync', { body: '"just a string"', headers: { 'Content-Type': 'application/json' } });
  ok(r.status === 400 && r.json, 'non-object JSON -> 400', String(r.status));
  r = await send('POST', '/api/sync', { body: '{"surveys":[]}', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  ok(r.status === 415, 'form-encoded body refused', String(r.status));
  r = await send('POST', '/api/sync', { body: '{"__proto__":{"admin":true},"surveys":{"length":1e9}}', headers: { 'Content-Type': 'application/json' } });
  ok(r.status === 400, 'array-like object instead of list refused', String(r.status));
  r = await send('POST', '/api/sync', { body: JSON.stringify({ surveys: new Array(200).fill(null) }), headers: { 'Content-Type': 'application/json' } });
  ok(r.status === 200 && r.json && r.json.rejected.length === 50, '200 null records: rejected list capped at 50', String(r.status) + ' ' + (r.json && r.json.rejected.length));
  for (const b of ['{"cursor":0,"records":{"__proto__":[]}}', '{"cursor":0,"records":{"constructor":[]}}', '{"cursor":0,"records":[]}', '{"cursor":{"$gt":0}}', '{"cursor":"0"}', '{"cursor":9007199254740993}', '[]', 'null']) {
    r = await send('POST', '/api/v2/sync', { body: b, headers: { 'Content-Type': 'application/json' } });
    ok(r.status === 400 && r.json && r.json.error, 'v2 sync refuses ' + b, String(r.status) + ' ' + (r.txt || '').slice(0, 80));
  }
  // 3. odd methods / paths
  for (const [m, p] of [['PUT', '/api/surveys'], ['PATCH', '/api/sync'], ['DELETE', '/api/surveys'], ['GET', '/api/surveys/../accidents'], ['GET', '/api/%2e%2e/package.json'], ['GET', '/api/insights/..%2f..%2fdata'], ['TRACE', '/api/health'], ['GET', '/api/export/..%2fsurveys.csv'], ['GET', '/api/export/mentalSurveys.CSV'], ['GET', '/' + 'a'.repeat(5000)]]) {
    r = await send(m, p);
    ok(r.status === 0 || (r.status >= 400 && r.status < 500) || (m === 'GET' && r.status === 200 && p === '/api/surveys/../accidents'), `${m} ${p.slice(0, 40)} -> ${r.status}`, (r.txt || r.err || '').slice(0, 80));
  }
  // 4. random bodies (structure fuzz) within the write budget
  const kinds = ['surveys', 'accidents', 'mentalSurveys', 'firingSurveys', 'firingReports', 'evil', '__proto__', 'constructor'];
  const val = d => { const t = rnd(); if (d > 3 || t < 0.4) return pick([null, 0, -1, 1e308, '', 'x', '😀', true, [], {}, '__proto__', 'a'.repeat(3000)]); if (t < 0.7) return Array.from({ length: Math.floor(rnd() * 5) }, () => val(d + 1)); const o = {}; for (let i = 0; i < 4; i++) o[pick(['id', 'timestamp', 'photo', 'base64', '__proto__', 'w1', 'rankCat', 'incidentAt', 'x'])] = val(d + 1); return o; };
  let worst = 0;
  for (let i = 0; i < N; i++) {
    const body = {}; const k = Math.floor(rnd() * 4); for (let j = 0; j < k; j++) body[pick(kinds)] = rnd() < 0.7 ? Array.from({ length: Math.floor(rnd() * 6) }, () => val(0)) : val(0);
    const raw = rnd() < 0.1 ? JSON.stringify(body).slice(0, Math.floor(rnd() * 40)) : JSON.stringify(body);
    const v2 = rnd() < 0.25; // incremental sync: the same bodies, wrapped as { cursor, records }
    const raw2 = v2 ? JSON.stringify({ cursor: pick([0, 1, -1, 1.5, '3', null, 1e300]), records: body }) : raw;
    r = await send('POST', v2 ? '/api/v2/sync' : pick(['/api/sync', '/api/firingReports', '/api/mentalSurveys', '/api/accidents']), { body: raw2, headers: { 'Content-Type': 'application/json' } });
    if (r.status === 429) { console.log('  (write budget exhausted after', i, 'random bodies)'); break; }
    worst = Math.max(worst, r.status);
    if (r.status >= 500 || r.status === 0 || r.json === null) { ok(false, 'random body #' + i, r.status + ' ' + (r.txt || r.err || '').slice(0, 120) + ' <= ' + raw.slice(0, 120)); }
    else pass++;
  }
  ok(await alive(), 'server alive after random bodies');
  // 5. concurrency: many simultaneous insight requests (engine semaphore + cache)
  const t0 = Date.now();
  const many = await Promise.all(Array.from({ length: 24 }, (_, i) => send('GET', i % 2 ? '/api/insights/firing?days=' + [0, 30, 90][i % 3] : '/api/insights/mental')));
  ok(many.every(x => x.status === 200 || x.status === 503 || x.status === 429), '24 concurrent insight requests: ' + [...new Set(many.map(x => x.status))].join('/') + ' in ' + (Date.now() - t0) + ' ms');
  ok(await alive(), 'server alive after concurrency burst');
  console.log(`HTTP abuse tests: ${pass} passed, ${fail} failed (highest status seen in random bodies: ${worst})`);
  fails.forEach(f => console.log('  FAIL ' + f));
  process.exit(fail ? 1 : 0);
})();
