// The size targets of design §12, measured by bots driving the real sim on 200 courses.
// If a chunk or a constant change breaks the feel (steering stops mattering, the first
// size step drifts, the kit becomes trivial), this file says so with numbers.
import { describe, expect, it } from 'vitest';
import { generateCourse } from './course.js';
import { greedy, idle, planner, play, type BotRun } from './bots.js';
import { STEP_RADII } from './constants.js';
import { KIT_PIECES } from './types.js';

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const courses = SEEDS.map((seed) => generateCourse(seed));

const kitFound = (run: BotRun) => KIT_PIECES.filter((piece) => run.kit[piece]).length;
const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
const quantile = (values: number[], q: number) => sorted(values)[Math.floor(q * (values.length - 1))]!;
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function summary(name: string, runs: BotRun[]): string {
  const heights = runs.map((r) => r.height);
  const firsts = runs.map((r) => r.firstStep ?? Number.NaN);
  return (
    `${name.padEnd(8)} height median ${quantile(heights, 0.5).toFixed(2)} m, min ${Math.min(...heights).toFixed(2)}, ` +
    `p10 ${quantile(heights, 0.1).toFixed(2)}, max ${Math.max(...heights).toFixed(2)} | kit ${mean(runs.map(kitFound)).toFixed(2)} | ` +
    `bumps ${mean(runs.map((r) => r.bumps)).toFixed(2)} | first step ${mean(firsts).toFixed(1)} s | time ${mean(runs.map((r) => r.time)).toFixed(1)} s`
  );
}

const report: string[] = [];

describe('size targets (§12), 200 courses', () => {
  const idleRuns = courses.map((course) => play(course, idle));

  it('idle: a kid who never steers still builds a real snowman, and bumps the first log row', () => {
    report.push(summary('idle', idleRuns));
    const heights = idleRuns.map((r) => r.height);
    for (const run of idleRuns) {
      expect(run.finished).toBe(true);
      // The pace rose ~20 % on 2026-11-23 (owner playtest), so the §12 windows of 60–100 s
      // and 10–16 s scale by the same factor. Sizes are per metre, so they do not move.
      expect(run.time).toBeGreaterThanOrEqual(50);
      expect(run.time).toBeLessThanOrEqual(85);
      expect(run.bumps).toBeGreaterThanOrEqual(1);
      expect(run.firstStep).not.toBeNull();
      expect(run.firstStep!).toBeGreaterThanOrEqual(8);
      expect(run.firstStep!).toBeLessThanOrEqual(13.5);
    }
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(1.8);
    expect(quantile(heights, 0.5)).toBeGreaterThanOrEqual(1.9);
    expect(quantile(heights, 0.5)).toBeLessThanOrEqual(2.8);
    expect(mean(idleRuns.map(kitFound))).toBeLessThanOrEqual(2);
  });

  const greedyRuns = courses.map((course) => play(course, greedy()));

  it('greedy: reading the slope builds a much bigger snowman and finds most of the kit', () => {
    report.push(summary('greedy', greedyRuns));
    const heights = greedyRuns.map((r) => r.height);
    expect(quantile(heights, 0.5)).toBeGreaterThanOrEqual(5);
    expect(quantile(heights, 0.1)).toBeGreaterThanOrEqual(4);
    expect(quantile(greedyRuns.map(kitFound), 0.5)).toBeGreaterThanOrEqual(4);
    // Steering matters on every course, not just on average.
    greedyRuns.forEach((run, i) => expect(run.height).toBeGreaterThan(idleRuns[i]!.height + 2));
  });

  const plannerRuns = courses.map((course) => play(course, planner()));

  it('planner: an expert playing for size has headroom past 8 m and reaches Giant', () => {
    report.push(summary('planner', plannerRuns));
    const heights = plannerRuns.map((r) => r.height);
    expect(quantile(heights, 0.5)).toBeGreaterThanOrEqual(8);
    const giants = plannerRuns.filter((r) => r.radius >= STEP_RADII[2]).length;
    expect(giants / plannerRuns.length).toBeGreaterThanOrEqual(0.9);
    // Playing for size alone beats hunting the kit, on size: the §7b trade-off is real.
    expect(quantile(heights, 0.5)).toBeGreaterThanOrEqual(quantile(greedyRuns.map((r) => r.height), 0.5));
  });

  it('gentle idle reaches the meadow in time and still builds a real snowman', () => {
    const gentleRuns = courses.map((course) => play(course, idle, true));
    report.push(summary('gentle', gentleRuns));
    for (const run of gentleRuns) {
      expect(run.finished).toBe(true);
      expect(run.time).toBeLessThanOrEqual(120);
      expect(run.height).toBeGreaterThanOrEqual(1.8);
    }
    console.log(report.join('\n'));
  });
});
