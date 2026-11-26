// The save (§12): one versioned key, `snowballroll:save`, read field by field so that
// anything broken falls back on its own and a valid `best` survives whenever it can be read.
// Storage can be missing or throw (a sandboxed frame, a full quota): the game then plays on
// without remembering. A save from a newer version keeps its unknown fields on write.

import { HAT_STYLES, KIT_PIECES, type HatStyle, type KitSet, type SnowmanRecord } from '../sim/types.js';
import { MEADOW_SIZE } from '../sim/constants.js';
import { isDailyDay, shiftDay } from '../day.js';

export type EffectsLevel = 'auto' | 'low' | 'high';

export interface DailyRecord {
  heightCm: number;
  kitMask: number;
  attempts: number;
  badge: boolean;
}

export const SAVE_KEY = 'snowballroll:save';

export interface Save {
  v: 1;
  best: SnowmanRecord | null;
  meadow: SnowmanRecord[];
  hatsFound: HatStyle[];
  muted: boolean;
  music: boolean;
  reducedMotion: boolean | null;
  gentle: boolean;
  effects?: EffectsLevel;
  sfxLevel?: number;
  musicLevel?: number;
  daily?: Record<string, DailyRecord>;
  /** Unknown fields read from a newer save, preserved on write. */
  extras?: Record<string, unknown>;
}

export function defaultSave(): Save {
  return {
    v: 1,
    best: null,
    meadow: [],
    hatsFound: [],
    muted: false,
    music: true,
    reducedMotion: null,
    gentle: false,
  };
}

const hatSet = new Set<string>(HAT_STYLES);

function isHat(value: unknown): value is HatStyle {
  return typeof value === 'string' && hatSet.has(value);
}

function isSnowmanRecord(value: unknown): value is SnowmanRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  if (typeof r.height !== 'number' || !Number.isFinite(r.height) || r.height < 0) return false;
  if (typeof r.kit !== 'number' || !Number.isFinite(r.kit) || r.kit < 0) return false;
  if (r.hat !== null && !isHat(r.hat)) return false;
  return true;
}

function resolveStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function rescueBest(raw: string): SnowmanRecord | null {
  const match = /"best"\s*:\s*(null|\{[^{}]*\})/.exec(raw);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]!);
    return isSnowmanRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const KNOWN_FIELDS = new Set([
  'v', 'best', 'meadow', 'hatsFound', 'muted', 'music', 'reducedMotion', 'gentle',
  'effects', 'sfxLevel', 'musicLevel', 'daily',
]);
const DAILY_HISTORY_LIMIT = 62;

function isLevel(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1;
}

function isDailyRecord(value: unknown): value is DailyRecord {
  if (typeof value !== 'object' || value === null) return false;
  const { heightCm, kitMask, attempts, badge } = value as DailyRecord;
  return Number.isSafeInteger(heightCm) && heightCm >= 0 && heightCm <= 10_000
    && Number.isSafeInteger(kitMask) && kitMask >= 0 && kitMask <= 31
    && Number.isSafeInteger(attempts) && attempts > 0 && typeof badge === 'boolean';
}

function dailyHistory(records: Record<string, unknown>): Record<string, DailyRecord> {
  return Object.fromEntries(Object.entries(records)
    .filter((entry): entry is [string, DailyRecord] => isDailyDay(entry[0]) && isDailyRecord(entry[1]))
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .slice(-DAILY_HISTORY_LIMIT));
}

function parseRaw(raw: string | null): Save {
  const save = defaultSave();
  if (!raw) return save;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    const rescued = rescueBest(raw);
    if (rescued) save.best = rescued;
    return save;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return save;
  const record = data as Record<string, unknown>;

  if (record.best === null) save.best = null;
  else if (isSnowmanRecord(record.best)) save.best = record.best;

  if (Array.isArray(record.meadow)) {
    const valid = (record.meadow as unknown[]).filter(isSnowmanRecord) as SnowmanRecord[];
    save.meadow = valid.slice(-MEADOW_SIZE);
  }

  if (Array.isArray(record.hatsFound)) {
    const valid = (record.hatsFound as unknown[]).filter(isHat) as HatStyle[];
    save.hatsFound = [...new Set(valid)];
  }

  if (typeof record.muted === 'boolean') save.muted = record.muted;
  if (typeof record.music === 'boolean') save.music = record.music;
  if (record.reducedMotion === null) save.reducedMotion = null;
  else if (typeof record.reducedMotion === 'boolean') save.reducedMotion = record.reducedMotion;
  if (typeof record.gentle === 'boolean') save.gentle = record.gentle;
  if (record.effects === 'auto' || record.effects === 'low' || record.effects === 'high') save.effects = record.effects;
  if (isLevel(record.sfxLevel)) save.sfxLevel = record.sfxLevel;
  if (isLevel(record.musicLevel)) save.musicLevel = record.musicLevel;
  if (typeof record.daily === 'object' && record.daily !== null && !Array.isArray(record.daily)) {
    save.daily = dailyHistory(record.daily as Record<string, unknown>);
  }

  const extras: Record<string, unknown> = {};
  let hasExtras = false;
  for (const [key, value] of Object.entries(record)) {
    if (!KNOWN_FIELDS.has(key)) {
      extras[key] = value;
      hasExtras = true;
    }
  }
  if (hasExtras) save.extras = extras;

  return save;
}

export function loadSave(storage?: Storage | null): Save {
  const store = resolveStorage(storage);
  let raw: string | null = null;
  try {
    raw = store?.getItem(SAVE_KEY) ?? null;
  } catch {
    raw = null;
  }
  return parseRaw(raw);
}

export function writeSave(save: Save, storage?: Storage | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    const obj: Record<string, unknown> = { ...save };
    if (save.extras) Object.assign(obj, save.extras);
    delete obj.extras;
    obj.v = 1;
    store.setItem(SAVE_KEY, JSON.stringify(obj));
  } catch {
    // never throws
  }
}

export function recordSnowman(save: Save, record: SnowmanRecord): { save: Save; newBest: boolean } {
  const newBest = save.best === null || record.height > save.best.height;
  const hat = record.hat;
  const hatsFound =
    hat !== null && !save.hatsFound.includes(hat)
      ? [...save.hatsFound, hat]
      : [...save.hatsFound];
  const next: Save = {
    ...save,
    best: newBest ? record : save.best,
    meadow: [...save.meadow, record].slice(-MEADOW_SIZE),
    hatsFound,
  };
  return { save: next, newBest };
}

export function recordDaily(save: Save, day: string, heightCm: number, kitMask: number, badge: boolean): Save {
  const previous = save.daily?.[day];
  const best = !previous || heightCm > previous.heightCm ? { heightCm, kitMask } : previous;
  const record = { ...best, attempts: (previous?.attempts ?? 0) + 1, badge: !!previous?.badge || badge };
  return { ...save, daily: dailyHistory({ ...save.daily, [day]: record }) };
}

export function dailyStreak(save: Save, today: string): number {
  let day = save.daily?.[today] ? today : shiftDay(today, -1);
  let streak = 0;
  while (save.daily?.[day]) {
    streak++;
    day = shiftDay(day, -1);
  }
  return streak;
}

export function kitToBits(kit: KitSet): number {
  let bits = 0;
  for (let i = 0; i < KIT_PIECES.length; i++) {
    const piece = KIT_PIECES[i]!;
    if (kit[piece]) bits |= 1 << i;
  }
  return bits;
}

export function bitsToKit(bits: number): KitSet {
  const kit = {} as KitSet;
  for (let i = 0; i < KIT_PIECES.length; i++) {
    kit[KIT_PIECES[i]!] = !!(bits & (1 << i));
  }
  return kit;
}
