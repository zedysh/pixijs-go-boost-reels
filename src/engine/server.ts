/**
 * The game server: the stand-in for a remote gaming server (RGS). It keeps each player's wallet
 * and free-spin state, checks every bet, applies the rule set and runs the maths. It runs
 * unchanged behind a WebSocket (server/ws-server.ts) and in a Web Worker for the static demo
 * (worker.ts). The client never holds a balance it could edit; it only renders what arrives.
 */
import { BETS, FREE_SPINS_BOOST_START, MAX_WIN_BETS, START_BALANCE } from './config';
import { DEFAULT_RULES, type JurisdictionRules } from './jurisdiction';
import { PROTOCOL_VERSION, type ClientMessage, type Force, type FreeSpinsState, type RejectReason, type ServerMessage } from './protocol';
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
  /** Cents. */
  balance: number;
  freeSpins: FreeSpinsState | null;
  /** When this player's last paid spin started, on the server clock; null before the first one. */
  lastPaidSpinAt: number | null;
}

export interface ServerOptions {
  /**
   * For testers: the debug panel and the seeded dev server. With it off (the default) a `force`
   * field on a spin request is ignored like any other unknown field.
   */
  allowForce?: boolean;
  /** The market's rule set. Sent to the client in WELCOME and enforced here. */
  rules?: JurisdictionRules;
  /** Clock, in ms. Injectable so tests control time. */
  now?: () => number;
}

/** See the file header. One instance serves every connected player. */
export class SlotServer {
  private readonly players = new Map<string, Player>();
  private readonly rules: JurisdictionRules;
  private readonly allowForce: boolean;
  private readonly now: () => number;
  private roundId = Math.floor(Date.now() / 1000) % 100_000;

  constructor(
    private readonly rng: Rng = cryptoRng,
    options: ServerOptions = {},
  ) {
    this.rules = options.rules ?? DEFAULT_RULES;
    this.allowForce = options.allowForce ?? false;
    this.now = options.now ?? (() => Date.now());
  }

  private welcome(player: Player) {
    player.send({ type: 'WELCOME', version: PROTOCOL_VERSION, balance: player.balance, rules: this.rules, freeSpins: player.freeSpins });
  }

  /** Seat a player and send WELCOME. */
  connect(id: string, send: Send) {
    // A player who reconnects under the same id gets their wallet and any unfinished feature back.
    const player: Player = this.players.get(id) ?? { send, balance: START_BALANCE, freeSpins: null, lastPaidSpinAt: null };
    player.send = send;
    this.players.set(id, player);
    this.welcome(player);
  }

  /** Forget a player and their demo wallet. */
  disconnect(id: string) {
    this.players.delete(id);
  }

  /** Process one message from a connected player. Unknown players are ignored. */
  handle(id: string, msg: ClientMessage) {
    const player = this.players.get(id);
    if (!player) return;
    if (msg.type === 'SPIN') this.spin(player, msg.bet, this.allowForce ? msg.force : undefined);
    else if (msg.type === 'RESET' && !player.freeSpins) {
      player.balance = START_BALANCE;
      this.welcome(player);
    }
  }

  /** Why a paid spin cannot go ahead, or null when it can. Nothing is debited before this passes. */
  private refuse(player: Player, bet: number): RejectReason | null {
    if (!BETS.includes(bet)) return 'bet';
    if (bet > player.balance) return 'funds';
    // The pace limit is enforced here as well as in the client: a client can be modified, the server cannot.
    if (player.lastPaidSpinAt !== null && this.now() - player.lastPaidSpinAt < this.rules.minSpinMs) return 'pace';
    return null;
  }

  private spin(player: Player, requestedBet: number, force?: Force) {
    const feature = player.freeSpins;
    // A free spin is played at the bet that triggered the feature, whatever the client sends.
    const bet = feature ? feature.bet : requestedBet;
    if (!feature) {
      const refusal = this.refuse(player, bet);
      if (refusal) {
        player.send({ type: 'REJECTED', reason: refusal, balance: player.balance });
        return;
      }
      player.balance -= bet;
      player.lastPaidSpinAt = this.now();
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
