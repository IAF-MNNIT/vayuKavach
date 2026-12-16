// Checks the activity log of the test database in a process of its own (run by admin-portal.test.js).
const path = require('path');
const src = f => require(path.join(__dirname, '..', 'backend-node', 'src', f));
(async () => {
  await src('db').connect();
  await src('secrets').init();
  console.log(JSON.stringify(await src('admin/audit').verify()));
  await src('db').close();
})().catch(e => { console.log(JSON.stringify({ error: e.message })); process.exit(1); });
