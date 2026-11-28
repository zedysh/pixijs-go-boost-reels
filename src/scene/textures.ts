// Textures: the rendered symbol atlas, and everything small enough to draw at start-up
// (motion-blur strips for the spinning reels, the particle atlas, the number font).
import { Assets, BitmapFont, Container, FillGradient, Graphics, Rectangle, Sprite, Texture, type Renderer } from 'pixi.js';
import atlasUrl from '../assets/symbols/atlas.webp';
import atlasSmallUrl from '../assets/symbols/atlas-sm.webp';
import atlas from '../assets/symbols/atlas.json';
import studioUrl from '../assets/set/studio.webp';
import studioSmallUrl from '../assets/set/studio-sm.webp';
import frameUrl from '../assets/set/frame.webp';
import { PAYING, SYMBOLS } from '../engine/config';
import { seededRng } from '../engine/rng';
import type { ParticleTextures } from './Particles';
import { BITMAP_FONT, FONT_DISPLAY } from './theme';

/** Full-size cells are this many pixels; below `SMALL_UNTIL` device pixels per cell the half-size atlas is sharp enough. */
export const SYMBOL_PX = atlas.cell;
export const SMALL_UNTIL = atlas.cell * 0.6;

/** One texture per symbol, same order as SYMBOLS. */
export async function loadSymbols(small: boolean): Promise<Texture[]> {
  const sheet = await Assets.load<Texture>(small ? atlasSmallUrl : atlasUrl);
  const { width, height } = sheet.source;
  const frames = atlas.frames as Record<string, number[]>;
  return SYMBOLS.map((name) => {
    const [x, y, w, h] = frames[name];
    return new Texture({ source: sheet.source, frame: new Rectangle(x * width, y * height, w * width, h * height) });
  });
}

/** In the 512 px frame render: the corner size for nine-slicing, and how wide the bezel is. */
export const FRAME = { corner: 104, bezel: 56 };

/** The rendered room and reel frame. Either can be missing; the scene then draws a plain version. */
export async function loadSet(small: boolean): Promise<{ studio: Texture | null; frame: Texture | null }> {
  const load = (url: string) => Assets.load<Texture>(url).catch(() => null);
  const [studio, frame] = await Promise.all([load(small ? studioSmallUrl : studioUrl), load(frameUrl)]);
  return { studio, frame };
}

/** A soft round glow, drawn once. Tinted and added behind winning symbols. */
export function createGlowTexture(renderer: Renderer): Texture {
  const size = 128;
  const glow = new Graphics().circle(size / 2, size / 2, size / 2).fill(
    new FillGradient({
      type: 'radial',
      center: { x: 0.5, y: 0.5 },
      innerRadius: 0,
      outerCenter: { x: 0.5, y: 0.5 },
      outerRadius: 0.5,
      colorStops: [
        { offset: 0, color: 'rgba(255,255,255,0.9)' },
        { offset: 0.4, color: 'rgba(255,255,255,0.35)' },
        { offset: 1, color: 'rgba(255,255,255,0)' },
      ],
    }),
  );
  const texture = renderer.generateTexture({ target: glow, resolution: 1, frame: new Rectangle(0, 0, size, size) });
  glow.destroy();
  return texture;
}

// 128 x 1024: powers of two, so the strip can repeat on WebGL 1 devices as well.
const STRIP_CELL = 128;
const STRIP_ROWS = 8;

/**
 * Motion blur without a filter: each symbol is drawn several times, smeared along the direction
 * of travel, into one small texture per strip. A TilingSprite scrolls it while a reel spins, so
 * a spinning reel costs one quad and no shader pass.
 */
export function buildBlurStrips(renderer: Renderer, symbols: Texture[], count = 3): Texture[] {
  const rng = seededRng(7);
  return Array.from({ length: count }, () => {
    const strip = new Container();
    for (let row = 0; row < STRIP_ROWS; row++) {
      const texture = symbols[rng.int(PAYING)];
      for (let ghost = -2; ghost <= 2; ghost++) {
        const s = new Sprite(texture);
        s.anchor.set(0.5);
        s.setSize(STRIP_CELL * 0.86, STRIP_CELL * 1.3);
        s.position.set(STRIP_CELL / 2, row * STRIP_CELL + STRIP_CELL / 2 + ghost * 14);
        s.alpha = 0.26;
        strip.addChild(s);
      }
    }
    const texture = renderer.generateTexture({
      target: strip,
      resolution: 1,
      frame: new Rectangle(0, 0, STRIP_CELL, STRIP_CELL * STRIP_ROWS),
    });
    // The render target was created with a clamped sampler; changing the mode needs an explicit update.
    texture.source.style.addressMode = 'repeat';
    texture.source.style.update();
    strip.destroy({ children: true });
    return texture;
  });
}
/** Size of the pre-smeared reel strips, for the `TilingSprite` that shows them. */
export const BLUR_STRIP = { cell: STRIP_CELL, rows: STRIP_ROWS };

/** One atlas for every particle, so a single ParticleContainer draws all of them. */
export function createParticleTextures(renderer: Renderer): ParticleTextures {
  const art = new Graphics();
  // coin (0..32)
  art.circle(16, 16, 15).fill(0xffc24a).stroke({ width: 2, color: 0xfff3d6, alignment: 1 });
  art.circle(16, 16, 9).stroke({ width: 2, color: 0xc98a1e });
  // shard (32..64): a splinter
  art.poly([48, 1, 56, 18, 48, 31, 41, 16]).fill(0xffffff);
  // spark (64..96): a soft four-point star
  art.star(80, 16, 4, 15, 3.5).fill(0xffffff);
  art.circle(80, 16, 4).fill(0xffffff);
  const sheet = renderer.generateTexture({ target: art, resolution: 2, antialias: true, frame: new Rectangle(0, 0, 96, 32) });
  art.destroy();
  const frame = (x: number) => new Texture({ source: sheet.source, frame: new Rectangle(x, 0, 32, 32) });
  return { coin: frame(0), shard: frame(32), spark: frame(64) };
}

/** Build the glyph atlas for every number that is counted up, so the first win does not hitch. */
export function installBitmapFont() {
  BitmapFont.install({
    name: BITMAP_FONT,
    style: { fontFamily: FONT_DISPLAY, fontWeight: '700', fontSize: 64, fill: 0xffffff },
    chars: [['0', '9'], '.,×+- '],
    resolution: 2,
  });
}
