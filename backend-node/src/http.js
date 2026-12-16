// Small Express helpers shared by the phone API (server.js) and the admin API (adminApi.js).
const crypto = require('crypto');
const db = require('./db');

// async handlers: hand any error to the JSON error handler instead of crashing the process
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isObj = b => b !== null && typeof b === 'object' && !Array.isArray(b);
// constant-time text comparison
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// An error the client should see: throw fail(400, 'CODE', 'Message', { extra }) anywhere below a route and the
// error handler answers { error, code, ...extra } with that status.
class HttpError extends Error {
  constructor(status, code, message, extra) { super(message); this.name = 'HttpError'; this.status = status; this.code = code; this.extra = extra || {}; }
}
const fail = (status, code, message, extra) => new HttpError(status, code, message, extra);

// ---------- rate limiting (fixed window per client IP) ----------
const hits = new Map();
const MINUTE = 60000;
function limiter(max, name, windowMs = MINUTE) {
  return (req, res, next) => {
    const now = Date.now(); const key = (req.ip || req.socket.remoteAddress || '?') + '|' + (name || max);
    let h = hits.get(key);
    if (!h || now - h.start > windowMs) { h = { start: now, n: 0, windowMs }; hits.set(key, h); }
    if (++h.n > max) {
      const wait = Math.max(1, Math.ceil((h.start + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(wait));
      return res.status(429).json({ error: 'Too many requests, slow down', code: 'RATE_LIMITED', retryAfterSeconds: wait });
    }
    next();
  };
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (now - h.start > h.windowMs * 2) hits.delete(k); }, MINUTE).unref();

// write endpoints only accept JSON bodies (415 otherwise)
function jsonOnly(req, res, next) {
  const writes = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
  const hasBody = req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] || 0) > 0;
  if (writes && (hasBody || req.method !== 'DELETE') && req.path.startsWith('/api/') && !req.is('application/json')) return res.status(415).json({ error: 'Content-Type must be application/json' });
  next();
}

// one line per request: method, path (never the query string, which can hold a search text), status, time
function requestLog(req, res, next) {
  const t = Date.now(), p = req.path;
  res.on('finish', () => console.log(`${req.method} ${p} -> ${res.statusCode} (${Date.now() - t} ms)`));
  next();
}

const notFound = (req, res) => res.status(404).json({ error: 'Not found' });
// JSON errors only: never leak stack traces (e.g. malformed JSON bodies, payload too large).
// A database that cannot be reached gives 503, so phones keep their records and retry later.
function errorHandler(err, req, res, next) { // Express recognises it by its four parameters
  if (res.headersSent) return res.destroy();
  if (err instanceof HttpError) {
    if (err.extra.retryAfterSeconds) res.setHeader('Retry-After', String(err.extra.retryAfterSeconds));
    return res.status(err.status).json(Object.assign({ error: err.message, code: err.code }, err.extra));
  }
  const dbDown = err && /^Mongo/.test(err.name || '') && !err.writeErrors;
  if (dbDown || (err && err.status === undefined && err.statusCode === undefined)) console.error('  ' + (err && err.name) + ': ' + (err && err.message ? err.message : err));
  if (dbDown) { db.noteFailure(); return res.status(503).json({ error: 'Database unavailable, try again later' }); }
  const status = (err && (err.status || err.statusCode)) || 500;
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: status === 413 ? 'Payload too large' : status === 400 ? 'Malformed request' : 'Server error' });
}

// ---------- one task at a time per key (in this process; the server runs as a single process by design) ----------
const tails = new Map();
function withLock(key, fn) {
  const run = (tails.get(key) || Promise.resolve()).then(fn);
  const tail = run.catch(() => {});
  tails.set(key, tail);
  tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
  return run;
}

module.exports = { wrap, isObj, safeEq, HttpError, fail, limiter, jsonOnly, requestLog, notFound, errorHandler, withLock };
