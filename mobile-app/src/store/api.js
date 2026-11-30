// Thin REST client for backend-node. Every call times out quickly so the app stays snappy offline.
async function req(base, path, opts = {}, timeoutMs = 5000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl && ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(base.replace(/\/+$/, '') + path, Object.assign({ headers: { 'Content-Type': 'application/json' }, signal: ctrl ? ctrl.signal : undefined }, opts));
    const txt = await res.text();
    let body = null; try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = { raw: txt }; }
    if (!res.ok) { const err = new Error((body && body.error) || ('HTTP ' + res.status)); err.body = body; err.status = res.status; throw err; }
    return body;
  } finally { clearTimeout(timer); }
}

export const api = {
  health: base => req(base, '/api/health', {}, 4000),
  rev: base => req(base, '/api/rev', {}, 3000),
  sync: (base, surveys, accidents) => req(base, '/api/sync', { method: 'POST', body: JSON.stringify({ surveys, accidents }) }, 20000),
  insights: (base, f) => req(base, `/api/insights?rank=${encodeURIComponent(f.rankGroup || 'all')}&command=${encodeURIComponent(f.command || 'all')}&days=${f.days || 0}`, {}, 20000),
  reset: base => req(base, '/api/reset', { method: 'POST' }, 5000),
};
