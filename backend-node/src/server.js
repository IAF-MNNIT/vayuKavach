// IAF Road-Safety API (Express). Bridges the React Native app <-> JSON storage <-> Java analytics engine.
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('./store');
const { runEngine, checkJava } = require('./javaBridge');
const { validateSurvey, validateAccident } = require('./validate');

const PORT = Number(process.env.PORT || 4000);
const UPLOADS = path.join(store.DATA_DIR, 'uploads');

if (process.argv.includes('--reset-only')) { store.ensure(true); console.log('Data reset (seed files are empty unless regenerated).'); process.exit(0); }
store.ensure(false);
if (!fs.existsSync(UPLOADS)) fs.mkdirSync(UPLOADS, { recursive: true });

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use((req, res, next) => { const t = Date.now(); res.on('finish', () => console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - t} ms)`)); next(); });
app.use('/uploads', express.static(UPLOADS));

const counts = () => ({ surveys: store.read('surveys').length, accidents: store.read('accidents').length });

app.get('/api/health', async (req, res) => {
  res.json({ ok: true, service: 'iaf-road-safety-api', rev: store.getRev(), counts: counts(), java: await checkJava(), time: new Date().toISOString() });
});
app.get('/api/rev', (req, res) => res.json({ rev: store.getRev(), counts: counts() }));
app.get('/api/schema', (req, res) => res.sendFile(path.join(store.DATA_DIR, 'surveySchema.json')));

app.get('/api/surveys', (req, res) => res.json(store.read('surveys')));
app.post('/api/surveys', (req, res) => {
  const errors = validateSurvey(req.body);
  if (errors.length) return res.status(400).json({ error: 'Validation failed', errors });
  const rec = Object.assign({}, req.body, { receivedAt: new Date().toISOString() });
  store.upsert('surveys', [rec]);
  res.status(201).json({ ok: true, id: rec.id, rev: store.getRev() });
});

function savePhoto(rec) {
  if (rec.photo && rec.photo.base64) {
    const ext = (rec.photo.mime || 'image/jpeg').indexOf('png') >= 0 ? 'png' : 'jpg';
    const name = rec.id.replace(/[^A-Za-z0-9_-]/g, '') + '.' + ext;
    fs.writeFileSync(path.join(UPLOADS, name), Buffer.from(rec.photo.base64, 'base64'));
    rec.photo = { uri: rec.photo.uri, serverPath: '/uploads/' + name, uploaded: true };
  }
  return rec;
}
app.get('/api/accidents', (req, res) => res.json(store.read('accidents')));
app.post('/api/accidents', (req, res) => {
  const errors = validateAccident(req.body);
  if (errors.length) return res.status(400).json({ error: 'Validation failed', errors });
  const rec = savePhoto(Object.assign({}, req.body, { receivedAt: new Date().toISOString() }));
  store.upsert('accidents', [rec]);
  res.status(201).json({ ok: true, id: rec.id, rev: store.getRev() });
});
app.delete('/api/:kind(surveys|accidents)/:id', (req, res) => res.json({ ok: store.remove(req.params.kind, req.params.id), rev: store.getRev() }));

// Two-way sync: the app pushes records it created offline; gets back the full merged dataset.
app.post('/api/sync', (req, res) => {
  const body = req.body || {}; const rejected = [];
  const sv = (body.surveys || []).filter(r => { const e = validateSurvey(r); if (e.length) rejected.push({ id: r && r.id, errors: e }); return !e.length; });
  const ac = (body.accidents || []).filter(r => { const e = validateAccident(r); if (e.length) rejected.push({ id: r && r.id, errors: e }); return !e.length; }).map(r => savePhoto(Object.assign({}, r)));
  store.upsert('surveys', sv); store.upsert('accidents', ac);
  res.json({ ok: true, rev: store.getRev(), accepted: { surveys: sv.length, accidents: ac.length }, rejected,
    surveys: store.read('surveys'), accidents: store.read('accidents').map(r => r.photo && r.photo.base64 ? Object.assign({}, r, { photo: { uri: r.photo.uri } }) : r) });
});

// Insights computed by the Java engine
app.get('/api/insights', async (req, res) => {
  const rank = req.query.rank || 'all', command = req.query.command || 'all', days = Number(req.query.days || 0);
  try {
    const out = await runEngine({ surveysFile: store.FILES.surveys, accidentsFile: store.FILES.accidents, rank, command, days, rev: store.getRev() });
    res.json(Object.assign({ rev: store.getRev() }, out));
  } catch (e) {
    res.status(503).json({ error: e.message, hint: 'The app will fall back to its on-device engine.' });
  }
});

function toCsv(rows) {
  const keys = []; rows.forEach(r => Object.keys(r).forEach(k => { if (keys.indexOf(k) < 0 && k !== 'photo') keys.push(k); }));
  const esc = v => { if (v === null || v === undefined) return ''; const s = Array.isArray(v) ? v.join('; ') : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [keys.join(',')].concat(rows.map(r => keys.map(k => esc(r[k])).join(','))).join('\n');
}
app.get('/api/export/:kind(surveys|accidents).csv', (req, res) => {
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${req.params.kind}.csv"`);
  res.send(toCsv(store.read(req.params.kind)));
});
app.post('/api/reset', (req, res) => { store.ensure(true); res.json({ ok: true, rev: store.getRev(), counts: counts() }); });

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

app.listen(PORT, '0.0.0.0', async () => {
  const ips = []; Object.values(os.networkInterfaces()).forEach(l => (l || []).forEach(i => { if (i.family === 'IPv4' && !i.internal) ips.push(i.address); }));
  const java = await checkJava();
  console.log('\n  IAF Road-Safety API running');
  console.log(`  Local:            http://localhost:${PORT}/api/health`);
  console.log(`  Android emulator: http://10.0.2.2:${PORT}`);
  ips.forEach(ip => console.log(`  Phone on Wi-Fi:   http://${ip}:${PORT}`));
  console.log(`  Data: ${counts().surveys} surveys, ${counts().accidents} accidents`);
  console.log(`  Java: ${java.available ? java.version : 'NOT FOUND (' + java.error + ')'}`);
  console.log(`  JAR:  ${java.jar || 'not built yet: run analytics-java\\build.ps1'}\n`);
});
