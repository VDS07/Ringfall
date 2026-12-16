# Ringfall

A two-player arena duel that runs entirely in the browser. Collect orbs, dash
your rival to steal a point, and stay inside the ring while it closes in.

Play solo against the bot, two players on one keyboard (WASD vs arrows), or a
party of up to ten people with a room code.

No backend, no database, no accounts, no build step. It is plain HTML, CSS and
JavaScript served as static files.

---

## Deploy to Vercel

### Option A — drag and drop (fastest)

1. Go to <https://vercel.com/new>.
2. Drag the whole `ringfall` folder onto the page.
3. Framework preset: **Other**. Build command: none. Output directory: `.`
4. Deploy. You get a URL like `ringfall.vercel.app`.

### Option B — from the command line

```bash
npm i -g vercel
cd ringfall
vercel
vercel --prod
```

### Option C — from GitHub

Push this folder to a repository, then import it at <https://vercel.com/new>.
Framework preset **Other**, no build command, no output directory.

`vercel.json` is already included. It turns on clean URLs and marks the JS and
CSS as revalidate-always so a redeploy is never served stale from a browser
cache. No build step is configured, because there is nothing to build.

---

## How to play

| | |
|---|---|
| **Move** | Player 1 `W A S D`, Player 2 `← ↑ ↓ →` |
| **Dash** | Player 1 `Space`, Player 2 `Enter` (`Shift` also dashes for either player in a local duel) |
| **Orb** | +1 point |
| **Golden orb** | +3 points |
| **Dash into a rival** | Steals 1 point from them |
| **Outside the closing ring** | Burns a point every 1.15 s |

The ring shrinks for the whole match. First to the target score wins; if nobody
gets there before the clock runs out, the highest score wins, and a tie goes to
sudden death.

The target scales with the number of players: 38 points in a duel, 16 in a
ten-player party.

---

## Modes

- **Solo** — you against a bot that gets sharper as the match goes on.
- **Local duel** — two humans, one keyboard, WASD against the arrow keys.
- **Party** — host a room and share the five-character code, or paste a code to
  join. Up to ten players, each in their own browser, anywhere in the world.

### How the party mode works without a server

The host's browser *is* the server. The game uses [PeerJS](https://peerjs.com/)
to open a WebRTC data channel between browsers. The peer id is derived from the
room code (`ringfall-v1-` plus the code), so anyone holding the code can connect
directly with no lookup service of our own.

The host runs the authoritative simulation and broadcasts a snapshot 20 times a
second. Each client sends only its own input and interpolates between snapshots,
so a guest on a slow connection still sees smooth movement.

PeerJS is vendored at `js/vendor/peerjs.min.js`, so the game does not depend on
a CDN staying up.

**Caveat worth knowing:** PeerJS's free cloud broker is used only for the
initial handshake. It is fine for casual play, but it is a shared public service
with no uptime guarantee. If party mode ever fails to connect, that broker is
the first thing to check. Everything else — solo, local duel, and an
already-connected party — keeps working regardless.

---

## Leaderboard

Scores are stored in the browser's `localStorage`, per browser and per device.
There is no server and no shared global leaderboard, by design: it keeps the
game free to host and means there is nothing to moderate. The menu shows your
best score from this browser, and **Hall of fame** lists your top twelve.

Clearing site data clears the scores.

---

## Local development

Any static file server works:

```bash
python3 -m http.server 8000
# then open http://127.0.0.1:8000
```

Opening `index.html` directly from the filesystem also works, except party mode,
which needs an `http://` or `https://` origin for WebRTC.

---

## Project layout

```
ringfall/
  index.html            all four screens: menu, party lobby, game, results
  css/style.css         the whole design system
  js/util.js            helpers, storage, keyboard input
  js/fx.js              WebAudio sound effects, no audio files
  js/game.js            the simulation: physics, orbs, ring, scoring
  js/renderer.js        canvas rendering, the menu's idle arena art
  js/net.js             PeerJS rooms, host/client messaging
  js/ui.js              screens, standings, feed, results, hall of fame
  js/main.js            wiring, the game loop, match lifecycle
  js/vendor/peerjs.min.js   vendored PeerJS
  assets/favicon.svg
  vercel.json
```

---

## Adding Google AdSense later

The site is static, so AdSense drops in without touching the game logic.

1. Get your publisher id from AdSense (`ca-pub-XXXXXXXXXXXXXXXX`).
2. Add the loader to `<head>` in `index.html`:

   ```html
   <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-XXXXXXXXXXXXXXXX" crossorigin="anonymous"></script>
   ```

3. Put ad units where they do not interrupt play. The menu screen and the
   results screen are the only sensible places — never over the arena, and
   never inside the lobby while someone is waiting for a code.
4. AdSense requires a real privacy policy and a consent banner for EU/UK
   traffic. Add `privacy.html` before you apply, or the review will be rejected.

Do not place ads on the game screen itself: a misclick during a dash is a
policy violation waiting to happen, and it will hurt the game more than the ad
revenue helps.

---

## Licence

The game code and art are original. Fonts are loaded from Google Fonts under the
SIL Open Font Licence (Anton, Space Grotesk, JetBrains Mono). PeerJS is MIT.
