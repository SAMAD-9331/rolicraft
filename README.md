# rolicraft

Browser-based Rolicraft game with **seed-based multiplayer** — no server of our own, just PeerJS/WebRTC.



## Baarish ki awaaz: ek sound, 1.50 second, seamless loop

Pehle rain ke **chaar recordings** (`rain_1`..`rain_4`, har ek 2.006 s) the aur `rainAudio()` unme se
random ek chunta tha, phir **0.03 s andar** loop karta tha. Isse seam par click sunai deta tha.

Ab **ek hi generated rain** hai:

- `SND_FAMS.rain = 1` — koi variant nahi, koi random pick nahi.
- `durs.rain = 1.5` — buffer **exactly 1.500 s**, 22050 Hz, 33075 samples.
- Loop **poora buffer** (`loopStart 0` → `loopEnd duration`), 0.03 s ka andar ka cut hata diya.
- Saare chaar recordings **delete** — page se 40 KB base64 hat gaya, aur `VCNT.rain` ka random
  selector bhi gaya.

Seam par click na aaye, iske liye buffer ko **circle** ki tarah banaya: 44 harmonic partials jinke
periods 1.5 s ko poora-pooora divide karte hain, aur do slow gusts (1 aur 2 cycles per loop). Iska
matlab hai ki aakhri sample theek pehle sample mein beh jata hai — na koi fade-in, na fade-out.

Measured in the browser on the real `AudioBuffer`:

| | value |
|---|---|
| duration | **1.5000 s** (33075 / 22050) |
| seam step | 0.000130 — 85th percentile of all steps (p99 = 0.000215) |
| seam 2nd difference | 0.4x the typical value — smoother than the buffer's own interior |
| RMS / peak | 0.049 / **0.138** (pehle peak 1.0 tha, yani clipping) |

`tests/static.js` chaar guards rakhta hai: ek hi rain family, 1.5 s duration, koi `rain_N` sample
nahi, aur poora-buffer loop.

## Ek hi look: Vivid (Off ya Vivid)

Shader list sirf **Off** aur **Vivid** dikhati hai — Cinematic, Golden Hour, Dreamy Glow,
Cold Frost, Retro Pixel, Noir aur PC ka purana "High (PC)" default hata diye gaye hain.
Vivid har device par default hai; jis save mein hataya hua filter likha ho wo load par Vivid ban jata
hai, aur `off` ab bhi respect hota hai.

Vivid ek **vibrance** grade hai, flat saturation multiply nahi:

    const VIVID_SAT = 1.62, VIVID_VIB = 1.28, VIVID_BRI = 1.075, VIVID_CON = 1.13;

- `uVib` weak colours ko zyada boost karta hai (`(1 - chroma)` weighting), isliye mitti/bark/stone
  garam hote hain aur pehle se tez greens clip nahi hoti. Isi se cheez "rich" lagti hai, "neon" nahi.
- `VIVID_BRI` saturation ke saath aane wali darkening ko rokta hai.
- `rolicraft-look.js` ke numbers (1.18 sat, 1.06 con, 0.045 warmth) andar folded hain; stacked
  values comments mein hain (1.38x1.18 = 1.6284, 1.08x1.06 = 1.1448).

Measured at 420x860, same seed and camera, screenshots decoded (not GL readback):

| | saturation | luminance | clipping |
|---|---|---|---|
| Off | 0.459 | 0.452 | 29.7% |
| Vivid (flat sat, pehle) | 0.734 | 0.415 | 30.0% |
| **Vivid (vibrance, ab)** | **0.767** | **0.427** | 30.0% |

`node tests/static.js` ek guard rakhta hai jo pakadta hai ki har GLSL filter uniform declare ho —
`uVib` pehle sirf JS uniforms object mein tha, GLSL mein nahi, isliye fragment shader compile fail
hota tha aur har frame sirf sky-blue clear colour dikhta tha.

## Play

Play online at https://samad-9331.github.io/rolicraft/. Every push to `main` automatically publishes the site to GitHub Pages; no build step is required.

## License and attribution

Original Rolicraft material is © 2026 SAMAD-9331 and is **All Rights Reserved**; see [`LICENSE`](LICENSE). No permission is granted to copy, modify, redistribute, or commercially use that material.

This notice does not cover third-party works or dependencies. Fresh Animations-derived mob assets and animations are separately attributed in-game and remain subject to their creator's terms; the adaptation is marked for personal use only. Third-party libraries retain their own licenses.

## Multiplayer: same seed = same world

1. Tap **Multiplayer** from the title screen and enter a seed (a word or a number).
2. The seed is cleaned up and turned into a room id: seed `4242` → room `rolicraft-seed-4242`.
3. The **first** player with that seed becomes the host automatically.
4. Anyone else entering the same seed joins the host's world automatically — same terrain, same
   block edits, and each player's character is visible to everyone with live position, rotation,
   walk/jump/sneak animation and held item.
5. Block breaking and placing syncs to every player in the room. With three or more players the
   host relays traffic so everyone stays in the same world.

A small status line in the corner shows the room, the seed and the player count, e.g.
`Room: 4242 · Seed 4242 · Online: 2 Players`.

### Invite links (the easy way to play together)

The host taps **Copy Invite Link** (pause menu, or the card that appears when the world starts) and
sends it to a friend. The friend opens the link and lands in the **same world** — no seed typing,
no room code, nothing to configure.

The link looks like:

```
https://samad-9331.github.io/rolicraft/?seed=Dragon#seed=-1323778541
```

- The readable part (`?seed=Dragon`) is the seed text, so the link still means something to a human.
- The hash (`#seed=...`) is the already-resolved number, so the numeric seed always wins even if the
  hashing ever changes.
- Manual joining also works from the **Multiplayer** screen: enter the same seed to join that room.

### A block a friend changes looks changed here

`netApplyBlock()` applied the voxel and nothing else. A friend's build therefore appeared and
vanished with **no dust, no drop, no sound** — and every torch, ladder and cactus they left behind
hung in the air, because the "the block underneath is gone" clean-up never ran on the receiving
side. Locally the same break looked completely different.

- the receiver remembers `was` before it writes the new value
- `netBlockFx()` runs the visible half locally: placement sound + puff, or break dust + drop +
  `afterRemove()` (torches on top, wall torches beside, water to refill)
- it is purely local, so nothing echoes back out on the wire

Verified with two browsers in one room:

```
guest places stone + a torch on top   host: stone=20  torch=45
guest breaks the stone                host: stone=0   torch=0     (torch came down too)
```

### An invite link opens the invited world, not this device's own save

`start(inviteSeed, [])` passes the invited seed as `seed0`, but `boot()` preferred the **most
recent saved world**:

```js
initWorld(hasSave ? sv.seed : seed0, ...)     // seed0 thrown away whenever a save existed
```

So a guest who already had *any* world saved opened **their own** world at the invite URL, landed on
the title screen, and never reached the friend who invited them. Separately, `netJoin()` starts the
world and the room but nothing put the player *into* it.

- the invited seed now wins at boot, and opens its own local save if this device happens to have one
- an invite link enters the world explicitly (`netEnterWorld()`) once it is up

Verified: guest with its own saved world opens the invite URL —

```
t=1.5 s  state=load  world=631414369   <- the invited seed, not its own 2075906424
t=4.5 s  state=play  role=client       "Online: 2 Players"
```

### Opening a room over a world you already stand in also opens the game

New seeds worked; saved worlds stuck on "Connecting". The difference is `loading`:

- a **new seed** reaches `netStartWorld()` with the world not built, so `newWorld()` runs, the
  loader builds terrain, and the loader's finish path calls `setState('play')`
- a **saved world** reaches it with the world already up and `loading` already `false`, so
  `netStartWorld()` published the room and returned — and **nothing ever called `setState('play')`**

The result was the worst kind of stuck: the room really existed and the status line said
`Room: 222 · Online: 1 Player`, so nothing looked broken, but the screen never left the world
menu. Measured before the fix: `state = "wm"` for 24 s straight.

`netEnterWorld()` now does the part that publishing a room does not do — leave the menu screen,
hide the loader, start the room auto-save, and take the pointer lock. It is called wherever a room
is opened over a world that is already live:

- `netStartWorld()` when the world for this seed is already up and finished
- `netBecomeHost()`
- the reclaimed-room path

Measured after the fix: `state = "play"` at **1.5 s**, host, correct seed.

### The signalling socket probe looks at the right object

PeerJS keeps a `Socket` wrapper on `peer.socket` and the real WebSocket on `peer.socket._socket`.
The wrapper has **no `readyState`**, so the old slow-start probe

```js
const s = netProbeSocket(peer);
if (s.readyState !== 1) { netDropPeer(); netTryHostSocketToken(token); }
```

was testing `undefined !== 1` — **always true**. Nine seconds into every start slower than nine
seconds it destroyed a perfectly healthy signalling socket and fell back to a random-suffix id
(`rolicraft-seed-n9-x7k2`) that no guest ever dials. On PeerJS Cloud, where the handshake is
routinely slower than 9 s, that is a host nobody can reach: *stuck on Connecting*.

- `netProbeSocket()` returns the actual WebSocket, or `null` when the state is unknown — never an
  invented one
- only a socket that is positively `CLOSING`/`CLOSED` triggers the fallback
- `netBecomeHost()` records `NET.peer.id` (the id it actually claimed) instead of the canonical
  room id, so the invite link, `netSelfId()` and the host identity stop disagreeing

Measured on a live PeerJS peer, 60 ms after creation (`old` = old probe, `new` = fixed probe):

```
old_socketReadyState: undefined     old_wouldDestroy: true    <- healthy socket destroyed
new_readyState:       1             new_wouldDestroy: false
```

### A network path that cannot open now ends the attempt

ICE stuck in `checking` only printed a toast. The connection was never closed, so `netRetryClient()`
and `netHostGone()` never ran and a far-away friend waited for ever.

- a `failed` ICE state closes the link and runs the ordinary retry path
- `checking` has a 20 s deadline of its own, skipped when data is already flowing
- the ICE and join timers are cancelled whenever the room changes, and a reclaim peer that has
  already won is never destroyed by its own timeout

### Joining builds the world before the room answers

The terrain does not depend on the room in any way, but `netJoin()` used to show
`Connecting to Seed ...` and build **nothing** until PeerJS answered. Every join therefore waited
on a signalling round-trip before a single chunk existed — and `startWorldRoom`, `mpGo` and
`startPublic` all added another 1.5 s wait for a relay credential the world does not need.

- the world is built immediately, in parallel with the room handshake
- no path waits on the relay any more; the credential lands while terrain is already building
- `netStartWorld()` is idempotent: a world that is already up **or already building** is never
  started twice, so blocks placed during the build are never regenerated away

Verified: a guest tapping Join is `role=client` after **1.2–2.4 s** (it used to be 10 s+) and
playable at 6–9 s with the host's world.

### The on-screen world is always the room's world

A guest can arrive holding a different seed — an older room, or their own saved world. The loader
could finish while the room was somebody else's world entirely: the player walked around in the
wrong terrain while every block placed went into the wrong save. The old join escape made it worse
by clearing `loading` over the old world, so the screen went away and nothing said why.

- `netWorldGuard()` compares the live world's seed with the room's and rebuilds if they differ
- it runs every tick and again right before an unfinished load is handed to the player
- the 45 s join escape now refuses to fire over a foreign world

Verified: host in seed 77, guest standing in its own seed 55, guest joins 77 —

```
t=1.8 s   role=client  world=77  "Joined as guest · Building host world..."
t=3.8 s   role=client  world=77  "Online: 2 Players"
```

Before: the guest kept walking around seed 55 with the status saying "Joined as guest".

### A room whose host never answers stops being called "connecting"

A room's id is its seed, and the id can outlive the host: a closed tab keeps its PeerJS claim until
the server drops it, and a phone asleep behind the relay answers nothing at all. The guest's data
channel then **opens and stays silent for ever** — no error, no close, just a room that never
carries anything. The old code noticed only after 20 seconds of silence and then re-joined the same
dead host, so the status line fell back to "Connecting" again and again. That is the report.

- silence is counted **from the moment the link opened**, not from the last packet — any real host
  answers a join at once (`hello`, then the snapshot, then a ping every 3 s)
- the ordinary retry path still runs first, so a host that is merely slow to build is not punished
- when every retry is used up and not one byte has arrived, the guest stops waiting **without
  losing the world**: it is already standing in its own copy of the same seed, and the overlay and
  the loader are gone. The status line says `Nobody is answering - playing your copy`
- in the background it tries to claim the room id for as long as the player stays. The abandoned
  claim expires on PeerJS Cloud within about a minute, so the first attempt after that wins
- winning publishes the room (`netStartWorld()` on top of the live world, so nothing the player
  built is regenerated) and arms the snapshot, so a friend who joins afterwards is caught up

Verified with a deliberately mute "zombie" host holding the id:

```
dead claim detected at 10 s      role=""  "Nobody is answering - playing your copy"  (playable)
stale claimant closed            role=host  ready=true                        (room taken back)
friend types the same seed       role=client  "Online: 2 Players"              (caught up)
```

### The invite banner can be dismissed

`#hud` is `pointer-events: none` so the world stays playable through it. Every control inside has
to opt back in — and the invite banner's buttons never did. The banner appeared, its **Close button
could not be pressed at all**, and it stayed over the game until the room ended.

- the banner and its buttons opt back into `pointer-events: auto`
- it also **hides itself** as soon as somebody joins or play stops, so a working button is not the
  only way out
- a watchdog removes it after a minute even if neither happens

Verified: with the banner up, `buttonPointerEvents` is `auto` and tapping Close removes it; when a
friend joins, both players report `shown: false` with `Online: 2 Players`.

### Saved worlds are online too

Tapping **Play** on a saved world reopened it with `netReset()` and **no room**. The world loaded,
so it looked fine — but the HUD said `not in a room` and a friend typing the same seed found
nobody. Meanwhile the invite banner promised "they land in the same world", which was not true.

Now:

- a saved world opens **as a room**, exactly like a newly created one, so its seed is a password
  for saved worlds too
- **Public: OFF** is still a genuinely offline world (`startOffline()`), which is the whole point
  of the switch. `startSolo()` now joins a room, so the offline path needed its own function or
  the switch silently stopped working
- the invite banner only appears when a room **really exists**
  (`netSessionActive() || peer.open || conns.size > 0`), so it can never promise a world nobody
  can reach

Verified end to end: build 6 blocks in `Saved`, quit, reopen with Play — the world came back as
`role host, code "saved"` with its 6 blocks, and a second browser that typed `Saved` joined it
(`role client, hostConn true, Online: 2 Players`). With **Public: OFF**, `role` is empty and the
invite banner does not appear.

### Nothing in the HUD overlaps anything else

On a phone the HUD text ran **under** the three centre icons, and its second line repeated the
player count the first line already carried, so a two-line block climbed into the icons.

The icons measure ~72 units, so a row of text beside them can only ever be a stub. The HUD text
now sits **just below** that row with the full width, and says the count once:

```
[icons]                         6 → 40
● Online · Online: 2 Players   46 → 84
Hosting
        Room: 9 · Seed 9 · ...  94 → 131
```

The room banner and the invite banner were moved down to keep the same order on a small screen,
and a test asserts the stacking rather than trusting a screenshot.

Verified at 420×860 (the phone that reported it): HUD/icons/banner/invite report `clashes: none`,
and the full text renders without being clipped.

### A guest who arrives too early is caught up

If a guest joined while the host was still generating the world, `netHostAccept` skipped the
snapshot (`if (NET.ready) netSnapshot(conn)`) and **nothing retried it** — the guest sat on
`Connecting to Seed ...` for ever, which is what the screenshot showed.

- the host now retries a snapshot for any connected guest that has not confirmed one
  (`netSyncUnsytnced`, on a shared timer)
- the guest confirms with `{ t: 'synced' }`, so the host stops re-sending
- a guest whose host never answers publishes its own copy of the seed instead of hanging

Verified by joining a world **during** the host's build: the guest cleared the loader in 5 s and
landed as `role client` in the right room.

### The loading screen never outlives the load

Joining a well-built world could freeze a player on `Connecting to Seed ...` while the game was
already built and playable behind the overlay.

Two causes, both fixed:

- the overlay was shown when a join started, and the only thing that removed it was one branch
  of the chunk builder (`ok >= need`). `initWorld()` set `loading = true` **without touching the
  overlay**, so whatever text was there — usually `Connecting to Seed ...` — stayed on top of a
  live world.
- joining a big world downloads its whole edit history first, so the honest message is not
  "Building terrain" but "receiving the world".

Now: leaving the load state always drops the loader, `initWorld()` states its own progress, and a
watchdog changes the text after 9 s to `Joining <room> · receiving the world` so a slow sync is
visibly alive rather than frozen.

Verified with 300 placed blocks in the host world: the guest's loader cleared in **4.7 s**, the
room was kept (`role client`, `Online: 2 Players`) and **all 300 blocks arrived**.

### The seed is the room password

Create a world as `Dragon` and a friend who types `Dragon` on the **Multiplayer** screen joins
that exact world: same terrain, and the host's builds arrive with the join snapshot.

That was not true before: `Create New World` called `startSolo()`, which opened a **roomless**
world. The seed generated the terrain, so both players stood in *similar* ground, but there was
no room for a friend to find — they were alone and believed multiplayer was broken.

Now every world is also a room, addressed by its seed (`netCurrentRoomId()`):

- creating a world claims the room for its seed, so the seed doubles as the password
- `Dragon`, `dragon` and ` DRAGON ` fold to one number (`-1323778541`) and therefore one room
- if the network is down, the world still opens as a plain offline world — `netFail()` keeps
  `Create New World` from ever leaving the player on a dead screen

Verified with two real browsers and the real UI: A created `Dragon` and placed 4 blocks, B typed
`dragon` on the Multiplayer screen — B landed in the same room and **saw all 4 of A's blocks**.
With the network cut before creating a world, the world still opened (`○ Offline · no network`).

### Many worlds, each with a name

Every world used to live in **one** storage slot (`bc2_world`), so creating a new world quietly
replaced the last one, taking its builds with it.

Two separate faults were behind that feeling:

- `newWorld()` called `validSave(saved)` — a function that **did not exist** anywhere in the
  file. The call threw, the surrounding `try/catch` swallowed it, and **no save was ever
  restored**. The world regenerated from the seed every time, so the player's builds were gone
  and it looked like the save had been overwritten.
- even once a save did load, there was only one slot, so the second world claimed the first
  one's storage.

Now:

- `validSave()` exists and rejects a half-written save instead of crashing the generator
- every world has its **own slot** keyed by seed (`bc2_world_<seed>`), listed in `bc2_worlds`
- a world **keeps the name you typed** when you created it (`Dragon`, `Tiger`, …). A numeric or
  random seed gets a readable label (`World m123456`)
- the old single slot is **migrated** into the new index on first run, so nothing is lost
- `Create New World` no longer warns "Replace saved world? Tap again" — it is not true any more

Verified end to end with a persistent browser profile: build in `Dragon`, create `Tiger`,
restart the browser, reopen `Dragon` — the seed and **all its builds** come back.

### Open the site, be in the same world

Tapping **Play** (My World) joins one fixed public room, so no seed has to be typed, no invite
sent, and nothing agreed on: everybody who opens the game ends up in the same terrain.

- the room id is a constant (`rolicraft-public-v1`), not a hashed seed, so it can never collide
  with a private seed room
- the public world uses a seed no typed text reaches in practice (`-1000000007`), so a private
  world can never be mistaken for the public one
- whoever arrives first hosts, the rest join; if the host leaves, the existing takeover path
  promotes the next player
- every place that talks to the signalling server resolves its room id through
  `netCurrentRoomId()`. A single stray `netRoomId(NET.seed)` would silently split the public
  room in two, so `tests/static.js` asserts there is exactly one such call, inside that helper
- a save on this device whose seed is **not** the public seed is a private world: Play opens
  that one instead. Landing in the public world would look like the builds were wiped
- **Public ON/OFF** sits under My World on the Play screen. ON (the default) is the shared room.
  OFF opens the *same* terrain with **no room at all** — no players, no invite, no traffic —
  which is what a player wants when they just feel like building alone. The choice is stored
  per device (`bc2_public`)

Multiplayer with a chosen world still works exactly as before: type a seed, or send an invite
link.

### Same seed = same world

The seed *is* the room. Type `Dragon` and your friend types `dragon` and you land in the same
room, on the same terrain. ` DRAGON `, `dragon` and `Dragon` all fold to one canonical number
before a room is claimed, so case and stray spaces cannot split a party.

The room id is a direct encoding of that number, which matters more than it sounds: it used to
be built by sanitizing the seed as free text, and that deleted the minus sign. Seed `5` and seed
`-5` then produced the *same* room id while generating completely different terrain, so two
players could stand in one room looking at two different worlds. Numbers never pass through the
text pipeline now, and a sweep in `tests/static.js` fails the build if two distinct seeds ever
map to one room again.

### Room chat & emotes

- **Chat button** in the top HUD (or `T` on a keyboard) opens the room chat box. Type a message and
  hit Enter / Send — every player in the room sees it in the chat log at the bottom-left and as a
  speech bubble above the sender's character.
- Press `Y` to open the emote wheel: 12 emotes (wave, laugh, love, nice,
  wow, sad, fire, party, sleep, deal, dance, angry). The emote pops above your avatar for everyone.
- The "typing..." hint shows when another player is composing a message.
- Chat is relayed by the host, so with 3+ players everyone sees every message.
- Chat and emotes only work inside a room; singleplayer just tells you to create a world first.

### Other controls

- **Rotate / fullscreen button** in the top HUD: first tap goes fullscreen in landscape, the next
  tap flips to portrait, the third drops back out. It sits on the HUD rather than in Options because
  it is something you reach for while playing, not a setting.
- **Camera button** in the top HUD cycles first- and third-person view.
- Double-tap the game title / leave button — leave the room.

### Options screen

Options is five rows and nothing else: render distance, FOV, sensitivity, sound, and the shader
preset, plus Done. Auto jump, split controls, view bobbing, wind, fancy leaves,
weather, day/night cycle and coordinates used to be another eight grey buttons; they are now fixed
at the values almost everyone left them on (all on, except coordinates), pinned in code so a stored
save cannot flip them back. Render scale is fixed at 200% (the renderer still lowers it on its own
if a device cannot keep up, and restores it when frames are comfortable), and the block texture
atlas always ships built in, so no world ever loads with half-replaced textures.

### The in-game HUD

The top row has four icons: rotate/fullscreen, camera, chat, and the game menu. Emotes are opened
with `Y` on a keyboard.

### Resilience

- If the PeerJS signalling cloud is briefly unreachable the game retries, and as a last resort
  starts the seed offline as host and keeps re-claiming the room id in the background, so friends
  can still join once the network recovers.
- **Two players on different networks can connect.** That needs a working TURN relay, not just
  STUN: STUN only discovers a peer's own public address, and it cannot open a path between two
  symmetric carrier NATs, which is exactly what two players on mobile data (or one on mobile data
  and one on home Wi-Fi) look like.

  The relay credential is **minted in the browser**: Metered's open relay uses
  `username = "<expiry>:rolicraft"` and `credential = base64(HMAC-SHA1(secret, username))`, which
  WebCrypto computes in a millisecond with no account and no server. The old hardcoded
  `openrelayproject` static login was retired by Metered and had silently become a no-op.

  Override it with your own account without a rebuild: `window.__rolicraftTurn = { secret, urls }`,
  or `relay.local.json` next to the page, or `bc2_ice_relay` in storage.

  **Check your own network** — paste this in the browser console on the game page:

  ```js
  await __dbg.testRelay()
  ```

  `ok: true` with a relay candidate means a friend in another city can reach you. `ok: false`
  means this particular network blocks the relay (some carriers, some office firewalls); try
  mobile data vs Wi-Fi before blaming the game. When no path can be opened at all, the room says
  so instead of sitting silently on "Connecting".
- When a guest arrives while the host is still claiming the seed room, it retries the host
  connection briefly instead of immediately dropping into offline play.
- If the host leaves, guests are told and keep playing the same world solo. Re-enter the same seed
  to host it yourself.
- Blocked CDN? The game falls back to a mirror (`jsdelivr` → `unpkg`) for the PeerJS script.

## Deploy on GitHub Pages

The workflow automatically publishes pushes to `main`. Before the first deploy, enable Pages in the repository's **Settings → Pages** and select **GitHub Actions** as the build and deployment source. The site is then available at:

https://samad-9331.github.io/rolicraft/

## Your builds are saved, including in multiplayer

A world belongs to its player, not to a room. Whatever you build is saved whether you are playing
alone or with friends:

- **The host of a room saves automatically every few seconds**, so a phone that dies mid-session
  keeps the builds. Guests keep their own local copy of the same seed.
- Leaving a room, closing the tab, backgrounding the app and locking the phone all save first.
- A room that fails to connect no longer rebuilds the world under you - your blocks stay exactly
  where they were.

**My World** reopens your locally saved world. To play multiplayer, use the title screen's
**Multiplayer** option and enter a shared seed.

> Older versions silently forced every world to *survival* and refused to save anything while in a
> room. Both are fixed.

## Install it as an app (no store, no Chrome menu digging)

Rolicraft is a full app, not just a page: it installs to the home screen, opens fullscreen with no
address bar, and keeps playing with no internet at all once it has loaded once.

**Android (Chrome or any Chromium browser)**

1. Open the site.
2. Use the browser menu: ⋮ → **Install app** (or *Add to Home screen*).
3. Confirm.

The browser shows the install prompt on its own once the page has loaded; there is no button inside
the game for it, so the options screen stays exactly as it always was.

**iPhone / iPad (Safari)**

1. Open the site **in Safari** (not a chat app's preview).
2. Tap the **Share** button.
3. Choose **Add to Home Screen**, then **Add**.

Either way you get a Rolicraft icon in the app drawer. Tapping it opens the game straight away,
fullscreen, with its own task in the recents list — so it never fights Chrome's tabs or an in-app
browser for the URL.

**Why this fixes the "it only works in one browser" mess:** an installed app has its own storage and
its own cache, and it is not affected by whatever the chat app preview did to the link. Update it with the logo long-press; the service worker fetches the new build on the next launch.

**What is used for this** (`manifest.webmanifest`, `sw.js`, `icons/`)

- `display: fullscreen`, icon set from 48 to 512, plus a maskable icon for Android's shape cropping.
- The service worker is **network-first for the game page**, so a deploy is picked up immediately and
  the cached copy is only a fallback offline. Icons and the manifest are cache-first.
- **It also heals itself.** `sw.js` carries a versioned cache name (`rolicraft-v3`), and a new worker
  announces itself from `activate()`, which makes the page clear its caches and reload once. On top
  of that, every launch quietly compares the page's build marker against the live one and reloads
  if they differ. This matters more than it sounds: a service worker whose bytes never change is
  never re-installed, so a phone can otherwise sit on a build from weeks ago no matter what the
  server serves. **Bump `CACHE` in `sw.js` on every deploy.**
- The page keeps the screen awake while playing, so an installed session does not dim mid-game.

## Seeing an old version?

Everything ships in a single `index.html`, so a cached copy means a cached *game*. Symptoms are
bugs that were already fixed, or features that are missing — on one browser only.

**Usually you no longer have to do anything.** A new build notices itself: the service worker
re-installs when `CACHE` changes, and the page compares its build marker with the server on every
launch. Both paths reload once, on their own.

- If a device is still stuck, **hold the ROLICRAFT logo on the title screen for three seconds** to
  clear this site's caches and service worker and reload from the network. It is the fastest manual
  fix and needs no computer.
- On desktop, `Ctrl`+`Shift`+`R` (`Cmd`+`Shift`+`R` on macOS) forces a fresh fetch.
- The page carries a build marker in its `<head>` (`<meta name="rolicraft-build">`), so you can always
  confirm which version a device is running by viewing source or by the long-press gesture above.
- In-app browsers (opened from a chat app) and the standalone browser keep **separate** caches, so
  the same phone can run two different builds. Link previews in chat apps also pin an old copy —
  opening the link in a real browser tab is the reliable route.

### Does multiplayer work once it is hosted?

Yes. Multiplayer runs entirely in the browser: PeerJS (WebRTC) is loaded from a CDN and the
signalling server is PeerJS's public cloud (`0.peerjs.com`, TLS on 443). Nothing talks to your own
host, so there is no backend, database or environment variable to set up.

- **Needs HTTPS** — GitHub Pages serves the site over HTTPS, and WebRTC + camera/microphone-style
  secure-context APIs require it. Both players must open the `https://` URL (not `http://`).
- **Needs the PeerJS CDN to be reachable** — if `unpkg` is blocked the game retries with the
  `jsdelivr` mirror automatically before falling back to offline play.
- **Tested from two different origins over real HTTP**: host and guest both entered seed `4242`,
  one became host and one a client, avatars synced, block edits synced both ways, chat and emotes
  arrived, and the corner status read `Room: 4242 · Seed 4242 · Online: 2 Players`.
- **Corporate/college Wi-Fi with strict firewalls** can block WebRTC. If both players are on normal
  home/mobile internet it works. If a player is behind a very restrictive NAT without TURN the
  direct link may fail — that is a network limitation, not a code bug.
