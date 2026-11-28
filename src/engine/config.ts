// The maths model. Everything that decides what the game pays lives in this file: symbols,
// reel strips, paytable, boost ladder, modifier odds and limits. Change a number here, run
// `npm run rtp`, and the report tells you what it did to the return.
//
// Money is always whole cents and pays are whole hundredths of the bet, so the engine never
// touches a fraction: with bets in steps of 0.20 and pays in steps of 0.05, every win is exact.
import { seededRng } from './rng';

/** The grid: five reels of three rows. */
export const REELS = 5;
export const ROWS = 3;

/** Every symbol, lowest pay first, then the two specials. A symbol's id is its index here. */
export const SYMBOLS = ['ten', 'jack', 'queen', 'king', 'ace', 'cassette', 'vinyl', 'headphones', 'microphone', 'wild', 'scatter'] as const;
/** A symbol by name. */
export type SymbolName = (typeof SYMBOLS)[number];
/** Symbols travel as their index in SYMBOLS: small on the wire and fast to compare. */
export type SymbolId = number;

/** Ids of the two specials. */
export const WILD: SymbolId = SYMBOLS.indexOf('wild');
export const SCATTER: SymbolId = SYMBOLS.indexOf('scatter');
/** Symbols with a paytable row, i.e. everything below the wild. */
export const PAYING = WILD;

/**
 * Pay per way for 3, 4 and 5 reels in a row from the left, in hundredths of the total bet.
 * A win is pay x ways x boost, where ways is the product of matching symbols on each reel.
 */
export const PAYTABLE: readonly (readonly [number, number, number])[] = [
  [10, 25, 75], // ten
  [10, 25, 75], // jack
  [10, 35, 100], // queen
  [10, 35, 100], // king
  [15, 50, 150], // ace
  [25, 75, 200], // cassette
  [40, 100, 250], // vinyl
  [60, 150, 500], // headphones
  [100, 300, 1000], // microphone
];

/** Each winning cascade in a spin moves one step up this ladder. */
export const BOOST_LADDER = [1, 2, 3, 5, 10] as const;
/** Index of the top step of the ladder. */
export const MAX_BOOST = BOOST_LADDER.length - 1;

/** What the FX reel can land on. */
export const MODIFIERS = ['none', 'boost1', 'boost2', 'wilds'] as const;
/** One FX reel result. */
export type Modifier = (typeof MODIFIERS)[number];
/** Odds of each modifier on the modifier reel, same order as MODIFIERS. */
export const MODIFIER_WEIGHTS: readonly number[] = [703, 150, 40, 107];
/** How many wilds the "wilds" modifier drops on reels 2 to 4. */
export const MODIFIER_WILDS = 2;

/** Scatters appear on reels 1, 3 and 5; all three in view start the free spins. */
export const SCATTER_REELS: readonly number[] = [0, 2, 4];
/** Wilds appear on reels 2, 3 and 4, so a win always starts with a real symbol on reel 1. */
export const WILD_REELS: readonly number[] = [1, 2, 3];
/** Free spins awarded by three scatters. */
export const FREE_SPINS = 10;
/** Free spins start one step up the ladder and never drop back between spins. */
export const FREE_SPINS_BOOST_START = 1;

/** Stakes in cents. Every one is a multiple of 20 so that pays stay whole cents. */
export const BETS: readonly number[] = [20, 40, 100, 200, 500, 1000, 2000, 5000];
/** The bet a new player starts on, in cents. */
export const DEFAULT_BET = 100;
/** Demo wallet, in cents. */
export const START_BALANCE = 100_000;
/** A spin (and a whole free-spin feature) never pays more than this many bets. */
export const MAX_WIN_BETS = 5000;

// How many of each symbol sit on a reel, same order as SYMBOLS (wild and scatter come from
// WILD_REELS / SCATTER_REELS). Fewer high symbols and more low ones is what sets the hit rate.
const COUNTS: readonly number[] = [8, 8, 7, 7, 6, 5, 4, 3, 2];
const WILDS_PER_REEL = 2;
const SCATTERS_PER_REEL = 3;

/**
 * Lay out one reel strip. Ordinary symbols are shuffled with a fixed seed, so the strips are the
 * same on every machine and in every test. Wilds and scatters are then spaced evenly around the
 * strip, which guarantees a window of three rows can never show two of the same special.
 */
function buildStrip(reel: number): SymbolId[] {
  const rng = seededRng(0xb005 + reel * 7919);
  const strip: SymbolId[] = [];
  COUNTS.forEach((count, symbol) => {
    for (let i = 0; i < count; i++) strip.push(symbol);
  });
  for (let i = strip.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [strip[i], strip[j]] = [strip[j], strip[i]];
  }
  const specials: SymbolId[] = [];
  if (WILD_REELS.includes(reel)) for (let i = 0; i < WILDS_PER_REEL; i++) specials.push(WILD);
  if (SCATTER_REELS.includes(reel)) for (let i = 0; i < SCATTERS_PER_REEL; i++) specials.push(SCATTER);
  // insert back to front so earlier insert positions stay valid
  const gap = strip.length / Math.max(1, specials.length);
  for (let i = specials.length - 1; i >= 0; i--) {
    strip.splice(Math.floor(i * gap + gap / 2), 0, specials[i]);
  }
  return strip;
}

/** The five reel strips, built once at load. `STRIPS[reel][position]` is a symbol id. */
export const STRIPS: readonly (readonly SymbolId[])[] = Array.from({ length: REELS }, (_, reel) => buildStrip(reel));

/** Cents to a display string, e.g. 1250 -> "12.50". */
export const formatCents = (cents: number): string =>
  (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
