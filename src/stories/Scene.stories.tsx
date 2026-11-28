// The Pixi scene pieces, live. Each story mounts a small Application and exposes the piece's
// state as controls: step the boost ladder, or roll the modifier reel and land it.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Application } from 'pixi.js';
import { useEffect, useRef } from 'react';
import { MODIFIERS, type Modifier } from '../engine/config';
import { BoostMeter } from '../scene/BoostMeter';
import { ModifierReel } from '../scene/ModifierReel';

const meta: Meta = { title: 'Scene' };
export default meta;

/** Mount a Pixi Application in a div and hand it to `setup`; tear it down with the story. */
function usePixi(width: number, height: number, setup: (app: Application) => void) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const app = new Application();
    const ready = app.init({ width, height, background: 0x0b2130, antialias: true, resolution: 2, autoDensity: true }).then(() => {
      host.current?.appendChild(app.canvas);
      setup(app);
    });
    return () => {
      void ready.then(() => app.destroy(true, { children: true }));
    };
    // the story remounts when its size changes; setup is stable per story
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height]);
  return host;
}

interface MeterArgs {
  level: number;
  vertical: boolean;
}

export const Meter: StoryObj<MeterArgs> = {
  args: { level: 2, vertical: true },
  argTypes: { level: { control: { type: 'range', min: 0, max: 4 } } },
  render: function MeterStory({ level, vertical }) {
    const meter = useRef<BoostMeter | null>(null);
    const [w, h] = vertical ? [140, 420] : [480, 110];
    const host = usePixi(w, h, (app) => {
      meter.current = new BoostMeter();
      meter.current.layout({ x: 20, y: 20, w: w - 40, h: h - 40 }, vertical);
      meter.current.setLevel(level);
      app.stage.addChild(meter.current);
    });
    useEffect(() => meter.current?.setLevel(level, true), [level]);
    return <div ref={host} key={String(vertical)} />;
  },
};

interface ModifierArgs {
  landOn: Modifier;
  spinning: boolean;
}

export const Modifier_: StoryObj<ModifierArgs> = {
  name: 'Modifier reel',
  args: { landOn: 'boost1', spinning: false },
  argTypes: { landOn: { control: 'inline-radio', options: [...MODIFIERS] } },
  render: function ModifierStory({ landOn, spinning }) {
    const reel = useRef<ModifierReel | null>(null);
    const host = usePixi(420, 110, (app) => {
      reel.current = new ModifierReel();
      reel.current.layout({ x: 30, y: 25, w: 360, h: 60 });
      app.stage.addChild(reel.current);
      void reel.current.land(landOn);
    });
    useEffect(() => {
      if (spinning) reel.current?.spin();
      else void reel.current?.land(landOn);
    }, [spinning, landOn]);
    return <div ref={host} />;
  },
};
