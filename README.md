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
| `backend-node/` | Express API: JSON-file storage (five collections), schema-driven validation, two-way sync, CSV export, and a bridge that runs the Java engine. |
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
- **Environment variables** for deployment (`backend-node`):

| Variable | Effect |
|---|---|
| `API_KEY` | When set, every `/api` route except `/api/health` (and `/uploads`) requires header `X-API-Key`. Enter the same key in the app under Settings ▸ Access key. **Set this on any shared network.** |
| `JWT_SECRET` | Secret that signs login tokens (32+ characters). If unset, a random one is generated once and kept in `data/.jwt-secret` (git-ignored). Changing it signs everyone out. |
| `ADMIN_TOKEN` | Optional legacy admin access for scripts and tests: header `X-Admin-Token` works on admin routes (`POST /api/reset`, `DELETE /api/:kind/:id`, raw mental-health records and their CSV, user list, password reset). Admin accounts do not need it. |
| `CORS_ORIGIN` | Allow one browser origin (only needed for the web build), e.g. `http://localhost:8081`. |
| `PORT` | Default 4000. |

- **Robustness:** records the server rejects stay on the phone with the reason, under Settings ▸ *Not accepted by the server*, where they can be retried or discarded. The photo type is taken from the file content, not the label the phone gives it. Timestamps are accepted from 2020 up to 24 h ahead of the server clock, so a phone set to the wrong time zone is not locked out. A damaged data file is copied aside (`*.corrupt-<time>`) instead of being overwritten. Deleting a report also deletes its photo. Photos waiting for upload are stored outside the record lists (Android cannot read storage rows over ~2 MB), each collection is read separately and never overwritten after a failed read, and large photo backlogs sync in several rounds. Cloud backup and device-to-device transfer are excluded for all app data (Android 12+ data-extraction rules). Android back steps back through a survey and asks before discarding a half-filled report.
- **Not covered by this prototype:** traffic between phone and server is plain HTTP on the local network. For deployment beyond a trusted LAN, put the server behind HTTPS (reverse proxy or a hosting platform) and set `API_KEY`.
- **App:** release builds are signed with a permanent key from `C:\iaf\keys\` (not in git). Android backup is disabled (`allowBackup: false`) so survey data cannot leave the phone through cloud backups. Photos over 2 MB are kept on the device instead of being uploaded.

## Testing
The suites need only Node and Java (no extra packages). Run them from the repository root.

| Suite | What it checks | Command |
|---|---|---|
| Engine parity | The JS and Java engines give identical results (to 1e-9) on random datasets of 0–150 records, including junk values, future-dated records and every filter. Road is checked on the demo dataset. | `node tests/parity.test.js 300` |
| Validator fuzz | Hostile records: the validator never crashes, never accepts anything outside the schema, never rejects a valid record and never pollutes prototypes. The server's and engines' date parsers agree. | `node tests/validator-fuzz.test.mjs 300000` |
| API security | 100+ checks: access key, admin token, whitelisting, prototype pollution, insert-only records, photo checks, CSV injection, small-group suppression, path traversal, size limits, headers, CORS. | `node tests/api-security.test.js <API_KEY> <ADMIN_TOKEN>` (use `- -` if the server runs without them) |
| HTTP abuse | Query-string pollution, gzip bombs, 200 000-deep JSON nesting, odd methods and paths, random bodies, 24 concurrent analytics requests. | `node tests/http-abuse.test.js <API_KEY>` |

The API and HTTP suites write test records. Run them against a test server, then stop it and run `npm run reset-data` in `backend-node`. The HTTP suite uses up the client's write-rate budget for a minute, so run it last.

---
## Windows (PowerShell) quick start

Prerequisites: Node 20+, JDK 17, Android Studio with the SDK, `ANDROID_HOME` and `JAVA_HOME` set, and an emulator (AVD) created.

> **Important:** keep the project at a short path such as `C:\iaf`. React Native native builds on Windows fail on long paths.

### 1. Java engine
```powershell
cd C:\iaf\analytics-java
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

### 2. Backend (terminal 1)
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
The emulator reaches your PC's backend at `http://10.0.2.2:4000`, which is already the default. The app opens on Sign in: create an account (tap **Server** there to change the address or enter the `API_KEY` access key). To make yourself admin: `cd backend-node ; npm run make-admin -- you@example.com`, then restart the server.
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
- Delete all server data and uploaded photos: `cd backend-node ; npm run reset-data` (stop the server first), or `POST /api/reset` with the admin token. In the app, Settings ▸ Delete all data on this device clears only the phone.
- Optional road demo data: `node scripts/generate-seed.mjs`, then `npm run reset-data`, then rebuild the app.
- Ubuntu/WSL: same steps, using `./build.sh` and `./gradlew assembleRelease`.

## API
Kinds: `surveys`, `accidents` (road), `mentalSurveys` (mental health), `firingSurveys`, `firingReports` (inadvertent firing).
- `GET /api/health` · `GET /api/rev` · `GET /api/schema`
- `POST /api/sync`: body `{ <kind>: [records…] }` (≤ 200 per kind). Returns stored ids, rejected records with reasons, and the shared collections (never `mentalSurveys`).
- `GET /api/:kind` (mentalSurveys needs admin) · `POST /api/:kind` (insert one; existing ids are never overwritten)
- `GET /api/insights?rank=all|Officers|Airmen&command=all|WAC…&days=0|30|90` (road)
- `GET /api/insights/mental|firing?group=all|<rank category>&days=0|30|90`
- `GET /api/export/:kind.csv` (mentalSurveys needs admin)
- Accounts: `POST /api/auth/signup` · `POST /api/auth/login` (both return `{ token, user }`) · `GET`/`PATCH /api/auth/me` · `POST /api/auth/password` `{ current, next }`
- Admin (admin account, or `X-Admin-Token`): `POST /api/reset`, `DELETE /api/:kind/:id`, `GET /api/admin/users`, `POST /api/admin/users/:id/reset-password` (returns a temporary password)
- Every route except health, signup and login needs `Authorization: Bearer <token>`.

## Troubleshooting
- **`Filename longer than 260 characters` / CMake errors:** keep the project at `C:\iaf` and enable long paths.
- **`SDK location not found`:** set `ANDROID_HOME`, or create `mobile-app\android\local.properties` with `sdk.dir=C:\\Users\\<you>\\AppData\\Local\\Android\\Sdk`.
- **Java version errors in Gradle:** set `JAVA_HOME` to JDK 17 (or Android Studio's `jbr` folder).
- **App shows "Offline" or "needs a valid access key":** check the backend is running, the firewall allows port 4000, and the access key in Settings matches `API_KEY`. The app keeps working on-device either way.
- **"App not installed" when updating:** the new APK must be signed with the same key as the installed one. Uninstall the old app once if it was a debug-signed build.
