import { describe, expect, it } from 'vitest';
import { BETS, FREE_SPINS, FREE_SPINS_BOOST_START, START_BALANCE } from './config';
import { DEFAULT_RULES, UKGC_RULES } from './jurisdiction';
import { PROTOCOL_VERSION, type Force, type ServerMessage } from './protocol';
import { seededRng } from './rng';
import { type ServerOptions, SlotServer } from './server';

type Result = Extract<ServerMessage, { type: 'SPIN_RESULT' }>;

/** A player at a seeded server, with helpers that read like the protocol. */
function connect(seed = 1, options: ServerOptions = {}) {
  const server = new SlotServer(seededRng(seed), options);
  const inbox: ServerMessage[] = [];
  server.connect('p1', (msg) => inbox.push(msg));
  const last = (): ServerMessage => {
    const msg = inbox.at(-1);
    if (!msg) throw new Error('the server has not sent anything');
    return msg;
  };
  /** Send a spin and return whatever the server answers. */
  const ask = (bet: number, force?: Force): ServerMessage => {
    server.handle('p1', force ? { type: 'SPIN', bet, force } : { type: 'SPIN', bet });
    return last();
  };
  /** Send a spin that must be accepted. */
  const spin = (bet: number, force?: Force): Result => {
    const msg = ask(bet, force);
    if (msg.type !== 'SPIN_RESULT') throw new Error(`expected a result, got ${msg.type}`);
    return msg;
  };
  return { server, inbox, last, ask, spin };
}

const WELCOME = { type: 'WELCOME', version: PROTOCOL_VERSION, balance: START_BALANCE, rules: DEFAULT_RULES, freeSpins: null };

describe('SlotServer', () => {
  it('welcomes a new player with the starting balance', () => {
    expect(connect().last()).toEqual(WELCOME);
  });

  it('takes the stake and pays the win', () => {
    const { spin } = connect();
    const r = spin(100);
    expect(r.free).toBe(false);
    expect(r.balance).toBe(START_BALANCE - 100 + r.outcome.win);
  });

  it('refuses a bet that is not on the ladder, and leaves the balance alone', () => {
    const { ask } = connect();
    for (const bad of [0, -100, 30, 99, 1e9, Number.NaN]) {
      expect(ask(bad)).toEqual({ type: 'REJECTED', reason: 'bet', balance: START_BALANCE });
    }
  });

  it('refuses a bet the balance cannot cover', () => {
    const { server, ask, spin, last } = connect(3);
    const top = BETS[BETS.length - 1];
    let balance = START_BALANCE;
    for (let guard = 0; balance >= top; guard++) {
      balance = spin(top).balance;
      if (guard > 5000) throw new Error('the balance never ran down');
    }
    expect(ask(top)).toEqual({ type: 'REJECTED', reason: 'funds', balance });
    server.handle('p1', { type: 'RESET' });
    expect(last()).toEqual(WELCOME);
  });

  it('plays a whole free-spin feature: no stake, bet locked, boost kept, total reported once', () => {
    const { spin } = connect(10); // this seed lands three scatters on the first spin
    const trigger = spin(100);
    expect(trigger.outcome.freeSpinsAwarded).toBe(FREE_SPINS);
    expect(trigger.freeSpins).toMatchObject({ remaining: FREE_SPINS, total: FREE_SPINS, boost: FREE_SPINS_BOOST_START, bet: 100 });
    expect(trigger.featureWin).toBeNull();

    let balance = trigger.balance;
    let boost = FREE_SPINS_BOOST_START;
    let total = 0;
    for (let n = 1; n <= FREE_SPINS; n++) {
      const r = spin(5000); // the client asks for another bet; the server ignores it
      expect(r.free).toBe(true);
      expect(r.bet).toBe(100);
      expect(r.balance).toBe(balance + r.outcome.win); // nothing debited
      expect(r.outcome.boostStart).toBeGreaterThanOrEqual(boost); // the boost never drops
      balance = r.balance;
      boost = r.outcome.boostEnd;
      total += r.outcome.win;
      if (n < FREE_SPINS) {
        expect(r.freeSpins).toMatchObject({ remaining: FREE_SPINS - n, boost, win: total });
        expect(r.featureWin).toBeNull();
      } else {
        expect(r.freeSpins).toBeNull();
        expect(r.featureWin).toBe(total);
      }
    }
    // the next spin is an ordinary paid one again
    const after = spin(100);
    expect(after.free).toBe(false);
    expect(after.balance).toBe(balance - 100 + after.outcome.win);
  });

  it('ignores a forced result unless it was started with allowForce', () => {
    const { spin } = connect(1);
    expect(spin(100, 'feature').outcome.freeSpinsAwarded).toBe(0); // seed 1 does not open with a feature
  });

  it('with allowForce, keeps spinning until the kind of result asked for comes up', () => {
    const { server, spin } = connect(1, { allowForce: true });
    const big = spin(100, 'bigWin');
    expect(big.outcome.win).toBeGreaterThanOrEqual(2000);
    expect(big.balance).toBe(START_BALANCE - 100 + big.outcome.win); // one stake, one real result
    server.handle('p1', { type: 'RESET' });
    expect(spin(100, 'feature').freeSpins?.remaining).toBe(FREE_SPINS);
  });

  it('gives a reconnecting player their wallet and unfinished feature back', () => {
    const { server, spin } = connect(10); // seed 10 opens with free spins
    const trigger = spin(100);
    const again: ServerMessage[] = [];
    server.connect('p1', (msg) => again.push(msg)); // same id, new connection
    expect(again[0]).toMatchObject({ type: 'WELCOME', balance: trigger.balance, freeSpins: { remaining: FREE_SPINS, bet: 100 } });
  });

  describe('pace (UKGC rule set)', () => {
    /** A server on a clock the test moves by hand. */
    const paced = () => {
      let now = 1_000_000;
      const table = connect(1, { rules: UKGC_RULES, now: () => now });
      return { ...table, advance: (ms: number) => (now += ms) };
    };

    it('sends the rule set in WELCOME', () => {
      expect(paced().last()).toMatchObject({ type: 'WELCOME', rules: { id: 'ukgc', minSpinMs: 2500, allowSkip: false } });
    });

    it('refuses a paid spin that starts under 2.5 s after the last one, and takes no stake', () => {
      const { ask, spin, advance } = paced();
      const first = spin(100);
      advance(2499);
      expect(ask(100)).toEqual({ type: 'REJECTED', reason: 'pace', balance: first.balance });
      advance(1);
      expect(ask(100).type).toBe('SPIN_RESULT');
    });

    it('does not hold free spins to the pace: they belong to the spin that won them', () => {
      const { spin } = connect(10, { rules: UKGC_RULES, now: () => 0 }); // a clock that never moves
      expect(spin(100).freeSpins).not.toBeNull();
      for (let n = 0; n < FREE_SPINS; n++) expect(spin(100).free).toBe(true);
    });

    it('has no pace limit under the default rules', () => {
      const { spin } = connect(1, { now: () => 0 });
      expect(spin(100).type).toBe('SPIN_RESULT');
      expect(spin(100).type).toBe('SPIN_RESULT');
    });
  });

  it('ignores messages from someone who never connected', () => {
    const server = new SlotServer(seededRng(1));
    expect(() => server.handle('ghost', { type: 'SPIN', bet: 100 })).not.toThrow();
  });
});
