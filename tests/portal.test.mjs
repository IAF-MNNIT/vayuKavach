// The vayuKavachAdmin portal in a real browser (headless Chrome or Edge), against a real server on a throwaway database:
// signing in, users, administrators and their permissions, statistics, reports, downloads, activity log, settings, the end
// of a session, keyboard, screen reader names and small screens. It clicks and types like a person, then looks in the
// database whether the right thing happened. The portal is served with the security headers of the deployment.
// usage: node tests/portal.test.mjs [folder for pictures of every page]
// Needs the built portal (in vayuKavachAdmin: npm ci && npm run build), Chrome or Edge, Node 22, and what _server.js needs.
import fs from 'fs';
import path from 'path';
import harness from './_server.js';
import records from './_records.js';
import signin from './_signin.js';
import { DIST, findBrowser, launch, servePortal } from './_browser.mjs';

const { ok, section, start, supreme, suite, sleep, call, SUPREME } = harness, { MAKERS, photo } = records;
const SHOTS = process.argv[2] ? path.resolve(process.argv[2]) : null;
const ROOT_PW = 'Monsoon-River-42', OWN_PW = 'Copper-Lantern-58';
const person = { name: 'Asha Verma', rank: 'Corporal', serviceNo: '912345-K', unit: '25 Wing', command: 'CAC' };
const EVIL = '<img src=x onerror="window.hacked=1">';

suite('Portal tests', async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('The portal is not built. In vayuKavachAdmin: npm ci && npm run build');
  if (!findBrowser()) throw new Error('No Chrome or Edge found. Set BROWSER_PATH.');
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await start({ env: { OTP_MAX_PER_HOUR: '100', OTP_MAX_PER_DAY: '500' } }), db = n => srv.db.collection(n);
  const root = await supreme(srv, ROOT_PW), web = await servePortal(srv.adminPort), browser = await launch(), all = [];
  const open = async () => { const p = await browser.window(); all.push(p); return p; };
  try {
    // ---------- what the portal has to show ----------
    const users = [];
    for (let i = 0; i < 28; i++) users.push((await root.post('/users', { ...person, mobile: '98' + (10000000 + i * 137911), name: `Person ${String.fromCharCode(65 + i % 26)}${i > 25 ? ' Two' : ''}`, serviceNo: `70${100 + i}-A`, unit: `${i % 5 + 1} Wing` })).json);
    const phone = await signin.signIn(srv.base, 'test-key', { mobile: users[0].mobile.slice(3) });
    const push = async r => { const x = await call('POST', srv.base + '/api/v2/sync', { cursor: 0, records: r }, { Authorization: 'Bearer ' + phone.token }); if (x.status !== 200 || x.json.rejected.length) throw new Error(x.text.slice(0, 300)); };
    const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)), ago = h => new Date(Date.now() - h * 3600000).toISOString();
    await push({ surveys: many(14, i => MAKERS.surveys({ timestamp: ago(i * 100), q20: `Riders are fast near the gate ${i}` })), firingSurveys: many(9, () => MAKERS.firingSurveys()), mentalSurveys: many(12, () => MAKERS.mentalSurveys()) });
    await push({ accidents: many(8, i => MAKERS.accidents({ incidentAt: ago(i * 50 + 3), location: i % 2 ? 'Main Gate' : 'Old Bridge', severity: ['Minor', 'Critical'][i % 2] })).concat(MAKERS.accidents({ incidentAt: ago(1), location: EVIL, description: EVIL + ' a long description', photo: photo() })), firingReports: many(4, i => MAKERS.firingReports({ incidentAt: ago(i * 90 + 5) })) });

    // ---------- signing in ----------
    section('signing in');
    const A = await open();
    const signIn = async (p, mobile, password) => { await p.type('Mobile number', mobile); await p.key('Enter'); await p.sees('Enter the code'); await p.type('One-time password', '123456'); await p.sees('Enter your password'); await p.type('Password', password); await p.key('Enter'); };
    await A.goto(web.url + '/users'); await A.sees('Sign in');
    ok(await A.run(() => document.title) === 'Sign in · vayuKavachAdmin' && !await A.has('Dashboard'), 'without a session there is only the sign-in page');
    { const before = A.requests.length; await A.click('Send one-time password'); await A.sees('Enter your mobile number'); await A.type('Mobile number', '12345'); await A.click('Send one-time password'); await A.sees('start with 6, 7, 8 or 9'); ok(A.requests.length === before, 'a wrong number is noticed before anything is sent', A.requests.slice(before)); }
    await A.type('Mobile number', '+91 ' + SUPREME); await A.key('Enter'); await A.sees('Enter the code');
    ok(await A.has('No SMS is sent') && !await A.has('123456'), 'a test server says so, without showing the code');
    await A.type('One-time password', '000000'); await A.until(() => !!document.querySelector('[role=alert]'), 'a message', 5000); ok(await A.run(() => document.querySelector('.code-input').value) === '', 'a wrong code is refused and the field emptied');
    await A.type('One-time password', '12 34 56'); await A.sees('Enter your password');
    await A.type('Password', 'not-the-password-1'); await A.click('Sign in'); await A.sees('tries left'); ok(!await A.has('Everyone registered'), 'a wrong password is refused');
    await A.type('Password', ROOT_PW); await A.click('Sign in'); await A.sees('Everyone registered in the Vayu Kavach app', 20000);
    ok(await A.run(() => location.pathname) === '/users', 'after signing in the page asked for is shown');
    {
      const kept = await A.run(async () => ({ local: localStorage.length, session: sessionStorage.length, cookie: document.cookie, dbs: (await indexedDB.databases()).length, caches: (await caches.keys()).length }));
      ok(JSON.stringify(kept) === JSON.stringify({ local: 0, session: 0, cookie: '', dbs: 0, caches: 0 }), 'the browser keeps nothing about the session that a script could read', kept);
      const urls = A.requests.map(r => r.url).join('\n'); ok(!urls.includes(ROOT_PW) && !urls.includes(SUPREME) && !/123456/.test(urls), 'no number, code or password in an address');
      ok(A.requests.every(r => r.url.startsWith(web.url + '/')), 'nothing is loaded from anywhere else', A.requests.find(r => !r.url.startsWith(web.url + '/')));
    }

    // ---------- users ----------
    section('users');
    const inDb = id => db('users').findOne({ id });
    await A.sees('1–25 of 29 users'); ok(await A.count('tbody tr') === 25, 'the list in pages'); await A.click('Next'); await A.sees('26–29 of 29 users'); ok(await A.count('tbody tr') === 4, 'the second page');
    await A.type('Search users', '70103'); await A.sees('1–1 of 1 user'); ok(await A.has('Person D'), 'search by service number, back on the first page'); await A.type('Search users', ''); await A.sees('of 29 users');
    await A.click('Add user'); await A.sees('The person can sign in'); await A.submit();
    await A.until(() => document.querySelectorAll('dialog [aria-invalid=true]').length === 6, 'six fields marked', 5000); ok(true, 'an empty form names every missing field');
    for (const [l, v] of [['Mobile number', '9700000001'], ['Name', 'Kiran Rao'], ['Rank', 'Sergeant'], ['Service number', 'NEW-1'], ['Unit', '9 Wing']]) await A.type(l, v);
    await A.choose('Command', 'WAC'); await A.submit(); await A.sees('Personal details'); const U = await db('users').findOne({ mobile: '+919700000001' });
    ok(U && U.name === 'Kiran Rao' && U.command === 'WAC' && U.registeredVia === 'admin' && await A.run(() => location.pathname) === '/users/' + U.id, 'a new user is stored and shown', U);
    ok(await A.run(() => document.title) === 'User · vayuKavachAdmin', 'the browser history does not name the person');
    await A.click('Edit'); await A.type('Unit', '10 Wing'); await A.key('Enter'); await A.gone('Service number\n912345'); await A.sees('Saved'); ok((await inDb(U.id)).unit === '10 Wing', 'a change is stored');
    await A.click('Deactivate'); await A.sees('signed out at once'); ok(await A.run(() => document.activeElement.tagName) === 'TEXTAREA', 'a dialog starts in its first field'); await A.key('Escape'); await A.gone('signed out at once'); ok((await inDb(U.id)).status === 'active', 'Escape closes a question and nothing happens');
    ok(await A.run(() => document.activeElement && document.activeElement.innerText.trim()) === 'Deactivate', 'and the keyboard is back where it was');
    await A.click('Deactivate'); await A.type('Reason (optional)', 'Posted out'); await A.submit(); await A.sees('The account is deactivated'); { const x = await inDb(U.id); ok(x.status === 'inactive' && x.statusReason === 'Posted out' && await A.has('Posted out'), 'deactivated, with the reason', x); }
    await A.click('Activate'); await A.submit(); await A.sees('The account is active'); ok((await inDb(U.id)).status === 'active', 'and activated again');
    await A.click('Remove'); await A.sees('This cannot be undone here'); await A.click('Remove this user'); await A.sees('The user was removed'); { const x = await inDb(U.id); ok(x.status === 'removed' && !x.mobile && await A.has('Former number') && !await A.count('.choices'), 'removed: kept as a record, without its number', x); }

    // ---------- administrators ----------
    section('administrators and permissions');
    await A.click('Administrators'); await A.sees('Who can use this portal'); await A.click('Create administrator'); await A.sees('1. The person');
    await A.type('Mobile number', '9611111111'); await A.click('Find'); await A.until(() => !!document.querySelector('[role=alert]'), 'a message', 5000); ok(!await A.has('2. Initial password'), 'somebody who is not registered cannot become an administrator');
    const S = users[3]; await A.type('Mobile number', S.mobile.slice(3)); await A.click('Find'); await A.sees('2. Initial password'); ok(await A.has('Person D'), 'the person is found by number');
    ok(await A.run(() => [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Create administrator').disabled), 'not without a password');
    await A.click('Make one'); const first = await A.until(() => { const c = document.querySelector('.made-password code'); return c && c.innerText; }, 'a password', 5000); ok(/^[A-Za-z0-9]{4}(-[A-Za-z0-9]{4}){3}$/.test(first), 'a password is suggested', first.length);
    {
      const server = (await root.get('/permissions')).json.groups.flatMap(g => g.permissions.map(p => p.label)), shown = await A.run(() => [...document.querySelectorAll('.switch-label')].map(x => x.innerText.trim()));
      ok(JSON.stringify(server) === JSON.stringify(shown), 'the switches are the permissions of the server, in its order', shown);
    }
    await A.flip('Edit users'); ok(await A.isOn('Edit users') === true && await A.isOn('View users') === true && await A.has('Also switched on: View users'), 'a permission brings what it needs');
    await A.flip('View users'); ok(await A.isOn('Edit users') === false && await A.has('Also switched off: Edit users'), 'and goes with it'); await A.flip('Edit users');
    await A.click('Create administrator'); await A.sees('is now an administrator'); let adm = await db('admins').findOne({ userId: S.id });
    ok(adm && adm.role === 'sub' && adm.permissions.join() === 'users.view,users.edit' && adm.mustChangePassword === true && !JSON.stringify(adm).includes(first), 'the administrator is stored with exactly these permissions', adm && adm.permissions);
    const menu = p => p.run(() => [...document.querySelectorAll('.side nav a')].map(a => a.innerText.trim()));

    const B = await open(); await B.goto(web.url + '/'); await signIn(B, S.mobile.slice(3), first); await B.sees('Choose your own password');
    ok(!(await B.count('.side')), 'with the assigned password nothing else can be opened'); { const r = await B.run(async () => (await fetch('/api/admin/users')).status); ok(r === 403, 'not by a direct request either', r); }
    await B.type('New password', 'short'); await B.type('New password again', 'short'); await B.key('Enter'); await B.sees('at least 12 characters'); await B.type('New password', OWN_PW); await B.type('New password again', OWN_PW); await B.key('Enter'); await B.sees('Dashboard', 15000);
    ok((await menu(B)).join() === 'Dashboard,Users', 'the menu shows what the permissions allow', await menu(B)); await B.until(() => document.querySelectorAll('.stat').length > 0, 'figures', 8000); ok(await B.count('.stat') === 3 && !await B.has('Latest activity') && !await B.has('Administrators'), 'so does the dashboard');
    for (const p of ['/admins', '/admins/new', '/statistics/road', '/records/accidents', '/activity', '/settings']) { await B.goto(web.url + p); ok(await B.has('No permission'), 'an address typed in by hand helps nobody: ' + p); }
    for (const [m, p, body] of [['GET', '/admins'], ['GET', '/audit'], ['GET', '/stats/road'], ['POST', '/users', person], ['DELETE', '/users/' + users[5].id, {}], ['PUT', `/admins/${adm.id}/permissions`, { permissions: ['settings.manage'] }], ['PATCH', '/settings', { selfRegistration: false }]]) {
      const r = await B.run(async (m, p, body) => { const t = (await (await fetch('/api/admin/auth/session')).json()).csrfToken; return (await fetch('/api/admin' + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': t }, body: body ? JSON.stringify(body) : undefined })).status; }, m, p, body || null);
      ok(r === 403, `requests past the pages are refused: ${m} ${p.replace(/(ADM|USR)-[\w-]+/, ':id')}`, r);
    }
    await B.goto(web.url + '/users/' + users[6].id); await B.sees('Personal details'); ok(await B.has('Edit') && !await B.has('Access to the app'), 'a user page offers what may be done, no more');

    await A.goto(web.url + '/admins/' + adm.id); await A.sees('Access to this portal'); await A.sees('View the activity log'); await A.flip('View the activity log'); await A.flip('View administrators'); await A.flip('Change permissions'); await A.sees('Not saved yet');
    ok((await db('admins').findOne({ id: adm.id })).permissions.length === 2, 'nothing changes before it is saved'); await A.click('Save permissions'); await A.sees('Permissions saved'); adm = await db('admins').findOne({ id: adm.id });
    ok(adm.permissions.slice().sort().join() === 'admins.permissions,admins.view,audit.view,users.edit,users.view', 'the new permissions are stored', adm.permissions);
    await B.goto(web.url + '/'); await B.sees('Latest activity'); ok((await menu(B)).join() === 'Dashboard,Users,Administrators,Activity log', 'and count at once', await menu(B));
    await B.goto(web.url + '/admins/' + adm.id); await B.sees('This is your own account'); await B.sees('View users'); ok(await B.run(() => [...document.querySelectorAll('.switch input')].every(i => i.disabled)) && !await B.count('.choices'), 'nobody can change their own permissions');
    await B.goto(web.url + '/admins/' + root.me.id); await B.sees('The Supreme Admin holds every permission'); await B.sees('View users'); ok(await B.run(() => [...document.querySelectorAll('.switch input')].every(i => i.disabled && i.checked)) && !await B.count('.choices'), 'nor anything about the Supreme Admin');
    {
      // an administrator with a permission that B lacks, and one with fewer: only the second can be changed, within B's own permissions
      const more = (await root.post('/admins', { mobile: users[7].mobile, password: first, permissions: ['stats.view'] })).json, less = (await root.post('/admins', { mobile: users[8].mobile, password: first, permissions: ['users.view'] })).json;
      await B.goto(web.url + '/admins/' + more.id); await B.sees('permissions that you do not have'); await B.sees('View users'); ok(await B.run(() => [...document.querySelectorAll('.switch input')].every(i => i.disabled)), 'an administrator with more rights cannot be changed');
      await B.goto(web.url + '/admins/' + less.id); await B.sees('Changes apply as soon as they are saved'); await B.sees('View statistics');
      const free = await B.run(() => [...document.querySelectorAll('.switch')].filter(s => !s.querySelector('input').disabled).map(s => s.querySelector('.switch-label').innerText.trim()));
      ok(free.join() === 'View users,Edit users,View administrators,View the activity log', 'only own permissions can be passed on, and not the one to change permissions', free);
    }
    await A.click('Deactivate'); await A.submit(); await A.sees('The administrator is deactivated'); await B.click('Users'); await B.sees('Your session has ended'); ok(!await B.count('.side'), 'a deactivated administrator is out at once');
    await A.click('Activate'); await A.submit(); await A.sees('The administrator is active'); await A.click('Set password'); await A.sees('New password for'); await A.type('Initial password', 'Assigned-Again-31'); await A.submit(); await A.sees('The new password is set'); ok((await db('admins').findOne({ id: adm.id })).mustChangePassword === true, 'a forgotten password is replaced');
    await A.click('Remove'); await A.click('Remove this administrator'); await A.sees('The administrator was removed'); await A.sees('Who can use this portal'); { const x = await db('admins').findOne({ id: adm.id }); ok(x.status === 'removed' && !x.passwordHash && !(x.permissions || []).length && (await inDb(S.id)).status === 'active', 'a removed administrator stays a user of the app', x); }

    // ---------- statistics ----------
    section('statistics');
    for (const [module, parts, n] of [['road', ['Survey', 'Accident reports'], 14], ['mental', ['Survey'], 10], ['firing', ['Survey', 'Incident reports'], 9]]) {
      await A.goto(web.url + '/statistics/' + module); await A.sees('Survey responses', 20000); const tile = await A.run(() => document.querySelector('.stat-value').innerText);
      ok(tile === String(n), `${module}: the number of responses is the engine's`, tile);
      for (const part of parts) { await A.click(part); await A.until(() => document.querySelectorAll('.bar-row, .column').length > 5, 'charts', 10000); ok(true, `${module}: ${part}`); }
      ok(!await A.has('Riders are fast near the gate') && !/Riders are fast near the gate/.test(await A.run(async m => (await fetch('/api/admin/stats/' + m)).text(), module)), `${module}: no quoted comments`);
    }
    await A.goto(web.url + '/statistics/mental'); await A.sees('there are no filters'); ok(!await A.count('select'), 'mental health has no filters');
    await A.goto(web.url + '/statistics/road'); await A.sees('Survey responses'); await A.click('Survey'); await A.sees('Who responded'); await A.choose('Period', '30'); await A.sees('8 responses'); ok(true, 'the period filter works'); await A.click('Clear filters'); await A.sees('14 responses');
    { const k = '.chart-tools button[aria-pressed]'; await A.press(k); ok(await A.count('table.data') === 1, 'every chart can be read as a table'); await A.press(k); }
    { const tip = await A.run(async () => { const b = document.querySelector('.charts [tabindex="0"]'); b.focus(); await new Promise(r => setTimeout(r, 200)); const t = document.querySelector('[role=tooltip], .tip'); return t ? t.innerText : null; }); ok(!!tip, 'the exact figures show at the keyboard too', tip); }

    // ---------- reports ----------
    section('surveys and reports');
    await A.click('Surveys and reports'); await A.sees('Road accident reports'); await A.click('Road accident reports'); await A.sees('Happened'); ok(await A.count('tbody tr') === 9 && await A.has(EVIL), 'text from a phone is shown as text');
    await A.press('tbody tr button'); await A.until(() => { const i = document.querySelector('.record-photo'); return i && i.complete; }, 'the photo', 8000).catch(() => {}); ok(await A.count('.record-photo') === 1, 'a report with its photo'); ok(!await A.run(() => window.hacked), 'and never run as a program');
    ok(!/SVC123|serviceId/.test(await A.run(async () => (await fetch('/api/admin/records/firingReports')).text())), 'service numbers of reporters are not sent'); await A.key('Escape'); await A.until(() => !document.querySelector('dialog[open]'), 'the dialog to close', 4000);
    await A.type('Search road accident reports', 'old bridge'); await A.sees('1–4 of 4 reports'); ok(true, 'search in reports');

    // ---------- downloads ----------
    section('downloads');
    const files = [['/users', ['Excel (.xlsx)', 'CSV (.csv)']], ['/statistics/road', ['Excel (.xlsx)', 'CSV (.csv)', 'JSON (.json)']], ['/statistics/mental', ['Excel (.xlsx)']], ['/records/surveys', ['Excel (.xlsx)', 'CSV (.csv)']], ['/activity', ['CSV (.csv)', 'Excel (.xlsx)']]];
    for (const [p, formats] of files) {
      await A.goto(web.url + p); await A.until(() => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === 'Export'), 'the export button', 15000);
      for (const f of formats) {
        const got = await browser.download(async () => { await A.click('Export'); await A.click(f); }), ext = /\((\.\w+)\)/.exec(f)[1];
        const right = ext === '.xlsx' ? got.data.subarray(0, 2).toString() === 'PK' : ext === '.json' ? !!JSON.parse(got.data.toString('utf8')) : got.data.subarray(0, 3).toString('hex') === 'efbbbf' && got.data.toString('utf8').split('\r\n').length > 3;
        ok(/^vayu-kavach-[\w-]+-\d{4}-\d\d-\d\d\.\w+$/.test(got.name) && got.name.endsWith(ext) && right && got.data.length > 300, `${p} as ${ext}`, got.name + ' ' + got.data.length); await A.sees('Saved as ' + got.name);
      }
    }

    // ---------- activity log ----------
    section('activity log');
    await A.goto(web.url + '/activity'); await A.sees('Entries cannot be changed or deleted'); await A.until(() => document.querySelectorAll('.activity li').length === 50, '50 entries', 8000);
    ok(await A.has('+91 98104 13733') && !/\+91\d{10}/.test(await A.run(() => document.body.innerText)), 'numbers are written in the usual way');
    await A.choose('Outcome', 'denied'); await A.sees('Tried something without permission'); ok(await A.has('Person D · Change permissions') && await A.run(() => !/admins\.permissions/.test(document.body.innerText)), 'refused attempts are named in words');
    await A.press('.activity button'); await A.sees('Origin'); ok(await A.has('Address') && await A.has('127.0.0.1'), 'with the details of an entry'); await A.key('Escape'); await A.choose('Outcome', '');
    await A.click('Check the log'); await A.sees('The log is intact.', 15000); ok(true, 'an intact log is confirmed');
    { const e = await db('adminAudit').findOne({ seq: 7 }); await db('adminAudit').updateOne({ seq: 7 }, { $set: { action: 'user.view' } }); await A.click('Check the log'); await A.sees('The log was tampered with', 15000); ok(await A.has('entry 7'), 'and a change behind the server\'s back is found'); await db('adminAudit').updateOne({ seq: 7 }, { $set: { action: e.action } }); }

    // ---------- settings, own account ----------
    section('settings and own account');
    await A.click('Settings'); await A.sees('This is a test server.'); const before = (await root.get('/settings')).json.values; await A.flip('New people can register themselves in the app');
    await A.choose('How often signed-in phones and the portal look for new data by themselves', '1800');
    await A.click('Save settings'); await A.sees('Settings saved'); { const v = (await root.get('/settings')).json.values; ok(before.selfRegistration === true && v.selfRegistration === false && v.pollingIntervalSeconds === 1800, 'settings are stored', v); } await root.req('PATCH', '/settings', before);
    await A.press('.side-me a'); await A.sees('My permissions'); await A.click('Edit'); for (const [l, v] of [['Name', 'Vikram Batra'], ['Rank', 'Air Commodore'], ['Service number', 'S-1'], ['Unit', 'HQ CAC']]) await A.type(l, v); await A.choose('Command', 'CAC'); await A.click('Save'); await A.sees('Saved');
    ok((await inDb(root.me.userId)).name === 'Vikram Batra' && /Vikram Batra/.test(await A.text('.side-me')), 'own details are stored and shown');
    await A.click('Change'); await A.type('Current password', 'wrong-password-12'); await A.type('New password', 'Silver-Harbour-19'); await A.type('New password again', 'Silver-Harbour-19'); await A.click('Change password'); await A.until(() => !!document.querySelector('main [role=alert]'), 'a message', 5000); ok(true, 'the own password can only be changed with the current one');
    await A.type('Current password', ROOT_PW); await A.click('Change password'); await A.sees('Your password is changed'); ok((await root.get('/dashboard')).status === 401, 'and every other sign-in ends'); ok(await A.has('My permissions'), 'this one goes on');

    // ---------- every page, every size ----------
    section('every page: names for screen readers, headings, small screens');
    const pages = [['/', 'Latest activity'], ['/users', 'of 29 users'], ['/users/' + users[4].id, 'Personal details'], ['/admins', 'Sub-Admin'], ['/admins/new', 'The person'], ['/admins/' + root.me.id, 'View users'], ['/statistics/road', 'What the data says'], ['/statistics/mental', 'What the data says'], ['/statistics/firing', 'What the data says'], ['/records/accidents', 'Happened'], ['/records/surveys', 'Answered'], ['/records/mentalSurveys', 'no records at this address'], ['/activity', 'entries'], ['/settings', 'Application'], ['/account', 'My permissions'], ['/nowhere', 'Page not found']];
    for (const [p, text] of pages) {
      await A.size(1440); await A.goto(web.url + p); await A.sees(text, 20000); const no = await A.nameless(); ok(!no.length, `${p}: every control has a name`, no); ok(await A.count('h1') === 1 && / · vayuKavachAdmin$/.test(await A.run(() => document.title)), `${p}: one heading and a title`);
      for (const w of [1440, 1000, 700, 390, 320]) { await A.size(w); await sleep(120); const x = await A.wide(); ok(x.scroll <= 0 && !x.out.length, `${p} fits a window of ${w} pixels`, x); if (SHOTS && [1440, 820, 390].includes(w)) await A.picture(path.join(SHOTS, `${p.replace(/(USR|ADM)-[\w-]+/, 'one').replace(/\W+/g, '-').replace(/^-|-$/g, '') || 'dashboard'}-${w}.png`)); }
    }
    await A.size(390); await A.goto(web.url + '/'); await A.sees('Latest activity'); ok(await A.run(() => getComputedStyle(document.querySelector('.side')).visibility) === 'hidden', 'on a small screen the menu is folded away'); await A.click('Menu'); await sleep(300); if (SHOTS) await A.picture(path.join(SHOTS, 'menu-390.png')); await A.click('Users'); await A.sees('Everyone registered'); await sleep(300); ok(await A.run(() => getComputedStyle(document.querySelector('.side')).visibility) === 'hidden', 'opens with a button and closes after a choice');
    await A.size(1440); await A.goto(web.url + '/users'); await A.sees('of 29 users'); await A.key('Tab'); ok(await A.run(() => document.activeElement.innerText) === 'Skip to the page', 'the keyboard can skip the menu');

    // ---------- the end of a session ----------
    section('the end of a session');
    const mine = { kind: 'admin', adminId: root.me.id }, frame = (p, ms = 15000) => p.until(() => !!document.querySelector('.side'), 'the portal', ms), PW = 'Silver-Harbour-19';
    const C = await A.tab(); all.push(C); await C.goto(web.url + '/admins'); await C.sees('Who can use this portal'); ok(true, 'a second tab is signed in too');
    await A.goto(web.url + '/users/' + users[4].id); await A.sees('Personal details'); await A.click('Sign out'); await A.sees('You are signed out'); await C.sees('You signed out in another window');
    ok(!await C.count('.side') && !await db('sessions').countDocuments(mine), 'signing out counts for all tabs, and on the server');
    await A.run(() => history.back()); await sleep(500); ok(!await A.count('.side') && !await A.has('Person E'), 'the back button shows nothing');
    await signIn(A, SUPREME, PW); await frame(A); await frame(C); ok(true, 'signing in counts for all tabs as well');
    await sleep(1200); // the shortest time between two codes for a number
    { const i = await root.signIn(SUPREME, PW), c = await root.post('/auth/change-password', { current: PW, next: ROOT_PW }); ok(i.status === 200 && c.status === 200, 'the password is changed elsewhere', i.text.slice(0, 120) + c.text.slice(0, 120)); }
    await A.click('Settings'); await A.sees('Your session has ended'); ok(!await A.count('.side'), 'a session ended by the server is noticed with the next click');

    // ---------- without a server ----------
    section('the server is not reachable');
    await signIn(A, SUPREME, ROOT_PW); await frame(A); await A.goto(web.url + '/users'); await A.sees('of 29 users'); const faults = A.problems.length;
    await srv.stop(); await A.click('Refresh'); await A.sees('The server is not running or is just starting'); ok(await A.has('of 29 users') && await A.has('Try again'), 'what is on the page stays, with a message');
    await A.goto(web.url + '/users'); await A.sees('Not connected'); ok(await A.has('Try again'), 'without a server nobody is sent to the sign-in by mistake'); A.problems.splice(faults);

    // the same database with sessions of 15 seconds
    section('a session runs out');
    const short = await start({ dbName: srv.dbName, migrate: false, env: { OTP_MAX_PER_HOUR: '100', OTP_MAX_PER_DAY: '500', ADMIN_SESSION_EXPIRY_SECONDS: '15' } }), web2 = await servePortal(short.adminPort);
    try {
      const D = await open(), one = '/users/' + users[4].id; await D.goto(web2.url + one); await signIn(D, SUPREME, ROOT_PW); await D.sees('Personal details'); await D.sees('Your session ends in');
      ok(/ends in 0:\d\d/.test(await D.text('.ending')), 'there is a warning with the time left', await D.text('.ending')); if (SHOTS) await D.picture(path.join(SHOTS, 'session-ends.png'));
      await D.sees('Your session has ended', 20000); ok(!await D.has('Person E') && !await D.has(users[4].mobile.slice(-5)), 'then the page with personal data closes by itself');
      await signIn(D, SUPREME, ROOT_PW); await D.sees('Personal details', 15000); ok(await D.run(() => location.pathname) === one, 'signing in again leads back to the same page');
    } finally { web2.close(); }

    for (const p of all) ok(!p.problems.length, 'no faults and nothing blocked by the security policy', p.problems.slice(0, 3));
  } finally { await browser.close(); web.close(); }
});
