# System architecture

Vayu Kavach consists of an Android app, a server, a database and an admin portal. Everything runs inside one network and needs no internet access.

```
  Phones                                             Administrators
  Vayu Kavach app                                    browser
      |                                                  |
      |  port 4000 (or HTTPS 443)                        |  port 8080 on the server itself (or HTTPS 8443)
      v                                                  v
 +--------------------------- server: Docker Compose ---------------------------+
 |                                                                              |
 |   +------------------ api (Node.js) ------------------+     +-- portal ---+  |
 |   |  phone API  :4000          admin API  :4001  <----+-----|   nginx     |  |
 |   |       \                       /                   |     |   the pages |  |
 |   |        records, accounts, sessions, permissions   |     +-------------+  |
 |   |        Java statistics engine                     |                      |
 |   +------------+--------------------------+-----------+                      |
 |                |                          |                                  |
 |                v                          v                                  |
 |        mongo (MongoDB 7)            SMSC of the IAF: one-time passwords      |
 |        volume mongo-data            (outside the server)                     |
 |                                                                              |
 +------------------------------------------------------------------------------+
```

## Parts

| Folder | Part | Technology |
|---|---|---|
| `mobile-app/` | Android app. Works offline and holds its own copy of the statistics engine. | React Native (Expo SDK 54) |
| `vayuKavachAdmin/` | Admin portal | React 19, built with Vite, served by nginx |
| `backend-node/` | Server: phone API, admin API, sign-in, permissions, database access | Node.js, Express |
| `analytics-java/` | Statistics engine, started by the server as a separate process | Java 17, no libraries |
| `docker/`, `docker-compose*.yml`, `Dockerfile` | Installation | Docker Compose |
| `tests/` | Automated tests of all parts | Node.js |

## Containers

They start in this order. Each one waits until the one before it is ready.

| Service | Image | Job | Reachable from |
|---|---|---|---|
| `mongo` | `mongo:7.0.50` | Database | `migrate` and `api` only |
| `migrate` | `vayu-api` | Brings the database layout up to date, then ends | nobody |
| `api` | `vayu-api` | Phone API on port 4000, admin API on port 4001 | Phones (4000); the portal's container (4001) |
| `portal` | `vayu-admin` | Pages of the portal; passes `/api/admin` on to the admin API | The server itself (8080) |
| `proxy` | `nginx` | Only with HTTPS: ports 443 (phones) and 8443 (portal) | The network |

If a migration fails, `api` does not start, so a new server never works on an old database layout.

`migrate`, `api` and `portal` run as an ordinary user without special rights and with a read-only file system; only the photo folder and `/tmp` can be written to. `proxy` has a read-only file system as well. `mongo` uses the official image as it is, in a network without a route to the outside.

**Run exactly one `api` container.** It hands out the order of all records (see "Sync") and keeps rate limits and short caches in memory.

## The two APIs

Both run in one process and use the same database. They share no sign-in and no route.

| | Phone API | Admin API |
|---|---|---|
| Port | 4000 | 4001, never published |
| Code | `src/server.js`, `src/signin.js` | `src/adminApi.js`, `src/admin/` |
| Session | Token in the `Authorization` header | Cookie and CSRF token |
| Who | Every user with an active account | The Supreme Admin and Sub-Admins |
| Protected by | Session check in front of every route, except health and signing in | An access rule on every single route |

An administrator has no extra rights in the app, and a signed-in app user cannot reach the admin API.

## The server's modules

| File in `backend-node/src` | Job |
|---|---|
| `config.js` | Reads and checks all settings. The server does not start with a wrong or unsafe one. |
| `server.js` | Phone API, sync, start and stop |
| `signin.js`, `sessions.js`, `auth.js` | Signing in to the app, sessions, tokens |
| `otp/` | One-time passwords: creating (`codes.js`), sending (`delivery.js`, `smsc.js`), storing, checking and limiting (`index.js`) |
| `users.js`, `profile.js`, `mobile.js` | Accounts, rules for personal details and mobile numbers |
| `store.js`, `validate.js` | Surveys and reports: storing, order, checking every field |
| `insights.js`, `javaBridge.js` | Statistics: running the Java engine, hiding small groups |
| `adminApi.js` | All routes of the portal, each with its access rule |
| `admin/permissions.js` | The list of permissions and the rules for passing them on |
| `admin/signin.js`, `admin/admins.js` | Signing in to the portal, managing administrators |
| `admin/audit.js` | Activity log |
| `admin/userAdmin.js`, `recordAdmin.js`, `statistics.js`, `exports.js`, `xlsx.js` | User management, records, statistics, exports |
| `migrate.js`, `migrations/` | Database layout |
| `supremeAdmin.js`, `importJson.js` | Commands for the server's administrator |

## Sync

Every stored record gets the next number in one sequence (`seq`). A phone remembers the highest number it has and asks for everything after it: `POST /api/v2/sync` with `{ cursor, epoch, records }` stores the phone's new records and returns the shared records it does not have yet, 500 at a time. All phones read the same ordered list, so all end up with the same data.

- **Repeating is safe.** A record is identified by its id. Sending it again changes nothing.
- **Records are never changed or deleted** through either API.
- **`epoch`** is a random value that changes when the data is wiped or restored from a backup. A phone that sees a new one throws its copy away and downloads everything again.
- **Mental-health responses go one way.** The server stores them and returns only statistics about groups. The phone deletes its copy once the server has it.

### When phones and the portal contact the server

| Event | What happens |
|---|---|
| A survey or report is submitted | It is sent at once |
| Signing in | Waiting records are sent, new ones fetched |
| Opening the app again after more than a minute, or pulling to refresh | The phone looks for new data |
| Nothing for 15 minutes while signed in | One small request (`GET /api/rev`). A sync follows only if something is new |
| Sending fails | Repeated after 1, 2, 4, 8 and then every 15 minutes, until it succeeds |
| The session ends, or the user signs out | All of this stops. New records stay on the phone |

The portal loads a page when it is opened and refreshes the dashboard and the statistics every 15 minutes while the window is visible. The interval is `POLLING_INTERVAL_SECONDS`, and it can be changed in the portal. The server itself does nothing at fixed intervals except internal housekeeping.

## Statistics

The Java engine calculates every statistic the server gives out, for the app and for the portal. It only counts: people per answer to each survey question, and reports by each field of the report form, by place and by time. It calculates no scores, tests or findings. The app contains a line-for-line copy in JavaScript for working offline; `tests/parity.test.js` compares the two. The portal shows the engine's results and calculates nothing itself.

## Privacy

These rules are built into the server and apply to everyone, administrators included:

1. **Surveys and reports are never linked to an account.** No user ID is stored with them.
2. **Mental-health responses are anonymous.** The server stores only the day of a response, not the time, and no list or export contains them.
3. **Small groups are hidden:** below 5 responses for mental health and below 3 for inadvertent firing. If a hidden group could be worked out from the others, a second one is hidden as well.
4. **Mental-health statistics are published in steps of 5 responses** and have no rank or date filter, so comparing two views cannot reveal a single answer.
5. **The time of a user's last sign-in is not kept,** only the day.

**What remains:** someone with direct access to the database could compare the order of records (`seq`) around a mental-health response and narrow down when it arrived. Direct access to the database must therefore stay with the server's administrator.

## Security measures

| Threat | Measure |
|---|---|
| Guessing one-time passwords | 5 tries per code, limits per number and per address, codes valid for 5 minutes and only once |
| Guessing administrator passwords | Asked only after a correct one-time password; 15 minutes' lock after 5 wrong ones; scrypt hashes |
| Stolen database copy | Codes, portal cookies and passwords are stored only as hashes; tokens for phones cannot be made without `JWT_SECRET`, which is in `.env` |
| Going around the portal's pages | Every admin route checks session, status and permission on the server for every request |
| Gaining extra rights | Nobody can change their own permissions or give away what they do not hold (`docs/ADMIN-PORTAL.md`) |
| Requests started by other websites | `SameSite=Strict` cookie, CSRF token, check of the request's origin |
| Scripts injected into the portal | Strict Content-Security-Policy; nothing about the session in the browser's storage |
| Harmful input | Every field is checked against a fixed list; unknown fields are removed; photos must be real JPEG or PNG files; spreadsheet formulas in exports are made harmless |
| Overload | Limits per network address, limited request sizes, at most 2 statistics processes at once |
| Covering up traces | Activity log that cannot be changed through the server and shows changes made around it |
| Test settings in production | The server refuses to start (`docs/AUTHENTICATION.md`) |
| Secrets in the images or in Git | Settings come from `.env`, which is excluded from both |

Without HTTPS, traffic between phones and server is not encrypted. Use HTTPS on any shared network (`INSTALL.md`).

## Other documents

| Document | Subject |
|---|---|
| `AUTHENTICATION.md` | Signing in, one-time passwords, sessions, connecting the SMSC |
| `ADMIN-PORTAL.md` | Supreme Admin, Sub-Admins, permissions, activity log |
| `CONFIGURATION.md` | Every setting |
| `DATABASE.md` | Collections and migrations |
| `API.md` | All routes of both APIs |
| `TESTING.md` | Running the tests |
| `../INSTALL.md` | Installing, upgrading, backups, HTTPS |
