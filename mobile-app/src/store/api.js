// Thin REST client for backend-node. Every call times out quickly so the app stays snappy offline.
// If the server is configured with API_KEY, the key entered in Settings is sent as X-API-Key.
let apiKey = '';
export function setApiKey(k) { apiKey = typeof k === 'string' ? k.trim() : ''; }

async function req(base, path, opts = {}, timeoutMs = 5000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl && ctrl.abort(), timeoutMs);
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['X-API-Key'] = apiKey;
  try {
    const res = await fetch(String(base || '').replace(/\/+$/, '') + path, Object.assign({ headers, signal: ctrl ? ctrl.signal : undefined }, opts));
    const txt = await res.text();
    let body = null; try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = null; }
    if (!res.ok) { const err = new Error((body && body.error) || ('HTTP ' + res.status)); err.status = res.status; throw err; }
    return body;
  } finally { clearTimeout(timer); }
}

export const api = {
  health: base => req(base, '/api/health', {}, 4000),
  rev: base => req(base, '/api/rev', {}, 3000),
  sync: (base, payload) => req(base, '/api/sync', { method: 'POST', body: JSON.stringify(payload) }, 25000),
  insights: (base, f) => req(base, `/api/insights?rank=${encodeURIComponent(f.rankGroup || 'all')}&command=${encodeURIComponent(f.command || 'all')}&days=${f.days || 0}`, {}, 20000),
  moduleInsights: (base, m, f) => req(base, `/api/insights/${m}?group=${encodeURIComponent(f.group || 'all')}&days=${f.days || 0}`, {}, 20000),
};
