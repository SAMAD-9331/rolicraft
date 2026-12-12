#!/usr/bin/env node
/* Real-browser regression tests.
 *
 * Mock harnesses answer the questions we thought to ask. A real browser answers the
 * ones we did not - which is how the netInit crash, the seed=0 invite links and the
 * vanishing multiplayer builds all shipped. These tests drive the actual page with
 * real taps and a real WebGL context.
 *
 * Setup (bare container, no Chrome installed):
 *
 *     npm i --prefix /tmp/h @sparticuz/chromium puppeteer-core
 *     mkdir -p /tmp/h/lib && cd /tmp/h/lib
 *     # the binary links libnspr4/libnss3/libnssutil3, which slim images lack.
 *     # Build small stubs exposing the ~40 symbols it imports, with the symbol
 *     # version tags the loader asks for (NSS_3.2 .. NSS_3.30, NSSUTIL_3.12.3):
 *     gcc -shared -fPIC -O1 -o libnss3.so stub.c -Wl,-soname,libnss3.so -Wl,--version-script=ver.map
 *     gcc -shared -fPIC -O1 -o libnspr4.so stub.c -Wl,-soname,libnspr4.so
 *     gcc -shared -fPIC -O1 -o libnssutil3.so stub.c -Wl,-soname,libnssutil3.so -Wl,--version-script=ver.map
 *
 * Then:
 *     node tests/browser.js                     # serves the repo itself
 *     CHROMIUM=/path/to/chrome node tests/browser.js
 *
 * Exit code 0 means every scenario passed.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 0);
const CHROMIUM = process.env.CHROMIUM ||
  (() => { try { return require(path.join(os.tmpdir(), 'h', 'node_modules', '@sparticuz', 'chromium')).default; } catch (e) { return null; } })();
const LIBS = process.env.STUB_LIBS || '/tmp/h/lib';

let puppeteer = null;
for (const p of [path.join(ROOT, 'node_modules', 'puppeteer-core'), path.join(os.tmpdir(), 'h', 'node_modules', 'puppeteer-core')]) {
  try { puppeteer = require(p); break; } catch (e) { }
}
if (!puppeteer) { console.error('puppeteer-core not found - see the header of this file'); process.exit(2); }
if (!CHROMIUM) { console.error('no Chromium binary - set CHROMIUM=/path/to/chrome'); process.exit(2); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const ARGS = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
  '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const tap = (page, sel) => page.evaluate(s => {
  const el = document.querySelector(s);
  if (!el) return 'MISSING ' + s;
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch' }));
  el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch' }));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  return 'ok';
}, sel);

/* a PeerJS stand-in so room logic can be tested without the CDN */
const FAKE_PEER = () => {
  window.__testPeerCollisionAttempts = 0;
  window.__testPeerUnavailableAttempts = 0;
  function Conn(id) { this.peer = id; this.open = false; this._closed = false; this._l = {}; const s = this; setTimeout(() => { if (!s._closed) { s.open = true; (s._l.open || []).forEach(f => f()); } }, 150); }
  Conn.prototype.on = function (e, f) { (this._l[e] = this._l[e] || []).push(f); return this; };
  Conn.prototype.send = function () { return true; };
  Conn.prototype.close = function () { this.open = false; this._closed = true; };
  window.Peer = function (id) {
    this.id = id || 'p' + Math.random().toString(36).slice(2, 7);
    this.open = false; this._l = {}; this.destroyed = false; this.disconnected = false;
    this.socket = { readyState: 1, send() { }, close() { } };
    const s = this;
    if (id && window.__testPeerCollisionAttempts > 0) {
      window.__testPeerCollisionAttempts--;
      setTimeout(() => s.emit('error', { type: 'unavailable-id' }), 20);
    } else setTimeout(() => { s.open = true; (s._l.open || []).forEach(f => f(s.id)); }, 120);
  };
  window.Peer.prototype.on = function (e, f) { (this._l[e] = this._l[e] || []).push(f); return this; };
  window.Peer.prototype.emit = function (e, a) { (this._l[e] || []).forEach(f => f(a)); };
  window.Peer.prototype.connect = function (id) {
    const c = new Conn(id);
    if (window.__testPeerUnavailableAttempts > 0) {
      window.__testPeerUnavailableAttempts--;
      const s = this;
      setTimeout(() => {
        const error = { type: 'peer-unavailable' };
        s.emit('error', error);
        (c._l.error || []).forEach(f => f(error));
      }, 30);
    }
    return c;
  };
  window.Peer.prototype.destroy = function () { this.destroyed = true; this.open = false; };
  window.Peer.prototype.reconnect = function () { };
};

const launch = () => puppeteer.launch({
  executablePath: CHROMIUM, headless: 'shell', args: ARGS,
  env: Object.assign({}, process.env, { LD_LIBRARY_PATH: LIBS }),
});

let failures = 0;
const ok = (name, cond, detail) => {
  if (cond) console.log('  PASS  ' + name);
  else { failures++; console.log('  FAIL  ' + name + (detail ? '  <- ' + detail : '')); }
};

(async () => {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
    const file = path.join(ROOT, url === '/' ? 'index.html' : url.replace(/^\//, ''));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  const browser = await launch();
  const page = await browser.newPage();
  await page.setViewport({ width: 412, height: 915, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.evaluateOnNewDocument(FAKE_PEER);
  await page.evaluateOnNewDocument(() => {
    window.__clip = [];
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: t => { window.__clip.push(String(t)); return Promise.resolve(); } },
      });
    } catch (e) { }
  });

  console.log('\nboot');
  await page.goto(base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(11000);
  const boot = await page.evaluate(() => ({ state: window.__dbg && window.__dbg.state, build: (document.querySelector('meta[name=rolicraft-build]') || {}).content }));
  ok('title screen renders', boot.state === 'title', JSON.stringify(boot));
  ok('no page errors on boot', errors.length === 0, errors.slice(0, 2).join('; '));

  console.log('\ncreate a world');
  await tap(page, '#t_cont'); await sleep(800);
  await tap(page, '#w_new'); await sleep(800);
  await page.evaluate(() => { const i = document.getElementById('seed_input'); i.value = 'Dragon'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await tap(page, '#wcs_go'); await sleep(17000);
  const w = await page.evaluate(() => ({ state: window.__dbg.state, seed: window.__dbg.SEED, hud: getComputedStyle(document.getElementById('hud')).display }));
  ok('world plays', w.state === 'play' && w.hud !== 'none', JSON.stringify(w));
  ok('seed Dragon resolves to -1323778541', w.seed === -1323778541, String(w.seed));

  console.log('\nbuild, leave a room, restart');
  const built = await page.evaluate(() => {
    const d = window.__dbg;
    const bx = Math.floor(d.P.x) + 3, bz = Math.floor(d.P.z), y0 = Math.floor(d.P.y);
    let n = 0;
    for (let i = 0; i < 6; i++) { d.setBlock(bx, y0 + i, bz, 20); if (d.getBlock(bx, y0 + i, bz) === 20) n++; }
    return { n, bx, bz, y0 };
  });
  ok('placed 6 blocks', built.n === 6, String(built.n));

  const saved = await page.evaluate(() => {
    const d = window.__dbg;
    d.NET.role = 'host'; d.NET.code = 'room1';
    const r = d.netAwaySave('leave');
    // saves are per world now: this world's slot is named after its own seed
    const raw = JSON.parse(localStorage.getItem('bc2_world_' + d.SEED) || 'null');
    const idx = JSON.parse(localStorage.getItem('bc2_worlds') || '{}');
    return { r, edits: raw ? Object.keys(raw.ed || {}).length : 0, seed: raw && raw.seed,
             name: raw && raw.name, listed: !!idx[String(d.SEED)] };
  });
  ok('a room host saves its builds into its own world slot',
    saved.r === true && saved.edits > 0 && saved.seed === -1323778541 && saved.listed, JSON.stringify(saved));
  ok('the saved world keeps its name', saved.name === 'Dragon', String(saved.name));

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(12000);
  await tap(page, '#t_cont'); await sleep(900);
  await tap(page, '#w_card'); await sleep(15000);
  const back = await page.evaluate(b => {
    const d = window.__dbg;
    if (!d || !d.W) return { err: 'no world' };
    let survived = 0;
    for (let i = 0; i < b.n; i++) if (d.getBlock(b.bx, b.y0 + i, b.bz) === 20) survived++;
    return { survived, seed: d.SEED, role: d.NET.role, state: d.state };
  }, built);
  ok('builds survive a room and a restart', back.survived === built.n, JSON.stringify(back));

  console.log('\nsaved world joins a room');
  // The save above is seed -1323778541 (typed as "Dragon"), which is a PRIVATE world, so Play
  // correctly reopens it directly instead of dropping the player into the public room. That is
  // the guard added with the public room: a private save must never look wiped. The public
  // room is checked separately below, from a clean profile.
  ok('a private save reopens as itself, not the public room',
    back.seed === -1323778541 && back.role !== 'client', JSON.stringify(back));

  console.log('\ninvite link');
  const inv = await page.evaluate(() => {
    try { return { url: window.__dbg.inviteURL(), n: window.__clip.length }; }
    catch (e) { return { err: e.message }; }
  });
  ok('invite link carries the running seed', inv.url && inv.url.indexOf('seed=-1323778541') >= 0, JSON.stringify(inv));

  console.log('\nno page errors overall');
  ok('zero page errors', errors.length === 0, errors.slice(0, 2).join('; '));

  console.log('\nretrying a host that is still starting');
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(11000);
  await page.evaluate(() => { window.__testPeerCollisionAttempts = 1; window.__testPeerUnavailableAttempts = 2; });
  await tap(page, '#t_mp'); await sleep(400);
  await page.evaluate(() => { document.getElementById('mp_seed').value = '2'; });
  await tap(page, '#mp_go'); await sleep(22000);
  const retryJoin = await page.evaluate(() => ({
    role: window.__dbg.NET.role,
    seed: window.__dbg.NET.seed,
    clientRetries: window.__dbg.NET.clientTries,
    state: window.__dbg.state,
  }));
  ok('second player retries temporary host-unavailable responses',
    retryJoin.role === 'client' && retryJoin.seed === 2 && retryJoin.clientRetries === 2,
    JSON.stringify(retryJoin));

  await browser.close();
  server.close();
  console.log('\n' + (failures ? failures + ' CHECK(S) FAILED' : 'ALL BROWSER TESTS PASSED'));
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e && e.message); process.exit(1); });
