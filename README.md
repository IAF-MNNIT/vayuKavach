# Vayu Kavach (वायु कवच): Road Safety, Mental Health & Inadvertent Firing

*Vayu Kavach* ("air shield") collects safety surveys and incident reports and turns them into statistics and plain-English findings. It consists of an Android app, a server and **vayuKavachAdmin**, the web portal for administrators. The app's Home screen offers three independent modules:

| Module | Survey | Incident reporting | Analytics |
|---|---|---|---|
| **Road Safety** | RTA-26 driver questionnaire (20 questions from the paper form) | 3rd-party road-accident reports | Personal Risk Index, inside vs outside campus, hotspots, timing, trends |
| **Mental Health** | MHW-26 anonymous wellbeing survey (14 questions) | none (survey only) | Distress and Support-gap indices, sources of stress, stigma, help-seeking |
| **Inadvertent Firing** | WHS-26 weapon-handling survey (14 questions) | Accidental-discharge incident reports | Equipment-risk and Unsafe-practice indices, perceived causes, incident causes, clearing-drill risk |

Each module has its own questions, records and analytics; they do not share data.

Users sign in to the app with their mobile number and a one-time password sent by SMS. Administrators sign in to the portal with the same two steps and an administrator password.

## Documents

| Document | Subject |
|---|---|
| [INSTALL.md](INSTALL.md) | Installing, upgrading, backups, HTTPS. For the server's administrator. |
| [docs/ADMIN-PORTAL.md](docs/ADMIN-PORTAL.md) | Supreme Admin, Sub-Admins, permissions, exports, activity log |
| [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md) | Signing in, one-time passwords, sessions, connecting the IAF SMSC |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Parts, containers, sync, privacy, security |
| [docs/CONFIGURATION.md](docs/CONFIGURATION.md) | Every setting |
| [docs/DATABASE.md](docs/DATABASE.md) | Collections, migrations, accounts from version 1 |
| [docs/API.md](docs/API.md) | All routes of both APIs |
| [docs/TESTING.md](docs/TESTING.md) | Automated tests and checks by hand |

## Folders

| Folder | What it is |
|---|---|
| `mobile-app/` | React Native app (Expo SDK 54, plain JS). Works offline and contains an on-device copy of the statistics engine. Surveys are drawn from JSON schemas in `src/data/`. |
| `vayuKavachAdmin/` | Admin portal (React, Vite) |
| `backend-node/` | Server (Express): sign-in, records, sync, permissions, exports, database migrations, and a bridge that runs the Java engine |
| `analytics-java/` | Java 17 statistics engine without libraries. `--module road` (default) or `--module mental\|firing --schema <file>`. |
| `docker/`, `scripts/` | Container files; settings, backup, restore, offline bundle |
| `tests/` | Automated tests |

The JavaScript engine (`mobile-app/src/engine`) and the Java engine are line-for-line ports of each other. **If you change engine logic, change both.** `tests/parity.test.js` compares them: for version 2.0.0 they gave identical output (to 1e-9) on 300 random datasets, including malformed input.

## Statistics computed (classical statistics only, no AI/ML)

- **Road survey:** Wilson 95% CIs, t-based CIs, top-2-box / net scores, Tastle–Wierman consensus, Cronbach α, Spearman matrix, Wilcoxon signed-rank, sign and McNemar tests (inside vs outside campus), Personal Risk Index with Kruskal–Wallis and Mann–Whitney, knowing–doing gap, χ² tests with Cramér V, multi-select lift, theme coding, Benjamini–Hochberg FDR.
- **Mental Health and Inadvertent Firing surveys:** 0–100 composite indices (reverse-scored items, Cronbach α, bands), index by group (Kruskal–Wallis, ε²), ordinal trends (Spearman), drivers (which items move with the index), ranked statements by "concern" share with Wilson CIs, full Likert distributions, multi-select shares and co-occurrence, theme coding of comments, BH-FDR over the test battery, and threshold alerts defined in the schema.
- **Accident and incident reports:** severity-weighted harm, breakdowns with CIs, circular time-of-day statistics (Rayleigh test), peak window, after-dark binomial test, monthly OLS trend, last-30 vs previous-30, relative risk (Katz CI, Fisher exact), road hotspots (Poisson).
- Rule-based **plain-English insights**, prioritised, each with its statistical evidence.

## Security

The complete picture is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The most important points:

- **Accounts are never linked to records.** No user ID, name or number is added to a survey or report. Reports carry a witness name only if the reporter types one, and not when "Report anonymously" is on.
- **Mental-health responses are anonymous and upload-only.** The phone deletes them once the server has them. Nobody can read single responses, administrators included; only group statistics exist, published in steps of 5 responses. They are never saved as drafts on the phone.
- **Small groups are hidden:** below 5 responses for mental health, below 3 for inadvertent firing.
- **Every request is checked on the server:** access key, session, status of the account, and in the portal the permission. Hiding a button is never the protection.
- **Sessions last 60 minutes.** Without a session the app still records surveys and reports; they are sent after the next sign-in.
- **The fixed test code `123456` cannot be used in production.** A server with a leftover test setting does not start.
- **No secrets in the source.** They are in `.env`, which is excluded from Git and from the Docker images.
- **Known limitation:** road-survey and firing-survey responses are shared with every signed-in phone, so that each can calculate statistics offline. They hold no names, but small units should treat them as visible to all users.
- **Without HTTPS, traffic is not encrypted.** Use HTTPS on any shared network ([INSTALL.md](INSTALL.md)).

App: release builds are signed with a permanent key from `C:\iaf\keys\` (not in Git). Android backups exclude all app data. Records the server does not accept stay on the phone with the reason, under Settings ▸ *Not accepted by the server*.

---

## Docker deployment

The server runs as Docker containers: database, migrations, API, portal. [INSTALL.md](INSTALL.md) is the full guide. In short, from the repository root with Docker running:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\generate-env.ps1 -SupremeAdmin 9876543210 -Testing
docker compose up -d --build
docker compose exec api npm run supreme-admin
```

On Linux the first line is `sh scripts/generate-env.sh --supreme-admin 9876543210 --testing`.

This starts a **test server**: every one-time password is `123456`. Without `-Testing` it is a production server, which sends its codes through the SMSC. The phones use `http://<this computer>:4000`, the portal is at `http://localhost:8080`, and the last command shows a temporary password for it.

| Task | Command |
|---|---|
| Status, logs | `docker compose ps` · `docker compose logs -f api` |
| New password for the Supreme Admin | `docker compose exec api npm run supreme-admin` |
| State of the database migrations | `docker compose run --rm migrate npm run migrate -- --status` |
| Delete all records and photos (development) | `docker compose exec api npm run reset-data` (accounts stay; phones download again) |
| Import data of the old JSON-file server | `docker compose stop api`, then `docker compose run --rm -v ./backend-node/data:/import:ro api npm run import-json -- /import`, then `docker compose start api` |
| Back up, restore | `scripts\backup.ps1` · `scripts\restore.ps1 backups\<date-time>` (`.sh` on Linux) |
| Offline bundle for IAF | `powershell -ExecutionPolicy Bypass -File scripts\make-bundle.ps1` → `dist\vayu-kavach-<version>.zip` (on Linux `sh scripts/make-bundle.sh`). Only with `-Testing` (`--testing`) can it be switched to test mode |
| Stop | `docker compose down` (**never** `down -v`: it deletes all data) |

## Running without Docker

For development on Windows. Needed: Node.js 22.12 or newer, JDK 17, and for the app Android Studio with an emulator, `ANDROID_HOME` and `JAVA_HOME`.

> **Important:** keep the project at a short path such as `C:\iaf`. React Native builds fail on long paths.

### 1. Database and settings

Any MongoDB 7 will do: installed on the computer, a container, or Atlas. As a container:

```powershell
docker run -d --name vayu-dev-mongo -p 127.0.0.1:27017:27017 -v vayu-dev-data:/data/db mongo:7.0.50
```

Create the file `backend-node\.env` with its address and the settings for test mode, in which every one-time password is `123456`:

```
MONGODB_URI=mongodb://127.0.0.1:27017
NODE_ENV=development
OTP_PROVIDER=fixed
OTP_FIXED_TEST_MODE=true
OTP_TEST_VALUE=123456
SUPREME_ADMIN_MOBILE_NUMBER=9876543210
```

### 2. Server, portal and emulator with one command

```powershell
cd C:\iaf
powershell -ExecutionPolicy Bypass -File .\run-local-test.ps1 -SupremeAdmin 9876543210 -Apk C:\path\to\app-release.apk
```

The script builds the Java engine and installs packages if needed, updates the database, starts the server in test mode and the portal in windows of their own, starts the emulator, and installs the app. It prints the temporary password of the Supreme Admin and the addresses. Without `-Apk` it installs no app; `-NoEmulator` leaves out the emulator.

### The same by hand

```powershell
cd C:\iaf\analytics-java ; powershell -ExecutionPolicy Bypass -File .\build.ps1
cd C:\iaf\backend-node   ; npm ci
npm run migrate                     # creates or updates the database layout
npm run supreme-admin               # shows a temporary password for the portal
npm start                           # phones' API on port 4000, admin API on 4001

cd C:\iaf\vayuKavachAdmin ; npm ci  # in a second window
npm run dev                         # portal on http://127.0.0.1:5173
```

Check `http://127.0.0.1:4000/api/health`. Allow Node through the Windows Firewall when asked, so that phones can reach it.

### The app on the emulator

```powershell
cd C:\iaf\mobile-app
npm ci
npx expo run:android           # first build takes 5-15 minutes; installs a development version
```

The emulator reaches the server on your PC at `http://10.0.2.2:4000`, which is preset. On the sign-in page, **Server** changes the address and holds the access key. Metro on Windows may not notice changes under `C:\iaf`; restart it with `npx expo start --clear`.

### Build the release APK

```powershell
cd C:\iaf\mobile-app
npx expo prebuild --platform android --clean
cd android
.\gradlew.bat assembleRelease
```

The result is `mobile-app\android\app\build\outputs\apk\release\app-release.apk`, signed with the permanent key in `C:\iaf\keys\`. **Back up that folder:** every update must be signed with the same key. Install it with `adb install -r …\app-release.apk`, or pass the file on and allow "install unknown apps".

On a real phone, tap **Server** on the sign-in page and enter the address of your PC, for example `http://192.168.1.5:4000`.

**HTTPS with a certificate of an internal authority.** Android apps trust only the authorities that come with Android. Before `prebuild`, put the authority's certificate (`.crt`, `.cer` or `.pem`, never a private key) into `mobile-app\certs\`. `prebuild` then prints "The app will trust …". Without that folder the app is built as usual.

### Other notes

- Optional demo data for road safety: `node scripts/generate-seed.mjs`, then `npm run reset-data` in `backend-node`, then rebuild the app.
- Ubuntu/WSL: the same steps with `./build.sh` and `./gradlew assembleRelease`.

## Testing

```
node tests/run-all.js
```

runs 14 suites: sign-in, permissions, portal in a real browser, migrations, sync, security, statistics. They need a MongoDB for test databases. Preparation, results and checks by hand: [docs/TESTING.md](docs/TESTING.md).

## Upgrading from version 1

Version 2 replaces e-mail address and password with mobile number and one-time password. No survey, report, photo or account is lost. Accounts need a mobile number once, and app and server must be updated together. Steps: [INSTALL.md](INSTALL.md), "Upgrading". Details: [docs/DATABASE.md](docs/DATABASE.md), "Accounts from version 1".

## Troubleshooting

- **`Filename longer than 260 characters` / CMake errors:** keep the project at `C:\iaf` and enable long paths.
- **`SDK location not found`:** set `ANDROID_HOME`, or create `mobile-app\android\local.properties` with `sdk.dir=C:\\Users\\<you>\\AppData\\Local\\Android\\Sdk`.
- **Java version errors in Gradle:** set `JAVA_HOME` to JDK 17 (or Android Studio's `jbr` folder).
- **App says "Cannot reach the server" or "needs an access key":** check that the server is running, that the firewall allows port 4000, and that the access key matches `API_KEY`. Recording works either way.
- **The server does not start:** it prints the reason. "The database is not up to date" means: run `npm run migrate` first. A list of settings means that a value in `.env` is wrong or that test settings are used in production.
- **The portal answers "Requests from other sites are not allowed":** open it at the address it is offered on, not through another address or port.
- **"App not installed" when updating:** the new APK must be signed with the same key as the installed one. Uninstall the old app once if it was a debug build; records that are still waiting on that phone are lost with it.
