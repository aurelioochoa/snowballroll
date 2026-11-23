// Tuning numbers (design docs/DESIGN.md §4, §5, §7a, §8). The wave-2 tuning unit may change
// the VALUES here to hit the size targets in §12; the NAMES are a contract.

/** Fixed simulation step (§12): 60 Hz. */
export const STEP = 1 / 60;

// --- Course ---------------------------------------------------------------------------
/** Course length in metres (§5). */
export const COURSE_LENGTH = 800;
/** Stretch lengths in course order; they sum to COURSE_LENGTH. */
export const STRETCH_LENGTHS = { wood: 160, garden: 240, pond: 220, meadow: 180 } as const;
/** Playable half width in metres. Snowbanks lie beyond it. */
export const HALF_WIDTH = 9;
/** No terrain patch is longer than this (lets course-query binary-search patches). */
export const MAX_PATCH_LENGTH = 60;
/** The finish line is this far before the end of the course; the ball stops in the run-out. */
export const FINISH_RUNOUT = 40;
/** Things and ramps start this far down the course: the first metres are the starting ramp. */
export const START_CLEAR = 12;
/** Average downhill grade, for groundHeight. */
export const GRADE = 0.22;
/** Grade in the meadow run-out. */
export const MEADOW_GRADE = 0.04;

// --- Ball -----------------------------------------------------------------------------
/** Starting radius: a snowball the size of a big orange. */
export const START_RADIUS = 0.1;
/** Ball radius at which size steps 1, 2 and 3 begin (Big Ball, Boulder, Giant). */
export const STEP_RADII = [0.25, 0.5, 0.9] as const;
/** A thing whose size is at most SCOOP_RATIO × ball radius is scooped; bigger ones bump (§4). */
export const SCOOP_RATIO = 0.5;
/** Growth on powder: dr/ds in m/m, so the radius grows steadily with distance (§7a). */
export const GROWTH_POWDER = 0.003;
/** Packed snow grows at this fraction of powder. Ice and airtime: zero. */
export const GROWTH_PACKED_FACTOR = 0.07;
/** A pickup adds PICKUP_VOLUME_FACTOR × thing.volume to the ball. */
export const PICKUP_VOLUME_FACTOR = 1;

/** Downhill speed: START_SPEED for a new ball, rising with radius to MAX_SPEED (§7a).
 *  Raised about 20 % on 2026-11-23 after the owner's playtest ("a bit faster"); the
 *  sideways speeds and response times below rose with it so the same lines stay reachable. */
export const START_SPEED = 8.5;
export const MAX_SPEED = 17;
/** Radius at which the speed reaches MAX_SPEED. */
export const MAX_SPEED_RADIUS = 1.6;
/** Downhill speed never falls below this (§8, no stuck states). */
export const MIN_SPEED = 3.5;
/** How fast the downhill speed approaches its target, in 1/s. */
export const SPEED_EASE = 1.8;

/** Sideways: top speed and response time for a Snowball and for a Giant (§7a). */
export const LATERAL_SPEED_SMALL = 6;
export const LATERAL_SPEED_GIANT = 4.3;
/** 8 / 60 s: a whole number of sim steps, so one response time is exactly 8 steps. */
export const RESPONSE_SMALL = 8 / 60;
export const RESPONSE_GIANT = 0.36;

// --- Contact --------------------------------------------------------------------------
/** Bumps use a hitbox this fraction of the touching distance (hit boxes smaller than they look). */
export const BUMP_HITBOX = 0.85;
/** Kit pieces are scooped within this extra distance, so they are easy to catch. */
export const KIT_MAGNET = 0.35;
/** A bump costs this fraction of the ball's volume (§7a). */
export const BUMP_VOLUME_LOSS = 0.08;
/** A bump removes this fraction of the downhill speed, regained over BUMP_RECOVERY seconds. */
export const BUMP_SPEED_LOSS = 0.3;
export const BUMP_RECOVERY = 1.0;
/** No second bump within this many seconds. */
export const BUMP_GRACE = 0.5;
/** Sideways speed the ball is thrown off an obstacle with, m/s. */
export const BUMP_BOUNCE = 2.5;
/** Snowbanks push back with this sideways speed and cost nothing. */
export const BANK_BOUNCE = 1.5;

// --- Air ------------------------------------------------------------------------------
export const RAMP_AIRTIME_MIN = 0.6;
export const RAMP_AIRTIME_MAX = 1.0;
export const GRAVITY = 9.8;

// --- Attached things ------------------------------------------------------------------
/** At most this many attached things are kept (oldest dropped first). */
export const MAX_ATTACHED = 64;
/** An attached thing has sunk out of sight once radius > radiusAtPickup × SINK_RATIO. */
export const SINK_RATIO = 2.2;

// --- Gentle (§D) ----------------------------------------------------------------------
export const GENTLE_MAX_SPEED = 10.5;
/** Gentle multiplies the response time by this (30 % faster response). */
export const GENTLE_RESPONSE_FACTOR = 0.7;

// --- Snowman (§8) ---------------------------------------------------------------------
export const SNOWMAN_BODY_RATIO = 0.72;
export const SNOWMAN_HEAD_RATIO = 0.5;
/** Snowmen kept in the meadow (§5). */
export const MEADOW_SIZE = 6;

/** Height of the finished snowman for a base ball of radius r. */
export function snowmanHeight(radius: number): number {
  return 2 * radius * (1 + SNOWMAN_BODY_RATIO + SNOWMAN_HEAD_RATIO);
}

/** The volume of a sphere of radius r, and its inverse. */
export function sphereVolume(radius: number): number {
  return (4 / 3) * Math.PI * radius ** 3;
}
export function sphereRadius(volume: number): number {
  return Math.cbrt((3 * volume) / (4 * Math.PI));
}
