import { describe, expect, it } from 'vitest';
import { simulate } from '../../scripts/rtp';

// A guard, not the measurement: 400,000 spins pin the return to about +-0.7 points, enough to
// catch a paytable or strip edit that moves it. The published figure comes from `npm run rtp`
// with 20 million spins.
describe('maths model', () => {
  const report = simulate(400_000, 2026);

  it('returns about 96%', () => {
    expect(report.rtp).toBeGreaterThan(0.93);
    expect(report.rtp).toBeLessThan(0.99);
  });

  it('wins a little over four spins in ten', () => {
    expect(report.hitRate).toBeGreaterThan(0.41);
    expect(report.hitRate).toBeLessThan(0.44);
  });

  it('starts free spins about once in 200 spins', () => {
    expect(report.featureEvery).toBeGreaterThan(170);
    expect(report.featureEvery).toBeLessThan(260);
  });
});
