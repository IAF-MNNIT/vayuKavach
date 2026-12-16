// Thin REST client for backend-node. Every call times out quickly so the app stays snappy offline.
// If the server is configured with API_KEY, the key entered in Settings is sent as X-API-Key.
// The signed-in session's token is sent as "Authorization: Bearer <token>", only to the server that issued it and
// only while its time is not up.
import { normUrl, lossOf } from './authCore';

let apiKey = '';
let session = null; // { token, server, expiresAt }
let onAuthLost = null; // called when the server says the session is over: (code, message)
export function setApiKey(k) { apiKey = typeof k === 'string' ? k.trim() : ''; }
export function setApiSession(s) { session = s && s.token ? { token: s.token, server: s.server, expiresAt: s.expiresAt } : null; }
export function hasSession() { return !!session && Date.now() < session.expiresAt; }
export function setAuthLostHandler(fn) { onAuthLost = fn; }

async function req(base, path, opts = {}, timeoutMs = 5000) {
  const { noAuth, token, ...init } = opts;
  const url = normUrl(base);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl && ctrl.abort(), timeoutMs);
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['X-API-Key'] = apiKey;
  const used = !noAuth && !token && hasSession() && session.server === url ? session : null;
  if (token || used) headers.Authorization = 'Bearer ' + (token || used.token);
  try {
    const res = await fetch(url + path, Object.assign({ headers, signal: ctrl ? ctrl.signal : undefined }, init));
    const txt = await res.text();
    let body = null; try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = null; }
    if (!res.ok) {
      const b = body && typeof body === 'object' ? body : {};
      const err = Object.assign(new Error(b.error || ('HTTP ' + res.status)), { status: res.status, code: b.code, errors: b.errors, retryAfterSeconds: b.retryAfterSeconds, attemptsLeft: b.attemptsLeft });
      // a late answer to a request of an earlier session must not end the current one
      if (used && used === session && lossOf(err.code) && onAuthLost) onAuthLost(err.code, err.message);
      throw err;
    }
    return body;
  } finally { clearTimeout(timer); }
}
const post = (body, extra) => Object.assign({ method: 'POST', body: JSON.stringify(body) }, extra);
// the sign-in calls carry no session; `signingIn` lets authError() recognise a server that does not know them
const open = (base, path, body, timeoutMs) => req(base, path, post(body, { noAuth: true }), timeoutMs).catch(e => { e.signingIn = true; throw e; });

export const api = {
  health: base => req(base, '/api/health', {}, 4000),
  rev: base => req(base, '/api/rev', {}, 4000),
  sync: (base, payload) => req(base, '/api/sync', post(payload), 25000), // original full sync (older servers)
  syncV2: (base, body) => req(base, '/api/v2/sync', post(body), 30000), // incremental: { cursor, epoch, records }
  insights: (base, f) => req(base, `/api/insights?rank=${encodeURIComponent(f.rankGroup || 'all')}&command=${encodeURIComponent(f.command || 'all')}&days=${f.days || 0}`, {}, 20000),
  moduleInsights: (base, m, f) => req(base, `/api/insights/${m}?group=${encodeURIComponent(f.group || 'all')}&days=${f.days || 0}`, {}, 20000),
  // signing in: the server may wait for the SMS centre before it answers the first call
  otpRequest: (base, mobile) => open(base, '/api/auth/otp/request', { mobile }, 25000),
  otpVerify: (base, mobile, challengeId, code) => open(base, '/api/auth/otp/verify', { mobile, challengeId, code }, 15000),
  register: (base, body) => open(base, '/api/auth/register', body, 15000),
  logout: (base, token) => req(base, '/api/auth/logout', post({}, { token }), 8000),
  // the account
  me: base => req(base, '/api/auth/me', {}, 8000),
  updateMe: (base, patch) => req(base, '/api/auth/me', { method: 'PATCH', body: JSON.stringify(patch) }, 10000),
};
