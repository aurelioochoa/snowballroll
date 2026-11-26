import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEADOW_SIZE } from '../sim/constants.js';
import type { HatStyle, KitSet, SnowmanRecord } from '../sim/types.js';
import { KIT_PIECES } from '../sim/types.js';
import {
  SAVE_KEY,
  bitsToKit,
  dailyStreak,
  defaultSave,
  kitToBits,
  loadSave,
  recordDaily,
  recordSnowman,
  writeSave,
  type Save,
} from './save.js';

function makeStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(i: number) {
      return [...store.keys()][i] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  } as Storage;
}

function rec(height: number, kit = 0, hat: HatStyle | null = null): SnowmanRecord {
  return { height, kit, hat };
}

describe('save defaults', () => {
  it('defaultSave has the expected shape', () => {
    expect(defaultSave()).toEqual({
      v: 1,
      best: null,
      meadow: [],
      hatsFound: [],
      muted: false,
      music: true,
      reducedMotion: null,
      gentle: false,
    });
  });
});

describe('daily history and presentation settings', () => {
  it('keeps the highest result and an earned badge across subsequent attempts', () => {
    const first = recordDaily(defaultSave(), '2026-11-25', 490, 7, false);
    const second = recordDaily(first, '2026-11-26', 530, 3, false);
    const third = recordDaily(second, '2026-11-26', 520, 31, true);
    expect(third.daily?.['2026-11-26']).toEqual({ heightCm: 530, kitMask: 3, badge: true, attempts: 2 });
    expect(dailyStreak(third, '2026-11-26')).toBe(2);
    expect(dailyStreak(third, '2026-11-27')).toBe(2);
    expect(dailyStreak(third, '2026-11-28')).toBe(0);
  });

  it('persists settings and daily records when a snowman is added', () => {
    const storage = makeStorage();
    const previous: Save = { ...defaultSave(), effects: 'low', sfxLevel: 0, musicLevel: 0.7 };
    const withDaily = recordDaily(previous, '2026-11-26', 370, 0, false);
    const { save } = recordSnowman(withDaily, rec(3.7));
    writeSave(save, storage);
    expect(loadSave(storage)).toMatchObject({ effects: 'low', sfxLevel: 0, musicLevel: 0.7, daily: withDaily.daily });
  });
});

describe('save round trip', () => {
  it('writes only SAVE_KEY and round-trips', () => {
    const storage = makeStorage();
    const save: Save = {
      v: 1,
      best: rec(3.5, 7, 'bobble'),
      meadow: [rec(2), rec(3.5, 7, 'bobble')],
      hatsFound: ['bobble', 'tophat'],
      muted: true,
      music: false,
      reducedMotion: true,
      gentle: true,
    };
    writeSave(save, storage);
    // only SAVE_KEY written
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) keys.push(storage.key(i)!);
    expect(keys).toEqual([SAVE_KEY]);
    const loaded = loadSave(storage);
    expect(loaded.best).toEqual(save.best);
    expect(loaded.meadow).toEqual(save.meadow);
    expect(loaded.hatsFound).toEqual(save.hatsFound);
    expect(loaded.muted).toBe(true);
    expect(loaded.music).toBe(false);
    expect(loaded.reducedMotion).toBe(true);
    expect(loaded.gentle).toBe(true);
  });

  it('preserves unknown future fields on write', () => {
    const storage = makeStorage();
    storage.setItem(
      SAVE_KEY,
      JSON.stringify({ v: 1, best: null, meadow: [], hatsFound: [], muted: false, music: true, reducedMotion: null, gentle: false, futureField: 42, nested: { a: 1 } }),
    );
    const loaded = loadSave(storage);
    const out = makeStorage();
    writeSave(loaded, out);
    const parsed = JSON.parse(out.getItem(SAVE_KEY)!);
    expect(parsed.futureField).toBe(42);
    expect(parsed.nested).toEqual({ a: 1 });
  });
});

describe('save defaults & fallback', () => {
  it('missing storage returns defaults', () => {
    expect(loadSave(null)).toEqual(defaultSave());
  });

  it('missing key returns defaults', () => {
    const storage = makeStorage();
    expect(loadSave(storage)).toEqual(defaultSave());
  });

  it('corrupt JSON falls back to defaults but rescues best', () => {
    const storage = makeStorage();
    storage.setItem(SAVE_KEY, '{not json');
    expect(loadSave(storage)).toEqual(defaultSave());
    // rescue best
    storage.setItem(SAVE_KEY, '{"v":1,"best":{"height":3.25,"kit":5,"hat":"tophat"}, BROKEN');
    const loaded = loadSave(storage);
    expect(loaded.best).toEqual({ height: 3.25, kit: 5, hat: 'tophat' });
    expect(loaded.meadow).toEqual([]);
  });

  it('bad fields fall back individually, keeping a valid best', () => {
    const storage = makeStorage();
    storage.setItem(
      SAVE_KEY,
      JSON.stringify({
        v: 1,
        best: { height: 4, kit: 3, hat: 'bobble' },
        meadow: 'nope',
        hatsFound: ['nope', 'bobble'],
        muted: 'yes',
        music: 1,
        reducedMotion: 'maybe',
        gentle: null,
      }),
    );
    const loaded = loadSave(storage);
    expect(loaded.best).toEqual({ height: 4, kit: 3, hat: 'bobble' });
    expect(loaded.meadow).toEqual([]);
    expect(loaded.hatsFound).toEqual(['bobble']);
    expect(loaded.muted).toBe(false);
    expect(loaded.music).toBe(true);
    expect(loaded.reducedMotion).toBeNull();
    expect(loaded.gentle).toBe(false);
  });

  it('throwing storage is tolerated on load and write', () => {
    const throwing: Storage = {
      getItem() {
        throw new Error('boom');
      },
      setItem() {
        throw new Error('boom');
      },
      length: 0,
      clear() {},
      key() {
        return null;
      },
      removeItem() {},
    } as Storage;
    expect(() => loadSave(throwing)).not.toThrow();
    expect(loadSave(throwing)).toEqual(defaultSave());
    const save = defaultSave();
    expect(() => writeSave(save, throwing)).not.toThrow();
  });

  it('missing localStorage global is tolerated', () => {
    const orig = (globalThis as { localStorage?: Storage }).localStorage;
    delete (globalThis as { localStorage?: Storage }).localStorage;
    try {
      expect(() => loadSave()).not.toThrow();
      expect(loadSave()).toEqual(defaultSave());
      expect(() => writeSave(defaultSave())).not.toThrow();
    } finally {
      if (orig) (globalThis as { localStorage?: Storage }).localStorage = orig;
    }
  });
});

describe('recordSnowman', () => {
  it('appends to meadow and drops oldest beyond MEADOW_SIZE', () => {
    let save = defaultSave();
    for (let i = 0; i < MEADOW_SIZE + 2; i++) {
      const r = recordSnowman(save, rec(i + 1));
      save = r.save;
    }
    expect(save.meadow.length).toBe(MEADOW_SIZE);
    expect(save.meadow[0]!.height).toBe(3); // oldest kept is 3rd (1-indexed heights 1..8 -> keep last 6: 3..8)
    expect(save.meadow[save.meadow.length - 1]!.height).toBe(MEADOW_SIZE + 2);
  });

  it('newBest only when strictly taller', () => {
    let save = defaultSave();
    expect(recordSnowman(save, rec(5)).newBest).toBe(true);
    save = recordSnowman(save, rec(5)).save;
    expect(recordSnowman(save, rec(5)).newBest).toBe(false);
    expect(recordSnowman(save, rec(4)).newBest).toBe(false);
    expect(recordSnowman(save, rec(6)).newBest).toBe(true);
  });

  it('updates best when taller', () => {
    let save = defaultSave();
    save = recordSnowman(save, rec(5)).save;
    save = recordSnowman(save, rec(3)).save;
    expect(save.best?.height).toBe(5);
    save = recordSnowman(save, rec(7)).save;
    expect(save.best?.height).toBe(7);
  });

  it('adds hat to hatsFound (deduped)', () => {
    let save = defaultSave();
    save = recordSnowman(save, rec(2, 0, 'bobble')).save;
    save = recordSnowman(save, rec(3, 0, 'bobble')).save;
    save = recordSnowman(save, rec(4, 0, 'tophat')).save;
    expect(save.hatsFound).toEqual(['bobble', 'tophat']);
  });

  it('is pure: does not mutate input', () => {
    const save = defaultSave();
    const before = JSON.stringify(save);
    recordSnowman(save, rec(5));
    expect(JSON.stringify(save)).toBe(before);
  });

  it('preserves extras', () => {
    const save = { ...defaultSave(), extras: { foo: 1 } };
    const r = recordSnowman(save, rec(2));
    expect(r.save.extras).toEqual({ foo: 1 });
  });
});

describe('kit bits', () => {
  it('round trips every combination', () => {
    for (let bits = 0; bits < 1 << KIT_PIECES.length; bits++) {
      const kit = bitsToKit(bits);
      expect(kitToBits(kit)).toBe(bits);
    }
  });

  it('bitsToKit sets the right pieces', () => {
    const kit: KitSet = bitsToKit(0b10101);
    expect(kit.carrot).toBe(true);
    expect(kit.sticks).toBe(false);
    expect(kit.scarf).toBe(true);
    expect(kit.hat).toBe(false);
    expect(kit.buttons).toBe(true);
  });
});
