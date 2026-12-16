# Settings

All settings are environment variables. They are read once when the server starts, so a change needs a restart. With a wrong or unsafe value the server does not start; it lists every problem it found in its log.

| Installation | Where the settings are | After a change |
|---|---|---|
| Docker | `.env` next to `docker-compose.yml` | `docker compose up -d` |
| Without Docker (development) | `backend-node/.env`, or the variables of the terminal | Start the server again |

`.env` holds every password of the installation. It is excluded from Git and from the Docker images. Never send or commit it, and keep a copy with the backups in a safe place.

`scripts/generate-env` creates it from `.env.example` with random secrets:

| Linux | Windows | Effect |
|---|---|---|
| `sh scripts/generate-env.sh` | `scripts\generate-env.ps1` | Creates `.env`. An existing one stays as it is. |
| `--update` | `-Update` | Adds settings a newer version has introduced, with new secrets where needed. Present values are kept. |
| `--supreme-admin 9876543210` | `-SupremeAdmin 9876543210` | Sets the Supreme Admin's mobile number |
| `--testing` | `-Testing` | Switches on test mode: every one-time password is `123456`. Never on a server with real data. |

On Windows, start scripts with `powershell -ExecutionPolicy Bypass -File scripts\generate-env.ps1`.

## Must be set

With Docker, `generate-env` fills these in.

| Variable | Meaning |
|---|---|
| `MONGO_ROOT_PASSWORD` | Password of the database's `root` account (backups and setup). Fixed when the database is first created; see `INSTALL.md` for changing it. |
| `MONGO_APP_PASSWORD` | Password of the server's database account `vayu_app`. Fixed in the same way. |
| `JWT_SECRET` | Signs the phones' session tokens and the one-time passwords. At least 32 characters. Changing it signs every app user out. |
| `AUDIT_SECRET` | Seals the activity log. At least 32 characters. Do not change it: older entries could no longer be checked. |
| `API_KEY` | Access key every phone must send. Users enter it in the app under "Server" or Settings > Access key. |

Set by hand:

| Variable | Meaning |
|---|---|
| `SUPREME_ADMIN_MOBILE_NUMBER` | Mobile number of the Supreme Admin, 10 digits. While it is empty, nobody can sign in as Supreme Admin, so a new installation has no administrators at all. Steps after setting it: `ADMIN-PORTAL.md`. |
| `SMSC_ENDPOINT`, `SMSC_API_KEY` | Address and key of the IAF SMSC. Without them nobody can sign in on a production server. |

## One-time passwords

| Variable | Default | Allowed | Meaning |
|---|---|---|---|
| `OTP_PROVIDER` | `smsc` | `smsc`, `fixed` | `smsc`: random codes by SMS. `fixed`: the test code, only in test mode |
| `OTP_FIXED_TEST_MODE` | `false` | `true`, `false` | Must be `true` together with `OTP_PROVIDER=fixed`, and only there |
| `OTP_TEST_VALUE` | `123456` | 6 digits | The code in test mode |
| `OTP_EXPIRY_SECONDS` | 300 | 60 to 900 | How long a code is valid |
| `OTP_RESEND_SECONDS` | 60 | 1 to 600 | Pause before a new code can be requested |
| `OTP_MAX_ATTEMPTS` | 5 | 1 to 10 | Wrong entries per code |
| `OTP_MAX_PER_HOUR` | 6 | 1 to 100 | Codes per mobile number and hour |
| `OTP_MAX_PER_DAY` | 20 | 1 to 500 | Codes per mobile number and day |
| `OTP_MAX_PER_IP_PER_MINUTE` | 30 | 1 to 10000 | Requests for codes per network address and minute |
| `OTP_MAX_PER_IP_PER_HOUR` | 300 | 1 to 100000 | The same per hour |

A code always has six digits; that is not a setting. What test mode needs, and why it cannot be switched on by accident, is explained in `AUTHENTICATION.md`.

**Docker Desktop on Windows** shows the server the same address for all phones. The two limits per network address then count all users together. Raise them there if more than a few people sign in within a minute.

## SMSC

| Variable | Default | Meaning |
|---|---|---|
| `SMSC_ENDPOINT` | | `https://…`. With `http://` the server starts, but warns that codes travel unencrypted. |
| `SMSC_API_KEY` | | Key or token |
| `SMSC_SENDER_ID` | | Sender shown on the phone, if the SMSC needs one |
| `SMSC_TEMPLATE_ID` | | Approved message template, if the SMSC needs one |
| `SMSC_TIMEOUT_MS` | 10000 | Longest wait for the SMSC's answer, 1000 to 60000 |

## Sessions and refresh

| Variable | Default | Allowed | Meaning |
|---|---|---|---|
| `SESSION_EXPIRY_SECONDS` | 3600 | 60 to 86400 | How long a sign-in to the app lasts |
| `ADMIN_SESSION_EXPIRY_SECONDS` | as above | 60 to 86400 | The same for the portal |
| `POLLING_INTERVAL_SECONDS` | 900 | 60 to 86400 | How often a signed-in app or portal looks for new data. Once it has been changed in the portal (Settings), the value from there counts. |

## Network

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 4000 | Port of the phone API |
| `ADMIN_BIND` | `127.0.0.1` | Docker: address the portal is offered on without HTTPS. `0.0.0.0` would offer it to the whole network, passwords unencrypted. |
| `ADMIN_PORT` | 8080 | Docker: port of the portal without HTTPS |
| `HTTPS_PORT` | 443 | Docker with HTTPS: port for the phones |
| `ADMIN_HTTPS_PORT` | 8443 | Docker with HTTPS: port of the portal |
| `CORS_ORIGIN` | | One website that may call the phone API, for the web build of the app. Leave empty otherwise. |
| `TRUST_PROXY` | 0 | `1` only when phones can reach the API solely through a proxy that sets `X-Forwarded-For`. `docker-compose.https.yml` sets it. Set wrongly, a client could pretend to have any address and escape the limits. |

The portal needs no such permission: its pages and the admin API have the same address.

## Docker

| Variable | Meaning |
|---|---|
| `VAYU_VERSION` | Version of the images `vayu-api` and `vayu-admin` to start |
| `COMPOSE_FILE`, `COMPOSE_PATH_SEPARATOR` | The Compose files in use, if not only `docker-compose.yml` |

The Compose files:

| File | Use |
|---|---|
| `docker-compose.yml` | The server: database, migrations, APIs, portal |
| `docker-compose.https.yml` | Adds HTTPS |
| `docker-compose.testing.yml` | Test mode, switched on by `generate-env --testing` |
| `docker-compose.override.yml` | Development: builds the images from the source. Used automatically when `COMPOSE_FILE` is not set. |
| `docker-compose.dev.yml` | Development: opens the database on `127.0.0.1:27017` |

## Only without Docker

`docker-compose.yml` sets these itself; `.env` cannot change them.

| Variable | Default | Meaning |
|---|---|---|
| `NODE_ENV` | `production` | `development` or `test` allow test mode. Anything else, also a misspelt value, counts as `production`. |
| `MONGODB_URI` | | Address of the database, for example `mongodb://127.0.0.1:27017` |
| `MONGO_HOST`, `MONGO_PORT`, `MONGO_USER`, `MONGO_PASSWORD` | port 27017 | The same in parts. Used when `MONGODB_URI` is empty. |
| `MONGODB_DB` | `vayu` | Name of the database |
| `ADMIN_API_PORT` | 4001 | Port of the admin API |
| `ADMIN_API_HOST` | `127.0.0.1` | Address the admin API listens on. Do not open it to the network. |
| `ADMIN_TRUST_PROXY` | 0 | The same as `TRUST_PROXY`, for the admin API |
| `UPLOADS_DIR` | `backend-node/data/uploads` | Folder of the photos |
| `JAVA_BIN` | `java` | Java program for the statistics engine |
| `ANALYTICS_JAR` | `analytics-java/build/…` | The built engine |

Without `JWT_SECRET` or `AUDIT_SECRET` the server makes a random one and keeps it in the database. This is meant for development: in production both belong in `.env`, where someone who only has the database cannot find them.

## The portal and the app

**Portal:** its pages contain no settings, addresses or keys. For development, `ADMIN_API` names the admin API to use (default `http://127.0.0.1:4001`).

**App:** server address and access key are entered on the phone. Session length and refresh interval come from the server.
