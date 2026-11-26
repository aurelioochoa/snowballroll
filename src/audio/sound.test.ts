import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PENTATONIC_SEMITONES, createSound, pickupFrequency } from './sound.js';
import { BASS, MELODY } from './sound.js';

describe('pickupFrequency', () => {
  it('rises with streak within an octave', () => {
    for (let i = 0; i < 8; i++) {
      expect(pickupFrequency(i + 1)).toBeGreaterThan(pickupFrequency(i));
    }
  });

  it('stays pentatonic (finite positive)', () => {
    for (let i = 0; i < 20; i++) {
      const f = pickupFrequency(i);
      expect(Number.isFinite(f)).toBe(true);
      expect(f).toBeGreaterThan(0);
    }
  });

  it('wraps after two octaves (period 10)', () => {
    for (let i = 0; i < 10; i++) {
      expect(pickupFrequency(i + 10)).toBe(pickupFrequency(i));
    }
  });

  it('handles negative streaks', () => {
    expect(Number.isFinite(pickupFrequency(-1))).toBe(true);
  });
});

describe('sound engine (no AudioContext)', () => {
  it('createSound() is safe', () => {
    expect(() => createSound()).not.toThrow();
  });

  it('every method is a safe no-op', () => {
    const s = createSound();
    const events = [
      { type: 'start' as const },
      { type: 'pickup' as const, thingId: 1, kind: 'pinecone' as const },
      { type: 'kit' as const, thingId: 2, piece: 'carrot' as const },
      { type: 'bump' as const, thingId: 3, kind: 'log' as const, volumeLost: 0.1 },
      { type: 'bank' as const, side: -1 as const },
      { type: 'step' as const, step: 1 as const },
      { type: 'takeoff' as const },
      { type: 'land' as const },
      { type: 'stretch' as const, stretch: 'wood' as const },
      { type: 'finish' as const },
      { type: 'stopped' as const },
    ];
    expect(() => s.unlock()).not.toThrow();
    expect(() => s.setMuted(true)).not.toThrow();
    expect(() => s.setMuted(false)).not.toThrow();
    expect(() => s.setMusic(true)).not.toThrow();
    expect(() => s.setMusic(false)).not.toThrow();
    expect(() => s.setMix(0.2, 0.8)).not.toThrow();
    expect(() => s.setTerrain('air')).not.toThrow();
    expect(() => s.setVisible(false)).not.toThrow();
    expect(() => s.setVisible(true)).not.toThrow();
    expect(() => s.pause()).not.toThrow();
    expect(() => s.resume()).not.toThrow();
    expect(() => s.handle(events as any)).not.toThrow();
    expect(() => s.setRoll(5, 0.5, 'powder', true)).not.toThrow();
    expect(() => s.setRoll(0, 0.1, 'ice', false)).not.toThrow();
    expect(() => s.finish()).not.toThrow();
    expect(() => s.setIntensity(3)).not.toThrow();
    for (const cue of ['body', 'head', 'face', 'carrot', 'sticks', 'scarf', 'hat', 'done'] as const) {
      expect(() => s.assembly(cue)).not.toThrow();
    }
    expect(() => s.ui('start')).not.toThrow();
    expect(() => s.ui('tap')).not.toThrow();
    expect(() => s.ui('back')).not.toThrow();
    expect(() => s.ui('best')).not.toThrow();
    expect(() => s.dispose()).not.toThrow();
  });

  it('handle accepts readonly events', () => {
    const s = createSound();
    const events: readonly { type: 'finish' }[] = [{ type: 'finish' }];
    expect(() => s.handle(events as any)).not.toThrow();
  });
});

class AudioParameter {
  value = 1;
  targets: number[] = [];

  setValueAtTime(value: number) { this.value = value; }
  setTargetAtTime(value: number) { this.targets.push(value); }
  exponentialRampToValueAtTime(value: number) { this.value = value; }
  cancelScheduledValues() {}
}

class AudioGraphNode {
  gain = new AudioParameter();
  frequency = new AudioParameter();
  detune = new AudioParameter();
  Q = new AudioParameter();
  pan = new AudioParameter();
  threshold = new AudioParameter();
  ratio = new AudioParameter();
  attack = new AudioParameter();
  release = new AudioParameter();
  outputs: (AudioGraphNode | AudioParameter)[] = [];

  start() {}
  stop() {}
  connect(target: AudioGraphNode | AudioParameter) { this.outputs.push(target); }
}

const contexts: AudioGraphContext[] = [];

class AudioGraphContext {
  sampleRate = 1000;
  currentTime = 0;
  state: AudioContextState = 'running';
  destination = new AudioGraphNode();
  filters: AudioGraphNode[] = [];
  rooms: AudioGraphNode[] = [];
  panners: AudioGraphNode[] = [];

  constructor() { contexts.push(this); }

  createGain() { return new AudioGraphNode(); }
  createOscillator() { return new AudioGraphNode(); }
  createBufferSource() { return new AudioGraphNode(); }
  createDynamicsCompressor() { return new AudioGraphNode(); }
  createBiquadFilter() { return this.addTo(this.filters); }
  createConvolver() { return this.addTo(this.rooms); }
  createStereoPanner() { return this.addTo(this.panners); }

  createBuffer(channels: number, length: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: (channel: number) => data[channel]! };
  }

  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; }
  async close() { this.state = 'closed'; }

  private addTo(nodes: AudioGraphNode[]) {
    const node = new AudioGraphNode();
    nodes.push(node);
    return node;
  }
}

const nodeOutput = (node: AudioGraphNode) => node.outputs[0] as AudioGraphNode;

describe('audio graph', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', AudioGraphContext);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    contexts.length = 0;
  });

  it('mixes dry and wet music independently from sound effects before and after unlock', () => {
    const sound = createSound();
    sound.setMix(0.3, 0.7);
    sound.unlock();
    const [effectsRoom, musicRoom] = contexts[0]!.rooms;
    const effects = nodeOutput(effectsRoom!).gain;
    const music = nodeOutput(musicRoom!).gain;
    expect(effects.value).toBeCloseTo(0.3);
    expect(music.value).toBeCloseTo(0.294);
    expect(vi.getTimerCount()).toBe(1);

    sound.setMix(1.3, -1);
    expect(effects.targets.at(-1)).toBe(1);
    expect(music.targets.at(-1)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    sound.setMusic(false);
    sound.setMix(Number.NaN, 0.4);
    expect(effects.targets.at(-1)).toBe(1);
    expect(music.targets.at(-1)).toBe(0);
    sound.setMusic(true);
    expect(music.targets.at(-1)).toBeCloseTo(0.168);
    expect(vi.getTimerCount()).toBe(1);
    sound.setMuted(true);
    expect(vi.getTimerCount()).toBe(0);
    sound.dispose();
  });

  it('crossfades the ground layers, gives airtime its own wind and pans bank cues', () => {
    const sound = createSound();
    sound.unlock();
    const context = contexts[0]!;
    const [powder, packed, ice, rumble, wind] = context.filters.map((filter) => nodeOutput(filter).gain);

    sound.setRoll(13, 0.7, 'powder', true);
    expect(powder!.targets.at(-1)).toBeGreaterThan(0);
    expect(ice!.targets.at(-1)).toBe(0);
    const windBeforeJump = wind!.targets.at(-1)!;
    sound.setRoll(13, 0.7, 'powder', true);
    expect(powder!.targets).toHaveLength(1);

    sound.setRoll(13, 0.7, 'ice', true);
    expect(powder!.targets.at(-1)).toBe(0);
    expect(ice!.targets.at(-1)).toBeGreaterThan(0);
    sound.setTerrain('air');
    sound.setRoll(13, 0.7, 'ice', false);
    for (const ground of [powder!, packed!, ice!, rumble!]) expect(ground.targets.at(-1)).toBe(0);
    expect(wind!.targets.at(-1)).toBeGreaterThan(windBeforeJump);

    sound.handle([{ type: 'bank', side: -1 }, { type: 'bank', side: 1 }]);
    expect(context.panners.map((node) => node.pan.value)).toEqual([-0.62, 0.62]);
    sound.dispose();
  });

  it('suspends for a hidden page or a pause and clears the transport on dispose', async () => {
    const sound = createSound();
    sound.unlock();
    const context = contexts[0]!;
    expect(context.state).toBe('running');
    sound.pause();
    expect(context.state).toBe('suspended');
    sound.setVisible(false);
    sound.resume();
    expect(context.state).toBe('suspended');
    expect(vi.getTimerCount()).toBe(0);
    sound.setVisible(true);
    await Promise.resolve();
    expect(context.state).toBe('running');
    expect(vi.getTimerCount()).toBe(1);
    sound.dispose();
    expect(context.state).toBe('closed');
    expect(vi.getTimerCount()).toBe(0);
    sound.unlock();
    expect(contexts).toHaveLength(1);
  });
});

describe('pure helpers', () => {
  it('pentatonic semitones has 5 entries', () => {
    expect(PENTATONIC_SEMITONES.length).toBe(5);
  });
});

describe('music', () => {
  it('stays on the pentatonic scale, so it never clashes with the pickup notes', () => {
    for (const note of MELODY) {
      if (note === null) continue;
      expect(PENTATONIC_SEMITONES).toContain(((note % 12) + 12) % 12);
    }
    for (const root of BASS) expect(PENTATONIC_SEMITONES).toContain(((root % 12) + 12) % 12);
    expect(MELODY.length % 8).toBe(0);
  });
});
