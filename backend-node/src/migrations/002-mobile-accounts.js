// Accounts are identified by mobile number instead of e-mail address and password.
//
// Nothing is deleted. The old sign-in fields of every account move to `legacy`, where the server no longer uses
// them but down() can put them back. Existing accounts have no mobile number yet: an administrator can enter it
// in the portal (Users > Without a number), or the person simply registers again. Surveys and reports are not
// affected either way, because they were never linked to accounts.
const OLD = ['email', 'passwordHash', 'role', 'tokenVersion', 'mustChangePassword'];
const NEW = ['mobile', 'formerMobile', 'mobileVerifiedAt', 'status', 'statusReason', 'statusChangedAt', 'registeredVia', 'lastLoginOn', 'auditOutbox', 'legacy'];
const ASIDE = 'usersWithoutEmail'; // accounts version 1 cannot hold, kept here by down()
const field = k => '$' + k;
const dropIndex = (c, name) => c.dropIndex(name).catch(e => { if (e && (e.code === 27 || e.code === 26)) return; throw e; }); // already gone

module.exports = {
  title: 'Accounts by mobile number (old sign-in data is kept aside)',
  async up(db, log) {
    const users = db.col('users');
    await dropIndex(users, 'email_unique'); // first: it would not allow more than one account without an e-mail address
    // accounts that were upgraded before and undone by down() get their version 2 data back, together with
    // whatever changed in the old fields since
    const legacy = Object.assign(Object.fromEntries(OLD.map(k => [k, field(k)])), { passwordHash: { $ifNull: ['$passwordHash', '$v2.legacy.passwordHash'] } });
    const back = await users.updateMany({ status: { $exists: false }, v2: { $exists: true } }, [
      { $replaceWith: { $mergeObjects: ['$$ROOT', '$v2', { legacy }] } }, { $unset: ['v2'].concat(OLD) },
    ]);
    const r = await users.updateMany({ status: { $exists: false } }, [
      { $set: { legacy: Object.fromEntries(OLD.map(k => [k, field(k)])), status: 'active', registeredVia: 'legacy', mobileVerifiedAt: null, lastLoginOn: null, auditOutbox: [] } },
      { $unset: OLD },
    ]);
    const aside = await db.col(ASIDE).find({}).toArray();
    for (const u of aside) await users.replaceOne({ _id: u._id }, u, { upsert: true });
    if (aside.length) await db.col(ASIDE).drop();
    await users.createIndex({ mobile: 1 }, { unique: true, name: 'mobile_unique', partialFilterExpression: { mobile: { $type: 'string' } } });
    await users.createIndex({ 'legacy.email': 1 }, { unique: true, name: 'legacy_email_unique', partialFilterExpression: { 'legacy.email': { $type: 'string' } } });
    await users.createIndex({ status: 1, createdAt: -1 }, { name: 'status_created' });
    if (r.modifiedCount) log(`${r.modifiedCount} existing account(s) kept; enter their mobile numbers in the portal, or let people register again`);
    if (back.modifiedCount + aside.length) log(`${back.modifiedCount + aside.length} account(s) restored from an earlier upgrade`);
    const formerAdmins = await users.countDocuments({ 'legacy.role': 'admin' });
    if (formerAdmins) log(`${formerAdmins} former administrator(s) are ordinary users now; appoint administrators in the portal`);
  },
  async down(db, log) {
    const users = db.col('users');
    for (const name of ['mobile_unique', 'legacy_email_unique', 'status_created']) await dropIndex(users, name);
    const extra = await users.find({ 'legacy.email': { $exists: false }, status: { $exists: true } }).toArray();
    for (const u of extra) await db.col(ASIDE).replaceOne({ _id: u._id }, u, { upsert: true });
    if (extra.length) { await users.deleteMany({ _id: { $in: extra.map(u => u._id) } }); log(`${extra.length} account(s) without an e-mail address moved to ${ASIDE}: version 1 cannot use them`); }
    // deactivated and removed accounts get no password back: version 1 could not keep them out otherwise
    const r = await users.updateMany({ status: { $exists: true } }, [
      { $set: Object.assign({ v2: Object.fromEntries(NEW.map(k => [k, field(k)])) }, Object.fromEntries(OLD.map(k => [k, '$legacy.' + k]))) },
      { $set: { passwordHash: { $cond: [{ $eq: ['$status', 'active'] }, '$passwordHash', null] } } },
      { $unset: NEW },
    ]);
    await users.createIndex({ email: 1 }, { unique: true, name: 'email_unique' });
    log(`${r.modifiedCount} account(s) can sign in with e-mail address and password again`);
  },
};
