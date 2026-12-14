# Go!Boost Reels

A 5×3, 243-ways cascading slot with a boost meter, a modifier reel and free spins, built on a live-casino frontend stack: **React + TypeScript, PixiJS v8, Spine, Redux Toolkit, Storybook, WebSockets and Vite**. The theme is a mixing desk: the boost meter is a level meter, and every step up it switches on another layer of the music.

![A cascade in progress](docs/cascade.webp)

> Portfolio demo. Credits only, no real-money play. The maths is simulated, not certified.

## How it plays

- **Ways.** A symbol wins on three or more reels in a row from the left. Each matching symbol on a reel adds a way.
- **Cascades.** Winning symbols break, the rest fall, new ones drop in, until nothing wins.
- **Boost.** Each cascade in a spin climbs the meter: ×1, ×2, ×3, ×5, ×10. The step you are on multiplies the win.
- **FX reel.** Lands on every spin: nothing, a one or two step head start on the meter, or two extra wilds.
- **Free spins.** Mirror balls on reels 1, 3 and 5 award 10. The meter starts at ×2 and never drops during them.

## Run it

Node 22.

```bash
npm install
npm run dev          # game at http://localhost:5173, server running in a Web Worker
npm run server       # optional: a real WebSocket server on :8788
#   then open http://localhost:5173/?server=ws://localhost:8788
npm run storybook    # chrome components and live Pixi pieces
```

| Script | What it does |
| --- | --- |
| `npm run typecheck` | TypeScript, strict |
| `npm run lint` | ESLint (typescript-eslint strict, type-aware) and a Prettier check |
| `npm run format` | Prettier, write |
| `npm test` | Vitest: 71 tests, including a 400,000-spin RTP guard |
| `npm run rtp` | 2 million simulated spins; pass a number for more (`npm run rtp 20000000 7`) |
| `npm run build` | Type-check and production build (a static site) |
| `npm run build-storybook` | Static Storybook |

URL options:

- `?server=ws://…` connects to a WebSocket server.
- `?rules=ukgc` plays under the Great Britain rule set: a spin takes at least 2.5 seconds and cannot be cut short. The server enforces it too.
- `?spector` adds Spector.js to the debug tools (see [Debug tools](#debug-tools)).
- `?debug` opens the debug panel and shows a small panel (frame rate and four buttons that ask for a free-spins trigger, a big win, a wild drop or a long cascade) and exposes `window.__boost` (scene, store, controller). A forced result is still a real spin: the server re-spins with its own RNG until the outcome matches, and only when it was started with forcing allowed (the in-browser worker in debug mode, or `ALLOW_FORCE=1 npm run server`). A production server ignores the field, and there is a test for that.
- `?noauto` turns the quality governor off.

Server environment: `SEED=10` makes every spin reproducible (seed 10 opens with free spins, 164 with a wild drop, 407 with a big win), `ALLOW_FORCE=1`, `RULES=ukgc`.

## Debug tools

Add `?debug` to any URL, local or live (https://www.deme.codes/games/casino/go-boost-reels/play?debug), or press the debug key, <kbd>`</kbd> (left of 1), on any page: it reloads with `?debug`. Once the tools are on, the same key hides and shows every debug panel; they keep measuring while hidden. `?debug=hidden` loads them out of sight, ready for the key. A panel opens on the right:

| | |
| --- | --- |
| **Stats** | Frame rate (and the worst frame), frame time with a graph, CPU time inside `renderer.render`, and per frame: draw calls, triangles, shader and texture binds, render-target switches, texture and buffer uploads. Then GPU textures and their estimated memory, scene size (objects, how many are drawn, by kind), interactive objects, renderer, resolution, GPU and JS heap. Loading: time from navigation to playable and to DOM ready, JS and other bytes downloaded (compressed; textures load in PixiJS's worker, so they are under GPU textures), and long main-thread tasks over 50 ms. |
| **Time** | Pause, step one frame, slow motion. Moves the Pixi ticker, the shared ticker and GSAP together. |
| **Draw** | Boxes over everything that draws, coloured by kind (sprite, text, graphics, mesh, particles, Spine), and every hit area in red, perspective included. Renderer resolution, to see what fill rate costs. |
| **Inspect** | The scene graph and the texture list (biggest first) in the console; the frame saved as a PNG; the game's own state. |
| **Spector.js** | `?spector` starts [Spector.js](https://spector.babylonjs.com) before PixiJS creates its WebGL context; "Capture one frame" lists every GL call with its state, shader source, textures and the framebuffer after each draw. |
| **PixiJS DevTools** | The page registers with the [PixiJS DevTools](https://chromewebstore.google.com/detail/pixijs-devtools/aamddddknhcagpehecnhphigffljadon) extension: scene tree, live properties, textures and render instructions in a Chrome DevTools tab. |
| **Game** | Quality (HD/Lite) and a log of the game state, plus forced results. |

Draw calls are counted by wrapping the WebGL context's draw methods (PixiJS v8 has no counter), so they include everything: the batcher, filters, masks, render textures and Spine. None of it is in the bundle a player downloads: `src/debug` loads with a dynamic import only when the URL asks for it.

## Documentation

| | |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layers, who owns which state, one spin step by step, the scene |
| [docs/protocol.md](docs/protocol.md) | Every message between client and server, with examples |
| [docs/math.md](docs/math.md) | Paytable, strips, features, return to player and how it is measured |
| [docs/compliance.md](docs/compliance.md) | Rule sets per market, which rule is enforced where, what is missing |
| [docs/performance.md](docs/performance.md) | Budgets, measurements, how to measure |
| [docs/adr](docs/adr) | Eight short decision records: what was chosen, what else was considered |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Conventions and how to add a rule, a message or a component |
| [CHANGELOG.md](CHANGELOG.md) | What changed, by version |

## Architecture

```
src/engine/     the game, as pure TypeScript: no DOM, no Pixi, no timers
  config.ts       symbols, reel strips, paytable, boost ladder, modifier odds, limits
  spin.ts         one spin as a pure function: land, modifier, pay, cascade, repeat
  server.ts       wallets, bet validation and free-spin state per player
  jurisdiction.ts rule sets per market: minimum spin time, whether a spin can be skipped
  protocol.ts     the JSON messages (HELLO, SPIN, RESET / WELCOME, SPIN_RESULT, REJECTED) and their parsers
  rng.ts          one interface, two generators: crypto for play, seeded for tests
  worker.ts       the server class in a Web Worker, for the static build
server/         the same server class behind a WebSocket (Node, `ws`)
src/net/        transport: WebSocket with reconnect, or the worker; the game cannot tell which
src/state/      Redux Toolkit slice: what the React chrome shows, nothing per-frame
src/game/       controller (replays each result as scene moves, sound and store updates), celebration rules, audio
src/scene/      PixiJS: reels, boost meter, modifier reel, particles, win banner, layout
src/ui/         React chrome, presentational only, so every piece renders in Storybook
blender/        the symbol models and render script
scripts/        atlas packer, RTP simulator
```

The rule that shapes everything: **the server decides, the client animates.** A spin is one request and one reply. The reply carries the whole outcome (landed grid, modifier, every cascade step with its cleared cells and next grid, the new balance), and the browser only plays it back. The server class is the same object in the Worker and behind the WebSocket, so moving to a real backend changes one URL.

## What to look at

| Area | Where | Notes |
| --- | --- | --- |
| Maths | `src/engine/spin.ts`, `config.ts` | A spin is a pure function of the stake and the RNG. Money is whole cents and pays are whole hundredths of the bet, so there is no floating-point rounding anywhere. |
| Server | `src/engine/server.ts` | Validates the bet against the ladder and the balance, ignores the bet a client sends during free spins, caps a spin and a feature at 5,000× the bet. |
| Reels | `src/scene/Reels.ts` | A spinning reel is one `TilingSprite` scrolling a pre-smeared strip: motion blur with no filter pass. Cascades run on pooled sprites behind a single mask. Symbols squash as they land; winners lift out of the mask, pop, glow in their own colour and get one light sweep from a 12-line fragment shader (HD only, and only while a win shows). When two scatters are in, the last reel spins on under a pulsing frame. |
| Win sequence | `src/scene/WinBanner.ts`, `SlotScene.celebrate` | One count-up that escalates: the title slams from Big to Mega to Epic as the counter passes 15×, 40× and 100× the bet, each step with its own coin shower, camera punch and fanfare over a dimmed stage. A second press skips to the total. |
| Set | `blender/set.py`, `scripts/pack-set.py` | The night-studio backdrop (out of focus on purpose, 15 KB) and the brushed-metal reel frame (a nine-slice, 9 KB) are rendered headless like the symbols. The backdrop drifts a few pixels against the pointer. |
| Controller | `src/game/controller.ts` | One `async` function reads top to bottom as the round: modifier, reel stops, wild stamps, cascades, celebration, feature. |
| Music sync | `src/game/audio.ts` | All sound is synthesised. A look-ahead scheduler plays a four-bar loop in five layers; each boost step adds a layer, and each reel touches down on an eighth note. |
| Layout | `src/scene/layout.ts` | One pure function of the canvas size. Tested against nine screens from a 360 px phone to an ultrawide. |
| Symbols | `blender/symbols.py`, `scripts/pack-symbols.py` | Modelled procedurally and rendered headless with Cycles (`pip install bpy`), then packed into one atlas in two sizes. |
| Stories | `src/stories/` | Every chrome component from props, plus the boost meter and modifier reel as live Pixi stories. |

![The eleven symbols](docs/symbols.webp)

## Maths model

Measured by `npm run rtp 20000000 7`: 20 million paid spins, with every free-spin feature they trigger, played through the real `SlotServer` class with a seeded RNG.

| | |
| --- | --- |
| Return to player | **95.98%** (base game 76.83%, free spins 19.16%) |
| Hit rate | 42.4% of spins win something |
| Free spins | 1 in 212 spins, 40.6× the bet on average |
| Volatility | 4.46 (standard deviation of one round, in bets) |
| Biggest round seen | 1,640× the bet (cap: 5,000×) |

Round sizes: nothing 57.6%, under 1× 22.6%, 1–2× 7.8%, 2–5× 7.9%, 5–10× 2.7%, 10–25× 1.0%, 25–50× 0.23%, 50–100× 0.12%, 100×+ 0.03%.

Change a number in `config.ts`, run `npm run rtp`, and the report shows what it did. A shorter run is part of the test suite, so a paytable edit that moves the return fails CI.

## Tests and checks

`npm test` runs 71 tests in under ten seconds, all in Node:

- **Maths:** ways evaluation on hand-built grids, cascade refill, reel-strip rules, 20,000-spin invariants (totals, boost steps, modifiers, cap), and the RTP guard.
- **Server:** stake and win, bets off the ladder, an empty wallet, a whole free-spin feature (no stake, bet locked, boost kept, total reported once), reconnect resume, forced results only when allowed, and the pace rule on a fake clock.
- **Protocol:** malformed and unknown messages are dropped at both ends; unknown fields never reach the server.
- **Controller:** on a fake clock with a stand-in scene and server: one request per spin, the server's balance adopted at the end, skip allowed or ignored by rule set, a paid spin held for 2.5 seconds under the UKGC rules.
- **Celebration rules, store reducers, layout on nine screens, frame-rate governor.**

`npm run lint` is ESLint with typescript-eslint's strict, type-aware preset, plus Prettier. GitHub Actions runs types, lint, tests and the production build on every push.

## Performance

Production build, headless Chrome at 1440 × 900: **289 KB** of JS and CSS (gzip) and **142 KB** of images and fonts before the first frame, no audio files, Spine loaded after it. Frame rate on real phones has not been measured yet. Budgets, method and the full list of what keeps it fast are in [docs/performance.md](docs/performance.md).

## Player safety

- A spin that returns no more than it cost is not presented as a win: no jingle, no banner, no fanfare.
- No autoplay and no turbo, in any rule set. Under the default rules a second press skips the waits; it never changes the result. Under the UKGC rules it does nothing, and a spin takes at least 2.5 seconds (the server refuses a faster one).
- Balance, bet and win are always on screen, and the rules dialog states the return, hit rate and win cap.

More in [docs/compliance.md](docs/compliance.md).

## Assets and licences

See [ASSET_LICENSES.md](ASSET_LICENSES.md). Short version: symbols, backdrop and frame are original (modelled and rendered for this project), sound is synthesised in code, fonts are OFL, and the Spine coin is Esoteric Software's sample.

## Shared code

This is the second game in a series with [Crystal Rush](https://github.com/zedysh/pixijs-crystal-rush), a roulette. The two repositories keep a declared list of identical files (tooling, RNG, frame-rate governor, Spine loader) and share the design of the transport, particles and win banner. Why it is two repositories for now, and what moves into a shared package next, is in [ADR 7](docs/adr/0007-two-repos-shared-modules.md).

## Next steps

- One workspace with Crystal Rush and the shared modules as packages.
- Frame rate and memory measured on real phones, recorded in `docs/performance.md`.
- A player session and an idempotent spin request, so a dropped connection can ask what happened.
- Playwright visual tests per game state, with the seeded server as the fixture.
- An original Spine character for the wild.
- Recorded stems in place of the synthesised music layers.
