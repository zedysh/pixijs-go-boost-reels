/**
 * The Pixi side of the game. It owns the Application, the layers and the layout, and exposes the
 * presentation moves the controller sequences: startSpin → landModifier → stopReel → stampWilds →
 * playStep (per cascade) → celebrate → settle.
 *
 * It never decides anything: every symbol and amount it shows is passed in from a server
 * message. It also never reads the Redux store; the controller pushes what it needs.
 *
 * Layers, back to front: backdrop · tint · feature glow · equaliser · world (frame, reels,
 * meter, modifier; punched as one) · particles · popups · dimmer · win banner.
 *
 * Only the Pixi features this game uses are registered (see skipExtensionImports below).
 */
import 'pixi.js/events';
import 'pixi.js/filters'; // one custom filter: the shine across winning symbols
import { Application, BitmapText, Container, FillGradient, Graphics, NineSliceSprite, Sprite, Texture } from 'pixi.js';
import gsap from 'gsap';
import { MAX_BOOST, REELS, formatCents, type Modifier, type SymbolId } from '../engine/config';
import type { CascadeStep, Cell, Grid } from '../engine/spin';
import { BoostMeter } from './BoostMeter';
import { CHROME, computeLayout, type Layout } from './layout';
import { ModifierReel } from './ModifierReel';
import { Particles } from './Particles';
import { QualityGovernor } from './QualityGovernor';
import { Reels } from './Reels';
import {
  FRAME,
  SMALL_UNTIL,
  buildBlurStrips,
  createGlowTexture,
  createParticleTextures,
  installBitmapFont,
  loadSet,
  loadSymbols,
} from './textures';
import { BITMAP_FONT, SYMBOL_COLORS, THEME } from './theme';
import { WinBanner, type Tier, type WinHooks } from './WinBanner';
import { wait } from './timing';

/** HD or Lite. */
export type Quality = 'high' | 'low';
/** What the scene reports back. It never dispatches to the store itself. */
export interface SceneCallbacks {
  /** The frame rate stayed low in HD: the app should offer Lite. */
  onSlowDevice?: () => void;
}

const BARS = 30;
const BEAT = 60 / 112 / 2; // an eighth note at the music's tempo, for the equaliser

/** See the file header. */
export class SlotScene {
  /** Public for the ?debug tools, which read its renderer, ticker and stage. */
  readonly app = new Application();
  private bg = new Graphics();
  private featureGlow = new Graphics();
  private bars: { sprite: Sprite; target: number }[] = [];
  private barLayer = new Container();
  /** The rendered room. Null until (or unless) the image loads; a gradient stands in. */
  private backdrop: Sprite | null = null;
  /** Everything that takes a camera punch: frame, reels, meter, modifier display. */
  private world = new Container();
  private frame = new Graphics();
  private bezel: NineSliceSprite | null = null;
  private shade = new Graphics();
  private dimmer = new Graphics();
  private reels!: Reels;
  private meter = new BoostMeter();
  private modifier = new ModifierReel();
  private particles!: Particles;
  private popups = new Container();
  private banner = new WinBanner();
  private layout!: Layout;
  private quality: Quality = 'high';
  private energy = 0.25; // how hard the equaliser bounces, 0..1
  private boost = 0;
  private beatClock = 0;
  private destroyed = false;
  /** Resolves when the scene is built. destroy() waits on it: tearing Pixi down mid-init throws. */
  private ready: Promise<void> | null = null;
  /** True once the scene is built; until then quality changes only record the setting. */
  private built = false;
  /** Last measured frame rate, for the debug hook and the quality governor. */
  fps = 60;

  constructor(
    private host: HTMLElement,
    private cb: SceneCallbacks = {},
  ) {}

  /** Read through a method so the check is not narrowed away across an `await`: destroy() can run while init waits. */
  private isDestroyed(): boolean {
    return this.destroyed;
  }

  /** Create the PixiJS application and build the scene showing `grid`. Safe to call twice: the second call returns the first promise. */
  init(quality: Quality, grid: Grid): Promise<void> {
    this.quality = quality;
    this.ready ??= this.build(grid);
    return this.ready;
  }

  private async build(grid: Grid) {
    await this.app.init({
      resizeTo: this.host,
      antialias: this.quality === 'high', // MSAA is the first thing a weak GPU can do without
      autoDensity: true,
      resolution: this.resolutionFor(this.quality),
      background: THEME.ink, // an opaque canvas composites faster than a transparent one
      preference: 'webgl',
      powerPreference: 'high-performance',
      skipExtensionImports: true, // no accessibility, DOM or filter layers: the chrome is real DOM
    });
    if (this.destroyed) return;
    this.host.appendChild(this.app.canvas);
    this.app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Text is drawn with web fonts: wait for them, or the first labels render in a fallback face.
    const fonts = ["800 20px 'Unbounded'", "700 20px 'Unbounded'", "700 16px 'Hanken Grotesk'"];
    await Promise.all(fonts.map((f) => document.fonts.load(f))).catch(() => undefined);

    this.layout = computeLayout(this.app.screen.width, this.app.screen.height);
    const small = this.layout.cell * this.resolutionFor(this.quality) <= SMALL_UNTIL;
    const [symbols, set] = await Promise.all([loadSymbols(small), loadSet(small)]);
    if (this.isDestroyed()) return;
    installBitmapFont();

    if (set.studio) {
      this.backdrop = new Sprite(set.studio);
      this.backdrop.anchor.set(0.5);
    }
    if (set.frame) {
      const corner = FRAME.corner;
      this.bezel = new NineSliceSprite({
        texture: set.frame,
        leftWidth: corner,
        topHeight: corner,
        rightWidth: corner,
        bottomHeight: corner,
      });
    }
    this.reels = new Reels(symbols, buildBlurStrips(this.app.renderer, symbols), createGlowTexture(this.app.renderer));
    this.reels.onBreak = (symbol, x, y) => this.shatter(symbol, x, y);
    this.reels.onScatter = (x, y) => this.particles.burst(x, y, { kind: 'spark', count: 10, speed: 240, tint: THEME.cyan });
    this.modifier.onTick = () => this.onModifierTick?.();
    this.particles = new Particles(createParticleTextures(this.app.renderer), this.app.screen.width, this.app.screen.height);
    for (let i = 0; i < BARS; i++) {
      const sprite = new Sprite(Texture.WHITE);
      sprite.anchor.set(0.5, 1);
      this.barLayer.addChild(sprite);
      this.bars.push({ sprite, target: 0.1 });
    }
    this.featureGlow.alpha = 0;
    this.popups.eventMode = 'none';
    this.dimmer.alpha = 0;
    this.world.addChild(this.frame, this.reels, this.shade, this.meter, this.modifier);
    if (this.bezel) this.world.addChildAt(this.bezel, 1);
    if (this.backdrop) this.app.stage.addChild(this.backdrop);
    this.app.stage.addChild(this.bg, this.featureGlow, this.barLayer, this.world, this.particles, this.popups, this.dimmer, this.banner);

    // The room drifts a few pixels against the pointer: cheap depth on a desktop.
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('globalpointermove', (e) => {
      if (!this.backdrop || this.quality !== 'high') return;
      const { width, height } = this.app.screen;
      gsap.to(this.backdrop, {
        x: width / 2 - (e.global.x / width - 0.5) * 14,
        y: height / 2 - (e.global.y / height - 0.5) * 8,
        duration: 0.6,
        overwrite: true,
      });
    });

    this.reels.show(grid);
    this.built = true;
    this.app.renderer.on('resize', () => this.relayout());
    this.relayout();
    this.applyQuality(this.quality);

    const governor = new QualityGovernor();
    const auto = !new URLSearchParams(location.search).has('noauto');
    this.app.ticker.add((t) => {
      const dt = Math.min(t.deltaMS / 1000, 0.1);
      this.reels.update(dt);
      this.particles.update(dt);
      this.updateBars(dt);
      const verdict = governor.frame(t.elapsedMS, auto && this.quality === 'high');
      this.fps = governor.fps;
      if (verdict === 'slow') this.cb.onSlowDevice?.();
    });
    this.loadCoin();
  }

  /** The Spine runtime and coin are only needed for a big win: fetch them when the browser is idle. */
  private loadCoin() {
    const load = () => {
      import('./spineCoin')
        .then((m) => m.loadCoin(this.app.renderer))
        .then((coin) => {
          if (!this.destroyed) this.banner.setCoin(coin);
        })
        .catch(() => undefined); // the banner works without it
    };
    // The timeout matters: a game that renders every frame may never be "idle".
    if ('requestIdleCallback' in window) window.requestIdleCallback(load, { timeout: 2500 });
    else setTimeout(load, 1200);
  }

  /** Tear the scene down. Waits for `init` first: PixiJS v8 throws if it is destroyed half way through initialising. */
  destroy() {
    this.destroyed = true;
    const done = () => {
      gsap.killTweensOf('*');
      this.app.destroy(true, { children: true });
    };
    // destroy() before init() resolves would throw: chain it
    if (this.ready) void this.ready.then(done, done);
  }

  // ---------- quality and layout ----------

  private resolutionFor(q: Quality) {
    return q === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  }

  /** Switch between HD and Lite: resolution, particle budget, the shine filter and the equaliser. */
  applyQuality(q: Quality) {
    this.quality = q;
    if (!this.built) return;
    const res = this.resolutionFor(q);
    if (this.app.renderer.resolution !== res) this.app.renderer.resize(this.app.screen.width, this.app.screen.height, res);
    this.particles.budget = q === 'high' ? 420 : 140;
    this.barLayer.visible = q === 'high';
    this.reels.setShine(q === 'high'); // the one filter pass in the game
  }

  private relayout() {
    const { width, height } = this.app.screen;
    const L = (this.layout = computeLayout(width, height));
    const c = L.cell;
    const { x, y, w, h } = L.reels;

    // room: a vertical wash and a pool of light behind the reels
    const wash = new FillGradient({
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: THEME.deep },
        { offset: 1, color: THEME.ink },
      ],
    });
    const pool = (rgb: string, a: number) =>
      new FillGradient({
        type: 'radial',
        center: { x: 0.5, y: 0.5 },
        innerRadius: 0,
        outerCenter: { x: 0.5, y: 0.5 },
        outerRadius: 0.5,
        colorStops: [
          { offset: 0, color: `rgba(${rgb},${a})` },
          { offset: 1, color: `rgba(${rgb},0)` },
        ],
      });
    this.bg.clear();
    if (this.backdrop) {
      // cover the screen, with a margin for the parallax drift
      const texture = this.backdrop.texture;
      this.backdrop.scale.set(Math.max(width / texture.width, height / texture.height) * 1.04);
      this.backdrop.position.set(width / 2, height / 2);
      // keep the middle calm behind the reels and the edges dark under the chrome
      this.bg.rect(0, 0, width, height).fill({ color: THEME.ink, alpha: 0.28 });
    } else {
      this.bg.rect(0, 0, width, height).fill(wash);
    }
    this.bg.ellipse(x + w / 2, y + h / 2, w * 0.95, h * 1.25).fill(pool('57,208,216', 0.16));
    this.dimmer.clear().rect(0, 0, width, height).fill(0x02060a);
    // the camera punch scales the machine about the middle of the reels
    this.world.pivot.set(x + w / 2, y + h / 2);
    this.world.position.set(x + w / 2, y + h / 2);
    this.featureGlow
      .clear()
      .ellipse(x + w / 2, y + h / 2, w * 1.05, h * 1.4)
      .fill(pool('255,59,78', 0.34));

    // rack frame: brushed aluminium bezel around a dark recess
    const pad = c * 0.16;
    const alu = new FillGradient({
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: THEME.alu[0] },
        { offset: 0.35, color: THEME.alu[1] },
        { offset: 1, color: THEME.alu[2] },
      ],
    });
    const g = this.frame.clear();
    g.roundRect(x - pad, y - pad + 12, w + pad * 2, h + pad * 2, pad * 1.4).fill({ color: 0x000000, alpha: 0.5 });
    if (this.bezel) {
      // nine-slice: scale the sprite so the rendered bezel is `pad` wide, then stretch the middle
      const k = pad / FRAME.bezel;
      this.bezel.scale.set(k);
      this.bezel.position.set(x - pad, y - pad);
      this.bezel.width = (w + pad * 2) / k;
      this.bezel.height = (h + pad * 2) / k;
    } else {
      g.roundRect(x - pad, y - pad, w + pad * 2, h + pad * 2, pad * 1.4)
        .fill(alu)
        .stroke({ width: 1.5, color: 0x0a0f14, alpha: 0.9 });
    }
    g.roundRect(x - 3, y - 3, w + 6, h + 6, 6).fill(THEME.recess);
    for (let reel = 0; reel < REELS; reel++) {
      if (reel % 2 === 1) g.rect(x + reel * c, y, c, h).fill({ color: 0xffffff, alpha: 0.028 });
      if (reel > 0) g.rect(x + reel * c - 0.75, y, 1.5, h).fill({ color: 0xffffff, alpha: 0.07 });
    }
    // symbols roll under the bezel: darken the top and bottom edges of the window
    const edge = (from: number, to: number) =>
      new FillGradient({
        end: { x: 0, y: 1 },
        colorStops: [
          { offset: 0, color: `rgba(0,0,0,${from})` },
          { offset: 1, color: `rgba(0,0,0,${to})` },
        ],
      });
    this.shade
      .clear()
      .rect(x, y, w, c * 0.24)
      .fill(edge(0.62, 0))
      .rect(x, y + h - c * 0.24, w, c * 0.24)
      .fill(edge(0, 0.62));

    this.reels.layout(L.reels, c);
    this.meter.layout(L.meter, L.meter.vertical);
    this.modifier.layout(L.modifier);
    this.banner.position.set(L.banner.x, L.banner.y);
    this.banner.scale.set(L.banner.scale);
    this.particles.resize(width, height);

    // equaliser along the bottom of the play area, behind the frame
    const floor = height - (L.orientation === 'landscape' ? CHROME.bottomLandscape : CHROME.bottomPortrait);
    const slot = width / BARS;
    this.bars.forEach((bar, i) => {
      bar.sprite.position.set(slot * (i + 0.5), floor);
      bar.sprite.width = slot * 0.56;
    });
  }

  private updateBars(dt: number) {
    if (!this.barLayer.visible) return;
    this.beatClock += dt;
    if (this.beatClock >= BEAT) {
      this.beatClock %= BEAT;
      for (const bar of this.bars) bar.target = 0.06 + Math.random() * this.energy;
    }
    const max = this.layout.height * 0.26;
    const tint = THEME.ladder[this.boost];
    for (const bar of this.bars) {
      const sprite = bar.sprite;
      const h = sprite.height + (bar.target * max - sprite.height) * Math.min(1, dt * 14);
      sprite.height = h;
      sprite.tint = tint;
      sprite.alpha = 0.16;
      bar.target *= 1 - dt * 1.6; // fall back between beats
    }
  }

  // ---------- presentation moves ----------

  /** Hook for the modifier reel's tick sound. */
  onModifierTick: (() => void) | null = null;

  /** Set every reel and the modifier reel rolling. They roll until told where to stop. */
  startSpin() {
    this.energy = 0.7;
    this.reels.settle();
    this.reels.startSpin();
    this.modifier.spin();
  }

  /** Stop the modifier reel on `modifier`. Resolves when it has landed. */
  landModifier(modifier: Modifier) {
    return this.modifier.land(modifier);
  }

  /** Stop one reel on `column` (top to bottom). Resolves when its symbols have touched down. */
  stopReel(reel: number, column: readonly SymbolId[]) {
    return this.reels.stopReel(reel, column);
  }

  /** Put the reels back on a grid without a result, e.g. when the server refuses a spin. */
  abortSpin(grid: Grid) {
    this.modifier.reset();
    this.energy = 0.25;
    return Promise.all(grid.map((column, reel) => this.reels.stopReel(reel, column)));
  }

  stampWilds(cells: readonly Cell[], onStamp: () => void) {
    return this.reels.stampWilds(cells, (x, y) => {
      this.particles.burst(x, y, { kind: 'spark', count: 14, speed: 320, tint: THEME.gold });
      onStamp();
    });
  }

  /** Move the meter and tint the room to match. */
  setBoost(level: number, animate = false) {
    const rose = level > this.boost;
    this.boost = Math.min(level, MAX_BOOST);
    this.meter.setLevel(this.boost, animate);
    if (animate && rose) this.punch(0.6 + this.boost * 0.25);
    this.energy = Math.max(this.energy, 0.4 + this.boost * 0.15);
  }

  /** One cascade: show the win, break the winners, drop the rest. */
  async playStep(step: CascadeStep, onClear: () => void, onLand: () => void) {
    const centre = step.cleared.reduce(
      (acc, [reel, row]) => {
        const p = this.reels.cellPoint(reel, row);
        return { x: acc.x + p.x / step.cleared.length, y: acc.y + p.y / step.cleared.length };
      },
      { x: 0, y: 0 },
    );
    this.popup(`+${formatCents(step.amount)}`, centre.x, centre.y, step.boost > 1 ? THEME.ladder[this.boost] : THEME.cream);
    await this.reels.highlight(step.cleared, THEME.amber);
    onClear();
    await this.reels.clear(step.cleared);
    await this.reels.drop(step.grid);
    onLand();
  }

  /** Suspense on one reel while it is still turning (-1 ends it). */
  tease(reel: number) {
    this.reels.tease(reel);
  }

  /** A short scale kick on the whole machine, for impacts. Strength 1 is about 1%. */
  punch(strength = 1) {
    if (this.quality !== 'high') return;
    const s = 1 + 0.012 * strength;
    gsap.fromTo(this.world.scale, { x: s, y: s }, { x: 1, y: 1, duration: 0.4, ease: 'elastic.out(1, 0.45)', overwrite: true });
  }

  /** Frame the scatters that triggered the feature. */
  async pulse(cells: readonly Cell[]) {
    await this.reels.highlight(cells, THEME.cyan, 0.9);
    this.reels.settle();
  }

  private dim(on: boolean) {
    gsap.to(this.dimmer, { alpha: on ? 0.62 : 0, duration: on ? 0.3 : 0.4, overwrite: true });
  }

  /**
   * Count a win up on the banner (amounts in cents). The room dims, and each tier the count
   * passes (big, mega, epic) lands with coins and a punch. Skippable with skip().
   */
  async celebrate(win: number, bet: number, note: string, hooks: WinHooks = {}, title?: string): Promise<Tier> {
    this.dim(true);
    const coins: Record<Tier, number> = { win: 0, big: 36, mega: 60, epic: 90 };
    const tier = await this.banner.showWin(
      win,
      bet,
      this.layout.banner.scale,
      note,
      {
        ...(hooks.onTick && { onTick: hooks.onTick }),
        onTier: (reached) => {
          this.particles.shower(this.quality === 'high' ? coins[reached] : Math.round(coins[reached] / 3));
          this.punch(reached === 'big' ? 1.5 : 2.5);
          hooks.onTier?.(reached);
        },
      },
      title,
    );
    await wait(1.1);
    this.banner.hide();
    this.dim(false);
    return tier;
  }

  /** Jump a running count-up to its final number. */
  skip() {
    this.banner.skip();
  }

  /** A feature message that holds for `seconds`. */
  async announce(title: string, big: string, note: string, seconds: number) {
    this.dim(true);
    this.banner.showMessage(title, big, note, this.layout.banner.scale);
    await wait(seconds);
    this.banner.hide();
    this.dim(false);
    await wait(0.25);
  }

  /** Free spins look different: the room turns from cool to hot. */
  setFeature(on: boolean) {
    gsap.to(this.featureGlow, { alpha: on ? 1 : 0, duration: 0.8 });
  }

  /** The spin is over: calm down. */
  settle() {
    this.energy = 0.25;
    this.reels.settle();
  }

  private shatter(symbol: SymbolId, x: number, y: number) {
    const hd = this.quality === 'high';
    this.particles.burst(x, y, { kind: 'shard', count: hd ? 8 : 3, speed: 300, tint: SYMBOL_COLORS[symbol], gravity: 900 });
    if (hd) this.particles.burst(x, y, { kind: 'spark', count: 4, speed: 180, tint: 0xffffff });
  }

  private popup(text: string, x: number, y: number, tint: number) {
    const label = new BitmapText({ text, style: { fontFamily: BITMAP_FONT, fontSize: Math.max(26, this.layout.cell * 0.34) } });
    label.anchor.set(0.5);
    label.position.set(x, y);
    label.tint = tint;
    this.popups.addChild(label);
    gsap.fromTo(label.scale, { x: 0.4, y: 0.4 }, { x: 1, y: 1, duration: 0.3, ease: 'back.out(3)' });
    gsap.to(label, {
      y: y - this.layout.cell * 0.5,
      alpha: 0,
      duration: 0.6,
      delay: 0.55,
      ease: 'power1.in',
      onComplete: () => label.destroy(),
    });
  }
}
