# Vayu Kavach server: installation guide

This guide installs the Vayu Kavach server on one machine inside your network. It runs as Docker containers and needs no internet access. Phones with the Vayu Kavach app connect to it over the local network. Administrators use **vayuKavachAdmin**, a web portal on the same server.

Version 2 is already in use, or you are coming from version 1? Continue with "Upgrading" (section 7).

## What is in the bundle

| File | Purpose |
| --- | --- |
| `images.tar` | The four Docker images: `vayu-api` (the server), `vayu-admin` (the portal), `mongo` (database), `nginx` (HTTPS) |
| `docker-compose.yml` | Starts the server, the portal and the database |
| `docker-compose.https.yml` | Adds HTTPS |
| `.env.example` | Settings template |
| `scripts/` | `generate-env` (settings), `backup`, `restore`; `.sh` for Linux, `.ps1` for Windows |
| `docker/` | Database setup and web server settings |
| `certs/` | Where the HTTPS certificate goes |
| `docs/` | Further documents, among them `ADMIN-PORTAL.md` and `CONFIGURATION.md` |

You also need:

- the app, version 2.0.0 or later, for the phones,
- the mobile number of the person who will be the **Supreme Admin**,
- address and access data of the **IAF SMSC**, which sends the one-time passwords. Without them nobody can sign in.

## 1. Host requirements

| Item | Minimum |
| --- | --- |
| Operating system | Linux (Ubuntu 22.04 or later, RHEL 9 or later), recommended. Or Windows 10/11 with Docker Desktop. |
| Processor | 2 cores, 64-bit Intel or AMD (x86-64). ARM machines need a separately built bundle. |
| Memory | 4 GB |
| Free disk | 20 GB |
| Software | Docker Engine 24 or later with Docker Compose 2.24 or later (`docker compose version`) |
| Network, incoming | Phones: port 4000, or 443 with HTTPS. Administrators: port 8443 with HTTPS. |
| Network, outgoing | The address of the SMSC |

- Give the host a fixed IP address or name: phones store the server address, and it must not change.
- Keep its clock right. Sessions and the activity log use it.
- On Windows, Docker Desktop shows the server the same address for every phone. The limits per network address then count all users together, and the activity log shows this address for every administrator. Linux does not have this problem.

## 2. Install

Run these commands in the unzipped `vayu-kavach-<version>` folder. On Linux, prefix `docker` commands with `sudo` if your user is not in the `docker` group. On Windows, start the scripts with `powershell -ExecutionPolicy Bypass -File scripts\<name>.ps1`.

1. Check that the file arrived intact (optional). Compare with the value in `vayu-kavach-<version>.zip.sha256`:
   - Linux: `sha256sum vayu-kavach-<version>.zip`
   - Windows: `Get-FileHash vayu-kavach-<version>.zip`
2. Load the images (takes a minute or two):
   ```
   docker load -i images.tar
   ```
3. Create the settings file with random secrets. Use the Supreme Admin's mobile number:
   - Linux: `sh scripts/generate-env.sh --supreme-admin 9876543210`
   - Windows: `powershell -ExecutionPolicy Bypass -File scripts\generate-env.ps1 -SupremeAdmin 9876543210`

   It prints the **access key** for the phones. You can show it again later with `grep ^API_KEY .env` (Linux) or `Select-String ^API_KEY .env` (Windows). Keep `.env` private: it holds every password.
4. Enter the SMSC's data in `.env`: `SMSC_ENDPOINT`, `SMSC_API_KEY` and, if the SMSC needs them, `SMSC_SENDER_ID` and `SMSC_TEMPLATE_ID`. The interface is described in `docs/AUTHENTICATION.md`.
5. Set up HTTPS (section 3). It can also be added later.
6. Start:
   ```
   docker compose up -d
   ```
   This starts the database, prepares it, and then starts the server and the portal.
7. Check that it is running:
   ```
   docker compose ps
   ```
   `mongo`, `api` and `portal` must show `healthy`. Then open `http://<host>:4000/api/health` in a browser on the network (with HTTPS: `https://<host>/api/health`). It must show `"ok":true`.
8. If phones cannot reach the server, open the port in the host's firewall, for example on Ubuntu: `sudo ufw allow 4000/tcp`.

The containers restart automatically after a reboot or a crash.

**Test mode.** A bundle with `testing` in its name can run without an SMSC: `generate-env` with `--testing` (Windows: `-Testing`) makes every one-time password `123456`. Never use such a server for real data. A normal bundle cannot be switched to test mode.

## 3. HTTPS

Without HTTPS, traffic between phones and the server is not encrypted, and the portal can be opened only on the server itself. Use HTTPS whenever the network is shared.

1. Get a certificate for the host's name or IP address from your certificate authority.
2. Save the certificate, with any intermediate certificates appended, as `certs/server.crt` and its private key as `certs/server.key`. On Linux, let nobody else read the key: `chmod 600 certs/server.key`.
3. Add these two lines to `.env`:
   ```
   COMPOSE_PATH_SEPARATOR=:
   COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml
   ```
4. Run `docker compose up -d`. Every later `docker compose` command and the scripts now use both files by themselves.

| | Address |
| --- | --- |
| Phones | `https://<host>` (port 443) |
| Portal | `https://<host>:8443` |

Ports 4000 and 8080 are closed then. In the firewall, allow port 8443 only for the computers of administrators. Other port numbers: `HTTPS_PORT` and `ADMIN_HTTPS_PORT` in `.env`.

**Which certificate works on the phones?** Android apps trust only the public certificate authorities that come with Android. A certificate authority of your own is trusted only if its certificate is built into the app; installing it on the phones is not enough. Send the authority's certificate (the public part, never a key) to the developers. They build the app with it (`README.md`, "Build the release APK").

**Renewing the certificate:** replace the two files and run `docker compose restart proxy`.

## 4. First sign-in

**Supreme Admin**

1. On the server:
   ```
   docker compose exec api npm run supreme-admin
   ```
   This shows a temporary password, once.
2. Open the portal: `https://<host>:8443`, or `http://localhost:8080` on the server itself if there is no HTTPS.
3. Sign in with the mobile number, the one-time password from the SMS and the temporary password. The portal then asks for a password of your own.

Sub-Admins are created in the portal under Administrators. What they may do is chosen for each one. See `docs/ADMIN-PORTAL.md`.

**Phones**

1. Install the app.
2. On the sign-in page tap **Server**, and enter the server's address and the access key.
3. Enter the mobile number and the one-time password. Whoever signs in for the first time enters name, rank, service number, unit and command.

If people should not be able to register themselves, switch this off in the portal under Settings and add them under Users.

## 5. Everyday operation

| Task | Command |
| --- | --- |
| Status | `docker compose ps` |
| Logs (last 100 lines, then follow) | `docker compose logs --tail 100 -f api` |
| Stop | `docker compose down` |
| Start, or apply a change in `.env` | `docker compose up -d` |
| Restart the server | `docker compose restart api` |
| Supreme Admin forgot the password | `docker compose exec api npm run supreme-admin` |
| Another person becomes Supreme Admin | Change `SUPREME_ADMIN_MOBILE_NUMBER` in `.env`, run `docker compose up -d`, then `docker compose exec api npm run supreme-admin -- --transfer` |

Users, Sub-Admins and their passwords are managed in the portal.

> **Never run `docker compose down -v`.** The `-v` flag deletes the volumes, which hold every survey, report, account and photo.

## 6. Backups

Back up daily, and copy the `backups` folder to a different machine or disk.

- Linux: `sh scripts/backup.sh`
- Windows: `powershell -ExecutionPolicy Bypass -File scripts\backup.ps1`

Each run writes `backups/<date-time>/` with two files: `vayu-db.archive.gz` (database) and `api-data.tar.gz` (photos). The server keeps running during a backup.

**Keep a copy of `.env` too,** in a safe place apart from the backups. Without its `AUDIT_SECRET`, a restored activity log can no longer be checked.

To back up automatically every night at 01:30 on Linux, add this line with `sudo crontab -e` (change the path):
```
30 1 * * * cd /opt/vayu-kavach && sh scripts/backup.sh >> backups/backup.log 2>&1
```

**Restore** replaces all current data with a backup: records, photos, accounts, administrators, settings and activity log. The present data is backed up first. Afterwards everyone signs in again, and phones download the data again.
- Linux: `sh scripts/restore.sh backups/<date-time>`
- Windows: `powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 backups\<date-time>`

## 7. Upgrading

### From version 1 to version 2

Version 2 replaces e-mail address and password with mobile number and one-time password. All surveys, reports, photos and accounts are kept. What changes for people:

- Everyone signs in again, with the mobile number. The old app cannot sign in any more and asks for an update. Records waiting on a phone stay there and are sent after the first sign-in with the new app.
- Accounts from version 1 have no mobile number yet. Either enter it in the portal (Users > Without a number), or let people register again in the app.
- Administrators of version 1 are ordinary users. Appoint Sub-Admins in the portal.

So have the new app, the SMSC data and the Supreme Admin's number ready before you start.

1. Make a backup (section 6).
2. Unzip the new bundle into a new folder, and run `docker load -i images.tar` there.
3. Copy everything else from the new folder over the **existing** installation folder: `docker-compose.yml`, `docker-compose.https.yml`, `.env.example`, `docker/`, `scripts/`, `docs/`, `INSTALL.md`. Keep your `.env`, `backups` and `certs`.
4. Add the new settings to `.env`. Present values are kept:
   - Linux: `sh scripts/generate-env.sh --update --supreme-admin 9876543210`
   - Windows: `powershell -ExecutionPolicy Bypass -File scripts\generate-env.ps1 -Update -SupremeAdmin 9876543210`
5. Enter the SMSC's data in `.env` (section 2, step 4).
6. If you use HTTPS, add the two `COMPOSE_` lines (section 3, step 3). The `-f` options are no longer needed.
7. Run `docker compose up -d`. The database is brought up to date first; this takes seconds. `docker compose logs migrate` shows what was done.
8. Set up the Supreme Admin (section 4), and install the new app on the phones over the old one.

### Later versions

Steps 1 to 4 and 7, without the option for the Supreme Admin.

### Going back

To an earlier version 2: copy its files back, set the old `VAYU_VERSION` in `.env`, run `docker compose up -d`. If the server then reports that the database was changed by a newer version, restore the backup.

To version 1:

1. Stop the server and undo the changes to the database:
   ```
   docker compose stop api portal
   docker compose run --rm migrate npm run migrate -- --down 002
   ```
2. Copy the files of version 1 back. In `.env`, set `VAYU_VERSION=1.0.0` and delete the two `COMPOSE_` lines.
3. Run `docker compose up -d --remove-orphans`.

Records received in the meantime are kept, and the old e-mail addresses and passwords work again. Accounts created with version 2 are set aside and come back with the next upgrade.

## 8. Changing passwords and keys

| Setting in `.env` | How to change it |
| --- | --- |
| `API_KEY` | Edit `.env`, run `docker compose up -d`, then enter the new key on every phone |
| `JWT_SECRET` | Edit `.env`, run `docker compose up -d`. Every app user must sign in again |
| `SMSC_API_KEY` | Edit `.env`, run `docker compose up -d` |
| `AUDIT_SECRET` | Do not change it. Older entries of the activity log could no longer be checked |
| `MONGO_APP_PASSWORD` | Set when the database is first created; editing `.env` alone breaks the connection. Run the command below with the new password, then edit `.env` and run `docker compose up -d` |
| `MONGO_ROOT_PASSWORD` | Also fixed at first start. Change it with `db.changeUserPassword('root', '<new>')` in the same way, then edit `.env` |

Change the database app password (replace `NEWPASSWORD`):
```
docker compose exec mongo sh -c 'mongosh --quiet -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --eval "db.getSiblingDB(\"vayu\").changeUserPassword(\"vayu_app\", \"NEWPASSWORD\")"'
```

All other settings are explained in `docs/CONFIGURATION.md`.

## 9. Troubleshooting

| Problem | Check |
| --- | --- |
| `docker compose up` says a variable is not set | `.env` is missing or from an older version: run `generate-env`, with `--update` (Windows: `-Update`) if it exists already |
| `api` does not start, `migrate` failed | `docker compose logs migrate` shows the reason |
| `api` keeps restarting | `docker compose logs api`. "Authentication failed" means `MONGO_APP_PASSWORD` in `.env` differs from the one the database was created with (section 8). "The settings have a problem" lists wrong values in `.env` |
| Health page does not open from a phone | The host firewall blocks the port, or the phone is on another network |
| App: "This server needs an access key" | The key on the phone differs from `API_KEY` in `.env` |
| App: "The server cannot send SMS codes yet" | `SMSC_ENDPOINT` or `SMSC_API_KEY` is missing in `.env` |
| App: "The SMS could not be sent" | The SMSC is not reachable or refuses: `docker compose logs api`, or the portal's Settings page |
| App does not connect over HTTPS, but a browser does | The certificate's authority is not built into the app (section 3) |
| "Too many requests", although few people use it | All phones share one address, for example behind a gateway or with Docker Desktop: raise `OTP_MAX_PER_IP_PER_MINUTE` and `OTP_MAX_PER_IP_PER_HOUR` |
| Supreme Admin cannot sign in | The number must be the one in `SUPREME_ADMIN_MOBILE_NUMBER`. `docker compose logs api` shows the last four digits of the number in use |
| Portal does not open from another computer | Without HTTPS it is available on the server only (section 3) |
| Disk filling up | Check `backups/` and old images (`docker image ls`); remove old versions with `docker image rm vayu-api:<old version> vayu-admin:<old version>` |

## Reference

| Item | Value |
| --- | --- |
| Containers | `vayu-kavach-mongo-1`, `vayu-kavach-api-1`, `vayu-kavach-portal-1`, and `vayu-kavach-proxy-1` with HTTPS. `vayu-kavach-migrate-1` ends after each start (`Exited (0)`) |
| Volumes | `vayu-kavach_mongo-data` (database), `vayu-kavach_api-data` (photos), `vayu-kavach_mongo-config` |
| Ports | 4000 (phones) and 8080 (portal, on the server only); with HTTPS 443 and 8443 instead. The database and the admin API (4001) are never opened |
| Database | MongoDB 7, database `vayu`, application user `vayu_app` (read/write on `vayu` only) |
