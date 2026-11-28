# Contributing

## Set up

Node 22 and npm.

```bash
npm install
npm run dev          # http://localhost:5173, game server in a Web Worker
```

## Before you push

```bash
npm run typecheck    # TypeScript, strict
npm run lint         # ESLint (typescript-eslint strict, type-aware) + Prettier check
npm test             # Vitest, including a 400,000-spin RTP guard
npm run build        # production build
```

CI runs the same four on every push and pull request. `npm run format` fixes formatting.

## How the code is laid out

Read [ARCHITECTURE.md](ARCHITECTURE.md) first. The short version:

- `src/engine` is the game. Pure TypeScript, no DOM, no PixiJS. If it decides an outcome or touches money, it goes here and it gets a test.
- `src/scene` draws. It is handed every number it shows.
- `src/game/controller.ts` is the only place that knows the order things happen in. It replays a server result; it never computes one.
- `src/ui` components take props and call callbacks. They do not read the store, so each one renders in Storybook.

## Conventions

- **Money is whole cents.** Type it `Cents`. Format it with `formatCents` at the edge. No floats, no `toFixed` on an amount.
- **Pays are hundredths of the bet** in the paytable. Bets are multiples of 20 cents and pays are multiples of 5, so every win is a whole number of cents.
- **Times are milliseconds** in the engine, the protocol and the controller, **seconds** in GSAP and Web Audio calls. Name a variable `…Ms` when it could be mistaken.
- **Randomness** comes from an `Rng` passed in. Never `Math.random()` in `src/engine`. In the scene `Math.random()` is fine for looks (a particle's spin), never for anything the player is paid on.
- **Comments say why**, and give units and invariants. A comment that repeats the line below it gets deleted. Exported functions and types get a `/** … */` block.
- **No per-frame work in React or Redux.** Anything that changes every frame belongs to the scene.
- **Every scene part cleans up after itself**: kill its tweens, remove its listeners, destroy its children. Textures cut from a shared atlas are not destroyed with the sprite.
- **Promises are awaited or explicitly `void`ed.** The linter enforces it; in a round sequence an accidental un-awaited step is a race.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`).

## Adding things

| To add | Touch | Then |
| --- | --- | --- |
| A maths change | `engine/config.ts` | Run `npm run rtp 20000000 7`, update `docs/math.md` and the README with the new figures. `rtp.test.ts` guards the band. |
| A server message | `engine/protocol.ts` (type, parser), `engine/server.ts`, `game/controller.ts` | Document it in `docs/protocol.md`; the exhaustive `switch` in the controller will not compile until it is handled. |
| A jurisdiction rule | `engine/jurisdiction.ts`, `engine/server.ts`, `game/controller.ts` | A server test, a controller test and a row in `docs/compliance.md`. |
| A chrome component | `src/ui/components.tsx`, a story in `src/stories` | Props only. Keyboard focus must be visible. |
| A visual effect | `src/scene` | Pool anything created more than once a second; check Lite mode. |

## Pull request checklist

- [ ] Types, lint, tests and build pass locally
- [ ] New rules or money code has tests
- [ ] New chrome has a story
- [ ] Docs updated if the protocol, the maths or a rule changed
- [ ] Checked on a phone-sized viewport and with `prefers-reduced-motion`
