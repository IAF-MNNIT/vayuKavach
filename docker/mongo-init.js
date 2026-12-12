// Runs once, when the mongo-data volume is first created (MongoDB's docker-entrypoint-initdb.d).
// Creates the account the API uses: read/write on the `vayu` database only. The root account is only for
// setup and backups. Changing MONGO_APP_PASSWORD later does NOT change this account: see INSTALL.md.
const pw = process.env.MONGO_APP_PASSWORD;
if (!pw) throw new Error('MONGO_APP_PASSWORD is not set');
db.getSiblingDB('vayu').createUser({ user: 'vayu_app', pwd: pw, roles: [{ role: 'readWrite', db: 'vayu' }] });
print('Created database user vayu_app');
