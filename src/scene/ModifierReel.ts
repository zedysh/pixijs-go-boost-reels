// The modifier reel: a small display above the reels that rolls on every spin and lands on
// nothing, a head start on the boost ladder, or a drop of wilds.
import { Container, Graphics, Text } from 'pixi.js';
import gsap from 'gsap';
import { MODIFIERS, type Modifier } from '../engine/config';
import type { Rect } from './layout';
import { FONT_DISPLAY, THEME } from './theme';

/** What the reel shows for each modifier. Also used by the status line. */
export const MODIFIER_LABELS: Record<Modifier, string> = {
  none: 'No FX',
  boost1: 'Boost +1',
  boost2: 'Boost +2',
  wilds: 'Wild drop',
};

/** See the file header. */
export class ModifierReel extends Container {
  private panel = new Graphics();
  private clip = new Graphics();
  private text: Text; // `label` is already a Container property
  private roll: gsap.core.Tween | null = null;
  private h = 40;

  /** Called on each roll step, for the tick sound. */
  onTick: (() => void) | null = null;

  constructor() {
    super();
    this.text = new Text({
      text: 'FX',
      style: { fontFamily: FONT_DISPLAY, fontWeight: '700', fontSize: 18, fill: THEME.dim, letterSpacing: 1 },
      resolution: 2,
    });
    this.text.anchor.set(0.5);
    this.text.mask = this.clip;
    this.addChild(this.panel, this.clip, this.text);
    this.eventMode = 'none';
  }

  /** Fit into `rect` (CSS pixels). */
  layout(rect: Rect) {
    this.position.set(rect.x + rect.w / 2, rect.y + rect.h / 2);
    this.h = rect.h;
    const r = rect.h * 0.3;
    this.panel
      .clear()
      .roundRect(-rect.w / 2, -rect.h / 2, rect.w, rect.h, r)
      .fill(THEME.recess)
      .stroke({ width: 1.5, color: THEME.alu[1], alpha: 0.9 })
      .roundRect(-rect.w / 2 + 3, -rect.h / 2 + 3, rect.w - 6, rect.h * 0.4, r * 0.8)
      .fill({ color: 0xffffff, alpha: 0.04 });
    this.clip
      .clear()
      .rect(-rect.w / 2, -rect.h / 2, rect.w, rect.h)
      .fill(0xffffff);
    this.text.style.fontSize = Math.max(12, rect.h * 0.44);
  }

  /** Roll through the labels until land() is called. */
  spin() {
    this.roll?.kill();
    let i = 0;
    this.text.style.fill = THEME.dim;
    this.roll = gsap.fromTo(
      this.text,
      { y: -this.h * 0.7 },
      {
        y: this.h * 0.7,
        duration: 0.09,
        ease: 'none',
        repeat: -1,
        onRepeat: () => {
          this.text.text = MODIFIER_LABELS[MODIFIERS[++i % MODIFIERS.length]];
          this.onTick?.();
        },
      },
    );
  }

  /** Stop rolling and show `modifier`. Resolves when the label has dropped in. */
  land(modifier: Modifier): Promise<void> {
    this.roll?.kill();
    this.roll = null;
    const active = modifier !== 'none';
    this.text.text = MODIFIER_LABELS[modifier];
    this.text.style.fill = active ? THEME.amber : THEME.dim;
    return new Promise((resolve) => {
      gsap.fromTo(this.text, { y: -this.h * 0.7 }, { y: 0, duration: 0.3, ease: 'back.out(2.2)', onComplete: resolve });
      if (active) gsap.fromTo(this.scale, { x: 1.14, y: 1.14 }, { x: 1, y: 1, duration: 0.5, ease: 'elastic.out(1, 0.5)' });
    });
  }

  /** Stop rolling and show the idle label, for a spin that never got a result. */
  reset() {
    this.roll?.kill();
    this.roll = null;
    this.text.text = 'FX';
    this.text.y = 0;
    this.text.style.fill = THEME.dim;
  }
}
