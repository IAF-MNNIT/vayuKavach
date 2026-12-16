// Application settings changed in the portal. An empty document means: everything at its initial value.
module.exports = {
  title: 'Application settings',
  async up(db) { await db.col('settings').updateOne({ _id: 'app' }, { $setOnInsert: { auditOutbox: [] } }, { upsert: true }); },
  async down() { /* version 1 ignores the collection; the settings are kept for a later upgrade */ },
};
