// Course generator: assembles a Course from the chunk library (design §B).
// Pure, deterministic given (seed). No Three.js or DOM.

import { COURSE_LENGTH, FINISH_RUNOUT, HALF_WIDTH, MAX_PATCH_LENGTH, RAMP_AIRTIME_MAX, RAMP_AIRTIME_MIN, START_CLEAR, STRETCH_LENGTHS } from './constants.js';
import { THINGS } from './things.js';
import { SeededRandom } from './random.js';
import type { Chunk } from '../data/chunks.js';
import { INTRO, CHUNKS } from '../data/chunks.js';
import type {
  Course,
  PlacedThing,
  Ramp,
  Stretch,
  StretchSpan,
  Surface,
  TerrainPatch,
  ThingKind,
  HatStyle,
} from './types.js';
import { HAT_STYLES, STRETCHES } from './types.js';

interface Collectors {
  patches: TerrainPatch[];
  things: Array<{ kind: ThingKind; s: number; x: number; rot: number }>;
  ramps: Ramp[];
}

const STRETCH_START = {} as Record<Stretch, number>;
const STRETCH_END = {} as Record<Stretch, number>;
{
  let c = 0;
  for (const st of STRETCHES) {
    STRETCH_START[st] = c;
    c += STRETCH_LENGTHS[st];
    STRETCH_END[st] = c;
  }
}

function placeChunk(
  chunk: Chunk,
  offset: number,
  stretchEnd: number,
  mirror: boolean,
  col: Collectors,
): void {
  for (const p of chunk.patches) {
    const s0 = offset + p.s0;
    const s1 = offset + p.s1;
    if (s0 >= stretchEnd) continue;
    const e = Math.min(s1, stretchEnd);
    if (e <= s0) continue;
    let x0 = p.x0;
    let x1 = p.x1;
    if (mirror) {
      const nx0 = -p.x1;
      const nx1 = -p.x0;
      x0 = nx0;
      x1 = nx1;
    }
    if (x0 > x1) {
      const t = x0;
      x0 = x1;
      x1 = t;
    }
    col.patches.push({ s0, s1: e, x0, x1, surface: p.surface });
  }
  for (const t of chunk.things) {
    const s = offset + t.s;
    if (s < 0 || s >= stretchEnd) continue;
    const x = mirror ? -t.x : t.x;
    col.things.push({ kind: t.kind, s, x, rot: t.rot ?? 0 });
  }
  if (chunk.ramps) {
    for (const r of chunk.ramps) {
      const s = offset + r.s;
      if (s < 0 || s >= stretchEnd) continue;
      const x = mirror ? -r.x : r.x;
      col.ramps.push({ s, x, width: r.width, length: r.length, airtime: r.airtime });
    }
  }
}

function splitPatches(patches: TerrainPatch[]): TerrainPatch[] {
  const out: TerrainPatch[] = [];
  for (const p of patches) {
    let s = p.s0;
    while (s < p.s1 - 1e-9) {
      const e = Math.min(s + MAX_PATCH_LENGTH, p.s1);
      if (e <= s) break;
      out.push({ s0: s, s1: e, x0: p.x0, x1: p.x1, surface: p.surface });
      s = e;
    }
  }
  return out;
}

function thingSize(kind: ThingKind): number {
  return THINGS[kind].size;
}

function isBumpFamily(kind: ThingKind): boolean {
  return THINGS[kind].family === 'bump';
}

function euclidDist(s1: number, x1: number, s2: number, x2: number): number {
  const ds = s1 - s2;
  const dx = x1 - x2;
  return Math.sqrt(ds * ds + dx * dx);
}

function clearanceOkWithKind(
  s: number,
  x: number,
  kind: ThingKind,
  things: Collectors['things'],
): boolean {
  const size = thingSize(kind);
  for (const t of things) {
    if (THINGS[t.kind].family === 'kit') continue;
    const d = euclidDist(s, x, t.s, t.x);
    const gap = isBumpFamily(t.kind) ? 1.5 : 0.8;
    if (d < THINGS[t.kind].size + size + gap) return false;
  }
  return true;
}

function placeKitPieces(
  rng: SeededRandom,
  col: Collectors,
): void {
  const woodEnd = STRETCH_END.wood;
  const gardenStart = STRETCH_START.garden;
  const gardenEnd = STRETCH_END.garden;
  const pondStart = STRETCH_START.pond;
  const pondEnd = STRETCH_END.pond;
  const meadowStart = STRETCH_START.meadow;

  const placed: Array<{ kind: ThingKind; s: number; x: number }> = [];

  function findSpot(
    kind: ThingKind,
    sMin: number,
    sMax: number,
    xStart: number,
    prev: { s: number; x: number } | null,
  ): { s: number; x: number } {
    const xs0: number[] = [];
    let x = xStart;
    const stepX = xStart >= 0 ? -0.5 : 0.5;
    while (Math.abs(x) <= HALF_WIDTH - 1.5 + 1e-9) {
      xs0.push(x);
      x += stepX;
      if (xs0.length > 60) break;
    }
    xs0.push(0);
    for (let s = sMin; s <= sMax; s += 1) {
      for (const xc of xs0) {
        const xcc = Math.max(-(HALF_WIDTH - 1.5), Math.min(HALF_WIDTH - 1.5, xc));
        if (Math.abs(xcc) > HALF_WIDTH - 1.5 + 1e-9) continue;
        if (prev) {
          const ds = s - prev.s;
          if (ds <= 0) continue;
          if (Math.abs(xcc - prev.x) > 0.25 * ds + 1e-9) continue;
        }
        // Never on the groomed track: a ball that is not steered should not dress its snowman.
        if (Math.abs(xcc) < KIT_MIN_X - 1e-9) continue;
        if (!clearanceOkWithKind(s, xcc, kind, col.things)) continue;
        // clear zone check for the thing itself
        if (s < START_CLEAR) continue;
        if (s >= COURSE_LENGTH - FINISH_RUNOUT - 5) continue;
        return { s, x: xcc };
      }
    }
    // Fallback: just off the track, on the side the search started from.
    const fallbackS = Math.min(sMax, Math.max(sMin, sMin));
    return { s: fallbackS, x: xStart < 0 ? -KIT_MIN_X : KIT_MIN_X };
  }

  // sticks in wood
  const sticksSpot = findSpot('sticks', START_CLEAR + 5, woodEnd - 5, 0, null);
  placed.push({ kind: 'sticks', ...sticksSpot });

  // carrot early in garden, near edge
  const edgeSign = rng.next() < 0.5 ? -1 : 1;
  const carrotXStart = edgeSign * (HALF_WIDTH - 2);
  const carrotSpot = findSpot('carrot', gardenStart, gardenStart + 40, carrotXStart, placed[placed.length - 1]!);
  placed.push({ kind: 'carrot', ...carrotSpot });

  // scarf later in garden
  const scarfSpot = findSpot('scarf', gardenStart + 80, gardenEnd - 10, -carrotXStart * 0.5, placed[placed.length - 1]!);
  placed.push({ kind: 'scarf', ...scarfSpot });

  // buttons in pond
  const buttonsSpot = findSpot('buttons', pondStart + 20, pondEnd - 20, 0, placed[placed.length - 1]!);
  placed.push({ kind: 'buttons', ...buttonsSpot });

  // hat in meadow before finish line
  const hatSpot = findSpot('hat', meadowStart + 20, COURSE_LENGTH - FINISH_RUNOUT - 6, 0, placed[placed.length - 1]!);
  placed.push({ kind: 'hat', ...hatSpot });

  for (const p of placed) {
    col.things.push({ kind: p.kind, s: p.s, x: p.x, rot: 0 });
  }
}

function hasFreeInterval(intervals: Array<[number, number]>, need: number): boolean {
  if (intervals.length === 0) {
    return 2 * HALF_WIDTH >= need;
  }
  const sorted = intervals.slice().sort((a, b) => a[0] - b[0]);
  const leftBound = -HALF_WIDTH;
  const rightBound = HALF_WIDTH;
  let cur = leftBound;
  for (const [a, b] of sorted) {
    const lo = Math.max(a, leftBound);
    const hi = Math.min(b, rightBound);
    if (lo > cur + 1e-9) {
      if (lo - cur >= need - 1e-9) return true;
    }
    if (hi > cur) cur = hi;
  }
  if (rightBound - cur >= need - 1e-9) return true;
  return false;
}

function noWallOk(things: Collectors['things']): boolean {
  for (let w = 0; w < COURSE_LENGTH; w += 2) {
    const lo = w;
    const hi = w + 2;
    // bump family alone
    {
      const intervals: Array<[number, number]> = [];
      for (const t of things) {
        if (!isBumpFamily(t.kind)) continue;
        if (t.s < lo || t.s >= hi) continue;
        const half = thingSize(t.kind) * 0.85 + 0.4;
        intervals.push([t.x - half, t.x + half]);
      }
      if (!hasFreeInterval(intervals, 3.0)) return false;
    }
    // Everything that a starting ball cannot scoop.
    {
      const intervals: Array<[number, number]> = [];
      for (const t of things) {
        const fam = THINGS[t.kind].family;
        if (fam === 'small' || fam === 'kit') continue;
        if (t.s < lo || t.s >= hi) continue;
        const half = thingSize(t.kind) * 0.85 + 0.4;
        intervals.push([t.x - half, t.x + half]);
      }
      if (!hasFreeInterval(intervals, 1.6)) return false;
    }
  }
  return true;
}

export function generateCourse(seed: number): Course {
  // Try a few deterministic variants if constraints fail.
  for (let attempt = 0; attempt < 8; attempt++) {
    const rng = new SeededRandom(seed ^ (attempt * 0x9e3779b9));
    const course = buildCourse(seed, rng);
    if (validateFull(course)) {
      return course;
    }
  }
  // Last attempt returned anyway
  const rng = new SeededRandom(seed);
  return buildCourse(seed, rng);
}

/**
 * A groomed sled track runs down the middle after the authored opening: packed snow with no
 * powder, ice or loose things on it. A ball that is never steered rides it and builds a
 * small snowman; leaving it for the powder is the whole skill (§7b).
 */
export const TRACK_HALF = 1.2;
const KIT_MIN_X = 2.5;

function groomTrack(col: Collectors): void {
  const from = INTRO.length;
  const patches: TerrainPatch[] = [];
  for (const p of col.patches) {
    if (p.surface === 'packed' || p.s0 < from || p.x1 <= -TRACK_HALF || p.x0 >= TRACK_HALF) {
      patches.push(p);
      continue;
    }
    if (p.x0 < -TRACK_HALF) patches.push({ ...p, x1: -TRACK_HALF });
    if (p.x1 > TRACK_HALF) patches.push({ ...p, x0: TRACK_HALF });
  }
  col.patches = patches;
  col.things = col.things.filter(
    (t) => t.s < from || THINGS[t.kind].family === 'kit' || Math.abs(t.x) >= TRACK_HALF + THINGS[t.kind].size,
  );
}

/**
 * Two ribbons of fresh powder weave down either side of the track from the garden to the
 * finish, with gaps that make a kid switch sides. They are the lines worth steering for
 * (§4); in the pond they only run where there is no ice.
 */
const RIBBON_SEGMENT = 2;
const RIBBON_HALF_WIDTH = 1.4;

function layRibbons(rng: SeededRandom, col: Collectors): void {
  const from = INTRO.length;
  const to = COURSE_LENGTH - FINISH_RUNOUT;
  const ice = col.patches.filter((p) => p.surface === 'ice');
  for (const side of [-1, 1]) {
    const phase = rng.next() * Math.PI * 2;
    const wave = 26 + rng.next() * 12;
    let gapLeft = 0;
    for (let s0 = from; s0 < to; s0 += RIBBON_SEGMENT) {
      // Every 16 m, a one-in-five chance of a gap 8–16 m long.
      if (gapLeft <= 0 && (s0 - from) % 16 === 0 && rng.next() < 0.2) gapLeft = 8 + Math.floor(rng.next() * 3) * 4;
      if (gapLeft > 0) {
        gapLeft -= RIBBON_SEGMENT;
        continue;
      }
      const s1 = Math.min(to, s0 + RIBBON_SEGMENT);
      const centre = side * (4.6 + 2.4 * Math.sin((s0 + RIBBON_SEGMENT / 2) / wave + phase));
      const x0 = centre - RIBBON_HALF_WIDTH;
      const x1 = centre + RIBBON_HALF_WIDTH;
      if (ice.some((p) => p.s0 < s1 && p.s1 > s0 && p.x0 < x1 && p.x1 > x0)) continue;
      col.patches.push({ s0, s1, x0, x1, surface: 'powder' });
    }
  }
}

const PICKUP_ZONES: readonly { from: number; to: number; spacing: number; kinds: readonly ThingKind[] }[] = [
  { from: 68, to: 150, spacing: 8, kinds: ['bell', 'spool', 'ornament'] },
  { from: 166, to: 393, spacing: 9, kinds: ['thermos', 'boot', 'lantern', 'spool', 'barrel'] },
  { from: 407, to: 611, spacing: 10, kinds: ['bell', 'lantern', 'shovel', 'barrel', 'woodCart'] },
  { from: 627, to: 752, spacing: 8, kinds: ['ornament', 'thermos', 'shovel', 'woodCart', 'trailKiosk'] },
];

/** Side routes give bigger balls something new to pick up without closing the easy line. */
function placeExtraPickups(seed: number, col: Collectors): void {
  const rng = new SeededRandom(seed ^ 0x47a5916b);
  for (const zone of PICKUP_ZONES) {
    const firstKind = Math.floor(rng.next() * zone.kinds.length);
    let slot = 0;
    for (let s = zone.from; s < zone.to; s += zone.spacing, slot++) {
      const kind = zone.kinds[(firstKind + slot) % zone.kinds.length]!;
      const size = THINGS[kind].size;
      const at = s + rng.next() * 1.4;
      const side = rng.next() < 0.5 ? 1 : -1;
      const firstLane = 2.8 + rng.next() * 3.8;
      for (const x of [side * firstLane, -side * firstLane, side * 7.1, -side * 7.1]) {
        const clearOfThings = col.things.every((thing) => {
          const other = THINGS[thing.kind];
          return euclidDist(at, x, thing.s, thing.x) >= size + other.size + (other.family === 'bump' ? 1.5 : 0.82);
        });
        if (!clearOfThings) continue;
        const nearRamp = col.ramps.some((ramp) => at >= ramp.s - ramp.length - 2 && at <= ramp.s + 4
          && Math.abs(x - ramp.x) <= ramp.width / 2 + size + 0.7);
        if (nearRamp) continue;
        col.things.push({ kind, s: at, x, rot: (rng.next() - 0.5) * 0.9 });
        break;
      }
    }
  }
}

function buildCourse(seed: number, rng: SeededRandom): Course {
  const stretches: StretchSpan[] = [];
  let c = 0;
  for (const st of STRETCHES) {
    const len = STRETCH_LENGTHS[st];
    stretches.push({ stretch: st, s0: c, s1: c + len });
    c += len;
  }

  const col: Collectors = { patches: [], things: [], ramps: [] };

  // INTRO first, no mirror.
  placeChunk(INTRO, STRETCH_START.wood, STRETCH_END.wood, false, col);

  // Fill wood rest.
  let pos = STRETCH_START.wood + INTRO.length;
  const woodChunks = CHUNKS.filter((ch) => ch.stretch === 'wood');
  while (pos < STRETCH_END.wood) {
    const chunk = rng.weighted(woodChunks, (ch) => ch.weight);
    const mirror = rng.next() < 0.5;
    placeChunk(chunk, pos, STRETCH_END.wood, mirror, col);
    pos += chunk.length;
    if (pos >= STRETCH_END.wood) break;
    // safety: avoid infinite loop
    if (chunk.length <= 0) break;
  }

  // Other stretches.
  for (const st of ['garden', 'pond', 'meadow'] as Stretch[]) {
    const sStart = STRETCH_START[st];
    const sEnd = STRETCH_END[st];
    const chunks = CHUNKS.filter((ch) => ch.stretch === st);
    let p = sStart;
    while (p < sEnd) {
      const chunk = rng.weighted(chunks, (ch) => ch.weight);
      const mirror = rng.next() < 0.5;
      placeChunk(chunk, p, sEnd, mirror, col);
      p += chunk.length;
      if (p >= sEnd) break;
      if (chunk.length <= 0) break;
    }
  }

  // Clear zones: remove things/ramps in clear zones.
  col.things = col.things.filter((t) => !(t.s < START_CLEAR || t.s >= COURSE_LENGTH - FINISH_RUNOUT - 5));
  col.ramps = col.ramps.filter((r) => !(r.s < START_CLEAR || r.s >= COURSE_LENGTH - FINISH_RUNOUT - 5));

  layRibbons(rng, col);
  groomTrack(col);

  // Place kit pieces.
  placeKitPieces(rng, col);

  // Ramps: clamp airtime, width; ensure count 2-5.
  for (const r of col.ramps) {
    if (r.width > 4) r.width = 4;
    if (r.airtime < RAMP_AIRTIME_MIN) r.airtime = RAMP_AIRTIME_MIN;
    if (r.airtime > RAMP_AIRTIME_MAX) r.airtime = RAMP_AIRTIME_MAX;
  }
  // Remove ramps within 15m of a kit piece.
  const kitThings = col.things.filter((t) => THINGS[t.kind].family === 'kit');
  col.ramps = col.ramps.filter((r) => {
    for (const k of kitThings) {
      const ds = Math.abs(r.s - k.s);
      // if close in s, remove; use 15m along s as rule
      if (ds < 15) return false;
    }
    return true;
  });
  // Ensure at least 2 ramps: add if needed, keeping them clear of things and kit pieces.
  let attempts = 0;
  while (col.ramps.length < 2 && attempts < 50) {
    attempts++;
    const s = 200 + attempts * 10;
    if (s >= COURSE_LENGTH - FINISH_RUNOUT - 5) break;
    if (s < START_CLEAR) continue;
    let ok = true;
    for (const k of kitThings) if (Math.abs(s - k.s) < 15) ok = false;
    if (!ok) continue;
    // clear of any thing by >= 2 m
    for (const t of col.things) {
      const d = euclidDist(s, 0, t.s, t.x);
      if (d < THINGS[t.kind].size + 2) { ok = false; break; }
    }
    if (!ok) continue;
    col.ramps.push({ s, x: 0, width: 3, length: 6, airtime: 0.8 });
  }
  // Ensure at most 5 ramps.
  if (col.ramps.length > 5) {
    col.ramps = col.ramps.slice(0, 5);
  }

  placeExtraPickups(seed, col);

  // Split patches.
  col.patches = splitPatches(col.patches);

  // Sort patches by s0.
  col.patches.sort((a, b) => (a.s0 - b.s0) || (a.x0 - b.x0));
  col.ramps.sort((a, b) => a.s - b.s);
  col.things.sort((a, b) => (a.s - b.s) || (a.x - b.x));

  // Assign ids.
  const things: PlacedThing[] = col.things.map((t, i) => ({
    id: i,
    kind: t.kind,
    s: t.s,
    x: t.x,
    rot: t.rot,
  }));

  // hatStyle
  const hatStyle = HAT_STYLES[Math.floor(rng.next() * HAT_STYLES.length)] as HatStyle;

  const course: Course = {
    seed,
    length: COURSE_LENGTH,
    halfWidth: HALF_WIDTH,
    stretches,
    patches: col.patches,
    ramps: col.ramps,
    things,
    hatStyle,
  };
  return course;
}

function woodPowderShare(course: Course): number {
  const s0 = STRETCH_START.wood;
  const s1 = STRETCH_END.wood;
  let iceOrPowder = 0;
  for (const p of course.patches) {
    const a = Math.max(p.s0, s0);
    const b = Math.min(p.s1, s1);
    if (b <= a) continue;
    if (p.surface !== 'powder') continue;
    const w = Math.max(0, Math.min(p.x1, HALF_WIDTH) - Math.max(p.x0, -HALF_WIDTH));
    iceOrPowder += (b - a) * w;
  }
  const area = (s1 - s0) * (2 * HALF_WIDTH);
  return iceOrPowder / area;
}

function countThingsInStretch(course: Course, stretch: Stretch, familyOrSize: 'small' | 'medium' | 'large'): number {
  const s0 = STRETCH_START[stretch];
  const s1 = STRETCH_END[stretch];
  let n = 0;
  for (const t of course.things) {
    if (t.s < s0 || t.s >= s1) continue;
    const fam = THINGS[t.kind].family;
    if (familyOrSize === 'small' && fam === 'small') n++;
    if (familyOrSize === 'medium' && fam === 'medium') n++;
    if (familyOrSize === 'large' && fam === 'large') n++;
  }
  return n;
}

function pondIceShare(course: Course): number {
  const s0 = STRETCH_START.pond;
  const s1 = STRETCH_END.pond;
  let ice = 0;
  for (const p of course.patches) {
    const a = Math.max(p.s0, s0);
    const b = Math.min(p.s1, s1);
    if (b <= a) continue;
    if (p.surface !== 'ice') continue;
    const x0 = Math.max(p.x0, -HALF_WIDTH);
    const x1 = Math.min(p.x1, HALF_WIDTH);
    const w = Math.max(0, x1 - x0);
    ice += (b - a) * w;
  }
  const area = (s1 - s0) * (2 * HALF_WIDTH);
  return ice / area;
}

function pondCorridorOk(course: Course): boolean {
  const s0 = STRETCH_START.pond;
  const s1 = STRETCH_END.pond;
  for (let s = s0; s < s1; s += 1) {
    // find max free interval of non-ice across x
    const iceIntervals: Array<[number, number]> = [];
    for (const p of course.patches) {
      if (p.surface !== 'ice') continue;
      if (!(p.s0 <= s && s < p.s1)) continue;
      iceIntervals.push([Math.max(p.x0, -HALF_WIDTH), Math.min(p.x1, HALF_WIDTH)]);
    }
    const sorted = iceIntervals.sort((a, b) => a[0] - b[0]);
    let cur = -HALF_WIDTH;
    let maxFree = 0;
    for (const [a, b] of sorted) {
      const lo = Math.max(a, -HALF_WIDTH);
      if (lo > cur) maxFree = Math.max(maxFree, lo - cur);
      cur = Math.max(cur, Math.min(b, HALF_WIDTH));
    }
    if (HALF_WIDTH - cur > maxFree) maxFree = HALF_WIDTH - cur;
    if (maxFree < 3) return false;
  }
  return true;
}

function validateFull(course: Course): boolean {
  if (course.things.length > 1200) return false;
  const things = course.things.map((t) => ({ kind: t.kind, s: t.s, x: t.x, rot: t.rot }));
  if (!noWallOk(things)) return false;

  // pond ice
  const share = pondIceShare(course);
  if (share < 0.25 || share > 0.5) return false;
  if (!pondCorridorOk(course)) return false;

  // content counts
  let woodSmall = 0;
  for (const st of ['wood'] as Stretch[]) {
    woodSmall += countThingsInStretch(course, st, 'small');
  }
  if (woodSmall < 40) return false;
  if (woodPowderShare(course) < 0.25) return false;

  let gardenMedium = 0;
  gardenMedium += countThingsInStretch(course, 'garden', 'medium');
  if (gardenMedium < 15) return false;

  let largeCount = 0;
  largeCount += countThingsInStretch(course, 'pond', 'large');
  largeCount += countThingsInStretch(course, 'meadow', 'large');
  if (largeCount < 12) return false;

  // ramps
  if (course.ramps.length < 2 || course.ramps.length > 5) return false;
  for (const r of course.ramps) {
    if (r.width > 4) return false;
    if (r.airtime < RAMP_AIRTIME_MIN || r.airtime > RAMP_AIRTIME_MAX) return false;
  }

  // clear zones
  for (const t of course.things) {
    if (t.s < START_CLEAR) return false;
    if (t.s >= COURSE_LENGTH - FINISH_RUNOUT - 5) return false;
  }
  for (const r of course.ramps) {
    if (r.s < START_CLEAR) return false;
    if (r.s >= COURSE_LENGTH - FINISH_RUNOUT - 5) return false;
  }

  return true;
}


