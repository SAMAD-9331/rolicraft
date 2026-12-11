# Tests

Two layers. Both run against the shipping `index.html` - no copies, no mocks of the game itself.

## 1. Static checks (fast, no browser)

    node tests/static.js

Parses the page, checks every inline script block compiles, and asserts that the
features below are actually present in the code that ships.

## 2. Real browser tests (needs the harness)

    node tests/browser.js

Runs the real page in headless Chromium and drives it with real taps: create a
world, build blocks, leave a room, reload, reopen the saved world, and check that
the blocks are still there and that a room was opened.

Setting up Chromium in a bare container: it needs NSS/NSPR shared libraries that
are often absent. `tests/browser.js` explains the stub approach used here.

## What these caught

Bugs that every mock-based test missed, because mocks answered questions the real
browser answers differently:

- `netInit is not defined` - a boot crash that made the page unplayable.
- Invite links carrying `seed=0` instead of the real seed.
- "Copy Invite Link" refusing to work while standing in a world.
- A blocked CDN freezing the player on "Building terrain..." forever.
- **Builds made in a multiplayer room never being saved** (`worldSnapshot`/
  `saveGame` bailed out on `MULTI`).
- **Saved worlds opening without a room** (`w_card` never joined one).
- `setMode()` silently forcing every saved world to survival.
