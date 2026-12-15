// Client for the IAF SMSC (Short Message Service Centre).
//
// >>> This is the one file to adapt when IAF supplies the SMSC interface. <<<
// Everything that depends on the gateway's own protocol is in buildRequest() and readReply(): the address, the
// sign-in headers, the field names and how success is recognised. Nothing else in the server knows about them.
// Until then it sends a plain JSON request to SMSC_ENDPOINT (see docs/AUTHENTICATION.md, "SMSC integration"):
//
//   POST <SMSC_ENDPOINT>
//   Authorization: Bearer <SMSC_API_KEY>
//   { "to": "+919876543210", "from": "<SMSC_SENDER_ID>", "templateId": "<SMSC_TEMPLATE_ID>",
//     "message": "<text>", "reference": "<unique id of this message>" }
//   -> any 2xx status means the SMSC accepted the message; { "id": "..." } is kept as the message id if present
const cfg = require('../config');

const configured = () => !!(cfg.SMSC.endpoint && cfg.SMSC.apiKey);

function messageText({ code, purpose, ttlSeconds }) {
  const minutes = Math.max(1, Math.round(ttlSeconds / 60));
  const where = purpose === 'admin' ? 'the Vayu Kavach admin portal' : 'Vayu Kavach';
  return `${code} is your one-time password for ${where}. It is valid for ${minutes} minute${minutes === 1 ? '' : 's'}. Do not share it with anyone.`;
}

// message: { mobile, code, purpose, ttlSeconds, reference } -> { url, options } for fetch()
function buildRequest(message) {
  const body = { to: message.mobile, message: messageText(message), reference: message.reference };
  if (cfg.SMSC.senderId) body.from = cfg.SMSC.senderId;
  if (cfg.SMSC.templateId) body.templateId = cfg.SMSC.templateId;
  return {
    url: cfg.SMSC.endpoint,
    options: { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + cfg.SMSC.apiKey }, body: JSON.stringify(body) },
  };
}

// status and body text of the SMSC's answer -> { ok, messageId }
function readReply(status, text) {
  let json = null; try { json = JSON.parse(text); } catch (e) { /* not JSON: the status decides */ }
  const id = json && typeof json === 'object' ? json.id || json.messageId : null;
  return { ok: status >= 200 && status < 300, messageId: typeof id === 'string' || typeof id === 'number' ? String(id).slice(0, 80) : null };
}

// Sends one message. Throws an Error with a short reason that is safe to log: it never contains the code, the
// number, the API key or the SMSC's own reply (which could repeat them).
async function send(message) {
  if (!configured()) throw new Error('SMSC_ENDPOINT and SMSC_API_KEY are not set');
  const { url, options } = buildRequest(message);
  let status, text;
  try {
    const r = await fetch(url, Object.assign({ redirect: 'error', signal: AbortSignal.timeout(cfg.SMSC.timeoutMs) }, options));
    status = r.status; text = (await r.text()).slice(0, 4096);
  } catch (e) {
    const why = e && e.name === 'TimeoutError' ? `no answer within ${cfg.SMSC.timeoutMs / 1000} s` : 'cannot be reached' + (e && e.cause && e.cause.code ? ` (${e.cause.code})` : '');
    throw new Error('SMSC ' + why);
  }
  const reply = readReply(status, text);
  if (!reply.ok) throw new Error('SMSC refused the message (HTTP ' + status + ')');
  return { messageId: reply.messageId };
}

module.exports = { configured, send, buildRequest, readReply, messageText };
