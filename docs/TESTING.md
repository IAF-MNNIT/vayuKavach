# Testing

The tests are in `tests/`. They start the real server on databases of their own, use it the way the app and the portal do, and delete the databases at the end. They use no test framework.

## Preparing

1. Node.js 22.12 or newer and Java 17.
2. A MongoDB in which databases may be created and deleted. The quickest way is a container:
   ```
   docker run --rm -d --name vayu-test-mongo -p 127.0.0.1:27117:27017 mongo:7.0.50
   ```
   For another one, set `TEST_MONGODB_URI`. Never name a database server that holds real data.
3. The parts to be tested:
   ```
   cd backend-node       ; npm ci
   cd ../mobile-app      ; npm ci
   cd ../vayuKavachAdmin ; npm ci ; npm run build
   cd ../analytics-java  ; ./build.sh        (Windows: .\build.ps1)
   ```
4. For the portal's test: Chrome or Edge. If it is not found, set `BROWSER_PATH`.

## Running

From the repository root:

```
node tests/run-all.js                     all suites, about 5 minutes
node tests/run-all.js auth-otp portal     only these
node tests/run-all.js docker              the Docker installation, several minutes
```

The last lines list every suite with its result. The exit code is 0 only if all of them passed.

## Suites

| Suite | What it checks |
|---|---|
| `permissions` | Permission rules without a server: what each permission needs, who may give what to whom. In thousands of random sequences, no group of Sub-Admins may ever gain a permission that none of them had. |
| `auth-otp` | Signing in to the app: correct, wrong, expired and used codes, resending, limits, registration, deactivated accounts, sessions and their end, signing out, test mode impossible in production, no codes in replies or logs |
| `smsc` | Production mode with a simulated SMSC: random codes, the request sent, errors and timeouts, nothing secret in the log |
| `admin-portal` | Admin API: signing in with all three factors, locking, every route without session and without permission, delegation rules, users, records, exports, activity log and its seals, settings, requests from other websites |
| `portal` | The portal in a real browser, with the security headers of the installation: every page, forms, downloads, end of a session, keyboard, small screens |
| `migrations` | A version 1 database is upgraded, undone and upgraded again without losing anything; interrupted runs; the server's commands |
| `app-auth` | The app's own sign-in code against a real server |
| `app-sync`, `sync-v2` | Several simulated phones: all end up with the same data, nothing is lost or stored twice, mental-health responses never come back |
| `api-security` | Phone API: access key, sessions, checking of fields, photos, small groups, headers, limits |
| `http-abuse` | Damaged, oversized and nested requests, random content, many requests at once |
| `validator-fuzz` | 100,000 random records: never a crash, nothing outside the rules accepted, no valid record refused |
| `parity` | The Java engine and the app's JavaScript engine give the same numbers |
| `counts` | The statistics are counts only: every figure adds up, nothing else is calculated, no written comment appears |
| `docker` | The installation as in `INSTALL.md`: settings file, order of starting, what can be reached from outside, test mode, HTTPS, backup and restore |

Each suite can also be started alone, for example `node tests/auth-otp.test.js`. The four suites `api-security`, `sync-v2`, `app-sync` and `http-abuse` then need the address of a running test server in `IAF_API`, and its access key as argument. They write test data. `run-all.js` gives each of them a server of its own.

## Trying it by hand

`run-local-test.ps1` starts the server in test mode, the portal and the emulator with the app on a Windows computer:

```powershell
powershell -ExecutionPolicy Bypass -File run-local-test.ps1 -SupremeAdmin 9876543210
```

In test mode every one-time password is `123456`.

**In the app**

| Step | Expected |
|---|---|
| Enter a new number, code `123456`, personal details | Signed in |
| Enter a wrong code five times | A message with the tries left, then "ask for a new one" |
| Ask for a new code at once | A countdown; possible after 60 seconds |
| Switch off the server and submit a survey | Saved on the phone; sent after the server is back |
| Deactivate the account in the portal, then use the app | Signed out with an explanation; nothing that was filled in is lost |
| Sign out | The sign-in page; waiting records stay on the phone |

To see the end of a session without waiting for an hour, start the server with `SESSION_EXPIRY_SECONDS=120`. While a survey is being filled in, the sign-in page appears over it. "Keep recording offline" leads back, and the survey is sent after the next sign-in.

**In the portal**

| Step | Expected |
|---|---|
| Sign in as Supreme Admin with the temporary password | A new password must be chosen first |
| Create a Sub-Admin with two or three permissions and sign in as that person in another browser | Only the pages that belong to these permissions |
| Take a permission away while that person is signed in | The next click on that function is refused |
| Deactivate a user | The user's phone is signed out |
| Activity log > "Check the log" | Every step so far is listed; the log is intact |

## Results of version 2.0.0

Windows 11, Node.js 26.13, Java 17.0.21, MongoDB 7.0, 16 December 2026:

| Suite | Passed | Failed |
|---|---|---|
| `permissions` | 5,209 | 0 |
| `auth-otp` | 132 | 0 |
| `smsc` | 43 | 0 |
| `admin-portal` | 472 | 0 |
| `portal` | 228 | 0 |
| `migrations` | 45 | 0 |
| `app-auth` | 97 | 0 |
| `validator-fuzz` | 100,000 records | 0 |
| `counts` | 2,117 | 0 |
| `parity` | 69 comparisons | 0 |
| `api-security` | 122 | 0 |
| `sync-v2` | 34 | 0 |
| `app-sync` | 242 | 0 |
| `http-abuse` | 177 | 0 |
| `docker`, on Linux | 84 | 0 |
| `docker`, on Windows | 83 | 0 |

The `docker` suite ran on 15 December, before the portal image stopped copying two files it no longer needs; the changed images were then built and run with Docker Desktop (below). All other suites ran on 16 December on the final code.

The release version of the app was checked by hand on an Android 17 emulator. Docker was tested with Docker Engine 29.10 and Compose 5.8 on Ubuntu, without root rights; on Windows the PowerShell scripts controlled this same engine.

The offline bundle was built with both scripts (`make-bundle.sh` and `make-bundle.ps1`) and installed on an empty engine by the steps in `INSTALL.md`: signing in with random codes sent through a simulated SMSC, HTTPS, backup and restore. The same was done with the oldest supported versions, Docker Engine 24.0.9 and Compose 2.24.0.

The portal's nine Excel exports were opened in Microsoft Excel 16 and compared with the CSV files of the same data: 6,448 cells, no difference. The data contained text that looks like a formula, a number or a date, as well as Hindi, emoji and line breaks.

On 16 December the whole setup ran with Docker Desktop on Windows 11 (Engine 29.10.1, Compose 5.8.1) in test mode, with the road demo data from `scripts/generate-seed.mjs`. The release app was installed over version 1.2.1 on the Android 17 emulator and used against it: sign-in with 123456 (a 4-digit code is refused), all three modules, a mental-health survey, three firing surveys and a firing report, every statistics screen, the helpline numbers (14416 does not open the dialer, 1-800-891-4416 does). The portal was used in a browser against the same containers: first sign-in of the Supreme Admin with the change of the temporary password, dashboard, adding a user, a Sub-Admin with two permissions who cannot open or request anything else nor give themselves more, statistics of all three modules, records, downloads, activity log with "Check the log", settings, removing the Sub-Admin and the user again.

**Not tested:** sending real SMS, because the interface of the IAF SMSC is not known yet.
