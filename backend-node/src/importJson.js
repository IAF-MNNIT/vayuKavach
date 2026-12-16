// One-time import of the old JSON-file data into MongoDB.
//   npm run import-json                 reads backend-node/data
//   npm run import-json -- <folder>     reads another folder
// Docker (folder mounted read-only at /import). STOP THE API FIRST: a running server only sees records it wrote
// itself until it restarts (it never trusts another process's seq counter, so no phone can skip a record):
//   docker compose stop api
//   docker compose run --rm -v ./backend-node/data:/import:ro api npm run import-json -- /import
//   docker compose start api
//
// Reads surveys.json, accidents.json, mentalSurveys.json, firingSurveys.json, firingReports.json and users.json,
// plus photos from <folder>/uploads. Records go through the normal write queue in file order and get seqs;
// ids already in the database are skipped, so running it twice is safe. Records were validated when they were
// first stored; only the id is checked again here. Accounts keep their e-mail address only as a reminder (they
// sign in by mobile number now: an administrator enters it in the portal, or the person registers again);
// accounts whose e-mail address already exists are skipped.
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const db = require('./db');
const store = require('./store');
const migrate = require('./migrate');

const ID_RE = /^[A-Za-z0-9_-]{3,64}$/;
const PHOTO_RE = /^[A-Za-z0-9_-]+\.(jpg|png)$/;

function readList(file) {
  if (!fs.existsSync(file)) return null;
  const v = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(v)) throw new Error(path.basename(file) + ' is not a JSON list');
  return v;
}

(async () => {
  const dir = path.resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : cfg.DATA_DIR);
  if (!fs.existsSync(dir)) throw new Error('Folder not found: ' + dir);
  cfg.check();
  await db.connect();
  await migrate.assertCurrent();
  await store.init();
  console.log(`Importing from ${dir} into database ${cfg.MONGODB_DB}`);

  for (const kind of store.KINDS) {
    const list = readList(path.join(dir, kind + '.json'));
    if (list === null) { console.log(`  ${kind}: no file`); continue; }
    const good = list.filter(r => r && typeof r === 'object' && typeof r.id === 'string' && ID_RE.test(r.id));
    let added = 0, known = 0;
    for (let i = 0; i < good.length; i += 200) {
      const r = await store.insertNew(kind, good.slice(i, i + 200));
      added += r.added.length; known += r.known.length;
    }
    console.log(`  ${kind}: ${added} inserted, ${known} already there${list.length - good.length ? `, ${list.length - good.length} skipped (bad id)` : ''}`);
  }

  const accounts = readList(path.join(dir, 'users.json'));
  if (accounts) {
    let added = 0, known = 0;
    for (const u of accounts) {
      if (!u || typeof u.email !== 'string' || typeof u.id !== 'string') continue;
      const { email, passwordHash, role, tokenVersion, mustChangePassword, ...rest } = u; // the same layout as migration 002
      const legacy = { email: email.trim().toLowerCase(), passwordHash, role, tokenVersion, mustChangePassword };
      try { await db.col('users').insertOne(Object.assign(rest, { legacy, status: 'active', registeredVia: 'legacy', mobileVerifiedAt: null, lastLoginOn: null, auditOutbox: [] })); added++; }
      catch (e) { if (!e || e.code !== 11000) throw e; known++; }
    }
    console.log(`  accounts: ${added} inserted, ${known} already there`);
  } else console.log('  accounts: no users.json');

  const up = path.join(dir, 'uploads');
  if (fs.existsSync(up) && path.resolve(up) !== path.resolve(cfg.UPLOADS)) {
    fs.mkdirSync(cfg.UPLOADS, { recursive: true });
    let n = 0;
    for (const f of fs.readdirSync(up)) {
      if (!PHOTO_RE.test(f) || fs.existsSync(path.join(cfg.UPLOADS, f))) continue;
      fs.copyFileSync(path.join(up, f), path.join(cfg.UPLOADS, f)); n++;
    }
    console.log(`  photos: ${n} copied`);
  }
  console.log(`Done. Latest seq: ${store.getRev()}`);
  console.log('If the API server was running during the import, restart it now so it sees the imported records.');
  await db.close();
})().catch(async e => { console.error('Import failed: ' + (e && e.message ? e.message : e)); await db.close().catch(() => {}); process.exit(1); });
