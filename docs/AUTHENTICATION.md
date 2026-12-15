# Signing in: one-time passwords, sessions and the SMSC

Users sign in to the app with their mobile number and a one-time password (OTP) sent by SMS. Administrators sign in to the web portal with the same two steps and their own administrator password. The app has no passwords.

| | Vayu Kavach app | vayuKavachAdmin portal |
|---|---|---|
| Who | Every user | The Supreme Admin and Sub-Admins |
| Needed | Mobile number, OTP | Mobile number, OTP, administrator password |
| Session | Token kept in the phone's secure storage | Cookie that scripts in the browser cannot read |
| Lasts | `SESSION_EXPIRY_SECONDS` (60 minutes) | `ADMIN_SESSION_EXPIRY_SECONDS` (the same unless set) |

The two sign-ins are separate. Being signed in to the app gives no access to the portal, also not for an administrator.

## Signing in to the app

1. The user enters the mobile number. The app calls `POST /api/auth/otp/request` with `{ "mobile": "9876543210" }`.
2. The server creates a six-digit code, stores only a keyed hash of it, and hands the code to the SMSC. The reply holds a `challengeId`, how long the code is valid, and when a new one can be requested. It never holds the code.
3. The user enters the code. The app calls `POST /api/auth/otp/verify` with the number, the `challengeId` and the code.
4. The server answers in one of three ways:
   - The number has an active account: the reply is a session (token, its expiry time, the user's details, the refresh interval).
   - The number has no account: the reply is `registrationRequired` with a registration token that is valid for 15 minutes. The app asks for name, rank, service number, unit and command and sends them to `POST /api/auth/register`. The reply is a session.
   - The account is deactivated: the server refuses with `ACCOUNT_INACTIVE`.

Numbers are stored in one form, `+91XXXXXXXXXX`. `98765 43210`, `09876543210` and `+91 98765-43210` are all the same account.

**Self-registration** can be switched off in the portal (Settings). New people are then added by an administrator under Users. While it is off, the server gives the same answer for every number, registered or not, so it cannot be used to find out who has an account.

## Signing in to the portal

1. **Mobile number.** A code is sent only if the number belongs to an administrator. The reply is the same for every number.
2. **One-time password.** A correct code gives a session of 5 minutes that can do one thing: submit the password.
3. **Administrator password.** The session is replaced by the real one, with a new cookie value.

An administrator whose password was set by someone else must choose a new one before anything else is possible.

Five wrong passwords in a row lock the account for 15 minutes. The lock is written to the activity log.

**Administrator passwords** have at least 12 characters with letters and a number, are not a common word, and do not contain the administrator's name, mobile number or service number. They are stored as scrypt hashes with a random salt.

**The session cookie** is `HttpOnly` and `SameSite=Strict`. Over HTTPS it is also `Secure` and bound to the exact host (`__Host-` prefix). Every request that changes something must come from the portal's own address and carry the session's `X-CSRF-Token`. The portal keeps nothing in the browser's storage.

## Rules for one-time passwords

| Rule | Setting | Default |
|---|---|---|
| Length | fixed | 6 digits |
| A code is valid for | `OTP_EXPIRY_SECONDS` | 5 minutes |
| Pause before a new code | `OTP_RESEND_SECONDS` | 60 seconds |
| Wrong entries per code | `OTP_MAX_ATTEMPTS` | 5 |
| Codes per number and hour | `OTP_MAX_PER_HOUR` | 6 |
| Codes per number and day | `OTP_MAX_PER_DAY` | 20 |
| Requests per network address and minute | `OTP_MAX_PER_IP_PER_MINUTE` | 30 |
| Requests per network address and hour | `OTP_MAX_PER_IP_PER_HOUR` | 300 |

A code works once. A new code makes the one before it worthless. A code for the app does not work in the portal, and the other way round.

The limits per network address count all phones behind one address together. If many phones reach the server through one gateway, raise the two `OTP_MAX_PER_IP_…` values.

## Sessions and background refresh

The server decides when a session ends:

- when its time is up (60 minutes after signing in, without silent renewal),
- when the person signs out,
- when the account is deactivated or removed,
- for an administrator also when the password or the status changes.

After that, every protected request gets HTTP 401. An expired code and an expired session are different things: a code is valid for minutes and only opens a session.

**In the app**, the sign-in page then lies over the screen that was open, and what was being filled in stays as it is. The user can sign in again, or choose "Keep recording offline": surveys and reports are then saved on the phone and sent after the next sign-in. Nothing is sent or downloaded without a valid session.

**In the portal**, a note counts down the last minutes. Then the sign-in page opens, and after signing in the administrator is back on the same page.

**Refresh.** A signed-in app or portal looks for new data by itself every 15 minutes (`POLLING_INTERVAL_SECONDS`; the portal can change it under Settings, from 5 minutes to 4 hours). This stops when the session ends. What a user submits is sent at once and does not wait for the next refresh.

## The fixed code for testing

On a test server the code is always `123456` and no SMS is sent. This needs three settings that agree:

```
NODE_ENV=development        (or test)
OTP_PROVIDER=fixed
OTP_FIXED_TEST_MODE=true
OTP_TEST_VALUE=123456       (any six digits)
```

With any other combination the server does not start. `NODE_ENV` counts as `production` when it is missing or misspelt, and `docker-compose.yml` sets it to `production` whatever `.env` says. The fixed code can therefore not be switched on by accident on a production server: if a test setting is left over there, the server refuses to start and names it.

How to switch it on:

- **Docker:** `sh scripts/generate-env.sh --testing` or `scripts\generate-env.ps1 -Testing`. This adds `docker-compose.testing.yml`, which holds the settings above.
- **Without Docker, on Windows:** `run-local-test.ps1`.

On a test server the app, the portal and the server log all show that test mode is on. Never enter real data there.

## Production: the SMSC

```
OTP_PROVIDER=smsc           (the default)
OTP_FIXED_TEST_MODE=false   (the default)
SMSC_ENDPOINT=…             address of the IAF SMSC
SMSC_API_KEY=…
SMSC_SENDER_ID=…            if the SMSC needs one
SMSC_TEMPLATE_ID=…          if the SMSC needs one
SMSC_TIMEOUT_MS=10000
```

Until `SMSC_ENDPOINT` and `SMSC_API_KEY` are set, the server starts with a warning and answers every request for a code with HTTP 503, `OTP_UNAVAILABLE`. Nobody can sign in. The portal's Settings page shows whether the SMSC is set up, when the last message was sent, and the last error.

### What is ready, and what IAF has to supply

Creating, storing, checking and limiting codes is finished and does not depend on the SMSC. The connection to it is in one file, `backend-node/src/otp/smsc.js`. Until the protocol of the IAF SMSC is known, the file sends this request:

```
POST <SMSC_ENDPOINT>
Content-Type: application/json
Authorization: Bearer <SMSC_API_KEY>

{
  "to": "+919876543210",
  "from": "<SMSC_SENDER_ID>",
  "templateId": "<SMSC_TEMPLATE_ID>",
  "message": "483920 is your one-time password for Vayu Kavach. It is valid for 5 minutes. Do not share it with anyone.",
  "reference": "<unique id of this message>"
}
```

Any 2xx status means that the SMSC has accepted the message. An `id` or `messageId` in the reply is kept as the message id. If the SMSC accepts this request as it is, only the settings above are needed.

Needed from IAF:

1. The address of the SMSC as seen from the server, and the network route or firewall rule that lets the `api` container reach it.
2. The protocol (HTTP with JSON, form fields or XML, or SMPP), with an example request and reply.
3. How the server identifies itself: API key, user name and password, or client certificate.
4. Sender ID and the approved message template, if messages must follow one.
5. How the SMSC reports errors, and its limits (messages per second and per day).
6. The certificate of the issuing authority, if the SMSC uses HTTPS with an internal certificate. In `docker-compose.yml`, mount that file into the `api` service and set `NODE_EXTRA_CA_CERTS` to its path.
7. A test access or a test number.

### Adapting it

For an SMSC that speaks HTTP, two functions in `smsc.js` change, and nothing else in the server:

- `buildRequest(message)` returns `{ url, options }` for `fetch()`. `message` holds `mobile` (`+91…`), `code`, `purpose` (`app` or `admin`), `ttlSeconds` and `reference`.
- `readReply(status, text)` returns `{ ok, messageId }`.

`messageText(message)` holds the wording of the SMS. If IAF prescribes a template, change it there.

For another protocol such as SMPP, write a module with the same two functions as `smsc.js` offers, `configured()` and `send(message)`, and enter it in `CHANNELS` in `backend-node/src/otp/delivery.js`. `send` resolves when the SMSC has accepted the message and rejects with a short reason otherwise. The reason is written to the server log, so it must not contain the code, the full number or the key.

Then check it:

1. `node tests/smsc.test.js` plays the SMSC with a small web server. Adapt the expected request there.
2. Start a server with the real settings and sign in with one phone.
3. The portal's Settings page must show the time of the last message.

## What is stored, and what is logged

- `otpChallenges` holds a keyed hash of the code and a keyed hash of the number, never the code or the number. MongoDB deletes each entry after a day.
- `sessions` holds one document per signed-in phone or browser until it expires. For the portal it holds only a hash of the cookie value.
- No code, password, token or cookie is written to the server log or to the activity log. The server log shows mobile numbers only as `+91******3210`.
- Replies never hold a code, in test mode either. They only say `testMode: true`.
