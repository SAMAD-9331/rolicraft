# rolicraft

Browser-based Rolicraft game with **seed-based multiplayer** — no server of our own, just PeerJS/WebRTC.

## Play

Open `index.html` (or `rolicraft.html`, an identical copy) in a browser, or host the file on any
static host such as Vercel. Everything — engine, textures, audio, world generation — is inlined in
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

### Controls added for multiplayer

- `T` — send a chat message to the room.
- Double-tap the game title / leave button — leave the room.

### Resilience

- If the PeerJS signalling cloud is briefly unreachable the game retries, and as a last resort
  starts the seed offline as host and keeps re-claiming the room id in the background, so friends
  can still join once the network recovers.
- If the host leaves, guests are told and keep playing the same world solo. Re-enter the same seed
  to host it yourself.
- Blocked CDN? The game falls back to a mirror (`jsdelivr` → `unpkg`) for the PeerJS script.

## Deploy on Vercel

Import the repository, keep the framework preset as **Other**, and deploy. `index.html` is served
at the site root; no build step and no environment variables are required.
