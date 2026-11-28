import { describe, expect, it } from 'vitest';
import {
  BETS,
  BOOST_LADDER,
  MAX_BOOST,
  MAX_WIN_BETS,
  PAYTABLE,
  REELS,
  ROWS,
  SCATTER,
  SCATTER_REELS,
  STRIPS,
  SYMBOLS,
  WILD,
  WILD_REELS,
} from './config';
import { seededRng } from './rng';
import { cascade, evaluate, spin, windowAt, type Grid } from './spin';

const id = (name: (typeof SYMBOLS)[number]) => SYMBOLS.indexOf(name);
const [TEN, JACK, QUEEN, KING, ACE, MIC] = [id('ten'), id('jack'), id('queen'), id('king'), id('ace'), id('microphone')];
const BET = 100;

/** Build a grid from rows, the way it reads on screen. */
const rows = (...r: number[][]): Grid => Array.from({ length: REELS }, (_, reel) => r.map((row) => row[reel]));

describe('evaluate', () => {
  it('pays a symbol on three reels in a row from the left', () => {
    const wins = evaluate(rows([ACE, ACE, ACE, TEN, JACK], [TEN, JACK, QUEEN, KING, TEN], [JACK, QUEEN, KING, JACK, QUEEN]), BET, 1);
    expect(wins).toHaveLength(1);
    expect(wins[0]).toMatchObject({ symbol: ACE, reels: 3, ways: 1, amount: PAYTABLE[ACE][0] });
    expect(wins[0].cells).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
  });

  it('multiplies the ways: two, one and two matches make four', () => {
    const wins = evaluate(rows([MIC, MIC, MIC, TEN, JACK], [MIC, JACK, MIC, KING, TEN], [JACK, QUEEN, KING, JACK, QUEEN]), BET, 1);
    expect(wins[0]).toMatchObject({ symbol: MIC, reels: 3, ways: 4, amount: PAYTABLE[MIC][0] * 4 });
  });

  it('lets a wild stand in for the symbol', () => {
    const wins = evaluate(rows([KING, WILD, KING, KING, TEN], [TEN, JACK, QUEEN, ACE, JACK], [JACK, QUEEN, ACE, JACK, QUEEN]), BET, 1);
    expect(wins[0]).toMatchObject({ symbol: KING, reels: 4, ways: 1, amount: PAYTABLE[KING][1] });
  });

  it('pays nothing when the run does not start on reel 1 or stops short', () => {
    expect(evaluate(rows([TEN, ACE, ACE, ACE, ACE], [JACK, KING, QUEEN, KING, TEN], [QUEEN, MIC, MIC, JACK, QUEEN]), BET, 1)).toEqual([]);
    expect(evaluate(rows([ACE, ACE, TEN, ACE, ACE], [JACK, KING, QUEEN, KING, TEN], [QUEEN, MIC, KING, JACK, JACK]), BET, 1)).toEqual([]);
  });

  it('scales with the bet and the boost', () => {
    const grid = rows([ACE, ACE, ACE, TEN, JACK], [TEN, JACK, QUEEN, KING, TEN], [JACK, QUEEN, KING, JACK, QUEEN]);
    expect(evaluate(grid, 500, 3)[0].amount).toBe(PAYTABLE[ACE][0] * 5 * 3);
  });

  it('never produces a fraction of a cent at any bet', () => {
    const grid = rows([TEN, TEN, TEN, TEN, TEN], [TEN, WILD, TEN, JACK, TEN], [JACK, QUEEN, KING, JACK, QUEEN]);
    for (const bet of BETS)
      for (const boost of BOOST_LADDER) {
        for (const win of evaluate(grid, bet, boost)) expect(Number.isInteger(win.amount)).toBe(true);
      }
  });
});

describe('cascade', () => {
  it('drops survivors to the bottom and refills from the strip above the window', () => {
    const tops = [5, 5, 5, 5, 5];
    const grid = windowAt(tops);
    const next = cascade(
      grid,
      [
        [0, 1],
        [0, 2],
      ],
      tops,
    );
    const strip = STRIPS[0];
    expect(next[0]).toEqual([strip[3], strip[4], grid[0][0]]);
    expect(tops[0]).toBe(3);
    expect(next.slice(1)).toEqual(grid.slice(1)); // untouched reels stay as they were
  });

  it('wraps around the start of the strip', () => {
    const tops = [0, 0, 0, 0, 0];
    const next = cascade(windowAt(tops), [[2, 0]], tops);
    expect(next[2][0]).toBe(STRIPS[2][STRIPS[2].length - 1]);
  });
});

describe('reel strips', () => {
  it('keep wilds and scatters on their own reels, never two in one window', () => {
    STRIPS.forEach((strip, reel) => {
      if (!WILD_REELS.includes(reel)) expect(strip).not.toContain(WILD);
      if (!SCATTER_REELS.includes(reel)) expect(strip).not.toContain(SCATTER);
      for (let top = 0; top < strip.length; top++) {
        const window = [0, 1, 2].map((row) => strip[(top + row) % strip.length]);
        expect(window.filter((s) => s === SCATTER).length).toBeLessThanOrEqual(1);
        expect(window.filter((s) => s === WILD).length).toBeLessThanOrEqual(1);
      }
    });
  });
});

describe('spin', () => {
  it('is the same spin for the same seed', () => {
    expect(spin(BET, seededRng(42))).toEqual(spin(BET, seededRng(42)));
  });

  it('holds its invariants over 20,000 spins', () => {
    const rng = seededRng(2026);
    for (let i = 0; i < 20_000; i++) {
      const o = spin(BET, rng);
      // the total is the sum of the steps, in whole cents, under the cap
      expect(o.win).toBe(o.steps.reduce((sum, s) => sum + s.amount, 0));
      expect(Number.isInteger(o.win)).toBe(true);
      expect(o.win).toBeLessThanOrEqual(BET * MAX_WIN_BETS);
      // the boost climbs one step per winning cascade
      expect(o.boostEnd).toBe(Math.min(MAX_BOOST, o.boostStart + o.steps.length - (o.capped ? 1 : 0)));
      o.steps.forEach((step, n) => {
        expect(step.boost).toBe(BOOST_LADDER[Math.min(MAX_BOOST, o.boostStart + n)]);
        expect(step.wins.length).toBeGreaterThan(0);
        expect(step.grid).toHaveLength(REELS);
        step.grid.forEach((column) => expect(column).toHaveLength(ROWS));
      });
      // the last grid has nothing left to pay
      const last = o.steps.at(-1);
      if (last && !o.capped) expect(evaluate(last.grid, BET, 1)).toEqual([]);
      // modifiers do what they say
      expect(o.addedWilds.length).toBe(o.modifier === 'wilds' ? 2 : 0);
      for (const [reel] of o.addedWilds) expect(WILD_REELS).toContain(reel);
      expect(o.boostStart).toBe(o.modifier === 'boost1' ? 1 : o.modifier === 'boost2' ? 2 : 0);
      // three scatters, and only three, start the feature
      expect(o.freeSpinsAwarded > 0).toBe(o.scatters.length === SCATTER_REELS.length);
    }
  });

  it('cannot retrigger inside free spins and carries the boost in', () => {
    const rng = seededRng(7);
    for (let i = 0; i < 5000; i++) {
      const o = spin(BET, rng, { free: true, boostStart: 3 });
      expect(o.freeSpinsAwarded).toBe(0);
      expect(o.boostStart).toBeGreaterThanOrEqual(3);
    }
  });

  it('cuts the win at the room left under the cap', () => {
    const rng = seededRng(11);
    for (let i = 0; i < 5000; i++) {
      const o = spin(BET, rng, { winRoom: 40 });
      expect(o.win).toBeLessThanOrEqual(40);
      if (o.capped) expect(o.win).toBe(40);
    }
  });
});
