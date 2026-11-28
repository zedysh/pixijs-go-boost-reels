import { describe, expect, it } from 'vitest';
import { BETS, DEFAULT_BET } from '../engine/config';
import { DEFAULT_RULES, UKGC_RULES } from '../engine/jurisdiction';
import { actions, reducer, type GameState } from './store';

const fresh = () => reducer(undefined, { type: '@@init' });
const idle = (): GameState => reducer(fresh(), actions.welcomed({ balance: 10_000, feature: null, rules: DEFAULT_RULES }));

describe('game store', () => {
  it('starts connecting and goes idle on welcome', () => {
    expect(fresh().phase).toBe('connecting');
    expect(idle()).toMatchObject({ phase: 'idle', balance: 10_000, bet: DEFAULT_BET });
  });

  it('steps the bet along the ladder and stops at both ends', () => {
    let s = idle();
    for (let i = 0; i < BETS.length + 3; i++) s = reducer(s, actions.betStepped(1));
    expect(s.bet).toBe(BETS[BETS.length - 1]);
    for (let i = 0; i < BETS.length + 3; i++) s = reducer(s, actions.betStepped(-1));
    expect(s.bet).toBe(BETS[0]);
  });

  it('locks the bet while the reels turn', () => {
    const s = reducer(reducer(idle(), actions.spinStarted({ free: false })), actions.betStepped(1));
    expect(s.bet).toBe(DEFAULT_BET);
  });

  it('shows the stake leaving at once, then adopts the server balance', () => {
    let s = reducer(idle(), actions.spinStarted({ free: false }));
    expect(s).toMatchObject({ phase: 'spinning', balance: 10_000 - DEFAULT_BET, win: 0, boost: 0 });
    s = reducer(s, actions.winCounted(350));
    s = reducer(s, actions.settled({ balance: 10_250, featureWin: null, featureOver: false, boost: 1 }));
    expect(s).toMatchObject({ phase: 'idle', balance: 10_250, win: 350, boost: 1 });
  });

  it('does not debit a free spin and counts the feature up without showing a win twice', () => {
    let s = reducer(idle(), actions.featureStarted({ total: 10, boost: 1 }));
    s = reducer(s, actions.spinStarted({ free: true }));
    expect(s.balance).toBe(10_000);
    expect(s.feature).toMatchObject({ played: 1, total: 10, win: 0 });
    s = reducer(s, actions.winCounted(200));
    s = reducer(s, actions.settled({ balance: 10_200, featureWin: 200, featureOver: false, boost: 2 }));
    expect(s.feature?.win).toBe(200);
    expect(s.win).toBe(0);
    s = reducer(s, actions.settled({ balance: 10_200, featureWin: 200, featureOver: true, boost: 0 }));
    expect(s.feature).toBeNull();
    expect(s.win).toBe(200);
  });

  it('puts the screen back when the server refuses', () => {
    const s = reducer(reducer(idle(), actions.spinStarted({ free: false })), actions.rejected({ balance: 10_000, notice: 'No' }));
    expect(s).toMatchObject({ phase: 'idle', balance: 10_000, notice: 'No' });
  });

  it('adopts the rule set the server sends', () => {
    expect(idle().rules).toEqual(DEFAULT_RULES);
    const uk = reducer(fresh(), actions.welcomed({ balance: 10_000, feature: null, rules: UKGC_RULES }));
    expect(uk.rules).toMatchObject({ id: 'ukgc', minSpinMs: 2500, allowSkip: false });
  });
});
