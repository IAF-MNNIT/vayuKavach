// The admin activity log. down() never removes entries.
module.exports = {
  title: 'Admin activity log',
  async up(db) {
    const l = db.col('adminAudit');
    await l.createIndex({ seq: 1 }, { unique: true, name: 'seq_unique' });
    await l.createIndex({ action: 1, seq: -1 }, { name: 'action' });
    await l.createIndex({ 'actor.adminId': 1, seq: -1 }, { name: 'actor' });
    await l.createIndex({ at: 1 }, { name: 'time' });
    await db.col('meta').updateOne({ _id: 'auditHead' }, { $setOnInsert: { seq: 0, hash: '' } }, { upsert: true });
  },
  async down(db, log) { log(`${await db.col('adminAudit').countDocuments({})} log entr(ies) kept`); },
};
