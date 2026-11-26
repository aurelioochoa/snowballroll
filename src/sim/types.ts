// Shared shapes for the whole game (design docs/DESIGN.md §12). This file is the contract
// between src/sim, src/data, src/render, src/audio, src/ui and src/save: change it only in
// the scaffold, never inside one worker's unit.
//
// Coordinates. The course is a strip of snow running downhill.
//   s  metres along the course, 0 at the starting ramp, increasing downhill, up to Course.length
//   x  metres across the course, 0 in the middle, negative = left as the player looks downhill
//   y  metres up. groundHeight(s, x) in course-query.ts is the snow surface.
// The renderer maps a sim point (s, x, y) to the Three.js world as (x, y, -s): downhill is -z.

/** What the ball is rolling on. Anything no patch covers is 'packed'. */
export type Surface = 'powder' | 'packed' | 'ice';

/** The four stretches of every course, always in this order (§5). */
export type Stretch = 'wood' | 'garden' | 'pond' | 'meadow';
export const STRETCHES: readonly Stretch[] = ['wood', 'garden', 'pond', 'meadow'];

/** 0 Snowball, 1 Big Ball, 2 Boulder, 3 Giant (§4). */
export type SizeStep = 0 | 1 | 2 | 3;

/** Thing families: which size step first scoops them up. 'bump' things are never scooped. */
export type Family = 'small' | 'medium' | 'large' | 'giant' | 'bump' | 'kit';

export type ThingKind =
  // small: scooped from Snowball
  | 'pinecone'
  | 'acorn'
  | 'twig'
  | 'mitten'
  | 'stone'
  | 'bell'
  | 'spool'
  | 'ornament'
  // medium: scooped from Big Ball
  | 'log'
  | 'bucket'
  | 'sled'
  | 'crate'
  | 'hay'
  | 'thermos'
  | 'boot'
  | 'lantern'
  // large: scooped from Boulder
  | 'post'
  | 'bench'
  | 'bush'
  | 'sapling'
  | 'barrel'
  | 'shovel'
  // giant: scooped from Giant
  | 'woodCart'
  | 'trailKiosk'
  // always bumps
  | 'rock'
  | 'pine'
  // snowman kit pieces: scooped at any size, never attached to the ball
  | 'carrot'
  | 'sticks'
  | 'scarf'
  | 'hat'
  | 'buttons';

export type KitPiece = 'carrot' | 'sticks' | 'scarf' | 'hat' | 'buttons';
export const KIT_PIECES: readonly KitPiece[] = ['carrot', 'sticks', 'scarf', 'hat', 'buttons'];

export type HatStyle = 'bobble' | 'tophat' | 'flowerpot' | 'earmuffs';
export const HAT_STYLES: readonly HatStyle[] = ['bobble', 'tophat', 'flowerpot', 'earmuffs'];

/** Which kit pieces a run found. */
export type KitSet = Record<KitPiece, boolean>;

// ---------------------------------------------------------------------------------------
// The course (built by src/sim/course.ts from src/data/chunks.ts)
// ---------------------------------------------------------------------------------------

/** An axis-aligned rectangle of one surface. Later patches in the array win where they overlap. */
export interface TerrainPatch {
  s0: number;
  s1: number;
  x0: number;
  x1: number;
  surface: Surface;
}

/** A snow kicker. Rolling onto it at |x - ramp.x| <= width / 2 launches the ball (§7a). */
export interface Ramp {
  /** Where the lip is (the launch point). */
  s: number;
  x: number;
  width: number;
  /** Run-up length before the lip, for drawing. */
  length: number;
  /** Airtime in seconds, within RAMP_AIRTIME_MIN..RAMP_AIRTIME_MAX. */
  airtime: number;
}

export interface PlacedThing {
  /** Index of this thing in Course.things; RunState.taken uses the same index. */
  id: number;
  kind: ThingKind;
  s: number;
  x: number;
  /** Yaw in radians, for drawing only. */
  rot: number;
}

export interface StretchSpan {
  stretch: Stretch;
  s0: number;
  s1: number;
}

export interface Course {
  seed: number;
  /** Total length in metres; the finish line is at `length - FINISH_RUNOUT`. */
  length: number;
  /** Playable half width in metres; soft snowbanks lie beyond ±halfWidth. */
  halfWidth: number;
  /** The four stretches in order, contiguous, covering 0..length. */
  stretches: StretchSpan[];
  /** Sorted by s0. No patch is longer than MAX_PATCH_LENGTH. */
  patches: TerrainPatch[];
  /** Sorted by s. */
  ramps: Ramp[];
  /** Sorted by s; things[i].id === i. Exactly one of each KitPiece. */
  things: PlacedThing[];
  /** The style of this run's hat kit piece. */
  hatStyle: HatStyle;
}

// ---------------------------------------------------------------------------------------
// The ball and the run (src/sim/ball.ts, src/sim/run.ts)
// ---------------------------------------------------------------------------------------

/** A quaternion [x, y, z, w] in the sim's world frame (x across, y up, z = -s). */
export type Quat = [number, number, number, number];

/** A scooped thing stuck on the ball's surface. */
export interface Attached {
  kind: ThingKind;
  /** Unit vector in the ball's LOCAL frame where it sits (rotate by BallState.quat for world). */
  dir: [number, number, number];
  /** Yaw of the thing about `dir`, for drawing variety. */
  spin: number;
  /** Ball radius when it was scooped; it sinks out of sight as the ball grows (SINK_RATIO). */
  radiusAtPickup: number;
}

export interface BallState {
  /** Position along and across the course, metres. */
  s: number;
  x: number;
  /** Height of the ball's lowest point above the snow surface; 0 unless airborne. */
  air: number;
  /** Downhill speed (m/s, ds/dt) and sideways speed (m/s, dx/dt). */
  vs: number;
  vx: number;
  /** Vertical speed while airborne. */
  vy: number;
  radius: number;
  /** Volume in m³; radius is always the sphere radius of this volume. */
  volume: number;
  airborne: boolean;
  /** Seconds of bump grace left (no new bump while > 0). */
  grace: number;
  /** 0..1, how much of the last bump's speed loss is still in effect. */
  slow: number;
  /** Orientation, rolled by motion; render applies it to the ball mesh and attached things. */
  quat: Quat;
}

export type Phase = 'ready' | 'rolling' | 'finishing' | 'done';

export type RunEvent =
  | { type: 'start' }
  | { type: 'pickup'; thingId: number; kind: ThingKind }
  | { type: 'kit'; thingId: number; piece: KitPiece }
  | { type: 'bump'; thingId: number; kind: ThingKind; volumeLost: number }
  | { type: 'bank'; side: -1 | 1 }
  | { type: 'step'; step: SizeStep }
  | { type: 'takeoff' }
  | { type: 'land' }
  | { type: 'stretch'; stretch: Stretch }
  | { type: 'finish' }
  | { type: 'stopped' };

export interface RunOptions {
  gentle: boolean;
}

export interface RunState {
  course: Course;
  options: RunOptions;
  phase: Phase;
  /** Seconds since the first input (0 in 'ready'). */
  t: number;
  ball: BallState;
  /** Per Course.things index: 0 still on the slope, 1 scooped up. */
  taken: Uint8Array;
  /** Newest last. Kit pieces are never attached. */
  attached: Attached[];
  kit: KitSet;
  sizeStep: SizeStep;
  stretch: Stretch;
  bumps: number;
  pickups: number;
  /** Events produced by the most recent stepRun call (cleared at the start of each step). */
  events: RunEvent[];
}

/** What the results card and the save need from a finished run. */
export interface RunResult {
  seed: number;
  radius: number;
  /** Snowman height in metres (snowmanHeight(radius)). */
  height: number;
  kit: KitSet;
  hatStyle: HatStyle | null;
  bumps: number;
  pickups: number;
}

// ---------------------------------------------------------------------------------------
// Saved snowmen (src/save/save.ts)
// ---------------------------------------------------------------------------------------

export interface SnowmanRecord {
  /** Metres, rounded to 0.01. */
  height: number;
  /** Bit i set = KIT_PIECES[i] found. */
  kit: number;
  /** null when the hat was not found. */
  hat: HatStyle | null;
}
