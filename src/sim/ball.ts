// Ball physics helpers: state, size steps, speed targets, easing and the rolling orientation.
// run.ts owns the step policy; these functions keep the pure maths in one place and stay free
// of allocation so the fixed step can call them 60 times a second.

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
import type { Attached, BallState, SizeStep, ThingKind } from './types.js';

/** A new snowball at the top of the slope, not yet moving. */
export function createBall(): BallState {
  return {
    s: 0,
    x: 0,
    air: 0,
    vs: 0,
    vx: 0,
    vy: 0,
    radius: START_RADIUS,
    volume: sphereVolume(START_RADIUS),
    airborne: false,
    grace: 0,
    slow: 0,
    quat: [0, 0, 0, 1],
  };
}

/** How far between START_RADIUS and the Giant radius, clamped to 0..1. */
function sizeT(radius: number): number {
  const span = STEP_RADII[2] - START_RADIUS;
  const t = (radius - START_RADIUS) / span;
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** 0 Snowball, 1 Big Ball, 2 Boulder, 3 Giant (§4). */
export function sizeStepOf(radius: number): SizeStep {
  if (radius >= STEP_RADII[2]) return 3;
  if (radius >= STEP_RADII[1]) return 2;
  if (radius >= STEP_RADII[0]) return 1;
  return 0;
}

/** Downhill target speed, rising linearly with radius; Gentle lowers the cap (§7a). */
export function targetSpeed(radius: number, gentle: boolean): number {
  const t = Math.min(1, Math.max(0, (radius - START_RADIUS) / (MAX_SPEED_RADIUS - START_RADIUS)));
  const speed = START_SPEED + (MAX_SPEED - START_SPEED) * t;
  return gentle && speed > GENTLE_MAX_SPEED ? GENTLE_MAX_SPEED : speed;
}

/** Sideways top speed: twitchy at Snowball size, heavy at Giant size (§7a). */
export function lateralSpeed(radius: number): number {
  return LATERAL_SPEED_SMALL + (LATERAL_SPEED_GIANT - LATERAL_SPEED_SMALL) * sizeT(radius);
}

/** First-order response time in seconds; Gentle reacts faster. */
export function lateralResponse(radius: number, gentle: boolean): number {
  const response = RESPONSE_SMALL + (RESPONSE_GIANT - RESPONSE_SMALL) * sizeT(radius);
  return gentle ? response * GENTLE_RESPONSE_FACTOR : response;
}

/**
 * Move `current` toward `target` with a first-order response. `rate` is in 1/s; after
 * 1 / rate seconds the gap has closed by 1 - 1/e (63 %). No allocation.
 */
export function easeToward(current: number, target: number, rate: number, dt: number): number {
  if (rate <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/** Set volume and keep radius exactly the sphere radius of that volume. */
export function setVolume(ball: BallState, volume: number): void {
  ball.volume = volume;
  ball.radius = sphereRadius(volume);
}

/**
 * Roll the ball by (ds, dx) metres in world space (x across, downhill = -z). The axis is
 * world up × motion, the angle is distance / radius. Re-normalises after every roll so
 * thousands of multiplications cannot drift the quaternion.
 */
export function rollBall(ball: BallState, ds: number, dx: number): void {
  const distance = Math.sqrt(ds * ds + dx * dx);
  if (distance === 0 || ball.radius <= 0) return;
  const half = distance / ball.radius / 2;
  const sin = Math.sin(half);
  const cos = Math.cos(half);
  // Motion is (dx, 0, -ds); up × motion is (-ds, 0, -dx).
  const ax = (-ds / distance) * sin;
  const ay = 0;
  const az = (-dx / distance) * sin;
  const aw = cos;

  const qx = ball.quat[0];
  const qy = ball.quat[1];
  const qz = ball.quat[2];
  const qw = ball.quat[3];
  // Delta quaternion on the world side: q' = delta * q.
  const x = aw * qx + ax * qw + ay * qz - az * qy;
  const y = aw * qy - ax * qz + ay * qw + az * qx;
  const z = aw * qz + ax * qy - ay * qx + az * qw;
  const w = aw * qw - ax * qx - ay * qy - az * qz;
  const norm = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
  ball.quat[0] = x / norm;
  ball.quat[1] = y / norm;
  ball.quat[2] = z / norm;
  ball.quat[3] = w / norm;
}

/** Rotate a world vector into the ball's local frame (inverse of a unit quaternion). */
function worldToLocal(quat: BallState['quat'], vx: number, vy: number, vz: number): [number, number, number] {
  const qx = quat[0];
  const qy = quat[1];
  const qz = quat[2];
  const qw = quat[3];
  // t = 2 * (-q.xyz × v), then v' = v + qw * t + (-q.xyz × t).
  const tx = 2 * (qz * vy - qy * vz);
  const ty = 2 * (qx * vz - qz * vx);
  const tz = 2 * (qy * vx - qx * vy);
  return [
    vx + qw * tx + (qz * ty - qy * tz),
    vy + qw * ty + (qx * tz - qz * tx),
    vz + qw * tz + (qy * tx - qx * ty),
  ];
}

/**
 * Stick a scooped thing on the ball at a world-space direction. Allocates only on a pickup,
 * never in the per-step path. Oldest attachment is dropped above MAX_ATTACHED.
 */
export function attachThing(
  ball: BallState,
  attached: Attached[],
  kind: ThingKind,
  worldX: number,
  worldY: number,
  worldZ: number,
  spin: number,
): void {
  const length = Math.sqrt(worldX * worldX + worldY * worldY + worldZ * worldZ);
  let x = 0;
  let y = 1;
  let z = 0;
  if (length > 0) {
    x = worldX / length;
    y = worldY / length;
    z = worldZ / length;
  }
  const dir = worldToLocal(ball.quat, x, y, z);
  attached.push({ kind, dir, spin, radiusAtPickup: ball.radius });
  if (attached.length > MAX_ATTACHED) attached.splice(0, attached.length - MAX_ATTACHED);
}

/** Drop attachments that have sunk out of sight (r > radiusAtPickup × SINK_RATIO). In place. */
export function pruneAttached(ball: BallState, attached: Attached[]): void {
  let write = 0;
  for (let read = 0; read < attached.length; read++) {
    const item = attached[read]!;
    if (ball.radius <= item.radiusAtPickup * SINK_RATIO) attached[write++] = item;
  }
  if (write !== attached.length) attached.length = write;
}
