// Terrain mesh following groundHeight, split into three surface groups (powder / packed / ice)
// so each surface gets its own material + texture. One draw call per surface.
import * as THREE from 'three';
import type { Course, Surface } from '../sim/types.js';
import { surfaceAt } from '../sim/course-query.js';
import { scenicHeight } from './scenery.js';
import { makeSparkleTexture, makeTrackTexture, makeSheenTexture } from './textures.js';

const STEP_S = 1;
const START_S = -40;
const SHOULDERS = [1, 2, 3.5, 5.5, 9, 14, 22, 32];
const SURFACE_COLORS = [new THREE.Color(0xf7fbff), new THREE.Color(0xe2edf2), new THREE.Color(0xa8cada)];

function surfaceIndex(surface: Surface): number {
  switch (surface) {
    case 'powder': return 0;
    case 'packed': return 1;
    case 'ice': return 2;
  }
}

export class Terrain {
  readonly mesh: THREE.Mesh;
  private readonly _materials: [THREE.MeshLambertMaterial, THREE.MeshLambertMaterial, THREE.MeshPhongMaterial];
  private readonly _rowBounds: readonly Uint32Array[];
  private _iceTime = 0;

  constructor(course: Course) {
    const halfW = course.halfWidth;
    const lateral = SHOULDERS.slice().reverse().map((d) => -halfW - d);
    for (let x = -halfW; x < halfW; x++) lateral.push(x);
    lateral.push(halfW, ...SHOULDERS.map((d) => halfW + d));
    const sRows = Math.floor((course.length + 20 - START_S) / STEP_S) + 1;
    const xCols = lateral.length;

    const positions = new Float32Array(sRows * xCols * 3);
    const colors = new Float32Array(sRows * xCols * 3);
    const uvs = new Float32Array(sRows * xCols * 2);
    for (let ri = 0; ri < sRows; ri++) {
      const s = START_S + ri * STEP_S;
      for (let ci = 0; ci < xCols; ci++) {
        const i = ri * xCols + ci;
        const x = lateral[ci]!;
        const v = i * 3;
        positions[v] = x;
        positions[v + 1] = scenicHeight(course, s, x);
        positions[v + 2] = -s;
        const over = Math.max(0, Math.abs(x) - halfW);
        const base = SURFACE_COLORS[over > 0 ? 0 : surfaceIndex(surfaceAt(course, s, x))]!;
        const softDrifts = Math.sin(s * 0.42 + x * 1.13) * Math.cos(s * 0.12 - x * 1.9);
        const glow = 0.96 + 0.035 * softDrifts;
        const shoulder = Math.min(1, over / 3);
        colors[v] = base.r * glow * (1 - 0.14 * shoulder);
        colors[v + 1] = base.g * glow * (1 - 0.055 * shoulder);
        colors[v + 2] = base.b * glow;
        uvs[i * 2] = s / 5;
        uvs[i * 2 + 1] = x / 5;
      }
    }

    const powderIdx: number[] = [];
    const packedIdx: number[] = [];
    const iceIdx: number[] = [];
    const indices = [powderIdx, packedIdx, iceIdx];
    this._rowBounds = indices.map(() => new Uint32Array(sRows));
    for (let ri = 0; ri < sRows - 1; ri++) {
      const sm = START_S + (ri * STEP_S + (ri + 1) * STEP_S) / 2;
      for (let ci = 0; ci < xCols - 1; ci++) {
        const xm = (lateral[ci]! + lateral[ci + 1]!) / 2;
        const surf = Math.abs(xm) > halfW ? 'powder' : surfaceAt(course, sm, xm);
        const sink = indices[surfaceIndex(surf)]!;
        const a = ri * xCols + ci;
        const b = a + 1;
        const c = a + xCols;
        const d = c + 1;
        sink.push(a, b, c, b, d, c);
      }
      for (let surface = 0; surface < indices.length; surface++) {
        this._rowBounds[surface]![ri + 1] = indices[surface]!.length;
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
    for (let ri = 0; ri < sRows; ri++) {
      this._rowBounds[1]![ri]! += powderIdx.length;
      this._rowBounds[2]![ri]! += powderIdx.length + packedIdx.length;
    }

    const sparkle = makeSparkleTexture();
    const track = makeTrackTexture();
    track.repeat.set(0.72, 1.3);
    const sheen = makeSheenTexture();
    sheen.repeat.set(0.82, 0.82);

    this._materials = [
      new THREE.MeshLambertMaterial({ vertexColors: true, map: sparkle }),
      new THREE.MeshLambertMaterial({ vertexColors: true, map: track }),
      new THREE.MeshPhongMaterial({
        vertexColors: true, map: sheen, emissive: 0x386a91, emissiveIntensity: 0.08,
        specular: 0xa5c9d0, shininess: 50,
      }),
    ];

    this.mesh = new THREE.Mesh(geometry, this._materials);
    this.mesh.frustumCulled = false;
  }

  /** Draw only longitudinal rows in the fog volume while keeping one call per surface. */
  setWindow(from: number, to: number): void {
    const last = this._rowBounds[0]!.length - 1;
    const firstRow = Math.max(0, Math.min(last, Math.floor((from - START_S) / STEP_S)));
    const lastRow = Math.max(0, Math.min(last, Math.ceil((to - START_S) / STEP_S)));
    const groups = this.mesh.geometry.groups;
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i]!;
      const bounds = this._rowBounds[i]!;
      group.start = bounds[firstRow]!;
      group.count = bounds[lastRow]! - group.start;
    }
  }

  setIceSheen(dt: number, reducedMotion: boolean): void {
    if (reducedMotion) return;
    this._iceTime += dt;
    this._materials[2].emissiveIntensity = 0.08 + 0.04 * Math.sin(this._iceTime * 0.78);
  }

  dispose(): void {
    (this.mesh.geometry as THREE.BufferGeometry).dispose();
    for (const mat of this._materials) {
      mat.dispose();
      (mat.map as THREE.Texture)?.dispose();
    }
  }
}

function computeNormals(positions: Float32Array, sRows: number, xCols: number): THREE.BufferAttribute {
  const normals = new Float32Array(sRows * xCols * 3);
  const tmp = new THREE.Vector3();
  for (let ri = 0; ri < sRows; ri++) {
    for (let ci = 0; ci < xCols; ci++) {
      const v = (ri * xCols + ci) * 3;
      const left = (ri * xCols + Math.max(ci - 1, 0)) * 3;
      const right = (ri * xCols + Math.min(ci + 1, xCols - 1)) * 3;
      const up = (Math.max(ri - 1, 0) * xCols + ci) * 3;
      const down = (Math.min(ri + 1, sRows - 1) * xCols + ci) * 3;
      const dx = (positions[right + 1]! - positions[left + 1]!) / (positions[right]! - positions[left]!);
      const dz = (positions[down + 1]! - positions[up + 1]!) / (positions[down + 2]! - positions[up + 2]!);
      tmp.set(-dx, 1, -dz).normalize();
      normals[v]! = tmp.x;
      normals[v + 1]! = tmp.y;
      normals[v + 2]! = tmp.z;
    }
  }
  return new THREE.BufferAttribute(normals, 3);
}
