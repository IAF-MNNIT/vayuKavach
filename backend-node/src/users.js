// User accounts (JSON file, atomic writes). Kept apart from the survey/report collections:
// accounts are never synced to devices, never exported, and survive `npm run reset-data`.
// Records are NOT linked to accounts: nothing here is ever written into a survey or report.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR } = require('./store');

const FILE = path.join(DATA_DIR, 'users.json');
let cache = null;

function all() {
  if (!cache) {
    let list = [];
    if (fs.existsSync(FILE)) {
      try { list = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { list = null; }
      if (!Array.isArray(list)) {
        // never silently lose accounts: keep a copy, then refuse to start (an empty user list would let anyone re-register as admin's email)
        const bak = FILE + '.corrupt-' + Date.now();
        try { fs.copyFileSync(FILE, bak); } catch (e) { /* ignore */ }
        throw new Error(`users.json is damaged; a copy was saved as ${path.basename(bak)}. Fix or remove it, then restart.`);
      }
    }
    cache = list;
  }
  return cache;
}
function save(list) {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
  cache = list;
}

const normEmail = e => String(e || '').trim().toLowerCase();
const byEmail = email => all().find(u => u.email === normEmail(email)) || null;
const byId = id => all().find(u => u.id === id) || null;

function insert(user) {
  if (byEmail(user.email)) return false;
  save(all().concat([user]));
  return true;
}
// shallow update of one user; returns the updated user or null
function update(id, patch) {
  const list = all(); const i = list.findIndex(u => u.id === id);
  if (i < 0) return null;
  const next = list.slice(); next[i] = Object.assign({}, list[i], patch, { updatedAt: new Date().toISOString() });
  save(next);
  return next[i];
}
const newId = () => 'USR-' + crypto.randomBytes(9).toString('base64url');

// what a client may see about an account (never the hash or the token version)
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, email: u.email, name: u.name, rank: u.rank, serviceNo: u.serviceNo, unit: u.unit, command: u.command, role: u.role, mustChangePassword: !!u.mustChangePassword, createdAt: u.createdAt };
}

module.exports = { FILE, all, byEmail, byId, insert, update, newId, normEmail, publicUser };
