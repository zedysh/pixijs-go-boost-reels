// Presentational UI: no store access here, so every piece renders in Storybook from props alone.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import atlas from '../assets/symbols/atlas.json';
import atlasUrl from '../assets/symbols/atlas-sm.webp';
import {
  BOOST_LADDER,
  FREE_SPINS,
  MAX_WIN_BETS,
  MODIFIER_WILDS,
  PAYING,
  PAYTABLE,
  SYMBOLS,
  formatCents,
  type Modifier,
  type SymbolName,
} from '../engine/config';
import type { Force } from '../engine/protocol';
import { MODIFIER_LABELS } from '../scene/ModifierReel';
import type { FeatureView, Phase } from '../state/store';
import { DEFAULT_RULES, type JurisdictionRules } from '../engine/jurisdiction';

// ---------- top bar ----------

/** Connection status and the three settings buttons. Nothing here is money. */
export interface TopBarProps {
  connection: 'connecting' | 'online' | 'offline';
  transport: 'websocket' | 'worker' | null;
  sound: boolean;
  quality: 'high' | 'low';
  onToggleSound: () => void;
  onToggleQuality: () => void;
  onInfo: () => void;
}

/** Brand, connection status and the sound, quality and rules buttons. */
export function TopBar(p: TopBarProps) {
  const link =
    p.connection !== 'online'
      ? p.connection === 'connecting'
        ? 'Connecting'
        : 'Reconnecting'
      : p.transport === 'websocket'
        ? 'Live server'
        : 'Local server';
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className="brand-name">Go!Boost Reels</span>
      </div>
      <span
        className={`link link-${p.connection}`}
        title={p.transport === 'websocket' ? 'Connected over WebSocket' : 'Game server running in a Web Worker'}
      >
        {link}
      </span>
      <div className="right">
        <button className="icon-btn" onClick={p.onToggleSound} aria-pressed={p.sound} aria-label={p.sound ? 'Mute sound' : 'Turn sound on'}>
          {p.sound ? <SpeakerOn /> : <SpeakerOff />}
        </button>
        <button className="icon-btn text" onClick={p.onToggleQuality} aria-label={`Graphics quality: ${p.quality}. Switch`}>
          {p.quality === 'high' ? 'HD' : 'Lite'}
        </button>
        <button className="icon-btn" onClick={p.onInfo} aria-label="Rules and paytable">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M12 11v6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="12" cy="7.6" r="1.3" fill="currentColor" />
          </svg>
        </button>
      </div>
    </header>
  );
}

const SpeakerOn = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
    <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" />
  </svg>
);
const SpeakerOff = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
    <path d="M16.5 9.5l5 5m0-5l-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

// ---------- status ----------

/** What the status line needs to describe the spin: phase, modifier and free-spin progress. */
export interface StatusProps {
  phase: Phase;
  feature: FeatureView | null;
  boost: number;
  modifier: Modifier | null;
}

/** One line that says what is happening right now. */
export function StatusPill({ phase, feature, boost, modifier }: StatusProps) {
  let text = 'Press spin';
  if (phase === 'connecting') text = 'Connecting';
  else if (feature) text = feature.played === 0 ? 'Free spins' : `Free spin ${feature.played} of ${feature.total}`;
  else if (phase !== 'idle' && modifier && modifier !== 'none') text = MODIFIER_LABELS[modifier];
  else if (phase === 'spinning') text = 'Good luck';
  const multiplier = BOOST_LADDER[boost];
  return (
    <div className={`status${feature ? ' status-feature' : ''}`} role="status" aria-live="polite">
      <span>{text}</span>
      {(multiplier > 1 || feature) && <span className="status-boost">×{multiplier}</span>}
    </div>
  );
}

// ---------- controls ----------

/** `balance`, `bet` and `win` are whole cents. */
export interface ControlBarProps {
  balance: number;
  bet: number;
  win: number;
  phase: Phase;
  feature: FeatureView | null;
  canLower: boolean;
  canRaise: boolean;
  /** The balance cannot cover the smallest bet. */
  broke: boolean;
  onBet: (direction: 1 | -1) => void;
  onSpin: () => void;
  onReset: () => void;
}

/** Balance, bet stepper, spin button and win. The bet is locked while a spin or a feature is running. */
export function ControlBar(p: ControlBarProps) {
  const busy = p.phase !== 'idle';
  const locked = busy || p.feature !== null;
  return (
    <footer className="bottombar">
      <Plate label="Balance" value={p.balance} className="plate-balance" />
      <div className="bet" role="group" aria-label="Bet">
        <button className="key" onClick={() => p.onBet(-1)} disabled={locked || !p.canLower} aria-label="Lower the bet">
          −
        </button>
        <Plate label="Bet" value={p.bet} />
        <button className="key" onClick={() => p.onBet(1)} disabled={locked || !p.canRaise} aria-label="Raise the bet">
          +
        </button>
      </div>
      {p.broke && !busy && !p.feature ? (
        <button className="spin spin-reset" onClick={p.onReset}>
          Reset credits
        </button>
      ) : (
        <button
          className={`spin${busy ? ' spin-busy' : ''}`}
          onClick={p.onSpin}
          disabled={p.phase === 'connecting'}
          aria-label={busy ? 'Skip ahead' : p.feature ? 'Play free spin' : 'Spin'}
        >
          <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden>
            {busy ? (
              <path d="M14 13l12 11-12 11zM26 13l12 11-12 11z" fill="currentColor" />
            ) : (
              <path
                d="M39 24a15 15 0 1 1-4.6-10.8M35 6v8h-8"
                fill="none"
                stroke="currentColor"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>
        </button>
      )}
      <Plate
        label={p.feature ? 'Feature win' : 'Win'}
        value={p.feature ? p.feature.win + p.win : p.win}
        className={`plate-win${p.win > 0 ? ' plate-hot' : ''}`}
      />
      <p className="disclaimer">Portfolio demo. Credits only, no real-money play.</p>
    </footer>
  );
}

/** A labelled money value (balance, bet, win), in cents. */
export function Plate({ label, value, className = '' }: { label: string; value: number; className?: string }) {
  return (
    <div className={`plate ${className}`}>
      <span className="plate-label">{label}</span>
      <span className="plate-value">{formatCents(value)}</span>
    </div>
  );
}

// ---------- rules ----------

const SYMBOL_LABELS: Record<SymbolName, string> = {
  ten: '10',
  jack: 'Jack',
  queen: 'Queen',
  king: 'King',
  ace: 'Ace',
  cassette: 'Cassette',
  vinyl: 'Vinyl',
  headphones: 'Headphones',
  microphone: 'Microphone',
  wild: 'Wild',
  scatter: 'Mirror ball',
};

/** A symbol cut out of the atlas with CSS, so the dialog needs no extra image. */
export function SymbolIcon({ name, size = 40 }: { name: SymbolName; size?: number }) {
  const [x, y, w, h] = (atlas.frames as Record<string, number[]>)[name];
  const style: CSSProperties = {
    width: size,
    height: size,
    backgroundImage: `url(${atlasUrl})`,
    backgroundSize: `${100 / w}% ${100 / h}%`,
    backgroundPosition: `${w < 1 ? (x / (1 - w)) * 100 : 0}% ${h < 1 ? (y / (1 - h)) * 100 : 0}%`,
  };
  return <span className="symbol-icon" style={style} role="img" aria-label={SYMBOL_LABELS[name]} />;
}

const pay = (hundredths: number) => `${(hundredths / 100).toFixed(2)}×`;

/**
 * The rules: paytable, features, return to player, and the pacing rule set when one is in force.
 * A native `<dialog>`, so focus trapping and Escape come from the browser.
 */
export function InfoDialog({ open, onClose, rules = DEFAULT_RULES }: { open: boolean; onClose: () => void; rules?: JurisdictionRules }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const rows = SYMBOLS.slice(0, PAYING)
    .map((name, i) => ({ name, pays: PAYTABLE[i] }))
    .reverse();
  return (
    <dialog
      ref={ref}
      className="info"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="info-body">
        <h2>How Go!Boost Reels pays</h2>
        <p>
          A symbol wins when it sits on three or more reels in a row, starting from the left. Every matching symbol on a reel adds a way, so
          two on each of three reels is eight ways. Wins are per way, as a multiple of your bet.
        </p>
        <table>
          <thead>
            <tr>
              <th scope="col">Symbol</th>
              <th scope="col">3 reels</th>
              <th scope="col">4 reels</th>
              <th scope="col">5 reels</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, pays }) => (
              <tr key={name}>
                <td>
                  <SymbolIcon name={name} size={34} /> {SYMBOL_LABELS[name]}
                </td>
                <td>{pay(pays[0])}</td>
                <td>{pay(pays[1])}</td>
                <td>{pay(pays[2])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="info-list">
          <li>
            <SymbolIcon name="wild" size={30} />{' '}
            <span>
              <b>Wild</b> stands in for any paying symbol. It lands on reels 2, 3 and 4.
            </span>
          </li>
          <li>
            <span className="info-chip">Cascade</span>{' '}
            <span>Winning symbols break, the rest fall, new ones drop in. That repeats until nothing wins.</span>
          </li>
          <li>
            <span className="info-chip">Boost</span>{' '}
            <span>
              Each cascade in a spin climbs the meter: {BOOST_LADDER.map((b) => `×${b}`).join(', ')}. The step you are on multiplies the
              win.
            </span>
          </li>
          <li>
            <span className="info-chip">FX reel</span>{' '}
            <span>Lands on every spin: nothing, a one or two step head start on the meter, or {MODIFIER_WILDS} extra wilds.</span>
          </li>
          <li>
            <SymbolIcon name="scatter" size={30} />{' '}
            <span>
              <b>Mirror balls</b> on reels 1, 3 and 5 start {FREE_SPINS} free spins. The meter starts at ×{BOOST_LADDER[1]} and never drops
              during them.
            </span>
          </li>
        </ul>
        <p className="info-small">
          Return to player 95.98% over 20 million simulated spins, about a fifth of it from free spins. A spin wins 42% of the time. The
          most one spin or feature can pay is {MAX_WIN_BETS.toLocaleString('en-US')}× the bet. Space or Enter spins
          {rules.allowSkip ? '; pressing again skips ahead.' : '.'}
        </p>
        {rules.minSpinMs > 0 && (
          <p className="info-small">
            This session follows a rule set that paces play: a spin takes at least {rules.minSpinMs / 1000} seconds and cannot be cut short.
          </p>
        )}
        <p className="info-small">This is a portfolio demo that plays with credits. The maths is simulated, not certified.</p>
        <button className="key info-close" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}

// ---------- debug ----------

/** `fps` is the scene's half-second average. `onForce` asks the server for a kind of result. */
export interface DebugPanelProps {
  disabled: boolean;
  /** Reads the scene's frame rate. */
  fps: () => number;
  onForce: (kind: Force) => void;
}

const FORCE_LABELS: [Force, string][] = [
  ['feature', 'Free spins'],
  ['bigWin', 'Big win'],
  ['wilds', 'Wild drop'],
  ['cascades', '4+ cascades'],
];

/**
 * Shown with ?debug. Each button spins once and asks the server for that kind of result, so a
 * tester does not have to wait 200 spins to see the feature.
 */
export function DebugPanel({ disabled, fps, onForce }: DebugPanelProps) {
  const [rate, setRate] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setRate(fps()), 500);
    return () => clearInterval(id);
  }, [fps]);
  return (
    <aside className="debug" aria-label="Debug tools">
      <span className="debug-fps">{rate} fps</span>
      {FORCE_LABELS.map(([kind, label]) => (
        <button key={kind} disabled={disabled} onClick={() => onForce(kind)}>
          {label}
        </button>
      ))}
    </aside>
  );
}

/** A short message from the game (not enough credits, a refused spin). It dismisses itself after a few seconds. */
export function Notice({ text, onDismiss }: { text: string | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!text) return;
    const id = setTimeout(onDismiss, 2800);
    return () => clearTimeout(id);
  }, [text, onDismiss]);
  if (!text) return null;
  return (
    <div className="notice" role="alert" onClick={onDismiss}>
      {text}
    </div>
  );
}
