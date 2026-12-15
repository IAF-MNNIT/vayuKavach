// Signs a test person in to a TEST server (fixed one-time password) and returns { token, mobile, user }.
// Used by the suites that run against a server you started yourself.
const CODE = process.env.OTP_TEST_VALUE || '123456';
// a number nobody has: random, so suites can run again and again on the same database
const randomMobile = () => '9' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');

async function signIn(base, key, details = {}) {
  const mobile = details.mobile || randomMobile();
  const post = async (p, body) => {
    const r = await fetch(base + p, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'X-API-Key': key } : {}), body: JSON.stringify(body) });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ }
    if (!r.ok) throw new Error(`${p}: HTTP ${r.status} ${text.slice(0, 200)}`);
    return json;
  };
  const c = await post('/api/auth/otp/request', { mobile });
  if (!c.testMode) throw new Error('This server is not in the fixed one-time-password test mode. Never run these suites against a real server.');
  let s = await post('/api/auth/otp/verify', { mobile, challengeId: c.challengeId, code: CODE });
  if (s.registrationRequired) s = await post('/api/auth/register', Object.assign({ registrationToken: s.registrationToken, name: 'Test Person', rank: 'Sergeant', serviceNo: 'T-1', unit: 'Test Unit', command: 'CAC' }, details.profile));
  return { token: s.token, mobile, user: s.user, session: s };
}
module.exports = { signIn, randomMobile, CODE };
