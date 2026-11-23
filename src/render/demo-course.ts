// Hand-made demo course and scripted fake run state. The renderer does not import
// src/sim/run.ts or src/sim/course.ts (those belong to other waves); it only needs a
// Course and a RunState-shaped object, both built here deterministically.
import type { Course, RunState, BallState, KitSet, Attached, Phase, PlacedThing, KitPiece, StretchSpan, ThingKind } from '../sim/types.js';
import { KIT_PIECES } from '../sim/types.js';
import { THINGS, canScoop, KIT_THING } from '../sim/things.js';
import { HALF_WIDTH, COURSE_LENGTH, STRETCH_LENGTHS, START_RADIUS, sphereVolume, MAX_ATTACHED } from '../sim/constants.js';
import { groundHeight } from '../sim/course-query.js';
import { hashPosition } from '../sim/random.js';

const L = STRETCH_LENGTHS;
const STRETCHES: StretchSpan[] = [
  { stretch: 'wood', s0: 0, s1: L.wood },
  { stretch: 'garden', s0: L.wood, s1: L.wood + L.garden },
  { stretch: 'pond', s0: L.wood + L.garden, s1: L.wood + L.garden + L.pond },
  { stretch: 'meadow', s0: L.wood + L.garden + L.pond, s1: COURSE_LENGTH },
];

const RADIUS_END = 1.6;
const ROLL_SPEED = 8;
const FLIGHT = 0.4; // seconds a pickup takes to fly onto the ball

export function makeDemoCourse(): Course {
  const patches = [
    // glittering powder strip down the middle
    { s0: 0, s1: COURSE_LENGTH, x0: -4, x1: 4, surface: 'powder' as const },
    // garden edges get a little extra powder
    { s0: L.wood, s1: L.wood + L.garden, x0: -HALF_WIDTH, x1: -4, surface: 'powder' as const },
    { s0: L.wood, s1: L.wood + L.garden, x0: 4, x1: HALF_WIDTH, surface: 'powder' as const },
    // frozen pond: ice in the middle, packed snowbanks around
    { s0: L.wood + L.garden, s1: L.wood + L.garden + L.pond, x0: -3.5, x1: 3.5, surface: 'ice' as const },
  ];
  const ramps = [
    { s: 140, x: 0, width: 6, length: 12, airtime: 0.8 },
    { s: 520, x: -2.5, width: 6, length: 12, airtime: 0.9 },
  ];
  const raw = [
    // --- Pine Wood ---
    { kind: 'pinecone', s: 6, x: 0, rot: 0 },
    { kind: 'twig', s: 15, x: -2, rot: 0.4 },
    { kind: 'pinecone', s: 25, x: -2, rot: -0.3 },
    { kind: 'acorn', s: 40, x: -3, rot: 0.2 },
    { kind: 'mitten', s: 55, x: -2.5, rot: 0.5 },
    { kind: 'pinecone', s: 60, x: 2, rot: -0.2 },
    { kind: 'twig', s: 80, x: 1, rot: 0.1 },
    { kind: 'pinecone', s: 95, x: -1.5, rot: 0.3 },
    { kind: 'stone', s: 100, x: 2.5, rot: 0 },
    { kind: 'hat', s: 110, x: 1.5, rot: 0 },
    { kind: 'acorn', s: 130, x: 3, rot: -0.1 },
    { kind: 'rock', s: 135, x: 3.5, rot: 0 },      // bump
    { kind: 'stone', s: 150, x: -2, rot: 0.2 },
    { kind: 'pine', s: 70, x: 11.5, rot: 0 },       // scenery beyond the bank
    { kind: 'pine', s: 140, x: -12.5, rot: 0 },
    // --- Garden Gate ---
    { kind: 'sapling', s: 170, x: 9, rot: 0 },
    { kind: 'post', s: 200, x: 8.5, rot: 0 },
    { kind: 'scarf', s: 220, x: -2.8, rot: 0 },
    { kind: 'bucket', s: 180, x: 2, rot: 0 },
    { kind: 'bucket', s: 260, x: -2, rot: 0 },
    { kind: 'bench', s: 280, x: 4, rot: 0 },
    { kind: 'carrot', s: 300, x: 2, rot: 0 },
    { kind: 'sled', s: 300, x: -1.5, rot: 0 },
    { kind: 'bush', s: 320, x: -6, rot: 0 },
    { kind: 'crate', s: 340, x: 2.5, rot: 0 },
    { kind: 'post', s: 360, x: -8.5, rot: 0 },
    { kind: 'hay', s: 380, x: -1, rot: 0 },
    // --- Frozen Pond ---
    { kind: 'sticks', s: 450, x: 0.5, rot: 0 },
    { kind: 'rock', s: 430, x: 4, rot: 0 },
    { kind: 'pine', s: 500, x: -11, rot: 0 },
    { kind: 'log', s: 530, x: -2, rot: 0.2 },
    { kind: 'buttons', s: 560, x: 0.3, rot: 0 },
    { kind: 'log', s: 590, x: 2.5, rot: -0.3 },
    // --- Meadow run-out ---
    { kind: 'pinecone', s: 640, x: -2, rot: 0 },
    { kind: 'stone', s: 660, x: -4, rot: 0 },
    { kind: 'stone', s: 700, x: 4, rot: 0 },
    { kind: 'pinecone', s: 780, x: 2, rot: 0 },
  ].sort((a, b) => a.s - b.s);

  const placed: PlacedThing[] = raw.map((t, i) => ({ id: i, kind: t.kind as import('../sim/types.js').ThingKind, s: t.s, x: t.x, rot: t.rot }));

  return {
    seed: 42,
    length: COURSE_LENGTH,
    halfWidth: HALF_WIDTH,
    stretches: STRETCHES,
    patches,
    ramps,
    things: placed,
    hatStyle: 'bobble',
  };
}

export function makeDemoMeadow(): import('../sim/types.js').SnowmanRecord[] {
  return [
    { height: 1.4, kit: 0b00101, hat: 'bobble' },
    { height: 2.1, kit: 0b11111, hat: 'tophat' },
    { height: 1.8, kit: 0b01010, hat: null },
    { height: 2.4, kit: 0b11111, hat: 'flowerpot' }, // biggest -> wears the flag
    { height: 1.6, kit: 0b00111, hat: 'earmuffs' },
  ];
}

export function makeGalleryCourse(): Course {
  const kinds = Object.keys(THINGS) as import('../sim/types.js').ThingKind[];
  const raw: { kind: import('../sim/types.js').ThingKind; s: number; x: number; rot: number }[] = [];
  kinds.forEach((kind, i) => {
    raw.push({ kind, s: 8, x: -7 + (i * 14) / (kinds.length - 1), rot: 0 });
  });
  const placed: PlacedThing[] = raw.map((t, id) => ({ id, kind: t.kind, s: t.s, x: t.x, rot: t.rot }));
  return {
    seed: 7,
    length: 60,
    halfWidth: HALF_WIDTH,
    stretches: [{ stretch: 'wood', s0: 0, s1: 60 } as StretchSpan],
    patches: [{ s0: 0, s1: 60, x0: -15, x1: 15, surface: 'powder' as const }],
    ramps: [],
    things: placed,
    hatStyle: 'bobble',
  };
}

function radiusAt(t: number): number {
  return START_RADIUS + (RADIUS_END - START_RADIUS) * Math.min(Math.max(t, 0) / 90, 1);
}

function qMult(a: [number, number, number, number], b: [number, number, number, number]): [number, number, number, number] {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function rollingQuat(t: number, radius: number, vx: number, vs: number): [number, number, number, number] {
  const len = Math.hypot(vx, vs);
  const dx = len > 0 ? vx / len : 0;
  const dz = len > 0 ? vs / len : 0;
  const ax = dz;
  const az = -dx;
  const angle = (ROLL_SPEED * t) / Math.max(radius, 0.05);
  const sa = Math.sin(angle / 2);
  const ca = Math.cos(angle / 2);
  let q: [number, number, number, number] = [ax * sa, 0, az * sa, ca];
  const w = 0.1 * Math.sin(t * 7);
  const sb = Math.sin(w / 2);
  const cb = Math.cos(w / 2);
  q = qMult(q, [dx * sb, 0, -dz * sb, cb]);
  return q;
}

function dirHash(s: number, x: number): [number, number, number] {
  const h1 = hashPosition(s, 0x9e3779b9);
  const h2 = hashPosition(x, 0x27d4eb2d);
  const a = h1 * Math.PI * 2;
  const e = (h2 - 0.5) * 1.0;
  const c = Math.cos(e);
  return [c * Math.sin(a), Math.sin(e), c * Math.cos(a)];
}

export interface RunOut {
  run: RunState;
  events: import('../sim/types.js').RunEvent[];
}

/** Deterministic state at moment t. Ball rolls at 8 m/s, x = 3*sin(t/2), radius grows
 *  0.1 -> 1.6 over 90 s; one nearby thing is attached every 0.5 s. */
export function runStateAt(course: Course, t: number, prevScheduled: number): RunOut {
  const tt = Math.max(0, Math.min(t, 100));
  const done = tt >= 90;
  const s = done ? 720 : Math.min(ROLL_SPEED * tt, 720);
  const x = 3 * Math.sin(tt / 2);
  const radius = done ? RADIUS_END : radiusAt(tt);
  const phase: Phase = tt === 0 ? 'ready' : done ? 'done' : 'rolling';
  const air = 0;
  const vx = done ? 0 : 1.5 * Math.cos(tt / 2);
  const quat = rollingQuat(tt, radius, vx, ROLL_SPEED);
  const ball: BallState = {
    s, x, air, vs: ROLL_SPEED, vx, vy: 0, radius,
    volume: sphereVolume(radius), airborne: false, grace: 0, slow: 0, quat,
  };

  const taken = new Uint8Array(course.things.length);
  const attached: Attached[] = [];
  const kit: KitSet = { carrot: false, sticks: false, scarf: false, hat: false, buttons: false };
  const events: import('../sim/types.js').RunEvent[] = [];

  for (const thing of course.things) {
    const key = thing.kind as KitPiece;
    if (key in KIT_THING && thing.s <= s) kit[KIT_THING[key] as KitPiece] = true;
  }
  if (done) for (const p of KIT_PIECES) kit[p] = true;

  const scheduled = Math.floor(tt / 0.5);
  const localTaken = [...taken] as number[];
  let newThingId: number | null = null;
  let newKind: import('../sim/types.js').ThingKind | null = null;

  for (let k = 1; k <= scheduled; k++) {
    const at = k * 0.5;
    if (at > tt) break;
    const rA = radiusAt(at);
    const sA = Math.min(ROLL_SPEED * at, 720);
    const xA = 3 * Math.sin(at / 2);
    let bestId = -1;
    let bestDist = 8;
    for (let i = 0; i < course.things.length; i++) {
      if (localTaken[i] === 1) continue;
      const kind = course.things[i]!.kind;
      if (kind === 'carrot' || kind === 'sticks' || kind === 'scarf' || kind === 'hat' || kind === 'buttons') continue;
      if (!canScoop(rA, kind)) continue;
      const d = Math.hypot(sA - course.things[i]!.s, xA - course.things[i]!.x);
      if (d < bestDist) { bestDist = d; bestId = i; }
    }
    if (bestId >= 0) {
      localTaken[bestId] = 1;
      const thing = course.things[bestId]!;
      const [dx, dy, dz] = dirHash(sA, xA);
      attached.push({ kind: thing.kind, dir: [dx, dy, dz], spin: hashPosition(sA, xA) * Math.PI * 2, radiusAtPickup: rA });
      if (k === scheduled && scheduled > prevScheduled) { newThingId = bestId; newKind = thing.kind; }
    }
  }

  for (let i = 0; i < course.things.length; i++) taken[i] = localTaken[i]!;

  if (newThingId != null && newKind != null) {
    events.push({ type: 'pickup', thingId: newThingId, kind: newKind });
  }

  const sizeStep: import('../sim/types.js').SizeStep = radius < 0.25 ? 0 : radius < 0.5 ? 1 : radius < 0.9 ? 2 : 3;
  const run: RunState = {
    course,
    options: { gentle: false },
    phase,
    t: tt,
    ball,
    taken,
    attached,
    kit,
    sizeStep,
    stretch: course.stretches[course.stretches.length - 1]!.stretch,
    bumps: 0,
    pickups: attached.length,
    events,
  };
  return { run, events };
}

export function snowmanRunState(course: Course, meadow: import('../sim/types.js').SnowmanRecord[]): RunState {
  const out = runStateAt(course, 90, -1);
  const run = out.run;
  run.phase = 'done';
  run.t = 10;
  run.ball.s = 720;
  run.ball.x = 0;
  run.ball.vs = 0;
  run.ball.vx = 0;
  run.ball.radius = RADIUS_END;
  run.ball.volume = sphereVolume(RADIUS_END);
  for (const p of KIT_PIECES) run.kit[p] = true;
  if (run.attached.length > MAX_ATTACHED) run.attached = run.attached.slice(-MAX_ATTACHED);
  run.events = [];
  run.pickups = run.attached.length;
  return run;
}
