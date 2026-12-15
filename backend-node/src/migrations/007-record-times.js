// The portal lists reports by when they happened and surveys by when they were answered, newest first. Mental-health
// responses have no such list and are left out of these indexes.
const INDEXES = [
  ['surveys_by_time', 'data.timestamp', ['surveys', 'firingSurveys']],
  ['reports_by_time', 'data.incidentAt', ['accidents', 'firingReports']],
];
module.exports = {
  title: 'Indexes for records by date',
  async up(db) {
    for (const [name, time, kinds] of INDEXES) await db.col('records').createIndex({ kind: 1, [time]: -1, seq: -1 }, { name, partialFilterExpression: { kind: { $in: kinds } } });
  },
  async down(db) {
    for (const [name] of INDEXES) await db.col('records').dropIndex(name).catch(e => { if (!e || (e.code !== 26 && e.code !== 27)) throw e; });
  },
};
