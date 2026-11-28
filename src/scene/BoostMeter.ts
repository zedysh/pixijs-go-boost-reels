// The boost ladder drawn as a level meter: five LED segments, x1 at the bottom (or left) and
// x10 at the top (or right). Segments light up to the current step, the top one pulses.
import { Container, Graphics, Text } from 'pixi.js';
import gsap from 'gsap';
import { BOOST_LADDER } from '../engine/config';
import type { Rect } from './layout';
import { FONT_DISPLAY, THEME } from './theme';

interface Segment {
  root: Container;
  lit: Graphics;
  label: Text;
}

/** See the file header. */
export class BoostMeter extends Container {
  private panel = new Graphics();
  private segments: Segment[] = [];
  private level = 0;
  private pulse: gsap.core.Tween | null = null;

  constructor() {
    super();
    this.addChild(this.panel);
    BOOST_LADDER.forEach((boost) => {
      const root = new Container();
      const lit = new Graphics();
      const label = new Text({
        text: `×${boost}`,
        style: { fontFamily: FONT_DISPLAY, fontWeight: '800', fontSize: 20, fill: 0xffffff },
        resolution: 2,
      });
      label.anchor.set(0.5);
      root.addChild(lit, label);
      this.addChild(root);
      this.segments.push({ root, lit, label });
    });
    this.eventMode = 'none';
  }

  /** Fit into `rect` (CSS pixels): vertical beside the reels on a wide screen, horizontal above them on a phone. */
  layout(rect: Rect, vertical: boolean) {
    this.position.set(rect.x, rect.y);
    const n = this.segments.length;
    const pad = Math.max(4, Math.min(rect.w, rect.h) * 0.1);
    this.panel
      .clear()
      .roundRect(0, 0, rect.w, rect.h, pad * 1.6)
      .fill(THEME.recess)
      .stroke({ width: 1.5, color: THEME.alu[1], alpha: 0.9 });
    const along = (vertical ? rect.h : rect.w) - pad * 2;
    const across = (vertical ? rect.w : rect.h) - pad * 2;
    const gap = pad * 0.6;
    const size = (along - gap * (n - 1)) / n;
    this.segments.forEach((seg, i) => {
      const offset = pad + (vertical ? n - 1 - i : i) * (size + gap); // x1 sits at the bottom or the left
      const w = vertical ? across : size,
        h = vertical ? size : across;
      seg.root.position.set((vertical ? pad : offset) + w / 2, (vertical ? offset : pad) + h / 2);
      seg.lit
        .clear()
        .roundRect(-w / 2, -h / 2, w, h, pad * 0.9)
        .fill(THEME.ladder[i])
        .roundRect(-w / 2 + 2, -h / 2 + 2, w - 4, h * 0.42, pad * 0.7)
        .fill({ color: 0xffffff, alpha: 0.22 });
      seg.label.style.fontSize = Math.max(11, Math.min(w * 0.36, h * 0.5));
    });
    this.paint();
  }

  /** Light the meter up to `level`. With `animate`, the newly lit segment pops. */
  setLevel(level: number, animate = false) {
    const rose = level > this.level;
    this.level = level;
    this.paint();
    if (animate && rose) {
      const seg = this.segments[level].root;
      gsap.fromTo(seg.scale, { x: 1.35, y: 1.35 }, { x: 1, y: 1, duration: 0.4, ease: 'back.out(3)', overwrite: true });
    }
  }

  private paint() {
    this.pulse?.kill();
    this.segments.forEach((seg, i) => {
      const on = i <= this.level;
      seg.lit.alpha = on ? 1 : 0.14;
      seg.label.style.fill = on ? 0x0a1218 : THEME.dim;
      seg.label.alpha = on ? 1 : 0.8;
    });
    const top = this.segments[this.level].lit;
    this.pulse = gsap.fromTo(top, { alpha: 1 }, { alpha: 0.72, duration: 0.45, repeat: -1, yoyo: true, ease: 'sine.inOut' });
  }
}
