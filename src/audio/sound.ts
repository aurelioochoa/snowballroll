// Web Audio synthesis (§9). Every sound is generated in code: oscillators, FM bells, filtered
// noise baked into an AudioBuffer at unlock, and a reverb whose impulse response is generated
// too. No audio files, no network. Everything is a safe no-op when there is no AudioContext
// (Node tests, SSR).

import type { RunEvent, Surface, ThingKind } from '../sim/types.js';
import { THINGS } from '../sim/things.js';

/** What the snowman assembly does at the finish, in order (renderer.ts emits these). */
export type AssemblyCue = 'body' | 'head' | 'face' | 'carrot' | 'sticks' | 'scarf' | 'hat' | 'done';

export interface SoundEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  setMusic(on: boolean): void;
  pause(): void;
  resume(): void;
  handle(events: readonly RunEvent[]): void;
  setRoll(speed: number, radius: number, surface: Surface, rolling: boolean): void;
  /** Music grows a layer with each size step (0–3). */
  setIntensity(step: number): void;
  assembly(cue: AssemblyCue): void;
  finish(): void;
  ui(kind: 'tap' | 'back' | 'best' | 'start'): void;
}

// Pentatonic (major) semitone offsets within one octave.
export const PENTATONIC_SEMITONES: readonly number[] = [0, 2, 4, 7, 9];

/**
 * The music, in eighth notes: semitones above C5 (null = rest). Sixteen bars, a tune and its
 * higher answer, on C major pentatonic only, so it never clashes with the pickup notes.
 */
const n = null;
export const MELODY: readonly (number | null)[] = [
  // A: C  Am  D  G  C  Am  G  C
  7, n, 4, n, 7, n, 12, n,
  9, n, 7, n, 4, n, 2, n,
  4, n, 7, 9, 7, n, 4, n,
  2, n, n, n, -3, n, -5, n,
  7, n, 4, n, 7, n, 12, n,
  14, n, 12, n, 9, n, 7, n,
  9, 7, 4, n, 2, n, 4, n,
  0, n, n, n, n, n, n, n,
  // B: the same chords, an octave of sparkle higher
  12, n, 14, n, 16, n, 12, n,
  9, n, 12, n, 16, n, 14, n,
  14, n, 9, n, 14, 16, 14, n,
  7, n, 9, n, 7, n, n, n,
  12, n, 14, n, 16, n, 19, n,
  16, n, 14, n, 12, n, 9, n,
  7, 9, 7, n, 4, n, 2, n,
  0, n, n, n, n, n, n, n,
];
/** Bass roots, one per bar, in semitones above C3. */
export const BASS: readonly number[] = [0, -3, 2, -5, 0, -3, -5, 0, 0, -3, 2, -5, 0, -3, -5, 0];
/** Soft pad chords, by bass root: pentatonic voicings only (semitones above C4). */
const PADS: Readonly<Record<number, readonly number[]>> = {
  0: [0, 4, 7, 9],
  [-3]: [-3, 0, 4, 7],
  2: [2, 7, 9, 14],
  [-5]: [-5, 2, 7, 9],
};

const BASE_MIDI = 72; // C5
const BPM = 116;
const EIGHTH = 60 / BPM / 2;
const SWING = 0.035;

const midiHz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
const c5 = (semi: number) => midiHz(BASE_MIDI + semi);

export function pickupFrequency(streak: number): number {
  const k = ((streak % 10) + 10) % 10;
  const octave = Math.floor(k / 5);
  const degree = k % 5;
  const semitone = PENTATONIC_SEMITONES[degree]! + 12 * octave;
  return midiHz(BASE_MIDI + semitone);
}

function ctor(): (new () => AudioContext) | null {
  const g = globalThis as { AudioContext?: new () => AudioContext; webkitAudioContext?: new () => AudioContext };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

export function createSound(): SoundEngine {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let sfxBus: GainNode | null = null;
  let musicBus: GainNode | null = null;
  let musicDuck: GainNode | null = null;
  let reverb: ConvolverNode | null = null;
  let reverbSend: GainNode | null = null;
  let noiseBuf: AudioBuffer | null = null;

  // Rolling: crunchy noise, pulsed at the ball's rotation rate, plus a low rumble and wind.
  let rollFilter: BiquadFilterNode | null = null;
  let rollGain: GainNode | null = null;
  let crunchLfo: OscillatorNode | null = null;
  let crunchDepth: GainNode | null = null;
  let rumbleGain: GainNode | null = null;
  let windFilter: BiquadFilterNode | null = null;
  let windGain: GainNode | null = null;

  let muted = false;
  let musicOn = true;
  let paused = false;
  let intensity = 0;
  let streak = 0;
  let lastPickup = 0;
  let musicStep = 0;
  let musicTimer: ReturnType<typeof setInterval> | null = null;
  let nextNoteAt = 0;
  let lastSurface: Surface = 'packed';

  const now = () => (ctx ? ctx.currentTime : 0);

  function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  /** A plain oscillator note with an optional pitch glide. */
  function tone(freq: number, dur: number, type: OscillatorType, gain: number, at = -1, bus: AudioNode | null = sfxBus, glideTo = 0, send = 0) {
    if (!ctx || !bus) return;
    const t = at >= 0 ? at : ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (glideTo > 0) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur * 0.8);
    env(g, t, gain, 0.006, dur);
    osc.connect(g);
    g.connect(bus);
    if (send > 0 && reverbSend) {
      const s = ctx.createGain();
      s.gain.value = send;
      g.connect(s);
      s.connect(reverbSend);
    }
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** An FM bell: a sine carrier with an inharmonic modulator that fades, like a glockenspiel bar. */
  function bell(freq: number, dur: number, gain: number, at = -1, bus: AudioNode | null = sfxBus, send = 0.35, ratio = 3.5) {
    if (!ctx || !bus) return;
    const t = at >= 0 ? at : ctx.currentTime;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const g = ctx.createGain();
    car.frequency.setValueAtTime(freq, t);
    mod.frequency.setValueAtTime(freq * ratio, t);
    modGain.gain.setValueAtTime(freq * 1.4, t);
    modGain.gain.exponentialRampToValueAtTime(freq * 0.02, t + Math.min(0.35, dur));
    mod.connect(modGain);
    modGain.connect(car.frequency);
    env(g, t, gain, 0.003, dur);
    car.connect(g);
    g.connect(bus);
    if (send > 0 && reverbSend) {
      const s = ctx.createGain();
      s.gain.value = send;
      g.connect(s);
      s.connect(reverbSend);
    }
    car.start(t); mod.start(t);
    car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
  }

  /** Filtered noise with a moving filter: whooshes, crunches, swishes, shakers. */
  function noise(dur: number, gain: number, type: BiquadFilterType, f0: number, f1: number, q = 1, at = -1, bus: AudioNode | null = sfxBus, attack = 0.005) {
    if (!ctx || !bus || !noiseBuf) return;
    const t = at >= 0 ? at : ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    env(g, t, gain, attack, dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(bus);
    // The noise buffer is 2 s long: start far enough in that the burst never runs off its end.
    src.start(t, Math.random() * Math.max(0, 1.9 - dur - attack));
    src.stop(t + dur + attack + 0.05);
  }

  /** A soft thud: a sine whose pitch drops (snow landing, a bump, a kick drum). */
  function thud(f0: number, f1: number, dur: number, gain: number, at = -1, bus: AudioNode | null = sfxBus) {
    tone(f0, dur, 'sine', gain, at, bus, f1);
  }

  // ------------------------------------------------------------------ music

  function scheduleStep(step: number, at: number) {
    const bar = Math.floor(step / 8) % BASS.length;
    const beat = step % 8;
    const t = at + (beat % 2 === 1 ? SWING : 0);
    const note = MELODY[step % MELODY.length];
    if (note !== null && note !== undefined) {
      bell(c5(note), 0.9, 0.085, t, musicBus, 0.45);
      // A quieter octave answer on the long notes gives the tune a music-box shimmer.
      if (MELODY[(step + 1) % MELODY.length] === null) bell(c5(note + 12), 0.5, 0.018, t + 0.01, musicBus, 0.5, 2.0);
    }
    const root = BASS[bar]!;
    const rootHz = midiHz(48 + root);
    const fifthHz = midiHz(48 + root + 7);
    if (beat === 0 || beat === 4) tone(rootHz, EIGHTH * 1.8, 'triangle', 0.13, t, musicBus);
    if (beat === 3 || beat === 6) tone(beat === 3 ? fifthHz : rootHz * 2, EIGHTH * 0.9, 'triangle', 0.08, t, musicBus);
    if (beat === 0) pad(PADS[root] ?? PADS[0]!, at, EIGHTH * 8);

    // Sleigh-bell shaker on every eighth, accented off the beat.
    noise(0.05, beat % 2 === 1 ? 0.045 : 0.025, 'highpass', 7500, 7500, 0.7, t, musicBus);
    if (beat === 2 || beat === 6) {
      // Jingle: two short high bells and a shake.
      tone(2793.8, 0.08, 'sine', 0.012, t, musicBus);
      tone(3520, 0.07, 'sine', 0.01, t + 0.015, musicBus);
    }
    if (intensity >= 1 && (beat === 0 || beat === 4)) thud(140, 48, 0.22, 0.2, t, musicBus);
    if (intensity >= 2 && (beat === 2 || beat === 6)) noise(0.09, 0.05, 'bandpass', 1900, 1500, 1.2, t, musicBus);
    if (intensity >= 3 && beat % 2 === 1) {
      const chord = PADS[root] ?? PADS[0]!;
      const pick = chord[(step >> 1) % chord.length]!;
      bell(midiHz(84 + pick), 0.35, 0.022, t, musicBus, 0.5, 2.0);
    }
  }

  /** A warm pad: two detuned saws through a soft low-pass, swelling in and out over a bar. */
  function pad(chord: readonly number[], at: number, dur: number) {
    if (!ctx || !musicBus) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 950;
    filter.Q.value = 0.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.022, at + 0.35);
    g.gain.setValueAtTime(0.022, at + dur - 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.25);
    filter.connect(g);
    g.connect(musicBus);
    if (reverbSend) {
      const s = ctx.createGain();
      s.gain.value = 0.5;
      g.connect(s);
      s.connect(reverbSend);
    }
    for (const semi of chord) {
      for (const detune of [-7, 7]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = midiHz(60 + semi);
        osc.detune.value = detune;
        osc.connect(filter);
        osc.start(at);
        osc.stop(at + dur + 0.35);
      }
    }
  }

  function stopMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  function startMusic() {
    if (musicTimer || !ctx || paused || !musicOn || muted) return;
    nextNoteAt = ctx.currentTime + 0.1;
    musicTimer = setInterval(() => {
      if (!ctx || paused || muted) return;
      // Look-ahead scheduling: notes are queued on the audio clock, so timing never wobbles.
      if (nextNoteAt < ctx.currentTime) nextNoteAt = ctx.currentTime + 0.05;
      while (nextNoteAt < ctx.currentTime + 0.2) {
        scheduleStep(musicStep++, nextNoteAt);
        nextNoteAt += EIGHTH;
      }
    }, 25);
  }

  function duckMusic(level: number, seconds: number) {
    if (!ctx || !musicDuck) return;
    const t = ctx.currentTime;
    musicDuck.gain.cancelScheduledValues(t);
    musicDuck.gain.setTargetAtTime(level, t, 0.08);
    musicDuck.gain.setTargetAtTime(1, t + seconds, 0.6);
  }

  // ------------------------------------------------------------------ sound effects

  function pickup(kind: ThingKind) {
    const t = now();
    if (t - lastPickup > 1.5) streak = 0;
    streak += 1;
    lastPickup = t;
    const f = pickupFrequency(streak);
    // "pok": a plucked sine that snaps down onto its note, with a little click.
    tone(f * 1.5, 0.18, 'sine', 0.32, t, sfxBus, f, 0.15);
    tone(f * 2, 0.07, 'triangle', 0.08, t);
    noise(0.03, 0.12, 'bandpass', 2400, 1800, 1.5, t);
    const size = THINGS[kind].size;
    if (size > 0.08) {
      // Something that used to be a bump: a big, satisfying "ka-POK" and a crunch.
      thud(260, 90, 0.2, 0.3, t);
      noise(0.18, 0.18, 'lowpass', 1800, 500, 0.8, t);
      bell(f / 2, 0.5, 0.1, t + 0.04);
    }
  }

  function kitSparkle() {
    const t = now();
    // A magic run up the scale, a shimmer and a "ta-da" pair.
    [0, 4, 7, 12, 16].forEach((semi, i) => bell(c5(12 + semi), 0.7, 0.11, t + i * 0.055, sfxBus, 0.5));
    noise(0.6, 0.06, 'highpass', 5000, 11000, 0.8, t, sfxBus, 0.05);
    tone(c5(24), 0.5, 'triangle', 0.06, t + 0.3, sfxBus, 0, 0.4);
    tone(c5(19), 0.5, 'triangle', 0.05, t + 0.3, sfxBus, 0, 0.4);
  }

  function bump() {
    const t = now();
    // "pomf": a soft low thud in a cloud of snow, and a tiny wobble so it stays funny, not harsh.
    thud(170, 52, 0.28, 0.42, t);
    noise(0.26, 0.24, 'lowpass', 1400, 300, 0.7, t);
    tone(330, 0.22, 'sine', 0.05, t + 0.05, sfxBus, 250);
    streak = 0;
  }

  function sizeStep(step: number) {
    const t = now();
    const lift = (step - 1) * 2;
    noise(0.55, 0.12, 'bandpass', 300, 3200, 1.3, t, sfxBus, 0.12);
    [0, 4, 7, 12, 16, 19].forEach((semi, i) => bell(c5(lift + semi), 0.8, 0.12, t + 0.12 + i * 0.06, sfxBus, 0.5));
    [0, 4, 7].forEach((semi) => tone(c5(lift + semi + 12), 1.0, 'triangle', 0.05, t + 0.5, sfxBus, 0, 0.5));
  }

  function takeoff() {
    const t = now();
    // A slide-whistle "wheee" and a gust of wind.
    tone(520, 0.55, 'sine', 0.16, t, sfxBus, 1250, 0.25);
    noise(0.5, 0.16, 'bandpass', 400, 2400, 1.2, t, sfxBus, 0.08);
  }

  function land() {
    const t = now();
    thud(130, 46, 0.22, 0.4, t);
    noise(0.2, 0.22, 'lowpass', 2200, 400, 0.7, t);
  }

  function bank() {
    const t = now();
    noise(0.18, 0.12, 'bandpass', 2400, 700, 1, t, sfxBus, 0.02);
  }

  function stretch() {
    const t = now();
    bell(c5(19), 0.9, 0.08, t, sfxBus, 0.6);
    bell(c5(12), 1.1, 0.08, t + 0.22, sfxBus, 0.6);
  }

  function start() {
    const t = now();
    // The ball tips off the board with a "whump", then the slope opens up.
    thud(110, 55, 0.25, 0.35, t);
    noise(0.45, 0.1, 'bandpass', 500, 1600, 1, t + 0.05, sfxBus, 0.1);
    [0, 4, 7, 12].forEach((semi, i) => bell(c5(semi), 0.5, 0.06, t + 0.1 + i * 0.07, sfxBus, 0.4));
  }

  function flourish() {
    const t = now();
    [7, 11, 14, 16, 19].map((s) => (s === 11 ? 12 : s)).forEach((semi, i) => bell(c5(semi), 0.8, 0.13, t + i * 0.11, sfxBus, 0.5));
  }

  function fanfare() {
    const t = now();
    const notes = [0, 4, 7, 12, 7, 12, 16];
    const times = [0, 0.12, 0.24, 0.36, 0.6, 0.72, 0.84];
    notes.forEach((semi, i) => {
      bell(c5(semi), 0.6, 0.12, t + times[i]!, sfxBus, 0.5);
      tone(c5(semi), 0.25, 'square', 0.025, t + times[i]!, sfxBus);
    });
    [0, 4, 7, 12].forEach((semi) => tone(c5(semi + 12), 1.4, 'triangle', 0.05, t + 0.84, sfxBus, 0, 0.6));
    noise(1.2, 0.05, 'highpass', 6000, 12000, 0.7, t + 0.8, sfxBus, 0.1);
  }

  function assemblySound(cue: AssemblyCue) {
    const t = now();
    switch (cue) {
      case 'body':
        tone(240, 0.22, 'sine', 0.3, t, sfxBus, 420);
        noise(0.2, 0.14, 'lowpass', 1600, 400, 0.7, t);
        break;
      case 'head':
        tone(360, 0.2, 'sine', 0.28, t, sfxBus, 640);
        noise(0.16, 0.12, 'lowpass', 1800, 500, 0.7, t);
        break;
      case 'face':
        bell(c5(16), 0.4, 0.08, t, sfxBus, 0.4);
        bell(c5(19), 0.4, 0.08, t + 0.08, sfxBus, 0.4);
        break;
      case 'carrot':
        tone(c5(7), 0.14, 'triangle', 0.24, t, sfxBus, c5(12));
        break;
      case 'sticks':
        noise(0.05, 0.4, 'bandpass', 1200, 900, 3, t);
        noise(0.05, 0.4, 'bandpass', 1400, 1000, 3, t + 0.07);
        break;
      case 'scarf':
        noise(0.3, 0.08, 'bandpass', 900, 2600, 1, t, sfxBus, 0.06);
        tone(c5(9), 0.2, 'triangle', 0.08, t + 0.1, sfxBus);
        break;
      case 'hat':
        tone(c5(12), 0.15, 'triangle', 0.14, t, sfxBus, c5(19));
        bell(c5(24), 0.5, 0.07, t + 0.08, sfxBus, 0.5);
        break;
      case 'done':
        [0, 4, 7, 12].forEach((semi, i) => bell(c5(semi + 12), 0.9, 0.1, t + i * 0.04, sfxBus, 0.6));
        break;
    }
  }

  function buildReverb(c: AudioContext): AudioBuffer {
    const len = Math.floor(c.sampleRate * 2.2);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return ir;
  }

  const engine: SoundEngine = {
    unlock() {
      if (ctx) {
        try { void ctx.resume(); } catch { /* ignore */ }
        return;
      }
      const C = ctor();
      if (!C) return;
      try {
        ctx = new C();
      } catch {
        ctx = null;
        return;
      }
      try {
        const c = ctx;
        const comp = c.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 3;
        comp.attack.value = 0.005;
        comp.release.value = 0.2;
        comp.connect(c.destination);
        master = c.createGain();
        master.gain.value = muted ? 0 : 0.9;
        master.connect(comp);
        sfxBus = c.createGain();
        sfxBus.gain.value = 1;
        sfxBus.connect(master);
        musicDuck = c.createGain();
        musicDuck.connect(master);
        musicBus = c.createGain();
        musicBus.gain.value = musicOn ? 0.55 : 0;
        musicBus.connect(musicDuck);
        reverb = c.createConvolver();
        reverb.buffer = buildReverb(c);
        reverbSend = c.createGain();
        reverbSend.gain.value = 0.3;
        reverbSend.connect(reverb);
        reverb.connect(master);

        noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

        // Rolling crunch: noise → filter → crunch (pulsed by an LFO at the rotation rate) → level.
        const rollSrc = c.createBufferSource();
        rollSrc.buffer = noiseBuf;
        rollSrc.loop = true;
        rollFilter = c.createBiquadFilter();
        rollFilter.type = 'lowpass';
        rollFilter.frequency.value = 900;
        rollFilter.Q.value = 0.8;
        const crunch = c.createGain();
        crunch.gain.value = 0.6;
        crunchLfo = c.createOscillator();
        crunchLfo.type = 'triangle';
        crunchLfo.frequency.value = 6;
        crunchDepth = c.createGain();
        crunchDepth.gain.value = 0.4;
        crunchLfo.connect(crunchDepth);
        crunchDepth.connect(crunch.gain);
        rollGain = c.createGain();
        rollGain.gain.value = 0;
        rollSrc.connect(rollFilter);
        rollFilter.connect(crunch);
        crunch.connect(rollGain);
        rollGain.connect(sfxBus);
        rollSrc.start();
        crunchLfo.start();

        // A deep rumble that only a big ball makes.
        const rumbleSrc = c.createBufferSource();
        rumbleSrc.buffer = noiseBuf;
        rumbleSrc.loop = true;
        const rumbleFilter = c.createBiquadFilter();
        rumbleFilter.type = 'lowpass';
        rumbleFilter.frequency.value = 140;
        rumbleGain = c.createGain();
        rumbleGain.gain.value = 0;
        rumbleSrc.connect(rumbleFilter);
        rumbleFilter.connect(rumbleGain);
        rumbleGain.connect(sfxBus);
        rumbleSrc.start(0, 0.7);

        // Wind that rises with speed.
        const windSrc = c.createBufferSource();
        windSrc.buffer = noiseBuf;
        windSrc.loop = true;
        windFilter = c.createBiquadFilter();
        windFilter.type = 'bandpass';
        windFilter.frequency.value = 700;
        windFilter.Q.value = 0.9;
        windGain = c.createGain();
        windGain.gain.value = 0;
        windSrc.connect(windFilter);
        windFilter.connect(windGain);
        windGain.connect(sfxBus);
        windSrc.start(0, 1.3);

        if (musicOn) startMusic();
      } catch {
        // If anything fails, stay a no-op.
        ctx = null;
        master = null;
        sfxBus = null;
      }
    },
    setMuted(m) {
      muted = m;
      if (master && ctx) {
        try { master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.02); } catch { master.gain.value = m ? 0 : 0.9; }
      }
      if (m) stopMusic();
      else if (musicOn && !paused && ctx) startMusic();
    },
    setMusic(on) {
      musicOn = on;
      if (musicBus && ctx) {
        try { musicBus.gain.setTargetAtTime(on ? 0.55 : 0, ctx.currentTime, 0.05); } catch { musicBus.gain.value = on ? 0.55 : 0; }
      }
      if (on && !paused && ctx && !muted) startMusic();
      else stopMusic();
    },
    pause() {
      paused = true;
      stopMusic();
      if (ctx) { try { void ctx.suspend(); } catch { /* ignore */ } }
    },
    resume() {
      paused = false;
      if (ctx) { try { void ctx.resume(); } catch { /* ignore */ } }
      if (musicOn && !muted) startMusic();
    },
    handle(events) {
      if (!ctx || !master) return;
      for (const e of events) {
        switch (e.type) {
          case 'start': start(); break;
          case 'pickup': pickup(e.kind); break;
          case 'kit': kitSparkle(); break;
          case 'bump': bump(); break;
          case 'step': sizeStep(e.step); break;
          case 'takeoff': takeoff(); break;
          case 'land': land(); break;
          case 'bank': bank(); break;
          case 'stretch': if (e.stretch !== 'wood') stretch(); break;
          case 'finish': flourish(); duckMusic(0.35, 4); break;
          default: break;
        }
      }
    },
    setRoll(speed, radius, surface, rolling) {
      if (!ctx || !rollGain || !rollFilter || !crunchLfo || !crunchDepth || !rumbleGain || !windGain || !windFilter) return;
      const t = ctx.currentTime;
      const level = rolling ? Math.min(0.17, Math.max(0, speed / 12) * 0.14) : 0;
      const isIce = surface === 'ice';
      const isPowder = surface === 'powder';
      try {
        rollGain.gain.setTargetAtTime(isIce ? level * 0.75 : isPowder ? level * 1.15 : level, t, 0.06);
        const freq = Math.max(220, 1250 - radius * 380);
        if (surface !== lastSurface) {
          rollFilter.type = isIce ? 'highpass' : 'lowpass';
          lastSurface = surface;
        }
        rollFilter.frequency.setTargetAtTime(isIce ? 2600 : isPowder ? freq * 0.85 : freq, t, 0.06);
        // The crunch pulses once a turn: fast and fizzy for a small ball, slow and heavy for a Giant.
        const turns = speed / (2 * Math.PI * Math.max(radius, 0.05));
        crunchLfo.frequency.setTargetAtTime(Math.min(18, Math.max(1.2, turns)), t, 0.1);
        crunchDepth.gain.setTargetAtTime(isIce ? 0.05 : 0.45, t, 0.1);
        rumbleGain.gain.setTargetAtTime(rolling ? Math.min(0.3, radius * 0.2) * Math.min(1, speed / 10) : 0, t, 0.1);
        const wind = rolling || speed > 0 ? Math.min(1, Math.max(0, (speed - 7) / 10)) : 0;
        windGain.gain.setTargetAtTime(wind * 0.07, t, 0.2);
        windFilter.frequency.setTargetAtTime(500 + wind * 900, t, 0.2);
      } catch {
        rollGain.gain.value = level;
      }
    },
    setIntensity(step) {
      intensity = Math.max(0, Math.min(3, step));
    },
    assembly(cue) {
      if (!ctx) return;
      assemblySound(cue);
    },
    finish() {
      // The flourish played at the finish line and the assembly had its own sounds: bring the
      // music back up under the results card.
      duckMusic(1, 0);
    },
    ui(kind) {
      if (!ctx) return;
      const t = now();
      if (kind === 'tap') {
        tone(1320, 0.06, 'sine', 0.08, t);
        tone(1980, 0.04, 'sine', 0.04, t + 0.01);
      } else if (kind === 'back') {
        tone(880, 0.08, 'sine', 0.08, t, sfxBus, 660);
      } else if (kind === 'start') {
        start();
      } else {
        fanfare();
        duckMusic(0.2, 2.5);
      }
    },
  };

  return engine;
}
