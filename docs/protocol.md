# Protocol

The messages between the game client and the game server. Types and parsers are in [`src/engine/protocol.ts`](../src/engine/protocol.ts); this page is the readable version.

- **Carrier:** JSON text frames over a WebSocket. In the static demo the same server runs in a Web Worker and the same JSON goes through `postMessage`.
- **Version:** `PROTOCOL_VERSION = 1`, sent in `WELCOME`.
- **Money:** whole cents, always. `100` is 1.00.
- **Authority:** the server's `balance` is the balance. A result is never computed in the page.

## A spin

```
client                                  server
  | -- HELLO --------------------------->|
  |<----------------------- WELCOME -----|   wallet, rule set, any unfinished feature
  | -- SPIN (bet) ---------------------->|   stake debited, outcome drawn, win credited
  |<------------------- SPIN_RESULT -----|   the whole outcome and the balance after it
  |      (client plays the result back)  |
  | -- SPIN (bet) ---------------------->|
  |<---------------------- REJECTED -----|   or a refusal: nothing was debited
```

One request, one reply. By the time `SPIN_RESULT` arrives the round is already settled on the server; the animation that follows cannot change it, and closing the tab mid-animation loses nothing.

## Client → server

### `HELLO`
```json
{ "type": "HELLO", "debug": true, "rules": "ukgc" }
```
Join. Both optional fields are requests that **only the in-browser demo server honours**, because it holds a single demo wallet:

- `debug` asks for forced results to be allowed (the `?debug` panel).
- `rules` asks for a rule set by name (`?rules=ukgc`).

A real server takes both from its own configuration (`ALLOW_FORCE`, `RULES`) and ignores what the client says.

### `SPIN`
```json
{ "type": "SPIN", "bet": 100 }
{ "type": "SPIN", "bet": 100, "force": "bigWin" }
```
`bet` must be one of the stakes on the ladder: 20, 40, 100, 200, 500, 1000, 2000, 5000. During free spins the server ignores `bet` and uses the bet that triggered the feature.

`force` (`feature`, `bigWin`, `wilds`, `cascades`) is for testers. A server started without `allowForce` drops it. A server that allows it does not fake a result: it spins again with its real RNG until an outcome of that kind comes up, debits one stake and pays that outcome.

### `RESET`
```json
{ "type": "RESET" }
```
Demo only: put the starting credits back. Ignored during a feature.

## Server → client

### `WELCOME`
```json
{
  "type": "WELCOME", "version": 1, "balance": 100000,
  "rules": { "id": "default", "minSpinMs": 0, "allowSkip": true },
  "freeSpins": null
}
```
Sent on joining and after a reset.

- `rules` is the rule set in force (see [compliance.md](compliance.md)). The client must follow it; the server enforces what it can regardless.
- `freeSpins` is not null when the player left in the middle of a feature. The client restores the meter and carries on with the next free spin.

### `SPIN_RESULT`
```json
{
  "type": "SPIN_RESULT", "roundId": 48211, "bet": 100, "free": false,
  "balance": 100150,
  "freeSpins": null,
  "featureWin": null,
  "outcome": {
    "modifier": "boost1",
    "landed": [[0, 4, 1], [3, 0, 9], [0, 2, 6], [5, 1, 0], [7, 3, 2]],
    "addedWilds": [],
    "scatters": [],
    "freeSpinsAwarded": 0,
    "boostStart": 1,
    "boostEnd": 2,
    "win": 250,
    "capped": false,
    "steps": [
      {
        "boost": 2, "amount": 250,
        "wins": [{ "symbol": 0, "reels": 4, "ways": 5, "amount": 250, "cells": [[0, 0], [1, 1], [1, 2], [2, 0], [3, 2]] }],
        "cleared": [[0, 0], [1, 1], [1, 2], [2, 0], [3, 2]],
        "grid": [[2, 4, 1], [6, 8, 3], [1, 2, 6], [0, 5, 1], [7, 3, 2]]
      }
    ]
  }
}
```
(The example shows the shape; its numbers are illustrative.)

| Field | Meaning |
| --- | --- |
| `bet` | The bet the spin was played at. For a free spin, the triggering bet. |
| `free` | True for a free spin: nothing was debited. |
| `balance` | The wallet **after** this spin's win was credited. |
| `freeSpins` | Feature state after this spin (`remaining`, `total`, `boost`, `win`, `bet`), or null when no feature is running. |
| `featureWin` | Set on the last free spin only: what the whole feature paid. |
| `outcome.landed` | `landed[reel][row]`, row 0 at the top. Symbols are indices into `SYMBOLS`. |
| `outcome.modifier` | `none`, `boost1`, `boost2` or `wilds`. |
| `outcome.addedWilds` | Cells the `wilds` modifier turned wild. |
| `outcome.steps` | One entry per cascade, in order: what won, at which boost, what was cleared, and the grid after the drop. Empty when nothing won. |
| `outcome.boostStart`, `boostEnd` | Ladder position before the first cascade and after the last. |
| `outcome.win` | Cents won by this spin, all cascades and boosts included. |
| `outcome.capped` | The win reached the 5,000× cap and was cut there. |

### `REJECTED`
```json
{ "type": "REJECTED", "reason": "funds", "balance": 40 }
```
Nothing was debited. `reason` is a code the client turns into a message:

| Code | Meaning |
| --- | --- |
| `bet` | The bet is not on the ladder. |
| `funds` | The wallet cannot cover the bet. |
| `pace` | The rule set's minimum spin time has not passed since the last paid spin. |

## Validation

Both ends parse before they trust:

- `parseClientMessage` (server side) returns `null` for anything that is not well-formed JSON of a known shape, and copies only the fields it knows, so an extra `"balance": 999999` never reaches the server logic.
- `parseServerMessage` (client side) drops messages of an unknown type.

`protocol.test.ts` feeds both a list of malformed inputs.

## Connection loss

The WebSocket transport reconnects with exponential backoff and re-sends `HELLO`. Because a spin is settled before its result is sent, a connection lost mid-animation costs the player nothing: the wallet already holds the win.

`SlotServer.connect()` gives a player who reconnects under the same id their wallet and any unfinished feature back, and `WELCOME.freeSpins` tells the client to resume it. That path is covered by a test.

## Known gaps

- **No session.** The development WebSocket server gives each connection a new id, so in practice a reconnect starts a new demo wallet. A production server would key the player to an authenticated session token; the resume logic is already there for it.
- **No request id.** If a `SPIN` is sent and the connection drops before the reply, the client cannot ask "did that spin happen?". A production protocol makes the request idempotent with a client-generated id, and returns the last result on reconnect.
- **No currency** in `WELCOME` (code and minor-unit exponent).
