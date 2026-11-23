// Test players (design §12): they drive the REAL sim through stepRun with { steer } only,
// and exist to prove the size targets — that steering matters and the targets have headroom.
//
//   idle     never steers: the kid who only presses once to start.
//   greedy   looks ~1.5 s ahead and heads for the best lane it can reach.
//   planner  the same search with a longer look-ahead and finer lanes, playing for size
//            alone: an expert, to prove the targets have headroom.

import { HALF_WIDTH, STEP } from './constants.js';
import { firstThingAt, surfaceAt } from './course-query.js';
import { lateralSpeed } from './ball.js';
import { createRun, resultOf, startRun, stepRun } from './run.js';
import { canScoop, THINGS } from './things.js';
import type { Course, RunResult, RunState } from './types.js';

export type Policy = (run: RunState) => number;

export const idle: Policy = () => 0;

interface Look {
  horizon: number;
  laneStep: number;
  /** Re-plan every this many sim steps; steer toward the chosen lane in between. */
  every: number;
  /** Worth of a kit piece; the planner plays for size alone. */
  kit: number;
  /** Kit pieces sparkle, so they are seen (and steered for) from further away. */
  kitHorizon: number;
}

const SURFACE_VALUE = { powder: 1, packed: 0.15, ice: 0 } as const;

/** Score one candidate lane: growth along the path, pickups, kit, minus bumps. */
function scoreLane(run: RunState, target: number, look: Look): number {
  const { course, ball, taken } = run;
  const lateral = lateralSpeed(ball.radius) * 0.85;
  const dt = 0.1;
  let score = 0;
  let x = ball.x;
  let s = ball.s;
  const end = Math.max(look.horizon, look.kitHorizon);
  for (let t = dt; t <= end + 1e-9; t += dt) {
    const dx = target - x;
    const move = lateral * dt;
    x += Math.abs(dx) <= move ? dx : Math.sign(dx) * move;
    s += ball.vs * dt;
    const near = t <= look.horizon + 1e-9;
    if (near) score += SURFACE_VALUE[surfaceAt(course, s, x)] * ball.vs * dt;
    for (let i = firstThingAt(course, s - 2); i < course.things.length; i++) {
      const thing = course.things[i]!;
      if (thing.s > s + 2) break;
      if (taken[thing.id]) continue;
      const spec = THINGS[thing.kind];
      const d = Math.hypot(thing.x - x, thing.s - s);
      if (spec.kit) {
        if (d < ball.radius + spec.size + 0.3) score += look.kit;
      } else if (!near) {
        continue;
      } else if (canScoop(ball.radius, thing.kind)) {
        if (d < ball.radius + spec.size) score += 2 + (spec.volume / Math.max(ball.volume, 1e-6)) * 200;
      } else if (d < (ball.radius + spec.size) * 0.95) {
        score -= 25;
      }
    }
  }
  // A slight pull toward the middle keeps the bot off the banks when lanes tie.
  return score - Math.abs(target) * 0.01;
}

function searcher(look: Look): Policy {
  let target = 0;
  let counter = 0;
  return (run) => {
    if (counter++ % look.every === 0) {
      let best = -Infinity;
      const edge = HALF_WIDTH - 0.5;
      for (let lane = -edge; lane <= edge + 1e-9; lane += look.laneStep) {
        const score = scoreLane(run, lane, look);
        if (score > best) {
          best = score;
          target = lane;
        }
      }
    }
    const error = target - run.ball.x;
    return Math.max(-1, Math.min(1, error / 0.6));
  };
}

export const greedy = (): Policy => searcher({ horizon: 1.5, laneStep: 0.5, every: 6, kit: 60, kitHorizon: 3.5 });
export const planner = (): Policy => searcher({ horizon: 3, laneStep: 0.25, every: 3, kit: 0, kitHorizon: 0 });

export interface BotRun extends RunResult {
  time: number;
  firstStep: number | null;
  finished: boolean;
}

/** Play one whole run with a policy; returns the result plus timings. */
export function play(course: Course, policy: Policy, gentle = false): BotRun {
  const run = createRun(course, { gentle });
  startRun(run);
  let firstStep: number | null = null;
  while (run.phase !== 'done' && run.t < 300) {
    stepRun(run, { steer: policy(run) }, STEP);
    if (firstStep === null) for (const e of run.events) if (e.type === 'step') firstStep = run.t;
  }
  return { ...resultOf(run), time: run.t, firstStep, finished: run.phase === 'done' };
}
