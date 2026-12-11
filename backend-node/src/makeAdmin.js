// Promote (or demote) an existing account. The person signs up in the app first.
//   npm run make-admin -- someone@example.com            -> role admin
//   npm run make-admin -- someone@example.com --demote   -> role user
// Run it on the server machine; restart the server afterwards if it is running (it caches accounts).
const users = require('./users');

const email = process.argv[2];
const demote = process.argv.includes('--demote');
if (!email || email.startsWith('--')) { console.error('Usage: npm run make-admin -- <email> [--demote]'); process.exit(1); }
const u = users.byEmail(email);
if (!u) { console.error(`No account with email ${email}. Sign up in the app first.`); process.exit(1); }
users.update(u.id, { role: demote ? 'user' : 'admin' });
console.log(`${u.email} (${u.name}) is now ${demote ? 'a regular user' : 'an admin'}. Restart the server if it is running.`);
