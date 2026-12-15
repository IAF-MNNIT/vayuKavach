// The indexes version 1 created at every start. On an existing database they are already there.
module.exports = {
  title: 'Indexes for records and accounts',
  async up(db) {
    const records = db.col('records');
    await records.createIndex({ kind: 1, id: 1 }, { unique: true, name: 'kind_id_unique' });
    await records.createIndex({ seq: 1 }, { unique: true, name: 'seq_unique' });
    await records.createIndex({ kind: 1, seq: 1 }, { name: 'kind_seq' });
    await db.col('users').createIndex({ id: 1 }, { unique: true, name: 'id_unique' });
  },
  async down() { /* version 1 uses the same indexes */ },
};
