import { describe, expect, it } from 'vitest';
import {
  attachThing,
  createBall,
  easeToward,
  lateralResponse,
  lateralSpeed,
  pruneAttached,
  rollBall,
  setVolume,
  sizeStepOf,
  targetSpeed,
} from './ball.js';
import {
  GENTLE_MAX_SPEED,
  GENTLE_RESPONSE_FACTOR,
  LATERAL_SPEED_GIANT,
  LATERAL_SPEED_SMALL,
  MAX_ATTACHED,
  MAX_SPEED,
  MAX_SPEED_RADIUS,
  RESPONSE_GIANT,
  RESPONSE_SMALL,
  SINK_RATIO,
  START_RADIUS,
  START_SPEED,
  STEP_RADII,
  sphereRadius,
  sphereVolume,
} from './constants.js';
import type { Attached } from './types.js';

function quatLength(quat: [number, number, number, number]): number {
  return Math.sqrt(quat[0] ** 2 + quat[1] ** 2 + quat[2] ** 2 + quat[3] ** 2);
}

describe('ball state and size steps', () => {
  it('starts as a stationary Snowball on the ramp', () => {
    const ball = createBall();
    expect(ball.s).toBe(0);
    expect(ball.x).toBe(0);
    expect(ball.vs).toBe(0);
    expect(ball.vx).toBe(0);
    expect(ball.air).toBe(0);
    expect(ball.airborne).toBe(false);
    expect(ball.radius).toBe(START_RADIUS);
    expect(ball.volume).toBeCloseTo(sphereVolume(START_RADIUS), 12);
    expect(ball.quat).toEqual([0, 0, 0, 1]);
  });

  it('steps size exactly at STEP_RADII', () => {
    expect(sizeStepOf(START_RADIUS)).toBe(0);
    expect(sizeStepOf(STEP_RADII[0] - 1e-9)).toBe(0);
    expect(sizeStepOf(STEP_RADII[0])).toBe(1);
    expect(sizeStepOf(STEP_RADII[0] + 0.1)).toBe(1);
    expect(sizeStepOf(STEP_RADII[1])).toBe(2);
    expect(sizeStepOf(STEP_RADII[2])).toBe(3);
    expect(sizeStepOf(50)).toBe(3);
  });

  it('keeps radius equal to the sphere radius of the volume', () => {
    const ball = createBall();
    setVolume(ball, sphereVolume(0.75));
    expect(ball.radius).toBeCloseTo(0.75, 12);
    expect(ball.volume).toBeCloseTo(sphereVolume(0.75), 12);
    expect(sphereRadius(ball.volume)).toBeCloseTo(ball.radius, 12);
  });
});

describe('speed targets', () => {
  it('rises linearly from START_SPEED to a MAX_SPEED cap', () => {
    expect(targetSpeed(START_RADIUS, false)).toBeCloseTo(START_SPEED, 12);
    expect(targetSpeed((START_RADIUS + MAX_SPEED_RADIUS) / 2, false)).toBeCloseTo(
      (START_SPEED + MAX_SPEED) / 2,
      12,
    );
    expect(targetSpeed(MAX_SPEED_RADIUS, false)).toBeCloseTo(MAX_SPEED, 12);
    expect(targetSpeed(MAX_SPEED_RADIUS * 10, false)).toBeCloseTo(MAX_SPEED, 12);
    expect(targetSpeed(0, false)).toBeCloseTo(START_SPEED, 12);
  });

  it('caps Gentle at GENTLE_MAX_SPEED and leaves small balls alone', () => {
    expect(targetSpeed(START_RADIUS, true)).toBeCloseTo(START_SPEED, 12);
    expect(targetSpeed(MAX_SPEED_RADIUS, true)).toBeCloseTo(GENTLE_MAX_SPEED, 12);
    expect(targetSpeed(MAX_SPEED_RADIUS * 4, true)).toBeCloseTo(GENTLE_MAX_SPEED, 12);
  });

  it('interpolates lateral top speed and response from Snowball to Giant', () => {
    expect(lateralSpeed(START_RADIUS)).toBeCloseTo(LATERAL_SPEED_SMALL, 12);
    expect(lateralSpeed(STEP_RADII[2])).toBeCloseTo(LATERAL_SPEED_GIANT, 12);
    expect(lateralSpeed(10)).toBeCloseTo(LATERAL_SPEED_GIANT, 12);
    expect(lateralResponse(START_RADIUS, false)).toBeCloseTo(RESPONSE_SMALL, 12);
    expect(lateralResponse(STEP_RADII[2], false)).toBeCloseTo(RESPONSE_GIANT, 12);
    expect(lateralResponse(STEP_RADII[2], true)).toBeCloseTo(
      RESPONSE_GIANT * GENTLE_RESPONSE_FACTOR,
      12,
    );
    expect(lateralResponse(START_RADIUS, true)).toBeLessThan(RESPONSE_SMALL);
  });

  it('eases by 63 % after one time constant', () => {
    expect(easeToward(0, 1, 1 / RESPONSE_SMALL, RESPONSE_SMALL)).toBeCloseTo(1 - Math.exp(-1), 12);
    expect(easeToward(5, 5, 10, 1 / 60)).toBe(5);
  });
});

describe('rolling and attachments', () => {
  it('rolls about up × motion by distance / radius', () => {
    const ball = createBall();
    setVolume(ball, sphereVolume(0.5));
    rollBall(ball, 1, 0);
    // Downhill motion is world -z, so the axis is -x and the angle is 1 / 0.5.
    expect(ball.quat[0]).toBeCloseTo(-Math.sin(1), 12);
    expect(ball.quat[1]).toBeCloseTo(0, 12);
    expect(ball.quat[2]).toBeCloseTo(0, 12);
    expect(ball.quat[3]).toBeCloseTo(Math.cos(1), 12);
    expect(quatLength(ball.quat)).toBeCloseTo(1, 12);
  });

  it('keeps the quaternion normalised over many rolls', () => {
    const ball = createBall();
    setVolume(ball, sphereVolume(0.1));
    for (let i = 0; i < 20_000; i++) rollBall(ball, 0.05, (i % 7) * 0.01);
    expect(Math.abs(quatLength(ball.quat) - 1)).toBeLessThan(1e-6);
  });

  it('attaches in the local frame and sends the direction through the inverse rotation', () => {
    const ball = createBall();
    const list: Attached[] = [];
    attachThing(ball, list, 'pinecone', 0, 0, -1, 0.25);
    expect(list).toHaveLength(1);
    expect(list[0]!.dir[0]).toBeCloseTo(0, 12);
    expect(list[0]!.dir[1]).toBeCloseTo(0, 12);
    expect(list[0]!.dir[2]).toBeCloseTo(-1, 12);
    expect(list[0]!.spin).toBe(0.25);
    expect(list[0]!.radiusAtPickup).toBe(START_RADIUS);

    // A +90° yaw: downhill world (0,0,-1) is local +x.
    ball.quat = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
    attachThing(ball, list, 'acorn', 0, 0, -1, 0);
    const last = list[list.length - 1]!;
    expect(last.dir[0]).toBeCloseTo(1, 12);
    expect(last.dir[1]).toBeCloseTo(0, 12);
    expect(last.dir[2]).toBeCloseTo(0, 12);
    expect(Math.hypot(...last.dir)).toBeCloseTo(1, 12);
  });

  it('drops the oldest attachment above MAX_ATTACHED and sinks grown-over ones', () => {
    const ball = createBall();
    const list: Attached[] = [];
    for (let i = 0; i < MAX_ATTACHED + 5; i++) attachThing(ball, list, 'acorn', 1, 0, 0, i);
    expect(list).toHaveLength(MAX_ATTACHED);
    // The first five (spins 0..4) were dropped.
    expect(list[0]!.spin).toBe(5);

    setVolume(ball, sphereVolume(START_RADIUS * SINK_RATIO * 0.99));
    pruneAttached(ball, list);
    expect(list).toHaveLength(MAX_ATTACHED);

    setVolume(ball, sphereVolume(START_RADIUS * SINK_RATIO * 1.01));
    pruneAttached(ball, list);
    expect(list).toHaveLength(0);
  });
});
