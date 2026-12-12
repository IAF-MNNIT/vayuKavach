# Vayu Kavach (वायु कवच): Road Safety, Mental Health & Inadvertent Firing

*Vayu Kavach* ("air shield") is an Android app plus a small server for collecting safety surveys and incident reports, and turning them into statistics and plain-English findings. The Home screen offers three independent modules:

| Module | Survey | Incident reporting | Analytics |
|---|---|---|---|
| **Road Safety** | RTA-26 driver questionnaire (20 questions from the paper form) | 3rd-party road-accident reports | Personal Risk Index, inside vs outside campus, hotspots, timing, trends |
| **Mental Health** | MHW-26 anonymous wellbeing survey (14 questions) | none (survey only) | Distress and Support-gap indices, sources of stress, stigma, help-seeking |
| **Inadvertent Firing** | WHS-26 weapon-handling survey (14 questions) | Accidental-discharge incident reports | Equipment-risk and Unsafe-practice indices, perceived causes, incident causes, clearing-drill risk |

Each module has its own questions, records, sync channel, server storage and analytics; they do not share data.

| Folder | What it is |
|---|---|
| `mobile-app/` | React Native (Expo SDK 54, plain JS). Works fully offline (AsyncStorage) and contains an on-device copy of every statistics engine. Surveys are rendered from JSON schemas in `src/data/` (`surveySchema.json`, `mentalSchema.json`, `firingSchema.json`). |
| `backend-node/` | Express API: MongoDB storage, schema-driven validation, incremental sync (every phone converges to the same data), CSV export, and a bridge that runs the Java engine. Ships as Docker containers (see **Docker deployment**). |
| `analytics-java/` | Zero-dependency Java 17 statistics engine (CLI). `--module road` (default) or `--module mental\|firing --schema <file>`. |

The JavaScript engines (`mobile-app/src/engine`) and the Java engine are line-for-line ports of each other. Road Safety: `survey.js`/`accident.js`/`insights.js`. Mental Health and Inadvertent Firing share one schema-driven engine, `generic.js` / `Generic.java`. **If you change engine logic, change both.** Parity is verified by fuzz testing: the two engines give identical output (to 1e-9) on 300 random datasets per release, including malformed input.

## Statistics computed (classical statistics only, no AI/ML)
- **Road survey:** Wilson 95% CIs, t-based CIs, top-2-box / net scores, Tastle–Wierman consensus, Cronbach α, Spearman matrix, Wilcoxon signed-rank, sign and McNemar tests (inside vs outside campus), Personal Risk Index with Kruskal–Wallis and Mann–Whitney, knowing–doing gap, χ² tests with Cramér V, multi-select lift, theme coding, Benjamini–Hochberg FDR.
- **Mental Health and Inadvertent Firing surveys:** 0–100 composite indices (reverse-scored items, Cronbach α, bands), index by group (Kruskal–Wallis, ε²), ordinal trends (Spearman), drivers (which items move with the index), ranked statements by "concern" share with Wilson CIs, full Likert distributions, multi-select shares and co-occurrence, theme coding of comments, BH-FDR over the test battery, and threshold alerts defined in the schema.
- **Accident and incident reports:** severity-weighted harm, breakdowns with CIs, circular time-of-day statistics (Rayleigh test), peak window, after-dark binomial test, monthly OLS trend, last-30 vs previous-30, relative risk (Katz CI, Fisher exact), road hotspots (Poisson).
- Rule-based **plain-English insights**, prioritised, each with its statistical evidence.

## Privacy and security
- **Sign-in (email + password, JWT).** Anyone can create an account (name, rank, service number, unit, command, email, password). Every `/api` route except health, signup and login needs `Authorization: Bearer <token>`. Passwords are stored only as scrypt hashes; tokens are HS256 JWTs valid for 30 days. Changing or resetting a password signs that account out on every device. Login and signup are limited to 10 attempts per minute per client, and a failed login never says whether the email exists.
- **Accounts are never linked to records.** No user id, name or email is added to any survey or report; mental-health responses stay anonymous. Reports carry a witness name only if the reporter types one (and not when "Report anonymously" is on).
- **Forgotten passwords:** an admin resets them in the app (Settings ▸ Profile ▸ Manage users). The user gets a one-time temporary password and must choose a new one at the next sign-in; until then the server allows nothing else. Make the first admin with `npm run make-admin -- their@email` (in `backend-node`, after they sign up; restart the server).
- **Offline:** the first sign-in needs the server. After that the app works offline; records made while signed out stay on the phone and upload after the next sign-in.
- **Mental-health responses are anonymous and upload-only.** No name or service number is asked. Once the server confirms receipt, they are deleted from the phone. The server never sends individual responses back to any device, and their CSV export needs the admin token.
- **Minimum group size.** Survey results are hidden until enough responses match the filters (5 for mental health, 3 for firing). Breakdown groups smaller than that are reported by size only, and when the hidden remainder would still be smaller than the minimum, the next-smallest group is hidden too (complementary suppression), so "overall minus the visible groups" cannot reveal anyone.
- **Mental health: no comparison attacks.** Its dashboard has no rank or date filters (comparing a filtered and an unfiltered view could isolate one person), and the server publishes its results in batches of 5 responses, so comparing the dashboard before and after someone submits reveals nothing. Mental-health answers are never saved as drafts on the phone.
- **Known limitation:** firing-survey and road-survey responses are shared with every connected device so each phone can analyse them offline; they hold no names, but small units should treat them as visible to all users.
- **Server hardening:** strict schema whitelisting (unknown fields, `__proto__` keys, wrong types, oversized text are rejected or stripped), insert-only records (existing records can never be overwritten), JPEG/PNG magic-byte check and 2 MB cap on photos, 200 records per sync, JSON-only write endpoints, rate limiting (600 req/min per client, 120 writes/min), at most 2 concurrent analytics-engine processes, security headers, CORS closed by default, no stack traces in errors, CSV formula-injection protection, no file paths in `/api/health`.
- **Environment variables** for deployment (`backend-node`; with Docker they come from the `.env` file next to `docker-compose.yml`, see `.env.example`):

| Variable | Effect |
|---|---|
| `MONGODB_URI` | MongoDB connection string (e.g. Atlas, for development). Docker Compose sets `MONGO_HOST`, `MONGO_USER` and `MONGO_PASSWORD` instead. `MONGODB_DB` names the database (default `vayu`). |
| `API_KEY` | When set, every `/api` route except `/api/health` (and `/uploads`) requires header `X-API-Key`. Enter the same key in the app under Settings ▸ Access key. **Set this on any shared network.** |
| `JWT_SECRET` | Secret that signs login tokens (32+ characters). If unset, a random one is generated once and kept in the database. Changing it signs everyone out. Required with Docker. |
| `ADMIN_TOKEN` | Optional legacy admin access for scripts and tests: header `X-Admin-Token` works on admin routes (raw mental-health records and their CSV, user list, password reset). Admin accounts do not need it. |
| `CORS_ORIGIN` | Allow one browser origin (only needed for the web build), e.g. `http://localhost:8081`. |
| `PORT` | Default 4000. |
| `UPLOADS_DIR` | Folder for uploaded photos (default `backend-node/data/uploads`; `/data/uploads` in Docker). |
| `TRUST_PROXY` | `1` only behind the HTTPS proxy container (set by `docker-compose.https.yml`). |

- **Robustness:** records the server rejects stay on the phone with the reason, under Settings ▸ *Not accepted by the server*, where they can be retried or discarded. The photo type is taken from the file content, not the label the phone gives it. Timestamps are accepted from 2020 up to 24 h ahead of the server clock, so a phone set to the wrong time zone is not locked out. Records are never deleted or overwritten through the API. If the database is unreachable, write requests get HTTP 503 and the phone keeps its records and retries. Photos waiting for upload are stored outside the record lists (Android cannot read storage rows over ~2 MB), each collection is read separately and never overwritten after a failed read, and large photo backlogs sync in several rounds. Cloud backup and device-to-device transfer are excluded for all app data (Android 12+ data-extraction rules). Android back steps back through a survey and asks before discarding a half-filled report.
- **HTTPS:** traffic is plain HTTP unless the optional HTTPS proxy (`docker-compose.https.yml`, see `INSTALL.md`) is used. On a shared network use HTTPS and always set `API_KEY`.
- **App:** release builds are signed with a permanent key from `C:\iaf\keys\` (not in git). Android backup is disabled (`allowBackup: false`) so survey data cannot leave the phone through cloud backups. Photos over 2 MB are kept on the device instead of being uploaded.

## Testing
The suites need only Node and Java (no extra packages). Run them from the repository root.

| Suite | What it checks | Command |
|---|---|---|
| Engine parity | The JS and Java engines give identical results (to 1e-9) on random datasets of 0–150 records, including junk values, future-dated records and every filter. Road is checked on the demo dataset. | `node tests/parity.test.js 300` |
| Validator fuzz | Hostile records: the validator never crashes, never accepts anything outside the schema, never rejects a valid record and never pollutes prototypes. The server's and engines' date parsers agree. | `node tests/validator-fuzz.test.mjs 300000` |
| API security | 100+ checks: access key, admin token, whitelisting, prototype pollution, insert-only records, photo checks, CSV injection, small-group suppression, path traversal, size limits, headers, CORS. | `node tests/api-security.test.js <API_KEY> <ADMIN_TOKEN>` (use `- -` if the server runs without them) |
| Sync v2 | Simulated phones (3, then 10 at once) push and pull: every phone ends identical to the server, seq has no gaps or repeats, retries store nothing, paging in 500s, mental-health records never returned, reset detection, old and new sync agree. | `node tests/sync-v2.test.js <API_KEY>` |
| App sync | Runs the app's own sync code (`mobile-app/src/store/syncCore.js`) as 5 simulated phones (one on the original `/api/sync`): every phone equals the server, waiting records upload, rejected records stay flagged, mental-health responses leave the phone, photo copies are dropped after upload, a record added mid-request is not lost, epoch change and cursor-ahead rebuild the copy, paging from an empty phone, photo backlogs split by size. | `node tests/app-sync.test.mjs <API_KEY>` |
| HTTP abuse | Query-string pollution, gzip bombs, 200 000-deep JSON nesting, odd methods and paths, random bodies, 24 concurrent analytics requests. | `node tests/http-abuse.test.js <API_KEY>` |

The API, sync and HTTP suites write test records: run them against a test server (for example the Docker stack on your laptop, never IAF's), then wipe it with `docker compose exec api npm run reset-data`. Each suite can use up the client's write budget (120 writes a minute), so wait a minute between suites and run the HTTP suite last.

---
## Docker deployment

The server and its MongoDB database run as Docker containers (`docker-compose.yml`); `INSTALL.md` is the full guide for IAF IT staff.

| Task | Command (repository root, Docker running) |
|---|---|
| Create `.env` with random secrets | `powershell -ExecutionPolicy Bypass -File scripts\generate-env.ps1` (Linux: `sh scripts/generate-env.sh`) |
| Build and start | `docker compose up -d --build` |
| Status / logs | `docker compose ps` · `docker compose logs -f api` |
| Make an admin | `docker compose exec api npm run make-admin -- you@example.com` (no restart needed) |
| Wipe all records and photos (developer only) | `docker compose exec api npm run reset-data` (accounts are kept; phones re-download) |
| Import old JSON-file data | `docker compose stop api`, then `docker compose run --rm -v ./backend-node/data:/import:ro api npm run import-json -- /import`, then `docker compose start api` (safe to repeat: existing ids are skipped) |
| Backup / restore | `scripts\backup.ps1` · `scripts\restore.ps1 backups\<date-time>` (`.sh` on Linux) |
| Offline bundle for IAF | `powershell -ExecutionPolicy Bypass -File scripts\make-bundle.ps1` → `dist\vayu-kavach-<version>.zip` |
| Stop | `docker compose down` (**never** `down -v`: it deletes all data) |

`docker-compose.override.yml` (build from source) and `docker-compose.dev.yml` (MongoDB on 127.0.0.1:27017 for running `npm start` outside Docker) are for development and are not in the bundle.

### How sync works
Every stored record gets a global sequence number (seq) from a single in-order write queue in the server. A phone keeps a cursor (the highest seq it has) and calls `POST /api/v2/sync` with `{ cursor, epoch, records }`: the server stores the new records (duplicate ids are ignored), then returns every shared record with a higher seq, 500 at a time (`hasMore` means ask again). Because every phone reads the same ordered list, they all end up with identical data. Mental-health responses are stored but never returned. The `epoch` changes only when the data is wiped or restored; a phone that sees `reset: true` drops its copy and downloads again. Run exactly one API container: the queue is what keeps seq in order.

In the app (from version 1.2.0) this lives in `mobile-app/src/store/syncCore.js` (pure functions, tested by `tests/app-sync.test.mjs`) and `DataContext.js`. The phone saves `{ server, cursor, epoch }` under the storage key `iaf.sync.v2`, and only after the data it describes has been written, so a crash means re-downloading a page, never skipping one. A first sync (cursor 0) or `reset: true` rebuilds the phone's copy of the shared data from the server, keeping only records still waiting to upload. Changing the server address starts again from cursor 0. The app checks `/api/rev` every 10 seconds and syncs when the server's rev or epoch differs from its own. If the server has no `/api/v2/sync` (404, older server), the app falls back to the original `/api/sync`.

## Windows (PowerShell) quick start

Prerequisites: Node 20+, JDK 17, Android Studio with the SDK, `ANDROID_HOME` and `JAVA_HOME` set, and an emulator (AVD) created.

> **Important:** keep the project at a short path such as `C:\iaf`. React Native native builds on Windows fail on long paths.

### 1. Java engine
```powershell
cd C:\iaf\analytics-java
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

### 2. Backend (terminal 1)
The backend needs MongoDB. Easiest: run everything in Docker (`docker compose up -d --build`, see **Docker deployment**) and skip to step 3. To run Node directly, start only the database with `docker compose -f docker-compose.yml -f docker-compose.override.yml -f docker-compose.dev.yml up -d mongo` and put `MONGO_HOST=127.0.0.1`, `MONGO_USER=vayu_app` and `MONGO_PASSWORD=<MONGO_APP_PASSWORD from .env>` in `backend-node\.env` (or `MONGODB_URI=` for Atlas), then:
```powershell
cd C:\iaf\backend-node
npm install
$env:API_KEY = 'choose-a-long-random-key'     # optional, recommended on shared networks
$env:ADMIN_TOKEN = 'another-long-random-token' # optional, enables admin routes
npm start
```
Check `http://localhost:4000/api/health`. Allow Node through the Windows Firewall when prompted.

### 3. Mobile app on the emulator (terminal 2)
```powershell
cd C:\iaf\mobile-app
npm install
npx expo install --fix
npx expo run:android           # first build takes 5-15 minutes; installs a dev build on the emulator
```
The emulator reaches your PC's backend at `http://10.0.2.2:4000`, which is already the default. The app opens on Sign in: create an account (tap **Server** there to change the address or enter the `API_KEY` access key). To make yourself admin: `cd backend-node ; npm run make-admin -- you@example.com` (Docker: `docker compose exec api npm run make-admin -- you@example.com`); it takes effect within 15 seconds.
Metro on Windows may not notice file edits under `C:\iaf`; restart it with `npx expo start --clear` after changing JavaScript.

### 4. Build the release APK
```powershell
cd C:\iaf\mobile-app
npx expo prebuild --platform android --clean
cd android
.\gradlew.bat assembleRelease
```
APK: `mobile-app\android\app\build\outputs\apk\release\app-release.apk`, signed with the permanent key in `C:\iaf\keys\` (via `plugins/withReleaseSigning.js`). **Back up that folder:** every future update must be signed with the same key. Install with `adb install -r …\app-release.apk`, or share the file (as a WhatsApp *Document*) and allow "install unknown apps".
On a real phone, open **Settings** and set the server to your PC's Wi-Fi IP (printed by `npm start`), e.g. `http://192.168.1.5:4000`.

### Other commands
- Delete all server records and uploaded photos (accounts are kept): `docker compose exec api npm run reset-data`, or `cd backend-node ; npm run reset-data`. There is no API route for this. In the app, Settings ▸ Delete all data on this device clears only the phone.
- Optional road demo data: `node scripts/generate-seed.mjs`, then `npm run reset-data`, then rebuild the app.
- Ubuntu/WSL: same steps, using `./build.sh` and `./gradlew assembleRelease`.

## API
Kinds: `surveys`, `accidents` (road), `mentalSurveys` (mental health), `firingSurveys`, `firingReports` (inadvertent firing).
- `GET /api/health` (adds `db.ok`; 503 while the database is unreachable) · `GET /api/rev` (`{ rev, epoch, counts }`, rev = latest seq) · `GET /api/schema`
- `POST /api/v2/sync`: body `{ cursor, epoch?, records?: { <kind>: [records…] } }` (≤ 200 per kind). Returns `{ accepted: { <kind>: [ids] }, rejected, changes: { <shared kind>: [records…] }, cursor, hasMore, reset, epoch, rev }`; at most 500 changes per reply, never `mentalSurveys`.
- `POST /api/sync` (original full sync, kept for app builds without v2): body `{ <kind>: [records…] }` (≤ 200 per kind). Returns stored ids, rejected records with reasons, and the complete shared collections (never `mentalSurveys`).
- `GET /api/:kind` (mentalSurveys needs admin) · `POST /api/:kind` (insert one; existing ids are never overwritten)
- `GET /api/insights?rank=all|Officers|Airmen&command=all|WAC…&days=0|30|90` (road)
- `GET /api/insights/mental|firing?group=all|<rank category>&days=0|30|90`
- `GET /api/export/:kind.csv` (mentalSurveys needs admin)
- Accounts: `POST /api/auth/signup` · `POST /api/auth/login` (both return `{ token, user }`) · `GET`/`PATCH /api/auth/me` · `POST /api/auth/password` `{ current, next }`
- Admin (admin account, or `X-Admin-Token`): `GET /api/admin/users`, `POST /api/admin/users/:id/reset-password` (returns a temporary password)
- Every route except health, signup and login needs `Authorization: Bearer <token>`.

## Troubleshooting
- **`Filename longer than 260 characters` / CMake errors:** keep the project at `C:\iaf` and enable long paths.
- **`SDK location not found`:** set `ANDROID_HOME`, or create `mobile-app\android\local.properties` with `sdk.dir=C:\\Users\\<you>\\AppData\\Local\\Android\\Sdk`.
- **Java version errors in Gradle:** set `JAVA_HOME` to JDK 17 (or Android Studio's `jbr` folder).
- **App shows "Offline" or "needs a valid access key":** check the backend is running, the firewall allows port 4000, and the access key in Settings matches `API_KEY`. The app keeps working on-device either way.
- **"App not installed" when updating:** the new APK must be signed with the same key as the installed one. Uninstall the old app once if it was a debug-signed build.
