// Thin REST client for backend-node. Every call times out quickly so the app stays snappy offline.
// If the server is configured with API_KEY, the key entered in Settings is sent as X-API-Key.
// The signed-in session's JWT is sent as "Authorization: Bearer <token>".
let apiKey = '';
let token = '';
let onAuthLost = null; // called when the server says the session is no longer valid
export function setApiKey(k) { apiKey = typeof k === 'string' ? k.trim() : ''; }
export function setAuthToken(t) { token = typeof t === 'string' ? t : ''; }
export function hasAuthToken() { return !!token; }
export function setAuthLostHandler(fn) { onAuthLost = fn; }

async function req(base, path, opts = {}, timeoutMs = 5000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl && ctrl.abort(), timeoutMs);
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['X-API-Key'] = apiKey;
  if (token && !opts.noAuth) headers.Authorization = 'Bearer ' + token;
  try {
    const res = await fetch(String(base || '').replace(/\/+$/, '') + path, Object.assign({ headers, signal: ctrl ? ctrl.signal : undefined }, opts));
    const txt = await res.text();
    let body = null; try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = null; }
    if (!res.ok) {
      const err = new Error((body && body.error) || ('HTTP ' + res.status)); err.status = res.status; err.code = body && body.code; err.errors = body && body.errors;
      // expired / revoked token, or an admin-issued temporary password that must be changed first
      if (token && !opts.noAuth && (err.code === 'AUTH_REQUIRED' || err.code === 'PASSWORD_CHANGE_REQUIRED') && onAuthLost) onAuthLost(err.code);
      throw err;
    }
    return body;
  } finally { clearTimeout(timer); }
}
const post = (body, extra) => Object.assign({ method: 'POST', body: JSON.stringify(body) }, extra);

export const api = {
  health: base => req(base, '/api/health', {}, 4000),
  rev: base => req(base, '/api/rev', {}, 3000),
  sync: (base, payload) => req(base, '/api/sync', post(payload), 25000), // original full sync (older servers)
  syncV2: (base, body) => req(base, '/api/v2/sync', post(body), 30000), // incremental: { cursor, epoch, records }
  insights: (base, f) => req(base, `/api/insights?rank=${encodeURIComponent(f.rankGroup || 'all')}&command=${encodeURIComponent(f.command || 'all')}&days=${f.days || 0}`, {}, 20000),
  moduleInsights: (base, m, f) => req(base, `/api/insights/${m}?group=${encodeURIComponent(f.group || 'all')}&days=${f.days || 0}`, {}, 20000),
  // accounts
  signup: (base, body) => req(base, '/api/auth/signup', post(body, { noAuth: true }), 15000),
  login: (base, email, password) => req(base, '/api/auth/login', post({ email, password }, { noAuth: true }), 15000),
  me: base => req(base, '/api/auth/me', {}, 8000),
  updateMe: (base, patch) => req(base, '/api/auth/me', { method: 'PATCH', body: JSON.stringify(patch) }, 10000),
  changePassword: (base, current, next) => req(base, '/api/auth/password', post({ current, next }), 15000),
  // admin
  users: base => req(base, '/api/admin/users', {}, 10000),
  resetPassword: (base, id) => req(base, `/api/admin/users/${encodeURIComponent(id)}/reset-password`, post({}), 15000),
};
