// Terrain mesh following groundHeight, split into three surface groups (powder / packed / ice)
// so each surface gets its own material + texture. One draw call per surface.
import * as THREE from 'three';
import type { Course, Surface } from '../sim/types.js';
import { groundHeight, surfaceAt } from '../sim/course-query.js';
import { makeSparkleTexture, makeTrackTexture, makeSheenTexture } from './textures.js';

const STEP_S = 1;
const STEP_X = 1;
const SUN = new THREE.Vector3(0.18, 0.9, 0.4).normalize();

function baseColour(surface: Surface): number {
  switch (surface) {
    case 'powder': return 0xf4fbff;
    case 'packed': return 0xe4ecf4;
    case 'ice': return 0xd0e7f8;
  }
}

function surfaceIndex(surface: Surface): number {
  switch (surface) {
    case 'powder': return 0;
    case 'packed': return 1;
    case 'ice': return 2;
  }
}

export class Terrain {
  readonly mesh: THREE.Mesh;
  private readonly _materials: THREE.MeshLambertMaterial[];

  constructor(course: Course) {
    const halfW = course.halfWidth;
    const x0 = -halfW - 6;
    const x1 = halfW + 6;
    const sStart = -40;
    const sRows = Math.floor((course.length - sStart) / STEP_S) + 1;
    const xCols = Math.floor((x1 - x0) / STEP_X) + 1;

    const heights = new Float32Array(sRows * xCols);
    const kinds = new Uint8Array(sRows * xCols);
    for (let ri = 0; ri < sRows; ri++) {
      const s = sStart + ri * STEP_S;
      for (let ci = 0; ci < xCols; ci++) {
        const i = ri * xCols + ci;
        heights[i] = groundHeight(course, s, x0 + ci * STEP_X);
        kinds[i] = surfaceIndex(surfaceAt(course, s, x0 + ci * STEP_X));
      }
    }

    const positions = new Float32Array(sRows * xCols * 3);
    const colors = new Float32Array(sRows * xCols * 3);
    const uvs = new Float32Array(sRows * xCols * 2);
    for (let ri = 0; ri < sRows; ri++) {
      const s = sStart + ri * STEP_S;
      for (let ci = 0; ci < xCols; ci++) {
        const i = ri * xCols + ci;
        const x = x0 + ci * STEP_X;
        const v = i * 3;
        positions[v] = x;
        positions[v + 1] = heights[i]!;
        positions[v + 2] = -s;
        const shade = vertexShade(heights, sRows, xCols, ri, ci);
        const base = new THREE.Color(baseColour(kinds[i] === 0 ? 'powder' : kinds[i] === 1 ? 'packed' : 'ice'));
        // Baked shading stays gentle: real light does the rest, and snow should read white.
        const k = THREE.MathUtils.clamp(0.8 + 0.22 * shade, 0.8, 1.02);
        colors[v] = THREE.MathUtils.clamp(base.r * k, 0, 1);
        colors[v + 1] = THREE.MathUtils.clamp(base.g * k, 0, 1);
        colors[v + 2] = THREE.MathUtils.clamp(base.b * k, 0, 1);
        uvs[i * 2] = s * (1 / 6);
        uvs[i * 2 + 1] = (x - x0) / (x1 - x0);
      }
    }

    const powderIdx: number[] = [];
    const packedIdx: number[] = [];
    const iceIdx: number[] = [];
    for (let ri = 0; ri < sRows - 1; ri++) {
      const sm = sStart + (ri * STEP_S + (ri + 1) * STEP_S) / 2;
      for (let ci = 0; ci < xCols - 1; ci++) {
        const xm = x0 + (ci * STEP_X + (ci + 1) * STEP_X) / 2;
        const surf = surfaceAt(course, sm, xm);
        const sink = surf === 'powder' ? powderIdx : surf === 'packed' ? packedIdx : iceIdx;
        const a = ri * xCols + ci;
        const b = a + 1;
        const c = a + xCols;
        const d = c + 1;
        sink.push(a, b, c, b, d, c);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', computeNormals(positions, sRows, xCols));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const allIndices = [...powderIdx, ...packedIdx, ...iceIdx];
    geometry.setIndex(allIndices);
    geometry.addGroup(0, powderIdx.length, 0);
    geometry.addGroup(powderIdx.length, packedIdx.length, 1);
    geometry.addGroup(powderIdx.length + packedIdx.length, iceIdx.length, 2);

    const sparkle = makeSparkleTexture();
    sparkle.repeat.set(120, 20);
    const track = makeTrackTexture();
    track.repeat.set(133, 1);
    const sheen = makeSheenTexture();
    sheen.repeat.set(40, 1);

    this._materials = [
      new THREE.MeshLambertMaterial({ vertexColors: true, map: sparkle }),
      new THREE.MeshLambertMaterial({ vertexColors: true, map: track }),
      new THREE.MeshLambertMaterial({ vertexColors: true, map: sheen }),
    ];

    this.mesh = new THREE.Mesh(geometry, this._materials);
    this.mesh.frustumCulled = false;
  }

  setIceSheen(dt: number, reducedMotion: boolean): void {
    if (reducedMotion) return;
    const map = this._materials[2]!.map;
    if (map) map.offset.x += dt * 0.06;
  }

  dispose(): void {
    (this.mesh.geometry as THREE.BufferGeometry).dispose();
    for (const mat of this._materials) {
      mat.dispose();
      (mat.map as THREE.Texture)?.dispose();
    }
  }
}

// Height-field normal for shade baking. World axes: x right, y up, z = -s (downhill is -z).
function vertexShade(heights: Float32Array, sRows: number, xCols: number, ri: number, ci: number): number {
  const eps = 1;
  const h = (r: number, c: number) => heights[Math.min(sRows - 1, Math.max(0, r)) * xCols + Math.min(xCols - 1, Math.max(0, c))]!;
  const dhDs = (h(ri + eps, ci) - h(ri - eps, ci)) / (2 * eps);
  const dhDx = (h(ri, ci + eps) - h(ri, ci - eps)) / (2 * eps);
  const normal = new THREE.Vector3(-dhDx, 1, dhDs).normalize();
  return normal.dot(SUN);
}

function computeNormals(positions: Float32Array, sRows: number, xCols: number): THREE.BufferAttribute {
  const normals = new Float32Array(sRows * xCols * 3);
  const tmp = new THREE.Vector3();
  for (let ri = 0; ri < sRows; ri++) {
    for (let ci = 0; ci < xCols; ci++) {
      const base = ri * xCols * 3;
      const v = base + ci * 3;
      const y = positions[v + 1]!;
      const right = positions[base + Math.min(ci + 1, xCols - 1) * 3 + 1]! - y;
      const down = positions[(Math.min(ri + 1, sRows - 1) * xCols + ci) * 3 + 1]! - y;
      const dx = new THREE.Vector3(1, right, 0);
      const dz = new THREE.Vector3(0, down, -1);
      tmp.crossVectors(dx, dz).normalize();
      normals[v]! = tmp.x;
      normals[v + 1]! = tmp.y;
      normals[v + 2]! = tmp.z;
    }
  }
  return new THREE.BufferAttribute(normals, 3);
}
