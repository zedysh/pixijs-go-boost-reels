// The reel window: five columns of three symbols behind one mask.
//
// Spinning is a trick of two layers per column. The real symbols drop out of view, a pre-blurred
// strip scrolls in their place (one TilingSprite, so a spinning reel is a single quad), and the
// symbols the server chose drop back in with a bounce. Cascades then work on the real sprites:
// winners break, survivors fall, new ones enter from above.
import { Container, Filter, Graphics, Sprite, TilingSprite, defaultFilterVert, type Texture } from 'pixi.js';
import gsap from 'gsap';
import { REELS, ROWS, SCATTER, WILD, type SymbolId } from '../engine/config';
import type { Cell, Grid } from '../engine/spin';
import type { Rect } from './layout';
import { BLUR_STRIP } from './textures';
import { SYMBOL_COLORS, THEME } from './theme';
import { wait } from './timing';

// One light band sweeping diagonally across whatever the filter covers, added only where there
// is something to shine on. All winning symbols share a single filter pass.
const SHINE_FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform float uProgress;

void main() {
  vec4 color = texture(uTexture, vTextureCoord);
  vec2 uv = vTextureCoord * uInputSize.xy / uOutputFrame.zw; // 0..1 across the filtered area
  float band = smoothstep(0.1, 0.0, abs(uv.x + uv.y * 0.35 - uProgress * 1.35));
  finalColor = color + vec4(vec3(band * 0.8) * color.a, 0.0); // premultiplied: scale by alpha
}
`;

const DIMMED = 0x4d5761;
const key = (reel: number, row: number) => reel * ROWS + row;

interface Column {
  /** The three real symbols. Moves as one when the reel spins out or lands. */
  cells: Container;
  blur: TilingSprite;
  spinning: boolean;
}

/** The 5×3 reel window. See the file header for how spinning, cascades and win highlights are drawn. */
export class Reels extends Container {
  private clip = new Graphics();
  private masked = new Container();
  private frames = new Graphics();
  /** Additive glows behind the winning symbols. */
  private glows = new Container();
  /** Winners are lifted out of the mask into this layer so they can pop and share one shine pass. */
  private winLayer = new Container();
  private lifted: { sprite: Sprite; reel: number }[] = [];
  private teaser = new Graphics();
  private teased = -1;
  private shine: Filter | null = null;
  /** The shine filter's uniform values, typed here because Pixi exposes filter resources as `any`. */
  private shineUniforms: { uProgress: number } | null = null;
  private shineState = { progress: 0 };
  private glowPool: Sprite[] = [];
  private columns: Column[] = [];
  private sprites: (Sprite | null)[][] = [];
  private pool: Sprite[] = [];
  private cell = 100;
  private unit = 1; // sprite scale that fits a symbol into one cell
  private grid: Grid = [];
  private baseY = 0;

  /** A symbol broke at this stage position: the scene answers with particles. */
  onBreak: ((symbol: SymbolId, x: number, y: number) => void) | null = null;
  /** A scatter touched down at this stage position. */
  onScatter: ((x: number, y: number) => void) | null = null;

  constructor(
    private symbols: Texture[],
    blurStrips: Texture[],
    private glowTexture: Texture,
  ) {
    super();
    for (let reel = 0; reel < REELS; reel++) {
      const cells = new Container();
      const blur = new TilingSprite({ texture: blurStrips[reel % blurStrips.length], width: 100, height: 300 });
      blur.visible = false;
      this.masked.addChild(blur, cells);
      this.columns.push({ cells, blur, spinning: false });
      this.sprites.push([]);
    }
    this.masked.mask = this.clip;
    this.addChild(this.clip, this.masked, this.glows, this.frames, this.winLayer, this.teaser);
    this.eventMode = 'none';
  }

  /** The shine is a filter pass; Lite mode goes without it. */
  setShine(enabled: boolean) {
    if (!enabled) {
      this.shine = null;
      this.shineUniforms = null;
      this.winLayer.filters = null;
      return;
    }
    if (this.shine) return;
    this.shine = Filter.from({
      gl: { vertex: defaultFilterVert, fragment: SHINE_FRAGMENT },
      resources: { shine: { uProgress: { value: 0, type: 'f32' } } },
      resolution: 'inherit',
    });
    this.shineUniforms = (this.shine.resources as { shine: { uniforms: { uProgress: number } } }).shine.uniforms;
  }

  /** Fit into `rect` (CSS pixels) with square cells of `cell` pixels. */
  layout(rect: Rect, cell: number) {
    this.position.set(rect.x, rect.y);
    this.baseY = rect.y;
    this.cell = cell;
    this.unit = (cell * 0.95) / this.symbols[0].width;
    this.clip.clear().rect(0, 0, rect.w, rect.h).fill(0xffffff);
    this.columns.forEach((col, reel) => {
      col.cells.x = reel * cell;
      col.blur.x = reel * cell;
      col.blur.width = cell;
      col.blur.height = rect.h;
      col.blur.tileScale.set(cell / BLUR_STRIP.cell);
    });
    this.sprites.forEach((column) =>
      column.forEach((sprite, row) => {
        if (!sprite) return;
        sprite.scale.set(this.unit);
        this.rest(sprite, row);
      }),
    );
    this.frames.clear();
    this.teaser.clear();
  }

  /** Scroll the blur strips. Called every frame. */
  update(dt: number) {
    for (const col of this.columns) {
      if (col.spinning) col.blur.tilePosition.y += dt * BLUR_STRIP.cell * 26;
    }
  }

  /** Put a grid on screen at once, with no animation. */
  show(grid: Grid) {
    this.grid = grid.map((column) => [...column]);
    grid.forEach((column, reel) => this.fill(reel, column));
  }

  /** Start every reel rolling. Any win highlight still on screen is cleared first. */
  startSpin() {
    this.settle();
    this.frames.clear();
    this.columns.forEach((col, reel) => {
      gsap.killTweensOf(col.cells);
      gsap.to(col.cells, {
        y: this.cell * (ROWS + 0.3),
        duration: 0.24,
        delay: reel * 0.05,
        ease: 'back.in(1.6)',
        onComplete: () => {
          col.cells.visible = false;
          col.blur.alpha = 1;
          col.blur.visible = true;
          col.spinning = true;
        },
      });
    });
  }

  /** Land one reel on its three symbols. Resolves when it has settled. */
  stopReel(reel: number, column: readonly SymbolId[]): Promise<void> {
    const col = this.columns[reel];
    gsap.killTweensOf(col.cells);
    col.spinning = false;
    this.grid[reel] = [...column];
    this.fill(reel, column);
    col.cells.visible = true;
    col.cells.y = -this.cell * (ROWS + 0.3);
    gsap.to(col.blur, {
      alpha: 0,
      duration: 0.12,
      onComplete: () => {
        col.blur.visible = false;
      },
    });
    // touchdown is about 0.2 s in: squash each symbol as it lands, and announce a scatter
    gsap.delayedCall(0.2, () => {
      this.sprites[reel].forEach((sprite, row) => {
        if (!sprite) return;
        this.squash(sprite);
        if (column[row] === SCATTER) {
          const at = this.cellPoint(reel, row);
          this.onScatter?.(at.x, at.y);
        }
      });
    });
    return new Promise((resolve) => {
      gsap.to(col.cells, { y: 0, duration: 0.36, ease: 'back.out(1.5)', onComplete: resolve });
    });
  }

  /**
   * Suspense on one reel: the others dim and a frame pulses around it. Pass -1 to end it.
   * Used when the feature needs just one more scatter.
   */
  tease(reel: number) {
    gsap.killTweensOf(this.teaser);
    this.teaser.clear();
    this.teased = reel;
    this.sprites.forEach((column, r) =>
      column.forEach((sprite) => {
        if (sprite) sprite.tint = reel >= 0 && r !== reel ? DIMMED : 0xffffff;
      }),
    );
    if (reel < 0) return;
    const c = this.cell;
    this.teaser.roundRect(reel * c + 2, 2, c - 4, c * ROWS - 4, c * 0.1).stroke({ width: 4, color: THEME.cyan });
    gsap.fromTo(this.teaser, { alpha: 0.25 }, { alpha: 1, duration: 0.22, repeat: -1, yoyo: true, ease: 'sine.inOut' });
  }

  /**
   * Show a win: the given cells are framed, lifted above the mask, popped, lit from behind and
   * swept by the shine; everything else dims. Resolves after `hold` seconds.
   */
  highlight(cells: readonly Cell[], color: number, hold = 0.7): Promise<void> {
    const hot = new Set(cells.map(([reel, row]) => key(reel, row)));
    const c = this.cell;
    this.frames.clear();
    this.sprites.forEach((column, reel) =>
      column.forEach((sprite, row) => {
        if (!sprite) return;
        if (!hot.has(key(reel, row))) {
          sprite.tint = DIMMED;
          return;
        }
        sprite.tint = 0xffffff;
        if (sprite.parent !== this.winLayer) {
          sprite.x += reel * c;
          this.winLayer.addChild(sprite);
          this.lifted.push({ sprite, reel });
        }
        const glow = this.glowPool.pop() ?? new Sprite(this.glowTexture);
        glow.anchor.set(0.5);
        glow.blendMode = 'add';
        glow.tint = SYMBOL_COLORS[this.grid[reel][row]];
        glow.position.copyFrom(sprite.position);
        glow.setSize(c * 1.7);
        this.glows.addChild(glow);
        gsap.fromTo(glow, { alpha: 0 }, { alpha: 0.9, duration: 0.2 });
        // pop, then breathe
        gsap.fromTo(
          sprite.scale,
          { x: this.unit, y: this.unit },
          { x: this.unit * 1.17, y: this.unit * 1.17, duration: 0.2, ease: 'back.out(3)' },
        );
        gsap.to(sprite.scale, {
          x: this.unit * 1.09,
          y: this.unit * 1.09,
          duration: 0.24,
          delay: 0.2,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        });
        this.frames
          .roundRect(reel * c + 3, row * c + 3, c - 6, c - 6, c * 0.12)
          .fill({ color, alpha: 0.1 })
          .stroke({ width: 3, color, alpha: 0.95 });
      }),
    );
    gsap.fromTo(this.frames, { alpha: 0 }, { alpha: 1, duration: 0.12 });
    if (this.shine) {
      const shine = this.shine;
      this.winLayer.filters = [shine];
      gsap.fromTo(
        this.shineState,
        { progress: -0.15 },
        {
          progress: 1.15,
          duration: Math.min(0.6, hold * 0.85),
          delay: 0.1,
          ease: 'power1.inOut',
          onUpdate: () => {
            if (this.shineUniforms) this.shineUniforms.uProgress = this.shineState.progress;
          },
        },
      );
    }
    return wait(hold);
  }

  /** Break the given symbols and leave their cells empty. */
  clear(cells: readonly Cell[]): Promise<void> {
    gsap.to(this.frames, { alpha: 0, duration: 0.15 });
    this.fadeGlows();
    this.lifted = []; // the winners are about to be recycled from the win layer
    for (const [reel, row] of cells) {
      const sprite = this.sprites[reel][row];
      if (!sprite) continue;
      this.sprites[reel][row] = null;
      const at = this.cellPoint(reel, row);
      this.onBreak?.(this.grid[reel][row], at.x, at.y);
      gsap.killTweensOf(sprite.scale);
      gsap.to(sprite.scale, { x: 0, y: 0, duration: 0.22, ease: 'back.in(2)' });
      gsap.to(sprite, { rotation: 0.5, alpha: 0, duration: 0.22, onComplete: () => this.recycle(sprite) });
    }
    return wait(0.24).then(() => {
      this.winLayer.filters = null;
    });
  }

  /** Let the survivors fall and bring the new symbols of `next` in from above. */
  drop(next: Grid): Promise<void> {
    const c = this.cell;
    let longest = 0;
    this.columns.forEach((col, reel) => {
      const survivors = this.sprites[reel].filter((s): s is Sprite => s !== null);
      const fresh = ROWS - survivors.length;
      const column: Sprite[] = [];
      for (let i = 0; i < fresh; i++) {
        const sprite = this.take(next[reel][i]);
        this.rest(sprite, i - fresh); // queued above the window
        col.cells.addChild(sprite);
        column.push(sprite);
      }
      column.push(...survivors);
      column.forEach((sprite, row) => {
        sprite.tint = 0xffffff;
        const y = row * c + c / 2;
        const rows = (y - sprite.y) / c;
        if (rows < 0.01) return;
        const duration = 0.2 + rows * 0.07;
        longest = Math.max(longest, duration + reel * 0.03);
        gsap.to(sprite, { y, duration, delay: reel * 0.03, ease: 'power2.in', onComplete: () => this.squash(sprite) });
      });
      this.sprites[reel] = column;
    });
    this.grid = next.map((column) => [...column]);
    return wait(longest + 0.02);
  }

  /** Stamp wilds onto the given cells, one after another. `onStamp` fires as each one lands. */
  async stampWilds(cells: readonly Cell[], onStamp: (x: number, y: number) => void): Promise<void> {
    for (const [reel, row] of cells) {
      const target = this.sprites[reel][row];
      if (!target) continue;
      const stamp = this.take(WILD);
      stamp.position.set(reel * this.cell + this.cell / 2, row * this.cell + this.cell / 2);
      stamp.scale.set(this.unit * 2.6);
      stamp.alpha = 0;
      this.addChild(stamp);
      gsap.to(stamp, { alpha: 1, duration: 0.12 });
      await new Promise<void>((resolve) => {
        gsap.to(stamp.scale, { x: this.unit, y: this.unit, duration: 0.2, ease: 'power3.in', onComplete: resolve });
      });
      target.texture = this.symbols[WILD];
      this.grid[reel][row] = WILD;
      this.recycle(stamp);
      const at = this.cellPoint(reel, row);
      onStamp(at.x, at.y);
      gsap.fromTo(this, { y: this.baseY + 5 }, { y: this.baseY, duration: 0.25, ease: 'elastic.out(1, 0.4)', overwrite: true });
      await wait(0.12);
    }
  }

  /** Back to a plain grid: no frames, nothing dimmed, nothing lifted. */
  settle() {
    gsap.to(this.frames, { alpha: 0, duration: 0.2 });
    this.fadeGlows();
    this.winLayer.filters = null;
    for (const { sprite, reel } of this.lifted) {
      gsap.killTweensOf(sprite.scale);
      sprite.scale.set(this.unit);
      sprite.x -= reel * this.cell;
      this.columns[reel].cells.addChild(sprite);
    }
    this.lifted = [];
    if (this.teased >= 0) this.tease(-1);
    this.sprites.forEach((column) =>
      column.forEach((sprite) => {
        if (sprite) sprite.tint = 0xffffff;
      }),
    );
  }

  private fadeGlows() {
    for (const glow of [...this.glows.children] as Sprite[]) {
      gsap.to(glow, {
        alpha: 0,
        duration: 0.2,
        onComplete: () => {
          glow.removeFromParent();
          this.glowPool.push(glow);
        },
      });
    }
  }

  /** The little squash-and-settle a symbol does when it lands. */
  private squash(sprite: Sprite) {
    if (sprite.parent === this.winLayer) return;
    gsap.fromTo(
      sprite.scale,
      { x: this.unit * 1.09, y: this.unit * 0.88 },
      { x: this.unit, y: this.unit, duration: 0.32, ease: 'elastic.out(1, 0.5)', overwrite: true },
    );
  }

  /** Centre of a cell in stage coordinates. */
  cellPoint(reel: number, row: number) {
    return this.toGlobal({ x: reel * this.cell + this.cell / 2, y: row * this.cell + this.cell / 2 });
  }

  // ---------- sprites ----------

  private fill(reel: number, column: readonly SymbolId[]) {
    const col = this.columns[reel];
    this.sprites[reel].forEach((sprite) => sprite && this.recycle(sprite));
    this.sprites[reel] = column.map((symbol, row) => {
      const sprite = this.take(symbol);
      this.rest(sprite, row);
      col.cells.addChild(sprite);
      return sprite;
    });
  }

  private take(symbol: SymbolId): Sprite {
    const sprite = this.pool.pop() ?? new Sprite();
    sprite.texture = this.symbols[symbol];
    sprite.anchor.set(0.5);
    sprite.scale.set(this.unit);
    sprite.tint = 0xffffff;
    sprite.alpha = 1;
    sprite.rotation = 0;
    return sprite;
  }

  private recycle(sprite: Sprite) {
    gsap.killTweensOf(sprite);
    gsap.killTweensOf(sprite.scale);
    sprite.removeFromParent();
    this.pool.push(sprite);
  }

  private rest(sprite: Sprite, row: number) {
    sprite.position.set(this.cell / 2, row * this.cell + this.cell / 2);
  }
}
