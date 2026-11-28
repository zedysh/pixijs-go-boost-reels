// The game server: wallets, bet validation and free-spin state per player. It runs unchanged in
// Node behind a WebSocket (server/ws-server.ts) and in a Web Worker for the static demo
// (worker.ts). The client never sees a balance it could edit; it only renders what arrives.
import { BETS, FREE_SPINS_BOOST_START, MAX_WIN_BETS, START_BALANCE } from './config';
import type { ClientMessage, Force, FreeSpinsState, ServerMessage } from './protocol';
import { cryptoRng, type Rng } from './rng';
import { spin, type SpinOptions, type SpinOutcome } from './spin';

type Send = (msg: ServerMessage) => void;

/** What each debug request waits for. The rarest (free spins) comes up about once in 212 spins. */
const WANTED: Record<Force, (outcome: SpinOutcome, bet: number) => boolean> = {
  feature: (o) => o.freeSpinsAwarded > 0,
  bigWin: (o, bet) => o.win >= bet * 20,
  wilds: (o) => o.modifier === 'wilds' && o.steps.length > 0,
  cascades: (o) => o.steps.length >= 4,
};
const FORCE_TRIES = 100_000;

interface Player {
  send: Send;
  balance: number;
  freeSpins: FreeSpinsState | null;
}

export class SlotServer {
  private players = new Map<string, Player>();
  private roundId = Math.floor(Date.now() / 1000) % 100_000;

  /**
   * `allowForce` is for testers: the debug panel and the seeded dev server. With it off (the
   * default) a `force` field on a spin request is ignored like any other unknown field.
   */
  constructor(
    private rng: Rng = cryptoRng,
    private options: { allowForce?: boolean } = {},
  ) {}

  connect(id: string, send: Send) {
    const player: Player = this.players.get(id) ?? { send, balance: START_BALANCE, freeSpins: null };
    player.send = send;
    this.players.set(id, player);
    send({ type: 'WELCOME', balance: player.balance, freeSpins: player.freeSpins });
  }

  disconnect(id: string) {
    this.players.delete(id);
  }

  handle(id: string, msg: ClientMessage) {
    const player = this.players.get(id);
    if (!player) return;
    if (msg.type === 'SPIN') this.spin(player, msg.bet, this.options.allowForce ? msg.force : undefined);
    else if (msg.type === 'RESET' && !player.freeSpins) {
      player.balance = START_BALANCE;
      player.send({ type: 'WELCOME', balance: player.balance, freeSpins: null });
    }
  }

  private spin(player: Player, requestedBet: number, force?: Force) {
    const feature = player.freeSpins;
    // A free spin is played at the bet that triggered the feature, whatever the client sends.
    const bet = feature ? feature.bet : requestedBet;
    if (!feature) {
      if (!BETS.includes(bet)) return player.send({ type: 'REJECTED', reason: 'bet', balance: player.balance });
      if (bet > player.balance) return player.send({ type: 'REJECTED', reason: 'funds', balance: player.balance });
      player.balance -= bet;
    }

    const options: SpinOptions = feature ? { free: true, boostStart: feature.boost, winRoom: bet * MAX_WIN_BETS - feature.win } : {};
    let outcome = spin(bet, this.rng, options);
    // A forced result is still a real one: spin again until the kind asked for comes up.
    const wanted = force && WANTED[force];
    for (let tries = 0; wanted && !wanted(outcome, bet) && tries < FORCE_TRIES; tries++) outcome = spin(bet, this.rng, options);
    player.balance += outcome.win;

    let featureWin: number | null = null;
    if (feature) {
      feature.remaining -= 1;
      feature.boost = outcome.boostEnd;
      feature.win += outcome.win;
      if (feature.remaining === 0 || outcome.capped) {
        featureWin = feature.win;
        player.freeSpins = null;
      }
    } else if (outcome.freeSpinsAwarded > 0) {
      player.freeSpins = {
        remaining: outcome.freeSpinsAwarded,
        total: outcome.freeSpinsAwarded,
        boost: FREE_SPINS_BOOST_START,
        win: 0,
        bet,
      };
    }

    player.send({
      type: 'SPIN_RESULT',
      roundId: ++this.roundId,
      bet,
      free: feature !== null,
      outcome,
      balance: player.balance,
      freeSpins: player.freeSpins ? { ...player.freeSpins } : null,
      featureWin,
    });
  }
}
