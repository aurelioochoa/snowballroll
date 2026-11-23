// Visual effects: sparkles (Points: bursts, rings, ambient glitter) and horizontal planes
// (puffs, snow chunks - one InstancedMesh, one draw call).
// No per-frame allocation in update(); dead particles are scaled to zero.
import * as THREE from 'three';
import type { Course } from '../sim/types.js';
import { groundHeight, surfaceAt } from '../sim/course-query.js';

const MAX_SPARKLES = 260;
const MAX_PLANES = 80;

export class Effects {
  readonly sparkles: THREE.Points;
  readonly planes: THREE.InstancedMesh;

  // Sparkles: life < 0 marks permanent ambient glitter (twinkles by size).
  private readonly _spPos = new Float32Array(MAX_SPARKLES * 3);
  private readonly _spCol = new Float32Array(MAX_SPARKLES * 3);
  private readonly _spSize = new Float32Array(MAX_SPARKLES);
  private readonly _spLife = new Float32Array(MAX_SPARKLES);
  private readonly _spVel = new Float32Array(MAX_SPARKLES * 3);
  private _spCount = 0;

  // Planes: one row per slot = matrix (16) + state (vx,vy,vz,gravity,life,age,size = 7).
  private readonly _plMat = new Float32Array(MAX_PLANES * 16);
  private readonly _plSt = new Float32Array(MAX_PLANES * 7);
  private _plCount = 0;

  private readonly _v = new THREE.Vector3();
  private readonly _q = new THREE.Quaternion();

  constructor() {
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(this._spPos, 3));
    spGeo.setAttribute('color', new THREE.BufferAttribute(this._spCol, 3));
    spGeo.setAttribute('size', new THREE.BufferAttribute(this._spSize, 1));
    spGeo.setDrawRange(0, 0);
    const spMat = new THREE.PointsMaterial({ vertexColors: true, transparent: true, sizeAttenuation: false });
    this.sparkles = new THREE.Points(spGeo, spMat);
    this.sparkles.frustumCulled = false;

    const plGeo = new THREE.PlaneGeometry(1, 1);
    plGeo.rotateX(-Math.PI / 2); // horizontal, lying on the snow
    const plMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
    this.planes = new THREE.InstancedMesh(plGeo, plMat, MAX_PLANES);
  }

  /** Ambient powder glitter, scattered deterministically over powder patches of the course. */
  spawnAmbient(course: Course): void {
    const pts: number[] = [];
    let seed = 0x165667b1;
    const next = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let mixed = seed;
      mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
    const halfW = course.halfWidth;
    while (pts.length < 360) {
      const s = next() * course.length;
      const x = (next() * 2 - 1) * (halfW - 1);
      if (surfaceAt(course, s, x) !== 'powder') continue;
      pts.push(s, x, groundHeight(course, s, x));
    }
    const n = pts.length / 3;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const sx = pts[k]!;
      const sy = pts[k + 1]!;
      const sz = pts[k + 2]!;
      this._spPos[k] = sx;
      this._spPos[k + 1] = sy + 0.05;
      this._spPos[k + 2] = -sz;
      this._spCol[k] = 0.9;
      this._spCol[k + 1] = 0.95;
      this._spCol[k + 2] = 1;
      this._spSize[i] = 0.14 + next() * 0.1;
      this._spLife[i] = -1; // ambient
    }
    this._spCount = n;
  }

  spawnBurst(x: number, y: number, z: number, count = 18): void {
    this._emit(x, y, z, count, 0.5, 1.4, 0.14, 1, 0.95, 0.85);
  }

  spawnRing(x: number, y: number, z: number, radius = 0.7, count = 16): void {
    for (let i = 0; i < count && this._spCount < MAX_SPARKLES; i++) {
      const a = (i / count) * Math.PI * 2;
      const idx = this._spCount;
      this._spPos[idx * 3] = x + Math.cos(a) * radius;
      this._spPos[idx * 3 + 1] = y + 0.15;
      this._spPos[idx * 3 + 2] = z + Math.sin(a) * radius;
      this._spCol[idx * 3] = 1;
      this._spCol[idx * 3 + 1] = 0.95;
      this._spCol[idx * 3 + 2] = 0.8;
      this._spSize[idx] = 0.22;
      this._spLife[idx] = 0;
      this._spVel[idx * 3] = Math.cos(a) * 0.5;
      this._spVel[idx * 3 + 1] = 2.4;
      this._spVel[idx * 3 + 2] = Math.sin(a) * 0.5;
      this._spCount++;
    }
  }

  spawnPuff(x: number, y: number, z: number, count = 10): void {
    this._planeBurst(x, y + 0.15, z, count, 0.5, 0.05, 1.0);
  }

  spawnChunks(x: number, y: number, z: number, count = 12): void {
    this._planeBurst(x, y + 0.25, z, count, 0.6, 0.12, 2.4);
  }

  private _emit(x: number, y: number, z: number, count: number, life: number, speed: number, size: number, r: number, g: number, b: number): void {
    for (let i = 0; i < count && this._spCount < MAX_SPARKLES; i++) {
      const idx = this._spCount;
      this._spPos[idx * 3] = x;
      this._spPos[idx * 3 + 1] = y;
      this._spPos[idx * 3 + 2] = z;
      this._spCol[idx * 3] = r;
      this._spCol[idx * 3 + 1] = g;
      this._spCol[idx * 3 + 2] = b;
      this._spSize[idx] = size;
      this._spLife[idx] = 0;
      const a = Math.PI * 2 * (i / count);
      const e = 0.5 + Math.random() * 0.5;
      this._spVel[idx * 3] = Math.cos(a) * speed * e;
      this._spVel[idx * 3 + 1] = 3 + Math.random() * 3;
      this._spVel[idx * 3 + 2] = Math.sin(a) * speed * e;
      this._spCount++;
    }
  }

  private _planeBurst(x: number, y: number, z: number, count: number, life: number, size: number, speed: number): void {
    for (let i = 0; i < count && this._plCount < MAX_PLANES; i++) {
      const idx = this._plCount;
      const base = idx * 7;
      const a = Math.PI * 2 * (i / count);
      this._v.set(Math.cos(a) * speed, 2.6 + Math.random() * 2, Math.sin(a) * speed).normalize();
      this._q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this._v);
      const mBase = idx * 16;
      const m = this._plMat;
      const pos = new THREE.Vector3(x, y, z);
      new THREE.Matrix4().compose(pos, this._q, new THREE.Vector3(size, size, size)).toArray(m, mBase);
      this._plSt[base] = this._v.x * speed;
      this._plSt[base + 1] = this._v.y * speed;
      this._plSt[base + 2] = this._v.z * speed;
      this._plSt[base + 3] = 14;
      this._plSt[base + 4] = life;
      this._plSt[base + 5] = 0;
      this._plSt[base + 6] = size;
      this._plCount++;
    }
  }

  update(dt: number): void {
    const now = performance.now() * 0.003;
    // ---- sparkles ----
    const spPosArr = this._spPos;
    const spVelArr = this._spVel;
    const spLifeArr = this._spLife;
    const spSizeArr = this._spSize;
    for (let i = 0; i < this._spCount; i++) {
      const life = spLifeArr[i]!;
      const idx = i * 3;
      if (life < 0) {
        spSizeArr[i] = 0.14 + 0.1 * Math.abs(Math.sin(now + i * 13));
        continue;
      }
      const t = Math.min(1, life + dt / 0.5);
      spLifeArr[i] = t;
      spPosArr[idx] = (spPosArr[idx]!) + (spVelArr[idx]!) * dt;
      spPosArr[idx + 1] = (spPosArr[idx + 1]!) + (spVelArr[idx + 1]!) * dt;
      spPosArr[idx + 2] = (spPosArr[idx + 2]!) + (spVelArr[idx + 2]!) * dt;
      spVelArr[idx + 1] = (spVelArr[idx + 1]!) - 12 * dt;
      spSizeArr[i] = (spSizeArr[i]!) * (1 - t);
    }
    const spGeo = this.sparkles.geometry as THREE.BufferGeometry;
    spGeo.getAttribute('position')!.needsUpdate = true;
    spGeo.getAttribute('size')!.needsUpdate = true;
    this.sparkles.geometry.setDrawRange(0, this._spCount);

    // ---- planes ----
    for (let i = 0; i < this._plCount; i++) {
      const base = i * 7;
      const st = this._plSt;
      const age = st[base + 5]! + dt;
      st[base + 5] = age;
      const t = age / st[base + 4]!;
      const mBase = i * 16;
      const m = this._plMat;
      if (t >= 1) {
        m[mBase] = 0; m[mBase + 5] = 0; m[mBase + 10] = 0; // dead: zero scale
        continue;
      }
      const vy = st[base + 1]! - st[base + 3]! * age;
      m[mBase + 12] = (m[mBase + 12]!) + st[base]! * dt;
      m[mBase + 13] = (m[mBase + 13]!) + vy * dt;
      m[mBase + 14] = (m[mBase + 14]!) + st[base + 2]! * dt;
      const s = st[base + 6]! * (1 - t * 0.6);
      m[mBase] = s; m[mBase + 5] = s; m[mBase + 10] = s;
    }
    this.planes.instanceMatrix.needsUpdate = true;
    this.planes.count = this._plCount;
  }

  dispose(): void {
    (this.sparkles.geometry as THREE.BufferGeometry).dispose();
    (this.sparkles.material as THREE.Material).dispose();
    (this.planes.geometry as THREE.BufferGeometry).dispose();
    (this.planes.material as THREE.Material).dispose();
  }
}
