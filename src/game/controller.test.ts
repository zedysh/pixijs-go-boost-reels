/**
 * The controller on a fake clock, with the server, the sound and the Pixi scene replaced by
 * stand-ins. What is under test is ordering and pacing: what the player may do when, and how long
 * a spin is made to last under each rule set.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RULES, UKGC_RULES, type JurisdictionRules } from '../engine/jurisdiction';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '../engine/protocol';
import { seededRng } from '../engine/rng';
import { spin } from '../engine/spin';
import type { SlotScene } from '../scene/SlotScene';
import { store } from '../state/store';

interface Handlers {
  onMessage: (msg: ServerMessage) => void;
  onStatus: (status: 'connecting' | 'online' | 'offline') => void;
}

const link = vi.hoisted(() => ({ handlers: null as Handlers | null, sent: [] as ClientMessage[] }));

vi.mock('../net/transport', () => ({
  createTransport: (handlers: Handlers) => {
    link.handlers = handlers;
    return { kind: 'worker', send: (msg: ClientMessage) => link.sent.push(msg), close: () => undefined };
  },
}));

// Sound has no part in these tests: every call is accepted and does nothing.
vi.mock('./audio', () => {
  const silent = new Proxy({}, { get: () => () => 0 });
  return { EIGHTH: 0.27, audio: silent, music: silent, sfx: silent };
});

const { PACE_MARGIN_MS, controller } = await import('./controller');

/** A scene whose every move finishes at once, and which records what it was asked to do. */
function fakeScene() {
  const calls: string[] = [];
  const scene = new Proxy(
    {},
    {
      get: (_target, name: string) => (name === 'then' ? undefined : () => (calls.push(name), Promise.resolve('win'))),
      set: () => true,
    },
  ) as unknown as SlotScene;
  return { scene, calls };
}

const BET = 100;

/** A real outcome from the maths engine that pays nothing, so the presentation has no banner. */
const losingOutcome = (() => {
  for (let seed = 1; ; seed++) {
    const outcome = spin(BET, seededRng(seed));
    if (outcome.win === 0 && outcome.freeSpinsAwarded === 0) return outcome;
  }
})();

/** The current test's way to answer a spin, so the clean-up can finish one a test left running. */
let pending: (() => void) | null = null;

/** Connect a fresh controller to a server that announces `rules`. */
function join(rules: JurisdictionRules) {
  const { scene, calls } = fakeScene();
  link.sent.length = 0;
  controller.attach(scene);
  controller.start();
  const server = link.handlers;
  if (!server) throw new Error('the controller did not open a transport');
  server.onStatus('online');
  server.onMessage({ type: 'WELCOME', version: PROTOCOL_VERSION, balance: 100_000, rules, freeSpins: null });
  const answer = () =>
    server.onMessage({
      type: 'SPIN_RESULT',
      roundId: 1,
      bet: BET,
      free: false,
      outcome: losingOutcome,
      balance: 100_000 - BET,
      freeSpins: null,
      featureWin: null,
    });
  pending = answer;
  return { calls, answer };
}

const phase = () => store.getState().game.phase;

describe('GameController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  // The store is a module-level singleton, so each test hands it back idle: answer a spin that
  // is still waiting for the server, let the presentation run out, then disconnect.
  afterEach(async () => {
    if (phase() === 'spinning') pending?.();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(phase()).toBe('idle');
    controller.stop();
    vi.useRealTimers();
  });

  it('asks the server for a spin and shows the stake leaving the balance at once', () => {
    join(DEFAULT_RULES);
    controller.spin();
    expect(link.sent.at(-1)).toEqual({ type: 'SPIN', bet: store.getState().game.bet });
    expect(phase()).toBe('spinning');
    expect(store.getState().game.balance).toBe(100_000 - store.getState().game.bet);
  });

  it('does not ask twice while a spin is on screen', () => {
    join(DEFAULT_RULES);
    controller.spin();
    controller.spin();
    controller.spin();
    expect(link.sent.filter((m) => m.type === 'SPIN')).toHaveLength(1);
  });

  it('adopts the server balance once the presentation is over', async () => {
    const { answer } = join(DEFAULT_RULES);
    controller.spin();
    answer();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(phase()).toBe('idle');
    expect(store.getState().game.balance).toBe(100_000 - BET);
  });

  describe('default rules', () => {
    it('lets a second press skip the waits', () => {
      const { calls } = join(DEFAULT_RULES);
      controller.spin();
      controller.spin();
      expect(calls).toContain('skip');
    });
  });

  describe('UKGC rules', () => {
    it('ignores a second press: a spin cannot be cut short (no slam stop)', () => {
      const { calls } = join(UKGC_RULES);
      controller.spin();
      controller.spin();
      expect(calls).not.toContain('skip');
    });

    it('holds a paid spin for at least 2.5 seconds, however fast it resolved', async () => {
      const { answer } = join(UKGC_RULES);
      controller.spin();
      answer(); // the server answers at once and nothing wins: the shortest possible spin
      await vi.advanceTimersByTimeAsync(2500);
      expect(phase()).not.toBe('idle'); // exactly 2.5 s is still held: the margin covers network jitter
      await vi.advanceTimersByTimeAsync(PACE_MARGIN_MS);
      expect(phase()).toBe('idle');
    });

    it('lets the same spin finish sooner under the default rules', async () => {
      const { answer } = join(DEFAULT_RULES);
      controller.spin();
      answer();
      await vi.advanceTimersByTimeAsync(2000);
      expect(phase()).toBe('idle');
    });
  });
});
