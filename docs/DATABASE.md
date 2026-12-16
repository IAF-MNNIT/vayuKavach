# Database

MongoDB 7, one database (`vayu`). Photos are files in the `api-data` volume, not in the database. The app, the portal's pages and administrators never reach the database directly; only the server does, with an account that may read and write this one database.

## Collections

| Collection | Content | Deleted automatically |
|---|---|---|
| `records` | All surveys and reports | no |
| `users` | User accounts | no |
| `admins` | Administrators of the portal | no |
| `adminAudit` | Activity log | no |
| `settings` | Settings changed in the portal, one document | no |
| `sessions` | Signed-in phones and browsers | when they expire |
| `otpChallenges` | One-time passwords waiting to be entered | after a day |
| `meta` | Counters, `epoch`, head of the activity log, migration lock | no |
| `migrations` | Which migrations have run | no |

### `records`

`{ _id: "<kind>:<id>", kind, id, seq, data, createdAt }`

- `kind`: `surveys`, `accidents` (road safety), `mentalSurveys` (mental health), `firingSurveys`, `firingReports` (inadvertent firing).
- `seq`: one sequence for all kinds. It decides what a phone still has to download.
- `data`: the record as the app sent it, after checking every field.
- Nothing here names the account that sent it. For `mentalSurveys`, the dates hold the day only, not the time.

### `users`

| Field | Meaning |
|---|---|
| `id` | `USR-…`, never changes |
| `mobile` | `+91XXXXXXXXXX`, unique. Missing for accounts from version 1 until it is entered. |
| `mobileVerifiedAt` | Set when the number was confirmed by a one-time password |
| `status`, `statusReason`, `statusChangedAt` | `active`, `inactive` (deactivated) or `removed` |
| `name`, `rank`, `serviceNo`, `unit`, `command` | Personal details |
| `registeredVia` | `app`, `admin`, `supreme` (made from the server setting) or `legacy` (version 1) |
| `lastLoginOn` | Day of the last sign-in |
| `formerMobile` | The number a removed account had |
| `legacy` | The former sign-in fields of a version 1 account. The server does not use them; they allow a return to version 1. |

There is no password field. A removed account stays in the collection with the status `removed`, and its number is free again.

### `admins`

| Field | Meaning |
|---|---|
| `id` | `ADM-…`, never changes, also when the person is appointed again later |
| `userId` | The account the administrator belongs to, unique |
| `role` | `supreme` or `sub` |
| `status` | `active`, `inactive` or `removed` |
| `permissions` | List of permission IDs (`ADMIN-PORTAL.md`). Empty for the Supreme Admin, who has all of them. |
| `passwordHash`, `mustChangePassword`, `passwordChangedAt` | Password (scrypt) |
| `failedLogins`, `lockedUntil`, `lastLoginAt` | Protection against guessing |
| `createdBy` | ID of the administrator who appointed this one |

Two rules are enforced by the database itself: one administrator per user, and only one document with the role `supreme`.

### `adminAudit`

`{ _id: "AUD-…", seq, at, actor, action, target, outcome, meta, ip, userAgent, prevHash, keyId, hash }`. The fields are explained in `ADMIN-PORTAL.md`. `hash` seals the entry together with `prevHash`, the seal of the entry before. Changing anything here by hand makes the log's check fail.

`users`, `admins` and `settings` documents have a field `auditOutbox`. A change writes its log entry there in the same operation; the server then moves it to `adminAudit`. It is normally empty.

## Migrations

The layout is changed only by numbered files in `backend-node/src/migrations`. Each one runs once, in order, and is noted in `migrations`.

| Migration | What it does | Undoing it |
|---|---|---|
| `001-baseline` | Indexes for records and accounts, as in version 1 | changes nothing |
| `002-mobile-accounts` | Accounts are identified by mobile number. The old e-mail address, password hash and role move to `legacy`. | Puts the old fields back |
| `003-sessions-and-codes` | Collections for sessions and one-time passwords | Deletes both; everyone is signed out |
| `004-administrators` | Rules for `admins` | Administrators are kept |
| `005-activity-log` | Indexes and head of the log | Entries are kept |
| `006-settings` | Settings document | Settings are kept |
| `007-record-times` | Indexes for the portal's lists | Removes them |

No migration deletes a survey, a report, a photo or an account.

| Command | Docker | Without Docker, in `backend-node` |
|---|---|---|
| Apply what is missing | runs by itself at every start | `npm run migrate` |
| Show the state | `docker compose run --rm migrate npm run migrate -- --status` | `npm run migrate -- --status` |
| Undo, back to and including 002 | `docker compose run --rm migrate npm run migrate -- --down 002` | `npm run migrate -- --down 002` |

The server does not start if a migration is missing or if the database was changed by a newer version. Only one migration run is possible at a time. A run that was interrupted can simply be repeated.

### Accounts from version 1

Version 1 had e-mail addresses and passwords, and no mobile numbers. After the upgrade:

1. Every account still exists, with name, rank, service number, unit and command, but nobody can sign in with it yet.
2. Either an administrator enters the mobile number (portal: Users > Without a number), or the person registers in the app with their number. The second way creates a new account; the old one can then be removed.
3. Surveys and reports are complete in both cases, because they never belonged to accounts.
4. Administrators of version 1 are ordinary users now. Appoint them again in the portal.

Phones keep the records they hold. Records waiting to be sent go to the server after the first sign-in with version 2 of the app.

### Going back to version 1

`--down 002` restores e-mail sign-in for the accounts that had it. Accounts created since then have no e-mail address, so version 1 cannot use them; they are kept in the collection `usersWithoutEmail` and come back with the next upgrade. Deactivated accounts get no password back, because version 1 could not keep them out otherwise. The steps are in `INSTALL.md`.

### Adding a migration

1. Create `backend-node/src/migrations/<next number>-<name>.js` with `title`, `up(db, log)` and `down(db, log)`.
2. `up` must be safe to repeat after an interruption, because MongoDB runs here as a single server without transactions.
3. Never change a migration that has been released. Write a new one.
4. Run `node tests/migrations.test.js`.

## Backup and restore

`scripts/backup` saves the database and the photos, `scripts/restore` brings them back (`INSTALL.md`). Sessions and waiting one-time passwords are left out, so everyone signs in again after a restore. A backup from an older version can be restored: the migrations run afterwards. Phones notice a restore by the new `epoch` and download their data again.

## Deleting all records (development)

`npm run reset-data`, or with Docker `docker compose exec api npm run reset-data`, deletes every survey, report and photo. Accounts, administrators, settings and the activity log stay.
