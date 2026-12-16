// A small driver for a real browser without a window (Chrome, Chromium or Edge) over the DevTools protocol, and a
// web server for the built portal. Used by portal.test.mjs; needs no packages. Env BROWSER_PATH: the browser's program,
// if it is not found by itself.
import { spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- the portal as nginx serves it ----------
// static files, unknown addresses answered with index.html, /api/admin passed on, the security headers of the deployment
export const DIST = path.join(ROOT, 'vayuKavachAdmin', 'dist');
export function securityHeaders() {
  const text = fs.readFileSync(path.join(ROOT, 'docker', 'portal', 'security-headers.conf'), 'utf8');
  return Object.fromEntries([...text.matchAll(/^add_header (\S+) "(.*)" always;/gm)].map(m => [m[1], m[2]]));
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
export async function servePortal(adminPort) {
  const headers = securityHeaders();
  const server = http.createServer((q, r) => {
    const p = new URL(q.url, 'http://x').pathname;
    if (p.startsWith('/api/admin')) {
      const up = http.request({ host: '127.0.0.1', port: adminPort, method: q.method, path: q.url, headers: q.headers }, a => { r.writeHead(a.statusCode, a.headers); a.pipe(r); });
      up.on('error', () => { if (!r.headersSent) r.writeHead(502, { 'Content-Type': 'text/html' }); r.end('<h1>502 Bad Gateway</h1>'); });
      q.pipe(up); return;
    }
    let f = path.join(DIST, path.normalize(decodeURIComponent(p)));
    if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
    r.writeHead(200, { ...headers, 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

// ---------- the browser ----------
const PROGRAMS = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
export const findBrowser = () => [process.env.BROWSER_PATH, ...PROGRAMS].find(p => p && fs.existsSync(p)) || null;

export async function launch(program = findBrowser()) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vayubrowser-')), files = path.join(home, 'downloads'); fs.mkdirSync(files);
  const child = spawn(program, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${home}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--lang=en-IN', ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(home, 'DevToolsActivePort');
  for (let i = 0; i < 200 && !(fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').includes('/devtools')); i++) await sleep(100);
  const [port, address] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${address}`);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('the browser does not answer')); });
  let n = 0; const waiting = new Map(), pages = new Map(), downloads = [];
  const send = (method, params = {}, sessionId) => new Promise((r, j) => { waiting.set(++n, { r, j, method }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) { const w = waiting.get(d.id); waiting.delete(d.id); if (d.error) w.j(new Error(`${w.method}: ${d.error.message}`)); else w.r(d.result); return; }
    if (d.method === 'Browser.downloadWillBegin') downloads.push({ guid: d.params.guid, name: d.params.suggestedFilename, done: false });
    if (d.method === 'Browser.downloadProgress') { const x = downloads.find(y => y.guid === d.params.guid); if (x) x.done = d.params.state === 'completed'; }
    const p = pages.get(d.sessionId); if (p) p.heard(d.method, d.params);
  };
  return {
    // a window with cookies of its own; tab() opens another one that shares them
    async window() {
      const { browserContextId } = await send('Target.createBrowserContext');
      await send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId, downloadPath: files, eventsEnabled: true });
      const tab = async () => {
        const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
        const p = new Page((method, params) => send(method, params, sessionId), tab);
        pages.set(sessionId, p); await p.begin(); return p;
      };
      return tab();
    },
    // the next finished download: { name, data }
    async download(act) {
      const before = downloads.length; await act();
      for (let i = 0; i < 200; i++) { const x = downloads[before]; if (x && x.done) { await sleep(50); const f = path.join(files, x.name), data = fs.readFileSync(f); fs.rmSync(f); return { name: x.name, data }; } await sleep(100); }
      throw new Error('no file was saved');
    },
    async close() { try { await Promise.race([send('Browser.close'), sleep(3000)]); } catch { /* gone */ } child.kill(); await sleep(400); fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); },
  };
}

const KEYS = { Enter: 13, Escape: 27, Tab: 9, Space: 32 };
class Page {
  constructor(send, tab) { this.send = send; this.tab = tab; this.problems = []; this.requests = []; }
  async begin() { for (const x of ['Page', 'Runtime', 'Log', 'Network', 'Accessibility']) await this.send(x + '.enable'); await this.size(1440, 900); }
  heard(method, p) {
    if (method === 'Runtime.exceptionThrown') this.problems.push('exception: ' + ((p.exceptionDetails.exception || {}).description || p.exceptionDetails.text).slice(0, 400));
    if (method === 'Runtime.consoleAPICalled' && /error|warning|assert/.test(p.type)) this.problems.push(`console ${p.type}: ` + p.args.map(a => a.value || a.description).join(' ').slice(0, 400));
    // refused requests (4xx) are part of many tests; anything else the browser complains about is a fault
    if (method === 'Log.entryAdded' && !(p.entry.source === 'network' && /status of 4\d\d/.test(p.entry.text)) && p.entry.level !== 'verbose') this.problems.push(`${p.entry.source}: ${p.entry.text.slice(0, 300)} ${p.entry.url || ''}`);
    if (method === 'Network.requestWillBeSent' && !/^(blob|data):/.test(p.request.url)) this.requests.push({ method: p.request.method, url: p.request.url, body: p.request.postData || '', headers: p.request.headers });
  }
  size(width, height = 900) { return this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); }
  // runs a function in the page
  async run(fn, ...args) {
    const r = await this.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
    return r.result.value;
  }
  async until(fn, what, ms, ...args) {
    for (const end = Date.now() + ms; ;) {
      let v = null; try { v = await this.run(fn, ...args); } catch { /* the page is changing */ }
      if (v) return v;
      if (Date.now() > end) throw new Error(`waited in vain for ${what}. The page shows: ${(await this.run(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 500)}`);
      await sleep(50);
    }
  }
  async goto(url) { await this.send('Page.navigate', { url }); await sleep(150); await this.until(() => document.readyState === 'complete' && !!document.querySelector('h1'), 'a page', 15000); }
  sees(text, ms = 10000) { return this.until(t => document.body.innerText.includes(t), `"${text}"`, ms, text); }
  gone(text, ms = 10000) { return this.until(t => !document.body.innerText.includes(t), `"${text}" to disappear`, ms, text); }
  has(text) { return this.run(t => document.body.innerText.includes(t), text); }
  count(selector) { return this.run(s => document.querySelectorAll(s).length, selector); }
  text(selector) { return this.run(s => { const e = document.querySelector(s); return e ? e.innerText : null; }, selector); }
  // Moves the mouse and clicks: click() a button or link by its text or label, press() any element by a selector.
  // With a dialog open, only inside it, as for a person.
  click(text, nth) { return this.mouse('button,a,label,summary', text, nth); }
  press(selector, nth) { return this.mouse(selector, null, nth); }
  submit() { return this.press('button[type=submit]'); }
  async mouse(selector, text, nth = 0) {
    const at = await this.until((selector, text, nth) => {
      const top = document.querySelector('dialog[open]') || document;
      const all = [...top.querySelectorAll(selector)].filter(e => text === null || [e.innerText, e.getAttribute('aria-label'), e.title].some(t => (t || '').trim() === text));
      const e = all.filter(x => x.getClientRects().length && !x.disabled)[nth]; if (!e) return null;
      e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
      return hit && (e.contains(hit) || hit.contains(e)) ? { x, y } : null; // not while something else covers it
    }, `"${text || selector}" to click`, 10000, selector, text, nth);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    await sleep(60);
  }
  // puts text into the field with this label, as if typed
  async type(label, value) {
    await this.until(label => {
      const top = document.querySelector('dialog[open]') || document, l = [...top.querySelectorAll('label')].find(x => x.innerText.trim() === label), e = (l && l.control) || top.querySelector(`[aria-label="${label}"]`);
      if (!e || e.disabled) return false;
      e.focus(); if (e.select) e.select(); return true;
    }, `the field "${label}"`, 10000, label);
    if (value === '') await this.key('Delete'); else await this.send('Input.insertText', { text: value });
    await sleep(40);
  }
  choose(label, value) {
    return this.until((label, value) => {
      const top = document.querySelector('dialog[open]') || document, l = [...top.querySelectorAll('label')].find(x => x.innerText.trim() === label), e = l && l.control;
      if (!e || e.tagName !== 'SELECT' || ![...e.options].some(o => o.value === value)) return false;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, value); e.dispatchEvent(new Event('change', { bubbles: true })); return true;
    }, `"${value}" under "${label}"`, 10000, label, value);
  }
  // a permission or setting: is it on?
  isOn(label) { return this.run(l => { const s = [...document.querySelectorAll('.switch')].find(x => x.querySelector('.switch-label').innerText.trim() === l); return s ? s.querySelector('input').checked : null; }, label); }
  async flip(label) { const i = await this.until(l => { const i = [...document.querySelectorAll('.switch')].findIndex(x => x.querySelector('.switch-label').innerText.trim() === l); return i < 0 ? null : i + 1; }, `the switch "${label}"`, 10000, label); await this.press('.switch .track', i - 1); }
  async key(key) { for (const type of ['keyDown', 'keyUp']) await this.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: KEYS[key] || (key === 'Delete' ? 46 : 0), text: type === 'keyDown' && key === 'Enter' ? '\r' : undefined }); await sleep(60); }
  // parts that stick out of the window to the right, and how far the page can be scrolled sideways
  wide() {
    return this.run(() => {
      const w = document.documentElement.clientWidth;
      const out = [...document.querySelectorAll('body *')].filter(e => {
        const r = e.getBoundingClientRect(); if (!r.width || r.right <= w + 1 || e.closest('.side,.sr-only,.skip')) return false;
        for (let x = e.parentElement; x; x = x.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(x).overflowX)) return false;
        return true;
      }).slice(0, 3).map(e => `${e.tagName}.${e.className} "${(e.innerText || '').slice(0, 30)}"`);
      return { scroll: document.documentElement.scrollWidth - w, out };
    });
  }
  // controls a screen reader could not name
  async nameless() {
    const { nodes } = await this.send('Accessibility.getFullAXTree');
    return nodes.filter(x => !x.ignored && x.role && /^(button|link|textbox|searchbox|combobox|checkbox|switch|menuitem|spinbutton|image|dialog|Date)$/.test(x.role.value) && !((x.name && x.name.value) || '').trim()).map(x => x.role.value);
  }
  async picture(file) {
    await sleep(350); const [w, h] = await this.run(() => [innerWidth, Math.ceil(document.documentElement.scrollHeight)]);
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: Math.min(h, 6000), scale: 1 } });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  }
}
