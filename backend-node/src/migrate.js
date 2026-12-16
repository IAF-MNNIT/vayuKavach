// Database migrations: numbered files in src/migrations, applied in order, each one once. Which ones have run is
// kept in the `migrations` collection. Described in docs/DATABASE.md.
//
//   npm run migrate                     apply everything that is pending (safe to repeat)
//   npm run migrate -- --status         show what has run and what is pending; changes nothing
//   npm run migrate -- --down <number>  undo the migrations from the newest one back to and including <number>,
//                                       e.g. --down 002 before going back to version 1. Make a backup first.
// Docker runs the first command by itself before the server starts (service "migrate" in docker-compose.yml).
//
// A migration exports { title, up(db, log), down(db, log) }. up() must be safe to run again after it was
// interrupted halfway, because MongoDB runs here without transactions.
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('./config');
const dbc = require('./db');

const DIR = path.join(__dirname, 'migrations');
const FILE_RE = /^(\d{3})-[a-z0-9-]+\.js$/;
const all = () => fs.readdirSync(DIR).filter(f => FILE_RE.test(f)).sort().map(f => Object.assign({ id: f.slice(0, -3) }, require(path.join(DIR, f))));
const col = () => dbc.col('migrations');
const applied = async () => new Set((await col().find({}, { projection: { _id: 1 } }).toArray()).map(d => d._id));

async function status() {
  const done = await applied(), known = all();
  return { pending: known.filter(m => !done.has(m.id)), done: known.filter(m => done.has(m.id)), unknown: [...done].filter(id => !known.some(m => m.id === id)) };
}
// called by the server before it starts: it must never run on a database laid out for another version
async function assertCurrent() {
  const s = await status();
  if (s.unknown.length) throw new Error(`The database was changed by a newer version of the server (${s.unknown.join(', ')}). Install that version, or restore a backup.`);
  if (s.pending.length) throw new Error(`The database is not up to date (${s.pending.map(m => m.id).join(', ')}).\n    Run "npm run migrate" first. With Docker: docker compose run --rm migrate`);
}

// one runner at a time, also across processes; a lock left by a crashed runner expires after ten minutes
async function locked(fn) {
  const now = new Date(), holder = `${os.hostname()}:${process.pid}`;
  try { await dbc.col('meta').updateOne({ _id: 'migrationLock', until: { $lt: now } }, { $set: { holder, until: new Date(now.getTime() + 600000) } }, { upsert: true }); }
  catch (e) { if (e && e.code === 11000) throw new Error('Another migration is running. Try again when it has finished.'); throw e; }
  try { return await fn(); } finally { await dbc.col('meta').deleteOne({ _id: 'migrationLock', holder }).catch(() => {}); }
}
async function up(log = console.log) {
  return locked(async () => {
    const s = await status();
    if (s.unknown.length) throw new Error(`The database was changed by a newer version (${s.unknown.join(', ')})`);
    for (const m of s.pending) {
      const t = Date.now();
      log(`  ${m.id}: ${m.title}`);
      await m.up(dbc, x => log('      ' + x));
      await col().insertOne({ _id: m.id, title: m.title, appliedAt: new Date(), ms: Date.now() - t, version: cfg.VERSION });
    }
    return s.pending.length;
  });
}
async function down(number, log = console.log) {
  return locked(async () => {
    const done = (await status()).done.reverse();
    if (!done.some(m => m.id.startsWith(number + '-'))) throw new Error(`Migration ${number} has not been applied`);
    let n = 0;
    for (const m of done) {
      log(`  undo ${m.id}: ${m.title}`);
      await m.down(dbc, x => log('      ' + x));
      await col().deleteOne({ _id: m.id }); n++;
      if (m.id.startsWith(number + '-')) break;
    }
    return n;
  });
}

module.exports = { up, down, status, assertCurrent };

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    cfg.check();
    await dbc.connect();
    if (args[0] === '--status') {
      const s = await status();
      s.done.forEach(m => console.log(`  applied  ${m.id}: ${m.title}`)); s.pending.forEach(m => console.log(`  PENDING  ${m.id}: ${m.title}`));
      s.unknown.forEach(id => console.log(`  UNKNOWN  ${id} (from a newer version)`));
    } else if (args[0] === '--down') {
      if (!/^\d{3}$/.test(args[1] || '')) throw new Error('Usage: npm run migrate -- --down <number>, for example --down 002');
      console.log(`Done: ${await down(args[1])} migration(s) undone in ${cfg.MONGODB_DB}.`);
    } else if (args.length) throw new Error('Unknown option ' + args[0]);
    else { const n = await up(); console.log(n ? `Done: ${n} migration(s) applied to ${cfg.MONGODB_DB}.` : `Database ${cfg.MONGODB_DB} is up to date.`); }
    await dbc.close();
  })().catch(async e => { console.error('\n  Migration failed: ' + (e && e.message ? e.message : e) + '\n'); await dbc.close().catch(() => {}); process.exit(1); });
}
