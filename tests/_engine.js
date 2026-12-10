// Test helper: Node cannot load the app's engine files directly (ES modules with extensionless imports inside
// a CommonJS package), so each run copies mobile-app/src/engine/*.js to tests/.engine/*.mjs with explicit
// extensions. The copies are regenerated every time and are git-ignored.
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
function prepareEngine() {
  const src = path.join(ROOT, 'mobile-app', 'src', 'engine'), out = path.join(__dirname, '.engine');
  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(src).filter(f => f.endsWith('.js'))) {
    fs.writeFileSync(path.join(out, f.replace(/\.js$/, '.mjs')), fs.readFileSync(path.join(src, f), 'utf8').replace(/from '\.\/(\w+)'/g, "from './$1.mjs'"));
  }
  return out;
}
module.exports = { ROOT, prepareEngine };
