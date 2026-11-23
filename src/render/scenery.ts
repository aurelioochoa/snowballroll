// The forest beyond the snowbanks (§9): snowy pines that frame the slope and make speed
// readable. Pure decoration, never collided with, one instanced mesh, rebuilt per course.
import * as THREE from 'three';
import { groundHeight } from '../sim/course-query.js';
import { hashPosition } from '../sim/random.js';
import type { Course } from '../sim/types.js';

const SPACING = 5.5;
const UPHILL = 40;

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
  const green = new THREE.Color(0x2f7d4a);
  const snow = new THREE.Color(0xf4faff);
  const bark = new THREE.Color(0x7a5236);
  add(new THREE.CylinderGeometry(0.12, 0.16, 0.7, 5).translate(0, 0.35, 0), bark);
  for (let i = 0; i < 3; i++) {
    const r = 1.05 - i * 0.28;
    const h = 1.25 - i * 0.2;
    const y = 0.6 + i * 0.75;
    add(new THREE.ConeGeometry(r, h, 7, 1, true).translate(0, y + h / 2, 0), green);
    // A snow cap on the top third of each tier.
    add(new THREE.ConeGeometry(r * 0.45, h * 0.42, 7, 1, true).translate(0, y + h * 0.79 + 0.01, 0), snow);
  }
  let count = 0;
  for (const p of parts) count += p.getAttribute('position').count;
  const pos = new Float32Array(count * 3);
  let offset = 0;
  for (const p of parts) {
    const a = p.getAttribute('position').array as Float32Array;
    pos.set(a, offset);
    offset += a.length;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  merged.computeVertexNormals();
  return merged;
}

export class Forest {
  readonly mesh: THREE.InstancedMesh;

  constructor(course: Course) {
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const slots: Array<[number, number, number]> = [];
    for (let s = -UPHILL; s < course.length + 20; s += SPACING) {
      for (const side of [-1, 1]) {
        for (let row = 0; row < 2; row++) {
          const h = hashPosition(Math.round(s * 10) + row * 7, side > 0 ? 11 : 29);
          if (row === 1 && h < 0.35) continue;
          const x = side * (course.halfWidth + 3.5 + row * 6 + h * 4);
          slots.push([s + (h - 0.5) * SPACING * 0.8, x, 1.1 + h * 1.4]);
        }
      }
    }
    this.mesh = new THREE.InstancedMesh(snowyPine(), new THREE.MeshLambertMaterial({ vertexColors: true }), slots.length);
    for (let i = 0; i < slots.length; i++) {
      const [s, x, size] = slots[i]!;
      pos.set(x, groundHeight(course, s, x) - 0.2, -s);
      quat.setFromAxisAngle(up, hashPosition(i, 3) * Math.PI * 2);
      scale.set(size, size * (0.9 + hashPosition(i, 5) * 0.4), size);
      this.mesh.setMatrixAt(i, matrix.compose(pos, quat, scale));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    // The forest spans the whole course, so the instance bounds would be wrong for culling.
    this.mesh.frustumCulled = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
