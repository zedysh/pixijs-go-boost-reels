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

```bash
npm install
npm run dev          # game at http://localhost:5173, server running in a Web Worker
npm run server       # optional: a real WebSocket server on :8788
#   then open http://localhost:5173/?server=ws://localhost:8788
npm test             # 41 tests, about 7 s
npm run rtp          # 2 million simulated spins; pass a number for more
npm run lint         # ESLint + Prettier
npm run storybook    # chrome components and live Pixi pieces
```

URL options: `?server=ws://…` connects to a WebSocket server, `?noauto` turns the quality governor off, `?debug` shows a small panel (frame rate and four buttons that ask for a free-spins trigger, a big win, a wild drop or a long cascade) and exposes `window.__boost` (scene, store, controller). A forced result is still a real spin: the server re-spins with its own RNG until the outcome matches, and only when it was started with forcing allowed (the in-browser worker in debug mode, or `ALLOW_FORCE=1 npm run server`). A production server ignores the field, and there is a test for that. `SEED=10 npm run server` makes every spin reproducible (seed 10 opens with free spins, 164 with a wild drop, 407 with a big win).

## Architecture

```
src/engine/     the game, as pure TypeScript: no DOM, no Pixi, no timers
  config.ts       symbols, reel strips, paytable, boost ladder, modifier odds, limits
  spin.ts         one spin as a pure function: land, modifier, pay, cascade, repeat
  server.ts       wallets, bet validation and free-spin state per player
  protocol.ts     the JSON messages (HELLO, SPIN, RESET / WELCOME, SPIN_RESULT, REJECTED)
  rng.ts          one interface, two generators: crypto for play, seeded for tests
  worker.ts       the server class in a Web Worker, for the static build
server/         the same server class behind a WebSocket (Node, `ws`)
src/net/        transport: WebSocket with reconnect, or the worker; the game cannot tell which
src/state/      Redux Toolkit slice: what the React chrome shows, nothing per-frame
src/game/       controller (sequences each result into scene moves, sound and store updates), audio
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

- `npm test` (Vitest): ways evaluation by hand-built grids, cascade refill, reel-strip rules, 20,000-spin invariants (totals, boost steps, modifiers, cap), a full free-spin feature through the server, bet validation, the store reducers, the layout on nine screens, and the RTP guard.
- `npm run lint`: ESLint (typescript-eslint, React hooks rules) and Prettier.
- GitHub Actions runs types, lint, tests and the production build on every push.

## Performance

Measured on the production build.

| | |
| --- | --- |
| JS + CSS before the first frame (gzip) | 288 KB |
| Images and fonts before the first frame | 142 KB at 1×, about 195 KB at 2× |
| Audio files | 0 (synthesised) |
| Loaded after the first frame | Spine runtime (57 KB gzip) and its coin, only needed for a big win |

- The HTML paints a splash before any script runs.
- PixiJS runs with `skipExtensionImports`: only events and filters are registered, and only the WebGL back end is fetched (it is `modulepreload`ed).
- The symbol atlas ships at two sizes and the scene picks by device pixels per cell.
- A reel that is spinning is one quad. Particles are one `ParticleContainer` with a recycled pool. Nothing allocates per frame.
- A quality governor watches the frame rate and offers Lite (1× resolution, no MSAA, fewer particles, no equaliser) once if HD stays under 42 fps.

## Player safety

- A win that does not beat the stake gets no banner and no fanfare, only the cascade's own feedback.
- No autoplay and no turbo. Pressing spin again while the reels turn skips the waits; it never changes the result.
- Balance, bet and win are always on screen, and the rules dialog states the return, hit rate and win cap.

## Assets and licences

See [ASSET_LICENSES.md](ASSET_LICENSES.md). Short version: symbols, backdrop and frame are original (modelled and rendered for this project), sound is synthesised in code, fonts are OFL, and the Spine coin is Esoteric Software's sample.

## Shared code

`src/net/transport.ts`, `src/scene/Particles.ts`, `src/scene/spineCoin.ts` and the win banner are lifted from [Crystal Rush](https://github.com/zedysh/pixijs-crystal-rush), the roulette game in the same series. They are kept free of game-specific imports so they can move into a shared workspace package; that move is the next step.

## Next steps

- Shared workspace packages for the transport, particles, banner and chrome.
- Playwright visual tests per game state, with the seeded server as the fixture.
- An original Spine character for the wild.
- Frame rate and memory measured on real phones, recorded here.
- Recorded stems in place of the synthesised music layers.
