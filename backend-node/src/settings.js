// Application settings an administrator can change in the portal (one document, `settings` { _id: 'app' }).
// Security settings (OTP, sessions, the Supreme Admin's number) are deliberately not here: they can only be
// changed on the server itself.
const db = require('./db');
const cfg = require('./config');
const audit = require('./admin/audit');
const { fail } = require('./http');

const col = () => db.col('settings');
const cache = db.cached(async id => col().findOne({ _id: id }));

// name -> { label, check(value) -> message | null, value when never changed }
const DEFS = {
  selfRegistration: {
    label: 'New people can register themselves in the app',
    initial: true,
    check: v => (typeof v === 'boolean' ? null : 'selfRegistration must be true or false'),
  },
  pollingIntervalSeconds: {
    label: 'How often signed-in phones and the portal look for new data by themselves',
    initial: cfg.POLLING_SECONDS,
    check: v => (Number.isInteger(v) && v >= 300 && v <= 14400 && v % 60 === 0 ? null : 'pollingIntervalSeconds must be a whole number of minutes from 5 to 240'),
  },
};

const read = d => Object.fromEntries(Object.keys(DEFS).map(k => [k, d && d[k] !== undefined && d[k] !== null ? d[k] : DEFS[k].initial]));
const get = async () => read(await cache.get('app'));

// ctx: who is changing it, for the activity log
async function update(ctx, patch) {
  const keys = Object.keys(patch);
  const unknown = keys.filter(k => !Object.prototype.hasOwnProperty.call(DEFS, k));
  if (unknown.length) throw fail(400, 'BAD_SETTING', 'Unknown setting: ' + unknown[0].slice(0, 40));
  const errors = keys.map(k => DEFS[k].check(patch[k])).filter(Boolean);
  if (errors.length) throw fail(400, 'BAD_SETTING', errors[0], { errors });
  const before = read(await col().findOne({ _id: 'app' }));
  const changed = keys.filter(k => patch[k] !== before[k]);
  if (!changed.length) return before;
  const entry = audit.entry(ctx, 'settings.update', { type: 'settings', id: 'app', label: 'Application settings' }, { changes: changed.map(k => ({ setting: k, from: before[k], to: patch[k] })) });
  const doc = await audit.change('settings', { _id: 'app' }, { $set: Object.assign({ updatedAt: new Date().toISOString() }, Object.fromEntries(changed.map(k => [k, patch[k]]))) }, entry);
  cache.drop('app');
  if (!doc) throw fail(500, 'NO_SETTINGS', 'The settings document is missing. Run the database migrations.');
  return read(doc);
}

module.exports = { DEFS, get, update };
