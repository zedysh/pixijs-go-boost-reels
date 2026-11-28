import { describe, expect, it } from 'vitest';
import { REELS, ROWS } from '../engine/config';
import { CHROME, computeLayout } from './layout';

const SCREENS: [string, number, number][] = [
  ['phone', 390, 844],
  ['small phone', 360, 640],
  ['tall phone', 412, 915],
  ['tablet', 820, 1180],
  ['phone sideways', 844, 390],
  ['laptop', 1280, 800],
  ['desktop', 1440, 900],
  ['full HD', 1920, 1080],
  ['ultrawide', 2560, 1080],
];

describe('layout', () => {
  it.each(SCREENS)('%s: everything fits between the chrome and nothing overlaps', (_name, width, height) => {
    const L = computeLayout(width, height);
    const bottom = height - (L.orientation === 'landscape' ? CHROME.bottomLandscape : CHROME.bottomPortrait);
    expect(L.cell).toBeGreaterThan(20);
    expect(L.reels.w).toBeCloseTo(L.cell * REELS);
    expect(L.reels.h).toBeCloseTo(L.cell * ROWS);
    for (const r of [L.reels, L.meter, L.modifier]) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(width + 0.5);
      expect(r.y).toBeGreaterThanOrEqual(CHROME.top);
      expect(r.y + r.h).toBeLessThanOrEqual(bottom + 0.5);
    }
    // the modifier display sits above the reels, the meter beside or above them
    expect(L.modifier.y + L.modifier.h).toBeLessThanOrEqual(L.reels.y);
    if (L.meter.vertical) expect(L.meter.x).toBeGreaterThanOrEqual(L.reels.x + L.reels.w);
    else expect(L.meter.y + L.meter.h).toBeLessThanOrEqual(L.reels.y);
  });
});
