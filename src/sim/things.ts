// Every thing on the slope (design docs/DESIGN.md §4). `size` is the collision radius in
// metres and the scale the renderer draws the thing at (a long thing such as a log or bench
// may be drawn up to 2× longer along one axis, never larger in its collision circle).
//
// Sizes are tied to STEP_RADII by construction, so each family turns from a bump into a
// pickup exactly at its size step:
//   small  ≤ SCOOP_RATIO × START_RADIUS        scooped from the very start (Snowball)
//   medium ≤ SCOOP_RATIO × STEP_RADII[0]       scooped from Big Ball
//   large  ≤ SCOOP_RATIO × STEP_RADII[1]       scooped from Boulder
//   giant  ≤ SCOOP_RATIO × STEP_RADII[2]       scooped from Giant
//   bump   > SCOOP_RATIO × any reachable radius
// Kit pieces are scooped at any size (§4) and are never attached to the ball.

import { SCOOP_RATIO, START_RADIUS, STEP_RADII, sphereVolume } from './constants.js';
import type { Family, KitPiece, ThingKind } from './types.js';

export interface ThingSpec {
  family: Family;
  /** Collision radius in metres. */
  size: number;
  /** Volume added to the ball when scooped, m³ (before PICKUP_VOLUME_FACTOR). */
  volume: number;
  /** Set for the five kit pieces. */
  kit?: KitPiece;
}

const SMALL_MAX = SCOOP_RATIO * START_RADIUS; // 0.05
const MEDIUM_MAX = SCOOP_RATIO * STEP_RADII[0]; // 0.125
const LARGE_MAX = SCOOP_RATIO * STEP_RADII[1]; // 0.25
const GIANT_MAX = SCOOP_RATIO * STEP_RADII[2]; // 0.45

/** Things are not solid snow: a scooped thing adds about a third of its sphere's volume. */
const fill = (size: number) => sphereVolume(size) * 0.35;

function spec(family: Family, size: number, kit?: KitPiece): ThingSpec {
  return kit ? { family, size, volume: fill(size), kit } : { family, size, volume: fill(size) };
}

export const THINGS: Record<ThingKind, ThingSpec> = {
  pinecone: spec('small', SMALL_MAX * 0.9),
  acorn: spec('small', SMALL_MAX * 0.6),
  twig: spec('small', SMALL_MAX * 1.0),
  mitten: spec('small', SMALL_MAX * 0.9),
  stone: spec('small', SMALL_MAX * 0.8),
  bell: spec('small', SMALL_MAX),
  spool: spec('small', SMALL_MAX * 0.95),
  ornament: spec('small', SMALL_MAX),

  log: spec('medium', MEDIUM_MAX * 0.95),
  bucket: spec('medium', MEDIUM_MAX * 0.8),
  sled: spec('medium', MEDIUM_MAX * 1.0),
  crate: spec('medium', MEDIUM_MAX * 0.9),
  hay: spec('medium', MEDIUM_MAX * 0.95),
  thermos: spec('medium', MEDIUM_MAX),
  boot: spec('medium', MEDIUM_MAX * 0.96),
  lantern: spec('medium', MEDIUM_MAX),

  post: spec('large', LARGE_MAX * 0.8),
  bench: spec('large', LARGE_MAX * 0.95),
  bush: spec('large', LARGE_MAX * 0.9),
  sapling: spec('large', LARGE_MAX * 1.0),
  barrel: spec('large', LARGE_MAX),
  shovel: spec('large', LARGE_MAX * 0.96),

  woodCart: spec('giant', GIANT_MAX),
  trailKiosk: spec('giant', GIANT_MAX),

  rock: spec('bump', 1.2),
  pine: spec('bump', 1.4),

  carrot: spec('kit', 0.06, 'carrot'),
  sticks: spec('kit', 0.08, 'sticks'),
  scarf: spec('kit', 0.08, 'scarf'),
  hat: spec('kit', 0.08, 'hat'),
  buttons: spec('kit', 0.06, 'buttons'),
};

export const THING_KINDS = Object.keys(THINGS) as ThingKind[];

/** The kind that carries each kit piece (they share names). */
export const KIT_THING: Record<KitPiece, ThingKind> = {
  carrot: 'carrot',
  sticks: 'sticks',
  scarf: 'scarf',
  hat: 'hat',
  buttons: 'buttons',
};

/** Can a ball of this radius scoop this kind up? (§4: at most half the ball's radius.) */
export function canScoop(radius: number, kind: ThingKind): boolean {
  const thing = THINGS[kind];
  if (thing.family === 'kit') return true;
  if (thing.family === 'bump') return false;
  return thing.size <= SCOOP_RATIO * radius + 1e-9;
}
