// Requests to the admin API (/api/admin on the portal's own address).
//
// The session itself is a cookie that scripts cannot read (HttpOnly). What this file holds, the session's CSRF token,
// stays in memory: nothing about the session is ever written to the browser's storage.
// The server decides what an administrator may do. A refused request is an answer like any other and is shown as such.
let csrf = null, generation = 0, lost = () => {}, refused = () => {}, renew = async () => false;

export class ApiError extends Error {
  constructor(status, body) {
    super(body.error || 'Something went wrong');
    this.status = status; this.code = body.code || null; this.data = body;
  }
}

// session.jsx sets these:
//   onLost()     the server no longer knows the session
//   onRefused()  a permission is missing: it may just have been taken away, so the menus need a fresh look
//   onForeign()  the token does not belong to the current cookie (the person signed in again in another window); resolves
//                to true if it is still the same administrator, and the request can be tried again
export function connect({ onLost, onRefused, onForeign }) { lost = onLost; refused = onRefused; renew = onForeign; }
// every change of session starts a new generation: late answers to requests of an earlier one are ignored
export function setToken(token) { csrf = token || null; generation++; }

const wait = s => (s < 100 ? `${s} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : `${Math.round(s / 3600)} hours`);
function explain(status, body) {
  if (body.code === 'RATE_LIMITED') return { ...body, error: `Too many requests. Please try again in ${wait(body.retryAfterSeconds || 60)}.` };
  if (body.error && (body.code || status < 500)) return body;
  if (status === 503) return { ...body, error: 'The database is not available right now. Please try again in a moment.' };
  if (status === 502 || status === 504) return { ...body, error: 'The server is not running or is just starting. Please try again in a moment.' };
  return { ...body, error: body.error || `The server answered with an error (${status}).` };
}

async function request(method, path, body, seconds = 30) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') { headers['Content-Type'] = 'application/json'; if (csrf) headers['X-CSRF-Token'] = csrf; }
  try {
    return await fetch('/api/admin' + path, {
      method, headers, body: method === 'GET' ? undefined : JSON.stringify(body || {}),
      credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(seconds * 1000),
    });
  } catch (e) {
    throw new ApiError(0, { error: e.name === 'TimeoutError' ? 'The server took too long to answer. Please try again.' : 'The server cannot be reached. Check the network connection.', code: 'OFFLINE' });
  }
}
const parse = async res => { try { return await res.json(); } catch { return {}; } };

// throws an ApiError for anything but success
async function checked(method, path, body, seconds, again = true) {
  const mine = generation, res = await request(method, path, body, seconds);
  if (res.ok) return res;
  const data = explain(res.status, await parse(res));
  if (mine === generation) {
    if (data.code === 'CSRF' && again && await renew()) return checked(method, path, body, seconds, false);
    if (data.code === 'AUTH_REQUIRED') lost();
    if (data.code === 'FORBIDDEN') refused();
  }
  throw new ApiError(res.status, data);
}
const json = (method, path, body) => checked(method, path, body).then(parse);

// { a: 1, b: '', c: null } -> "?a=1"
export function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? '?' + s : '';
}
export const get = (path, params) => json('GET', path + query(params));
export const post = (path, body) => json('POST', path, body);
export const put = (path, body) => json('PUT', path, body);
export const patch = (path, body) => json('PATCH', path, body);
export const del = (path, body) => json('DELETE', path, body);

// a file made by the server, saved under the name the server gives it. Returns that name.
export async function download(path, params) {
  const res = await checked('GET', path + query(params), undefined, 300);
  const name = (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || 'download';
  let blob;
  try { blob = await res.blob(); } catch { throw new ApiError(0, { error: 'The download was interrupted. Please try again.', code: 'OFFLINE' }); }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return name;
}
// a report's photo as an address for <img>; the caller revokes it
export const photo = async name => URL.createObjectURL(await (await checked('GET', '/records/photo/' + encodeURIComponent(name))).blob());
