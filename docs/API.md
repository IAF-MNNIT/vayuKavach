# API reference

The server has two separate APIs. The **phone API** (port 4000) is for the app, the **admin API** (port 4001) is for the portal. How signing in works is explained in `AUTHENTICATION.md`.

## Rules for both

- Requests and replies are JSON. `POST`, `PUT` and `PATCH` need `Content-Type: application/json`, also without a body.
- Errors have the form `{ "error": "Text for the person", "code": "FOR_THE_PROGRAM" }`, sometimes with more fields, such as `retryAfterSeconds` or `attemptsLeft`.
- Status 429 comes with a `Retry-After` header.
- Status 503 without a `code` means that the database cannot be reached. Try again later.

---

# Phone API

| Header | When |
|---|---|
| `X-API-Key` | Every request except `GET /api/health`, if the server has an access key |
| `Authorization: Bearer <token>` | Every request except health and signing in |

## Signing in

| Route | Body | Reply |
|---|---|---|
| `POST /api/auth/otp/request` | `{ mobile }` | `{ challengeId, digits, expiresInSeconds, resendInSeconds, testMode, message }` |
| `POST /api/auth/otp/verify` | `{ mobile, challengeId, code }` | A session, or `{ registrationRequired: true, registrationToken, expiresInSeconds }` |
| `POST /api/auth/register` | `{ registrationToken, name, rank, serviceNo, unit, command }` | 201 and a session |
| `POST /api/auth/logout` | | `{ ok: true }` |
| `GET /api/auth/me` | | `{ user }` |
| `PATCH /api/auth/me` | Any of `name`, `rank`, `serviceNo`, `unit`, `command` | `{ user }` |

A session: `{ token, expiresAt, expiresInSeconds, pollingIntervalSeconds, user }`.

| Status | Code | Meaning |
|---|---|---|
| 400 | `BAD_MOBILE`, `OTP_FORMAT`, `INVALID` | Wrong input |
| 400 | `OTP_INCORRECT` | Wrong code; `attemptsLeft` |
| 400 | `OTP_EXPIRED` | The code is too old, used, or replaced by a newer one |
| 401 | `AUTH_REQUIRED` | No session, or it was ended |
| 401 | `SESSION_EXPIRED` | The session's time is up |
| 401 | `REGISTRATION_EXPIRED` | More than 15 minutes between code and registration |
| 401 | none | The access key is missing or wrong |
| 403, 401 | `ACCOUNT_INACTIVE` | Deactivated account (403 when signing in, 401 in a running session) |
| 403 | `REGISTRATION_CLOSED` | Self-registration is switched off |
| 409 | `ALREADY_REGISTERED` | The number has an account already |
| 410 | `UPDATE_REQUIRED` | Route of version 1: the app must be updated |
| 429 | `OTP_RESEND_WAIT`, `OTP_LIMIT` | Too early for a new code; too many codes. `retryAfterSeconds` |
| 429 | `OTP_ATTEMPTS` | Too many wrong entries: request a new code |
| 429 | `RATE_LIMITED` | Too many requests from this address |
| 502 | `OTP_DELIVERY_FAILED` | The SMSC did not accept the message |
| 503 | `OTP_UNAVAILABLE` | The SMSC is not set up |

## Records and sync

Kinds: `surveys`, `accidents`, `mentalSurveys`, `firingSurveys`, `firingReports`.

| Route | Purpose |
|---|---|
| `POST /api/v2/sync` | Send new records, fetch those of others |
| `GET /api/rev` | `{ rev, epoch, counts }`: is there anything new? |
| `POST /api/:kind` | Store one record |
| `GET /api/:kind` | All records of a kind. 403 for `mentalSurveys`, for everyone. |
| `POST /api/sync` | Sync of app versions before 1.2 |
| `GET /api/schema` | Questions of the road survey |
| `GET /uploads/<file>` | A photo |

`POST /api/v2/sync`

```
{ "cursor": 1200, "epoch": "<from the last reply>", "records": { "surveys": [ … ], "accidents": [ … ] } }
```

```
{ "ok": true,
  "accepted": { "surveys": ["<id>", …] },
  "rejected": [ { "kind": "…", "id": "…", "errors": ["…"] } ],
  "changes":  { "surveys": [ … ], "accidents": [ … ], "firingSurveys": [ … ], "firingReports": [ … ] },
  "cursor": 1260, "hasMore": false, "reset": false, "epoch": "…", "rev": 1260 }
```

- At most 200 records per kind and request, and 500 changes per reply. `hasMore: true` means: ask again with the new `cursor`.
- `reset: true` means that the server's data was replaced. Delete the local copy before applying `changes`.
- A photo is sent within its report as `photo: { base64, mime }`, JPEG or PNG, at most 2 MB.
- Records are only added, never changed. An ID that exists already counts as accepted.

## Statistics

| Route | Filters |
|---|---|
| `GET /api/insights` | `rank` (`all`, `Officers`, `Airmen`), `command` (`all`, `WAC`, `SWAC`, `CAC`, `EAC`, `SAC`, `TC`, `MC`), `days` (`0`, `30`, `90`) |
| `GET /api/insights/firing` | `group`, `days` |
| `GET /api/insights/mental` | none, for reasons of privacy |

`503 ENGINE_UNAVAILABLE` means that the statistics engine cannot run right now. The app then uses its own.

## Health

`GET /api/health` works without key and session: `{ ok, service, version, db: { ok }, auth: { apiKey, login, method }, time }`. Status 503 while the database cannot be reached. Signed-in callers also get `rev`, `epoch`, `counts` and `java`.

## Limits

| Requests | Per network address |
|---|---|
| All | 600 a minute |
| Sending records | 120 a minute |
| Photos | 300 a minute |
| One-time passwords: request | 30 a minute, 300 an hour (settings) |
| One-time passwords: check | 60 a minute |
| Registration | 30 a minute |

Largest request: sync 12 MB, a single report 4 MB, everything else 256 KB.

---

# Admin API

All addresses begin with `/api/admin`. In an installation the portal's web server passes them on; port 4001 itself is not reachable from the network.

- **Session:** an `HttpOnly` cookie, set when signing in.
- **Changes** (`POST`, `PUT`, `PATCH`, `DELETE`) need the header `X-CSRF-Token` with the value from the session, and must come from the portal's own address.
- **Permission:** the third column of the tables. Without it the answer is `403 FORBIDDEN` with `permission`, and the attempt is written to the activity log.

## Signing in

| Route | Body | Allowed for |
|---|---|---|
| `GET /auth/config` | | Everyone |
| `POST /auth/otp/request` | `{ mobile }` | Everyone. The reply is the same for every number. |
| `POST /auth/otp/verify` | `{ mobile, challengeId, code }` | Everyone |
| `POST /auth/password` | `{ password }` | After the one-time password |
| `POST /auth/change-password` | `{ current, next }`, or `{ next }` when a new password is demanded | Signed in |
| `GET /auth/session` | | Signed in |
| `POST /auth/logout` | | Everyone |

A session: `{ stage, csrfToken, expiresAt, serverTime, admin, pollingIntervalSeconds }`. `stage` is `password` (password still missing), `change` (a new password must be chosen) or `full`.

## Routes

| Route | Purpose | Permission |
|---|---|---|
| `GET /dashboard` | Figures for the start page, as far as the permissions allow | signed in |
| `GET /permissions` | All permissions with name, explanation and prerequisites, and whether this administrator may give them (`grantable`) | signed in |
| `PATCH /account` | Own personal details | signed in |
| `GET /users` | List. `search`, `status`, `command`, `sort`, `page`, `pageSize` | `users.view` |
| `GET /users/:id` | One user | `users.view` |
| `POST /users` | Add: `{ mobile, name, rank, serviceNo, unit, command }` | `users.create` |
| `PATCH /users/:id` | Change the same fields | `users.edit` |
| `POST /users/:id/activate` | | `users.status` |
| `POST /users/:id/deactivate` | `{ reason }` | `users.status` |
| `DELETE /users/:id` | Remove: `{ reason }` | `users.remove` |
| `GET /users/export` | `format` `xlsx` or `csv`, filters as in the list | `users.export` |
| `GET /admins`, `GET /admins/:id` | List, one administrator | `admins.view` |
| `POST /admins/lookup` | Who has this number: `{ mobile }` | `admins.create` |
| `POST /admins` | Create: `{ mobile, password, permissions }` | `admins.create` |
| `PUT /admins/:id/permissions` | `{ permissions }`, the complete list | `admins.permissions` |
| `POST /admins/:id/activate`, `…/deactivate` | | `admins.status` |
| `POST /admins/:id/password` | `{ password }` | `admins.password` |
| `DELETE /admins/:id` | | `admins.remove` |
| `GET /stats/schemas` | Questions and possible filters | `stats.view` |
| `GET /stats/:module` | `road`, `mental`, `firing`; filters as in the phone API | `stats.view` |
| `GET /stats/:module/export` | `format` `xlsx`, `csv` or `json` | `stats.export` |
| `GET /records` | Which kinds there are, and their columns | `records.view` |
| `GET /records/:kind` | List. `search`, `from`, `to`, `page`, `pageSize`. Never `mentalSurveys`. | `records.view` |
| `GET /records/photo/:name` | A report's photo | `records.view` |
| `GET /records/:kind/export` | `format` `xlsx` or `csv` | `records.export` |
| `GET /audit` | Activity log. `action`, `outcome`, `adminId`, `search`, `from`, `to`, `page`, `pageSize` | `audit.view` |
| `GET /audit/verify` | Check the log | `audit.view` |
| `GET /audit/export` | `format` `xlsx` or `csv` | `audit.export` |
| `GET /settings`, `PATCH /settings` | `selfRegistration`, `pollingIntervalSeconds` | `settings.manage` |

Lists answer `{ items, total, page, pageSize }`; `pageSize` is at most 100.

For administrators, the rules about whom one may manage and what one may give apply on top (`ADMIN-PORTAL.md`).

## Errors

| Status | Code | Meaning |
|---|---|---|
| 400 | `INVALID`, `BAD_MOBILE`, `BAD_FILTER`, `BAD_FORMAT`, `BAD_SETTING`, `BAD_PERMISSIONS` | Wrong input |
| 400 | `PERMISSION_NEEDS` | A permission is missing that another one needs |
| 400 | `WEAK_PASSWORD`, `SAME_PASSWORD` | New password not accepted |
| 401 | `AUTH_REQUIRED` | No session |
| 401 | `WRONG_PASSWORD` | `attemptsLeft`. When changing one's password the status is 400. |
| 403 | `FORBIDDEN` | Permission missing; `permission` |
| 403 | `CANNOT_GRANT` | A permission one may not give or take |
| 403 | `HIGHER_ADMIN` | The other administrator has more permissions |
| 403 | `NOT_YOURSELF`, `SUPREME_PROTECTED` | Own account; the Supreme Admin |
| 403 | `PASSWORD_CHANGE_REQUIRED` | First choose a password of your own |
| 403 | `ADMIN_INACTIVE`, `SUPREME_MISMATCH`, `NO_PASSWORD` | This administrator cannot sign in |
| 403 | `CSRF`, `ORIGIN` | Token missing, or the request came from another website |
| 404 | `NOT_FOUND`, `USER_NOT_FOUND` | |
| 409 | `MOBILE_TAKEN`, `ALREADY_ADMIN`, `USER_INACTIVE`, `USER_IS_ADMIN`, `USER_REMOVED`, `CHANGED` | Does not fit the present state |
| 413 | `TOO_MANY_ROWS` | More than 50,000 rows for an Excel file: use CSV |
| 429 | `ADMIN_LOCKED`, `RATE_LIMITED`, `OTP_…` | Locked, or too many requests |
| 503 | `ENGINE_UNAVAILABLE` | The statistics engine cannot run |

---

# Changes from version 1

| Version 1 | Version 2 |
|---|---|
| `POST /api/auth/signup`, `/login`, `/password` | Replaced by the one-time password routes. The old ones answer `410 UPDATE_REQUIRED`. |
| Tokens valid for 30 days | Sessions of 60 minutes that the server can end |
| `GET /api/admin/users`, `POST /api/admin/users/:id/reset-password` | Removed. User management is in the portal; there are no user passwords any more. |
| `X-Admin-Token`, `ADMIN_TOKEN` | Removed |
| `GET /api/export/:kind.csv` | Moved to the portal, with permissions and log entries |
| `GET /api/mentalSurveys` and its CSV file for administrators | Removed: individual mental-health responses can no longer be read by anyone |
| `POST /api/v2/sync`, `/api/sync`, `/api/rev`, `/api/insights…` | Unchanged, but a live session is needed |

Apps of version 1 cannot sign in to a server of version 2. They keep their records and ask for an update. The records are sent after installing version 2 and signing in.
