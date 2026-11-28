import { describe, expect, it } from 'vitest';
import { BETS, FREE_SPINS, FREE_SPINS_BOOST_START, START_BALANCE } from './config';
import type { ServerMessage } from './protocol';
import { seededRng } from './rng';
import { SlotServer } from './server';

type Result = Extract<ServerMessage, { type: 'SPIN_RESULT' }>;

function connect(seed = 1) {
  const server = new SlotServer(seededRng(seed));
  const inbox: ServerMessage[] = [];
  server.connect('p1', (msg) => inbox.push(msg));
  const last = () => inbox[inbox.length - 1];
  const spin = (bet: number) => {
    server.handle('p1', { type: 'SPIN', bet });
    return last();
  };
  return { server, inbox, last, spin };
}

describe('SlotServer', () => {
  it('welcomes a new player with the starting balance', () => {
    expect(connect().last()).toEqual({ type: 'WELCOME', balance: START_BALANCE, freeSpins: null });
  });

  it('takes the stake and pays the win', () => {
    const { spin } = connect();
    const r = spin(100) as Result;
    expect(r.type).toBe('SPIN_RESULT');
    expect(r.free).toBe(false);
    expect(r.balance).toBe(START_BALANCE - 100 + r.outcome.win);
  });

  it('refuses a bet that is not on the ladder, and leaves the balance alone', () => {
    const { spin } = connect();
    for (const bad of [0, -100, 30, 99, 1e9, Number.NaN]) {
      expect(spin(bad)).toEqual({ type: 'REJECTED', reason: 'bet', balance: START_BALANCE });
    }
  });

  it('refuses a bet the balance cannot cover', () => {
    const { server, spin, last } = connect(3);
    const top = BETS[BETS.length - 1];
    let guard = 0;
    while ((last() as Result).balance === undefined || (last() as Result).balance >= top) {
      spin(top);
      if (++guard > 5000) throw new Error('the balance never ran down');
    }
    const balance = (last() as Result).balance;
    expect(spin(top)).toEqual({ type: 'REJECTED', reason: 'funds', balance });
    server.handle('p1', { type: 'RESET' });
    expect(last()).toEqual({ type: 'WELCOME', balance: START_BALANCE, freeSpins: null });
  });

  it('plays a whole free-spin feature: no stake, bet locked, boost kept, total reported once', () => {
    const { spin } = connect(10); // this seed lands three scatters on the first spin
    const trigger = spin(100) as Result;
    expect(trigger.outcome.freeSpinsAwarded).toBe(FREE_SPINS);
    expect(trigger.freeSpins).toMatchObject({ remaining: FREE_SPINS, total: FREE_SPINS, boost: FREE_SPINS_BOOST_START, bet: 100 });
    expect(trigger.featureWin).toBeNull();

    let balance = trigger.balance;
    let boost = FREE_SPINS_BOOST_START;
    let total = 0;
    for (let n = 1; n <= FREE_SPINS; n++) {
      const r = spin(5000) as Result; // the client asks for another bet; the server ignores it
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
    const after = spin(100) as Result;
    expect(after.free).toBe(false);
    expect(after.balance).toBe(balance - 100 + after.outcome.win);
  });

  it('ignores a forced result unless it was started with allowForce', () => {
    const { server, last } = connect(1);
    server.handle('p1', { type: 'SPIN', bet: 100, force: 'feature' });
    expect((last() as Result).outcome.freeSpinsAwarded).toBe(0); // seed 1 does not open with a feature
  });

  it('with allowForce, keeps spinning until the kind of result asked for comes up', () => {
    const server = new SlotServer(seededRng(1), { allowForce: true });
    let got: Result | null = null;
    server.connect('qa', (msg) => {
      if (msg.type === 'SPIN_RESULT') got = msg;
    });
    server.handle('qa', { type: 'SPIN', bet: 100, force: 'bigWin' });
    expect(got!.outcome.win).toBeGreaterThanOrEqual(2000);
    expect(got!.balance).toBe(START_BALANCE - 100 + got!.outcome.win); // one stake, one real result
    server.handle('qa', { type: 'RESET' });
    server.handle('qa', { type: 'SPIN', bet: 100, force: 'feature' });
    expect(got!.freeSpins?.remaining).toBe(FREE_SPINS);
  });

  it('ignores messages from someone who never connected', () => {
    const server = new SlotServer(seededRng(1));
    expect(() => server.handle('ghost', { type: 'SPIN', bet: 100 })).not.toThrow();
  });
});
