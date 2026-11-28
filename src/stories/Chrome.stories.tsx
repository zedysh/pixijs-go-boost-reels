// Every piece of DOM chrome, driven by props alone. Open the Controls panel to change them.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { PAYING, SYMBOLS } from '../engine/config';
import { ControlBar, InfoDialog, Notice, StatusPill, SymbolIcon, TopBar } from '../ui/components';

const meta: Meta = { title: 'Chrome' };
export default meta;

const noop = () => undefined;

export const Top: StoryObj<typeof TopBar> = {
  render: (args) => (
    <div className="story-frame">
      <TopBar {...args} />
    </div>
  ),
  args: {
    connection: 'online',
    transport: 'worker',
    sound: true,
    quality: 'high',
    onToggleSound: noop,
    onToggleQuality: noop,
    onInfo: noop,
  },
  argTypes: { connection: { control: 'inline-radio', options: ['connecting', 'online', 'offline'] } },
};

export const Status: StoryObj<typeof StatusPill> = {
  render: (args) => (
    <div className="story-frame">
      <StatusPill {...args} />
    </div>
  ),
  args: { phase: 'resolving', feature: null, boost: 2, modifier: 'wilds' },
  argTypes: { boost: { control: { type: 'range', min: 0, max: 4 } } },
};

export const StatusInFreeSpins: StoryObj<typeof StatusPill> = {
  ...Status,
  args: { phase: 'spinning', feature: { played: 4, total: 10, win: 1250 }, boost: 3, modifier: 'none' },
};

export const Controls: StoryObj<typeof ControlBar> = {
  render: (args) => (
    <div className="story-frame">
      <ControlBar {...args} />
    </div>
  ),
  args: {
    balance: 99_250,
    bet: 100,
    win: 0,
    phase: 'idle',
    feature: null,
    canLower: true,
    canRaise: true,
    broke: false,
    onBet: noop,
    onSpin: noop,
    onReset: noop,
  },
  argTypes: { phase: { control: 'inline-radio', options: ['connecting', 'idle', 'spinning', 'resolving'] } },
};

export const ControlsWhileWinning: StoryObj<typeof ControlBar> = { ...Controls, args: { ...Controls.args, phase: 'resolving', win: 1240 } };
export const ControlsOutOfCredits: StoryObj<typeof ControlBar> = { ...Controls, args: { ...Controls.args, balance: 10, broke: true } };

export const Symbols: StoryObj = {
  render: () => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 88px)', gap: 12 }}>
      {SYMBOLS.map((name, i) => (
        <figure key={name} style={{ margin: 0, textAlign: 'center', fontSize: 12, opacity: 0.8 }}>
          <SymbolIcon name={name} size={88} />
          <figcaption>{i < PAYING ? name : `${name} (special)`}</figcaption>
        </figure>
      ))}
    </div>
  ),
};

export const Rules: StoryObj = {
  render: function RulesStory() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button className="key" style={{ width: 160 }} onClick={() => setOpen(true)}>
          Open rules
        </button>
        <InfoDialog open={open} onClose={() => setOpen(false)} />
      </>
    );
  },
};

export const Message: StoryObj<typeof Notice> = {
  render: (args) => (
    <div className="story-frame">
      <Notice {...args} />
    </div>
  ),
  args: { text: 'Not enough credits for this bet.', onDismiss: noop },
};
