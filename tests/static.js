#!/usr/bin/env node
/* Static regression checks for the shipping index.html.
 *
 * These are the assertions that do not need a browser: they fail loudly if someone
 * reintroduces one of the bugs that already bit us. Run with:  node tests/static.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const PAGE = path.join(ROOT, 'index.html');
const html = fs.readFileSync(PAGE, 'utf8');

let failures = 0;
const ok = (name, cond, detail) => {
  if (cond) { console.log('  PASS  ' + name); }
  else { failures++; console.log('  FAIL  ' + name + (detail ? '  <- ' + detail : '')); }
};
const group = name => console.log('\n' + name);
const icount = (str, re) => (str.match(re) || []).length;

/* ------------------------------------------------------------------ structure */
group('page structure');
const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
ok('inline script blocks present', blocks.length >= 6, 'found ' + blocks.length);
let syntaxBad = [];
blocks.forEach((b, i) => {
  try { new vm.Script(b, { filename: 'block' + i + '.js' }); }
  catch (e) { syntaxBad.push('block' + i + ': ' + e.message); }
});
ok('every inline block parses', syntaxBad.length === 0, syntaxBad.join('; '));

/* the game must stay one self-contained file */
ok('single html deliverable', fs.readdirSync(ROOT).filter(f => f.endsWith('.html')).length === 1);
ok('no stale duplicate file', !fs.existsSync(path.join(ROOT, 'rolicraft.html')));
ok('no injected proxy junk', !/__CF\$cv\$params|cloudflareinsights/.test(html));

/* ------------------------------------------------------------------ boot safety */
group('boot safety');
{
  // Calling a function that was deleted from the file is what produced the blank
  // "netInit is not defined" screen. Check the known-risky names are not orphaned.
  const orphans = ['netInit'].filter(n => {
    const called = new RegExp('(^|[^.\\w$])' + n + '\\s*\\(', 'm').test(html);
    const defined = new RegExp('function\\s+' + n + '\\s*\\(|(const|let|var)\\s+' + n + '\\s*=').test(html);
    return called && !defined;
  });
  ok('no orphaned networking calls', orphans.length === 0, orphans.join(','));
}

/* ------------------------------------------------------------------ multiplayer saves */
group('builds survive a multiplayer room');
ok('worldSnapshot no longer bails on MULTI',
  !/function worldSnapshot\(\)\s*\{[^}]*?if\(MULTI/.test(html));
ok('saveGame routes through the room-aware guard',
  /if\(netSessionActive\(\)\)return false;/.test(html));
ok('netAwaySave exists and writes the save',
  /function netAwaySave\([\s\S]{0,900}?store\.set\('bc2_world'/.test(html));
ok('host autosave runs on a timer',
  /function netAutoSaveTick\([\s\S]{0,600}?store\.set\('bc2_world'/.test(html));
ok('leaving a room saves first',
  /netAwaySave\('leave'\);\s*netLeave\(\)/.test(html));
ok('pagehide saves a room world',
  /addEventListener\('pagehide'[\s\S]{0,300}?netAwaySave|const leaveSave[\s\S]{0,500}?netAwaySave/.test(html));

/* a failed room must never rebuild the world under the player */
ok('netFail keeps an already-built world',
  /function netFail\([\s\S]{0,900}?already[\s\S]{0,400}?if \(already\)/.test(html));

/* ------------------------------------------------------------------ saved worlds + rooms */
group('saved worlds can be played with friends');
ok('My World joins a room', /tap\('w_card'[\s\S]{0,900}?joinSeedWorld\(/.test(html));
ok('netStartWorld keeps an existing world',
  /function netStartWorld\(\)[\s\S]{0,500}?SEED === NET\.seed[\s\S]{0,300}?netWorldReady\(\)/.test(html));
ok('newWorld restores the matching save',
  /function newWorld\([\s\S]{0,1400}?initWorld\(_seed \| 0, _sv\)/.test(html));
ok('setMode honours creative',
  /function setMode\(m\) \{[\s\S]{0,300}?m === 'creative'/.test(html) &&
  !/function setMode\(m\) \{\s*m = 'survival'/.test(html));

/* ------------------------------------------------------------------ seeds and invites */
group('seed and invite correctness');
ok('invite links use the running world seed',
  /function liveSeed\(\)/.test(html) && /#seed=' \+ liveSeed\(\)/.test(html));
ok('invite works without a room',
  /function inviteCopy\(\)[\s\S]{0,700}?const url = inviteURL\(\)/.test(html) &&
  !/function inviteCopy\(\)\s*\{\s*if \(!NET\.role\)/.test(html));
ok('seed text folds case and spacing', /function seedFromText/.test(html));

/* ------------------------------------------------------------------ resilience */
group('resilience');
ok('a blocked CDN cannot hang the join',
  /function netEnsurePeer\([\s\S]{0,1400}?setTimeout\(\(\) => answer/.test(html));
ok('force update clears caches and workers',
  /function forceUpdate\(\)[\s\S]{0,900}?caches\.delete/.test(html));
ok('build stamp present', /<meta name="rolicraft-build" content="[^"]+">/.test(html));

/* ------------------------------------------------------------------ installable app */
group('installable app');
ok('manifest linked', /rel="manifest"/.test(html));
ok('service worker registered', /serviceWorker\.register\('sw\.js'/.test(html));
ok('manifest file present', fs.existsSync(path.join(ROOT, 'manifest.webmanifest')));
ok('service worker file present', fs.existsSync(path.join(ROOT, 'sw.js')));
{
  const mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  ok('manifest is fullscreen', mf.display === 'fullscreen');
  const sizes = (mf.icons || []).map(i => i.sizes);
  ok('manifest has 192 and 512 icons', sizes.includes('192x192') && sizes.includes('512x512'));
  const missing = (mf.icons || []).map(i => i.src).filter(s => !fs.existsSync(path.join(ROOT, s)));
  ok('every manifest icon exists', missing.length === 0, missing.join(','));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const listed = [...sw.matchAll(/'(\.\/[^']+)'/g)].map(m => m[1])
    .filter(p => !p.endsWith('/'))
    .filter(p => !fs.existsSync(path.join(ROOT, p.replace(/^\.\//, ''))));
  ok('every cached asset exists', listed.length === 0, listed.join(','));
  ok('worker is not atomic on install',
    !/addAll\(/.test(sw) || /catch/.test(sw));
  // A service worker whose bytes never change is never re-installed, and a phone then keeps
  // the first build it ever downloaded. That is exactly how a three-week-old options screen
  // was still showing on a real device while the server had long since moved on.
  ok('worker cache name is versioned, not frozen at v2', /const CACHE = 'rolicraft-v[3-9]|rolicraft-v\d{2}/.test(sw), (sw.match(/const CACHE = '([^']+)'/) || [])[1]);
  ok('a new worker announces itself to open windows',
    /clients\.matchAll/.test(sw) && /postMessage/.test(sw) && /rolicraft: 'updated'/.test(sw));
  ok('the page reloads once when a new worker arrives',
    /rolicraft !== 'updated'/.test(html) && /reloadingForUpdate/.test(html));
  ok('the page probes the live build and reloads on a mismatch',
    /function checkRemoteBuild\(\)/.test(html) && /MY_BUILD/.test(html)
    && /sessionStorage\.setItem\('bc2_buildcheck'/.test(html));
}

/* ------------------------------------------------------------------ UI restraint */
group('the options screen stays as designed');
{
  // Buttons were added to Options while chasing deploy bugs. The player never asked for
  // them and they crowded the layout, so keep the screen to what it shipped with.
  const om = html.slice(html.indexOf('id="om"'));
  const screen = om.slice(0, om.indexOf('</div>\n</div>') + 14);
  ok('no Install App button in Options', !/id="o_install"/.test(screen));
  ok('no Force Update button in Options', !/id="o_upd"/.test(screen));
  ok('no build label under the buttons', !/id="o_build"/.test(screen));
  const ids = [...screen.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
  ok('Options keeps only the real settings and New World / Done',
    ['opts', 'o_new', 'o_done'].every(i => ids.includes(i)), ids.join(','));
  ok('no Import / Export Save rows in Options',
    !/t_import|t_export/.test(screen));
  const optdef = html.slice(html.indexOf('const OPTDEF'), html.indexOf('const isFS ='));
  ok('no Customize HUD / Texture Pack / Resolution / Fullscreen rows survive',
    !/id="hcm"|id="hopts"|id="tm"|id="tx_file"/.test(html)
    && !/'(tex|hud|fs|res)'/.test(optdef), optdef.match(/'(tex|hud|fs|res)'/) || '');
  // The options list was nine toggles of grey buttons on a phone screen. Only the
  // settings people actually change are left; the rest keep their defaults in code.
  const keys = [...optdef.matchAll(/\['(\w+)'/g)].map(m => m[1]);
  ok('Options is down to the five settings people change',
    keys.join(',') === 'rd,fov,sens,sound,shader', keys.join(','));
  const dropped = ['autojump', 'split', 'bob', 'wind', 'fancy', 'weather', 'cycle', 'coords'];
  ok('dropped toggles are pinned to their old defaults, twice',
    dropped.every(k => (html.match(new RegExp('OPT\\.' + k + '\\s*=\\s*(true|false)', 'g')) || []).length >= 2),
    dropped.filter(k => (html.match(new RegExp('OPT\\.' + k + '\\s*=\\s*(true|false)', 'g')) || []).length < 2).join(','));
  ok('Force Update is reachable by a hidden gesture',
    /getElementById\('logo'\)[\s\S]{0,400}?forceUpdate\(\)/.test(html));
}

group('textures and screen orientation');
{
  // The texture-pack feature is gone, but the built-in block atlas is the game's art:
  // it must still be baked, uploaded and re-rendered exactly as before.
  ok('built-in atlas source is intact', /const TILES_PNG\s*=/.test(html));
  ok('atlas canvas pipeline is intact',
    /function initAtlas\(img\)/.test(html) && /atlasCtx\(\)\.drawImage\(img, 0, 0\)/.test(html));
  ok('atlas is still fed to the terrain shader',
    /makeAtlasTextures\(\)/.test(html) && /new THREE\.Texture\(atlasImg\)/.test(html));
  ok('no texture-pack loader left behind',
    !/loadTexturePack|useDefaultTextures|TexCodec|saveAtlas\(/.test(html));
  ok('resolution is pinned at 200% and re-pinned on save',
    /OPT\.res\s*=\s*2/.test(html) && (html.match(/OPT\.res\s*=\s*2/g) || []).length >= 2);
  ok('one orientation button lives on the HUD',
    /class="tb" id="rotb"/.test(html) && /\$\('rotb'\)\.addEventListener/.test(html)
    && /function rotateScreen\(\)/.test(html));
  // A phone HUD had five icons in the top row. Two is the point: the game itself, and the way
  // out. Camera mode and emotes moved into the pause menu, where they are read as words.
  const top = html.slice(html.indexOf('id="topbtn"'), html.indexOf('</div></div>', html.indexOf('id="topbtn"')));
  const tbIds = [...top.matchAll(/class="tb" id="(\w+)"/g)].map(m => m[1]);
  ok('HUD top row is rotate + chat + pause', tbIds.join(',') === 'rotb,chb,pz', tbIds.join(','));
  ok('camera and emotes are in the pause menu',
    /id="p_cam"/.test(html) && /id="p_emo"/.test(html) && /function renderPauseMenu\(\)/.test(html));
  ok('the removed HUD icons leave no dead handlers',
    !/\$\('cm'\)|\$\('emo'\)/.test(html));
}

/* ------------------------------------------------------------------ multiplayer */
group('two players behind carrier NATs can actually reach each other');
{
  // This is the bug that made "join the same seed" do nothing in the field: the ICE config
  // offered STUN servers only. STUN discovers your own public address; it cannot open a path
  // between two symmetric NATs, which is what two phones on mobile data look like. The room
  // then quietly became an "offline host" on both sides, each showing one player online.
  const ice = html.slice(html.indexOf('const NET_ICE'), html.indexOf('const NET ='));
  ok('a TURN relay is configured, not just STUN',
    /turn:/.test(ice) && icount(ice, /turn:/g) >= 2, 'turn entries: ' + icount(ice, /turn:/g));
  ok('relay credentials are present', /username:/.test(ice) && /credential:/.test(ice));
  ok('the relay has a TCP variant for networks that block UDP',
    /transport=tcp/.test(ice));
  ok('Peer is actually given that ICE config',
    /const NET_OPTS = \{ debug: 0, config: NET_ICE \}/.test(html));
  ok('failure explains which half broke, not a bare timeout',
    /sawHostSignal/.test(html) && /both sides are behind a strict network/.test(html));
}
/* ------------------------------------------------------------------ player avatars */
group('the player is drawn once');
{
  ok('host does not feed its own packet back into netApply',
    !/pkt\.id = netSelfId\(\); netApply\(pkt\)/.test(html));
  ok('netApply refuses the local player id',
    /function netApply\(m\)[\s\S]{0,420}?m\.id === netSelfId\(\)\) return/.test(html));
}

/* ------------------------------------------------------------------ summary */
console.log('\n' + (failures ? failures + ' CHECK(S) FAILED' : 'ALL STATIC CHECKS PASSED'));
process.exit(failures ? 1 : 0);
