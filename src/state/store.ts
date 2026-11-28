// UI state in Redux Toolkit. It holds what the React chrome needs to draw: the phase, the wallet
// as last reported by the server, the stake and the feature counters. Nothing that changes every
// frame lives here; animation state stays inside the Pixi scene.
import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { BETS, DEFAULT_BET, type Modifier } from '../engine/config';
import { DEFAULT_RULES, type JurisdictionRules } from '../engine/jurisdiction';

/** Where the spin is: waiting for the server (`spinning`), playing its result back (`resolving`), or idle. */
export type Phase = 'connecting' | 'idle' | 'spinning' | 'resolving';
/** HD or Lite. */
export type Quality = 'high' | 'low';

/** What the chrome shows about a free-spin feature. */
export interface FeatureView {
  /** Free spins played so far, including the one on screen. */
  played: number;
  total: number;
  /** Cents won in the feature's finished spins. */
  win: number;
}

/** The whole slice. Money is whole cents. */
export interface GameState {
  phase: Phase;
  connection: 'connecting' | 'online' | 'offline';
  transport: 'websocket' | 'worker' | null;
  balance: number;
  bet: number;
  /** Cents won in the spin on screen, counted up cascade by cascade. */
  win: number;
  /** Position on the boost ladder. */
  boost: number;
  modifier: Modifier | null;
  feature: FeatureView | null;
  notice: string | null;
  sound: boolean;
  quality: Quality;
  /** The market's rule set, as sent by the server in WELCOME. */
  rules: JurisdictionRules;
}

const PREFIX = 'go-boost:';
const stored = (key: string): string | null => {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null; // private mode, or storage blocked
  }
};
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    // preferences are a convenience; the game works without them
  }
};

const savedBet = Number(stored('bet'));

const initialState: GameState = {
  phase: 'connecting',
  connection: 'connecting',
  transport: null,
  balance: 0,
  bet: BETS.includes(savedBet) ? savedBet : DEFAULT_BET,
  win: 0,
  boost: 0,
  modifier: null,
  feature: null,
  notice: null,
  sound: stored('sound') !== 'off',
  quality: stored('quality') === 'low' ? 'low' : 'high',
  rules: DEFAULT_RULES,
};

const game = createSlice({
  name: 'game',
  initialState,
  reducers: {
    connectionChanged(s, a: PayloadAction<GameState['connection']>) {
      s.connection = a.payload;
    },
    transportChosen(s, a: PayloadAction<GameState['transport']>) {
      s.transport = a.payload;
    },
    welcomed(s, a: PayloadAction<{ balance: number; feature: FeatureView | null; rules: JurisdictionRules }>) {
      s.balance = a.payload.balance;
      s.rules = a.payload.rules;
      s.feature = a.payload.feature;
      if (s.phase === 'connecting') s.phase = 'idle';
    },
    /** Step the stake up or down the bet ladder. */
    betStepped(s, a: PayloadAction<1 | -1>) {
      const i = BETS.indexOf(s.bet) + a.payload;
      if (s.phase !== 'idle' || s.feature || i < 0 || i >= BETS.length) return;
      s.bet = BETS[i];
      remember('bet', String(s.bet));
    },
    /** The reels are turning. The stake leaves the balance on screen at once; the server confirms later. */
    spinStarted(s, a: PayloadAction<{ free: boolean }>) {
      s.phase = 'spinning';
      s.win = 0;
      s.modifier = null;
      if (!a.payload.free) {
        s.balance -= s.bet;
        s.boost = 0;
      } else if (s.feature) {
        s.feature.played += 1;
      }
    },
    resultArrived(s) {
      s.phase = 'resolving';
    },
    modifierShown(s, a: PayloadAction<Modifier>) {
      s.modifier = a.payload;
    },
    boostChanged(s, a: PayloadAction<number>) {
      s.boost = a.payload;
    },
    winCounted(s, a: PayloadAction<number>) {
      s.win = a.payload;
    },
    featureStarted(s, a: PayloadAction<{ total: number; boost: number }>) {
      s.feature = { played: 0, total: a.payload.total, win: 0 };
      s.boost = a.payload.boost;
    },
    /** The presentation is over: adopt the server's numbers. */
    settled(s, a: PayloadAction<{ balance: number; featureWin: number | null; featureOver: boolean; boost: number }>) {
      s.phase = 'idle';
      s.balance = a.payload.balance;
      s.boost = a.payload.boost;
      if (s.feature && a.payload.featureWin !== null) {
        // the spin's win is now part of the feature total; do not show it twice
        s.feature.win = a.payload.featureWin;
        s.win = 0;
      }
      if (a.payload.featureOver) {
        s.win = a.payload.featureWin ?? 0;
        s.feature = null;
      }
    },
    /** The server refused the spin: put the screen back as it was. */
    rejected(s, a: PayloadAction<{ balance: number; notice: string }>) {
      s.phase = 'idle';
      s.balance = a.payload.balance;
      s.notice = a.payload.notice;
    },
    notify(s, a: PayloadAction<string>) {
      s.notice = a.payload;
    },
    dismissNotice(s) {
      s.notice = null;
    },
    toggleSound(s) {
      s.sound = !s.sound;
      remember('sound', s.sound ? 'on' : 'off');
    },
    setQuality(s, a: PayloadAction<Quality>) {
      s.quality = a.payload;
      remember('quality', a.payload);
    },
  },
});

/** Action creators for the game slice. */
export const actions = game.actions;
/** The slice reducer on its own, for tests. */
export const reducer = game.reducer;
/** The app's single store. */
export const store = configureStore({ reducer: { game: game.reducer } });
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
/** Select the game slice. */
export const selectGame = (s: RootState) => s.game;
