// One spin, start to finish, as a pure function of the stake and the random numbers drawn.
// No timers, no I/O, no rendering: the server calls it and sends the result, the client only
// animates what it is told. That split is what makes the game testable and auditable.
import {
  BOOST_LADDER,
  FREE_SPINS,
  MAX_BOOST,
  MAX_WIN_BETS,
  MODIFIERS,
  MODIFIER_WEIGHTS,
  MODIFIER_WILDS,
  PAYING,
  PAYTABLE,
  REELS,
  ROWS,
  SCATTER,
  SCATTER_REELS,
  STRIPS,
  WILD,
  WILD_REELS,
  type Modifier,
  type SymbolId,
} from './config';
import { weighted, type Rng } from './rng';

/** grid[reel][row], row 0 at the top. */
export type Grid = SymbolId[][];
/** A position on the grid. */
export type Cell = readonly [reel: number, row: number];

/** One symbol's win on one evaluation of the grid. */
export interface WayWin {
  symbol: SymbolId;
  /** How many reels in a row, from the left, the symbol covers (3 to 5). */
  reels: number;
  ways: number;
  cells: Cell[];
  /** Cents, boost included. */
  amount: number;
}

/** One cascade: what won, what it paid, what was removed and the grid afterwards. */
export interface CascadeStep {
  wins: WayWin[];
  /** The boost that multiplied this step's wins. */
  boost: number;
  amount: number;
  /** Every cell that took part in a win and is removed. */
  cleared: Cell[];
  /** The grid after the survivors fell and new symbols dropped in. */
  grid: Grid;
}

/** Everything one spin produced. This object is what the server sends and the client replays. */
export interface SpinOutcome {
  modifier: Modifier;
  /** What the reels land on, before the modifier touches it. */
  landed: Grid;
  /** Cells the "wilds" modifier turned wild. */
  addedWilds: Cell[];
  steps: CascadeStep[];
  /** Scatter positions on the landed grid. */
  scatters: Cell[];
  freeSpinsAwarded: number;
  /** Boost ladder position before the first cascade and after the last one. */
  boostStart: number;
  boostEnd: number;
  /** Total cents won. */
  win: number;
  /** The win hit the cap and was cut there. */
  capped: boolean;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** All wins on a grid: a symbol pays when it (or a wild) is on 3+ consecutive reels from the left. */
export function evaluate(grid: Grid, bet: number, boost: number): WayWin[] {
  const wins: WayWin[] = [];
  for (let symbol = 0; symbol < PAYING; symbol++) {
    let ways = 1;
    let reels = 0;
    for (; reels < REELS; reels++) {
      let count = 0;
      for (let row = 0; row < ROWS; row++) {
        const s = grid[reels][row];
        if (s === symbol || s === WILD) count++;
      }
      if (count === 0) break;
      ways *= count;
    }
    if (reels < 3) continue;
    const cells: Cell[] = [];
    for (let reel = 0; reel < reels; reel++) {
      for (let row = 0; row < ROWS; row++) {
        const s = grid[reel][row];
        if (s === symbol || s === WILD) cells.push([reel, row]);
      }
    }
    // pay is in hundredths of the bet; bets are multiples of 20 cents and pays of 5, so this is whole
    wins.push({ symbol, reels, ways, cells, amount: (PAYTABLE[symbol][reels - 3] * ways * boost * bet) / 100 });
  }
  return wins;
}

/**
 * Remove the cleared cells, let the rest fall, and refill from the strip above the window.
 * `tops` is each reel's position on its strip and moves up as the reel is refilled.
 */
export function cascade(grid: Grid, cleared: readonly Cell[], tops: number[]): Grid {
  const gone = new Set(cleared.map(([reel, row]) => reel * ROWS + row));
  return grid.map((column, reel) => {
    const kept = column.filter((_, row) => !gone.has(reel * ROWS + row));
    const strip = STRIPS[reel];
    const fresh: SymbolId[] = [];
    for (let need = ROWS - kept.length; need > 0; need--) {
      tops[reel] = mod(tops[reel] - 1, strip.length);
      fresh.unshift(strip[tops[reel]]);
    }
    return [...fresh, ...kept];
  });
}

/** The three symbols each reel shows when its strip is stopped at `tops[reel]`. */
export function windowAt(tops: readonly number[]): Grid {
  return STRIPS.map((strip, reel) => Array.from({ length: ROWS }, (_, row) => strip[mod(tops[reel] + row, strip.length)]));
}

/** What changes between a paid spin and a free spin. */
export interface SpinOptions {
  /** Boost ladder position to start from. Free spins carry it over from spin to spin. */
  boostStart?: number;
  /** Free spins cannot retrigger. */
  free?: boolean;
  /** Cents still payable before the cap, for a free-spin feature that has already won. */
  winRoom?: number;
}

/**
 * Play one spin at `bet` cents and return everything that happened.
 * Pure apart from the numbers it draws from `rng`: the same RNG state gives the same outcome.
 */
export function spin(bet: number, rng: Rng, options: SpinOptions = {}): SpinOutcome {
  const cap = options.winRoom ?? bet * MAX_WIN_BETS;

  // 1. Stop every reel somewhere on its strip.
  const tops = STRIPS.map((strip) => rng.int(strip.length));
  const landed = windowAt(tops);

  // 2. Scatters count on the landed grid only.
  const scatters: Cell[] = [];
  for (const reel of SCATTER_REELS) {
    const row = landed[reel].indexOf(SCATTER);
    if (row >= 0) scatters.push([reel, row]);
  }
  const freeSpinsAwarded = !options.free && scatters.length === SCATTER_REELS.length ? FREE_SPINS : 0;

  // 3. The modifier reel.
  const modifier = MODIFIERS[weighted(rng, MODIFIER_WEIGHTS)];
  let grid: Grid = landed.map((column) => [...column]);
  const addedWilds: Cell[] = [];
  if (modifier === 'wilds') {
    const free: Cell[] = [];
    for (const reel of WILD_REELS) {
      for (let row = 0; row < ROWS; row++) {
        if (grid[reel][row] !== WILD && grid[reel][row] !== SCATTER) free.push([reel, row]);
      }
    }
    for (let i = 0; i < MODIFIER_WILDS && free.length > 0; i++) {
      const [cell] = free.splice(rng.int(free.length), 1);
      grid[cell[0]][cell[1]] = WILD;
      addedWilds.push(cell);
    }
  }
  const boostStart = Math.min(MAX_BOOST, (options.boostStart ?? 0) + (modifier === 'boost1' ? 1 : modifier === 'boost2' ? 2 : 0));

  // 4. Pay, clear, drop, repeat until nothing wins.
  const steps: CascadeStep[] = [];
  let level = boostStart;
  let win = 0;
  let capped = false;
  for (;;) {
    const boost = BOOST_LADDER[level];
    const wins = evaluate(grid, bet, boost);
    if (wins.length === 0) break;
    let amount = 0;
    const seen = new Set<number>();
    const cleared: Cell[] = [];
    for (const w of wins) {
      amount += w.amount;
      for (const cell of w.cells) {
        const key = cell[0] * ROWS + cell[1];
        if (!seen.has(key)) {
          seen.add(key);
          cleared.push(cell);
        }
      }
    }
    if (win + amount >= cap) {
      amount = cap - win;
      capped = true;
    }
    win += amount;
    grid = cascade(grid, cleared, tops);
    steps.push({ wins, boost, amount, cleared, grid });
    if (capped) break;
    level = Math.min(MAX_BOOST, level + 1);
  }

  return { modifier, landed, addedWilds, steps, scatters, freeSpinsAwarded, boostStart, boostEnd: level, win, capped };
}
