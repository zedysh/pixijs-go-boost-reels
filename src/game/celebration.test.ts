import { describe, expect, it } from 'vitest';
import { BANNER_FROM, beatsStake, earnsBanner } from './celebration';

describe('celebration rules', () => {
  it('never treats a loss, a partial return or a push as a win', () => {
    expect(beatsStake(0, 100)).toBe(false);
    expect(beatsStake(40, 100)).toBe(false);
    expect(beatsStake(100, 100)).toBe(false);
    expect(beatsStake(105, 100)).toBe(true);
  });

  it('counts any win on a free spin, which cost nothing', () => {
    expect(beatsStake(5, 0)).toBe(true);
    expect(beatsStake(0, 0)).toBe(false);
  });

  it('keeps the banner for wins of five bets or more', () => {
    expect(BANNER_FROM).toBe(5);
    expect(earnsBanner(499, 100)).toBe(false);
    expect(earnsBanner(500, 100)).toBe(true);
  });

  it('never gives a banner to a return that does not beat the stake', () => {
    for (let win = 0; win <= 100; win += 5) expect(earnsBanner(win, 100) && !beatsStake(win, 100)).toBe(false);
  });
});
