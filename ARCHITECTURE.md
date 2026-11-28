# Architecture

How Go!Boost Reels is put together, and the rules that keep it that way. For the reasons behind each choice, see the decision records in [docs/adr](docs/adr).

## The one rule

**The server decides, the client animates.** A spin is one request and one reply. The reply carries the whole outcome: the landed grid, the modifier, every cascade with its cleared cells and next grid, the win and the new balance. The browser plays it back. Nothing in `src/game`, `src/scene` or `src/ui` ever picks a symbol or works out a win.

## Layers

```mermaid
flowchart LR
  subgraph Browser
    UI["ui/ · React chrome<br/>spin, bet, balance, rules"]
    Store["state/ · Redux Toolkit<br/>settled facts only"]
    Ctl["game/ · controller<br/>plays a result back"]
    Scene["scene/ · PixiJS<br/>reels, meter, effects"]
    Net["net/ · transport"]
  end
  subgraph Server["Game server (Node, or a Web Worker in the demo)"]
    Eng["engine/ · maths, RNG, rules, server"]
  end
  UI -- "player actions" --> Ctl
  Store -- "selectors" --> UI
  Ctl -- "dispatches facts" --> Store
  Ctl -- "calls moves, awaits them" --> Scene
  Ctl <--> Net
  Net <-- "JSON messages" --> Eng
```

| Folder | What lives there | May import |
| --- | --- | --- |
| `src/engine` | The game as pure TypeScript: maths model, one spin as a function, rule sets, message types, the server. No DOM, no PixiJS, no timers. | nothing outside `engine` |
| `src/net` | The transport: a WebSocket with reconnect, or the same server in a Web Worker. | `engine` (types and parsers) |
| `src/state` | The Redux Toolkit slice. | `engine` |
| `src/game` | The controller that plays a result back, and the audio engine. | `engine`, `net`, `state`, `scene` (types and calls) |
| `src/scene` | Everything PixiJS: reels, boost meter, modifier reel, particles, win banner, layout, textures, theme. | `engine` (types and constants for drawing) |
| `src/ui` | React components. Presentational: props in, callbacks out, no store access. | `engine` (constants, formatting), `state` (types) |
| `server`, `scripts` | The Node entry point for the server, and the RTP simulator. | `engine` |

Two things are deliberately **not** allowed: `engine` importing anything from the browser side, and `ui` or `scene` talking to the transport.

## Who owns which state

| State | Owner | Why |
| --- | --- | --- |
| Phase, balance, bet, the win counted so far, boost step, free-spin counters, the rule set | Redux store | The chrome reads it, and it changes a few times a spin. |
| Sound and quality settings, the chosen bet | Redux store, saved to `localStorage` | |
| Reel positions, symbols in flight, count-up value, particles, the equaliser | The scene | It changes every frame. In Redux it would re-render React 60 times a second for nothing. |
| The wallet, free-spin state, the RNG, the rule set in force | The server | The client must not be able to change them. |

One client-side prediction exists: when the player presses spin, the stake leaves the balance on screen at once (`spinStarted`), before the server answers. If the server refuses, `rejected` puts the server's balance back. When the spin ends, `settled` adopts the server's balance, whatever the client had shown.

## One spin

```mermaid
sequenceDiagram
  participant P as Player
  participant C as Controller
  participant S as Server
  participant V as Scene
  P->>C: spin
  C->>V: startSpin()
  C->>S: SPIN (bet)
  S->>C: SPIN_RESULT (the whole outcome, new balance)
  C->>V: await landModifier()
  loop five reels, left to right
    C->>V: stopReel(), on an eighth note of the music
  end
  C->>V: await stampWilds() (if the modifier added any)
  loop each cascade in the outcome
    C->>V: await playStep()
    C->>C: win counter and boost step to the store
  end
  C->>V: await celebrate() (only from 5× the bet)
  Note over C: hold until the rule set's minimum spin time has passed
  C->>C: settled: adopt the server's balance, phase idle
```

`present()` in [`src/game/controller.ts`](src/game/controller.ts) is that diagram as one `async` function, read top to bottom. Three things shape it:

- **It is a replay.** Every value comes from the `SPIN_RESULT`. The controller's only freedom is timing.
- **The rule set limits timing too.** A paid spin is held until `rules.minSpinMs` has passed since it started, and a second press only skips the waits when `rules.allowSkip` is true. The server enforces the same pace on its side (see [docs/compliance.md](docs/compliance.md)).
- **Free spins play themselves.** While a feature is running, the end of one spin queues the next. The server ignores the bet a client sends during a feature and plays it at the bet that triggered it.

## The scene

`SlotScene` owns the PixiJS `Application` and these layers, back to front:

| Layer | Contents | Notes |
| --- | --- | --- |
| backdrop | The rendered studio | Drifts a few pixels against the pointer (HD). |
| tint, feature glow, equaliser | `Graphics` | The equaliser bars bounce on the music's eighth notes. |
| world | Reel frame, `Reels`, `BoostMeter`, `ModifierReel` | One container, so the camera punch scales it as a unit. |
| `Particles` | Coins, sparks | One `ParticleContainer`, pooled, capped by a budget. |
| popups, dimmer | Win amounts, the dark sheet behind a big win | |
| `WinBanner` | Spine coin, title, `BitmapText` count-up | |

A reel that is spinning is a single `TilingSprite` scrolling a pre-smeared strip, so motion blur costs no filter pass. Symbols are pooled sprites behind one mask. Winners are lifted out of the mask into their own layer so they can pop, glow and share one shine filter pass.

React mounts the scene once, from an effect in `App.tsx`. PixiJS v8 initialises asynchronously and throws if it is destroyed half way, which is what React's StrictMode does in development (mount, unmount, mount). `SlotScene.destroy()` therefore chains onto the init promise.

Layout is one pure function, `computeLayout(width, height)` in `scene/layout.ts`, tested on nine screen sizes.

## Sound

There are no audio files. `src/game/audio.ts` synthesises every effect with the Web Audio API and runs a five-layer loop on a look-ahead scheduler. Each step up the boost meter fades in another layer, and each reel's touchdown is scheduled onto the next eighth note, which is why the controller asks the music how long until the next beat before stopping a reel.

## Extension points

- **A maths change**: edit `engine/config.ts`, run `npm run rtp`. The report shows the new return; `rtp.test.ts` fails if it moved out of band.
- **A new rule set**: add it to `engine/jurisdiction.ts`. A new limit needs a field there, enforcement in `engine/server.ts`, the matching behaviour in the controller, and a row in `docs/compliance.md`.
- **A new symbol**: `SYMBOLS` and `PAYTABLE` in `config.ts`, a model in `blender/symbols.py`, re-pack the atlas.
- **A real backend**: implement the messages in [docs/protocol.md](docs/protocol.md) and open the game with `?server=wss://…`. The Web Worker is not shipped in that case.

## Known gaps

No player session over the WebSocket (the dev server issues a new id per connection, so the resume logic the server class has is only exercised by tests), no currency or localisation, no autoplay (deliberately), no session time or net position display, and the art is not yet shipped as GPU-compressed textures. `README.md` has the roadmap.
