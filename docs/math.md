# Maths

Everything that decides what Go!Boost Reels pays. The model lives in [`src/engine/config.ts`](../src/engine/config.ts); one spin is the pure function in [`src/engine/spin.ts`](../src/engine/spin.ts).

> The model is illustrative. It has not been reviewed by a maths team or a test lab.

## The game

Five reels, three rows, 243 ways.

1. **Land.** Each reel stops at a random position on its strip.
2. **Scatters** are counted on the landed grid. One on each of reels 1, 3 and 5 awards 10 free spins.
3. **The FX reel** lands one modifier (see below).
4. **Pay and cascade.** Every way win is paid at the current boost. Winning symbols are removed, the rest fall, the reels refill from their strips, and the boost climbs one step. Repeat until nothing wins.

### Ways

A symbol wins when it appears on three or more consecutive reels starting from reel 1. The number of ways is the product of how many times it (or a wild) appears on each of those reels. A win is `pay × ways × boost`.

### Paytable

Pay per way, as a multiple of the total bet:

| Symbol | 3 reels | 4 reels | 5 reels |
| --- | --- | --- | --- |
| Microphone | 1.00 | 3.00 | 10.00 |
| Headphones | 0.60 | 1.50 | 5.00 |
| Vinyl | 0.40 | 1.00 | 2.50 |
| Cassette | 0.25 | 0.75 | 2.00 |
| Ace | 0.15 | 0.50 | 1.50 |
| King, Queen | 0.10 | 0.35 | 1.00 |
| Jack, Ten | 0.10 | 0.25 | 0.75 |

**Wild** substitutes for every paying symbol and appears on reels 2, 3 and 4 only, so every win starts with a real symbol on reel 1. **Scatter** (mirror ball) appears on reels 1, 3 and 5 only and does not pay by itself.

### Reel strips

Each strip holds 50 ordinary symbols (8 tens, 8 jacks, 7 queens, 7 kings, 6 aces, 5 cassettes, 4 vinyls, 3 headphones, 2 microphones), shuffled with a fixed seed so the strips are identical on every machine. Reels 2 to 4 add 2 wilds each; reels 1, 3 and 5 add 3 scatters each. Specials are spaced evenly, so a three-row window can never show two of the same special.

| Reel | 1 | 2 | 3 | 4 | 5 |
| --- | --- | --- | --- | --- | --- |
| Strip length | 53 | 52 | 55 | 52 | 53 |

### Boost ladder

×1, ×2, ×3, ×5, ×10. A spin starts at ×1. Each winning cascade moves one step up; the step applies to the next cascade's wins.

### FX reel

| Result | Chance | Effect |
| --- | --- | --- |
| Nothing | 70.3% | |
| +1 | 15.0% | The spin starts one step up the ladder |
| +2 | 4.0% | The spin starts two steps up |
| Wilds | 10.7% | Two extra wilds are placed on reels 2 to 4 |

### Free spins

Ten free spins at the triggering bet. The boost starts at ×2 and **never drops** between spins during the feature. Free spins cannot retrigger.

The chance of the trigger can be worked out by hand, which makes a good check on the simulator. A reel with three evenly spaced scatters shows one in 9 of its stop positions, so:

```
(9 / 53) × (9 / 55) × (9 / 53) = 0.472%   →   1 spin in 212
```

The 20-million-spin simulation reports 1 in 212.

### Win cap

One spin, and one whole free-spin feature, never pays more than 5,000× the bet. When a cascade would cross the cap its win is cut to the remainder and the spin ends.

## Return to player

Measured by `npm run rtp 20000000 7`: 20 million paid spins, with every feature they trigger, played through the real `SlotServer` class with a seeded RNG.

| | |
| --- | --- |
| Return to player | **95.98%** |
| from the base game | 76.83% |
| from free spins | 19.16% |
| Hit rate | 42.4% of spins return something |
| Free spins | 1 in 212 spins, 40.6× the bet on average |
| Volatility | 4.46 (standard deviation of one round, in bets) |
| Biggest round in the run | 1,640× the bet |

How rounds are distributed (a round is a paid spin plus any feature it triggers):

| Round returns | Share of rounds |
| --- | --- |
| nothing | 57.6% |
| under 1× | 22.6% |
| 1–2× | 7.8% |
| 2–5× | 7.9% |
| 5–10× | 2.7% |
| 10–25× | 1.0% |
| 25–50× | 0.23% |
| 50–100× | 0.12% |
| 100× and over | 0.03% |

About 23 rounds in 100 return less than the stake. Those are not presented as wins (see [compliance.md](compliance.md)).

### How precise is that?

With a volatility of 4.46 bets per round, the standard error of the RTP over 20 million rounds is 4.46 / √20,000,000 ≈ 0.10 percentage points. So 95.98% means "between about 95.7% and 96.3%" at three standard errors. A certified figure would come from billions of rounds or from exact enumeration.

### How it is guarded

- `rtp.test.ts` runs 400,000 seeded spins on every test run and fails if the return leaves 93–99%, the hit rate leaves 41–44% or the feature frequency leaves 1 in 170–260. That is a tripwire for an accidental paytable or strip edit, not a measurement.
- `spin.test.ts` checks 20,000 spins for invariants: every step's amount is the sum of its wins, the boost never skips a step, a capped spin stops, totals add up.

## Money

All amounts are whole cents. Bets are multiples of 20 cents and pays are multiples of 0.05 of the bet, so `bet × pay` is always a whole number of cents and no calculation can produce a fraction.

## What a production version would add

A PAR sheet from a maths team, RTP by exact enumeration or at a scale a lab accepts, several RTP configurations for operators to choose from, and certification of the RNG and the game.
