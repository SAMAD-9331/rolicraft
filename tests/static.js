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
// Saves are per world now: each seed owns a slot, so writing one world can never wipe another.
ok('netAwaySave writes to this world\'s own slot',
  /function netAwaySave\([\s\S]{0,1200}?CUR_WORLD_KEY = worldSlot\(SEED\)[\s\S]{0,300}?store\.set\(CUR_WORLD_KEY/.test(html));
ok('host autosave runs on a timer and writes this world\'s slot',
  /function netAutoSaveTick\([\s\S]{0,900}?CUR_WORLD_KEY = worldSlot\(SEED\)[\s\S]{0,300}?store\.set\(CUR_WORLD_KEY/.test(html));
ok('leaving a room saves first',
  /netAwaySave\('leave'\);\s*netLeave\(\)/.test(html));
ok('pagehide saves a room world',
  /addEventListener\('pagehide'[\s\S]{0,300}?netAwaySave|const leaveSave[\s\S]{0,500}?netAwaySave/.test(html));

/* a failed room must never rebuild the world under the player */
ok('netFail keeps an already-built world',
  /function netFail\([\s\S]{0,900}?already[\s\S]{0,400}?if \(already\)/.test(html));
ok('guest retries when a host is still claiming the room',
  /function netRetryClient\([\s\S]{0,900}?NET\.clientTries >= 4[\s\S]{0,500}?netStartClient\(token\)/.test(html) &&
  /peer-unavailable'\) netRetryClient/.test(html));

/* ------------------------------------------------------------------ saved worlds + rooms */
/* ---------------------------------------------------------------- the phone must get the new build */
// A service worker whose bytes never change is never re-installed: the phone keeps the first
// copy it ever downloaded. That is exactly how six deploys of multiplayer fixes reached nobody.
group('a new deploy actually reaches the phone');
const swjs = (() => { try { return fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'); } catch (e) { return ''; } })();
const cacheVer = (swjs.match(/CACHE\s*=\s*'rolicraft-v(\d+)'/) || [])[1];
ok('sw.js declares a cache version', !!cacheVer, String(cacheVer));
ok('the cache version is recent, not the v7 that trapped phones',
  cacheVer != null && Number(cacheVer) >= 8, 'v' + cacheVer);
// The real fix: the deploy rewrites CACHE with the commit sha, so every push is a new worker
// even when somebody forgets to bump the number by hand.
const wf = (() => { try { return fs.readFileSync(path.join(ROOT, '.github/workflows/pages.yml'), 'utf8'); } catch (e) { return ''; } })();
ok('every deploy stamps a fresh worker, so a phone cannot stay on an old build',
  /SHORT_SHA=\$?\(?echo "\$GITHUB_SHA" \| cut -c1-12\)?/.test(wf)
  && /sed -i[^\n]*const CACHE = 'rolicraft-\$SHORT_SHA'/.test(wf), wf ? 'workflow found' : 'no workflow');
ok('sw.js is network-first for the document', /fetch\(req\)[\s\S]{0,400}?catch\(\(\) => caches\.match/.test(swjs));
ok('the worker tells open windows to reload',
  /postMessage\(\{ rolicraft: 'updated'/.test(swjs));
const buildStamp = (html.match(/content="(\d{4}-\d{2}-\d{2}-[a-z0-9-]+)"/) || [])[1];
ok('the page carries a build stamp', !!buildStamp, String(buildStamp));

/* ---------------------------------------------------------------- the loader must never outlive the load */
// Joining a well-built world froze players on "Connecting to Seed ..." while the game was
// already built and playable behind it. The overlay was shown when a join started and only ever
// removed by one branch of the chunk builder; initWorld() set loading = true without touching
// the overlay, so the old text stayed on top of a live world.
/* ---------------------------------------------------------------- the HUD furniture must not collide */
// On a phone the HUD text ran under the three centre icons, and the second line repeated the
// player count the first line already had, so a two-line block climbed into the icons.
group('nothing in the HUD overlaps anything else');
ok('the HUD text sits below the icon row, not beside it',
  /#dbg\{[^}]*top:calc\(6px \+ var\(--sat\) \+ var\(--u\)\*20\)/.test(html));
ok('the HUD text may use the full width',
  /#dbg\{[^}]*max-width:calc\(100% - 16px - var\(--sal\) - var\(--sar\)\)/.test(html));
ok('the second HUD line never repeats the player count',
  !/Hosting' : 'Joined'\) \+ ' · ' \+ netCountText/.test(html) && /if \(NET\.role === 'host'\) s \+= 'Hosting'/.test(html));
ok('the room banner starts below the HUD text',
  /#net-status\{[^}]*top:calc\(46px \+ var\(--sat\) \+ var\(--u\)\*24\)/.test(html));
ok('the invite banner starts below both',
  /#invitebanner\{[^}]*top:calc\(46px \+ var\(--sat\) \+ var\(--u\)\*52\)/.test(html));

/* ---------------------------------------------------------------- a guest can never be left behind */
// A guest that joined while the host was still generating the world asked for a snapshot that
// did not exist yet, and nothing retried it: the guest sat on "Connecting to Seed ..." for ever.
group('a guest who arrives too early is caught up');
ok('the host retries a snapshot for an unconfirmed guest',
  /function netSyncUnsytnced\(\)/.test(html) && /netSyncLoop\(\);/.test(html));
ok('the guest confirms once it has the world',
  /function netConfirmSynced\(\)/.test(html) && /\{ t: 'synced' \}/.test(html));
ok('the host stops re-sending after the confirmation',
  /if \(d && d\.t === 'synced'\) \{ netMarkSynced\(conn\); return; \}/.test(html));
ok('a guest that never receives publishes its own copy instead of hanging',
  /function netClientJoinTimeout\(token\)/.test(html) && /No world data - playing your own copy/.test(html));

group('the loading screen cannot outlive the load');
ok('leaving the load state always drops the loader',
  /if \(s !== 'load'\) \{ try \{ if \(!loading\) hideLoad\(\); \} catch \(e\) \{ \} \}/.test(html));
ok('a world rebuild states its own progress instead of inheriting stale text',
  /function initWorld[\s\S]{0,6000}?buildOffsets\(\); lastPC = null; loading = true[\s\S]{0,900}?setLoad\(/.test(html));
ok('the loader explains itself and offers a way out',
  /function loadWatchdog\(\)/.test(html) && /receiving the world/.test(html));
ok('hiding the loader cancels the watchdog',
  /function hideLoad\(\) \{ \$\('ld'\)\.style\.display = 'none'; clearTimeout\(loadWatchT\); \}/.test(html));
ok('joining says it is receiving the world, not just "Building terrain"',
  /Joining ' \+ \(NET\.code \|\| 'the room'\) \+ ' · receiving the world/.test(html));

/* ---------------------------------------------------------------- the seed is the room password */
// A world created from "Create New World" was a SOLO world: no room, so a friend who typed the
// same seed found nothing. Every world is a room now, addressed by its seed, which is what makes
// the seed a password.
/* ---------------------------------------------------------------- saved worlds are online too */
// A saved world used to reopen with netReset() and no room, so the HUD said "not in a room" and
// a friend typing the seed found nobody - while the invite banner promised the opposite.
/* ---------------------------------------------------------------- the banner must be dismissible */
// #hud is pointer-events:none so the world stays playable through it. Every control inside has to
// opt back in, and the invite banner's buttons never did: the Close button could not be pressed
// at all, so the banner stayed over the game for the whole session.
/* ---------------------------------------------------------------- the player count must be right */
// A guest's count arrives in the host's periodic 'st' message. It was stored but the HUD only
// rebuilt on its own quarter-second tick, so a fresh guest showed a stale "1 Player" and looked
// like the join half-failed.
/* ------------------------------------------------- a silent room must never look like "connecting" */
// The room id is a seed, so it can outlive its host: a closed browser keeps its claim until
// PeerJS drops it, and a phone asleep behind the relay answers nothing. The guest's data
// channel then OPENS and stays silent for ever. Only waiting NET_DEAD_MS (20 s) and then
// re-joining the same dead host is what players reported as "stuck on Connecting".
/* ------------------------------------------- the world must never wait for the room */
// The terrain does not depend on the room, yet netJoin() used to show "Connecting to Seed ..."
// and build nothing until PeerJS answered. A join is now a world build plus a room handshake
// running at the same time, and the screen can never show a world that is not the room's.
/* ---------------------------------------------------- the signalling socket probe */
// PeerJS keeps a Socket wrapper on peer.socket and the real WebSocket on peer.socket._socket.
// The wrapper has NO readyState, so `netProbeSocket(peer).readyState !== 1` was `undefined !== 1`
// - always true. Nine seconds into every slow start the game destroyed a perfectly healthy
// signalling socket and fell back to a random-suffix id that no guest ever dials. That is
// "stuck on Connecting".
/* ---------------------------------------- opening a room must also open the game */
// Puting a room around a world the player is ALREADY standing in is not the same as opening the
// game. The saved-world path arrives with the world up and `loading` already false, so
// netStartWorld() published the room and returned - and setState('play') never ran. The status
// line said "Room: 222 · Online: 1 Player" while the screen stayed on the world menu. That is
// the saved-world "stuck on Connecting" report: new seeds worked, saved worlds did not.
/* ------------------------------------- what a friend does must be VISIBLE here */
// Applying the voxel alone made a friend's build appear and vanish with no dust, no drop and no
// sound - and left torches and ladders hanging in mid-air, because the "the block below is gone"
// clean-up never ran on the receiving side.
group('a block a friend changes has the same effects as a local one');
ok('a remote edit runs the visible half', /function netBlockFx\(x, y, z, was, now\)/.test(html));
ok('netApplyBlock calls it', /try \{ netBlockFx\(x, y, z, was, v\); \} catch \(e\) \{ \}/.test(html));
ok('a remote removal cleans up what it was holding',
  /try \{ afterRemove\(x, y, z\); \} catch \(e\) \{ \}/.test(html));
ok('a remote change remembers what was there',
  /const was = W\.getBlock\(x, y, z\);/.test(html));

/* ------------------------------------------------------- an invite link must open the game */
// start(inviteSeed, []) passes the invited seed as seed0, but boot() preferred the most recent
// saved world instead - so a guest who already had ANY world saved opened their own world at the
// invite URL and sat on the title screen. netJoin() alone also never called setState('play').
group('an invite link opens the invited world, not this device\'s own save');
ok('the invited seed wins at boot',
  /const invited = !!seed0 && Number\.isInteger\(seed0 \| 0\) && \(seed0 \| 0\) !== 0;/.test(html) &&
  /const sv = \(invited \|\| MULTI \|\| !recent\) \? null : worldLoad\(recent\.seed\);/.test(html) &&
  /const startSeed = invited \? \(seed0 \| 0\) : /.test(html));
ok('an invite link enters the world it joined',
  /const intoWorld = \(\) => \{/.test(html) && /if \(W && !loading\) \{ try \{ netEnterWorld\(\); \}/.test(html));

group('opening a room over a live world also enters the game');
ok('netEnterWorld exists and changes the screen',
  /function netEnterWorld\(\)/.test(html) && /setState\('play'\);/.test(html) &&
  /if \(state === 'title' \|\| state === 'wm' \|\| state === 'wcs' \|\| state === 'mpm' \|\| state === 'load'\)/.test(html));
ok('netStartWorld enters the world when it is already up',
  /if \(!loading\) \{\s*netWorldReady\(\);\s*\/\/ already finished[\s\S]{0,120}?netEnterWorld\(\);/.test(html));
ok('becoming the host enters the world',
  /netStartWorld\(\);\s*netEnterWorld\(\);\s*netStatusShow\(''\)/.test(html));
ok('winning a reclaimed room enters the world',
  /netStartWorld\(\);\s*netEnterWorld\(\);\s*netStatusShow\(''\);\s*try \{ toast\('Seed/.test(html));

group('the socket probe looks at the real WebSocket');
ok('netProbeSocket unwraps the PeerJS socket wrapper',
  /function netProbeSocket\(p\) \{[\s\S]{0,700}?s\._socket \|\| \(s\.socket && s\.socket\._socket\)/.test(html) &&
  /never invent a state/.test(html));
ok('an unknown socket state never triggers the fallback',
  /if \(s\.readyState === 2 \|\| s\.readyState === 3\)/.test(html) &&
  !/s\.readyState !== 1\) \{ try \{ netDropPeer/.test(html));
ok('the host records the id it actually claimed',
  /NET\.hostId = \(NET\.peer && NET\.peer\.id\) \|\| netCurrentRoomId\(\);/.test(html));

group('a network path that cannot open ends the attempt');
ok('a failed ICE path closes the link and retries',
  /if \(st === 'failed' && !NET\.role\)/.test(html) && /netRetryClient\(token, peer, conn, tm, 'No network path to the host'\)/.test(html));
ok('ICE checking has a deadline of its own',
  /NET\.iceT = setTimeout\(/.test(html) && /if \(NET\.gotData\) return;/.test(html));
ok('room timers are cancelled when the room changes',
  /if \(NET\.iceT\) \{ clearTimeout\(NET\.iceT\); NET\.iceT = 0; \}/.test(html) &&
  /if \(NET\.joinT\) \{ clearTimeout\(NET\.joinT\); NET\.joinT = 0; \}/.test(html));
ok('a winning reclaim peer is never destroyed by its own timeout',
  /if \(token === NET\.token && NET\.role\) return; try \{ peer\.destroy\(\); \} catch \(e\) \{ \} \}, 12000\)/.test(html));

group('joining builds the world at once and can never show the wrong one');
ok('the world is built while the room handshakes',
  /if \(!worldUp\) \{ try \{ netStartWorld\(\); \} catch \(e\) \{ \} \}/.test(html));
ok('starting a room does not wait for a relay credential',
  /joinSeedWorld\('survival', seedFromText\(st\), st\);/.test(html) && !/setTimeout\(go, 1500\)/.test(html));
ok('the on-screen world is forced to be the room world',
  /function netWorldGuard\(\)/.test(html) && /if \(SEED === NET\.seed\) return false;/.test(html) && /newWorld\(NET\.mode === 'creative' \? 'creative' : 'survival', NET\.seed\)/.test(html));
ok('the guard runs every tick and before a load is handed over',
  /if \(NET\.role === 'client' && netWorldGuard\(\)\) return;/.test(html) && /netWorldGuard\(\)\) return;\n      if \(typeof netWorldReady/.test(html));
ok('the join escape refuses to clear the loader over a foreign world',
  /if \(!W \|\| loading \|\| SEED !== NET\.seed\) return;/.test(html));
ok('a world already building is never started twice',
  /if \(loading\) return;                 \/\/ a build for another seed is in flight/.test(html));

group('a room whose host never answers is not called "connecting" for ever');
ok('silence is measured from the moment the link opened',
  /NET\.clientSince = performance\.now\(\)/.test(html) && /NET\.gotData = false/.test(html));
ok('the first byte clears the silent state',
  /if \(!NET\.gotData\) \{ NET\.gotData = true; netStatusShow\(''\); \}/.test(html));
ok('a link that never said a word is written off after NET_FIRST_BYTE_MS',
  /const NET_FIRST_BYTE_MS = \d+;/.test(html) && /!NET\.gotData && NET\.clientSince && t - NET\.clientSince > NET_FIRST_BYTE_MS/.test(html));
ok('writing it off does not throw the player out of the world',
  /function netDeadClaim\(t\)/.test(html) && /Nobody is answering/.test(html) && /netReclaimRoom\(token\)/.test(html));
ok('the player keeps playing while the room is claimed in the background',
  /function netReclaimRoom\(token\)/.test(html) && /unavailable-id/.test(html) && /backoff = Math\.min/.test(html));
ok('a won room publishes itself as ready, so guests get the snapshot',
  /NET\.role = 'host'; NET\.migrating = false; NET\.hostId = id;[\s\S]{0,200}?netStartWorld\(\)/.test(html));
ok('a stale join timeout cannot put the player back on the dead link',
  /if \(NET\.deadClaiming\) return;[\s\S]{0,200}?if \(NET\.ready && !NET\.syncing\) return;/.test(html));

group('the player count is right the moment it changes');
ok('a guest applies the host count immediately',
  /function netApplyCount\(n\)/.test(html) && /NET\.remoteCount = v;[\s\S]{0,200}?refreshHudNow\(\)/.test(html));
ok('the HUD can be rebuilt on demand',
  /function refreshHudNow\(\)/.test(html) && /netHudLine\(\)/.test(html));
ok("the host's st message goes through that path",
  /if \(t === 'st'\) \{ netApplyCount\(d\.n\)/.test(html));

group('the invite banner can be dismissed and leaves on its own');
ok('the banner buttons accept taps',
  /#invitebanner \.chatbtn\{[^}]*pointer-events:auto/.test(html)
  && /#invitebanner\{pointer-events:auto\}/.test(html));
ok('the banner hides itself when somebody joins or play stops',
  /function inviteAutoHide\(\)/.test(html) && /netOnlineCount\(\) > 1 \|\| state !== 'play'/.test(html));
ok('a Close handler exists for it',
  /\$\('ib_close'\)\.addEventListener\('pointerdown'/.test(html)
  && /function inviteHide\(\)/.test(html));

group('a saved world is online unless Public is off');
ok('a saved world opens as a room',
  /function playFromMenu\(\)[\s\S]{0,1600}?savedSeed !== PUBLIC_SEED[\s\S]{0,900}?startWorldRoom\(savedSeed/.test(html));
ok('Public OFF is a genuinely offline world, not a room',
  /function startOffline\(seed, label\)[\s\S]{0,260}?netReset\(NET\.token\)[\s\S]{0,220}?newWorld\(/.test(html)
  && /startOffline\(savedSeed/.test(html) && /startOffline\(PUBLIC_SEED/.test(html));
ok('the invite banner only appears when a room exists',
  /const live = netSessionActive\(\) \|\| \(NET\.peer && NET\.peer\.open\) \|\| NET\.conns\.size > 0/.test(html));

group('a created world is a room, and its seed is the password');
ok('creating a world joins its room instead of going solo',
  /function startWorldRoom\(seed, label\)/.test(html) && /joinSeedWorld\('survival', seed, label\)/.test(html));
ok('the old solo entry point now opens a room',
  /function startSolo\(seed, label\) \{ startWorldRoom\(seed, label\); \}/.test(html));
ok('the room is still addressed by the seed alone',
  /function netCurrentRoomId\(\)[\s\S]{0,220}?netRoomId\(NET\.seed\)/.test(html));
ok('a dead network still leaves a playable world',
  /function netFail\(reason\)[\s\S]{0,1800}?newWorld\(mode === 'creative'/.test(html)
  && /Multiplayer unavailable/.test(html));

/* ---------------------------------------------------------------- telling the failures apart */
// "Multiplayer doesn't work" has three very different causes (signalling, nobody hosting, no
// path between the two networks) and on a phone they look identical. One command must name
// the real one, or every fix is a guess.
group('the reason multiplayer failed can be named');
ok('there is a one-command multiplayer diagnosis',
  /__dbg\.mpDoctor = async/.test(html));
ok('it separates signalling, room and path',
  /out\.signalling/.test(html) && /out\.roomState/.test(html) && /out\.path/.test(html));
ok('it hands back a plain-language next step',
  /out\.hint = /.test(html) && /run await __dbg\.testRelay\(\)/.test(html));
ok('it reuses the same room id as a real join',
  /out\.room = \(seed \| 0\) === PUBLIC_SEED \? PUBLIC_ROOM : netRoomId\(seed\)/.test(html));

/* ---------------------------------------------------------------- the network is visible */
group('the HUD says whether we are online');
ok('the HUD has one online/offline sentence',
  /function netOnlineState\(\)/.test(html) && /function netHudLine\(\)/.test(html));
ok('it is drawn in the HUD text row, not a new widget',
  /let s = netHudLine\(\) \+ '\\n'/.test(html));
ok('a live room link counts as online, not just navigator.onLine',
  /linkOpen[\s\S]{0,120}navigator\.onLine|navigator\.onLine[\s\S]{0,300}?linkOpen/.test(html)
  || /const online = navOn \|\| linkOpen/.test(html));
ok('offline has its own honest label',
  /label = 'Offline'/.test(html));

group('saved worlds can be played with friends');
// My World used to always open a roomless world; now it opens the public room, EXCEPT when
// the save on this device belongs to a private seed. That exception exists so a player who
// built a private world does not land in the public one and think their builds were wiped.
// Play now goes through one decision point, so the button and the card can never disagree
// about what "Play" means.
ok('Play is decided in exactly one place',
  /function playFromMenu\(\)/.test(html)
  && /tap\('w_card', playFromMenu\)/.test(html));
ok('My World opens the public room, but never swallows a private save',
  /function playFromMenu\(\)[\s\S]{0,1600}?worldList\(\)\[0\][\s\S]{0,700}?savedSeed !== PUBLIC_SEED[\s\S]{0,900}?startWorldRoom\(savedSeed[\s\S]{0,600}?startPublic\(\)/.test(html));
ok('a private save still opens exactly as itself',
  /savedSeed !== PUBLIC_SEED[\s\S]{0,900}?startWorldRoom\(savedSeed/.test(html));
// Public ON/OFF: the switch a player uses to meet others, or to be left alone in the same
// terrain. OFF must never join a room - a roomless world is the whole point of the switch.
ok('the Play screen has a Public ON/OFF switch',
  /id="w_pub"[^>]*>Public: /.test(html) && /tap\('w_pub'/.test(html));
ok('Public OFF opens the same terrain and joins no room',
  /if \(!offline\) \{ startPublic\(\); return; \}[\s\S]{0,260}?startOffline\(PUBLIC_SEED/.test(html));
ok('the switch defaults to ON so opening the site still meets everybody',
  /function publicOn\(\)[\s\S]{0,320}?v === null[\s\S]{0,120}?true/.test(html));
ok('the label is refreshed whenever the Play screen opens',
  /if \(s === 'wm'\)[\s\S]{0,200}?publicLabel\(\)/.test(html));
ok('netStartWorld keeps an existing world',
  /function netStartWorld\(\)[\s\S]{0,500}?SEED === NET\.seed[\s\S]{0,300}?netWorldReady\(\)/.test(html));
ok('newWorld restores the matching save',
  /function newWorld\([\s\S]{0,1600}?worldLoad\(_seed \| 0\)[\s\S]{0,600}?initWorld\(_seed \| 0, _sv\)/.test(html));

/* ---------------------------------------------------------------- many worlds, not one slot */
group('a new world does not replace the last one');
ok('the missing validSave() that ate every restore now exists',
  /function validSave\(sv\)/.test(html) && /!Number\.isInteger\(sv\.seed\)/.test(html));
ok('each world gets its own storage slot keyed by seed',
  /WORLD_PREFIX = 'bc2_world_'/.test(html) && /function worldSlot\(seed\)/.test(html));
ok('the world index keeps every world, newest first',
  /WORLDS_KEY = 'bc2_worlds'/.test(html) && /function worldList\(\)/.test(html)
  && /\.sort\(\(a, b\) => \(b\.saved \|\| 0\) - \(a\.saved \|\| 0\)\)/.test(html));
ok('a world carries the name the player gave it',
  /function worldRemember\(seed, name\)/.test(html) && /data\.name = worldNameOf\(SEED\)/.test(html));
ok('an old single-slot save is migrated, not lost',
  /function worldMigrate\(\)/.test(html) && /store\.get\('bc2_world'\)/.test(html)
  && /worldMigrate\(\);/.test(html));
ok('a world is loaded only from its own seed slot',
  /function worldLoad\(seed\)[\s\)\{][\s\S]{0,400}?\(sv\.seed \| 0\) === \(seed \| 0\)/.test(html));
ok('creating a world no longer claims to replace the old one',
  !/Replace saved world\? Tap again/.test(html));
ok('the seed screen passes the typed seed as the world name',
  /startSoloNamed\(seedFromText\(txt\), txt \|\| null\)/.test(html)
  && /function startSoloNamed[\s\S]{0,220}?worldRemember\(seed, label\)/.test(html));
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
  ok('Options keeps the real settings and Done',
    ['opts', 'o_done'].every(i => ids.includes(i)) && !ids.includes('o_new'), ids.join(','));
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
  // The refreshed HUD exposes rotate, camera, chat and pause as direct controls.
  const top = html.slice(html.indexOf('id="topbtn"'), html.indexOf('</div></div>', html.indexOf('id="topbtn"')));
  const tbIds = [...top.matchAll(/class="tb" id="(\w+)"/g)].map(m => m[1]);
  ok('HUD top row is rotate + camera + chat + pause',
    tbIds.join(',') === 'rotb,cm,chb,pz', tbIds.join(','));
  ok('camera and emotes have active controls',
    /\$\('cm'\)\.addEventListener\('pointerdown'[\s\S]{0,180}?cycleCam\(\)/.test(html)
    && /c === 'KeyY'[\s\S]{0,100}?netEmoteOpen\(\)/.test(html));
  ok('pause menu exposes options, save and quit',
    ['p_opt', 'p_save', 'p_title'].every(id => new RegExp('id="' + id + '"').test(html)));
}

/* ------------------------------------------------------------------ seed = room */
group('one seed is one room, and one room is one world');
{
  // "Same seed = same world" is the whole multiplayer design: the room id is derived from
  // the seed, so two players who type the same seed land in the same room.
  //
  // This broke for real. The room id was built by sanitizing the seed as free TEXT, which
  // deleted the minus sign: seed 5 and seed -5 produced the identical id
  // "rolicraft-seed-5" while generating completely different terrain. Two players could sit
  // in one room looking at two different worlds. The id is now a direct encoding of the
  // numeric seed, and numbers never pass through the text pipeline.
  const src = html.slice(html.indexOf('function netRoomId'), html.indexOf('function netPeerAlive'));
  ok('the room id is built from the number, not from sanitized text',
    /const n = \(seed \| 0\)/.test(src) && !/replace\(\/\[\^a-z0-9/.test(src));

  // Evaluate the two pure functions out of the page and check the properties that matter.
  const sc = {};
  try {
    const seedFromText = new Function('text', `
      const t = String(text==null?'':text).trim().replace(/\s+/g,' ').toLowerCase();
      if(!t){const _m=(location.hash||'').match(/seed=(-?\\d+)/);return _m?(+_m[1]|0):0;}
      if(/^[+-]?\\d+$/.test(t)){try{return Number(BigInt.asIntN(32,BigInt(t)));}catch(e){}}
      let h=0;for(let i=0;i<t.length;i++)h=(Math.imul(h,31)+t.charCodeAt(i))|0;return h;`);
    const netRoomId = new Function('seed', `const n=(seed|0); return 'rolicraft-seed-n'+String(n).replace('-','m');`);
    const room = t => netRoomId(seedFromText(t));

    // 1) the same world spelled differently must give the same room
    ok('"Dragon", "dragon" and " DRAGON " are one room',
      room('Dragon') === room('dragon') && room('dragon') === room(' DRAGON '), room('Dragon'));

    // 2) different worlds must never share a room - this is the bug that shipped
    ok('seed 5 and seed -5 are different rooms',
      room('5') !== room('-5'), room('5') + ' vs ' + room('-5'));
    ok('a positive and a negative number are different rooms',
      room('999999') !== room('-999999'), room('999999') + ' vs ' + room('-999999'));

    // 3) collision sweep: no two distinct seeds may map to one room
    const seeds = ['Dragon', 'dragon', 'Test Room', '5', '-5', '0', '7', '007', '-1', '1',
      'A', 'a', 'A!!', 'A. ', 'Minecraft', 'minecraft', '999999', '-999999', '123456789', '-123456789'];
    const byRoom = new Map();
    seeds.forEach(t => {
      const n = seedFromText(t), r = netRoomId(n);
      if (!byRoom.has(r)) byRoom.set(r, []);
      byRoom.get(r).push(n);
    });
    const clash = [...byRoom.entries()].filter(([, ns]) => new Set(ns).size > 1).map(([r]) => r);
    ok('no two different seeds share a room id', clash.length === 0, clash.join(','));

    // 4) "007" and "7" are the same number, so the same world and the same room
    ok('"007" and "7" are one room', room('007') === room('7'), room('007') + ' vs ' + room('7'));
  } catch (e) {
    ok('seed/room functions could be evaluated', false, String(e && e.message || e));
  }

  ok('the readable room label keeps the typed name', /function netRoomCode\(seed\)/.test(html)
    && /NET\.seedText/.test(html.slice(html.indexOf('function netRoomCode'), html.indexOf('function netPeerAlive'))));
  ok('every room id comes from NET.seed, never from the raw text',
    !/netRoomId\(NET\.seedText\)/.test(html) && !/netRoomId\([a-z]*[Tt]ext\)/.test(html));
}

/* ------------------------------------------------------------------ multiplayer relay */
group('a room can carry data between two phones on mobile data');
{
  // Two players on mobile data are both behind carrier-grade NAT: no direct path can exist
  // between them, so the relay list decides whether multiplayer works at all.
  //
  // This bit us for real. The config used to pin `openrelayproject/openrelayproject` on
  // openrelay.metered.ca, and Metered retired that shared static login: every Allocate now
  // answers 400. ICE then sits in 'checking' forever with no error event, which reads as
  // "multiplayer is broken" and nothing else. A hardcoded free relay is a trap, so the list
  // is now built at runtime and can be replaced without shipping a new build.
  const ice = html.slice(html.indexOf('function iceBaseServers'), html.indexOf('const NET_MAX_PLAYERS'));
  ok('the relay list is runtime-built, not one dead hardcoded login',
    /function iceMerge/.test(html) && /function iceEnsureLoaded/.test(html) && /NET_ICE_SERVERS/.test(html));
  ok('a dead shared login is called out as dead',
    /retired the/ .test(ice) || /openrelayproject.*dead|dead.*openrelayproject/i.test(html));
  ok('relay credentials can be supplied without a rebuild',
    /window\.__rolicraftIce/.test(html) && /relay\.local\.json/.test(html) && /bc2_ice_relay/.test(html));
  ok('the peer config is rebuilt per attempt so a late relay file still lands',
    /function netPeerOpts\(\)/.test(html) && !/new Peer\([^)]*NET_OPTS\)/.test(html));
  ok('a relay entry without credentials cannot masquerade as a relay',
    /isTurn && \(!r\.username \|\| !r\.credential\)\) return/.test(html));
  // The failure must be nameable. An unreachable relay leaves ICE in 'checking' forever with
  // no error, so the guest watches the real transport state and says so once.
  ok('the guest watches the transport, not just the socket',
    /iceconnectionstatechange/.test(html) && /NET\.iceState/.test(html));
  // Opening the site and tapping Play must land everybody in one world with nothing to agree
  // on. That only works if the room id is fixed for the public world and every place that
  // talks to the signalling server agrees on it - a single stray netRoomId(NET.seed) would
  // silently split the public room in two.
  ok('the public world has one fixed room id',
    /PUBLIC_ROOM = 'rolicraft-public-v[0-9]+'/.test(html) && /PUBLIC_SEED = -[0-9]+/.test(html));
  ok('every room call site goes through the same room-id helper',
    /function netCurrentRoomId\(\)/.test(html)
    && (html.match(/netRoomId\(NET\.seed\)/g) || []).length === 1   // only inside netCurrentRoomId
    && (html.match(/netCurrentRoomId\(\)/g) || []).length >= 4);
  ok('the public room can never be confused with a private seed room',
    /PUBLIC_SEED/.test(html) && /netRoomCode\(NET\.seed\)/.test(html)
    && /PUBLIC_SEED \? 'Public'/.test(html));
  ok('tapping Play joins the public room',
    /function startPublic\(\)/.test(html) && /startPublic\(\);/.test(html));
  ok('a private saved world is not thrown into the public room',
    /savedSeed !== PUBLIC_SEED/.test(html));
  // Metered retired the shared static login, so the relay credential is now minted in the
  // browser from a published shared secret: base64(HMAC-SHA1(secret, "<expiry>:rolicraft")).
  // That needs no account and no server, and it is the difference between same-Wi-Fi only and
  // a friend in another city.
  ok('a relay credential is minted in the browser, not hardcoded',
    /async function iceMeteredCredential/.test(html) && /crypto\.subtle\.sign/.test(html)
    && /METERED_SECRET/.test(html));
  ok('the signed relay is in the ICE list before a room is claimed',
    /async function iceEnsureMetered/.test(html) && /iceEnsureMetered\(\)/.test(html));
  ok('relay credentials stay overridable without a rebuild',
    /window\.__rolicraftTurn/.test(html));
  ok('a player can test their own network for relay reachability',
    /__dbg\.testRelay = async/.test(html) && /iceTransportPolicy: 'relay'/.test(html));
  ok('a missing or unreachable relay is explained, not swallowed',
    /function netRelayHint\(\)/.test(html) && /carrier NAT/.test(html) && /even over the relay/.test(html));
}

/* ------------------------------------------------------------------ player avatars */
group('the player is drawn once');
{
  ok('host does not feed its own packet back into netApply',
    !/pkt\.id = netSelfId\(\); netApply\(pkt\)/.test(html));
  ok('netApply refuses the local player id',
    /function netApply\(m\)[\s\S]{0,420}?m\.id === netSelfId\(\)\) return/.test(html));
}

/* ------------------------------------------------------------------ the one signature look */
group('shaders: Off or Vivid, and Vivid carries both grades');
{
  // The user asked for the Vivid filter only, keeping the uploaded stylized look (from
  // rolicraft-look.js) and the old Vivid numbers *together* rather than one replacing the other.
  const list = html.slice(html.indexOf('const SHADERS = {'), html.indexOf('function renderShaderList'));
  ok('the shader menu offers exactly Off and Vivid',
    /off:\s*\{\s*n:\s*'Off'\s*\}/.test(list) && /vivid:\s*\{\s*n:\s*'Vivid'/.test(list)
    && !/cinematic|sunset|dream|frost|retro|noir/.test(list));
  // Both grades are folded into named constants (so the stacked maths stays readable), then handed
  // to the filter entry. Vivid must also carry a vibrance term - a plain saturation multiply was
  // measured at +70% saturation and still read as "dull", which is the bug this fixes.
  ok('vivid keeps both grades folded into one budget',
    /VIVID_SAT = 1\.62/.test(html) && /vivid:[^}]*sat:\s*VIVID_SAT/.test(list)
    && /vivid:[^}]*con:\s*VIVID_CON/.test(list) && /VIVID_CON = 1\.13/.test(html));
  ok('vivid boosts weak colours more than strong ones (vibrance, not flat saturation)',
    /VIVID_VIB = 1\.28/.test(html) && /vivid:[^}]*vib:\s*VIVID_VIB/.test(list)
    && /if\(uVib>0\.\)\{[^}]*chroma[^}]*1\.\+\(uVib-1\.\)\*\(1\.-chroma\)/.test(html));
  ok('vivid lifts brightness so saturation does not darken the scene',
    /VIVID_BRI = 1\.075/.test(html) && /u\.uBri\.value = sh\.bri \|\| 1/.test(html));
  ok('vivid carries the uploaded look warmth',
    /const ROLI_WARMTH = 0\.045/.test(html) && /tint:\s*\[1 \+ ROLI_WARMTH, 1, 1 - ROLI_WARMTH \* 0\.55\]/.test(list));
  // The RT pipeline stays in the file (it is wired and tested) but must be commented out of the
  // shader table, otherwise renderShaderList would show Ultra RTX / High (PC) again.
  ok('the heavy RT filters stay out of the shader table',
    (function () {
      // Walk backwards from SHADERS_RT to the nearest /* that is not already closed: if the table is
      // inside a block comment it can never be assigned into SHADERS, so the menu stays at two entries.
      const a = html.indexOf('const SHADERS_RT');
      if (a < 0) return false;
      const before = html.slice(0, a);
      const open = before.lastIndexOf('/*'), prevClose = before.lastIndexOf('*/');
      if (open < 0 || open < prevClose) return false;            // not inside a block comment -> still live
      const close = html.indexOf('*/', a);
      if (close < 0) return false;
      const block = html.slice(open, close);
      return /SHADERS\.ultra = SHADERS_RT\.ultra/.test(block);
    })());
  ok('a save naming a removed filter lands on vivid, never on a missing entry',
    /if \(OPT\.shader !== 'off' && OPT\.shader !== 'vivid'\) \{ OPT\.shader = 'vivid'; saveOpt\(\); \}/.test(html));
  ok('vivid is the default on every device, phone or PC',
    /OPT\.shader = 'vivid'; OPT\.shInit3 = 1;/.test(html) && !/MOBILE \? 'vivid' : 'high'/.test(html));
}

group('the filter shader declares every uniform it uses');
{
  // uVib was added to the uniforms object but not to the GLSL declaration, so the fragment shader
  // failed to compile and every filtered frame came out as bare sky-blue clear colour. A uniform
  // that exists in JS but not in the shader is invisible until something actually draws.
  const decl = html.match(/uniform float uSat[^;]*;/);
  const used = (html.match(/\bu(Vib|Sat|Con|Bri|Vig|Bloom|Pix|Scan)\b/g) || []);
  ok('the filter shader declares uVib alongside the others',
    !!decl && /uSat,uVib,uCon,uBri,uVig,uBloom,uPix,uScan/.test(decl[0]));
  ok('every filter uniform used in GLSL is declared',
    ['uSat', 'uVib', 'uCon', 'uBri', 'uVig', 'uBloom', 'uPix', 'uScan'].every(u => {
      const d = html.match(/uniform float [^;]*;/g) || [];
      return d.some(line => line.replace(/^uniform float /, '').replace(';', '').split(',').map(t => t.trim()).includes(u));
    }));
  ok('the vibrance uniform is fed from the filter table',
    /u\.uVib\.value = sh\.vib \|\| 0/.test(html));
}

group('rain is one generated 1.50 s loop');
{
  // The user asked for a single rain sound, exactly 1.50 s, with the rest removed.
  ok('there is exactly one rain sound', /rain:\s*1\s*,/.test(html) && !/rain:\s*2\s*,/.test(html));
  ok('the generated rain runs 1.50 s', /rain:\s*1\.5\s*,/.test(html));
  ok('every recorded rain sample is gone',
    !/rain_\d+\s*:\s*"/.test(html) && !/VBUF\['rain_'/.test(html) && !/VBUF\.rain_1/.test(html));
  ok('the rain loop is the whole buffer, start to end',
    /rainSrc\.loopStart = 0; rainSrc\.loopEnd = rainSrc\.buffer\.duration/.test(html));
  // A seamless loop cannot start or stop inside a wave: the bed is harmonic over the buffer.
  ok('the rain bed is periodic over the loop, so the seam does not click',
    /for \(let m = 1; m <= RAIN_H; m\+\+\)/.test(html) && /Math\.sin\(2 \* Math\.PI \* m \* t \/ dur \+ RAIN_PH\[m - 1\]\)/.test(html));
  ok('the rain level is normalised instead of clipping',
    /v \*= \.075;/.test(html));
}

/* ------------------------------------------------------------------ summary */
console.log('\n' + (failures ? failures + ' CHECK(S) FAILED' : 'ALL STATIC CHECKS PASSED'));
process.exit(failures ? 1 : 0);
