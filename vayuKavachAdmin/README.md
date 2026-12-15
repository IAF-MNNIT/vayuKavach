# vayuKavachAdmin

The web portal for administrators of Vayu Kavach. How it is used is described in `../docs/ADMIN-PORTAL.md`, its API in `../docs/API.md`. This page is for developers.

It uses React and plain CSS, built with Vite. There are no other libraries: router, charts and icons are part of the source.

## Working on it

1. Start the server in test mode (`../README.md`, "Running without Docker"). Its admin API listens on `http://127.0.0.1:4001`.
2. Start the portal:
   ```
   npm ci
   npm run dev
   ```
3. Open `http://127.0.0.1:5173`.

| Command | Effect |
|---|---|
| `npm run dev` | Portal on port 5173, updated while you edit |
| `npm run build` | Finished pages in `dist/` |
| `npm run preview` | Shows the finished pages on port 5174 |

`ADMIN_API` names another admin API, for example `ADMIN_API=http://127.0.0.1:4101 npm run dev`.

In an installation, the Docker image `vayu-admin` (`../docker/portal/Dockerfile`) contains the finished pages and nginx, which passes `/api/admin` on to the server. The pages contain no settings.

## Structure

| Path | Content |
|---|---|
| `src/App.jsx` | Frame, menu, list of pages with the permission each one needs |
| `src/pages/` | One file per area |
| `src/components/` | Building blocks, permission switches, charts, icons |
| `src/lib/api.js` | Requests, CSRF token, downloads |
| `src/lib/session.jsx` | Who is signed in, countdown, signing out in all windows |
| `src/lib/load.js` | Loading and the regular refresh |
| `src/styles.css` | Colours, spacing and type, matching the app |

Three files are shared with the app (`@app` is `../mobile-app/src`): `plain.js` and `display.js` for the wording of findings, `store/authCore.js` for the rules about numbers and personal details. This keeps both consistent.

## Rules to keep

- **The server decides.** `can('…')` only shows or hides things. Every new function needs its access rule in `backend-node/src/adminApi.js`.
- **Permissions come from the server.** Never list them here; the switches are drawn from `GET /permissions`.
- **No figures of its own.** Statistics are shown as the engine delivers them.
- **Nothing in the browser's storage**, and no names or mobile numbers in addresses.
- **No scripts or styles inside `index.html`, and nothing from other websites.** The Content-Security-Policy blocks them. React's `style` property works.

## Testing

`node tests/run-all.js portal` in the repository root builds nothing, so run `npm run build` first. The test opens the portal in Chrome or Edge and goes through every page. `node tests/portal.test.mjs <folder>` also saves pictures of the pages.
