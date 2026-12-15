// Sessions and one-time passwords. Both are temporary: MongoDB removes each document when its time is up.
module.exports = {
  title: 'Sessions and one-time passwords, deleted automatically when they expire',
  async up(db) {
    const s = db.col('sessions'), c = db.col('otpChallenges');
    await s.createIndex({ expiresAt: 1 }, { name: 'expire', expireAfterSeconds: 0 });
    await s.createIndex({ userId: 1 }, { name: 'user' });
    await s.createIndex({ adminId: 1 }, { name: 'admin', sparse: true });
    await c.createIndex({ purgeAt: 1 }, { name: 'expire', expireAfterSeconds: 0 });
    await c.createIndex({ who: 1, purpose: 1, createdAt: -1 }, { name: 'recent' });
  },
  async down(db, log) {
    for (const name of ['sessions', 'otpChallenges']) await db.col(name).drop().catch(e => { if (!e || e.code !== 26) throw e; });
    log('everyone is signed out');
  },
};
