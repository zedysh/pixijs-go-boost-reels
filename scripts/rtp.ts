// Monte-Carlo report for the maths model: `npm run rtp [spins] [seed]`.
// Plays paid spins (and every free-spin feature they trigger) through the real server class with
// a seeded RNG, so the numbers describe exactly the code that ships.
import { BETS, FREE_SPINS, STRIPS, SYMBOLS } from '../src/engine/config';
import type { ServerMessage } from '../src/engine/protocol';
import { seededRng } from '../src/engine/rng';
import { SlotServer } from '../src/engine/server';

export interface Report {
  spins: number;
  rtp: number;
  baseRtp: number;
  featureRtp: number;
  hitRate: number;
  featureEvery: number;
  featureAverage: number;
  volatility: number;
  maxWin: number;
  buckets: Record<string, number>;
}

type SpinResult = Extract<ServerMessage, { type: 'SPIN_RESULT' }>;

export function simulate(spins: number, seed = 1): Report {
  const bet = BETS[2];
  const server = new SlotServer(seededRng(seed));
  const results: SpinResult[] = [];
  server.connect('sim', (msg) => {
    if (msg.type === 'SPIN_RESULT') results.push(msg);
  });
  /** One spin through the real server, exactly as a client would ask for it. */
  const spinOnce = (): SpinResult => {
    server.handle('sim', { type: 'SPIN', bet });
    const result = results.pop();
    if (!result) throw new Error('The server refused a simulated spin');
    return result;
  };

  let base = 0,
    feature = 0,
    hits = 0,
    features = 0,
    sumSquares = 0,
    maxWin = 0;
  const edges = [0, 1, 2, 5, 10, 25, 50, 100, 500, Infinity];
  const counts = new Array<number>(edges.length).fill(0);

  for (let i = 0; i < spins; i++) {
    // top the wallet up so a cold streak never stops the run
    server.handle('sim', { type: 'RESET' });
    let result = spinOnce();
    let round = result.outcome.win;
    base += round;
    if (result.freeSpins) features++;
    while (result.freeSpins) {
      result = spinOnce();
      feature += result.outcome.win;
      round += result.outcome.win;
    }
    if (round > 0) hits++;
    const x = round / bet;
    sumSquares += x * x;
    maxWin = Math.max(maxWin, x);
    counts[x === 0 ? 0 : edges.findIndex((e) => x < e)]++;
  }

  const wagered = spins * bet;
  const rtp = (base + feature) / wagered;
  const labels = ['0', '<1x', '1-2x', '2-5x', '5-10x', '10-25x', '25-50x', '50-100x', '100-500x', '500x+'];
  return {
    spins,
    rtp,
    baseRtp: base / wagered,
    featureRtp: feature / wagered,
    hitRate: hits / spins,
    featureEvery: features ? spins / features : Infinity,
    featureAverage: features ? feature / features / bet : 0,
    volatility: Math.sqrt(sumSquares / spins - rtp * rtp),
    maxWin,
    buckets: Object.fromEntries(labels.map((l, i) => [l, counts[i] / spins])),
  };
}

const isMain = process.argv[1]?.endsWith('rtp.ts');
if (isMain) {
  const spins = Number(process.argv[2] ?? 2_000_000);
  const started = Date.now();
  const r = simulate(spins, Number(process.argv[3] ?? 1));
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
  console.log(`Go!Boost Reels, ${spins.toLocaleString()} paid spins (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  console.log(`strips: ${STRIPS.map((s) => s.length).join(', ')} stops, ${SYMBOLS.length} symbols, ${FREE_SPINS} free spins`);
  console.log(`RTP            ${pct(r.rtp)}  (base ${pct(r.baseRtp)}, free spins ${pct(r.featureRtp)})`);
  console.log(`hit rate       ${pct(r.hitRate)}  (1 win in ${(1 / r.hitRate).toFixed(2)} spins)`);
  console.log(`free spins     1 in ${r.featureEvery.toFixed(0)} spins, average ${r.featureAverage.toFixed(1)}x bet`);
  console.log(`volatility     ${r.volatility.toFixed(2)} (standard deviation of one round, in bets)`);
  console.log(`biggest round  ${r.maxWin.toFixed(1)}x bet`);
  console.log(
    'round sizes   ',
    Object.entries(r.buckets)
      .map(([k, v]) => `${k} ${pct(v)}`)
      .join('  '),
  );
}
