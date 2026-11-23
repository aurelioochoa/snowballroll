// Thing geometries: one low-poly mesh per ThingKind, unit-sized (drawn scaled by thing.size).
// All geometry is built from Three.js primitives with vertex colours (design §9).
import * as THREE from 'three';
import type { ThingKind, HatStyle } from '../sim/types.js';
import { THINGS } from '../sim/things.js';

const RED = 0xe53935; // tomato-red hat
const TEAL = 0x4db6ac;
const ORANGE = 0xff7043;
const YELLOW = 0xffd54f;
const BROWN = 0x795548;
const DARK_BROWN = 0x5d4037;
const GREEN = 0x43a047;
const GREY = 0x9e9e9e;
const DARK_GREY = 0x263238;
const WHITE = 0xffffff;
const CREAM = 0xe6ee9c;

function hash11(n: number): number {
  let m = Math.imul(n ^ (n >>> 15), 0x85ebca77);
  m ^= m >>> 13;
  m = Math.imul(m, 0xc2b2ae35);
  m ^= m >>> 16;
  return (m >>> 0) / 4294967296;
}

type Part = { geom: THREE.BufferGeometry; color: number; jitter?: number };

function paint(geom: THREE.BufferGeometry, color: number, jitter = 0): THREE.BufferGeometry {
  const count = (geom.getAttribute('position')!).count;
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < count; i++) {
    const j = jitter > 0 ? hash11(i * 7919 + 13) : 0.5;
    const k = 1 - jitter + j * jitter * 2;
    colors[i * 3] = THREE.MathUtils.clamp(c.r * k, 0, 1);
    colors[i * 3 + 1] = THREE.MathUtils.clamp(c.g * k, 0, 1);
    colors[i * 3 + 2] = THREE.MathUtils.clamp(c.b * k, 0, 1);
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geom;
}

function paintByNormal(
  geom: THREE.BufferGeometry,
  sides: { px?: number; nx?: number; py?: number; ny?: number; pz?: number; nz?: number },
): THREE.BufferGeometry {
  const normals = geom.attributes.normal as THREE.BufferAttribute;
  const count = normals.count;
  const colors = new Float32Array(count * 3);
  const pick = (nx: number, ny: number, nz: number): number => {
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    if (ax >= ay && ax >= az) return nx > 0 ? (sides.px ?? 0xffffff) : (sides.nx ?? 0xffffff);
    if (ay >= az) return ny > 0 ? (sides.py ?? 0xffffff) : (sides.ny ?? 0xffffff);
    return nz > 0 ? (sides.pz ?? 0xffffff) : (sides.nz ?? 0xffffff);
  };
  for (let i = 0; i < count; i++) {
    const color = pick(normals.getX(i), normals.getY(i), normals.getZ(i));
    const c = new THREE.Color(color);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geom;
}

function jitterNormals(geom: THREE.BufferGeometry, scale: number): THREE.BufferGeometry {
  const pos = geom.getAttribute('position')! as THREE.BufferAttribute;
  const count = pos.count;
  for (let i = 0; i < count; i++) {
    // Hash the corner's POSITION, not its index: a non-indexed mesh repeats each corner per
    // face, and moving the copies differently splits the surface into cracks.
    const key = Math.round(pos.getX(i) * 1000) * 73856093 ^ Math.round(pos.getY(i) * 1000) * 19349663 ^ Math.round(pos.getZ(i) * 1000) * 83492791;
    const j = hash11(key);
    const k = (j - 0.5) * scale;
    const len = Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)) || 1;
    pos.setXYZ(i, pos.getX(i) * (1 + k / len), pos.getY(i) * (1 + k / len), pos.getZ(i) * (1 + k / len));
  }
  geom.computeVertexNormals();
  return geom;
}

function merge(parts: Part[]): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += p.geom.getAttribute('position')!.count;
  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const indices: number[] = [];
  let vo = 0;
  for (const p of parts) {
    const g = p.geom;
    const posAttr = g.getAttribute('position')!;
    const nrmAttr = g.getAttribute('normal')!;
    const nc = posAttr.count;
    positions.set(posAttr.array as unknown as Float32Array, vo * 3);
    normals.set(nrmAttr.array as unknown as Float32Array, vo * 3);
    const srcColors = g.attributes.color;
    if (srcColors) {
      colors.set(srcColors.array as Float32Array, vo * 3);
    } else {
      const c = new THREE.Color(p.color);
      for (let i = 0; i < nc; i++) {
        colors[vo * 3 + i * 3] = c.r;
        colors[vo * 3 + i * 3 + 1] = c.g;
        colors[vo * 3 + i * 3 + 2] = c.b;
      }
    }
    const index = g.index;
    if (index) {
      for (let i = 0; i < index.count; i++) indices.push(index.getX(i) + vo);
    } else {
      for (let i = 0; i < nc; i++) indices.push(vo + i);
    }
    vo += nc;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  return geom;
}

const CYL = (rTop: number, rBot: number, h: number, segs = 8) => new THREE.CylinderGeometry(rTop, rBot, h, segs);
const CONE = (r: number, h: number, segs = 8) => new THREE.CylinderGeometry(0, r, h, segs);
const SPH = (r: number, ws = 8, hs = 6) => new THREE.SphereGeometry(r, ws, hs);
const BOX = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

export interface ThingKit {
  geometry: THREE.BufferGeometry;
  /** Fixed alignment applied to the geometry at build time. */
  euler: [number, number, number];
  /** Precomputed quaternion for the fixed alignment (avoids per-frame Euler allocation). */
  eulerQ?: THREE.Quaternion;
  /** Whether thing.rot spins about world Y (lying things) or local Y (standing things). */
  worldYaw: boolean;
  /** Per-axis scale multipliers, multiplied by thing.size at draw time. */
  scale3: [number, number, number];
  /** Vertical rest offset: centre sits at surface + restY × size. */
  restY: number;
}

export function makeThingKit(kind: ThingKind, hatStyle: HatStyle): ThingKit {
  const spec = THINGS[kind];
  const size = spec.size;
  switch (kind) {
    case 'pinecone': {
      const parts: Part[] = [];
      for (let i = 0; i < 3; i++) {
        const r = 0.55 - i * 0.12;
        const h = 0.6 - i * 0.1;
        const g = CYL(0, r, h, 8);
        g.translate(0, 0.32 + i * 0.44 + h / 2, 0);
        parts.push({ geom: g, color: 0x7a5c3c, jitter: 0.08 });
      }
      const tip = SPH(0.14, 6, 4);
      tip.translate(0, 1.4, 0);
      parts.push({ geom: tip, color: WHITE });
      return { geometry: merge(parts), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 1.15 };
    }
    case 'acorn': {
      const body = SPH(0.52, 8, 6);
      body.translate(0, 0.28, 0);
      const cap = CYL(0.52, 0.4, 0.26, 10);
      cap.translate(0, 0.58, 0);
      return {
        geometry: merge([{ geom: body, color: 0x8b5a2b }, { geom: cap, color: DARK_BROWN }]),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 0.8,
      };
    }
    case 'twig': {
      const g = CYL(0.1, 0.1, 1.0, 6);
      g.rotateX(-Math.PI / 2);
      return { geometry: paint(g, 0xa67c52), euler: [-Math.PI / 2, 0, 0], worldYaw: true, scale3: [1, 1, 1], restY: 0.12 };
    }
    case 'mitten': {
      const hand = SPH(0.55, 8, 6);
      hand.scale(1, 0.82, 0.9);
      hand.translate(0, 0.52, 0);
      const thumb = SPH(0.3, 6, 4);
      thumb.translate(0.4, 0.62, 0);
      return {
        geometry: merge([{ geom: hand, color: RED }, { geom: thumb, color: RED }]),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 0.55,
      };
    }
    case 'stone': {
      const g = new THREE.IcosahedronGeometry(1, 1);
      jitterNormals(g, 0.14);
      return { geometry: paint(g, GREY, 0.12), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 1 };
    }
    case 'log': {
      const core = CYL(0.5, 0.5, 1.85, 8);
      core.rotateX(-Math.PI / 2);
      const cap = BOX(0.6, 0.12, 1.9);
      cap.translate(0, 0.56, 0);
      return {
        geometry: merge([{ geom: core, color: BROWN }, { geom: cap, color: WHITE }]),
        euler: [-Math.PI / 2, 0, 0],
        worldYaw: true,
        scale3: [0.5, 1.85, 0.5],
        restY: 0.5,
      };
    }
    case 'bucket': {
      const g = CYL(0.5, 0.42, 0.72, 10);
      g.translate(0, 0.36, 0);
      return {
        geometry: paintByNormal(g, { py: 0x3aa8a8, pz: TEAL, nz: TEAL, px: TEAL, nx: TEAL }),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 0.36,
      };
    }
    case 'sled': {
      const body = BOX(1.3, 0.5, 0.7);
      body.translate(0, 0.28, 0);
      const r1 = BOX(1.4, 0.1, 0.25);
      r1.translate(0, -0.28, 0.22);
      const r2 = BOX(1.4, 0.1, 0.25);
      r2.translate(0, -0.28, -0.22);
      return {
        geometry: merge([{ geom: body, color: YELLOW }, { geom: r1, color: 0x2196f3 }, { geom: r2, color: 0x2196f3 }]),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 0.58,
      };
    }
    case 'crate': {
      const g = BOX(1, 1, 1);
      return {
        geometry: paintByNormal(g, { py: 0xd89a5a, ny: 0xb07a3a, px: 0xc48a4a, nx: 0xc48a4a, pz: 0xc48a4a, nz: 0xc48a4a }),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 0.5,
      };
    }
    case 'hay': {
      const g = CYL(0.7, 0.7, 0.55, 10);
      g.rotateX(-Math.PI / 2);
      return { geometry: paint(g, CREAM, 0.1), euler: [-Math.PI / 2, 0, 0], worldYaw: true, scale3: [1, 1, 1], restY: 0.35 };
    }
    case 'post': {
      const g = BOX(0.28, 2.4, 0.28);
      g.translate(0, 1.2, 0);
      return { geometry: paint(g, BROWN), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 1.2 };
    }
    case 'bench': {
      const seat = BOX(1.2, 0.14, 0.5);
      seat.translate(0, 0.36, 0);
      const legs: Part[] = [{ geom: seat, color: BROWN }];
      for (const sx of [-0.48, 0.48]) {
        for (const sz of [-0.21, 0.21]) {
          const leg = CYL(0.1, 0.1, 0.58, 6);
          leg.translate(sx, 0.07, sz);
          legs.push({ geom: leg, color: DARK_BROWN });
        }
      }
      return { geometry: merge(legs), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 0.64 };
    }
    case 'bush': {
      const parts: Part[] = [];
      const offs: [number, number, number][] = [
        [0, 0.35, 0], [-0.45, 0.15, 0.25], [0.5, 0.2, -0.2], [-0.2, 0.05, -0.5], [0.35, -0.1, 0.45],
      ];
      for (const [ox, oy, oz] of offs) {
        const r = 0.4 + hash11(offs.indexOf([ox, oy, oz])) * 0.3;
        const s = SPH(r, 6, 4);
        s.translate(ox, oy, oz);
        parts.push({ geom: s, color: GREEN, jitter: 0.1 });
      }
      return { geometry: merge(parts), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 0.6 };
    }
    case 'sapling': {
      const trunk = CYL(0.12, 0.12, 1.8, 6);
      trunk.translate(0, 0.9, 0);
      const top = CONE(0.65, 0.9, 8);
      top.translate(0, 1.95, 0);
      return {
        geometry: merge([{ geom: trunk, color: DARK_BROWN }, { geom: top, color: GREEN, jitter: 0.08 }]),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 1.8,
      };
    }
    case 'rock': {
      const g = new THREE.IcosahedronGeometry(1, 1);
      jitterNormals(g, 0.18);
      return { geometry: paint(g, 0x757575, 0.1), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 1 };
    }
    case 'pine': {
      const parts: Part[] = [];
      for (let i = 0; i < 3; i++) {
        const r = 0.8 - i * 0.2;
        const h = 1.0 - i * 0.15;
        const g = CYL(0, r, h, 8);
        g.translate(0, 0.55 + i * 0.65 + h / 2, 0);
        parts.push({ geom: g, color: 0x2f7d4a, jitter: 0.06 });
        // A snow cap on each tier, like the forest beyond the banks.
        const cap = CYL(0, r * 0.45, h * 0.42, 8);
        cap.translate(0, 0.55 + i * 0.65 + h * 0.79 + 0.01, 0);
        parts.push({ geom: cap, color: 0xf4faff });
      }
      return { geometry: merge(parts), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 1.9 };
    }
    case 'carrot': {
      const g = CYL(0, 0.24, 0.9, 8);
      return { geometry: paint(g, ORANGE), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 0.9 };
    }
    case 'sticks': {
      const a = CYL(0.08, 0.08, 0.95, 6);
      a.rotateX(-Math.PI / 2);
      a.translate(-0.16, 0, 0);
      const b = CYL(0.08, 0.08, 0.95, 6);
      b.rotateX(-Math.PI / 2);
      b.translate(0.16, 0, 0);
      return {
        geometry: merge([{ geom: a, color: BROWN }, { geom: b, color: BROWN }]),
        euler: [-Math.PI / 2, 0, 0],
        worldYaw: true,
        scale3: [1, 1, 1],
        restY: 0.1,
      };
    }
    case 'scarf': {
      const g = BOX(1.6, 0.3, 0.14);
      return { geometry: paint(g, TEAL), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 0.16 };
    }
    case 'hat':
      return makeHatKit(hatStyle);
    case 'buttons': {
      const parts: Part[] = [];
      for (let i = 0; i < 3; i++) {
        const s = SPH(0.2, 6, 4);
        s.translate(0, 0.5 - i * 0.5, 0);
        parts.push({ geom: s, color: DARK_GREY });
      }
      return { geometry: merge(parts), euler: [0, 0, 0], worldYaw: false, scale3: [1, 1, 1], restY: 0.45 };
    }
  }
}

function makeHatKit(hatStyle: HatStyle): ThingKit {
  switch (hatStyle) {
    case 'bobble': {
      const beanie = CYL(0.5, 0.42, 0.6);
      beanie.translate(0, 0.33, 0);
      const bobble = SPH(0.18, 6, 4);
      bobble.translate(0, 0.72, 0);
      return {
        geometry: merge([{ geom: beanie, color: RED }, { geom: bobble, color: RED }]),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 0.75,
      };
    }
    case 'tophat': {
      const crown = CYL(0.45, 0.45, 0.75, 12);
      crown.translate(0, 0.42, 0);
      const brim = CYL(0.85, 0.85, 0.07, 16);
      brim.translate(0, 0.04, 0);
      return {
        geometry: merge([{ geom: crown, color: RED }, { geom: brim, color: RED }]),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 0.82,
      };
    }
    case 'flowerpot': {
      const pot = CYL(0.7, 0.7, 0.55, 10);
      pot.translate(0, 0.32, 0);
      const rim = CYL(1.05, 1.05, 0.09, 16);
      rim.translate(0, -0.01, 0);
      return {
        geometry: merge([{ geom: pot, color: RED }, { geom: rim, color: RED }]),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 0.65,
      };
    }
    case 'earmuffs': {
      const band = CYL(0.55, 0.55, 0.09, 16);
      band.translate(0, 0.48, 0);
      const l = SPH(0.24, 6, 4);
      l.translate(-0.62, 0.56, 0);
      const r = SPH(0.24, 6, 4);
      r.translate(0.62, 0.56, 0);
      return {
        geometry: merge([{ geom: band, color: RED }, { geom: l, color: RED }, { geom: r, color: RED }]),
        euler: [0, 0, 0],
        worldYaw: false,
        scale3: [1, 1, 1],
        restY: 0.75,
      };
    }
  }
}

/** Draw scale multiplier for a kind: collision radius, with long things drawn up to 2× longer. */
export function thingDrawScale(kind: ThingKind): number {
  return THINGS[kind].size;
}
