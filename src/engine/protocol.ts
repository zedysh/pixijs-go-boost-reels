/**
 * The wire format: JSON both ways, the same over a WebSocket and over a Web Worker's
 * `postMessage`. docs/protocol.md has the sequence and an example of every message.
 *
 * The client asks, the server decides. A result is never computed in the page, and the balance
 * the page shows is always one the server sent. Money is whole cents.
 */
import type { JurisdictionRules } from './jurisdiction';
import type { SpinOutcome } from './spin';

/** Bumped when a message changes shape in a way an older client cannot read. */
export const PROTOCOL_VERSION = 1;

/** A feature in progress, as the server tracks it. */
export interface FreeSpinsState {
  remaining: number;
  total: number;
  /** Boost ladder position carried into the next free spin. */
  boost: number;
  /** Cents won in the feature so far. */
  win: number;
  bet: number;
}

/**
 * A kind of result a tester can ask for. Only a server started with `allowForce` listens, and it
 * does not fake anything: it keeps spinning with the real RNG until a result of that kind turns up.
 */
export type Force = 'feature' | 'bigWin' | 'wilds' | 'cascades';

/** Everything a client can send. `type` is the discriminant. */
export type ClientMessage =
  /**
   * Join. `debug` asks for forced results and `rules` for a rule set; only the local (Web Worker)
   * demo server listens to either. A real server takes both from its own configuration.
   */
  | { type: 'HELLO'; debug?: boolean; rules?: string }
  | { type: 'SPIN'; bet: number; force?: Force }
  /** Demo only: put the starting credits back. */
  | { type: 'RESET' };

/**
 * Why a spin was refused: the bet is not on the ladder, the wallet cannot cover it, or the
 * request came before the rule set's minimum spin time had passed.
 */
export type RejectReason = 'bet' | 'funds' | 'pace';

/** Everything the server can send. `type` is the discriminant. */
export type ServerMessage =
  /**
   * Sent on joining and after a reset. `freeSpins` is non-null when the player left in the middle
   * of a feature: the client resumes it instead of starting fresh.
   */
  | { type: 'WELCOME'; version: number; balance: number; rules: JurisdictionRules; freeSpins: FreeSpinsState | null }
  | {
      type: 'SPIN_RESULT';
      roundId: number;
      bet: number;
      /** This spin was a free spin: nothing was debited. */
      free: boolean;
      outcome: SpinOutcome;
      /** Balance after the win is credited. */
      balance: number;
      /** State after this spin; null when no feature is running. */
      freeSpins: FreeSpinsState | null;
      /** Set on the last free spin: what the whole feature paid. */
      featureWin: number | null;
    }
  | { type: 'REJECTED'; reason: RejectReason; balance: number };

const FORCES: ReadonlySet<string> = new Set<Force>(['feature', 'bigWin', 'wilds', 'cascades']);
const SERVER_TYPES: ReadonlySet<string> = new Set<ServerMessage['type']>(['WELCOME', 'SPIN_RESULT', 'REJECTED']);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/**
 * Read a message from a client. Anything that is not well-formed JSON of a known shape is
 * dropped (null) rather than trusted. Whether the bet is one the game offers is checked by the
 * server, which knows the ladder and the wallet.
 */
export function parseClientMessage(raw: string): ClientMessage | null {
  const msg = parseJson(raw);
  if (!isRecord(msg)) return null;
  switch (msg.type) {
    case 'HELLO': {
      const hello: ClientMessage = { type: 'HELLO' };
      if (msg.debug === true) hello.debug = true;
      if (typeof msg.rules === 'string') hello.rules = msg.rules;
      return hello;
    }
    case 'SPIN': {
      if (typeof msg.bet !== 'number') return null;
      const spin: ClientMessage = { type: 'SPIN', bet: msg.bet };
      if (typeof msg.force === 'string' && FORCES.has(msg.force)) spin.force = msg.force as Force;
      return spin;
    }
    case 'RESET':
      return { type: 'RESET' };
    default:
      return null;
  }
}

/**
 * Read a message from the server. The client trusts the server's numbers, so this only guards
 * against garbage and against a newer server sending a message this build does not know.
 */
export function parseServerMessage(raw: string): ServerMessage | null {
  const msg = parseJson(raw);
  return isRecord(msg) && typeof msg.type === 'string' && SERVER_TYPES.has(msg.type) ? (msg as ServerMessage) : null;
}
