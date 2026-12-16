// Indian mobile numbers: the sign-in identifier of every account. One canonical form is stored and compared
// everywhere, "+91XXXXXXXXXX", so the same number typed in different ways is always the same account.
const RE = /^[6-9]\d{9}$/;

// accepts 98765 43210, 09876543210, 919876543210 and +91 98765-43210; anything else gives null
function normalise(v) {
  if (typeof v !== 'string' || v.length > 24) return null;
  let d = v.replace(/[\s().-]/g, '');
  if (d.startsWith('+91')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return RE.test(d) ? '+91' + d : null;
}
// for server logs: enough to recognise a number, not enough to learn it
const mask = m => (typeof m === 'string' && m.length >= 4 ? '+91******' + m.slice(-4) : '(none)');

const MESSAGE = 'Enter a valid 10-digit Indian mobile number';
module.exports = { normalise, mask, MESSAGE };
