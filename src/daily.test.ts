import { describe, expect, it } from 'vitest';
import { earnedDailyBadge, getDailyChallenge, MAX_DAILY_TICKS, replayDaily, type DailyInputSpan } from './daily.js';
import { shiftDay, utcDay } from './day.js';
import { kitToBits } from './save/save.js';
import { generateCourse } from './sim/course.js';
import { createRun, resultOf, startRun, stepRun } from './sim/run.js';

const DAY = '2026-11-26';

function finishSampleRun(): { trace: DailyInputSpan[]; expected: ReturnType<typeof resultOf> } {
  const challenge = getDailyChallenge(DAY);
  const run = createRun(generateCourse(challenge.seed), { gentle: false });
  const spans: [number, number][] = [[110, -72], [127, 61], [0, 0]];
  startRun(run);
  for (const [ticks, steer] of spans.slice(0, 2)) {
    for (let i = 0; i < ticks; i++) stepRun(run, { steer: steer / 100 });
  }
  while (run.phase !== 'done' && spans[2]![0] < MAX_DAILY_TICKS) {
    stepRun(run, { steer: 0 });
    spans[2]![0]++;
  }
  expect(run.phase).toBe('done');
  return { trace: spans, expected: resultOf(run) };
}

describe('daily mountain', () => {
  it('uses the UTC date, rotates each day, and rejects rolled-over calendar dates', () => {
    expect(utcDay(new Date('2026-11-25T20:00:00-05:00'))).toBe(DAY);
    const today = getDailyChallenge(DAY);
    const tomorrow = getDailyChallenge(shiftDay(DAY, 1));
    expect(today).toEqual(getDailyChallenge(DAY));
    expect(today.seed).not.toBe(tomorrow.seed);
    expect(today.palette).not.toBe(tomorrow.palette);
    expect(today.goal).not.toEqual(tomorrow.goal);
    expect(() => getDailyChallenge('2026-02-29')).toThrow(RangeError);
  });

  it('requires the actual height and kit thresholds for a daily badge', () => {
    const challenge = { ...getDailyChallenge(DAY), goal: { heightCm: 500, kitCount: 3 } };
    expect(earnedDailyBadge(challenge, 499, 31)).toBe(false);
    expect(earnedDailyBadge(challenge, 900, 3)).toBe(false);
    expect(earnedDailyBadge(challenge, 500, 13)).toBe(true);
  });

  it('replays a complete steering trace to the exact displayed result', () => {
    const { trace, expected } = finishSampleRun();
    expect(replayDaily(DAY, trace)).toEqual({
      heightCm: Math.round(expected.height * 100),
      kitMask: kitToBits(expected.kit),
      hatStyle: expected.hatStyle,
      ticks: trace.reduce((sum, [ticks]) => sum + ticks, 0),
    });
    expect(replayDaily(DAY, trace.slice(0, 2))).toBeNull();
    expect(replayDaily(DAY, [...trace, [1, 0]])).toBeNull();
  });

  it('rejects invalid, fractional and unbounded inputs before simulation', () => {
    expect(replayDaily(DAY, [])).toBeNull();
    expect(replayDaily(DAY, [[1, 101]])).toBeNull();
    expect(replayDaily(DAY, [[1, 0.1]])).toBeNull();
    expect(replayDaily(DAY, [[-1, 0]])).toBeNull();
    expect(replayDaily(DAY, [[MAX_DAILY_TICKS + 1, 0]])).toBeNull();
    expect(replayDaily('2026-13-01', [[1, 0]])).toBeNull();
  });
});
