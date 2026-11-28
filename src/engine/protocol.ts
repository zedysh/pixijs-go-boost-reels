// The wire format. JSON both ways, the same over a WebSocket and over a Web Worker.
// The client asks, the server decides: no result is ever computed in the browser tab's UI code.
import type { SpinOutcome } from './spin';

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

export type ClientMessage =
  /** `debug` asks the local (Web Worker) server to allow forced results. A real server ignores it. */
  | { type: 'HELLO'; debug?: boolean }
  | { type: 'SPIN'; bet: number; force?: Force }
  /** Demo only: put the starting credits back. */
  | { type: 'RESET' };

export type RejectReason = 'bet' | 'funds' | 'unknown';

export type ServerMessage =
  | { type: 'WELCOME'; balance: number; freeSpins: FreeSpinsState | null }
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
