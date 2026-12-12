# rolicraft

Browser-based Rolicraft game with **seed-based multiplayer** — no server of our own, just PeerJS/WebRTC.

## Play

Open `index.html` in a browser, or host the file on any static host such as Vercel. Everything — engine, textures, audio, world generation — is inlined in
that one file, so `index.html` is the only file you need to deploy.

## Multiplayer: same seed = same world

1. Tap **Create New World** and enter a seed (a word or a number). Leave it empty for a random one.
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
https://your-site.vercel.app/?seed=Dragon#seed=-1323778541
```

- The readable part (`?seed=Dragon`) is the seed text, so the link still means something to a human.
- The hash (`#seed=...`) is the already-resolved number, so the numeric seed always wins even if the
  hashing ever changes.
- Manual joining also works: **Create New World → Join with Invite Link**, paste the link (or just
  type `Dragon`), and you join the same room.

### Room chat & emotes

- **Chat button** in the top HUD (or `T` on a keyboard) opens the room chat box. Type a message and
  hit Enter / Send — every player in the room sees it in the chat log at the bottom-left and as a
  speech bubble above the sender's character.
- **Emote button** in the top HUD (or `Y`) opens the emote wheel: 12 emotes (wave, laugh, love, nice,
  wow, sad, fire, party, sleep, deal, dance, angry). The emote pops above your avatar for everyone.
- The "typing..." hint shows when another player is composing a message.
- Chat is relayed by the host, so with 3+ players everyone sees every message.
- Chat and emotes only work inside a room; singleplayer just tells you to create a world first.

### Other controls

- **Rotate / fullscreen button** in the top HUD: first tap goes fullscreen in landscape, the next
  tap flips to portrait, the third drops back out. It sits on the HUD rather than in Options because
  it is something you reach for while playing, not a setting.
- Double-tap the game title / leave button — leave the room.

### Options screen

Options is five rows and nothing else: render distance, FOV, sensitivity, sound, and the shader
preset, plus New World and Done. Auto jump, split controls, view bobbing, wind, fancy leaves,
weather, day/night cycle and coordinates used to be another eight grey buttons; they are now fixed
at the values almost everyone left them on (all on, except coordinates), pinned in code so a stored
save cannot flip them back. Render scale is fixed at 200% (the renderer still lowers it on its own
if a device cannot keep up, and restores it when frames are comfortable), and the block texture
atlas always ships built in, so no world ever loads with half-replaced textures.

### The in-game HUD

The top row is three icons: rotate/fullscreen, chat, and the game menu. Camera mode and emotes used
to sit there too; they are now worded rows in the game menu (`Camera: First Person` /
`Camera: Third Person` and `Emotes`), which is where you are already looking when you want them.

### Resilience

- If the PeerJS signalling cloud is briefly unreachable the game retries, and as a last resort
  starts the seed offline as host and keeps re-claiming the room id in the background, so friends
  can still join once the network recovers.
- **Two phones on mobile data can connect.** That needed a TURN relay, not just STUN: STUN only
  discovers a peer's own public address, and it cannot open a path between two symmetric carrier
  NATs, which is exactly what two players on mobile data look like. The ICE list therefore carries
  PeerJS's free relay (UDP and TCP) alongside the STUN servers. Before this, both players silently
  fell back to a one-player "offline host" while each believed they were online.
- If the host leaves, guests are told and keep playing the same world solo. Re-enter the same seed
  to host it yourself.
- Blocked CDN? The game falls back to a mirror (`jsdelivr` → `unpkg`) for the PeerJS script.

## Deploy on Firebase Hosting

The repo already contains a working `firebase.json`, so this is all you need:

```bash
npm install -g firebase-tools
firebase login
firebase init hosting      # choose the existing project, public dir = "." (a dot)
firebase deploy --only hosting
```

You get `https://<project>.web.app` (and `.firebaseapp.com`) with free SSL.

**About the 6.1 MB file size:** Firebase Hosting allows **2 GB per file**, so 6.1 MB is fine
(~0.3% of the limit). The only blocked extensions are `.exe`, `.dll`, `.bat`, `.apk` and `.ipa` —
`.html` is not one of them. Firebase also Brotli/gzip-compresses `text/html` on the fly, so the
download is about **3 MB** instead of 6.1 MB.

The included `firebase.json` also serves the game on `/join` and `/play`, so an invite can look like:

```
https://your-project.web.app/join?seed=Dragon#seed=-1323778541
```

### Firebase notes

- Firebase Hosting is **static only** — that is exactly what this game needs, so no Cloud Functions,
  no billing plan, and no Firebase SDK are required. Everything (PeerJS signalling, WebRTC, chat)
  runs client-side.
- The Spark (free) plan blocks certain **executable** file types. A `.html` game is not affected.
- Free quota is 10 GB stored / 10 GB transferred per month, which is plenty for a small group.
- `firebase.json` sends `Cache-Control: no-cache, must-revalidate` for HTML, so a redeploy is picked up
  on the next load instead of a phone serving a stale build.

## Your builds are saved, including in multiplayer

A world belongs to its player, not to a room. Whatever you build is saved whether you are playing
alone or with friends:

- **The host of a room saves automatically every few seconds**, so a phone that dies mid-session
  keeps the builds. Guests keep their own local copy of the same seed.
- Leaving a room, closing the tab, backgrounding the app and locking the phone all save first.
- A room that fails to connect no longer rebuilds the world under you - your blocks stay exactly
  where they were.

**A saved world is a multiplayer world too.** Tap **My World** and it enters the room for that
world's seed the same way *Create New World* does, so you can invite friends to a world you have
been building for days. The local save loads first, so your builds are there immediately.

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

## Deploy on Vercel

Import the repository, keep the framework preset as **Other**, and deploy. `index.html` is served
at the site root; no build step and no environment variables are required.

### Does multiplayer work once it is hosted?

Yes. Multiplayer runs entirely in the browser: PeerJS (WebRTC) is loaded from a CDN and the
signalling server is PeerJS's public cloud (`0.peerjs.com`, TLS on 443). Nothing talks to your own
host, so there is no backend, database or environment variable to set up.

- **Needs HTTPS** — Vercel gives you HTTPS automatically, and WebRTC + camera/microphone-style
  secure-context APIs require it. Both players must open the `https://` URL (not `http://`).
- **Needs the PeerJS CDN to be reachable** — if `unpkg` is blocked the game retries with the
  `jsdelivr` mirror automatically before falling back to offline play.
- **Tested from two different origins over real HTTP**: host and guest both entered seed `4242`,
  one became host and one a client, avatars synced, block edits synced both ways, chat and emotes
  arrived, and the corner status read `Room: 4242 · Seed 4242 · Online: 2 Players`.
- **Corporate/college Wi-Fi with strict firewalls** can block WebRTC. If both players are on normal
  home/mobile internet it works. If a player is behind a very restrictive NAT without TURN the
  direct link may fail — that is a network limitation, not a code bug.
