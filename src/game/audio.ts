// Sound, all of it synthesised with Web Audio: there is no audio file to download.
//
// Two parts share one AudioContext:
//  - Sfx: one-shot cues (reel stops, wins, the meter, the modifier reel);
//  - Music: a four-bar loop built from five layers. Each step up the boost ladder switches one
//    more layer on, so a long cascade literally builds the track. The scene asks the music clock
//    when the next eighth note falls and stops each reel on it.
//
// Browsers only allow audio after a user gesture, so nothing starts until unlock() is called.

const BPM = 112;
const STEP = 60 / BPM / 4; // one sixteenth note, in seconds
const STEPS = 64; // four bars
/** One eighth note in seconds: the grid reel stops are placed on. */
export const EIGHTH = STEP * 2;

// A minor: Am, F, C, G, one bar each. [bass, chord tones...] in Hz.
const BARS: readonly (readonly number[])[] = [
  [110.0, 220.0, 261.63, 329.63],
  [87.31, 174.61, 220.0, 261.63],
  [130.81, 261.63, 329.63, 392.0],
  [98.0, 196.0, 246.94, 293.66],
];
const BASS_STEPS = new Set([0, 3, 6, 8, 11, 14]);
const LEAD: readonly number[] = [659.25, 0, 783.99, 659.25, 0, 587.33, 659.25, 0]; // eighth notes, 0 = rest
/** Win chimes climb this scale with the boost. */
const PENTATONIC: readonly number[] = [440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

class Engine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private dry: GainNode | null = null;
  private wet: GainNode | null = null;
  noise: AudioBuffer | null = null;
  private on = true;

  get enabled() {
    return this.on;
  }
  set enabled(v: boolean) {
    this.on = v;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(v ? 0.7 : 0, this.ctx.currentTime, 0.05);
  }

  /** Create the graph on the first gesture; later calls only resume it. */
  unlock(): boolean {
    if (this.ctx) {
      void this.ctx.resume();
      return false;
    }
    // Older Safari only has the prefixed constructor.
    const globals = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctx = globals.AudioContext ?? globals.webkitAudioContext;
    if (!Ctx) return false;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = this.on ? 0.7 : 0;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 5;
    this.master.connect(limiter).connect(ctx.destination);
    this.dry = ctx.createGain();
    this.dry.connect(this.master);

    const length = Math.floor(ctx.sampleRate * 1.2);
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    // Reverb from a generated impulse: decaying stereo noise is a serviceable small room.
    const irLength = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, irLength, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < irLength; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / irLength) ** 3;
    }
    const verb = ctx.createConvolver();
    verb.buffer = ir;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.4;
    this.wet.connect(verb).connect(this.master);
    return true;
  }

  /** The context, if sound is on and running. */
  live(): AudioContext | null {
    return this.on && this.ctx && this.ctx.state === 'running' ? this.ctx : null;
  }

  /** Route a node to the output and, optionally, some of it to the reverb. */
  out(node: AudioNode, send = 0, bus: AudioNode | null = null) {
    const target = bus ?? this.dry;
    if (!target) return;
    node.connect(target);
    if (send > 0 && this.wet && this.ctx) {
      const g = this.ctx.createGain();
      g.gain.value = send;
      node.connect(g).connect(this.wet);
    }
  }

  /** One enveloped oscillator note at an absolute context time. */
  tone(
    t: number,
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    opts: { glide?: number; send?: number; bus?: AudioNode | null; cutoff?: number } = {},
  ) {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (opts.glide) osc.frequency.exponentialRampToValueAtTime(opts.glide, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let tail: AudioNode = gain;
    if (opts.cutoff) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = opts.cutoff;
      gain.connect(filter);
      tail = filter;
    }
    osc.connect(gain);
    this.out(tail, opts.send ?? 0, opts.bus ?? null);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  /** A burst of filtered noise at an absolute context time. */
  hit(
    t: number,
    dur: number,
    vol: number,
    filter: BiquadFilterType,
    freq: number,
    opts: { sweepTo?: number; send?: number; bus?: AudioNode | null; q?: number } = {},
  ) {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t);
    if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + dur);
    f.Q.value = opts.q ?? 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(gain);
    this.out(gain, opts.send ?? 0, opts.bus ?? null);
    src.start(t, Math.random() * 0.5, dur + 0.02);
  }
}

const engine = new Engine();

// ---------------------------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------------------------

class Music {
  private layers: GainNode[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private origin = 0; // context time of step 0
  private step = 0;
  private level = 0;

  /** Start the loop. Safe to call again. */
  start() {
    const ctx = engine.ctx;
    if (!ctx || this.timer) return;
    const bus = ctx.createGain();
    bus.gain.value = 0.5;
    engine.out(bus, 0.25);
    const volumes = [0.9, 0.0001, 0.0001, 0.0001, 0.0001];
    this.layers = volumes.map((v) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(bus);
      return g;
    });
    this.origin = ctx.currentTime + 0.08;
    this.step = 0;
    // Look-ahead scheduling: a coarse JS timer queues notes on the sample-accurate audio clock.
    this.timer = setInterval(() => this.schedule(), 25);
  }

  /** Stop scheduling new notes. Notes already scheduled play out. */
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** How much of the track plays: 0 is the idle beat, 4 is everything. */
  setLevel(level: number) {
    const ctx = engine.ctx;
    if (!ctx || this.level === level) return;
    this.level = level;
    this.layers.forEach((g, i) => {
      if (i > 0) g.gain.setTargetAtTime(i <= level ? 1 : 0.0001, ctx.currentTime, i <= level ? 0.04 : 0.35);
    });
  }

  /**
   * Seconds until the next note boundary (division 8 = eighth notes), or 0 when the music is not
   * running. The scene uses it to land reel stops on the beat.
   */
  untilNext(division = 8): number {
    const ctx = engine.live();
    if (!ctx || !this.timer) return 0;
    const span = STEP * (16 / division);
    const position = (ctx.currentTime - this.origin) / span;
    let wait = (Math.ceil(position) - position) * span;
    if (wait < 0.04) wait += span; // too close to hit: take the one after
    return wait;
  }

  private schedule() {
    const ctx = engine.ctx;
    if (!ctx || ctx.state !== 'running') return;
    // After a tab was hidden the clock has moved on; skip ahead instead of playing a burst.
    const now = ctx.currentTime;
    if (this.origin + this.step * STEP < now - 0.2) this.step = Math.ceil((now - this.origin) / STEP);
    while (this.origin + this.step * STEP < now + 0.12) {
      this.play(this.step % STEPS, this.origin + this.step * STEP);
      this.step++;
    }
  }

  private play(step: number, t: number) {
    const [l0, l1, l2, l3, l4] = this.layers;
    const bar = BARS[Math.floor(step / 16)];
    const s = step % 16;
    // 0: kick and hat, always on
    if (s % 4 === 0) engine.tone(t, 120, 0.22, 'sine', 0.5, { glide: 42, bus: l0 });
    if (s % 4 === 2) engine.hit(t, 0.04, 0.1, 'highpass', 7000, { bus: l0 });
    // 1: bass
    if (BASS_STEPS.has(s)) engine.tone(t, bar[0], 0.2, 'sawtooth', 0.34, { cutoff: 420, bus: l1 });
    // 2: chord stabs and a clap on the backbeat
    if (s === 4 || s === 12) {
      for (let i = 1; i < bar.length; i++) engine.tone(t, bar[i], 0.32, 'triangle', 0.13, { send: 0.5, bus: l2 });
      engine.hit(t, 0.12, 0.2, 'bandpass', 1500, { bus: l2, q: 1.4, send: 0.3 });
    }
    // 3: sixteenth-note arpeggio an octave up
    engine.tone(t, bar[1 + (s % 3)] * 2, 0.1, 'square', 0.05, { cutoff: 2400, bus: l3 });
    // 4: lead line and open hats
    if (s % 2 === 0) {
      const note = LEAD[(s / 2 + Math.floor(step / 16) * 3) % LEAD.length];
      if (note) engine.tone(t, note, 0.24, 'sawtooth', 0.09, { cutoff: 3200, send: 0.6, bus: l4 });
    }
    if (s % 4 === 2) engine.hit(t, 0.16, 0.08, 'highpass', 9000, { bus: l4 });
  }
}

// ---------------------------------------------------------------------------------------------
// One-shot cues
// ---------------------------------------------------------------------------------------------

class Sfx {
  private at(delay = 0): number | null {
    const ctx = engine.live();
    return ctx ? ctx.currentTime + delay : null;
  }

  /** A button press. */
  ui() {
    const t = this.at();
    if (t !== null) engine.tone(t, 880, 0.05, 'triangle', 0.12);
  }

  /** A refused spin. */
  reject() {
    const t = this.at();
    if (t !== null) engine.tone(t, 150, 0.22, 'sawtooth', 0.14, { glide: 90, cutoff: 600 });
  }

  /** The reels start. */
  spin() {
    const t = this.at();
    if (t !== null) engine.hit(t, 0.4, 0.14, 'bandpass', 500, { sweepTo: 2600, q: 0.6 });
  }

  /** A reel lands, `delay` seconds from now. Each reel is a touch higher than the last. */
  stop(reel: number, delay = 0) {
    const t = this.at(delay);
    if (t === null) return;
    engine.tone(t, 150 + reel * 12, 0.14, 'sine', 0.4, { glide: 60 });
    engine.hit(t, 0.05, 0.16, 'highpass', 2600);
  }

  /** Winning symbols light up. Higher on the ladder means higher up the scale. */
  win(level: number) {
    const t = this.at();
    if (t === null) return;
    const root = Math.min(level, PENTATONIC.length - 3);
    [0, 1, 2].forEach((i) => engine.tone(t + i * 0.07, PENTATONIC[root + i], 0.4, 'triangle', 0.2, { send: 0.5 }));
  }

  /** Winning symbols break apart. */
  clear() {
    const t = this.at();
    if (t === null) return;
    engine.hit(t, 0.22, 0.2, 'highpass', 1800, { sweepTo: 5200, send: 0.3 });
    engine.tone(t, 520, 0.16, 'square', 0.05, { glide: 180, cutoff: 1800 });
  }

  /** A symbol lands after a cascade. */
  drop() {
    const t = this.at();
    if (t !== null) engine.tone(t, 110, 0.09, 'sine', 0.22, { glide: 55 });
  }

  /** The boost meter climbs a step. */
  meter(level: number) {
    const t = this.at();
    if (t === null) return;
    const f = PENTATONIC[Math.min(level + 1, PENTATONIC.length - 1)];
    engine.tone(t, f, 0.12, 'square', 0.1, { cutoff: 3000, send: 0.3 });
    engine.tone(t + 0.08, f * 1.5, 0.22, 'square', 0.1, { cutoff: 3000, send: 0.4 });
  }

  /** The modifier reel ticks while it turns. */
  tick() {
    const t = this.at();
    if (t !== null) engine.hit(t, 0.02, 0.07, 'highpass', 5000);
  }

  /** The modifier reel lands on something. */
  modifier(active: boolean) {
    const t = this.at();
    if (t === null) return;
    if (!active) {
      engine.tone(t, 300, 0.08, 'triangle', 0.1);
      return;
    }
    [0, 1, 2].forEach((i) => engine.tone(t + i * 0.06, 660 * 1.26 ** i, 0.22, 'square', 0.09, { cutoff: 3600, send: 0.5 }));
  }

  /** A wild is stamped onto the reels. */
  wild() {
    const t = this.at();
    if (t === null) return;
    engine.hit(t, 0.16, 0.24, 'bandpass', 900, { sweepTo: 3600, q: 2 });
    engine.tone(t + 0.02, 1318.5, 0.5, 'triangle', 0.18, { send: 0.7 });
  }

  /** A scatter lands: the first, second or third. */
  scatter(count: number) {
    const t = this.at();
    if (t === null) return;
    const f = 783.99 * 1.19 ** (count - 1);
    engine.tone(t, f, 0.7, 'sine', 0.26, { send: 0.8 });
    engine.tone(t, f * 2, 0.4, 'triangle', 0.1, { send: 0.8 });
  }

  /** Two scatters are in and the last reel is still turning. */
  suspense(seconds: number) {
    const t = this.at();
    if (t !== null) engine.tone(t, 180, seconds, 'sawtooth', 0.1, { glide: 720, cutoff: 1800, send: 0.3 });
  }

  /** Free spins start, or a big win lands. */
  fanfare(big: boolean) {
    const t = this.at();
    if (t === null) return;
    const notes = big ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      engine.tone(t + i * 0.11, f, 0.5, 'triangle', 0.22, { send: 0.6 });
      engine.tone(t + i * 0.11, f / 2, 0.5, 'sawtooth', 0.07, { cutoff: 1400 });
    });
  }

  /** One tick of a win count-up. */
  count() {
    const t = this.at();
    if (t !== null) engine.tone(t, 1760, 0.035, 'square', 0.035, { cutoff: 4000 });
  }
}

/** The layered music loop and its beat clock. */
export const music = new Music();
/** One-shot sound effects, all synthesised. */
export const sfx = new Sfx();

/** The audio engine: unlocking on first gesture, mute, output routing. */
export const audio = {
  /** Call from a user gesture. Starts the music the first time. */
  unlock() {
    engine.unlock();
    music.start();
  },
  get enabled() {
    return engine.enabled;
  },
  set enabled(v: boolean) {
    engine.enabled = v;
  },
};
