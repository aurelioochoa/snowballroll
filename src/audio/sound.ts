// Web Audio synthesis (§9). Every sound is generated in code: oscillators, FM bells, filtered
// noise baked into an AudioBuffer at unlock, and a reverb whose impulse response is generated
// too. No audio files, no network. Everything is a safe no-op when there is no AudioContext
// (Node tests, SSR).

import type { KitPiece, RunEvent, Stretch, Surface, ThingKind } from '../sim/types.js';
import { THINGS } from '../sim/things.js';

/** What the snowman assembly does at the finish, in order (renderer.ts emits these). */
export type AssemblyCue = 'body' | 'head' | 'face' | 'carrot' | 'sticks' | 'scarf' | 'hat' | 'done';
export type AudioSurface = Surface | 'air';

export interface SoundEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  setMusic(on: boolean): void;
  setMix(sfx: number, music: number): void;
  /** Override the terrain for the next rolling update, for example while airborne. */
  setTerrain(surface: AudioSurface): void;
  setVisible(visible: boolean): void;
  pause(): void;
  resume(): void;
  dispose(): void;
  handle(events: readonly RunEvent[]): void;
  setRoll(speed: number, radius: number, surface: AudioSurface, rolling: boolean): void;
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
const MUSIC_LEVEL = 0.42;
const MASTER_LEVEL = 0.86;

const AREA_NOTES: Readonly<Record<Exclude<Stretch, 'wood'>, readonly number[]>> = {
  garden: [4, 9, 12],
  pond: [16, 14, 7],
  meadow: [7, 4, 0],
};

const KIT_NOTES: Readonly<Record<KitPiece, readonly number[]>> = {
  carrot: [0, 4, 12],
  sticks: [0, 7, 12, 16],
  scarf: [4, 9, 16],
  hat: [7, 12, 19, 24],
  buttons: [4, 4, 7, 12],
};

const OBJECT_MATERIAL: Partial<Record<ThingKind, 'fabric' | 'stone' | 'metal'>> = {
  mitten: 'fabric', hay: 'fabric', bush: 'fabric', spool: 'fabric', boot: 'fabric',
  stone: 'stone', rock: 'stone',
  bucket: 'metal', sled: 'metal', bell: 'metal', thermos: 'metal', lantern: 'metal', shovel: 'metal',
};

interface TextureLayer {
  filter: BiquadFilterNode;
  level: GainNode;
}

const unit = (value: number, fallback: number) => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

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
  let sfxReverb: GainNode | null = null;
  let musicReverb: GainNode | null = null;
  let noiseBuf: AudioBuffer | null = null;

  // The surface beds crossfade. The crunch pulses with rotation underneath them.
  let powder: TextureLayer | null = null;
  let packed: TextureLayer | null = null;
  let ice: TextureLayer | null = null;
  let wind: TextureLayer | null = null;
  let crunchLfo: OscillatorNode | null = null;
  let crunchDepth: GainNode | null = null;
  let rumbleGain: GainNode | null = null;

  let muted = false;
  let musicOn = true;
  let visible = true;
  let paused = false;
  let disposed = false;
  let sfxVolume = 1;
  let musicVolume = 1;
  let intensity = 0;
  let area: Stretch = 'wood';
  let terrain: AudioSurface = 'packed';
  let nextTerrain: AudioSurface | null = null;
  let streak = 0;
  let lastPickup = -Infinity;
  let lastImpact = -Infinity;
  let musicStep = 0;
  let musicTimer: ReturnType<typeof setInterval> | null = null;
  let nextNoteAt = 0;
  let lastRollAt = -Infinity;
  let lastSoundedTerrain: AudioSurface | null = null;
  let wasRolling = false;
  let previousSpeed = 0;

  const now = () => (ctx ? ctx.currentTime : 0);

  function sendToRoom(source: AudioNode, bus: AudioNode, level: number) {
    const reverb = bus === musicBus ? musicReverb : sfxReverb;
    if (!ctx || !reverb || level <= 0) return;
    const send = ctx.createGain();
    send.gain.value = level;
    source.connect(send);
    send.connect(reverb);
  }

  function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  /** A plain oscillator note with an optional pitch glide. */
  function tone(freq: number, dur: number, type: OscillatorType, gain: number, at = -1, bus: AudioNode | null = sfxBus, glideTo = 0, send = 0) {
    if (!ctx || !bus || muted || (bus === sfxBus && sfxVolume === 0)) return;
    const t = at >= 0 ? at : ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (glideTo > 0) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur * 0.8);
    env(g, t, gain, 0.006, dur);
    osc.connect(g);
    g.connect(bus);
    sendToRoom(g, bus, send);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** An FM bell: a sine carrier with an inharmonic modulator that fades, like a glockenspiel bar. */
  function bell(freq: number, dur: number, gain: number, at = -1, bus: AudioNode | null = sfxBus, send = 0.35, ratio = 3.5) {
    if (!ctx || !bus || muted || (bus === sfxBus && sfxVolume === 0)) return;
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
    sendToRoom(g, bus, send);
    car.start(t); mod.start(t);
    car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
  }

  /** Filtered noise with a moving filter: whooshes, crunches, swishes, shakers. */
  function noise(dur: number, gain: number, type: BiquadFilterType, f0: number, f1: number, q = 1, at = -1, bus: AudioNode | null = sfxBus, attack = 0.005, pan = 0) {
    if (!ctx || !bus || !noiseBuf || muted || (bus === sfxBus && sfxVolume === 0)) return;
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
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      g.connect(panner);
      panner.connect(bus);
    } else {
      g.connect(bus);
    }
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
      bell(c5(note), 0.82, 0.078, t, musicBus, 0.35, 2.76);
      // A quieter octave answer on the long notes gives the tune a music-box shimmer.
      if (MELODY[(step + 1) % MELODY.length] === null) bell(c5(note + 12), 0.5, 0.018, t + 0.01, musicBus, 0.5, 2.0);
    }
    const root = BASS[bar]!;
    const rootHz = midiHz(48 + root);
    const fifthHz = midiHz(48 + root + 7);
    if (beat === 0 || beat === 4) tone(rootHz, EIGHTH * 1.8, 'triangle', 0.11, t, musicBus);
    if (beat === 3 || beat === 6) tone(beat === 3 ? fifthHz : rootHz * 2, EIGHTH * 0.9, 'triangle', 0.08, t, musicBus);
    if (beat === 0) pad(PADS[root] ?? PADS[0]!, at, EIGHTH * 8);

    if (wasRolling) {
      const sleigh = terrain === 'ice' ? 0.55 : 1;
      noise(0.055, sleigh * (beat % 2 === 1 ? 0.038 : 0.018), 'highpass', 5000, 8100, 0.7, t, musicBus);
      if (beat === 2 || beat === 6) {
        tone(2793.8, 0.08, 'sine', 0.011 * sleigh, t, musicBus);
        tone(3520, 0.07, 'sine', 0.009 * sleigh, t + 0.015, musicBus);
      }
      if (intensity >= 1 && (beat === 0 || beat === 4)) thud(140, 48, 0.18, 0.125, t, musicBus);
      if (intensity >= 2 && terrain !== 'air' && (beat === 2 || beat === 6)) {
        noise(0.09, 0.043, 'bandpass', area === 'pond' ? 3200 : 1900, 1500, 1.2, t, musicBus);
      }
      if (intensity >= 3 && (beat === 3 || beat === 7)) {
        const chord = PADS[root] ?? PADS[0]!;
        const pick = chord[(step >> 1) % chord.length]!;
        bell(midiHz(84 + pick), 0.34, 0.026, t, musicBus, area === 'pond' ? 0.62 : 0.3, 2.0);
      }
    }
  }

  /** A warm pad: two detuned saws through a soft low-pass, swelling in and out over a bar. */
  function pad(chord: readonly number[], at: number, dur: number) {
    if (!ctx || !musicBus) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = area === 'pond' ? 1250 : area === 'meadow' ? 680 : 900;
    filter.Q.value = 0.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.016, at + 0.35);
    g.gain.setValueAtTime(0.016, at + dur - 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.25);
    filter.connect(g);
    g.connect(musicBus);
    sendToRoom(g, musicBus, 0.34);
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
    if (musicTimer !== null) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  function startMusic() {
    if (musicTimer !== null || !ctx || ctx.state !== 'running' || paused || !visible || !musicOn || muted || musicVolume === 0) return;
    nextNoteAt = Math.max(nextNoteAt, ctx.currentTime + 0.1);
    musicTimer = setInterval(() => {
      if (!ctx || ctx.state !== 'running') return;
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

  function updateMusic() {
    if (musicOn && !muted && musicVolume > 0 && visible && !paused) startMusic();
    else stopMusic();
  }

  function updateContext() {
    const audio = ctx;
    if (!audio) return;
    const active = visible && !paused;
    setBusVolume(master, active && !muted ? MASTER_LEVEL : 0);
    if (active) {
      updateMusic();
    } else {
      stopMusic();
    }
    try {
      const transition = active ? audio.resume() : audio.suspend();
      void transition.then(() => {
        if (ctx === audio) updateMusic();
      }, () => {});
    } catch { /* Some browsers deny AudioContext changes outside a user gesture. */ }
  }

  function setBusVolume(bus: GainNode | null, level: number) {
    if (!ctx || !bus) return;
    bus.gain.setTargetAtTime(level, ctx.currentTime, 0.024);
  }

  // ------------------------------------------------------------------ sound effects

  function pickup(kind: ThingKind) {
    const t = now();
    if (t - lastPickup > 1.5) streak = 0;
    const together = t - lastPickup < 0.024;
    const f = pickupFrequency(streak++);
    lastPickup = t;
    const strike = together ? t + (streak % 4) * 0.014 : t;
    const material = OBJECT_MATERIAL[kind];
    const heavy = THINGS[kind].size > 0.08;
    tone(f * 1.36, 0.17, 'sine', together ? 0.13 : 0.24, strike, sfxBus, f, 0.15);
    if (together) return;
    if (material === 'fabric') {
      noise(0.09, 0.09, 'bandpass', 1800, 720, 0.75, strike, sfxBus, 0.018);
    } else if (material === 'metal') {
      bell(f, 0.34, 0.095, strike + 0.018, sfxBus, 0.4, 2.82);
    } else {
      const hard = material === 'stone';
      noise(0.043, 0.11, 'bandpass', hard ? 4200 : 2100, hard ? 2200 : 970, hard ? 2.6 : 1.4, strike);
    }
    if (heavy) {
      thud(220, 80, 0.18, 0.19, strike);
      noise(0.14, 0.115, 'lowpass', 1700, 470, 0.8, strike);
      tone(f / 2, 0.28, 'triangle', 0.068, strike + 0.03, sfxBus, 0, 0.25);
    } else if (streak > 1 && streak % 5 === 0) {
      bell(f, 0.42, 0.066, strike + 0.032, sfxBus, 0.48, 2.96);
    }
  }

  function kitSparkle(piece: KitPiece) {
    const t = now();
    KIT_NOTES[piece].forEach((semi, i) => {
      bell(c5(semi), 0.74 - i * 0.05, 0.092, t + i * 0.064, sfxBus, 0.5, 2.76);
    });
    noise(0.34, 0.069, 'bandpass', piece === 'scarf' ? 1200 : 2900, piece === 'scarf' ? 2400 : 6400, 0.8, t, sfxBus, 0.046);
    tone(c5(7), 0.38, 'triangle', 0.044, t + 0.18, sfxBus, 0, 0.28);
  }

  function bump(kind: ThingKind, volumeLost: number) {
    const t = now();
    streak = 0;
    if (t - lastImpact < 0.065) return;
    lastImpact = t;
    const impact = Math.min(1, 0.56 + Math.log1p(Math.max(0, volumeLost)) * 0.35);
    const stone = OBJECT_MATERIAL[kind] === 'stone';
    const metal = OBJECT_MATERIAL[kind] === 'metal';
    thud(stone ? 215 : 155, 52, 0.25, 0.32 * impact, t);
    noise(0.235, 0.26 * impact, 'lowpass', stone ? 1840 : 1300, 340, 0.72, t);
    if (metal) bell(450, 0.29, 0.072, t + 0.014, sfxBus, 0.28, 2.91);
    else tone(340, 0.14, 'sine', 0.042, t + 0.045, sfxBus, 235);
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
    thud(145, 83, 0.1, 0.13, t);
    tone(420, 0.45, 'sine', 0.12, t + 0.038, sfxBus, 1030, 0.25);
    noise(0.46, 0.17, 'bandpass', 560, 1950, 0.95, t, sfxBus, 0.074);
    bell(c5(19), 0.51, 0.033, t + 0.15, sfxBus, 0.47, 2.81);
  }

  function land() {
    const t = now();
    thud(171, 53, 0.20, 0.29, t);
    noise(0.22, 0.22, 'lowpass', 2600, 430, 0.7, t);
    noise(0.142, 0.09, 'bandpass', 4100, 1260, 0.8, t + 0.045, sfxBus, 0.018);
  }

  function bank(side: -1 | 1) {
    const t = now();
    noise(0.21, 0.20, 'bandpass', 2680, 660, 1, t, sfxBus, 0.025, side * 0.62);
    thud(151, 78, 0.15, 0.115, t);
  }

  function enterStretch(stretch: Stretch) {
    area = stretch;
    if (stretch === 'wood') return;
    const t = now();
    AREA_NOTES[stretch].forEach((semi, i) => bell(c5(semi), 0.83, 0.088, t + i * 0.11, sfxBus, 0.56, 2.6));
  }

  function start() {
    const t = now();
    streak = 0;
    lastPickup = -Infinity;
    lastImpact = -Infinity;
    intensity = 0;
    area = 'wood';
    thud(145, 52, 0.22, 0.33, t);
    noise(0.074, 0.16, 'bandpass', 1100, 430, 1.8, t);
    noise(0.52, 0.13, 'bandpass', 520, 1690, 0.95, t + 0.052, sfxBus, 0.075);
    [0, 4, 7, 12].forEach((semi, i) => bell(c5(semi), 0.51, 0.068, t + 0.09 + i * 0.066, sfxBus, 0.34, 2.8));
  }

  function flourish() {
    const t = now();
    [7, 12, 14, 16, 19].forEach((semi, i) => bell(c5(semi), 0.83, 0.11, t + i * 0.105, sfxBus, 0.51, 2.72));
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
    const len = Math.floor(c.sampleRate * 1.12);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      const onset = Math.floor(c.sampleRate * (ch === 0 ? 0.014 : 0.021));
      let previous = 0;
      for (let i = onset; i < len; i++) {
        previous = previous * 0.54 + (Math.random() * 2 - 1) * 0.46;
        const position = (i - onset) / (len - onset);
        d[i] = previous * Math.min(1, position * 100) * (1 - position) ** 3.6;
      }
      const reflection = Math.floor(c.sampleRate * (ch === 0 ? 0.034 : 0.048));
      d[reflection] = d[reflection]! + 0.34;
    }
    return ir;
  }

  // Wet and dry signal share a category gain, so muting or ducking also clears its room tail.
  function createRoom(c: AudioContext, impulse: AudioBuffer, bus: GainNode): GainNode {
    const send = c.createGain();
    send.gain.value = 0.4;
    const reverb = c.createConvolver();
    reverb.buffer = impulse;
    send.connect(reverb);
    reverb.connect(bus);
    return send;
  }

  function createTexture(c: AudioContext, source: AudioNode, bus: AudioNode, type: BiquadFilterType, frequency: number, q: number): TextureLayer {
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const level = c.createGain();
    level.gain.value = 0;
    source.connect(filter);
    filter.connect(level);
    level.connect(bus);
    return { filter, level };
  }

  function closeContext() {
    stopMusic();
    const closing = ctx;
    ctx = null;
    master = sfxBus = musicBus = musicDuck = sfxReverb = musicReverb = null;
    noiseBuf = null;
    powder = packed = ice = wind = null;
    crunchLfo = null;
    crunchDepth = rumbleGain = null;
    if (closing) {
      try { void closing.close().catch(() => {}); } catch { /* The context already closed. */ }
    }
    nextNoteAt = 0;
    lastRollAt = -Infinity;
  }

  const engine: SoundEngine = {
    unlock() {
      if (disposed) return;
      if (ctx) {
        updateContext();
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
        master.gain.value = muted ? 0 : MASTER_LEVEL;
        master.connect(comp);
        sfxBus = c.createGain();
        sfxBus.gain.value = sfxVolume;
        sfxBus.connect(master);
        musicDuck = c.createGain();
        musicDuck.connect(master);
        musicBus = c.createGain();
        musicBus.gain.value = musicOn ? MUSIC_LEVEL * musicVolume : 0;
        musicBus.connect(musicDuck);
        const impulse = buildReverb(c);
        sfxReverb = createRoom(c, impulse, sfxBus);
        musicReverb = createRoom(c, impulse, musicBus);

        noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

        // Ground surfaces share a noise source and crossfade without switching filter modes.
        const rollSrc = c.createBufferSource();
        rollSrc.buffer = noiseBuf;
        rollSrc.loop = true;
        const crunch = c.createGain();
        crunch.gain.value = 0.68;
        crunchLfo = c.createOscillator();
        crunchLfo.type = 'triangle';
        crunchLfo.frequency.value = 6;
        crunchDepth = c.createGain();
        crunchDepth.gain.value = 0.4;
        crunchLfo.connect(crunchDepth);
        crunchDepth.connect(crunch.gain);
        rollSrc.connect(crunch);
        powder = createTexture(c, crunch, sfxBus, 'lowpass', 850, 0.78);
        packed = createTexture(c, crunch, sfxBus, 'bandpass', 1400, 0.83);
        ice = createTexture(c, rollSrc, sfxBus, 'bandpass', 3200, 2.1);
        const rumble = createTexture(c, rollSrc, sfxBus, 'lowpass', 185, 0.78);
        rumbleGain = rumble.level;
        rollSrc.start();
        crunchLfo.start();

        const windSrc = c.createBufferSource();
        windSrc.buffer = noiseBuf;
        windSrc.loop = true;
        wind = createTexture(c, windSrc, sfxBus, 'bandpass', 640, 0.72);
        const gust = c.createOscillator();
        const gustDepth = c.createGain();
        gust.frequency.value = 0.82;
        gustDepth.gain.value = 105;
        gust.connect(gustDepth);
        gustDepth.connect(wind.filter.frequency);
        windSrc.start(0, 1.3);
        gust.start();

        updateContext();
      } catch {
        closeContext();
      }
    },
    setMuted(m) {
      muted = m;
      setBusVolume(master, m || paused || !visible ? 0 : MASTER_LEVEL);
      updateMusic();
    },
    setMusic(on) {
      musicOn = on;
      setBusVolume(musicBus, on ? MUSIC_LEVEL * musicVolume : 0);
      updateMusic();
    },
    setMix(sfx, music) {
      sfxVolume = unit(sfx, sfxVolume);
      musicVolume = unit(music, musicVolume);
      setBusVolume(sfxBus, sfxVolume);
      setBusVolume(musicBus, musicOn ? MUSIC_LEVEL * musicVolume : 0);
      updateMusic();
    },
    setTerrain(surface) {
      nextTerrain = surface;
    },
    setVisible(value) {
      if (visible === value) return;
      visible = value;
      updateContext();
    },
    pause() {
      if (paused) return;
      paused = true;
      updateContext();
    },
    resume() {
      if (!paused) return;
      paused = false;
      updateContext();
    },
    dispose() {
      disposed = true;
      closeContext();
    },
    handle(events) {
      if (!ctx || paused || !visible) return;
      for (const e of events) {
        switch (e.type) {
          case 'start': start(); break;
          case 'pickup': pickup(e.kind); break;
          case 'kit': kitSparkle(e.piece); break;
          case 'bump': bump(e.kind, e.volumeLost); break;
          case 'step': sizeStep(e.step); break;
          case 'takeoff': takeoff(); break;
          case 'land': land(); break;
          case 'bank': bank(e.side); break;
          case 'stretch': enterStretch(e.stretch); break;
          case 'finish': flourish(); duckMusic(0.35, 4); break;
          default: break;
        }
      }
    },
    setRoll(speed, radius, surface, rolling) {
      terrain = nextTerrain ?? surface;
      nextTerrain = null;
      if (!ctx || ctx.state !== 'running' || paused || !visible || !powder || !packed || !ice || !wind || !crunchLfo || !crunchDepth || !rumbleGain) return;
      const t = ctx.currentTime;
      const moving = rolling || terrain === 'air';
      if (terrain === lastSoundedTerrain && moving === wasRolling && (t - lastRollAt < 1 / 30 || (speed === 0 && previousSpeed === 0))) return;
      lastRollAt = t;
      lastSoundedTerrain = terrain;
      wasRolling = moving;
      previousSpeed = speed;
      const pace = unit(speed / 17, 0);
      const heft = unit(radius / 1.6, 0);
      const ground = rolling && terrain !== 'air' ? pace : 0;
      powder.level.gain.setTargetAtTime(terrain === 'powder' ? 0.184 * ground : 0, t, 0.052);
      packed.level.gain.setTargetAtTime(terrain === 'packed' ? 0.14 * ground : 0, t, 0.052);
      ice.level.gain.setTargetAtTime(terrain === 'ice' ? 0.123 * ground : 0, t, 0.052);
      powder.filter.frequency.setTargetAtTime(1140 - heft * 790, t, 0.085);
      packed.filter.frequency.setTargetAtTime(1580 - heft * 730, t, 0.085);
      ice.filter.frequency.setTargetAtTime(1790 + pace * 1820, t, 0.085);
      const turns = speed / (2 * Math.PI * Math.max(radius, 0.05));
      crunchLfo.frequency.setTargetAtTime(1.2 + unit(turns / 18, 0) * 16.8, t, 0.1);
      crunchDepth.gain.setTargetAtTime(terrain === 'packed' ? 0.21 : 0.44, t, 0.1);
      rumbleGain.gain.setTargetAtTime(ground * heft * (terrain === 'ice' ? 0.04 : 0.14), t, 0.105);
      const airflow = terrain === 'air' ? pace : unit((speed - 5) / 14, 0);
      wind.level.gain.setTargetAtTime(airflow * (terrain === 'air' ? 0.16 : 0.078), t, 0.12);
      wind.filter.frequency.setTargetAtTime(510 + airflow * 1160, t, 0.16);
    },
    setIntensity(step) {
      intensity = Math.max(0, Math.min(3, step));
    },
    assembly(cue) {
      if (!ctx || paused || !visible) return;
      assemblySound(cue);
    },
    finish() {
      // The flourish played at the finish line and the assembly had its own sounds: bring the
      // music back up under the results card.
      duckMusic(1, 0);
    },
    ui(kind) {
      if (!ctx || paused || !visible) return;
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
