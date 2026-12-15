// Prints the admin API's own list of routes (run by admin-portal.test.js with the test server's settings).
const path = require('path');
process.stdout.write(JSON.stringify(require(path.join(__dirname, '..', 'backend-node', 'src', 'adminApi.js')).ROUTES) + '\n');
process.exit(0);
