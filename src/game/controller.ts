/**
 * The conductor. It owns the connection to the server and turns each message into a sequence of
 * scene moves, sounds and store updates. The scene draws, the store holds what the chrome shows,
 * the server decides; this file is the only place that knows the order things happen in.
 *
 * Nothing here picks an outcome. `present()` replays a `SPIN_RESULT` exactly as it arrived; the
 * only freedom it has is timing, and the rule set (engine/jurisdiction.ts) limits that too.
 */
import { BETS, MAX_BOOST, REELS, SCATTER, SCATTER_REELS, WILD, formatCents } from '../engine/config';
import type { Force, RejectReason, ServerMessage } from '../engine/protocol';
import { evaluate, windowAt, type Grid } from '../engine/spin';
import { createTransport, type Transport } from '../net/transport';
import type { SlotScene } from '../scene/SlotScene';
import type { Tier } from '../scene/WinBanner';
import { actions, store } from '../state/store';
import { EIGHTH, audio, music, sfx } from './audio';
import { beatsStake, earnsBanner } from './celebration';

type SpinResult = Extract<ServerMessage, { type: 'SPIN_RESULT' }>;

const PARAMS = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
/** `?debug` in the URL: asks the local server to allow forced results and shows the debug panel. */
export const DEBUG = PARAMS.has('debug');
/** `?rules=ukgc`: asks the local demo server for a rule set. A real server decides this itself. */
const REQUESTED_RULES = PARAMS.get('rules');

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));

/** What the reels show before the first spin: the first stops with no win and no scatter on them. */
export const OPENING_GRID: Grid = (() => {
  for (let i = 0; ; i++) {
    const grid = windowAt([i, i * 3 + 1, i * 5 + 2, i * 7 + 3, i * 11 + 4]);
    if (evaluate(grid, BETS[0], 1).length === 0 && !grid.flat().includes(SCATTER)) return grid;
  }
})();

/** What the player is told when the server refuses a spin. */
const REJECT_NOTICES: Record<RejectReason, string> = {
  bet: 'The server did not accept that bet.',
  funds: 'Not enough credits for this bet.',
  pace: 'That was a little too fast. Try again.',
};

/**
 * Extra hold on top of a rule set's minimum spin time, in ms. The client times a spin from the
 * press and the server from when the request arrives, so without a margin a request that travels
 * faster than the one before it could reach the server a few milliseconds early and be refused.
 */
export const PACE_MARGIN_MS = 150;

/** How long a reel takes from "stop" to touching down, so its sound can land on the beat. */
const TOUCHDOWN = 0.22;

class GameController {
  private scene: SlotScene | null = null;
  private transport: Transport | null = null;
  private grid: Grid = OPENING_GRID;
  private startedAt = 0;
  /** The player pressed spin again while the reels were turning: skip the waits. */
  private hurry = false;
  private autoTimer: ReturnType<typeof setTimeout> | null = null;

  /** Sound for the win banner: a tick as it counts, a fanfare each time it climbs a tier. */
  private winHooks = {
    onTick: () => sfx.count(),
    onTier: (tier: Tier) => sfx.fanfare(tier !== 'big'),
  };

  /** Connect a built scene. */
  attach(scene: SlotScene) {
    this.scene = scene;
    scene.onModifierTick = () => sfx.tick();
  }

  /** Open the transport and say hello. `?debug` and `?rules=…` are passed on for the local demo server. */
  start() {
    this.transport = createTransport(
      {
        onMessage: (msg) => this.onMessage(msg),
        onStatus: (status) => store.dispatch(actions.connectionChanged(status)),
      },
      REQUESTED_RULES ? { type: 'HELLO', debug: DEBUG, rules: REQUESTED_RULES } : { type: 'HELLO', debug: DEBUG },
    );
    store.dispatch(actions.transportChosen(this.transport.kind));
  }

  /** Close the transport and release timers. The scene is left for its owner to destroy. */
  stop() {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.transport?.close();
    this.transport = null;
    this.scene = null;
    music.setLevel(0);
  }

  /** Move the bet one step up or down the ladder. */
  stepBet(direction: 1 | -1) {
    const before = store.getState().game.bet;
    store.dispatch(actions.betStepped(direction));
    if (store.getState().game.bet !== before) sfx.ui();
  }

  /** Demo only: ask the server for the starting credits again. */
  resetCredits() {
    this.transport?.send({ type: 'RESET' });
    sfx.ui();
  }

  /**
   * The spin button, the space bar, and the free spins that play themselves.
   * `force` asks a debug server for a particular kind of result; a normal server ignores it.
   */
  spin(force?: Force) {
    const s = store.getState().game;
    if (!this.scene || !this.transport) return;
    audio.unlock();
    if (s.phase === 'spinning' || s.phase === 'resolving') {
      // A second press never changes the result; it only skips the waiting, and only where the
      // rule set allows a spin to be cut short at all.
      if (!s.rules.allowSkip) return;
      this.hurry = true;
      this.scene.skip();
      return;
    }
    if (s.phase !== 'idle' || s.connection !== 'online') return;
    const free = s.feature !== null;
    if (!free && s.balance < s.bet) {
      store.dispatch(
        actions.notify(s.balance < BETS[0] ? 'Out of demo credits. Reset them to keep playing.' : 'Not enough credits for this bet.'),
      );
      sfx.reject();
      return;
    }
    this.hurry = false;
    this.startedAt = performance.now();
    store.dispatch(actions.spinStarted({ free }));
    if (!free) this.scene.setBoost(0);
    this.scene.startSpin();
    sfx.spin();
    music.setLevel(Math.max(1, Math.min(4, store.getState().game.boost + 1)));
    this.transport.send(force ? { type: 'SPIN', bet: s.bet, force } : { type: 'SPIN', bet: s.bet });
  }

  private onMessage(msg: ServerMessage) {
    switch (msg.type) {
      case 'WELCOME': {
        const f = msg.freeSpins;
        store.dispatch(
          actions.welcomed({
            balance: msg.balance,
            feature: f ? { played: f.total - f.remaining, total: f.total, win: f.win } : null,
            rules: msg.rules,
          }),
        );
        if (f) {
          // reconnected in the middle of a feature: pick it up where the server has it
          this.scene?.setFeature(true);
          this.scene?.setBoost(f.boost);
          store.dispatch(actions.boostChanged(f.boost));
          this.queueFreeSpin(1200);
        }
        break;
      }
      case 'SPIN_RESULT':
        void this.present(msg);
        break;
      case 'REJECTED':
        store.dispatch(
          actions.rejected({
            balance: msg.balance,
            notice: REJECT_NOTICES[msg.reason],
          }),
        );
        sfx.reject();
        void this.scene?.abortSpin(this.grid);
        break;
    }
  }

  private queueFreeSpin(ms: number) {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = setTimeout(() => this.spin(), ms);
  }

  /** Play one spin result from the first reel stop to the settled balance. */
  private async present(msg: SpinResult) {
    const scene = this.scene;
    if (!scene) return;
    const { outcome, bet } = msg;
    const dispatch = store.dispatch;
    dispatch(actions.resultArrived());

    // The reels must read as a spin even when the server answers at once.
    await sleep((this.hurry ? 250 : 650) - (performance.now() - this.startedAt));

    dispatch(actions.modifierShown(outcome.modifier));
    sfx.modifier(outcome.modifier !== 'none');
    await scene.landModifier(outcome.modifier);

    // Reels stop left to right, each touching down on an eighth note of the music.
    let scatters = 0;
    for (let reel = 0; reel < REELS; reel++) {
      const lastReel = reel === REELS - 1;
      if (lastReel && scatters === SCATTER_REELS.length - 1 && !msg.free && !this.hurry) {
        // two scatters in, one reel to go: hold it, dim the rest, let the riser play
        scene.tease(reel);
        sfx.suspense(1.3);
        await sleep(1300);
      }
      if (!this.hurry) {
        const beat = music.untilNext(8);
        await sleep(beat > 0 ? ((beat - TOUCHDOWN + EIGHTH) % EIGHTH) * 1000 : 120);
      }
      const landed = scene.stopReel(reel, outcome.landed[reel]);
      sfx.stop(reel, TOUCHDOWN);
      if (SCATTER_REELS.includes(reel) && outcome.landed[reel].includes(SCATTER)) sfx.scatter(++scatters);
      if (lastReel) await landed;
    }
    scene.tease(-1);

    if (outcome.addedWilds.length > 0) await scene.stampWilds(outcome.addedWilds, () => sfx.wild());

    let level = outcome.boostStart;
    if (level !== store.getState().game.boost) {
      scene.setBoost(level, true);
      dispatch(actions.boostChanged(level));
      sfx.meter(level);
      await sleep(260);
    }

    // Cascades: each one pays at the current boost, then the meter climbs a step.
    const ahead = beatsStake(outcome.win, msg.free ? 0 : bet);
    let total = 0;
    for (const step of outcome.steps) {
      music.setLevel(Math.min(4, level + 1));
      // The win jingle is for spins that pay more than they cost. A smaller return still shows
      // which symbols paid and clears them, but is not dressed up as a win.
      if (ahead) sfx.win(level);
      await scene.playStep(
        step,
        () => sfx.clear(),
        () => sfx.drop(),
      );
      total += step.amount;
      dispatch(actions.winCounted(total));
      if (!outcome.capped && level < MAX_BOOST) {
        level += 1;
        scene.setBoost(level, true);
        dispatch(actions.boostChanged(level));
        sfx.meter(level);
      }
    }
    this.grid = outcome.steps.at(-1)?.grid ?? restingGrid(outcome);

    // A win that does not beat the stake is not celebrated: no banner, no fanfare.
    if (earnsBanner(outcome.win, bet)) {
      const note = outcome.capped ? 'Maximum win reached' : `${(outcome.win / bet).toFixed(1)}× your bet`;
      await scene.celebrate(outcome.win, bet, note, this.winHooks);
    }

    if (outcome.freeSpinsAwarded > 0 && msg.freeSpins) {
      sfx.fanfare(false);
      await scene.pulse(outcome.scatters);
      scene.setFeature(true);
      scene.setBoost(msg.freeSpins.boost, true);
      dispatch(actions.featureStarted({ total: msg.freeSpins.total, boost: msg.freeSpins.boost }));
      await scene.announce('Free spins', String(outcome.freeSpinsAwarded), 'The boost starts at ×2 and never drops', 2.4);
    }

    const featureOver = msg.featureWin !== null;
    if (msg.featureWin !== null) {
      if (msg.featureWin > 0) {
        await scene.celebrate(msg.featureWin, bet, `${formatCents(bet)} bet`, this.winHooks, 'Free spins paid');
      }
      scene.setFeature(false);
    }

    const boost = msg.freeSpins ? msg.freeSpins.boost : featureOver ? 0 : level;
    scene.setBoost(boost);
    scene.settle();
    music.setLevel(msg.freeSpins ? 1 : 0);
    // A paid spin may not finish faster than the rule set's minimum, however quickly it resolved.
    const { minSpinMs } = store.getState().game.rules;
    if (!msg.free && minSpinMs > 0) await sleep(minSpinMs + PACE_MARGIN_MS - (performance.now() - this.startedAt));

    // while a feature runs the server reports its running total; on the last spin, the final one
    const featureWin = msg.freeSpins && msg.free ? msg.freeSpins.win : msg.featureWin;
    dispatch(actions.settled({ balance: msg.balance, featureWin, featureOver, boost }));
    if (msg.freeSpins) this.queueFreeSpin(this.hurry ? 250 : 700);
  }
}

/** The grid on the reels when nothing won: the landed symbols plus any stamped wilds. */
function restingGrid(outcome: SpinResult['outcome']): Grid {
  const grid = outcome.landed.map((column) => [...column]);
  for (const [reel, row] of outcome.addedWilds) grid[reel][row] = WILD;
  return grid;
}

/** The game's single controller. `App.tsx` attaches the scene and starts it. */
export const controller = new GameController();
