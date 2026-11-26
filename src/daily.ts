import { kitToBits } from './save/save.js';
import { DAY_MS, isDailyDay } from './day.js';
import { STEP } from './sim/constants.js';
import { generateCourse } from './sim/course.js';
import { createRun, resultOf, startRun, stepRun } from './sim/run.js';
import type { HatStyle } from './sim/types.js';

export type Daylight = 'alpine' | 'rose' | 'moon';
export type DailyInputSpan = readonly [ticks: number, steer: number];

export interface DailyChallenge {
  day: string;
  seed: number;
  palette: Daylight;
  goal: { heightCm: number; kitCount: number };
}

export interface DailyResult {
  heightCm: number;
  kitMask: number;
  hatStyle: HatStyle | null;
  ticks: number;
}

export interface DailyLeaderboardEntry {
  name: string;
  heightCm: number;
  kitMask: number;
}

export interface DailyHost {
  getDay(): Promise<string>;
  getLeaderboard(day: string): Promise<DailyLeaderboardEntry[]>;
  submit(day: string, inputs: readonly DailyInputSpan[]): Promise<{ rank: number | null; entries: DailyLeaderboardEntry[] }>;
  share(text: string): Promise<void>;
}

export const MAX_DAILY_TICKS = 60 * 150;
export { isDailyDay, utcDay } from './day.js';
const PALETTES: readonly Daylight[] = ['alpine', 'rose', 'moon'];
const GOALS: readonly DailyChallenge['goal'][] = [
  { heightCm: 500, kitCount: 0 },
  { heightCm: 0, kitCount: 4 },
  { heightCm: 420, kitCount: 3 },
];

export function getDailyChallenge(day: string): DailyChallenge {
  if (!isDailyDay(day)) throw new RangeError('Daily challenge requires a valid UTC date');
  const dayNumber = Date.parse(`${day}T00:00:00Z`) / DAY_MS;
  const seed = (Math.imul(dayNumber, 0x9e3779b1) >>> 0) || 1;
  return {
    day,
    seed,
    palette: PALETTES[(dayNumber % PALETTES.length + PALETTES.length) % PALETTES.length]!,
    goal: { ...GOALS[(dayNumber % GOALS.length + GOALS.length) % GOALS.length]! },
  };
}

export function countKit(mask: number): number {
  let count = 0;
  for (let bit = 1; bit <= 16; bit <<= 1) if (mask & bit) count++;
  return count;
}

export function earnedDailyBadge(challenge: DailyChallenge, heightCm: number, kitMask: number): boolean {
  return heightCm >= challenge.goal.heightCm && countKit(kitMask) >= challenge.goal.kitCount;
}

export function replayDaily(day: string, inputs: readonly DailyInputSpan[]): DailyResult | null {
  if (!isDailyDay(day) || !Array.isArray(inputs) || inputs.length === 0 || inputs.length > MAX_DAILY_TICKS) return null;
  let ticks = 0;
  for (const span of inputs) {
    if (!Array.isArray(span) || span.length !== 2) return null;
    const [duration, steer] = span;
    if (!Number.isInteger(duration) || duration < 1 || !Number.isInteger(steer) || Math.abs(steer) > 100) return null;
    ticks += duration;
    if (ticks > MAX_DAILY_TICKS) return null;
  }

  const run = createRun(generateCourse(getDailyChallenge(day).seed), { gentle: false });
  startRun(run);
  const input = { steer: 0 };
  for (const [duration, steer] of inputs) {
    input.steer = steer / 100;
    for (let tick = 0; tick < duration; tick++) {
      if (run.phase === 'done') return null;
      stepRun(run, input, STEP);
    }
  }
  if (run.phase !== 'done') return null;

  const result = resultOf(run);
  return { heightCm: Math.round(result.height * 100), kitMask: kitToBits(result.kit), hatStyle: result.hatStyle, ticks };
}
