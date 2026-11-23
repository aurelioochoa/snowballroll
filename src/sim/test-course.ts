// Hand-built Courses for the sim tests. The production course generator lives in
// src/sim/course.ts and is another worker's file; tests here only need small, exactly
// known layouts, so every course is assembled explicitly and deterministically.

import { HALF_WIDTH, MAX_PATCH_LENGTH } from './constants.js';
import type {
  Course,
  HatStyle,
  PlacedThing,
  Ramp,
  StretchSpan,
  Surface,
  TerrainPatch,
  ThingKind,
} from './types.js';
import { STRETCHES } from './types.js';

export interface TestThing {
  kind: ThingKind;
  s: number;
  x: number;
  rot?: number;
}

export interface TestCourseSpec {
  seed?: number;
  length?: number;
  halfWidth?: number;
  hatStyle?: HatStyle;
  stretches?: StretchSpan[];
  /** Anything not covered is packed, as in the real course. Omit for all powder. */
  patches?: TerrainPatch[];
  ramps?: Ramp[];
  things?: TestThing[];
}

/** A full-width patch of one surface, the usual starting point for a test course. */
export function fullWidthPatch(
  surface: Surface,
  s0: number,
  s1: number,
  halfWidth: number = HALF_WIDTH,
): TerrainPatch {
  return { s0, s1, x0: -halfWidth, x1: halfWidth, surface };
}

export function makeCourse(spec: TestCourseSpec = {}): Course {
  const length = spec.length ?? 200;
  const halfWidth = spec.halfWidth ?? HALF_WIDTH;
  const seed = spec.seed ?? 1234;
  const hatStyle = spec.hatStyle ?? 'bobble';

  const stretches = spec.stretches ?? defaultStretches(length);

  const rawPatches = spec.patches ?? [fullWidthPatch('powder', 0, length, halfWidth)];
  const patches = splitPatches(rawPatches);

  const things: PlacedThing[] = [...(spec.things ?? [])]
    .sort((a, b) => a.s - b.s)
    .map((thing, id) => ({ id, kind: thing.kind, s: thing.s, x: thing.x, rot: thing.rot ?? 0 }));

  const ramps = [...(spec.ramps ?? [])].sort((a, b) => a.s - b.s);

  return { seed, length, halfWidth, stretches, patches, ramps, things, hatStyle };
}

function defaultStretches(length: number): StretchSpan[] {
  const step = length / STRETCHES.length;
  return STRETCHES.map((stretch, i) => ({
    stretch,
    s0: i * step,
    s1: i === STRETCHES.length - 1 ? length : (i + 1) * step,
  }));
}

/** The contract says no patch is longer than MAX_PATCH_LENGTH; split any test shortcut. */
function splitPatches(patches: TerrainPatch[]): TerrainPatch[] {
  const out: TerrainPatch[] = [];
  for (const patch of patches) {
    for (let s0 = patch.s0; s0 < patch.s1; s0 += MAX_PATCH_LENGTH) {
      out.push({ ...patch, s0, s1: Math.min(patch.s1, s0 + MAX_PATCH_LENGTH) });
    }
  }
  return out.sort((a, b) => a.s0 - b.s0);
}
