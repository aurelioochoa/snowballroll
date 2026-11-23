import { describe, expect, it } from 'vitest';
import { lateralSpeed, setVolume } from './ball.js';
import {
  BUMP_GRACE,
  BUMP_HITBOX,
  BUMP_VOLUME_LOSS,
  FINISH_RUNOUT,
  GROWTH_PACKED_FACTOR,
  GROWTH_POWDER,
  HALF_WIDTH,
  MAX_ATTACHED,
  MAX_SPEED_RADIUS,
  MIN_SPEED,
  PICKUP_VOLUME_FACTOR,
  RESPONSE_SMALL,
  START_RADIUS,
  STEP,
  STEP_RADII,
  snowmanHeight,
  sphereVolume,
} from './constants.js';
import { createRun, resultOf, startRun, stepRun } from './run.js';
import { fullWidthPatch, makeCourse, type TestCourseSpec } from './test-course.js';
import { THINGS } from './things.js';
import type { Course, RunState, Stretch } from './types.js';

function iceCourse(length: number, spec: Omit<TestCourseSpec, 'patches' | 'length'> = {}): Course {
  const halfWidth = spec.halfWidth ?? HALF_WIDTH;
  return makeCourse({
    length,
    ...spec,
    // Cover the clamp line itself too, so "ice" means ice right up to the bank.
    patches: [fullWidthPatch('ice', 0, length, halfWidth + 1)],
  });
}

function started(course: Course, gentle = false): RunState {
  const run = createRun(course, { gentle });
  startRun(run);
  return run;
}

function stepMany(run: RunState, count: number, steer = 0): void {
  for (let i = 0; i < count; i++) stepRun(run, { steer });
}

function hasEvent(run: RunState, type: string): boolean {
  return run.events.some((event) => event.type === type);
}

describe('run lifecycle', () => {
  it('stays ready and still until startRun', () => {
    const course = makeCourse({ length: 200 });
    const run = createRun(course, { gentle: false });

    expect(run.phase).toBe('ready');
    expect(run.t).toBe(0);
    expect(run.ball.s).toBe(0);
    expect(run.ball.x).toBe(0);
    expect(run.ball.vs).toBe(0);
    expect(run.ball.radius).toBe(START_RADIUS);
    expect(run.sizeStep).toBe(0);
    expect(run.stretch).toBe('wood');
    expect(run.taken.length).toBe(course.things.length);
    expect(run.kit).toEqual({
      carrot: false,
      sticks: false,
      scarf: false,
      hat: false,
      buttons: false,
    });

    stepMany(run, 10, 1);
    expect(run.ball.s).toBe(0);
    expect(run.ball.x).toBe(0);
    expect(run.ball.vs).toBe(0);
    expect(run.events).toEqual([]);

    startRun(run);
    expect(run.phase).toBe('rolling');
    expect(run.ball.vs).toBe(MIN_SPEED);
    expect(run.events).toContainEqual({ type: 'start' });

    startRun(run);
    expect(run.events).toHaveLength(1);
  });

  it('never lets the downhill speed fall below MIN_SPEED while rolling', () => {
    const course = makeCourse({
      length: 400,
      things: [
        { kind: 'pine', s: 50, x: 0 },
        { kind: 'log', s: 100, x: 0 },
        { kind: 'rock', s: 140, x: 1 },
      ],
    });
    const run = started(course);
    for (let i = 0; i < 3000 && run.phase === 'rolling'; i++) {
      stepRun(run, { steer: Math.sin(i / 10) });
      expect(run.ball.vs).toBeGreaterThanOrEqual(MIN_SPEED - 1e-9);
    }
  });
});

describe('growth', () => {
  it('grows r² by GROWTH_POWDER × distance on all powder, within 1 %', () => {
    const course = makeCourse({ length: 200 });
    const run = started(course);
    stepMany(run, 600);

    expect(run.phase).toBe('rolling');
    const distance = run.ball.s;
    const expected = GROWTH_POWDER * distance;
    const actual = run.ball.radius ** 2 - START_RADIUS ** 2;
    expect(distance).toBeGreaterThan(50);
    expect(Math.abs(actual - expected) / expected).toBeLessThan(0.01);
  });

  it('grows four times slower on packed snow and not at all on ice', () => {
    const powder = makeCourse({ length: 200 });
    const packed = makeCourse({
      length: 200,
      patches: [fullWidthPatch('packed', 0, 200)],
    });
    const ice = iceCourse(200);

    const powderRun = started(powder);
    const packedRun = started(packed);
    const iceRun = started(ice);
    for (const run of [powderRun, packedRun, iceRun]) {
      setVolume(run.ball, sphereVolume(1));
      stepMany(run, 12);
    }

    const powderGain = powderRun.ball.radius ** 2 - 1;
    const packedGain = packedRun.ball.radius ** 2 - 1;
    expect(powderGain).toBeGreaterThan(0);
    expect(packedGain / powderGain).toBeCloseTo(GROWTH_PACKED_FACTOR, 2);

    const packedDistance = packedRun.ball.s;
    expect(Math.abs(packedGain - GROWTH_POWDER * GROWTH_PACKED_FACTOR * packedDistance)).toBeLessThan(
      GROWTH_POWDER * GROWTH_PACKED_FACTOR * packedDistance * 0.01,
    );

    expect(iceRun.ball.radius).toBe(1);
    expect(iceRun.ball.volume).toBeCloseTo(sphereVolume(1), 12);
  });

  it.each([0.6, 0.8, 1])('matches a %f s ramp airtime', (airtime) => {
    const course = makeCourse({
      length: 200,
      ramps: [{ s: 10, x: 0, width: 6, length: 4, airtime }],
    });
    const run = started(course);
    let takeoffT = -1;
    let landT = -1;

    for (let i = 0; i < 2000 && landT < 0; i++) {
      stepRun(run, { steer: 0 });
      if (takeoffT < 0 && hasEvent(run, 'takeoff')) takeoffT = run.t;
      else if (takeoffT >= 0 && hasEvent(run, 'land')) landT = run.t;
    }

    expect(takeoffT).toBeGreaterThan(0);
    expect(Math.abs(landT - takeoffT - airtime)).toBeLessThanOrEqual(0.05);
  });

  it('adds nothing while airborne and resumes after landing', () => {
    const course = makeCourse({
      length: 200,
      ramps: [{ s: 10, x: 0, width: 6, length: 4, airtime: 0.8 }],
    });
    const run = started(course);
    let takeoffT = -1;
    let landT = -1;
    let radiusInAir = -1;

    for (let i = 0; i < 2000 && landT < 0; i++) {
      stepRun(run, { steer: 0 });
      if (hasEvent(run, 'takeoff')) {
        takeoffT = run.t;
        radiusInAir = run.ball.radius;
      }
      if (takeoffT >= 0) {
        // Includes the landing step: airtime never adds snow.
        expect(run.ball.radius).toBe(radiusInAir);
        if (hasEvent(run, 'land')) landT = run.t;
      }
    }

    expect(takeoffT).toBeGreaterThan(0);
    expect(landT).toBeGreaterThan(takeoffT);
    expect(Math.abs(landT - takeoffT - 0.8)).toBeLessThanOrEqual(0.05);

    const landedRadius = run.ball.radius;
    stepRun(run, { steer: 0 });
    expect(run.ball.radius).toBeGreaterThan(landedRadius);
  });
});

describe('contacts', () => {
  it('scoops a pinecone with a brand-new ball and attaches it', () => {
    const course = iceCourse(100, { things: [{ kind: 'pinecone', s: 0.15, x: 0 }] });
    const run = started(course);
    const volumeBefore = run.ball.volume;

    stepRun(run, { steer: 0 });

    expect(run.taken[0]).toBe(1);
    expect(run.pickups).toBe(1);
    expect(run.bumps).toBe(0);
    expect(run.events).toContainEqual({ type: 'pickup', thingId: 0, kind: 'pinecone' });
    expect(run.ball.volume).toBeCloseTo(
      volumeBefore + THINGS.pinecone.volume * PICKUP_VOLUME_FACTOR,
      12,
    );
    expect(run.attached).toHaveLength(1);
    expect(run.attached[0]!.kind).toBe('pinecone');
    expect(Math.hypot(...run.attached[0]!.dir)).toBeCloseTo(1, 12);
  });

  it('bumps a new ball on a log but scoops it from STEP_RADII[0]', () => {
    const course = iceCourse(100, { things: [{ kind: 'log', s: 0.15, x: 0 }] });

    const small = started(course);
    stepRun(small, { steer: 0 });
    expect(small.bumps).toBe(1);
    expect(small.pickups).toBe(0);
    expect(small.taken[0]).toBe(0);
    expect(small.events).toContainEqual(
      expect.objectContaining({ type: 'bump', thingId: 0, kind: 'log' }),
    );

    const big = createRun(course, { gentle: false });
    setVolume(big.ball, sphereVolume(STEP_RADII[0]));
    startRun(big);
    stepRun(big, { steer: 0 });
    expect(big.pickups).toBe(1);
    expect(big.bumps).toBe(0);
    expect(big.taken[0]).toBe(1);
    expect(big.events).toContainEqual({ type: 'pickup', thingId: 0, kind: 'log' });
    expect(big.attached).toHaveLength(1);
  });

  it('always bumps a pine, even at Giant size', () => {
    const course = iceCourse(100, { things: [{ kind: 'pine', s: 0.15, x: 0 }] });
    const run = createRun(course, { gentle: false });
    setVolume(run.ball, sphereVolume(2));
    startRun(run);

    stepRun(run, { steer: 0 });

    expect(run.bumps).toBe(1);
    expect(run.pickups).toBe(0);
    expect(run.taken[0]).toBe(0);
    expect(run.events).toContainEqual(
      expect.objectContaining({ type: 'bump', kind: 'pine', thingId: 0 }),
    );
  });

  it('magnets in a kit piece, sets the slot, and never attaches it', () => {
    const course = iceCourse(100, { things: [{ kind: 'carrot', s: 0.5, x: 0 }] });
    const run = started(course);
    const volumeBefore = run.ball.volume;

    stepRun(run, { steer: 0 });

    expect(run.kit.carrot).toBe(true);
    expect(run.taken[0]).toBe(1);
    expect(run.pickups).toBe(1);
    expect(run.events).toContainEqual({ type: 'kit', thingId: 0, piece: 'carrot' });
    expect(run.attached).toHaveLength(0);
    expect(run.ball.volume).toBe(volumeBefore);
  });

  it('does not catch a kit piece beyond KIT_MAGNET', () => {
    const course = iceCourse(100, { things: [{ kind: 'carrot', s: 0.7, x: 0 }] });
    const run = started(course);

    stepRun(run, { steer: 0 });

    expect(run.kit.carrot).toBe(false);
    expect(run.taken[0]).toBe(0);
    expect(run.pickups).toBe(0);
  });

  it('can catch a kit piece while airborne', () => {
    const course = makeCourse({
      length: 100,
      ramps: [{ s: 1, x: 0, width: 6, length: 4, airtime: 1 }],
      things: [{ kind: 'carrot', s: 3, x: 0 }],
    });
    const run = started(course);
    let caughtInAir = false;

    for (let i = 0; i < 300 && !run.kit.carrot; i++) {
      stepRun(run, { steer: 0 });
      if (run.kit.carrot) caughtInAir = run.ball.airborne;
    }

    expect(run.kit.carrot).toBe(true);
    expect(caughtInAir).toBe(true);
    expect(run.attached).toHaveLength(0);
  });

  it('costs BUMP_VOLUME_LOSS, sets slow and grace, and shows up in the event', () => {
    const course = iceCourse(100, { things: [{ kind: 'pine', s: 0.15, x: 0 }] });
    const run = started(course);
    const volumeBefore = run.ball.volume;

    stepRun(run, { steer: 0 });

    expect(run.bumps).toBe(1);
    expect(run.ball.volume).toBeCloseTo(volumeBefore * (1 - BUMP_VOLUME_LOSS), 12);
    expect(run.ball.radius).toBeCloseTo(
      Math.cbrt((3 * run.ball.volume) / (4 * Math.PI)),
      12,
    );
    expect(run.ball.slow).toBe(1);
    expect(run.ball.grace).toBeGreaterThan(0);
    expect(run.ball.grace).toBeLessThanOrEqual(BUMP_GRACE);

    const bump = run.events.find((event) => event.type === 'bump');
    if (bump?.type !== 'bump') throw new Error('expected a bump event');
    expect(bump.volumeLost).toBeCloseTo(volumeBefore * BUMP_VOLUME_LOSS, 12);
  });

  it('costs nothing on a second contact within grace, and still slides out', () => {
    const course = iceCourse(100, { things: [{ kind: 'pine', s: 0.15, x: 0 }] });
    const run = started(course);

    stepRun(run, { steer: 0 });
    const volumeAfterBump = run.ball.volume;
    expect(run.ball.grace).toBeGreaterThan(0);

    // Put the ball back inside the hitbox; grace must swallow the second bump.
    run.ball.x = 0;
    stepRun(run, { steer: 0 });

    expect(run.bumps).toBe(1);
    expect(run.ball.volume).toBeCloseTo(volumeAfterBump, 12);

    const hitbox = BUMP_HITBOX * (run.ball.radius + THINGS.pine.size);
    const distance = Math.hypot(run.ball.x, run.ball.s - 0.15);
    expect(distance + 1e-9).toBeGreaterThanOrEqual(hitbox);
  });

  it('never ends a step inside a pine hitbox', () => {
    const pineS = 20;
    const course = iceCourse(200, { things: [{ kind: 'pine', s: pineS, x: 0 }] });
    const run = started(course);
    let sawBump = false;

    for (let i = 0; i < 1200 && run.phase === 'rolling'; i++) {
      stepRun(run, { steer: 0 });
      if (hasEvent(run, 'bump')) sawBump = true;
      const hitbox = BUMP_HITBOX * (run.ball.radius + THINGS.pine.size);
      const distance = Math.hypot(run.ball.x, run.ball.s - pineS);
      expect(distance + 1e-9).toBeGreaterThanOrEqual(hitbox);
    }

    expect(sawBump).toBe(true);
  });

  it('never ends a step inside any log of a row', () => {
    const logs = [10, 14, 18, 22];
    const course = iceCourse(200, {
      things: logs.map((s) => ({ kind: 'log' as const, s, x: 0 })),
    });
    const run = started(course);
    let sawBump = false;

    for (let i = 0; i < 1200 && run.phase === 'rolling'; i++) {
      stepRun(run, { steer: 0 });
      if (hasEvent(run, 'bump')) sawBump = true;
      for (let j = 0; j < logs.length; j++) {
        if (run.taken[j]) continue;
        const hitbox = BUMP_HITBOX * (run.ball.radius + THINGS.log.size);
        const distance = Math.hypot(run.ball.x, run.ball.s - logs[j]!);
        expect(distance + 1e-9).toBeGreaterThanOrEqual(hitbox);
      }
    }

    expect(sawBump).toBe(true);
  });

  it('slides out of a bump beside the snowbank without being clamped back in', () => {
    const course = iceCourse(100, { things: [{ kind: 'pine', s: 0.15, x: 8.9 }] });
    const run = started(course);
    run.ball.x = course.halfWidth;

    stepRun(run, { steer: 1 });

    expect(run.bumps).toBe(1);
    expect(Math.abs(run.ball.x)).toBeLessThanOrEqual(course.halfWidth);
    const hitbox = BUMP_HITBOX * (run.ball.radius + THINGS.pine.size);
    const distance = Math.hypot(run.ball.x - 8.9, run.ball.s - 0.15);
    expect(distance + 1e-9).toBeGreaterThanOrEqual(hitbox);
  });
});

describe('steering and snowbanks', () => {
  it('reaches 63 % of lateral top speed after one response time', () => {
    const run = started(iceCourse(1000));
    stepMany(run, Math.round(RESPONSE_SMALL / STEP), 1);

    const ratio = run.ball.vx / lateralSpeed(START_RADIUS);
    expect(ratio).toBeGreaterThan(0.63 * 0.85);
    expect(ratio).toBeLessThan(0.63 * 1.15);
  });

  it('responds slower as a Giant and faster in Gentle', () => {
    const course = iceCourse(1000);

    const giant = createRun(course, { gentle: false });
    setVolume(giant.ball, sphereVolume(STEP_RADII[2]));
    startRun(giant);
    stepMany(giant, Math.round(RESPONSE_SMALL / STEP), 1);
    const giantRatio = giant.ball.vx / lateralSpeed(giant.ball.radius);
    expect(giantRatio).toBeGreaterThan(0);
    expect(giantRatio).toBeLessThan(0.63 * 0.85);

    const gentle = started(course, true);
    stepMany(gentle, Math.round(RESPONSE_SMALL / STEP), 1);
    const gentleRatio = gentle.ball.vx / lateralSpeed(gentle.ball.radius);
    expect(gentleRatio).toBeGreaterThan(0.63 * 1.15);
  });

  it('eases back to straight when the stick is released', () => {
    const run = started(iceCourse(1000));
    stepMany(run, 30, 1);
    const before = run.ball.vx;
    expect(before).toBeGreaterThan(4);

    stepMany(run, Math.round(RESPONSE_SMALL / STEP), 0);
    expect(run.ball.vx / before).toBeCloseTo(Math.exp(-1), 2);
    expect(run.ball.vx).toBeGreaterThan(0);
  });

  it('bounces off the snowbank, stays inside it, and costs no volume', () => {
    const course = iceCourse(1000, { halfWidth: 9 });
    const run = started(course);
    const volume = run.ball.volume;
    let banks = 0;
    let rightBanks = 0;

    for (let i = 0; i < 20 * 60; i++) {
      stepRun(run, { steer: 1 });
      expect(Math.abs(run.ball.x)).toBeLessThanOrEqual(course.halfWidth + 1e-9);
      for (const event of run.events) {
        if (event.type === 'bank') {
          banks++;
          if (event.side === 1) rightBanks++;
        }
      }
    }

    expect(banks).toBeGreaterThan(0);
    expect(rightBanks).toBe(banks);
    expect(run.ball.volume).toBe(volume);
    expect(run.phase).toBe('rolling');
    expect(run.ball.s).toBeLessThan(course.length - FINISH_RUNOUT);
  });
});

describe('finish and results', () => {
  it('finishes at length − FINISH_RUNOUT and stops before length − 5', () => {
    const course = makeCourse({ length: 200 });
    const run = started(course);
    let finishS = -1;
    let stoppedS = -1;

    for (let i = 0; i < 10_000 && run.phase !== 'done'; i++) {
      stepRun(run, { steer: 0 });
      if (finishS < 0 && hasEvent(run, 'finish')) finishS = run.ball.s;
      if (hasEvent(run, 'stopped')) stoppedS = run.ball.s;
    }

    expect(run.phase).toBe('done');
    expect(finishS).toBeGreaterThanOrEqual(course.length - FINISH_RUNOUT);
    expect(finishS).toBeLessThan(course.length - FINISH_RUNOUT + 1);
    expect(stoppedS).toBeGreaterThan(0);
    expect(stoppedS).toBeLessThan(course.length - 5);
    expect(run.ball.vs).toBe(0);
    expect(run.ball.vx).toBe(0);
    expect(run.ball.s).toBe(stoppedS);

    const result = resultOf(run);
    expect(result.seed).toBe(course.seed);
    expect(result.radius).toBe(run.ball.radius);
    expect(result.height).toBe(Math.round(snowmanHeight(run.ball.radius) * 100) / 100);
    expect(result.hatStyle).toBeNull();
    expect(result.kit.hat).toBe(false);
    expect(result.bumps).toBe(0);

    const rest = run.ball.s;
    stepRun(run, { steer: 1 });
    expect(run.ball.s).toBe(rest);
    expect(run.ball.vs).toBe(0);
    expect(run.events).toEqual([]);
  });

  it('reports the course hat style only when the hat was found', () => {
    const course = makeCourse({ length: 100, hatStyle: 'tophat' });
    const run = createRun(course, { gentle: false });
    expect(resultOf(run).hatStyle).toBeNull();

    run.kit.hat = true;
    const result = resultOf(run);
    expect(result.hatStyle).toBe('tophat');
    result.kit.hat = false;
    expect(run.kit.hat).toBe(true);
  });

  it('stops a Giant at MAX_SPEED before the last 5 metres', () => {
    const course = makeCourse({ length: 200 });
    const run = createRun(course, { gentle: false });
    setVolume(run.ball, sphereVolume(MAX_SPEED_RADIUS));
    startRun(run);

    for (let i = 0; i < 10_000 && run.phase !== 'done'; i++) stepRun(run, { steer: 0 });

    expect(run.phase).toBe('done');
    expect(run.ball.vs).toBe(0);
    expect(run.ball.s).toBeLessThan(course.length - 5);
  });
});

describe('step, stretch, attachment and determinism', () => {
  it('emits one step event each time the size step rises', () => {
    const course = makeCourse({ length: 400 });
    const run = started(course);
    const seen: number[] = [];

    for (let i = 0; i < 6000 && run.phase === 'rolling'; i++) {
      const before = run.sizeStep;
      stepRun(run, { steer: 0 });
      const stepEvents = run.events.filter((event) => event.type === 'step');
      expect(stepEvents.length).toBeLessThanOrEqual(1);
      for (const event of stepEvents) {
        if (event.type !== 'step') continue;
        expect(event.step).toBeGreaterThan(before);
        seen.push(event.step);
      }
    }

    expect(seen).toEqual([1, 2, 3]);
  });

  it('emits a stretch event at every boundary', () => {
    const course = makeCourse({
      length: 200,
      stretches: [
        { stretch: 'wood', s0: 0, s1: 50 },
        { stretch: 'garden', s0: 50, s1: 100 },
        { stretch: 'pond', s0: 100, s1: 150 },
        { stretch: 'meadow', s0: 150, s1: 200 },
      ],
    });
    const run = started(course);
    const seen: Stretch[] = [];

    for (let i = 0; i < 4000 && run.phase === 'rolling'; i++) {
      stepRun(run, { steer: 0 });
      for (const event of run.events) {
        if (event.type === 'stretch') seen.push(event.stretch);
      }
    }

    expect(seen).toEqual(['garden', 'pond', 'meadow']);
    expect(run.stretch).toBe('meadow');
  });

  it('never exceeds MAX_ATTACHED while scooping a long trail of things', () => {
    const things = Array.from({ length: 100 }, (_, i) => ({
      kind: 'pinecone' as const,
      s: 1 + i,
      x: 0,
    }));
    const course = iceCourse(300, { things });
    const run = started(course);

    for (let i = 0; i < 5000 && run.ball.s < 110; i++) {
      stepRun(run, { steer: 0 });
      expect(run.attached.length).toBeLessThanOrEqual(MAX_ATTACHED);
    }

    expect(run.pickups).toBe(100);
    expect(run.attached).toHaveLength(MAX_ATTACHED);
    for (const item of run.attached) {
      expect(Math.hypot(...item.dir)).toBeCloseTo(1, 12);
    }
  });

  it('keeps the quaternion unit length after 20 000 steps', () => {
    const course = iceCourse(3000);
    const run = started(course);

    for (let i = 0; i < 20_000; i++) {
      stepRun(run, { steer: Math.sin(i * 0.05) });
      if (run.phase !== 'rolling') break;
    }

    expect(run.phase).toBe('rolling');
    const [x, y, z, w] = run.ball.quat;
    expect(Math.abs(Math.sqrt(x * x + y * y + z * z + w * w) - 1)).toBeLessThan(1e-6);
    expect(Math.abs(run.ball.x)).toBeLessThanOrEqual(course.halfWidth);
  });

  it('is deterministic for the same course and input sequence', () => {
    const course = makeCourse({
      length: 300,
      seed: 0xc0ffee,
      ramps: [{ s: 60, x: 0.5, width: 5, length: 4, airtime: 0.7 }],
      things: [
        { kind: 'pinecone', s: 20, x: 0 },
        { kind: 'carrot', s: 30, x: 0.4 },
        { kind: 'log', s: 50, x: 0 },
        { kind: 'pine', s: 80, x: 1 },
        { kind: 'hat', s: 90, x: -2 },
        { kind: 'rock', s: 120, x: 3 },
        { kind: 'scarf', s: 140, x: 0 },
      ],
    });

    const play = (): RunState => {
      const run = createRun(course, { gentle: false });
      startRun(run);
      for (let i = 0; i < 2500 && run.phase !== 'done'; i++) {
        stepRun(run, { steer: Math.sin(i / 23) + (i % 500 < 50 ? 1 : 0) });
      }
      return run;
    };

    const first = play();
    const second = play();
    expect(first).toEqual(second);
    expect(resultOf(first)).toEqual(resultOf(second));
  });
});
