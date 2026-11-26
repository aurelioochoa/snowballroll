// Visual effects, all drawn from code (no texture files):
//   - one pool of particles (THREE.Points with a small shader that draws soft flakes, four-point
//     glints and fluttering confetti), recycled through a ring cursor so it never runs dry;
//   - ambient glitter on the powder, twinkling in the shader;
//   - falling snow, wrapped around the camera entirely on the GPU;
//   - tumbling snow chunks (one InstancedMesh of low-poly lumps) for bumps.
// update() allocates nothing: every particle lives in preallocated typed arrays.
import * as THREE from 'three';
import type { Course, Surface } from '../sim/types.js';
import { groundHeight, surfaceAt } from '../sim/course-query.js';

const MAX_PARTICLES = 1800;
const MAX_CHUNKS = 96;
const GLITTER = 420;
const SNOWFLAKES = 520;

export const SHAPE_DISC = 0;
export const SHAPE_GLINT = 1;
export const SHAPE_CONFETTI = 2;
const SHAPE_CRYSTAL = 3;

const CONFETTI_COLOURS: readonly (readonly [number, number, number])[] = [
  [1, 0.36, 0.36], [1, 0.78, 0.2], [0.3, 0.8, 1], [0.45, 0.9, 0.5], [0.85, 0.5, 1], [1, 0.55, 0.8],
];

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aShape;
attribute vec3 aColor;
attribute float aPhase;
uniform float uPixelScale;
uniform float uTime;
uniform vec3 uCenter;
uniform vec3 uBox;
uniform float uFall;
uniform float uSize;
uniform float uWind;
uniform float uTwinkle;
varying vec3 vColor;
varying float vAlpha;
varying float vShape;
varying float vDepth;
void main() {
  vec3 p = position;
  float size = aSize;
  float alpha = aAlpha;
#ifdef SNOWFALL
  float k = fract(aPhase * 7.13);
  p.y -= uTime * uFall * (0.7 + 0.6 * k);
  p.x += uTime * uWind * (0.6 + 0.7 * k) + sin(uTime * 0.8 + aPhase * 6.283) * 0.75;
  p.z += cos(uTime * 0.6 + aPhase * 4.0) * 0.4;
  p = mod(p - uCenter + uBox * 0.5, uBox) - uBox * 0.5 + uCenter;
  size = uSize * (0.48 + 0.95 * fract(aPhase * 3.7));
  alpha = 0.35 + 0.52 * k;
#endif
#ifdef TWINKLE
  float tw = abs(sin(uTime * 1.15 * uTwinkle + aPhase * 37.0));
  size *= 0.25 + 0.95 * tw * tw * tw;
#endif
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float depth = max(0.1, -mv.z);
  gl_PointSize = clamp(size * uPixelScale / depth, 0.0, 160.0);
  vColor = aColor;
  vAlpha = alpha;
  vShape = aShape;
  vDepth = depth;
#ifdef SNOWFALL
  // Near flakes fade so they never blot out the ball; far ones fade into the box edge.
  vAlpha *= smoothstep(1.2, 3.5, depth) * (1.0 - smoothstep(uBox.z * 0.3, uBox.z * 0.5, depth));
#endif
}`;

const FRAG = /* glsl */ `
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vColor;
varying float vAlpha;
varying float vShape;
varying float vDepth;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float r = length(p);
  float a;
  vec3 col = vColor;
  if (vShape < 0.5) {
    a = 1.0 - smoothstep(0.1, 0.5, r);
  } else if (vShape < 1.5) {
    float core = 1.0 - smoothstep(0.0, 0.22, r);
    float rx = (1.0 - smoothstep(0.0, 0.08, abs(p.y))) * (1.0 - smoothstep(0.04, 0.5, abs(p.x)));
    float ry = (1.0 - smoothstep(0.0, 0.08, abs(p.x))) * (1.0 - smoothstep(0.04, 0.5, abs(p.y)));
    a = max(core, max(rx, ry));
    col = mix(col, vec3(1.0), core * 0.7);
  } else if (vShape < 2.99) {
    float ang = fract(vShape) * 6.2832;
    float c = cos(ang), s = sin(ang);
    vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    a = 1.0 - smoothstep(0.3, 0.36, max(abs(q.x), abs(q.y) * 1.9));
  } else {
    vec2 edge = abs(p);
    float hex = max(edge.x, edge.y * 0.87 + edge.x * 0.5);
    a = 1.0 - smoothstep(0.32, 0.44, hex);
    col = mix(col * 0.63, vec3(0.94, 0.98, 1.0), 1.0 - smoothstep(0.12, 0.44, hex));
  }
  a *= vAlpha * (1.0 - smoothstep(uFogNear, uFogFar, vDepth));
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
}`;

function pointsMaterial(defines: Record<string, string>, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines,
    uniforms,
    transparent: true,
    depthWrite: false,
  });
}

export class Effects {
  readonly sparkles: THREE.Points;
  readonly glitter: THREE.Points;
  readonly snowfall: THREE.Points;
  readonly planes: THREE.InstancedMesh;

  private readonly _uniforms = {
    uPixelScale: { value: 600 },
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(36, 22, 46) },
    uFall: { value: 1.6 },
    uSize: { value: 0.07 },
    uWind: { value: 0.72 },
    uTwinkle: { value: 1 },
    uFogNear: { value: 40 },
    uFogFar: { value: 240 },
  };

  // Particle pool: GPU attributes plus CPU-side motion state.
  private readonly _pos = new Float32Array(MAX_PARTICLES * 3);
  private readonly _col = new Float32Array(MAX_PARTICLES * 3);
  private readonly _size = new Float32Array(MAX_PARTICLES);
  private readonly _alpha = new Float32Array(MAX_PARTICLES);
  private readonly _shape = new Float32Array(MAX_PARTICLES);
  private readonly _vel = new Float32Array(MAX_PARTICLES * 3);
  /** age, life, base size, base alpha, gravity, drag, growth, spin */
  private readonly _st = new Float32Array(MAX_PARTICLES * 8);
  private _cursor = 0;

  // Chunks: position, velocity, axis, angle, angular speed, age, life, size.
  private readonly _chPos = new Float32Array(MAX_CHUNKS * 3);
  private readonly _chVel = new Float32Array(MAX_CHUNKS * 3);
  private readonly _chAxis = new Float32Array(MAX_CHUNKS * 3);
  private readonly _chSt = new Float32Array(MAX_CHUNKS * 5);
  private _chCursor = 0;

  private _trailDebt = 0;
  private _reduced = false;
  private _budget = 1;
  private _ambientCount = 0;
  private _celebrate = 0;
  private _celebrateBig = false;
  private readonly _celebrateAt = new THREE.Vector3();
  private _celebrateH = 1;
  private _celebrateDebt = 0;

  private readonly _m = new THREE.Matrix4();
  private readonly _q = new THREE.Quaternion();
  private readonly _v = new THREE.Vector3();
  private readonly _s = new THREE.Vector3();
  private readonly _axis = new THREE.Vector3();

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this._pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this._col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this._size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this._alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aShape', new THREE.BufferAttribute(this._shape, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES), 1));
    this.sparkles = new THREE.Points(geo, pointsMaterial({}, this._uniforms));
    this.sparkles.frustumCulled = false;
    this.sparkles.renderOrder = 3;

    const glitterGeo = new THREE.BufferGeometry();
    glitterGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GLITTER * 3), 3));
    glitterGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(GLITTER * 3).fill(1), 3));
    glitterGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(GLITTER).fill(0.16), 1));
    glitterGeo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(GLITTER).fill(1), 1));
    glitterGeo.setAttribute('aShape', new THREE.BufferAttribute(new Float32Array(GLITTER).fill(SHAPE_GLINT), 1));
    const phases = new Float32Array(GLITTER);
    for (let i = 0; i < GLITTER; i++) phases[i] = Math.random();
    glitterGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    glitterGeo.setDrawRange(0, 0);
    this.glitter = new THREE.Points(glitterGeo, pointsMaterial({ TWINKLE: '1' }, this._uniforms));
    this.glitter.frustumCulled = false;

    const snowGeo = new THREE.BufferGeometry();
    const snowPos = new Float32Array(SNOWFLAKES * 3);
    const snowPhase = new Float32Array(SNOWFLAKES);
    const box = this._uniforms.uBox.value;
    for (let i = 0; i < SNOWFLAKES; i++) {
      snowPos[i * 3] = Math.random() * box.x;
      snowPos[i * 3 + 1] = Math.random() * box.y;
      snowPos[i * 3 + 2] = Math.random() * box.z;
      snowPhase[i] = Math.random();
    }
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    snowGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(SNOWFLAKES * 3).fill(1), 3));
    snowGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(SNOWFLAKES), 1));
    snowGeo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(SNOWFLAKES), 1));
    snowGeo.setAttribute('aShape', new THREE.BufferAttribute(new Float32Array(SNOWFLAKES), 1));
    snowGeo.setAttribute('aPhase', new THREE.BufferAttribute(snowPhase, 1));
    this.snowfall = new THREE.Points(snowGeo, pointsMaterial({ SNOWFALL: '1' }, this._uniforms));
    this.snowfall.frustumCulled = false;
    this.snowfall.renderOrder = 4;

    const chunkGeo = new THREE.IcosahedronGeometry(1, 0);
    const chunkMat = new THREE.MeshLambertMaterial({ color: 0xf2f8ff, flatShading: true, emissive: 0x18283a });
    this.planes = new THREE.InstancedMesh(chunkGeo, chunkMat, MAX_CHUNKS);
    this.planes.frustumCulled = false;
    this.planes.count = 0;
    for (let i = 0; i < MAX_CHUNKS; i++) {
      this._m.makeScale(0, 0, 0);
      this.planes.setMatrixAt(i, this._m);
    }
  }

  setReducedMotion(on: boolean): void {
    this._reduced = on;
    this.snowfall.visible = !on;
    this._uniforms.uTwinkle.value = on ? 0 : 1;
    if (on) this._celebrate = 0;
  }

  setBudget(budget: number): void {
    this._budget = budget;
    this.snowfall.geometry.setDrawRange(0, Math.round(SNOWFLAKES * budget));
    this.glitter.geometry.setDrawRange(0, Math.round(this._ambientCount * budget));
  }

  setWind(speed: number): void {
    this._uniforms.uWind.value = speed;
  }

  setFog(near: number, far: number): void {
    this._uniforms.uFogNear.value = near;
    this._uniforms.uFogFar.value = far;
  }

  /** Ambient powder glitter, scattered deterministically over powder patches of the course. */
  spawnAmbient(course: Course): void {
    const attr = this.glitter.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    let seed = 0x165667b1;
    const next = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let mixed = seed;
      mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
    const halfW = course.halfWidth;
    let n = 0;
    let tries = 0;
    while (n < GLITTER && tries < GLITTER * 40) {
      tries++;
      const s = next() * course.length;
      const x = (next() * 2 - 1) * (halfW - 1);
      if (surfaceAt(course, s, x) !== 'powder') continue;
      arr[n * 3] = x;
      arr[n * 3 + 1] = groundHeight(course, s, x) + 0.06;
      arr[n * 3 + 2] = -s;
      n++;
    }
    attr.needsUpdate = true;
    this._ambientCount = n;
    this.setBudget(this._budget);
    // Clear the pools for a fresh course.
    this._alpha.fill(0);
    this._size.fill(0);
    for (let i = 0; i < MAX_PARTICLES; i++) this._st[i * 8 + 1] = 0;
    for (let i = 0; i < MAX_CHUNKS; i++) this._chSt[i * 5 + 4] = 0;
    this._celebrate = 0;
    this._trailDebt = 0;
  }

  /** One particle. Velocities in m/s; gravity in m/s² (negative floats up); drag per second. */
  spawn(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    life: number, size: number, r: number, g: number, b: number,
    shape = SHAPE_DISC, gravity = 9, drag = 0.8, growth = 0, alpha = 1,
  ): void {
    const i = this._cursor;
    this._cursor = (i + 1) % MAX_PARTICLES;
    const k = i * 3;
    this._pos[k] = x; this._pos[k + 1] = y; this._pos[k + 2] = z;
    this._vel[k] = vx; this._vel[k + 1] = vy; this._vel[k + 2] = vz;
    this._col[k] = r; this._col[k + 1] = g; this._col[k + 2] = b;
    this._size[i] = 0;
    this._alpha[i] = 0;
    this._shape[i] = shape === SHAPE_CONFETTI ? SHAPE_CONFETTI + Math.random() * 0.99 : shape;
    const st = i * 8;
    this._st[st] = 0;
    this._st[st + 1] = life;
    this._st[st + 2] = size;
    this._st[st + 3] = alpha;
    this._st[st + 4] = gravity;
    this._st[st + 5] = drag;
    this._st[st + 6] = growth;
    this._st[st + 7] = shape === SHAPE_CONFETTI ? (Math.random() * 2 - 1) * 2.5 : 0;
  }

  private _n(count: number): number {
    return Math.max(1, Math.round(count * this._budget * (this._reduced ? 0.3 : 1)));
  }

  /**
   * Snow kicked up behind the rolling ball, every frame it is on the ground. More on powder,
   * glints on powder and ice, and a spray to the outside when it carves a hard turn.
   */
  trail(x: number, groundY: number, z: number, radius: number, speed: number, lateral: number, surface: Surface, dt: number): void {
    const base = surface === 'powder' ? 30 : surface === 'packed' ? 16 : 7;
    let rate = base * THREE.MathUtils.clamp(speed / 10, 0.4, 1.7);
    const carve = Math.abs(lateral);
    if (carve > 2.2) rate += 22 * Math.min(1, (carve - 2.2) / 2.5);
    rate *= this._budget * (this._reduced ? 0.3 : 1);
    this._trailDebt += rate * dt;
    const sz = 0.05 + radius * 0.24;
    while (this._trailDebt >= 1) {
      this._trailDebt -= 1;
      const side = carve > 2.2 && Math.random() < 0.5 ? -Math.sign(lateral) : 0;
      const px = x + (side !== 0 ? side * radius * 0.7 : (Math.random() - 0.5) * radius * 1.1);
      const pz = z + radius * (0.15 + Math.random() * 0.3);
      const vx = side !== 0 ? side * (1.4 + Math.random() * 2.2) * (0.6 + radius) : lateral * 0.35 + (Math.random() - 0.5) * 1.6 * (0.5 + radius);
      const vy = (1.1 + Math.random() * 1.9) * (0.7 + radius * 0.6);
      const vz = -speed * 0.3 + (Math.random() - 0.5) * 1.2;
      const glint = surface === 'ice' ? Math.random() < 0.45 : surface === 'powder' ? Math.random() < 0.16 : false;
      if (glint) {
        const ice = surface === 'ice';
        this.spawn(px, groundY + 0.05, pz, vx * 0.6, vy * 0.8, vz, 0.5 + Math.random() * 0.3, sz * 0.9,
          ice ? 0.66 : 1, ice ? 0.92 : 0.95, ice ? 1 : 0.75, ice ? SHAPE_CRYSTAL : SHAPE_GLINT, 6, 1.2);
      } else {
        // A touch of blue, or the spray vanishes against bright white powder.
        const shade = 0.8 + Math.random() * 0.12;
        this.spawn(px, groundY + 0.04, pz, vx, vy, vz, 0.45 + Math.random() * 0.4, sz * (0.7 + Math.random() * 0.6),
          shade * 0.9, shade * 0.96, 1, SHAPE_DISC, 7.5, 1.4, 0.9, 1);
      }
    }
  }

  /** A thing scooped up: a puff of snow and a few glints. */
  pickup(x: number, y: number, z: number, size: number, r = 1, g = 0.85, b = 0.4): void {
    const big = size > 0.06;
    const n = this._n(big ? 16 : 8);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = (big ? 2.4 : 1.6) * (0.6 + Math.random() * 0.6);
      this.spawn(x, y, z, Math.cos(a) * sp, 1.5 + Math.random() * 2, Math.sin(a) * sp, 0.45 + Math.random() * 0.25,
        (big ? 0.16 : 0.09) * (0.8 + Math.random() * 0.4), 0.94, 0.97, 1, SHAPE_DISC, 6, 2, 1.2);
    }
    const m = this._n(big ? 7 : 4);
    for (let i = 0; i < m; i++) {
      this.spawn(x, y + 0.05, z, (Math.random() - 0.5) * 2.4, 2.5 + Math.random() * 2.5, (Math.random() - 0.5) * 2.4,
        0.6 + Math.random() * 0.3, big ? 0.2 : 0.14, r, g, b, SHAPE_GLINT, 6, 1);
    }
  }

  /** A snowman kit piece: a fountain of gold and coloured stars, and a ring. */
  kit(x: number, y: number, z: number, scale = 1): void {
    const n = this._n(34);
    for (let i = 0; i < n; i++) {
      const gold = i % 3 !== 0;
      const c = CONFETTI_COLOURS[i % CONFETTI_COLOURS.length]!;
      this.spawn(x, y, z, (Math.random() - 0.5) * 4 * scale, (4 + Math.random() * 4) * Math.sqrt(scale), (Math.random() - 0.5) * 4 * scale,
        0.9 + Math.random() * 0.5, 0.26 * scale, gold ? 1 : c[0], gold ? 0.82 : c[1], gold ? 0.25 : c[2], SHAPE_GLINT, 7, 0.8);
    }
    this.ring(x, y, z, 0.6 * scale, 2.6 * scale, this._n(24), 1, 0.86, 0.35, 0.2 * scale);
    const m = this._n(18);
    for (let i = 0; i < m; i++) {
      const c = CONFETTI_COLOURS[i % CONFETTI_COLOURS.length]!;
      this.spawn(x, y, z, (Math.random() - 0.5) * 3.5 * scale, (3 + Math.random() * 3) * Math.sqrt(scale), (Math.random() - 0.5) * 3.5 * scale,
        1.2 + Math.random() * 0.6, 0.16 * scale, c[0], c[1], c[2], SHAPE_CONFETTI, 4, 1.6);
    }
  }

  /** A horizontal ring of glints racing outwards. */
  ring(x: number, y: number, z: number, radius: number, speed: number, count: number, r: number, g: number, b: number, size: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      this.spawn(x + c * radius, y, z + s * radius, c * speed, 0.6, s * speed, 0.7, size, r, g, b, SHAPE_GLINT, 0.5, 1.8);
    }
  }

  /** A bump: tumbling chunks and a cloud of snow. */
  bump(x: number, y: number, z: number, size: number): void {
    this.spawnChunks(x, y, z, this._n(12), size);
    const n = this._n(14);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1 + Math.random() * 2.2;
      this.spawn(x, y, z, Math.cos(a) * sp, 0.8 + Math.random() * 1.6, Math.sin(a) * sp, 0.6 + Math.random() * 0.4,
        0.22 + size * 0.3, 0.95, 0.97, 1, SHAPE_DISC, 2, 2.2, 2.2, 0.85);
    }
  }

  /** A new size step: a big ring of light, a fountain and confetti, scaled with the ball. */
  step(x: number, y: number, z: number, radius: number): void {
    const k = 0.6 + radius * 1.6;
    this.ring(x, y, z, radius * 1.1, 5 * k, this._n(36), 0.55, 0.85, 1, 0.22 * k);
    this.ring(x, y + radius * 0.6, z, radius * 1.1, 3.4 * k, this._n(24), 1, 0.9, 0.45, 0.18 * k);
    const n = this._n(30);
    for (let i = 0; i < n; i++) {
      const c = CONFETTI_COLOURS[i % CONFETTI_COLOURS.length]!;
      this.spawn(x + (Math.random() - 0.5) * radius, y + radius, z, (Math.random() - 0.5) * 4 * k, (4 + Math.random() * 4) * Math.sqrt(k),
        (Math.random() - 0.5) * 4 * k, 1.3 + Math.random() * 0.5, 0.13 * k, c[0], c[1], c[2], SHAPE_CONFETTI, 4, 1.5);
    }
  }

  /** Landing from a ramp: a low splash of snow all round. */
  land(x: number, y: number, z: number, radius: number): void {
    const n = this._n(26);
    const k = 0.7 + radius;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = (2.4 + Math.random() * 1.6) * k;
      this.spawn(x + Math.cos(a) * radius, y + 0.05, z + Math.sin(a) * radius, Math.cos(a) * sp, 1.2 + Math.random() * 1.4, Math.sin(a) * sp,
        0.5 + Math.random() * 0.3, (0.1 + radius * 0.25) * (0.8 + Math.random() * 0.5), 0.93, 0.97, 1, SHAPE_DISC, 7, 2.5, 1);
    }
    if (!this._reduced) {
      this.ring(x, y + 0.08, z, radius * 0.75, k * 3.2, this._n(16), 0.77, 0.93, 1, k * 0.12);
      this.spawnChunks(x, y + 0.1, z, this._n(8), Math.min(0.66, radius));
    }
  }

  /** Take-off: a puff under the ball. */
  takeoff(x: number, y: number, z: number, radius: number): void {
    const n = this._n(12);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawn(x, y + 0.05, z, Math.cos(a) * 1.2, 0.6 + Math.random(), Math.sin(a) * 1.2 + 1.5,
        0.5, 0.12 + radius * 0.3, 0.95, 0.98, 1, SHAPE_DISC, 2, 2, 1.5, 0.8);
    }
  }

  /** A soft bounce off a snowbank: spray thrown back towards the middle. */
  bank(x: number, y: number, z: number, side: number, radius: number): void {
    const n = this._n(14);
    for (let i = 0; i < n; i++) {
      this.spawn(x + side * radius, y + 0.05, z, -side * (1 + Math.random() * 2.5), 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2,
        0.5 + Math.random() * 0.3, 0.09 + radius * 0.25, 0.94, 0.97, 1, SHAPE_DISC, 8, 1.5, 1);
    }
  }

  /** A gentle stream of golden glints rising from a kit piece, so a kid's eye finds it. */
  beacon(x: number, y: number, z: number, scale: number, dt: number): void {
    const rate = (this._reduced ? 4 : 12) * this._budget;
    if (Math.random() > rate * dt) return;
    this.spawn(x + (Math.random() - 0.5) * 0.4 * scale, y + Math.random() * 0.2, z + (Math.random() - 0.5) * 0.4 * scale,
      (Math.random() - 0.5) * 0.3, 1 + Math.random() * 0.8, (Math.random() - 0.5) * 0.3,
      1.1 + Math.random() * 0.5, 0.12 * scale, 1, 0.8, 0.2, SHAPE_GLINT, -0.4, 0.4);
  }

  /** A puff where a snowman part lands during the assembly. */
  assemblyPuff(x: number, y: number, z: number, r: number, sparkle: boolean): void {
    const n = this._n(14);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = (1.4 + Math.random()) * (0.5 + r * 0.6);
      if (sparkle) {
        this.spawn(x, y, z, Math.cos(a) * sp, 1.5 + Math.random() * 1.5, Math.sin(a) * sp, 0.7, 0.12 + r * 0.12, 1, 0.88, 0.4, SHAPE_GLINT, 3, 1.2);
      } else {
        this.spawn(x + Math.cos(a) * r, y, z + Math.sin(a) * r, Math.cos(a) * sp, 0.5 + Math.random(), Math.sin(a) * sp,
          0.6, 0.14 + r * 0.25, 0.95, 0.98, 1, SHAPE_DISC, 1, 2.4, 1.4, 0.85);
      }
    }
  }

  /** Confetti fountains either side of the finished snowman for a few seconds. */
  celebrate(x: number, y: number, z: number, height: number, big: boolean): void {
    if (this._reduced) return;
    this._celebrate = big ? 3.2 : 2.2;
    this._celebrateBig = big;
    this._celebrateAt.set(x, y, z);
    this._celebrateH = Math.max(1, height);
    this._celebrateDebt = 0;
  }

  spawnChunks(x: number, y: number, z: number, count: number, size = 0.3): void {
    for (let i = 0; i < count; i++) {
      const c = this._chCursor;
      this._chCursor = (c + 1) % MAX_CHUNKS;
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const sp = 1.6 + Math.random() * 2.2;
      this._chPos[c * 3] = x; this._chPos[c * 3 + 1] = y; this._chPos[c * 3 + 2] = z;
      this._chVel[c * 3] = Math.cos(a) * sp;
      this._chVel[c * 3 + 1] = 2.5 + Math.random() * 2.5;
      this._chVel[c * 3 + 2] = Math.sin(a) * sp;
      this._axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this._chAxis[c * 3] = this._axis.x; this._chAxis[c * 3 + 1] = this._axis.y; this._chAxis[c * 3 + 2] = this._axis.z;
      const st = c * 5;
      this._chSt[st] = Math.random() * 6; // angle
      this._chSt[st + 1] = 6 + Math.random() * 8; // angular speed
      this._chSt[st + 2] = 0; // age
      this._chSt[st + 3] = (0.05 + size * 0.16) * (0.6 + Math.random() * 0.8); // size
      this._chSt[st + 4] = 0.7 + Math.random() * 0.3; // life
    }
  }

  /** Kept for the demo page: a burst of glints. */
  spawnBurst(x: number, y: number, z: number, count = 18): void { this.kit(x, y, z, count / 34); }
  spawnRing(x: number, y: number, z: number, radius = 0.7, count = 16): void { this.ring(x, y, z, radius, 2.4, count, 1, 0.95, 0.8, 0.22); }
  spawnPuff(x: number, y: number, z: number): void { this.takeoff(x, y, z, 0.2); }

  /**
   * Advance everything. `center` is where the falling snow is wrapped (the camera), `pixelScale`
   * turns a world size at one metre into pixels, and `snowScale` grows the snowfall box with the
   * camera distance so a Giant still rolls through snow.
   */
  update(dt: number, time: number, center: THREE.Vector3, pixelScale: number, snowScale: number): void {
    const u = this._uniforms;
    u.uTime.value = time;
    u.uPixelScale.value = pixelScale;
    u.uCenter.value.copy(center);
    u.uBox.value.set(36 * snowScale, 22 * snowScale, 46 * snowScale);
    u.uSize.value = 0.07 * snowScale;
    u.uFall.value = 1.6 * Math.sqrt(snowScale);

    if (this._celebrate > 0) this._celebrateStep(dt);

    const pos = this._pos;
    const vel = this._vel;
    const st = this._st;
    let drawCount = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const b = i * 8;
      const life = st[b + 1]!;
      if (life <= 0) continue;
      const age = st[b]! + dt;
      if (age >= life) {
        st[b + 1] = 0;
        this._alpha[i] = 0;
        this._size[i] = 0;
        continue;
      }
      drawCount = i + 1;
      st[b] = age;
      const t = age / life;
      const k = i * 3;
      const drag = Math.max(0, 1 - st[b + 5]! * dt);
      vel[k] = vel[k]! * drag;
      vel[k + 1] = (vel[k + 1]! - st[b + 4]! * dt) * drag;
      vel[k + 2] = vel[k + 2]! * drag;
      pos[k] = pos[k]! + vel[k]! * dt;
      pos[k + 1] = pos[k + 1]! + vel[k + 1]! * dt;
      pos[k + 2] = pos[k + 2]! + vel[k + 2]! * dt;
      const fadeIn = t < 0.08 ? t / 0.08 : 1;
      const fadeOut = t > 0.55 ? 1 - (t - 0.55) / 0.45 : 1;
      this._alpha[i] = st[b + 3]! * fadeIn * fadeOut;
      this._size[i] = st[b + 2]! * (1 + st[b + 6]! * t) * (this._shape[i]! >= SHAPE_CONFETTI ? 1 : 0.75 + 0.25 * fadeOut);
      const spin = st[b + 7]!;
      if (spin !== 0) {
        const sh = this._shape[i]! - SHAPE_CONFETTI + spin * dt;
        this._shape[i] = SHAPE_CONFETTI + (sh - Math.floor(sh)) * 0.99;
      }
    }
    const geo = this.sparkles.geometry;
    geo.setDrawRange(0, drawCount);
    this.sparkles.visible = drawCount > 0;
    if (drawCount > 0) {
      (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (geo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
      (geo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (geo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
      (geo.getAttribute('aShape') as THREE.BufferAttribute).needsUpdate = true;
    }

    // Chunks tumble, fall and shrink away.
    let alive = 0;
    for (let c = 0; c < MAX_CHUNKS; c++) {
      const s = c * 5;
      const life = this._chSt[s + 4]!;
      if (life <= 0) continue;
      const age = this._chSt[s + 2]! + dt;
      if (age >= life) {
        this._chSt[s + 4] = 0;
        continue;
      }
      this._chSt[s + 2] = age;
      const k = c * 3;
      this._chVel[k + 1] = this._chVel[k + 1]! - 13 * dt;
      this._chPos[k] = this._chPos[k]! + this._chVel[k]! * dt;
      this._chPos[k + 1] = this._chPos[k + 1]! + this._chVel[k + 1]! * dt;
      this._chPos[k + 2] = this._chPos[k + 2]! + this._chVel[k + 2]! * dt;
      const angle = this._chSt[s]! + this._chSt[s + 1]! * dt;
      this._chSt[s] = angle;
      this._axis.set(this._chAxis[k]!, this._chAxis[k + 1]!, this._chAxis[k + 2]!);
      this._q.setFromAxisAngle(this._axis, angle);
      const t = age / life;
      const size = this._chSt[s + 3]! * (t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1);
      this._v.set(this._chPos[k]!, this._chPos[k + 1]!, this._chPos[k + 2]!);
      this._s.set(size, size * 0.8, size);
      this._m.compose(this._v, this._q, this._s);
      this.planes.setMatrixAt(alive++, this._m);
    }
    this.planes.count = alive;
    this.planes.visible = alive > 0;
    if (alive > 0) this.planes.instanceMatrix.needsUpdate = true;
  }

  private _celebrateStep(dt: number): void {
    this._celebrate -= dt;
    const rate = (this._celebrateBig ? 90 : 55) * this._budget;
    this._celebrateDebt += rate * dt;
    const h = this._celebrateH;
    const at = this._celebrateAt;
    const k = Math.sqrt(h / 2);
    while (this._celebrateDebt >= 1) {
      this._celebrateDebt -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      const c = CONFETTI_COLOURS[Math.floor(Math.random() * CONFETTI_COLOURS.length)]!;
      const gx = at.x + side * h * 0.45;
      if (Math.random() < 0.7) {
        this.spawn(gx, at.y, at.z, -side * (0.6 + Math.random() * 1.6) * k, (3.8 + Math.random() * 2.6) * k, (Math.random() - 0.5) * 2 * k,
          2 + Math.random() * 0.8, 0.12 * k + 0.06, c[0], c[1], c[2], SHAPE_CONFETTI, 4.5 * k, 1.1);
      } else {
        this.spawn(gx, at.y, at.z, -side * (0.4 + Math.random()) * k, (3.4 + Math.random() * 2.4) * k, (Math.random() - 0.5) * 1.6 * k,
          1.4 + Math.random() * 0.5, 0.2 * k + 0.08, 1, 0.88, 0.4, SHAPE_GLINT, 4 * k, 1);
      }
    }
  }

  dispose(): void {
    for (const obj of [this.sparkles, this.glitter, this.snowfall]) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
    this.planes.geometry.dispose();
    this.planes.dispose();
    (this.planes.material as THREE.Material).dispose();
  }
}
