// Promote (or demote) an existing account. The person signs up in the app first.
//   npm run make-admin -- someone@example.com            -> role admin
//   npm run make-admin -- someone@example.com --demote   -> role user
// Docker: docker compose exec api npm run make-admin -- someone@example.com
// A running server picks the change up within 15 seconds (it caches accounts briefly); no restart needed.
const db = require('./db');
const users = require('./users');

(async () => {
  const email = process.argv[2];
  const demote = process.argv.includes('--demote');
  if (!email || email.startsWith('--')) { console.error('Usage: npm run make-admin -- <email> [--demote]'); process.exit(1); }
  await db.connect();
  const u = await users.byEmail(email);
  if (!u) { console.error(`No account with email ${email}. Sign up in the app first.`); await db.close(); process.exit(1); }
  await users.update(u.id, { role: demote ? 'user' : 'admin' });
  console.log(`${u.email} (${u.name}) is now ${demote ? 'a regular user' : 'an admin'}. The running server picks this up within 15 seconds.`);
  await db.close();
})().catch(async e => { console.error('Failed: ' + (e && e.message ? e.message : e)); await db.close().catch(() => {}); process.exit(1); });
