// The big-win panel: Spine coin, a title, a BitmapText count-up and one line of context.
// A big win escalates while it counts: the title starts at "Big win" and is replaced by "Mega win"
// and "Epic win" as the counter passes each threshold, so the size of the win is felt, not just
// read. It also carries the two feature messages. A tap (or the spin key) skips to the final number.
import { BitmapText, Container, FillGradient, Graphics, Text } from 'pixi.js';
import type { Spine } from '@esotericsoftware/spine-pixi-v8';
import gsap from 'gsap';
import { BITMAP_FONT, FONT_DISPLAY, FONT_UI, THEME } from './theme';

/** How big a win is, from an ordinary win up. */
export type Tier = 'win' | 'big' | 'mega' | 'epic';
/** Win size, in bets, where each tier starts. */
export const WIN_TIERS = { big: 15, mega: 40, epic: 100 } as const;
/** The tier of a win of `win` cents at a bet of `bet` cents. */
export const tierFor = (win: number, bet: number): Tier => {
  const x = bet > 0 ? win / bet : 0;
  return x >= WIN_TIERS.epic ? 'epic' : x >= WIN_TIERS.mega ? 'mega' : x >= WIN_TIERS.big ? 'big' : 'win';
};
const TITLES: Record<Tier, string> = { win: 'Nice win', big: 'Big win', mega: 'Mega win', epic: 'Epic win' };
const COUNT_SECONDS: Record<Tier, number> = { win: 1.1, big: 2.6, mega: 4.2, epic: 5.8 };
const RANK: Record<Tier, number> = { win: 0, big: 1, mega: 2, epic: 3 };

/** Callbacks for sound and effects, so the banner itself stays silent and reusable. */
export interface WinHooks {
  /** Fires about 24 times during the count, for the tick sound. */
  onTick?: () => void;
  /** Fires when the count enters a big-win tier, including the first one. */
  onTier?: (tier: Tier) => void;
}

/** Banner size in design pixels; the scene scales the banner to fit the screen. */
export const BANNER_W = 440;
export const BANNER_H = 230;

/** The win panel: Spine coin, title, a counting amount and a note. Amounts are whole cents. */
export class WinBanner extends Container {
  private title: Text;
  private amount: BitmapText;
  private note: Text;
  private coin: Spine | null = null;
  private tween: gsap.core.Tween | null = null;
  private counter = { v: 0 };

  constructor() {
    super();
    const panel = new FillGradient({
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: 0x1c3344 },
        { offset: 0.5, color: 0x0a1822 },
        { offset: 1, color: 0x04090e },
      ],
    });
    const backdrop = new Graphics()
      .roundRect(-BANNER_W / 2 + 4, -BANNER_H / 2 + 10, BANNER_W, BANNER_H, 22)
      .fill({ color: 0x000000, alpha: 0.45 })
      .roundRect(-BANNER_W / 2, -BANNER_H / 2, BANNER_W, BANNER_H, 22)
      .fill(panel)
      .stroke({ width: 2, color: THEME.gold, alpha: 0.9 })
      .roundRect(-BANNER_W / 2 + 6, -BANNER_H / 2 + 6, BANNER_W - 12, BANNER_H * 0.42, 16)
      .fill({ color: 0xffffff, alpha: 0.05 });
    this.title = new Text({
      text: '',
      style: { fontFamily: FONT_DISPLAY, fontWeight: '800', fontSize: 28, fill: THEME.cream, letterSpacing: 1 },
      resolution: 2,
    });
    this.title.anchor.set(0.5);
    this.title.position.set(0, -54);
    this.amount = new BitmapText({ text: '0.00', style: { fontFamily: BITMAP_FONT, fontSize: 62 } });
    this.amount.anchor.set(0.5);
    this.amount.position.set(0, 6);
    this.amount.tint = THEME.gold;
    this.note = new Text({
      text: '',
      style: { fontFamily: FONT_UI, fontWeight: '700', fontSize: 18, fill: THEME.cream },
      resolution: 2,
    });
    this.note.anchor.set(0.5);
    this.note.position.set(0, 74);
    this.addChild(backdrop, this.title, this.amount, this.note);
    this.visible = false;
    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.on('pointertap', () => this.skip());
  }

  /** The Spine coin arrives after the first frame; the banner works without it until then. */
  setCoin(coin: Spine) {
    this.coin = coin;
    coin.position.set(0, -BANNER_H / 2 - 6);
    coin.scale.set(0.3);
    this.addChildAt(coin, 1);
    if (this.visible) coin.state.setAnimation(0, 'animation', true);
  }

  private open(scale: number, title: string, note: string, hot: boolean) {
    this.title.text = title;
    this.title.style.fill = hot ? THEME.amber : THEME.cream;
    this.note.text = note;
    this.visible = true;
    this.alpha = 0;
    this.coin?.state.setAnimation(0, 'animation', true);
    gsap.killTweensOf(this);
    gsap.to(this, { alpha: 1, duration: 0.2 });
    gsap.fromTo(this.scale, { x: scale * 0.6, y: scale * 0.6 }, { x: scale, y: scale, duration: 0.45, ease: 'back.out(2.2)' });
  }

  /**
   * Count a win up (amounts in cents). Resolves with the final tier when the count ends.
   * With `title` the heading is fixed (e.g. "Free spins paid"); the tier hooks still fire.
   */
  showWin(win: number, bet: number, scale: number, note: string, hooks: WinHooks = {}, title?: string): Promise<Tier> {
    const final = tierFor(win, bet);
    let shown: Tier = 'win';
    this.open(scale, title ?? TITLES.win, note, final !== 'win');
    this.counter.v = 0;
    this.amount.text = '0.00';
    // A big win is announced as one from the first frame; it does not "become" big at 15x.
    const enter = (tier: Tier) => {
      if (RANK[tier] <= RANK[shown]) return;
      shown = tier;
      if (!title) this.title.text = TITLES[tier];
      gsap.fromTo(this.title.scale, { x: 1.7, y: 1.7 }, { x: 1, y: 1, duration: 0.45, ease: 'back.out(2.5)', overwrite: true });
      hooks.onTier?.(tier);
    };
    if (final !== 'win') enter('big');
    return new Promise((resolve) => {
      let last = -1;
      this.tween = gsap.to(this.counter, {
        v: win,
        duration: COUNT_SECONDS[final],
        ease: final === 'win' ? 'power2.out' : 'power1.in',
        onUpdate: () => {
          const v = this.counter.v;
          this.amount.text = (v / 100).toFixed(2);
          if (final !== 'win') enter(tierFor(v, bet));
          const step = Math.floor(v / Math.max(1, win / 24));
          if (step !== last) {
            last = step;
            hooks.onTick?.();
          }
        },
        onComplete: () => {
          this.amount.text = (win / 100).toFixed(2);
          gsap.fromTo(this.amount.scale, { x: 1.25, y: 1.25 }, { x: 1, y: 1, duration: 0.4, ease: 'back.out(3)' });
          resolve(final);
        },
      });
    });
  }

  /** A plain announcement, e.g. "Free spins" / "10". */
  showMessage(title: string, big: string, note: string, scale: number) {
    this.tween?.kill();
    this.open(scale, title, note, true);
    this.amount.text = big;
  }

  /** Jump the count-up to its final amount. The promise from `showWin` resolves as usual. */
  skip() {
    if (this.tween?.isActive()) this.tween.progress(1);
  }

  /** Fade out and stop any running count. */
  hide() {
    this.tween?.kill();
    gsap.killTweensOf(this);
    gsap.to(this, {
      alpha: 0,
      duration: 0.25,
      onComplete: () => {
        this.visible = false;
      },
    });
  }
}
