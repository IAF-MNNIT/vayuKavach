// Server command for the Supreme Admin of the admin portal. Needs access to the server itself, on purpose.
//   npm run supreme-admin                  set up the Supreme Admin (SUPREME_ADMIN_MOBILE_NUMBER) if needed and
//                                          issue a one-time password: for the first sign-in, or when it was forgotten
//   npm run supreme-admin -- --transfer    after SUPREME_ADMIN_MOBILE_NUMBER was changed: take the role from the
//                                          former number first
// Docker: docker compose exec api npm run supreme-admin
// The password is shown once, stored only as a hash, and must be changed at the first sign-in. Signing in also needs
// a one-time password sent to the number.
const cfg = require('./config');
const db = require('./db');
const secrets = require('./secrets');
const migrate = require('./migrate');
const audit = require('./admin/audit');
const admins = require('./admin/admins');

(async () => {
  cfg.check();
  const args = process.argv.slice(2);
  if (args.some(a => a !== '--transfer')) throw new Error('Usage: npm run supreme-admin [-- --transfer]');
  if (!cfg.SUPREME_ADMIN_MOBILE) throw new Error('Set SUPREME_ADMIN_MOBILE_NUMBER in the server settings (.env) first, then restart the server.');
  await db.connect();
  await migrate.assertCurrent();
  await secrets.init();
  await audit.recover();
  let s = await admins.ensureSupreme();
  if (s.state === 'mismatch') {
    if (!args.includes('--transfer')) throw new Error(`The Supreme Admin is another person: ${s.user ? s.user.name : s.admin.id}. To move the role to the number in SUPREME_ADMIN_MOBILE_NUMBER, run the command again with -- --transfer.`);
    const old = await admins.retireSupreme();
    console.log(`  ${old.user ? old.user.name : old.admin.id} is no longer the Supreme Admin and has no access to the portal any more.`);
    s = await admins.ensureSupreme();
  }
  const r = await admins.issueSupremePassword();
  console.log(`\n  Supreme Admin:      ${r.user.name} (${r.user.mobile})`);
  console.log(`  One-time password:  ${r.password}`);
  console.log('\n  It is shown only now. Sign in to the vayuKavachAdmin portal with the mobile number, the SMS code and');
  console.log('  this password; the portal then asks for a password of your own.\n');
  await db.close();
})().catch(async e => { console.error('\n  ' + (e && e.message ? e.message : e) + '\n'); await db.close().catch(() => {}); process.exit(1); });
