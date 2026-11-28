# Compliance and safer play

What this demo does about the rules real-money slots must follow, where the code is, and what is missing. It is a portfolio project: **it is not certified and cannot be used for real-money play.** This page shows the rules were designed for, not that they have been audited.

## Who decides the outcome

| Requirement | Here | Code | Test |
| --- | --- | --- | --- |
| Outcomes come from the server's RNG, never from the client | A spin is a pure function called by the server; the client receives the finished outcome | `engine/spin.ts`, `engine/server.ts` | `server.test.ts` |
| Unbiased random numbers | Platform CSPRNG with rejection sampling (no modulo bias) | `engine/rng.ts` | `rng.test.ts` |
| The result is final before anything is shown | The win is in the wallet before `SPIN_RESULT` is sent. Animation is a replay and cannot change it. | `SlotServer.spin` | `server.test.ts` "takes the stake and pays the win" |
| No "near miss" manufactured after the fact | The reels show exactly `outcome.landed`. The suspense on the last reel only plays when two scatters are really in view, and the reel then stops where the server said. | `game/controller.ts` `present` | — |
| The client cannot change its balance or its bet mid-feature | The wallet lives on the server; free spins are played at the triggering bet whatever the client sends | `engine/server.ts` | `server.test.ts` "plays a whole free-spin feature" |
| Input from the client is not trusted | Messages are parsed field by field; bets must be on the ladder | `engine/protocol.ts`, `SlotServer.refuse` | `protocol.test.ts`, `server.test.ts` |
| Test hooks cannot be reached in production | Forced results need a server started with `allowForce`; otherwise the field is dropped | `engine/server.ts` | `server.test.ts` "ignores a forced result unless…" |

**The Web Worker.** In the static demo the server runs in a Web Worker in the player's own browser. That is a stand-in so the demo needs no backend; it would not be acceptable in production, where the outcome must be decided on a remote server. The game code cannot tell the two apart (`net/transport.ts`), so moving to a real server is a URL, and the worker file is then not shipped.

## Rule sets

Markets differ on pace and shortcuts, so those limits are data: [`src/engine/jurisdiction.ts`](../src/engine/jurisdiction.ts). The server is started with a rule set, enforces what it can, and sends it to the client in `WELCOME`.

| Field | `default` | `ukgc` |
| --- | --- | --- |
| `minSpinMs`: shortest time from one paid spin's start to the next | 0 | 2500 |
| `allowSkip`: a second press may skip the waits of the spin on screen | yes | no |

Try it: open the game with `?rules=ukgc` (the in-browser server honours the request), or start the WebSocket server with `RULES=ukgc npm run server`.

The `ukgc` set follows the [UK Gambling Commission's RTS 14](https://www.gamblingcommission.gov.uk/standards/remote-gambling-and-software-technical-standards/rts-14-responsible-product-design), used as the reference because it is public and strict.

| Rule | Here | Code | Test |
| --- | --- | --- | --- |
| **Speed of play.** A slot's game cycle must take at least 2.5 seconds. | **Client:** a paid spin is held in the `resolving` phase until 2.5 s (plus a 150 ms margin for network jitter) have passed since it started, so the spin button stays locked. **Server:** a paid spin that starts sooner than 2.5 s after the previous one is refused with reason `pace` and nothing is debited. Free spins belong to the spin that won them and are not held to it. | `game/controller.ts` `present`, `SlotServer.refuse` | `controller.test.ts` "holds a paid spin for at least 2.5 seconds", `server.test.ts` "refuses a paid spin that starts under 2.5 s…" |
| **No turbo, quick spin or slam stop.** | Under `ukgc` a second press during a spin does nothing. (Under `default` it skips the waits; it never changes a result.) There is no turbo mode in any rule set. | `GameController.spin` | `controller.test.ts` "ignores a second press" |
| **No autoplay.** | There is none, in any rule set. Free spins advance by themselves because they need no stake. | — | — |
| **No celebrating a return at or below the stake.** | A spin that returns no more than it cost shows which symbols paid and clears them, with no win jingle, no banner and no fanfare. The banner starts at 5× the bet. | `game/celebration.ts`, `game/controller.ts` | `celebration.test.ts` |
| **Rules and return are available to the player.** | The info dialog has the paytable, features, RTP, hit rate and win cap, and says when a pacing rule set is in force. | `ui/components.tsx` `InfoDialog` | — |

Why enforce pace twice: the client's hold is what the player experiences; the server's check is the control. A modified client could skip its own wait, and the server would still refuse the next spin.

## Accessibility and motion

- All controls are real HTML buttons with visible focus. Space or Enter spins.
- Balance, bet and win are HTML text, always on screen.
- Lite mode removes the camera punch, the parallax, the shine filter and most particles.
- The reels are in the canvas and are not described to a screen reader. That is a known gap.

## Not implemented

A real-money release would also need these. Most are provided by the operator's platform around the game, but the game has to support them:

- Display of **net position** and **time played** in the session, and reality-check prompts.
- Access to **game history** for past spins from inside the game.
- **Session handling**: authentication, an idempotent spin request, and returning an interrupted round after a disconnect.
- More rule sets (stake caps, feature switches, wording per market).
- `prefers-reduced-motion` in the canvas (the HTML chrome already honours it) and a spoken result.
- Certification of the RNG and the game by an accredited test lab.
