import { describe, it, expect } from 'vitest';
import { generateCourse, TRACK_HALF } from './course.js';
import { CHUNKS } from '../data/chunks.js';
import {
  COURSE_LENGTH,
  FINISH_RUNOUT,
  HALF_WIDTH,
  MAX_PATCH_LENGTH,
  RAMP_AIRTIME_MAX,
  RAMP_AIRTIME_MIN,
  START_CLEAR,
  STEP_RADII,
  STRETCH_LENGTHS,
} from './constants.js';
import { canScoop, THINGS } from './things.js';
import { STRETCHES } from './types.js';
import type { Stretch } from './types.js';
import { surfaceAt } from './course-query.js';

const SEEDS = Array.from({ length: 500 }, (_, i) => i + 1);

function stretchOf(course: ReturnType<typeof generateCourse>, s: number): Stretch {
  for (const sp of course.stretches) if (s < sp.s1) return sp.stretch;
  return course.stretches[course.stretches.length - 1]!.stretch;
}

describe('generateCourse', () => {
  it('is deterministic', () => {
    expect(generateCourse(1)).toEqual(generateCourse(1));
    expect(generateCourse(42)).toEqual(generateCourse(42));
  });

  it('different seeds differ', () => {
    expect(generateCourse(1)).not.toEqual(generateCourse(2));
  });

  it('adds themed side-route pickups without blocking the centre track', () => {
    const newKinds = new Set<string>(['bell', 'spool', 'ornament', 'thermos', 'boot', 'lantern', 'barrel', 'shovel', 'woodCart', 'trailKiosk']);
    for (const seed of [1, 42, 142, 298, 2_578_471_039]) {
      const extra = generateCourse(seed).things.filter((t) => newKinds.has(t.kind));
      expect(extra.length).toBeGreaterThanOrEqual(55);
      expect(new Set(extra.map((t) => t.kind))).toEqual(newKinds);
      for (const item of extra) expect(Math.abs(item.x)).toBeGreaterThan(TRACK_HALF + THINGS[item.kind].size);
    }
    expect(canScoop(STEP_RADII[1], 'woodCart')).toBe(false);
    expect(canScoop(STEP_RADII[1], 'trailKiosk')).toBe(false);
    expect(canScoop(STEP_RADII[2], 'woodCart')).toBe(true);
    expect(canScoop(STEP_RADII[2], 'trailKiosk')).toBe(true);
  });

  it('has at least 6 chunks per stretch in CHUNKS', () => {
    for (const st of STRETCHES) {
      const n = CHUNKS.filter((c) => c.stretch === st).length;
      expect(n).toBeGreaterThanOrEqual(6);
    }
  });

  it('stretches are contiguous, ordered, correct lengths', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      expect(course.length).toBe(COURSE_LENGTH);
      expect(course.halfWidth).toBe(HALF_WIDTH);
      let cursor = 0;
      for (let i = 0; i < STRETCHES.length; i++) {
        const sp = course.stretches[i]!;
        expect(sp.stretch).toBe(STRETCHES[i]);
        expect(sp.s0).toBe(cursor);
        expect(sp.s1 - sp.s0).toBe(STRETCH_LENGTHS[STRETCHES[i]!]);
        cursor = sp.s1;
      }
      expect(cursor).toBe(COURSE_LENGTH);
    }
  });

  it('patches sorted, within bounds, <= MAX_PATCH_LENGTH, |x| <= HALF_WIDTH+2', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      for (let i = 1; i < course.patches.length; i++) {
        expect(course.patches[i]!.s0).toBeGreaterThanOrEqual(course.patches[i - 1]!.s0);
      }
      for (const p of course.patches) {
        expect(p.s1 - p.s0).toBeLessThanOrEqual(MAX_PATCH_LENGTH + 1e-9);
        expect(p.s0).toBeGreaterThanOrEqual(0);
        expect(p.s1).toBeLessThanOrEqual(COURSE_LENGTH + 1e-9);
        expect(Math.abs(p.x0)).toBeLessThanOrEqual(HALF_WIDTH + 2 + 1e-9);
        expect(Math.abs(p.x1)).toBeLessThanOrEqual(HALF_WIDTH + 2 + 1e-9);
      }
    }
  });

  it('things sorted, ids == indices, within ±HALF_WIDTH', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      for (let i = 0; i < course.things.length; i++) {
        expect(course.things[i]!.id).toBe(i);
        if (i > 0) expect(course.things[i]!.s).toBeGreaterThanOrEqual(course.things[i - 1]!.s);
      }
      for (const t of course.things) {
        expect(Math.abs(t.x)).toBeLessThanOrEqual(HALF_WIDTH + 1e-9);
      }
    }
  });

  it('clear zones respected', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      for (const t of course.things) {
        expect(t.s).toBeGreaterThanOrEqual(START_CLEAR);
        expect(t.s).toBeLessThan(COURSE_LENGTH - FINISH_RUNOUT - 5);
      }
      for (const r of course.ramps) {
        expect(r.s).toBeGreaterThanOrEqual(START_CLEAR);
        expect(r.s).toBeLessThan(COURSE_LENGTH - FINISH_RUNOUT - 5);
      }
    }
  });

  it('exactly one of each kit piece in right stretch with clearance and reachability', () => {
    const kitKinds = ['carrot', 'sticks', 'scarf', 'hat', 'buttons'] as const;
    const stretchFor: Record<string, Stretch> = {
      sticks: 'wood',
      carrot: 'garden',
      scarf: 'garden',
      buttons: 'pond',
      hat: 'meadow',
    };
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      const kitThings = course.things.filter((t) => THINGS[t.kind].family === 'kit');
      expect(kitThings.length).toBe(5);
      for (const k of kitKinds) {
        const matches = kitThings.filter((t) => t.kind === k);
        expect(matches.length).toBe(1);
        const kt = matches[0]!;
        expect(stretchOf(course, kt.s)).toBe(stretchFor[k]);
        expect(Math.abs(kt.x)).toBeLessThanOrEqual(HALF_WIDTH - 1.5 + 1e-9);
      }
      // carrot early in garden
      const carrot = kitThings.find((t) => t.kind === 'carrot')!;
      const gardenStart = course.stretches[1]!.s0;
      expect(carrot.s - gardenStart).toBeLessThanOrEqual(40);
      // reachability sorted by s
      const sorted = kitThings.slice().sort((a, b) => a.s - b.s);
      for (let i = 1; i < sorted.length; i++) {
        const ds = sorted[i]!.s - sorted[i - 1]!.s;
        expect(Math.abs(sorted[i]!.x - sorted[i - 1]!.x)).toBeLessThanOrEqual(0.25 * ds + 1e-9);
      }
      // clearance from any non-kit thing
      const nonKit = course.things.filter((t) => THINGS[t.kind].family !== 'kit');
      for (const kt of kitThings) {
        for (const t of nonKit) {
          const d = Math.hypot(kt.s - t.s, kt.x - t.x);
          const gap = THINGS[t.kind].family === 'bump' ? 1.5 : 0.8;
          expect(d).toBeGreaterThanOrEqual(THINGS[t.kind].size + THINGS[kt.kind].size + gap - 1e-9);
        }
      }
    }
  });

  it('ramps count, width, airtime', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      expect(course.ramps.length).toBeGreaterThanOrEqual(2);
      expect(course.ramps.length).toBeLessThanOrEqual(5);
      for (const r of course.ramps) {
        expect(r.width).toBeLessThanOrEqual(4 + 1e-9);
        expect(r.airtime).toBeGreaterThanOrEqual(RAMP_AIRTIME_MIN - 1e-9);
        expect(r.airtime).toBeLessThanOrEqual(RAMP_AIRTIME_MAX + 1e-9);
      }
      // no ramp within 15m of kit piece
      const kits = course.things.filter((t) => THINGS[t.kind].family === 'kit');
      for (const r of course.ramps) {
        for (const k of kits) {
          expect(Math.abs(r.s - k.s)).toBeGreaterThanOrEqual(15 - 1e-9);
        }
      }
      // fallback ramps at x=0 (s >= 200) are >= 2m clear of any thing
      for (const r of course.ramps) {
        if (r.x !== 0 || r.s < 200) continue;
        for (const t of course.things) {
          const d = Math.hypot(r.s - t.s, r.x - t.x);
          expect(d).toBeGreaterThanOrEqual(2 - 1e-9);
        }
      }
    }
  });

  it('no ramp in central corridor in first 60m', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      for (const r of course.ramps) {
        if (r.s < 60) {
          expect(Math.abs(r.x)).toBeGreaterThanOrEqual(2.5 - 1e-9);
        }
      }
    }
  });

  it('pond ice share and 3m corridor', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      const pond = course.stretches[2]!;
      const pondArea = (pond.s1 - pond.s0) * (2 * HALF_WIDTH);
      let iceArea = 0;
      for (const p of course.patches) {
        if (p.surface !== 'ice') continue;
        const a = Math.max(p.s0, pond.s0);
        const b = Math.min(p.s1, pond.s1);
        if (b <= a) continue;
        const x0 = Math.max(p.x0, -HALF_WIDTH);
        const x1 = Math.min(p.x1, HALF_WIDTH);
        iceArea += (b - a) * Math.max(0, x1 - x0);
      }
      const share = iceArea / pondArea;
      expect(share).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(share).toBeLessThanOrEqual(0.5 + 1e-9);
      // corridor every 1m
      for (let s = pond.s0; s < pond.s1; s += 1) {
        const iv: Array<[number, number]> = [];
        for (const p of course.patches) {
          if (p.surface !== 'ice') continue;
          if (!(p.s0 <= s && s < p.s1)) continue;
          iv.push([Math.max(p.x0, -HALF_WIDTH), Math.min(p.x1, HALF_WIDTH)]);
        }
        iv.sort((a, b) => a[0] - b[0]);
        let cur = -HALF_WIDTH;
        let maxFree = 0;
        for (const [a, b] of iv) {
          const lo = Math.max(a, -HALF_WIDTH);
          if (lo > cur) maxFree = Math.max(maxFree, lo - cur);
          cur = Math.max(cur, Math.min(b, HALF_WIDTH));
        }
        maxFree = Math.max(maxFree, HALF_WIDTH - cur);
        expect(maxFree).toBeGreaterThanOrEqual(3 - 1e-9);
      }
    }
  });

  it('no-wall rules every 2m window', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      for (let w = 0; w < COURSE_LENGTH; w += 2) {
        const lo = w;
        const hi = w + 2;
        // bump alone
        {
          const iv: Array<[number, number]> = [];
          for (const t of course.things) {
            if (THINGS[t.kind].family !== 'bump') continue;
            if (t.s < lo || t.s >= hi) continue;
            const half = THINGS[t.kind].size * 0.85 + 0.4;
            iv.push([t.x - half, t.x + half]);
          }
          // free interval
          iv.sort((a, b) => a[0] - b[0]);
          let cur = -HALF_WIDTH;
          let maxFree = 0;
          for (const [a, b] of iv) {
            const la = Math.max(a, -HALF_WIDTH);
            const hb = Math.min(b, HALF_WIDTH);
            if (la > cur) maxFree = Math.max(maxFree, la - cur);
            if (hb > cur) cur = hb;
          }
          maxFree = Math.max(maxFree, HALF_WIDTH - cur);
          expect(maxFree).toBeGreaterThanOrEqual(3.0 - 1e-9);
        }
        // Everything that a starting ball cannot scoop
        {
          const iv: Array<[number, number]> = [];
          for (const t of course.things) {
            const fam = THINGS[t.kind].family;
            if (fam === 'small' || fam === 'kit') continue;
            if (t.s < lo || t.s >= hi) continue;
            const half = THINGS[t.kind].size * 0.85 + 0.4;
            iv.push([t.x - half, t.x + half]);
          }
          iv.sort((a, b) => a[0] - b[0]);
          let cur = -HALF_WIDTH;
          let maxFree = 0;
          for (const [a, b] of iv) {
            const la = Math.max(a, -HALF_WIDTH);
            const hb = Math.min(b, HALF_WIDTH);
            if (la > cur) maxFree = Math.max(maxFree, la - cur);
            if (hb > cur) cur = hb;
          }
          maxFree = Math.max(maxFree, HALF_WIDTH - cur);
          expect(maxFree).toBeGreaterThanOrEqual(1.6 - 1e-9);
        }
      }
    }
  });

  it('per-stretch content counts', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      // wood small things >= 40
      let woodSmall = 0;
      const wood = course.stretches[0]!;
      for (const t of course.things) if (t.s >= wood.s0 && t.s < wood.s1 && THINGS[t.kind].family === 'small') woodSmall++;
      expect(woodSmall).toBeGreaterThanOrEqual(40);
      // wood powder share >= 25%
      let powderArea = 0;
      for (const p of course.patches) {
        if (p.surface !== 'powder') continue;
        const a = Math.max(p.s0, wood.s0);
        const b = Math.min(p.s1, wood.s1);
        if (b <= a) continue;
        const x0 = Math.max(p.x0, -HALF_WIDTH);
        const x1 = Math.min(p.x1, HALF_WIDTH);
        powderArea += (b - a) * Math.max(0, x1 - x0);
      }
      expect(powderArea / ((wood.s1 - wood.s0) * 2 * HALF_WIDTH)).toBeGreaterThanOrEqual(0.25 - 1e-9);
      // garden medium >= 15
      const garden = course.stretches[1]!;
      let gardenMed = 0;
      for (const t of course.things) if (t.s >= garden.s0 && t.s < garden.s1 && THINGS[t.kind].family === 'medium') gardenMed++;
      expect(gardenMed).toBeGreaterThanOrEqual(15);
      // pond+meadow large >= 12
      const pond = course.stretches[2]!;
      const meadow = course.stretches[3]!;
      let large = 0;
      for (const t of course.things) {
        if (THINGS[t.kind].family !== 'large') continue;
        if ((t.s >= pond.s0 && t.s < pond.s1) || (t.s >= meadow.s0 && t.s < meadow.s1)) large++;
      }
      expect(large).toBeGreaterThanOrEqual(12);
    }
  });

  it('total things <= 1200', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      expect(course.things.length).toBeLessThanOrEqual(1200);
    }
  });

  it('INTRO beats present at stated positions (not mirrored)', () => {
    for (const seed of SEEDS) {
      const course = generateCourse(seed);
      // powder strip 12..45
      for (const s of [15, 30, 40]) {
        expect(surfaceAt(course, s, 0)).toBe('powder');
      }
      // powder 60..95
      for (const s of [65, 80, 90]) {
        expect(surfaceAt(course, s, 0)).toBe('powder');
      }
      // pinecones 8-10 from s28 x0 bending to s48 x-4
      const cones = course.things.filter((t) => t.kind === 'pinecone' && t.s >= 28 && t.s <= 48);
      expect(cones.length).toBeGreaterThanOrEqual(8);
      expect(cones.length).toBeLessThanOrEqual(10);
      // logs row at s~58 right half
      const logs1 = course.things.filter((t) => t.kind === 'log' && Math.abs(t.s - 58) <= 3);
      expect(logs1.length).toBeGreaterThanOrEqual(5);
      for (const l of logs1) expect(l.x).toBeGreaterThanOrEqual(-1);
      // second row logs at s~100
      const logs2 = course.things.filter((t) => t.kind === 'log' && Math.abs(t.s - 100) <= 3);
      expect(logs2.length).toBeGreaterThanOrEqual(5);
      // INTRO not mirrored: logs on right half (x >= -1) for first row
      expect(logs1.every((l) => l.x >= -1)).toBe(true);
    }
  });
});
