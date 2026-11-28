// Where everything sits, for any screen. One function of the canvas size, no state.
// Landscape: reels in the middle, the boost meter standing to their right, the modifier display
// above. Portrait: the same three stacked, with the meter lying flat.
import { REELS, ROWS } from '../engine/config';

/** An axis-aligned rectangle in CSS pixels of the canvas. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Everything the scene needs to place itself for one canvas size. All values are CSS pixels. */
export interface Layout {
  width: number;
  height: number;
  orientation: 'landscape' | 'portrait';
  /** Side of one symbol cell. */
  cell: number;
  reels: Rect;
  meter: Rect & { vertical: boolean };
  modifier: Rect;
  /** Centre and scale for the win banner. */
  banner: { x: number; y: number; scale: number };
}

/** Heights of the DOM chrome over the canvas. Must match --top / --bottom in styles.css. */
export const CHROME = { top: 56, bottomLandscape: 104, bottomPortrait: 172 };

/**
 * Work out where everything goes for a canvas of `width` × `height` CSS pixels.
 * Pure: the same size always gives the same layout, which is what the layout tests rely on.
 */
export function computeLayout(width: number, height: number): Layout {
  const orientation = width >= height * 0.95 ? 'landscape' : 'portrait';
  const top = CHROME.top + 44; // room for the status pill
  const bottom = orientation === 'landscape' ? CHROME.bottomLandscape : CHROME.bottomPortrait;
  const playH = height - top - bottom;

  if (orientation === 'landscape') {
    // In cell units: 5 reels + gap + meter wide; modifier + gap + 3 rows tall.
    const cell = Math.min((width - 48) / (REELS + 0.95), (playH - 28) / (ROWS + 0.56), 190);
    const w = cell * REELS,
      h = cell * ROWS;
    const meterW = cell * 0.62,
      gap = cell * 0.2,
      modH = cell * 0.36;
    const x = (width - (w + gap + meterW)) / 2;
    const y = top + (playH - (modH + gap * 0.7 + h)) / 2 + modH + gap * 0.7;
    return {
      width,
      height,
      orientation,
      cell,
      reels: { x, y, w, h },
      meter: { x: x + w + gap, y, w: meterW, h, vertical: true },
      modifier: { x: x + w / 2 - cell * 1.15, y: y - gap * 0.7 - modH, w: cell * 2.3, h: modH },
      banner: { x: x + w / 2, y: y + h / 2, scale: Math.min(1.2, w / 520) },
    };
  }

  const cell = Math.min((width - 20) / REELS, (playH - 16) / (ROWS + 1.36), 150);
  const w = cell * REELS,
    h = cell * ROWS;
  const meterH = cell * 0.5,
    modH = cell * 0.5,
    gap = cell * 0.18;
  const x = (width - w) / 2;
  const y = top + (playH - (modH + gap + meterH + gap + h)) / 2 + modH + gap + meterH + gap;
  return {
    width,
    height,
    orientation,
    cell,
    reels: { x, y, w, h },
    meter: { x, y: y - gap - meterH, w, h: meterH, vertical: false },
    modifier: { x: x + w / 2 - cell * 1.7, y: y - gap * 2 - meterH - modH, w: cell * 3.4, h: modH },
    banner: { x: width / 2, y: y + h / 2, scale: Math.min(1, (width - 24) / 440) },
  };
}
