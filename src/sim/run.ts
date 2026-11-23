// The run loop: turning a Course plus a per-step steering input into a deterministic
// descent. src/sim/ imports nothing from the DOM or Three.js (AGENTS.md), and every step
// reuses the state it is handed instead of allocating, except for the events it reports.

import {
  BANK_BOUNCE,
  BUMP_BOUNCE,
  BUMP_GRACE,
  BUMP_HITBOX,
  BUMP_RECOVERY,
  BUMP_SPEED_LOSS,
  BUMP_VOLUME_LOSS,
  FINISH_RUNOUT,
  GRAVITY,
  GROWTH_PACKED_FACTOR,
  GROWTH_POWDER,
  KIT_MAGNET,
  MAX_SPEED,
  MIN_SPEED,
  PICKUP_VOLUME_FACTOR,
  SPEED_EASE,
  STEP,
  snowmanHeight,
  sphereVolume,
} from './constants.js';
import { firstThingAt, rampCrossed, stretchAt, surfaceAt } from './course-query.js';
import {
  attachThing,
  createBall,
  easeToward,
  lateralResponse,
  lateralSpeed,
  pruneAttached,
  rollBall,
  sizeStepOf,
  targetSpeed,
  setVolume,
} from './ball.js';
import { SeededRandom } from './random.js';
import { THING_KINDS, THINGS, canScoop } from './things.js';
import type { Course, RunOptions, RunResult, RunState } from './types.js';

/** The ball must be at rest before this many metres are left (§8 finish run-out). */
const STOP_MARGIN = 5;

/** Worst-case braking from MAX_SPEED leaves twice the required stop margin unused. */
const FINISH_DECEL = (MAX_SPEED * MAX_SPEED) / (2 * (FINISH_RUNOUT - 2 * STOP_MARGIN));

/** Widest collision circle in the THINGS table; used to bound the near-thing scan. */
const MAX_THING_SIZE = THING_KINDS.reduce((max, kind) => Math.max(max, THINGS[kind].size), 0);

/**
 * Build a run at the top of the course. Nothing moves until startRun: the first input is the
 * kid's, not a timer's.
 */
export function createRun(course: Course, options: RunOptions): RunState {
  return {
    course,
    options,
    phase: 'ready',
    t: 0,
    ball: createBall(),
    taken: new Uint8Array(course.things.length),
    attached: [],
    kit: { carrot: false, sticks: false, scarf: false, hat: false, buttons: false },
    sizeStep: 0,
    stretch: stretchAt(course, 0),
    bumps: 0,
    pickups: 0,
    events: [],
  };
}

/** Leave the starting ramp: minimum rolling speed, so no run can ever be stuck (§8). */
export function startRun(run: RunState): void {
  if (run.phase !== 'ready') return;
  run.phase = 'rolling';
  run.ball.vs = MIN_SPEED;
  run.events.push({ type: 'start' });
}

/** One fixed step. Events describe only this step; they are cleared at its start. */
export function stepRun(run: RunState, input: { steer: number }, dt: number = STEP): void {
  run.events.length = 0;
  if (run.phase === 'ready' || run.phase === 'done') return;
  const steer = input.steer < -1 ? -1 : input.steer > 1 ? 1 : input.steer;
  if (run.phase === 'rolling') stepRolling(run, steer, dt);
  else stepFinishing(run, dt);
}

function stepRolling(run: RunState, steer: number, dt: number): void {
  const course = run.course;
  const ball = run.ball;
  const sPrev = ball.s;
  let flew = ball.airborne;

  // Steering: no control in the air (§7a). Releasing eases back to straight the same way.
  if (!ball.airborne) {
    const response = lateralResponse(ball.radius, run.options.gentle);
    ball.vx = easeToward(ball.vx, steer * lateralSpeed(ball.radius), 1 / response, dt);
  }

  // Downhill speed eases toward the size target, with a bump's speed loss still healing.
  const target = targetSpeed(ball.radius, run.options.gentle) * (1 - BUMP_SPEED_LOSS * ball.slow);
  ball.vs = easeToward(ball.vs, target, SPEED_EASE, dt);
  if (ball.vs < MIN_SPEED) ball.vs = MIN_SPEED;
  ball.slow = Math.max(0, ball.slow - dt / BUMP_RECOVERY);

  // Move and roll.
  const ds = ball.vs * dt;
  const dx = ball.vx * dt;
  ball.s += ds;
  ball.x += dx;
  rollBall(ball, ds, dx);
  clampToBanks(run, true);

  // Ramps launch on the step whose s interval crosses the lip.
  if (!ball.airborne) {
    const ramp = rampCrossed(course, sPrev, ball.s, ball.x);
    if (ramp) {
      ball.airborne = true;
      ball.air = 0;
      // Same-height projectile: T = 2 * vy / g, so this lands after ramp.airtime.
      ball.vy = (GRAVITY * ramp.airtime) / 2;
      flew = true;
      run.events.push({ type: 'takeoff' });
    }
  }
  if (ball.airborne) {
    ball.vy -= GRAVITY * dt;
    ball.air += ball.vy * dt;
    if (ball.air <= 0) {
      ball.air = 0;
      ball.airborne = false;
      ball.vy = 0;
      run.events.push({ type: 'land' });
    }
  }

  // Growth: r grows with distance on snow. Airborne steps (including the landing step)
  // add nothing; ice adds nothing.
  if (!flew) {
    const surface = surfaceAt(course, ball.s, ball.x);
    const factor =
      surface === 'powder' ? 1 : surface === 'packed' ? GROWTH_PACKED_FACTOR : 0;
    if (factor > 0) {
      const r = ball.radius;
      // Snow sticks over a contact patch that grows with the ball, so r grows linearly with
      // distance (§7a). A √s law squeezed idle and expert lines together: a line four times
      // richer in powder gave only twice the radius.
      setVolume(ball, sphereVolume(r + GROWTH_POWDER * factor * ds));
      pruneAttached(ball, run.attached);
    }
  }

  contacts(run);

  // Size steps and stretch boundaries are reported exactly once.
  const step = sizeStepOf(ball.radius);
  if (step > run.sizeStep) run.events.push({ type: 'step', step });
  run.sizeStep = step;

  const stretch = stretchAt(course, ball.s);
  if (stretch !== run.stretch) {
    run.stretch = stretch;
    run.events.push({ type: 'stretch', stretch });
  }

  if (ball.s >= course.length - FINISH_RUNOUT) {
    // The meadow is the finish, so a ramp can never strand the ball in the air at rest.
    ball.airborne = false;
    ball.air = 0;
    ball.vy = 0;
    run.phase = 'finishing';
    run.events.push({ type: 'finish' });
  }

  ball.grace = Math.max(0, ball.grace - dt);
  run.t += dt;
}

function contacts(run: RunState): void {
  const course = run.course;
  const ball = run.ball;
  const things = course.things;
  const reach = ball.radius + MAX_THING_SIZE + KIT_MAGNET;

  for (let i = firstThingAt(course, ball.s - reach); i < things.length; i++) {
    const thing = things[i]!;
    if (thing.s > ball.s + reach) break;
    if (run.taken[thing.id]) continue;

    const spec = THINGS[thing.kind];
    const dx = thing.x - ball.x;
    const ds = thing.s - ball.s;
    const d = Math.sqrt(dx * dx + ds * ds);

    // Kit pieces magnet in at any size, never attach, and can be caught in the air.
    if (spec.kit) {
      if (d < ball.radius + spec.size + KIT_MAGNET) {
        run.taken[thing.id] = 1;
        run.kit[spec.kit] = true;
        run.pickups++;
        run.events.push({ type: 'kit', thingId: thing.id, piece: spec.kit });
      }
      continue;
    }

    // In the air the ball flies over scoopables and obstacles; only kit is caught.
    if (ball.airborne) continue;

    if (canScoop(ball.radius, thing.kind)) {
      if (d < ball.radius + spec.size) {
        run.taken[thing.id] = 1;
        run.pickups++;
        setVolume(ball, ball.volume + spec.volume * PICKUP_VOLUME_FACTOR);
        // Toward the contact point: the thing lies across and along the course from the ball.
        attachThing(ball, run.attached, thing.kind, dx, 0, -ds, spinFor(course.seed, thing.id));
        pruneAttached(ball, run.attached);
        run.events.push({ type: 'pickup', thingId: thing.id, kind: thing.kind });
      }
      continue;
    }

    // Everything else is a bump. Bumps are circles in the (x, s) plane, smaller than they look.
    const hitbox = BUMP_HITBOX * (ball.radius + spec.size);
    if (d >= hitbox) continue;
    let side: -1 | 1 = ball.x < thing.x ? -1 : ball.x > thing.x ? 1 : ball.vx < 0 ? -1 : 1;
    const fresh = ball.grace <= 0;
    if (fresh) {
      const volumeLost = ball.volume * BUMP_VOLUME_LOSS;
      setVolume(ball, ball.volume - volumeLost);
      ball.slow = 1;
      ball.grace = BUMP_GRACE;
      run.bumps++;
      run.events.push({ type: 'bump', thingId: thing.id, kind: thing.kind, volumeLost });
    }
    // Even during grace, slide out to the edge of the (possibly shrunken) hitbox. Near a
    // snowbank, use the side that stays inside the course instead of being clamped back in.
    const nowHitbox = BUMP_HITBOX * (ball.radius + spec.size);
    if (Math.abs(ds) < nowHitbox) {
      const across = Math.sqrt(Math.max(0, nowHitbox * nowHitbox - ds * ds)) + 1e-6;
      let candidate = thing.x + side * across;
      if (candidate > course.halfWidth || candidate < -course.halfWidth) {
        side = side === 1 ? -1 : 1;
        candidate = thing.x + side * across;
      }
      ball.x = Math.min(course.halfWidth, Math.max(-course.halfWidth, candidate));
    }
    if (fresh) ball.vx = side * BUMP_BOUNCE;
  }

  // A bump at the edge can push the ball into a snowbank; the bank still holds it in.
  clampToBanks(run, true);
}

function clampToBanks(run: RunState, emit: boolean): void {
  const ball = run.ball;
  const limit = run.course.halfWidth;
  if (ball.x > limit) {
    ball.x = limit;
    ball.vx = -BANK_BOUNCE;
    if (emit) run.events.push({ type: 'bank', side: 1 });
  } else if (ball.x < -limit) {
    ball.x = -limit;
    ball.vx = BANK_BOUNCE;
    if (emit) run.events.push({ type: 'bank', side: -1 });
  }
}

function stepFinishing(run: RunState, dt: number): void {
  const ball = run.ball;

  // Let go of the stick and brake; the run-out is long enough for a Giant at MAX_SPEED.
  const response = lateralResponse(ball.radius, run.options.gentle);
  ball.vx = easeToward(ball.vx, 0, 1 / response, dt);
  ball.vs = Math.max(0, ball.vs - FINISH_DECEL * dt);

  const ds = ball.vs * dt;
  const dx = ball.vx * dt;
  ball.s += ds;
  ball.x += dx;
  rollBall(ball, ds, dx);
  clampToBanks(run, false);

  if (ball.vs < 0.05) {
    ball.vs = 0;
    ball.vx = 0;
    run.phase = 'done';
    run.events.push({ type: 'stopped' });
  }
  run.t += dt;
}

/** Stable per-thing variation for attached things, from the course seed only. */
function spinFor(seed: number, thingId: number): number {
  const rng = new SeededRandom(seed + thingId);
  return rng.next() * Math.PI * 2;
}

/** What the results card and the save need. Height is metres, rounded to 0.01. */
export function resultOf(run: RunState): RunResult {
  const kit = { ...run.kit };
  return {
    seed: run.course.seed,
    radius: run.ball.radius,
    height: Math.round(snowmanHeight(run.ball.radius) * 100) / 100,
    kit,
    hatStyle: kit.hat ? run.course.hatStyle : null,
    bumps: run.bumps,
    pickups: run.pickups,
  };
}
