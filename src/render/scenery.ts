// The forest beyond the snowbanks (§9): snowy pines that frame the slope and make speed
// readable. Pure decoration, never collided with, one instanced mesh, rebuilt per course.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundHeight } from '../sim/course-query.js';
import { hashPosition } from '../sim/random.js';
import type { Course } from '../sim/types.js';

const SPACING = 5.5;
const UPHILL = 40;

/** The rideable slope keeps the simulation height. Beyond its banks it opens into forest. */
export function scenicHeight(course: Course, s: number, x: number): number {
  const over = Math.abs(x) - course.halfWidth;
  if (over <= 2) return groundHeight(course, s, x);
  const shoulder = 1 - Math.exp(-(over - 2) * 0.24);
  const undulation = Math.sin(s * 0.076 + x * 0.24) * 0.58 + Math.cos(s * 0.028 - x * 0.17) * 0.9;
  return groundHeight(course, s, Math.sign(x) * (course.halfWidth + 2)) + shoulder * (2.5 + undulation);
}

function snowyPine(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const colours: number[] = [];
  const add = (geometry: THREE.BufferGeometry, colour: THREE.Color) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count;
    for (let i = 0; i < n; i++) colours.push(colour.r, colour.g, colour.b);
    parts.push(g);
  };
  const green = new THREE.Color(0x285c57);
  const snow = new THREE.Color(0xe5f3f7);
  const bark = new THREE.Color(0x7a5236);
  add(new THREE.CylinderGeometry(0.12, 0.16, 0.7, 5).translate(0, 0.35, 0), bark);
  for (let i = 0; i < 3; i++) {
    const r = 1.05 - i * 0.28;
    const h = 1.25 - i * 0.2;
    const y = 0.6 + i * 0.75;
    add(new THREE.ConeGeometry(r, h, 8).translate(0, y + h / 2, 0), green);
    const cap = new THREE.ConeGeometry(r * 0.68, h * 0.62, 8, 1, true);
    const vertices = cap.getAttribute('position');
    for (let j = 0; j < vertices.count; j++) {
      const x = vertices.getX(j), z = vertices.getZ(j);
      if (Math.hypot(x, z) < 0.001) continue;
      const wave = Math.sin(Math.atan2(z, x) * 3 + i * 1.2) * 0.058;
      vertices.setXYZ(j, x * (1 - wave), vertices.getY(j) + wave * h, z * (1 - wave));
    }
    cap.computeVertexNormals();
    add(cap.translate(0, y + h * 0.69 + 0.035, 0), snow);
  }
  let count = 0;
  for (const p of parts) count += p.getAttribute('position').count;
  const pos = new Float32Array(count * 3);
  let offset = 0;
  for (const p of parts) {
    const a = p.getAttribute('position').array as Float32Array;
    pos.set(a, offset);
    offset += a.length;
    p.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  merged.computeVertexNormals();
  return merged;
}

export class Forest {
  readonly mesh: THREE.InstancedMesh;
  private readonly _positions: number[];
  private readonly _matrices: Float32Array;
  private readonly _colors: Float32Array;
  private _first = -1;
  private _last = -1;

  constructor(course: Course) {
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();
    const slots: Array<[number, number, number]> = [];
    for (let s = -UPHILL; s < course.length + 20; s += SPACING) {
      for (const side of [-1, 1]) {
        for (let row = 0; row < 2; row++) {
          const h = hashPosition(Math.round(s * 10) + row * 7, side > 0 ? 11 : 29);
          const glade = Math.sin(s * 0.039 + side * 1.4);
          if ((row === 1 && h < 0.54) || (row === 0 && glade > 0.63 && h < 0.27)) continue;
          const x = side * (course.halfWidth + 2.6 + row * 7 + h * 4.5);
          const size = 1 + h * 0.9 + (0.5 + 0.5 * Math.sin(s * 0.057 + side)) * 0.7;
          slots.push([s + (h - 0.5) * SPACING * 0.8, x, size]);
        }
      }
    }
    slots.sort((a, b) => a[0] - b[0]);
    this.mesh = new THREE.InstancedMesh(snowyPine(), new THREE.MeshLambertMaterial({ vertexColors: true }), slots.length);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(slots.length * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this._positions = slots.map(([s]) => s);
    this._matrices = new Float32Array(slots.length * 16);
    this._colors = new Float32Array(slots.length * 3);
    for (let i = 0; i < slots.length; i++) {
      const [s, x, size] = slots[i]!;
      pos.set(x, scenicHeight(course, s, x) - 0.24, -s);
      quat.setFromAxisAngle(up, hashPosition(i, 3) * Math.PI * 2);
      scale.set(size, size * (0.9 + hashPosition(i, 5) * 0.4), size);
      matrix.compose(pos, quat, scale).toArray(this._matrices, i * 16);
      const t = 0.78 + 0.22 * hashPosition(i, 6);
      tint.setRGB(t * 0.96, t, t * 0.98);
      tint.toArray(this._colors, i * 3);
    }
    // The forest spans the whole course, so the instance bounds would be wrong for culling.
    this.mesh.frustumCulled = false;
  }

  setWindow(from: number, to: number): void {
    const first = this._lowerBound(from);
    const last = this._lowerBound(to);
    if (this._first === first && this._last === last) return;
    this._first = first;
    this._last = last;
    this.mesh.count = last - first;
    const matrices = this.mesh.instanceMatrix.array;
    const colors = this.mesh.instanceColor!;
    for (let i = 0; i < this.mesh.count * 16; i++) matrices[i] = this._matrices[first * 16 + i]!;
    for (let i = 0; i < this.mesh.count * 3; i++) colors.array[i] = this._colors[first * 3 + i]!;
    this.mesh.instanceMatrix.needsUpdate = true;
    colors.needsUpdate = true;
  }

  private _lowerBound(s: number): number {
    let lo = 0;
    let hi = this._positions.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this._positions[mid]! < s) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Snow kickers use the simulation's launch edges. Landmarks sit outside the rideable piste. */
export function makeCourseDressing(course: Course): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> | null {
  const parts: THREE.BufferGeometry[] = [];
  const lip = new THREE.Color(0x9bc2d1);
  const snow = new THREE.Color(0xe5f3ff);
  const marker = new THREE.Color(0x327e89);
  const paint = (shape: THREE.BufferGeometry, color: THREE.Color): void => {
    const geometry = shape.index ? shape.toNonIndexed() : shape;
    if (geometry !== shape) shape.dispose();
    geometry.deleteAttribute('uv');
    const colors = new Float32Array(geometry.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(geometry);
  };
  const put = (positions: number[], color: THREE.Color): void => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    paint(geometry, color);
  };
  for (const ramp of course.ramps) {
    const edge = ramp.width / 2;
    const start = ramp.s - ramp.length;
    const middle = start + ramp.length * 0.65;
    const top = 0.19 + ramp.airtime * 0.12;
    const corners = (s: number, h: number, width: number): [number[], number[]] => [
      [ramp.x - width, groundHeight(course, s, ramp.x - width) + h, -s],
      [ramp.x + width, groundHeight(course, s, ramp.x + width) + h, -s],
    ];
    const [a, b] = corners(start, 0.016, edge * 0.67);
    const [c, d] = corners(middle, top * 0.42, edge * 0.88);
    const [e, f] = corners(ramp.s, top, edge);
    const [g, h] = corners(ramp.s + 0.17, 0.016, edge);
    put([...a, ...b, ...c, ...b, ...d, ...c, ...c, ...d, ...e, ...d, ...f, ...e], snow);
    put([...e, ...f, ...g, ...f, ...h, ...g, ...a, ...c, ...g, ...c, ...e, ...g, ...b, ...h, ...d, ...d, ...h, ...f], lip);
    const markS = ramp.s - ramp.length * 0.16;
    const aY = groundHeight(course, markS, ramp.x) + top * 0.79;
    const bY = groundHeight(course, markS + 0.33, ramp.x) + top * 0.94;
    const markWidth = Math.min(0.32, edge * 0.31);
    put([
      ramp.x - markWidth, aY, -markS, ramp.x, bY, -markS - 0.33, ramp.x, aY, -markS + 0.04,
      ramp.x, aY, -markS + 0.04, ramp.x, bY, -markS - 0.33, ramp.x + markWidth, aY, -markS,
    ], marker);
  }

  const cedar = new THREE.Color(0x976445);
  const tomato = new THREE.Color(0xc55448);
  const amber = new THREE.Color(0xffc970);
  const slate = new THREE.Color(0x40677f);
  const ice = new THREE.Color(0x7fbed4);
  for (const { s0, stretch } of course.stretches) {
    if (stretch === 'wood') continue;
    for (const side of [-1, 1]) {
      const x = side * (course.halfWidth + 1.8);
      const s = s0 + 5 + side * 2.4;
      const y = scenicHeight(course, s, x);
      if (stretch === 'garden') {
        for (const across of [-0.56, 0.56]) {
          paint(new THREE.BoxGeometry(0.24, 2.66, 0.24).translate(x + across, y + 1.29, -s), cedar);
          paint(new THREE.BoxGeometry(0.31, 0.12, 0.31).translate(x + across, y + 2.64, -s), snow);
        }
        paint(new THREE.BoxGeometry(1.75, 0.37, 0.29).translate(x, y + 2.14, -s), tomato);
        paint(new THREE.BoxGeometry(1.85, 0.095, 0.32).translate(x, y + 2.36, -s), snow);
        paint(new THREE.OctahedronGeometry(0.16).translate(x, y + 2.15, -s + 0.17), amber);
      } else if (stretch === 'pond') {
        for (let i = 0; i < 3; i++) {
          const crystalX = x + side * (i * 0.51);
          const crystalZ = -s - i * 0.41;
          const length = 1.6 - i * 0.34;
          const crystalY = scenicHeight(course, -crystalZ, crystalX);
          paint(new THREE.CylinderGeometry(0.21, 0.33, length, 5).rotateZ(-side * 0.16)
            .translate(crystalX, crystalY + length * 0.42, crystalZ), ice);
          paint(new THREE.ConeGeometry(0.22, 0.38, 5).rotateZ(-side * 0.16)
            .translate(crystalX + side * length * 0.09, crystalY + length + 0.06, crystalZ), snow);
        }
      } else if (stretch === 'meadow') {
        paint(new THREE.CylinderGeometry(0.12, 0.17, 2.4, 8).translate(x, y + 1.17, -s), cedar);
        paint(new THREE.CylinderGeometry(0.31, 0.24, 0.37, 8).translate(x, y + 2.39, -s), amber);
        paint(new THREE.ConeGeometry(0.42, 0.28, 8).translate(x, y + 2.69, -s), slate);
        paint(new THREE.SphereGeometry(0.19, 8, 4).scale(1.65, 0.48, 1.65).translate(x, y + 2.74, -s), snow);
      }
    }
  }
  if (parts.length === 0) return null;
  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}
