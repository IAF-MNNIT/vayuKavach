# vayuKavachAdmin: the admin portal

The portal is a website for administrators of Vayu Kavach. It works with the same server and the same database as the app. This guide covers access, the Supreme Admin, Sub-Admins, permissions and the activity log. How the portal is installed is in `INSTALL.md`; how it is developed is in `vayuKavachAdmin/README.md`.

## Opening the portal

| Installation | Address |
|---|---|
| Docker without HTTPS | `http://localhost:8080`, only on the server itself |
| Docker with HTTPS | `https://<server>:8443`, from any computer that may reach the server |
| Development | `http://127.0.0.1:5173` |

Without HTTPS the portal is offered on the server itself only, because passwords would otherwise cross the network unencrypted. To use it from another computer without HTTPS, open an SSH tunnel: `ssh -L 8080:localhost:8080 <user>@<server>`, then `http://localhost:8080`.

Signing in takes three steps: mobile number, one-time password, administrator password. See `docs/AUTHENTICATION.md`.

## The Supreme Admin

There is exactly one Supreme Admin. The role belongs to the mobile number in the server setting `SUPREME_ADMIN_MOBILE_NUMBER`. No page and no request can create, change or remove this administrator; only someone with access to the server can.

**Set up**

1. Put the mobile number into `.env`: `SUPREME_ADMIN_MOBILE_NUMBER=9876543210`. With `generate-env` this can be done at once: `--supreme-admin 9876543210` (Linux) or `-SupremeAdmin 9876543210` (Windows).
2. `docker compose up -d`
3. `docker compose exec api npm run supreme-admin`

   This shows a temporary password, once. Only its hash is stored.
4. Open the portal, sign in with the number, the one-time password and the temporary password, and choose a password of your own.

If the number is not registered in the app yet, an account is created for it. The details can be filled in on the portal's "My account" page.

**Password forgotten:** run step 3 again. The old password stops working and all sessions of the Supreme Admin end.

**Another person becomes Supreme Admin:** change the number in `.env`, run `docker compose up -d`, then `docker compose exec api npm run supreme-admin -- --transfer`. The former Supreme Admin loses all access to the portal; the user account stays. Until this command has run, neither of the two can sign in to the portal.

The limit to one Supreme Admin is enforced twice: by the server and by a unique index in the database.

## Sub-Admins

A Sub-Admin is a registered user who has also been given access to the portal.

**Create** (Administrators > Create administrator; needs "Create administrators")

1. Enter the person's registered mobile number. The portal shows name, rank and unit to confirm it is the right person. If the number is not registered, the person first signs in to the app, or is added under Users.
2. Set an initial password and tell it to the person in a safe way.
3. Choose the permissions.

At the first sign-in the new administrator must choose a password of their own.

**Later changes** (each needs its own permission): change permissions, set a new password, deactivate and activate, remove. They work at once: the server reads status and permissions again for every request. Setting a password, deactivating and removing also end the person's sessions.

Removing an administrator takes only the role away. The person remains a user of the app. If the person is appointed again later, the administrator ID is the same, so the activity log stays readable.

## Permissions

There are no fixed roles. Each Sub-Admin has an individual set of permissions. The Supreme Admin has all of them, always.

| Permission | Name in the portal | Also needs |
|---|---|---|
| `users.view` | View users | |
| `users.create` | Add users | `users.view` |
| `users.edit` | Edit users | `users.view` |
| `users.status` | Activate and deactivate users | `users.view` |
| `users.remove` | Remove users | `users.view` |
| `users.export` | Export users | `users.view` |
| `stats.view` | View statistics | |
| `stats.export` | Export statistics | `stats.view` |
| `records.view` | View records | |
| `records.export` | Export records | `records.view` |
| `admins.view` | View administrators | |
| `admins.create` | Create administrators | `admins.view` |
| `admins.status` | Activate and deactivate administrators | `admins.view` |
| `admins.remove` | Remove administrators | `admins.view` |
| `admins.password` | Set administrator passwords | `admins.view` |
| `admins.permissions` | Change permissions | `admins.view` |
| `admins.grant_manage` | Let others manage administrators | `admins.permissions` |
| `admins.grant_permissions` | Let others change permissions | `admins.permissions` |
| `audit.view` | View the activity log | |
| `audit.export` | Export the activity log | `audit.view` |
| `settings.manage` | Manage settings | |

### Who may give what to whom

1. Creating administrators and changing permissions are two separate permissions.
2. Nobody can give or take a permission they do not hold themselves.
3. `admins.create`, `admins.status`, `admins.remove` and `admins.password` can only be given or taken by someone who also holds `admins.grant_manage`. `admins.permissions` can only be given or taken by someone who also holds `admins.grant_permissions`.
4. Only the Supreme Admin can give or take `admins.grant_manage` and `admins.grant_permissions`.
5. Nobody can change their own permissions, status or role.
6. Nobody can change or remove the Supreme Admin.
7. A Sub-Admin can only manage administrators who hold no permission that the Sub-Admin lacks.

Example: a Sub-Admin with `users.view`, `users.status`, `admins.view` and `admins.create` can appoint new administrators, but can give them only `users.view`, `users.status` and `admins.view`. To pass on `admins.create` as well, `admins.grant_manage` is needed, which only the Supreme Admin can give.

### Where this is enforced

All of it is checked on the server, in two places:

- `backend-node/src/admin/permissions.js` holds the one list of permissions and the rules above.
- `backend-node/src/adminApi.js` declares every route together with the permission it needs. A route without such a rule stops the server from starting.

The portal draws its switches from that list (`GET /api/admin/permissions`) and hides what an administrator cannot use. This is only for convenience: whoever sends a request directly meets the same checks. A refused attempt is written to the activity log.

### Adding a permission

1. Add it to `GROUPS` in `permissions.js` with `label` and `description`, and with `needs` and `grant` where they apply.
2. Use its id in the `route(...)` line of the new function in `adminApi.js`.
3. Add it to the table above and run `node tests/permissions.test.js` and `node tests/admin-portal.test.js`.

The portal shows the new switch without any change.

## Users

| Status | Meaning |
|---|---|
| Active | Can sign in to the app |
| Deactivated | Cannot sign in; running sessions ended at once |
| Removed | Cannot be used any more and is hidden from the list unless "Removed" is selected; the mobile number is free for a new registration |

Removing keeps the entry in the database, because the activity log refers to it.

**Accounts without a number.** Accounts from version 1 were registered by e-mail address and have no mobile number. Choose "Without a number" in the list, open the account and enter it. Or let the person register again in the app: surveys and reports were never linked to accounts, so nothing is lost.

**A new mobile number** must be confirmed with a one-time password at the next sign-in. Running sessions of that user end.

**Accounts of administrators** are protected. They cannot be deactivated or removed as users until the administrator role is taken away, and only the Supreme Admin can change their details.

The portal shows the day of a user's last sign-in, not the time. An exact time could be compared with the moment an anonymous mental-health response arrived.

## Statistics, records and exports

- **Statistics** come from the Java engine that also serves the app. The portal calculates nothing itself. Small groups stay hidden as in the app: 5 responses for mental health, 3 for inadvertent firing.
- **Surveys and reports** show the road and firing records with photos. Mental-health responses are never shown, to nobody, also not to the Supreme Admin. Only group statistics exist for them.
- **Exports** are Excel or CSV files, statistics also JSON. An Excel file holds at most 50,000 rows; CSV has no limit. The current filters apply. Every export is written to the activity log before the file is sent.

## Activity log

The log records what administrators do: signing in and out, refused and locked sign-ins, viewing users, records and statistics, every change to users, administrators, permissions and settings, every export, and attempts without permission.

| Field | Content |
|---|---|
| `id`, `seq` | Unique ID, and a number without gaps |
| `at` | Time (UTC) |
| `actor` | Administrator ID, user ID, mobile number, name and role |
| `action` | For example `user.deactivate` or `admin.permissions` |
| `target` | Type, ID and name of what was acted on |
| `outcome` | `success`, `denied` or `failed` |
| `meta` | Details, such as the old and the new value |
| `ip`, `userAgent` | Address and browser of the request |

Opening the same page again within ten minutes is recorded once. Passwords, codes, tokens and cookies are never recorded.

**Protection.** There is no function that changes or deletes an entry. Each entry is sealed with a key and chained to the one before. The key is `AUDIT_SECRET` in `.env`, so someone who only reaches the database cannot forge entries. "Check the log" in the portal goes through the whole chain and names the first entry that was changed, removed or inserted.

**No change without an entry.** A change and its log entry are saved in one database operation. If the server stops right after it, the entry is moved to the log at the next start. Exports and views write their entry first; if that fails, nothing is shown.

**Limits to know about**

- Keep `AUDIT_SECRET` with the backups. With another key, older entries can no longer be checked; the portal then reports how many that concerns.
- Someone who can replace the whole database with an older copy can also bring back an older, intact log. To be able to prove this, export the log regularly and keep the files elsewhere: they contain each entry's number and seal.
- In some setups the recorded address is not the administrator's computer: behind another proxy, through an SSH tunnel, and with Docker Desktop on Windows, it is the address of that gateway.

## Settings

| Setting | Meaning |
|---|---|
| New people can register themselves in the app | Off: only administrators can add users |
| How often phones and the portal look for new data | 5 minutes to 4 hours, at first 15 minutes |

The page also shows the state of the server: version, database, statistics engine, SMSC, limits for one-time passwords and length of sessions. Those can only be changed on the server (`docs/CONFIGURATION.md`).
