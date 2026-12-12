# Vayu Kavach server: installation guide

This guide installs the Vayu Kavach server on one machine inside your network. The server runs as Docker containers and needs no internet access. Phones running the Vayu Kavach app connect to it over the local network to sync surveys and reports.

## What is in the bundle

| File | Purpose |
| --- | --- |
| `images.tar` | The three Docker images: `vayu-api` (the server), `mongo` (database), `nginx` (optional HTTPS) |
| `docker-compose.yml` | Starts the server and the database |
| `docker-compose.https.yml` | Optional: adds HTTPS in front of the server |
| `.env.example` | Settings template |
| `scripts/` | Create settings (`generate-env`), `backup`, `restore`; `.sh` for Linux, `.ps1` for Windows |
| `docker/` | Database setup script and HTTPS proxy settings |
| `certs/` | Where the HTTPS certificate goes, if used |

## 1. Host requirements

| Item | Minimum |
| --- | --- |
| Operating system | Linux (Ubuntu 22.04 or later, RHEL 9 or later) or Windows 10/11 with Docker Desktop |
| Processor | 2 cores, 64-bit Intel or AMD (x86-64). ARM machines need a separately built bundle. |
| Memory | 4 GB |
| Free disk | 20 GB |
| Software | Docker Engine 24 or later with Docker Compose v2 (`docker compose version` must work) |
| Network | Phones must reach the host on port 4000 (TCP), or 443 if HTTPS is used |

Give the host a fixed IP address: phones store the server address, and it must not change.

## 2. Install

Run these commands in the unzipped `vayu-kavach-<version>` folder. On Linux, prefix `docker` commands with `sudo` if your user is not in the `docker` group.

1. Check the file arrived intact (optional). Compare with the value in `vayu-kavach-<version>.zip.sha256`:
   - Linux: `sha256sum vayu-kavach-<version>.zip`
   - Windows: `Get-FileHash vayu-kavach-<version>.zip`
2. Load the images (takes a minute or two):
   ```
   docker load -i images.tar
   ```
3. Create the settings file with random secrets:
   - Linux: `sh scripts/generate-env.sh`
   - Windows: `powershell -ExecutionPolicy Bypass -File scripts\generate-env.ps1`

   It prints the **access key** for the phones. You can show it again later with `grep API_KEY .env` (Linux) or `Select-String API_KEY .env` (Windows). Keep `.env` private: it holds every password.
4. Start the server:
   ```
   docker compose up -d
   ```
5. Check it is running. Both services must show `healthy` (it can take up to a minute):
   ```
   docker compose ps
   ```
   Then open `http://<host-ip>:4000/api/health` in a browser on the network. It must show `"ok":true`.
6. Open the port in the host firewall if phones cannot reach it, for example on Ubuntu: `sudo ufw allow 4000/tcp`.

The containers restart automatically after a reboot or a crash.

## 3. First administrator and phones

1. On a phone, install the Vayu Kavach app. On the sign-in screen tap **Server**, enter `http://<host-ip>:4000` and the access key, then create an account.
2. Make that account an administrator:
   ```
   docker compose exec api npm run make-admin -- name@example.com
   ```
   The change takes effect within 15 seconds; no restart is needed.
3. Every other phone: same server address and access key, then sign up. Administrators reset forgotten passwords in the app under Settings ▸ Profile ▸ Manage users.

## 4. Everyday operation

| Task | Command |
| --- | --- |
| Status | `docker compose ps` |
| Logs (last 100 lines, then follow) | `docker compose logs --tail 100 -f api` |
| Stop | `docker compose down` |
| Start | `docker compose up -d` |
| Restart the server | `docker compose restart api` |
| Make or remove an admin | `docker compose exec api npm run make-admin -- <email>` (add `--demote` to remove) |

> **Never run `docker compose down -v`.** The `-v` flag deletes the volumes, which hold every survey, report, account and photo.

## 5. Backups

Back up daily, and copy the `backups` folder to a different machine or disk.

- Linux: `sh scripts/backup.sh`
- Windows: `powershell -ExecutionPolicy Bypass -File scripts\backup.ps1`

Each run writes `backups/<date-time>/` with two files: `vayu-db.archive.gz` (database) and `api-data.tar.gz` (photos). The server keeps running during a backup.

To back up automatically every night at 01:30 on Linux, add this line with `sudo crontab -e` (change the path):
```
30 1 * * * cd /opt/vayu-kavach && sh scripts/backup.sh >> backups/backup.log 2>&1
```

**Restore** replaces all current data with a backup. Phones notice and download the data again on their next sync.
- Linux: `sh scripts/restore.sh backups/<date-time>`
- Windows: `powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 backups\<date-time>`

## 6. Upgrading to a new version

1. Make a backup (section 5).
2. Unzip the new bundle into a new folder and run `docker load -i images.tar` from it.
3. In the **existing** installation folder, set `VAYU_VERSION=<new version>` in `.env`. Copy the new `docker-compose.yml`, `docker-compose.https.yml`, `docker/` and `scripts/` over the old ones; keep your `.env` and `backups`.
4. Run `docker compose up -d`. Data and accounts are kept.

To go back, set the old `VAYU_VERSION` in `.env` and run `docker compose up -d` again.

## 7. HTTPS (optional)

Without HTTPS, traffic between phones and the server is not encrypted. Use HTTPS when the network is shared.

1. Get a certificate for the host's name or IP address from your certificate authority.
2. Save the certificate (with any intermediate certificates appended) as `certs/server.crt` and its private key as `certs/server.key`.
3. Start with both Compose files:
   ```
   docker compose -f docker-compose.yml -f docker-compose.https.yml up -d
   ```
   Use the same two `-f` options with every later `docker compose` command, including `ps`, `logs`, `down` and `exec`.
4. Phones now use `https://<host-name>` (port 443). Port 4000 is closed. The phones must trust the certificate authority that signed the certificate.

## 8. Changing passwords and keys

| Setting in `.env` | How to change it |
| --- | --- |
| `API_KEY` | Edit `.env`, run `docker compose up -d`, then enter the new key on every phone |
| `JWT_SECRET` | Edit `.env`, run `docker compose up -d`. Every user must sign in again |
| `MONGO_APP_PASSWORD` | Set when the database is first created; editing `.env` alone breaks the connection. Run the command below with the new password, then edit `.env` and run `docker compose up -d` |
| `MONGO_ROOT_PASSWORD` | Also fixed at first start. Change it with `db.changeUserPassword('root', '<new>')` in the same way, then edit `.env` |

Change the database app password (replace `NEWPASSWORD`):
```
docker compose exec mongo sh -c 'mongosh --quiet -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --eval "db.getSiblingDB(\"vayu\").changeUserPassword(\"vayu_app\", \"NEWPASSWORD\")"'
```

## 9. Troubleshooting

| Problem | Check |
| --- | --- |
| `docker compose up` says a variable is not set | `.env` is missing or incomplete: run the generate-env script (step 2.3) |
| `api` keeps restarting | `docker compose logs api`. "Authentication failed" means `MONGO_APP_PASSWORD` in `.env` differs from the one the database was created with (section 8) |
| Health page does not open from a phone | The host firewall blocks port 4000, or the phone is on another network |
| App says "needs a valid access key" | The key on the phone differs from `API_KEY` in `.env` |
| Disk filling up | Check `backups/` and old images (`docker image ls`); remove old versions with `docker image rm vayu-api:<old version>` |

## Reference

| Item | Value |
| --- | --- |
| Containers | `vayu-kavach-api-1`, `vayu-kavach-mongo-1` (and `vayu-kavach-proxy-1` with HTTPS) |
| Volumes | `vayu-kavach_mongo-data` (database), `vayu-kavach_api-data` (photos), `vayu-kavach_mongo-config` |
| Ports | 4000 (API) or 443 (HTTPS). The database port is never opened. |
| Database | MongoDB 7, database `vayu`, application user `vayu_app` (read/write on `vayu` only) |
