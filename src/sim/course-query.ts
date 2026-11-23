// Read-only questions about a Course, shared by the sim and the renderer so they can never
// disagree about where the powder is or how high the snow lies.

import { GRADE, MAX_PATCH_LENGTH, MEADOW_GRADE } from './constants.js';
import type { Course, PlacedThing, Ramp, Surface } from './types.js';

/** The surface at (s, x). Later patches win; anything uncovered is 'packed'. */
export function surfaceAt(course: Course, s: number, x: number): Surface {
  const patches = course.patches;
  // First patch that could still cover s: s0 >= s - MAX_PATCH_LENGTH.
  let lo = 0;
  let hi = patches.length;
  const from = s - MAX_PATCH_LENGTH;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (patches[mid]!.s0 < from) lo = mid + 1;
    else hi = mid;
  }
  let surface: Surface = 'packed';
  for (let i = lo; i < patches.length; i++) {
    const patch = patches[i]!;
    if (patch.s0 > s) break;
    if (s < patch.s1 && x >= patch.x0 && x < patch.x1) surface = patch.surface;
  }
  return surface;
}

/** The ramp whose launch lip the ball crosses between s0 and s1 at lateral x, if any. */
export function rampCrossed(course: Course, s0: number, s1: number, x: number): Ramp | null {
  for (const ramp of course.ramps) {
    if (ramp.s > s1) break;
    if (ramp.s > s0 && Math.abs(x - ramp.x) <= ramp.width / 2) return ramp;
  }
  return null;
}

/** Index of the first thing with s >= from (things are sorted by s). */
export function firstThingAt(course: Course, from: number): number {
  const things = course.things;
  let lo = 0;
  let hi = things.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (things[mid]!.s < from) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Things with s in [s0, s1), in order. */
export function thingsBetween(course: Course, s0: number, s1: number): PlacedThing[] {
  const out: PlacedThing[] = [];
  for (let i = firstThingAt(course, s0); i < course.things.length; i++) {
    const thing = course.things[i]!;
    if (thing.s >= s1) break;
    out.push(thing);
  }
  return out;
}

/** Which stretch s lies in. */
export function stretchAt(course: Course, s: number) {
  for (const span of course.stretches) if (s < span.s1) return span.stretch;
  return course.stretches[course.stretches.length - 1]!.stretch;
}

/**
 * Height of the snow surface at (s, x), metres. Downhill at GRADE, easing to MEADOW_GRADE in
 * the meadow, with a slow rolling undulation and snowbanks rising beyond ±halfWidth. A pure
 * function of the course's layout (not its seed), so the renderer can build the terrain
 * mesh from it and the ball always sits on what is drawn.
 */
export function groundHeight(course: Course, s: number, x: number): number {
  const meadow = course.stretches[course.stretches.length - 1]!;
  // Integral of the grade: GRADE until the meadow, then MEADOW_GRADE.
  const steep = Math.min(s, meadow.s0);
  const flat = Math.max(0, s - meadow.s0);
  let y = -(GRADE * steep + MEADOW_GRADE * flat);
  // A gentle roll along the course, faded out in the meadow.
  const roll = Math.max(0, 1 - flat / 20);
  y += roll * (0.6 * Math.sin(s / 23) + 0.3 * Math.sin(s / 9.7 + 1.3));
  // Snowbanks: flat across the playable width, then rising.
  const over = Math.abs(x) - course.halfWidth;
  if (over > 0) y += 0.35 * over * over + 0.4 * over;
  return y;
}
