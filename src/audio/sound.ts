// Web Audio synthesis (§9). Every sound is generated in code: oscillators, filtered noise
// baked into an AudioBuffer at unlock. No audio files, no network. Everything is a safe
// no-op when there is no AudioContext (Node tests, SSR).

import type { RunEvent, Surface } from '../sim/types.js';

export interface SoundEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  setMusic(on: boolean): void;
  pause(): void;
  resume(): void;
  handle(events: readonly RunEvent[]): void;
  setRoll(speed: number, radius: number, surface: Surface, rolling: boolean): void;
  finish(): void;
  ui(kind: 'tap' | 'back' | 'best'): void;
}

// Pentatonic (major) semitone offsets within one octave.
export const PENTATONIC_SEMITONES: readonly number[] = [0, 2, 4, 7, 9];

/** The music loop, in semitones above C5 on the pentatonic scale; 0 = rest. 32 eighths. */
export const MELODY: readonly number[] = [
  4, 0, 7, 0, 9, 7, 4, 0, 2, 0, 4, 0, 7, 0, 0, 0,
  9, 0, 12, 0, 9, 7, 4, 0, 7, 0, 4, 2, 4, 0, 0, 0,
];
/** Bass roots, one per bar, in semitones above C3. */
export const BASS: readonly number[] = [0, 7, 9, 7];
const BASE_MIDI = 72; // C5

export function pickupFrequency(streak: number): number {
  const n = ((streak % 10) + 10) % 10;
  const octave = Math.floor(n / 5);
  const degree = n % 5;
  const semitone = PENTATONIC_SEMITONES[degree]! + 12 * octave;
  const midi = BASE_MIDI + semitone;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function ctor(): (new () => AudioContext) | null {
  const g = globalThis as { AudioContext?: new () => AudioContext; webkitAudioContext?: new () => AudioContext };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

export function createSound(): SoundEngine {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let musicBus: GainNode | null = null;
  let rollingSrc: AudioBufferSourceNode | null = null;
  let rollingFilter: BiquadFilterNode | null = null;
  let rollingGain: GainNode | null = null;
  let noiseBuf: AudioBuffer | null = null;

  let muted = false;
  let musicOn = true;
  let paused = false;
  let streak = 0;
  let lastPickup = 0;
  let musicStep = 0;
  let musicTimer: ReturnType<typeof setInterval> | null = null;

  function tone(freq: number, dur: number, type: OscillatorType, gain: number, offset = 0, bus: AudioNode | null = master, at = -1) {
    if (!ctx || !bus) return;
    const t = (at >= 0 ? at : ctx.currentTime) + offset;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(bus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  function noiseBurst(dur: number, gain: number) {
    if (!ctx || !master || !noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(Math.max(0.0001, gain), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  function bell() {
    if (!ctx) return;
    tone(2093, 0.18, 'sine', 0.12);
    tone(2637, 0.12, 'sine', 0.08, 0.02);
  }

  function windSweep() {
    if (!ctx || !master || !noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    filter.frequency.setValueAtTime(400, t);
    filter.frequency.exponentialRampToValueAtTime(2200, t + 0.45);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + 0.55);
  }

  // Music (§9): a gentle glockenspiel tune over a soft bass and a sleigh-bell shimmer, on
  // a look-ahead scheduler (setInterval only queues notes ~0.15 s ahead on the audio clock,
  // so timing never wobbles) and routed through the music bus so the Music toggle works.
  const BEAT = 60 / 100 / 2; // eighth notes at 100 BPM
  let nextNoteAt = 0;

  function stopMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  function shimmer(at: number) {
    if (!ctx || !musicBus || !noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.05, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
    src.connect(filter);
    filter.connect(g);
    g.connect(musicBus);
    src.start(at, Math.random() * 1.5);
    src.stop(at + 0.15);
  }

  function scheduleStep(step: number, at: number) {
    const note = MELODY[step % MELODY.length]!;
    if (note > 0) {
      const f = 523.25 * Math.pow(2, note / 12);
      // A glockenspiel is a bright sine with a quieter octave partial.
      tone(f, 0.5, 'sine', 0.07, 0, musicBus, at);
      tone(f * 2, 0.25, 'sine', 0.02, 0, musicBus, at);
    }
    if (step % 4 === 0) {
      const root = BASS[Math.floor(step / 8) % BASS.length]!;
      tone(130.81 * Math.pow(2, root / 12), BEAT * 3.6, 'triangle', 0.06, 0, musicBus, at);
    }
    if (step % 2 === 1) shimmer(at);
  }

  function startMusic() {
    if (musicTimer || !ctx || paused || !musicOn) return;
    nextNoteAt = ctx.currentTime + 0.1;
    musicTimer = setInterval(() => {
      if (!ctx || paused || muted) return;
      while (nextNoteAt < ctx.currentTime + 0.15) {
        scheduleStep(musicStep++, nextNoteAt);
        nextNoteAt += BEAT;
      }
    }, 25);
  }

  function flourish() {
    if (!ctx) return;
    const seq = [783.99, 987.77, 1174.66, 1318.51, 1567.98];
    seq.forEach((f, i) => tone(f, 0.22, 'sine', 0.16, i * 0.12));
  }

  const engine: SoundEngine = {
    unlock() {
      if (ctx) {
        try { ctx.resume(); } catch { /* ignore */ }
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
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 1;
        master.connect(ctx.destination);
        musicBus = ctx.createGain();
        musicBus.gain.value = musicOn ? 0.6 : 0;
        musicBus.connect(master);

        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

        rollingSrc = ctx.createBufferSource();
        rollingSrc.buffer = noiseBuf;
        rollingSrc.loop = true;
        rollingFilter = ctx.createBiquadFilter();
        rollingFilter.type = 'lowpass';
        rollingFilter.frequency.value = 800;
        rollingFilter.Q.value = 0.7;
        rollingGain = ctx.createGain();
        rollingGain.gain.value = 0;
        rollingSrc.connect(rollingFilter);
        rollingFilter.connect(rollingGain);
        rollingGain.connect(master);
        rollingSrc.start();

        if (musicOn) startMusic();
      } catch {
        // If anything fails, stay a no-op.
        ctx = null;
        master = null;
      }
    },
    setMuted(m) {
      muted = m;
      if (master && ctx) {
        try { master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.02); } catch { master.gain.value = m ? 0 : 1; }
      }
      if (m) stopMusic();
      else if (musicOn && !paused && ctx) startMusic();
    },
    setMusic(on) {
      musicOn = on;
      if (musicBus && ctx) {
        try { musicBus.gain.setTargetAtTime(on && !muted ? 0.6 : 0, ctx.currentTime, 0.05); } catch { musicBus.gain.value = on && !muted ? 0.6 : 0; }
      }
      if (on && !paused && ctx && !muted) startMusic();
      else stopMusic();
    },
    pause() {
      paused = true;
      stopMusic();
      if (ctx) { try { ctx.suspend(); } catch { /* ignore */ } }
    },
    resume() {
      paused = false;
      if (ctx) { try { ctx.resume(); } catch { /* ignore */ } }
      if (musicOn && !muted) startMusic();
    },
    handle(events) {
      if (!ctx || !master) return;
      for (const e of events) {
        switch (e.type) {
          case 'pickup': {
            const now = ctx.currentTime;
            if (now - lastPickup > 1.5) streak = 0;
            streak += 1;
            lastPickup = now;
            tone(pickupFrequency(streak), 0.12, 'sine', 0.22);
            break;
          }
          case 'kit': {
            [0, 3, 7].forEach((semi, i) => tone(659.25 * Math.pow(2, semi / 12), 0.14, 'triangle', 0.16, i * 0.05));
            break;
          }
          case 'bump': {
            noiseBurst(0.16, 0.22);
            tone(170, 0.22, 'sine', 0.2);
            break;
          }
          case 'step': {
            tone(660, 0.18, 'sine', 0.22);
            tone(990, 0.24, 'sine', 0.18, 0.07);
            break;
          }
          case 'takeoff': {
            windSweep();
            break;
          }
          case 'land': {
            tone(110, 0.16, 'sine', 0.28);
            break;
          }
          case 'bank': {
            noiseBurst(0.09, 0.12);
            break;
          }
          case 'finish': {
            flourish();
            break;
          }
          default:
            break;
        }
      }
    },
    setRoll(speed, radius, surface, rolling) {
      if (!ctx || !rollingGain || !rollingFilter) return;
      const t = ctx.currentTime;
      const audible = rolling;
      const level = audible ? Math.min(0.35, Math.max(0, speed / 12) * 0.3) : 0;
      const isIce = surface === 'ice';
      try {
        rollingGain.gain.setTargetAtTime(isIce ? level * 1.3 : level, t, 0.06);
        const freq = Math.max(180, 1100 - radius * 350);
        rollingFilter.frequency.setTargetAtTime(isIce ? Math.min(4000, freq * 2.2) : freq, t, 0.06);
        rollingFilter.type = isIce ? 'highpass' : 'lowpass';
      } catch {
        rollingGain.gain.value = level;
        rollingFilter.frequency.value = Math.max(180, 1100 - radius * 350);
      }
    },
    finish() {
      flourish();
      // music-box flourish: also a short high arpeggio
      if (!ctx) return;
      [1567.98, 1975.53, 2349.32].forEach((f, i) => tone(f, 0.28, 'sine', 0.12, i * 0.1));
    },
    ui(kind) {
      if (!ctx) return;
      if (kind === 'tap') tone(880, 0.08, 'square', 0.14);
      else if (kind === 'back') tone(440, 0.1, 'sine', 0.14);
      else tone(1318.51, 0.18, 'sine', 0.2);
    },
  };

  return engine;
}
