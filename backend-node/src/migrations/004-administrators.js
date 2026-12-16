// Administrators of the portal. The second index is what guarantees a single Supreme Admin: the database itself
// refuses another one, whatever the server does.
module.exports = {
  title: 'Administrators: one per user, exactly one Supreme Admin',
  async up(db) {
    const a = db.col('admins');
    await a.createIndex({ id: 1 }, { unique: true, name: 'id_unique' });
    await a.createIndex({ role: 1 }, { unique: true, name: 'one_supreme', partialFilterExpression: { role: 'supreme' } });
    await a.createIndex({ userId: 1 }, { unique: true, name: 'user_unique' });
  },
  async down(db, log) { log(`${await db.col('admins').countDocuments({})} administrator(s) kept for a later upgrade`); },
};
