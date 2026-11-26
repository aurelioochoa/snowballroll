import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Course, RunState, BallState, RunEvent, SnowmanRecord, ThingKind, Attached, PlacedThing } from '../sim/types.js';
import { groundHeight, surfaceAt } from '../sim/course-query.js';
import { THINGS, THING_KINDS, canScoop } from '../sim/things.js';
import { SINK_RATIO, MAX_ATTACHED, SNOWMAN_BODY_RATIO, SNOWMAN_HEAD_RATIO, START_SPEED, MAX_SPEED } from '../sim/constants.js';
import { makeThingKit } from './thing-geometries.js';
import type { ThingKit } from './thing-geometries.js';
import { Terrain } from './terrain.js';
import { Forest, makeCourseDressing } from './scenery.js';
import { Effects } from './effects.js';
import { SnowmanDrawer } from './snowman.js';
import type { SnowmanFrame, SnowmanInstance } from './snowman.js';
import { MountainSky } from './sky.js';
import type { Daylight } from './sky.js';
import { makeShadowTexture } from './textures.js';

const DIST_PER_RADIUS = 22;
const DIST_MIN = 2.6;
const DIST_MAX = 34;
const ASSEMBLY_DURATION = 2.5;
/** Assembly progress at which every piece (hat included) has landed; see snowman.ts slots. */
const ASSEMBLY_END = 1.35;
const HIDDEN_SNOWMAN: SnowmanFrame = {
  baseX: 0, baseY: 0, baseZ: 0, baseR: 0,
  kit: { carrot: false, sticks: false, scarf: false, hat: false, buttons: false },
  hatStyle: 'bobble', earlier: [], progress: 0, done: false,
};
const FOG_NEAR = 40;
const FOG_FAR = 240;
const TIER_SCALE = [1, 0.85, 0.69];
const TIER_PARTICLES = [1, 0.76, 0.46];
const FLIGHT_DURATION = 0.4;
const Y = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _target = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _scaleV = new THREE.Vector3();
const _worldDir = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _attachPos = new THREE.Vector3();
const _trailPos = new THREE.Vector3();
const _trailQuat = new THREE.Quaternion();
const _trailScale = new THREE.Vector3();
const _shadowPos = new THREE.Vector3();
const _shadowQuat = new THREE.Quaternion();
const _shadowScale = new THREE.Vector3();
const _xAxis = new THREE.Vector3(1, 0, 0);
const _ringPos = new THREE.Vector3();
const _ringQuat = new THREE.Quaternion();
const _ringScale = new THREE.Vector3();
const _groundQ = new THREE.Quaternion();
const RING_BLUE = new THREE.Color(0x1f9dff);
const RING_GOLD = new THREE.Color(0xffb800);
const RING_HAZARD = new THREE.Color(0xdd5738);
const MAX_RINGS = 160;
const BEHIND_METRES = 95;
const AHEAD_METRES = 252;

export type EffectsLevel = 'auto' | 'low' | 'high';

/** What the snowman assembly just did this frame, for sound and sparkle. */
export type AssemblyCue = 'body' | 'head' | 'face' | 'carrot' | 'sticks' | 'scarf' | 'hat' | 'done';
/** Assembly progress at which each cue fires (snowman.ts: pops, and the kit pieces landing). */
const CUES: readonly { at: number; cue: AssemblyCue }[] = [
  { at: 0.06, cue: 'body' }, { at: 0.31, cue: 'head' }, { at: 0.52, cue: 'face' },
  { at: 0.87, cue: 'carrot' }, { at: 1.0, cue: 'sticks' }, { at: 1.13, cue: 'scarf' },
  { at: 1.25, cue: 'hat' }, { at: 1.35, cue: 'done' },
];

export interface Flight {
  thingId: number;
  kind: ThingKind;
  from: THREE.Vector3;
  slopeQ: THREE.Quaternion;
  t: number;
  dur: number;
  attached: Attached;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly hemi: THREE.HemisphereLight;
  readonly sun: THREE.DirectionalLight;
  readonly effects: Effects;

  private _tier = 0;
  private _fpsTime = 0;
  private _fpsFrames = 0;
  private _fastWindows = 0;
  private _viewportWidth = 1;
  private _viewportHeight = 1;
  private _devicePixelRatio = 1;
  private _effectsLevel: EffectsLevel = 'auto';
  private _daylight: Daylight | null = null;
  private readonly _sky = new MountainSky();
  private _reducedMotion = false;
  private _gallery = false;

  private _course: Course | null = null;
  private _meadow: SnowmanRecord[] = [];
  private _terrain: Terrain | null = null;
  private _forest: Forest | null = null;
  private _dressing: ReturnType<typeof makeCourseDressing> = null;
  private _ramp: THREE.Mesh | null = null;
  private _thingMesh = new Map<ThingKind, THREE.InstancedMesh>();
  private _thingKit = new Map<ThingKind, ThingKit>();
  private _kindIds = new Map<ThingKind, number[]>();
  private _terrainThingMatrices: THREE.Matrix4[] = [];
  private _thingMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });

  private _shadows: THREE.InstancedMesh;
  private _shadowTreeIds: number[] = [];
  private _shadowBallIdx = 0;
  private _shadowMat = new THREE.MeshBasicMaterial({
    color: 0x21384b, map: makeShadowTexture(), opacity: 0.55, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });

  private _ball: THREE.Mesh;
  private _trailMesh: THREE.InstancedMesh;
  private _attachQ = new THREE.Quaternion();
  private _ballQ = new THREE.Quaternion();
  private _trailX = new Float32Array(48);
  private _trailZ = new Float32Array(48);
  private _trailY = new Float32Array(48);
  private _trailN = 0;

  private _snowman: SnowmanDrawer | null = null;
  private _snowSkip = false;
  /** Seconds since the run reached 'done'. */
  private _snowClock = 0;
  private _snowDone = false;
  private _snowEarlier: SnowmanInstance[] = [];

  private _camPos = new THREE.Vector3();
  private _snapCamera = true;
  private _nudge = new THREE.Vector3();
  private _stepEase = 1;

  private _onLost: (() => void) | null = null;
  private _onLostCtx = () => { this._contextLost(); };
  private _onRestore = () => { this._contextRestored(); };

  private readonly _flightMatched = new Set<Attached>();
  private _flights: Flight[] = [];
  private readonly _snowmanFrame: SnowmanFrame = { ...HIDDEN_SNOWMAN };

  /** Assembly cues crossed during the last render() call. Read by the game loop. */
  readonly cues: AssemblyCue[] = [];
  private _lastProgress = 0;
  private _time = 0;
  private _fovKick = 0;
  /** The field of view solved at resize; play only adds the speed kick on top of it. */
  private _baseFov = 60;
  private _kitIds: number[] = [];
  private _rings: THREE.InstancedMesh;
  private _ringMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1200);
    this.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xd8efff, FOG_NEAR, FOG_FAR);
    this.scene.add(this._sky.mesh);

    // three.js Lambert divides by π, so white snow needs about π of light to read white.
    this.hemi = new THREE.HemisphereLight(0xeef8ff, 0xc4d6ea, 2.3);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff4e6, 2.1);
    // High on the forward left, to rim the snowball and give the piste a clear light direction.
    this.sun.position.set(-24, 35, -16);
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.effects = new Effects();
    this.effects.setFog(FOG_NEAR, FOG_FAR);
    this.scene.add(this.effects.glitter, this.effects.sparkles, this.effects.planes, this.effects.snowfall);
    this.setDaylight('alpine');

    // Rings on the snow under everything the ball can scoop up right now (blue) and under the
    // kit pieces (gold): "roll into the circles" needs no words, and when the ball grows a
    // size step the logs, then the posts, light up too.
    const ringGeo = new THREE.RingGeometry(0.74, 1, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this._rings = new THREE.InstancedMesh(ringGeo, this._ringMat, MAX_RINGS);
    this._rings.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_RINGS * 3), 3);
    this._rings.frustumCulled = false;
    this._rings.count = 0;
    this._rings.renderOrder = 2;
    this.scene.add(this._rings);

    const shadowGeo = new THREE.CircleGeometry(0.5, 20);
    shadowGeo.rotateX(-Math.PI / 2);
    this._shadows = new THREE.InstancedMesh(shadowGeo, this._shadowMat, 1);
    this.scene.add(this._shadows);

    // Index the icosphere first: displacing a non-indexed one splits shared corners into cracks.
    const ballGeo = mergeVertices(new THREE.IcosahedronGeometry(1, 4).deleteAttribute('normal').deleteAttribute('uv'));
    // Soft lumps (~5 %) as a smooth function of direction, and a faint blue in the hollows.
    const pos = ballGeo.attributes.position as THREE.BufferAttribute;
    const count = pos.count;
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const lump = 0.6 * Math.sin(vx * 5.1 + vy * 1.7) * Math.cos(vz * 4.3 - vx * 2.2) + 0.4 * Math.sin(vy * 7.3 + vz * 3.1);
      const grain = Math.sin(vx * 39 + vy * 29) * Math.cos(vz * 33 + vx * 14);
      const k = 1 + 0.036 * lump + 0.011 * grain;
      pos.setXYZ(i, vx * k, vy * k, vz * k);
      const shade = 0.91 + 0.06 * (lump * 0.5 + 0.5) + grain * 0.022;
      colours[i * 3] = shade * 0.93;
      colours[i * 3 + 1] = shade * 0.975;
      colours[i * 3 + 2] = 0.99;
    }
    ballGeo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    ballGeo.computeVertexNormals();
    const ballMat = new THREE.MeshPhongMaterial({
      color: 0xffffff, vertexColors: true, emissive: 0x122639, specular: 0x385b72, shininess: 21,
    });
    this._ball = new THREE.Mesh(ballGeo, ballMat);
    this._ball.frustumCulled = false;
    this.scene.add(this._ball);

    const trailGeo = new THREE.PlaneGeometry(1, 1);
    trailGeo.rotateX(-Math.PI / 2);
    const trailMat = new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.55, depthWrite: false });
    this._trailMesh = new THREE.InstancedMesh(trailGeo, trailMat, 48);
    this.scene.add(this._trailMesh);

    canvas.addEventListener('webglcontextlost', this._onLostCtx);
    canvas.addEventListener('webglcontextrestored', this._onRestore);
  }

  get tier(): number { return this._tier; }

  setReducedMotion(on: boolean): void {
    this._reducedMotion = on;
    this.effects.setReducedMotion(on);
    if (on) {
      this._nudge.set(0, 0, 0);
      this._stepEase = 1;
      this._fovKick = 0;
    }
  }

  setDaylight(preset: Daylight): void {
    if (this._daylight === preset) return;
    this._daylight = preset;
    this._sky.apply(preset, this.scene.fog as THREE.Fog, this.hemi, this.sun);
    this.scene.background = (this.scene.fog as THREE.Fog).color;
    this.effects.setWind(preset === 'rose' ? 0.33 : preset === 'moon' ? 1.08 : 0.72);
  }

  setEffectsLevel(level: EffectsLevel): void {
    if (this._effectsLevel === level) return;
    this._effectsLevel = level;
    this._fpsFrames = 0;
    this._fpsTime = 0;
    this._fastWindows = 0;
    if (level !== 'auto') this._applyTier(level === 'high' ? 0 : 2);
  }

  resize(width: number, height: number, devicePixelRatio: number): void {
    width = this._viewportWidth = Math.max(1, width);
    height = this._viewportHeight = Math.max(1, height);
    this._devicePixelRatio = devicePixelRatio;
    const pr = Math.min(devicePixelRatio, 1.5) * TIER_SCALE[this._tier]!;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this._solveFov(DIST_MAX, width / height);
    this._baseFov = this.camera.fov;
    this.camera.updateProjectionMatrix();
  }

  private _applyTier(tier: number): void {
    if (tier === this._tier) return;
    this._tier = tier;
    this.effects.setBudget(TIER_PARTICLES[tier]!);
    this.resize(this._viewportWidth, this._viewportHeight, this._devicePixelRatio);
  }

  private _measureFrame(dt: number): void {
    if (this._effectsLevel !== 'auto' || dt <= 0 || dt > 0.4) return;
    this._fpsTime += dt;
    this._fpsFrames++;
    if (this._fpsTime < 2.25) return;
    const fps = this._fpsFrames / this._fpsTime;
    this._fpsTime = 0;
    this._fpsFrames = 0;
    this._fastWindows = fps > 56 ? this._fastWindows + 1 : 0;
    if (fps < 35 && this._tier < 2) this._applyTier(this._tier + 1);
    if (this._fastWindows >= 3 && this._tier > 0) {
      this._fastWindows = 0;
      this._applyTier(this._tier - 1);
    }
  }

  private _solveFov(dist: number, aspect: number): void {
    const halfW = this._course ? this._course.halfWidth : 9;
    const width = 2 * (halfW + 6);
    const d = Math.max(dist, 1);
    const hNeed = 2 * Math.atan(0.5 * width / d);
    let fov = 2 * Math.atan(Math.tan(0.5 * hNeed) / aspect);
    fov = THREE.MathUtils.clamp(fov, 45 * (Math.PI / 180), 80 * (Math.PI / 180));
    this.camera.fov = fov * (180 / Math.PI);
  }

  setCourse(course: Course, meadow: readonly SnowmanRecord[]): void {
    this._disposeCourse();
    this._course = course;
    this._meadow = Array.from(meadow);

    this._terrain = new Terrain(course);
    this._forest = new Forest(course);
    this._dressing = makeCourseDressing(course);
    this.scene.add(this._forest.mesh);
    this.scene.add(this._terrain.mesh);
    if (this._dressing) this.scene.add(this._dressing);

    // A little wooden starting board with two low rails; the ball waits at its front lip.
    const board = new THREE.BoxGeometry(0.5, 0.03, 0.9).translate(0, -0.005, 0.4);
    const railL = new THREE.BoxGeometry(0.04, 0.06, 0.9).translate(-0.25, 0.02, 0.4);
    const railR = new THREE.BoxGeometry(0.04, 0.06, 0.9).translate(0.25, 0.02, 0.4);
    const rampGeo = mergeGeometries([board, railL, railR])!;
    const rampMat = new THREE.MeshLambertMaterial({ color: 0xa8774a });
    this._ramp = new THREE.Mesh(rampGeo, rampMat);
    this._ramp.position.set(0, groundHeight(course, 0, 0), 0);
    this.scene.add(this._ramp);

    this._terrainThingMatrices = new Array(course.things.length);
    for (const kind of THING_KINDS) {
      const kit = makeThingKit(kind, course.hatStyle);
      const ids: number[] = [];
      for (let i = 0; i < course.things.length; i++) {
        const thing = course.things[i]!;
        if (thing.kind !== kind) continue;
        ids.push(i);
        if (THINGS[kind].family !== 'kit') {
          this._thingMatrix(kind, kit, thing, groundHeight(course, thing.s, thing.x));
          this._terrainThingMatrices[i] = _m.clone();
        }
      }
      this._kindIds.set(kind, ids);
      this._thingKit.set(kind, kit);
      const mesh = new THREE.InstancedMesh(kit.geometry, this._thingMat, ids.length + MAX_ATTACHED);
      // The renderer already trims the instances to the fog window. Three caches its own
      // sphere on the first render, which misses objects streamed in farther down the slope.
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.scene.add(mesh);
      this._thingMesh.set(kind, mesh);
    }

    const pines: number[] = [];
    for (let i = 0; i < course.things.length; i++) {
      if (course.things[i]!.kind === 'pine') pines.push(i);
    }
    this._shadowTreeIds = pines;
    this._shadowBallIdx = pines.length;
    const shadowGeo = new THREE.CircleGeometry(0.5, 20);
    shadowGeo.rotateX(-Math.PI / 2);
    this._shadows = new THREE.InstancedMesh(shadowGeo, this._shadowMat, pines.length + 1);
    const sm = new THREE.Matrix4();
    for (let i = 0; i < pines.length; i++) {
      const t = course.things[pines[i]!]!;
      const y = groundHeight(course, t.s, t.x);
      const ts = THINGS[t.kind].size;
      sm.compose(new THREE.Vector3(t.x, y + 0.026, -t.s), _q.identity(), new THREE.Vector3(ts * 1.75, 1, ts * 1.4));
      this._shadows.setMatrixAt(i, sm);
    }
    this._shadows.instanceMatrix.needsUpdate = true;
    this._shadows.count = pines.length + 1;
    this.scene.add(this._shadows);

    this.effects.spawnAmbient(course);
    this._kitIds = [];
    for (let i = 0; i < course.things.length; i++) {
      if (THINGS[course.things[i]!.kind].family === 'kit') this._kitIds.push(i);
    }
    this._lastProgress = 0;
    this._snowman = new SnowmanDrawer(this.scene, course.hatStyle);
    this._snowClock = 0;
    this._snowSkip = false;
    this._snowDone = false;
    this._snowEarlier = [];
    this._snowmanFrame.earlier = this._snowEarlier;
    this._trailN = 0;
    this._nudge.set(0, 0, 0);
    this._stepEase = 1;
    this._snapCamera = true;
  }

  private _disposeCourse(): void {
    if (this._terrain) {
      this.scene.remove(this._terrain.mesh);
      this._terrain.dispose();
    }
    if (this._forest) {
      this.scene.remove(this._forest.mesh);
      this._forest.dispose();
      this._forest = null;
    }
    this._terrain = null;
    if (this._dressing) {
      this.scene.remove(this._dressing);
      this._dressing.geometry.dispose();
      this._dressing.material.dispose();
      this._dressing = null;
    }
    this._snowman?.dispose();
    this._snowman = null;
    if (this._ramp) {
      this.scene.remove(this._ramp);
      (this._ramp.geometry as THREE.BufferGeometry).dispose();
      (this._ramp.material as THREE.Material).dispose();
      this._ramp = null;
    }
    for (const mesh of this._thingMesh.values()) {
      (mesh.geometry as THREE.BufferGeometry).dispose();
      this.scene.remove(mesh);
      mesh.dispose();
    }
    this._thingMesh.clear();
    this._thingKit.clear();
    this._terrainThingMatrices.length = 0;
    this._kindIds.clear();
    this.scene.remove(this._shadows);
    (this._shadows.geometry as THREE.BufferGeometry).dispose();
    this._shadows.dispose();
    this._flights = [];
    this._flightMatched.clear();
  }

  /** Feed sim events: bursts, puffs, camera nudges, pickup flights. */
  handle(events: readonly RunEvent[], run: RunState): void {
    const course = this._course!;
    for (const e of events) {
      switch (e.type) {
        case 'pickup': {
          const t = course.things[e.thingId]!;
          const kind = t.kind;
          let attached: Attached | undefined;
          for (let i = run.attached.length - 1; i >= 0; i--) {
            const item = run.attached[i]!;
            if (item.kind === kind && !this._flightMatched.has(item)) { attached = item; break; }
          }
          if (!attached) {
            const gy0 = groundHeight(course, t.s, t.x);
            this.effects.pickup(t.x, gy0 + THINGS[kind].size, -t.s, THINGS[kind].size);
            break;
          }
          this._flightMatched.add(attached);
          const kit = this._thingKit.get(kind)!;
          const from = new THREE.Vector3(t.x, groundHeight(course, t.s, t.x) + kit.restY * THINGS[kind].size, -t.s);
          const eulerQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(kit.euler[0], kit.euler[1], kit.euler[2]));
          const yawQ = new THREE.Quaternion().setFromAxisAngle(Y, t.rot);
          const slopeQ = kit.worldYaw ? yawQ.multiply(eulerQ) : eulerQ.multiply(yawQ);
          this._flights.push({ thingId: e.thingId, kind, from, slopeQ, t: 0, dur: FLIGHT_DURATION, attached });
          this.effects.pickup(from.x, from.y + THINGS[kind].size, from.z, THINGS[kind].size);
          break;
        }
        case 'kit': {
          const t = course.things[e.thingId]!;
          const y = groundHeight(course, t.s, t.x) + THINGS[t.kind].size;
          this.effects.kit(t.x, y + 0.2, -t.s, 0.8 + run.ball.radius * 1.5);
          break;
        }
        case 'bump': {
          const t = course.things[e.thingId]!;
          const size = THINGS[t.kind].size;
          const y = groundHeight(course, t.s, t.x) + Math.min(size, 1);
          this.effects.bump(t.x, y + 0.2, -t.s, Math.min(size, 1.2));
          if (!this._reducedMotion) {
            this._nudge.set((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.6);
          }
          break;
        }
        case 'step': {
          const gy = groundHeight(course, run.ball.s, run.ball.x);
          this.effects.step(run.ball.x, gy + run.ball.radius * 0.2, -run.ball.s, run.ball.radius);
          if (!this._reducedMotion) this._stepEase = 1.23;
          break;
        }
        case 'takeoff': {
          const gy = groundHeight(course, run.ball.s, run.ball.x);
          this.effects.takeoff(run.ball.x, gy, -run.ball.s, run.ball.radius);
          break;
        }
        case 'land': {
          const gy = groundHeight(course, run.ball.s, run.ball.x);
          this.effects.land(run.ball.x, gy, -run.ball.s, run.ball.radius);
          if (!this._reducedMotion) this._nudge.set(0, -0.12 - run.ball.radius * 0.1, 0);
          break;
        }
        case 'bank': {
          const gy = groundHeight(course, run.ball.s, run.ball.x);
          this.effects.bank(run.ball.x, gy, -run.ball.s, e.side, run.ball.radius);
          break;
        }
        case 'start': {
          const gy = groundHeight(course, run.ball.s, run.ball.x);
          this.effects.takeoff(run.ball.x, gy, -run.ball.s, 0.3);
          break;
        }
        case 'stretch':
        case 'finish':
        case 'stopped':
          break;
      }
    }
  }

  render(run: RunState, prev: BallState, alpha: number, dt: number): void {
    const course = this._course!;
    this._measureFrame(dt);
    dt = Math.min(dt, 0.1);
    this._time += dt;
    this.cues.length = 0;

    this._terrain!.setIceSheen(dt, this._reducedMotion);

    this._nudge.multiplyScalar(Math.pow(0.04, dt));
    this._stepEase = 1 + (this._stepEase - 1) * Math.pow(0.06, dt);

    // ---- interpolated ball state ----
    const s = THREE.MathUtils.lerp(prev.s, run.ball.s, alpha);
    const x = THREE.MathUtils.lerp(prev.x, run.ball.x, alpha);
    const air = THREE.MathUtils.lerp(prev.air, run.ball.air, alpha);
    const radius = THREE.MathUtils.lerp(prev.radius, run.ball.radius, alpha);
    const section = Math.floor(s / 12) * 12;
    const from = section - (run.phase === 'done' ? AHEAD_METRES : BEHIND_METRES);
    const to = section + AHEAD_METRES + 12;
    this._terrain!.setWindow(from, to);
    this._forest!.setWindow(from, to);
    _qA.fromArray(prev.quat); _qB.fromArray(run.ball.quat);
    _q.copy(_qA).slerp(_qB, alpha);

    const gy = groundHeight(course, s, x);
    const by = gy + air + radius;
    this._ball.position.set(x, by, -s);
    this._ball.quaternion.copy(_q);
    this._ball.scale.setScalar(radius);

    // ---- ball blob shadow ----
    const shadowFade = THREE.MathUtils.clamp(1 - air / 1.5, 0, 1);
    const sd = radius * 2.9 * shadowFade;
    _shadowPos.set(x + radius * 0.12, gy + 0.032, -s + radius * 0.1);
    const drop = groundHeight(course, s - 0.5, x) - groundHeight(course, s + 0.5, x);
    _shadowQuat.setFromAxisAngle(_xAxis, -Math.atan(drop));
    _shadowScale.set(sd, 1, sd * 0.86);
    _m.compose(_shadowPos, _shadowQuat, _shadowScale);
    this._shadows.setMatrixAt(this._shadowBallIdx, _m);
    this._shadows.instanceMatrix.needsUpdate = true;

    // ---- thing instances ----
    for (const flight of this._flights) flight.t += dt;
    this._updateThingInstances(run, s, radius, _q);

    // ---- trail ----
    if (run.phase === 'rolling' && !run.ball.airborne) this._trailStep(x, -s, gy + 0.028);
    else if (run.phase !== 'rolling') this._trailN = 0;
    this._drawTrail(radius);

    // ---- snow spray, scoop rings, kit beacons ----
    if (run.phase === 'rolling' && !run.ball.airborne && dt > 0) {
      this.effects.trail(x, gy, -s, radius, run.ball.vs, run.ball.vx, surfaceAt(course, s, x), dt);
    }
    this._updateRings(run, s, radius);
    if (run.phase === 'rolling' || run.phase === 'ready') {
      const scale = 1 + radius * 2.2;
      for (const id of this._kitIds) {
        const t = course.things[id]!;
        if (run.taken[id] === 1 || t.s < s - 2 || t.s > s + 90) continue;
        this.effects.beacon(t.x, groundHeight(course, t.s, t.x) + THINGS[t.kind].size * 2, -t.s, scale, dt);
      }
    }

    // ---- snowman ----
    if (run.phase === 'done') {
      this._snowClock += dt;
      this._updateSnowman(run, s, x, gy, air, radius);
    } else {
      this._snowClock = 0;
      this._snowman?.update(HIDDEN_SNOWMAN);
    }

    // ---- camera ----
    this._updateCamera(run, s, x, by, radius, dt);
    this._sky.mesh.position.copy(this.camera.position);

    const pixelScale = this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    const camDist = THREE.MathUtils.clamp(radius * DIST_PER_RADIUS, DIST_MIN, DIST_MAX);
    this.effects.update(dt, this._time, this.camera.position, pixelScale, THREE.MathUtils.clamp(camDist / 7, 0.8, 4.5));

    this.renderer.render(this.scene, this.camera);
  }

  private _updateThingInstances(run: RunState, s: number, radius: number, ballQuat: THREE.Quaternion): void {
    const course = this._course!;
    // The reveal camera looks uphill, so keep its back half of the fog volume populated.
    const from = s - (run.phase === 'done' ? AHEAD_METRES : BEHIND_METRES);
    const to = s + AHEAD_METRES;
    // _thingMatrix uses the scratch quaternion passed in here, so preserve the ball pose.
    this._ballQ.copy(ballQuat);
    const centerY = groundHeight(course, run.ball.s, run.ball.x) + run.ball.air + radius;
    for (const kind of THING_KINDS) {
      const mesh = this._thingMesh.get(kind)!;
      const kit = this._thingKit.get(kind)!;
      const ids = this._kindIds.get(kind)!;
      let count = 0;
      let lo = 0;
      let hi = ids.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (course.things[ids[mid]!]!.s < from) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < ids.length; i++) {
        const id = ids[i]!;
        const t = course.things[id]!;
        if (t.s > to) break;
        if (run.taken[id] === 1 || this._flightById(id)) continue;
        const cached = this._terrainThingMatrices[id];
        if (!cached) this._thingMatrix(kind, kit, t, groundHeight(course, t.s, t.x));
        mesh.setMatrixAt(count, cached ?? _m);
        count++;
      }
      for (const f of this._flights) {
        if (f.kind !== kind) continue;
        if (f.t >= f.dur) {
          this._flightMatched.delete(f.attached);
          continue;
        }
        const progress = f.t / f.dur;
        const p = 1 - Math.pow(1 - progress, 3);
        const target = this._attachPosition(f.attached, run.ball, radius, centerY);
        _v.copy(f.from).lerp(target, p);
        _v.y += Math.sin(progress * Math.PI) * Math.min(0.65, thingSize(kind) * 1.7);
        _qA.copy(f.slopeQ); _qB.copy(this._attachQuat(f.attached, run.ball));
        _q.copy(_qA).slerp(_qB, p);
        _m.compose(_v, _q, this._thingScale(kit));
        mesh.setMatrixAt(count, _m);
        count++;
      }
      // Attached things stuck on the ball.
      for (let i = 0; i < run.attached.length; i++) {
        const a = run.attached[i]!;
        if (a.kind !== kind || this._flightMatched.has(a)) continue;
        if (radius > a.radiusAtPickup * SINK_RATIO) continue;
        const worldDir = _worldDir.set(a.dir[0], a.dir[1], a.dir[2]).applyQuaternion(this._ballQ);
        const sink = attachmentExposure(radius, a.radiusAtPickup);
        _pos.set(run.ball.x, centerY, -run.ball.s);
        _pos.x += worldDir.x * radius * sink;
        _pos.y += worldDir.y * radius * sink;
        _pos.z += worldDir.z * radius * sink;
        attachQuat(this._attachQ, Y, worldDir, a.spin);
        _m.compose(_pos, this._attachQ, this._thingScale(kit));
        mesh.setMatrixAt(count, _m);
        count++;
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = count > 0;
    }
    // Remove finished flights.
    let active = 0;
    for (let i = 0; i < this._flights.length; i++) {
      const flight = this._flights[i]!;
      if (flight.t < flight.dur) this._flights[active++] = flight;
    }
    this._flights.length = active;
  }

  private _thingMatrix(kind: ThingKind, kit: ThingKit, t: PlacedThing, gy: number): void {
    const { size, eulerQ } = kit;
    // Kit pieces turn slowly and bob, so they read as "special" from far up the slope.
    const isKit = THINGS[kind].family === 'kit';
    const yaw = isKit && !this._reducedMotion ? t.rot + this._time * 1.6 : t.rot;
    if (kit.worldYaw) {
      _q.copy(_qA.setFromAxisAngle(Y, yaw)).multiply(eulerQ);
    } else {
      _q.copy(eulerQ).multiply(_qA.setFromAxisAngle(Y, yaw));
    }
    const bob = isKit && !this._reducedMotion ? size * (0.6 + 0.4 * Math.sin(this._time * 3 + t.s)) : 0;
    if (kit.worldYaw) {
      const course = this._course!;
      const drop = groundHeight(course, t.s - 0.5, t.x) - groundHeight(course, t.s + 0.5, t.x);
      _groundQ.setFromAxisAngle(_xAxis, -Math.atan(drop));
      _q.premultiply(_groundQ);
      _v.set(0, kit.restY * size + bob, 0).applyQuaternion(_groundQ);
      _v.x += t.x;
      _v.y += gy;
      _v.z -= t.s;
    } else {
      _v.set(t.x, gy + kit.restY * size + bob, -t.s);
    }
    _m.compose(_v, _q, this._thingScale(kit));
  }

  private _thingScale({ scale3, size }: ThingKit): THREE.Vector3 {
    return _scaleV.set(scale3[0] * size, scale3[1] * size, scale3[2] * size);
  }

  private _attachPosition(a: Attached, ball: BallState, radius: number, centerY: number): THREE.Vector3 {
    const dir = _worldDir.set(a.dir[0], a.dir[1], a.dir[2]).applyQuaternion(this._ballQ);
    const sink = attachmentExposure(radius, a.radiusAtPickup);
    _attachPos.set(ball.x, centerY, -ball.s);
    _attachPos.x += dir.x * radius * sink;
    _attachPos.y += dir.y * radius * sink;
    _attachPos.z += dir.z * radius * sink;
    return _attachPos;
  }

  private _attachQuat(a: Attached, ball: BallState): THREE.Quaternion {
    const ballQ = _q1.fromArray(ball.quat);
    const worldDir = _worldDir.set(a.dir[0], a.dir[1], a.dir[2]).applyQuaternion(ballQ);
    return _q2.setFromUnitVectors(Y, worldDir).multiply(_q1.setFromAxisAngle(worldDir, a.spin));
  }

  private _flightById(id: number): boolean {
    for (const f of this._flights) if (f.thingId === id && f.t < f.dur) return true;
    return false;
  }

  private _trailStep(x: number, z: number, y: number): void {
    if (this._trailN > 0) {
      const dx = x - this._trailX[this._trailN - 1]!;
      const dz = z - this._trailZ[this._trailN - 1]!;
      if (dx * dx + dz * dz < 0.09) return;
    }
    if (this._trailN === this._trailX.length) {
      this._trailX.copyWithin(1, 0);
      this._trailZ.copyWithin(1, 0);
      this._trailY.copyWithin(1, 0);
      this._trailN--;
    }
    this._trailX[this._trailN] = x;
    this._trailZ[this._trailN] = z;
    this._trailY[this._trailN] = y;
    this._trailN++;
  }

  private _drawTrail(radius: number): void {
    const mesh = this._trailMesh;
    const n = this._trailN;
    let count = 0;
    const w = radius * 1.1 + 0.12;
    for (let i = n - 2; i >= 0; i--) {
      const x0 = this._trailX[i]!, z0 = this._trailZ[i]!, y0 = this._trailY[i]!;
      const x1 = this._trailX[i + 1]!, z1 = this._trailZ[i + 1]!, y1 = this._trailY[i + 1]!;
      const dx = x1 - x0, dz = z1 - z0;
      const len = Math.sqrt(dx * dx + dz * dz);
      if (len < 0.05) continue;
      // Never connect the snow groove across an airborne section.
      if (len > 1.35) continue;
      const fade = (i + 1) / (n - 1);
      const scaleW = w * fade * fade;
      if (scaleW <= 0) continue;
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = (z0 + z1) / 2;
      const yaw = Math.atan2(dx, dz);
      _trailPos.set(mx, my, mz);
      _trailQuat.setFromAxisAngle(Y, yaw).multiply(_q1.setFromAxisAngle(_xAxis, -Math.atan2(y1 - y0, len)));
      _trailScale.set(scaleW, 1, len + 0.012);
      _m.compose(_trailPos, _trailQuat, _trailScale);
      mesh.setMatrixAt(count, _m);
      count++;
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = count > 0;
  }

  private _updateCamera(run: RunState, s: number, x: number, by: number, radius: number, dt: number): void {
    if (this._gallery) {
      this.camera.position.set(0, 10, 13);
      this.camera.lookAt(0, 1, -6);
      this.camera.fov = 50;
      this.camera.updateProjectionMatrix();
      return;
    }
    const target = _target.set(x, by + radius * 0.35, -s);

    let dist: number;
    let height: number;
    if (run.phase === 'ready') {
      this._snapCamera = true;
      dist = 2.7;
      height = 1.08;
    } else {
      dist = THREE.MathUtils.clamp(radius * DIST_PER_RADIUS, DIST_MIN, DIST_MAX) * this._stepEase;
      height = dist * 0.37 + 0.85 + radius * 0.4;
    }

    if (run.phase === 'done') {
      const progress = THREE.MathUtils.clamp(this._snowClock / ASSEMBLY_DURATION, 0, 1);
      const snowH = 2 * radius * (1 + SNOWMAN_BODY_RATIO + SNOWMAN_HEAD_RATIO);
      // On a tall screen the results card takes the bottom half, so frame the snowman in
      // the top part: look lower and stand further back.
      const tall = this.camera.aspect < 1;
      const back = tall ? 3.1 : 2.2;
      const frameTarget = _v1.set(x, by + snowH * (tall ? -0.43 : 0.31), -s);
      const framePos = _v2.set(x, by + snowH * 0.65, -s - snowH * back);
      const ease = THREE.MathUtils.clamp(progress * 0.6 + 0.4, 0, 1);
      const desired = framePos;
      if (this._snapCamera || this._camPos.distanceTo(desired) > 20) { this._camPos.copy(desired); this._snapCamera = false; }
      else this._camPos.lerpVectors(this._camPos, desired, ease);
      this._nudge.set(0, 0, 0);
      this.camera.position.copy(this._camPos).add(this._nudge);
      this.camera.lookAt(frameTarget);
      this.camera.fov = this._baseFov;
    } else {
      const desired = _v1.set(target.x, target.y + height, target.z + dist);
      if (this._snapCamera || this._camPos.distanceTo(desired) > 20) { this._camPos.copy(desired); this._snapCamera = false; }
      else this._camPos.lerpVectors(this._camPos, desired, 1 - Math.pow(0.08, dt));
      this.camera.position.copy(this._camPos).add(this._nudge);
      target.z -= Math.max(2.8, dist * 0.68);
      target.y += Math.max(0.24, dist * 0.075);
      this.camera.lookAt(target);
      // A little wider at speed, so going fast feels fast.
      const kick = this._reducedMotion || run.phase !== 'rolling' ? 0
        : THREE.MathUtils.clamp((run.ball.vs - START_SPEED * 0.7) / (MAX_SPEED - START_SPEED * 0.7), 0, 1);
      this._fovKick += (kick - this._fovKick) * (1 - Math.pow(0.1, dt));
      this.camera.fov = Math.min(88, this._baseFov * (1 + 0.12 * this._fovKick));
    }
    this.camera.updateProjectionMatrix();
  }

  private _updateSnowman(run: RunState, s: number, x: number, gy: number, air: number, radius: number): void {
    if (!this._snowman) return;
    if (this._snowEarlier.length === 0) this._buildEarlierSnowmen(x, s, radius);
    const baseY = gy + air + radius;
    // The sim's clock stops in 'done', so the assembly runs on its own frame clock.
    const progress = this._snowSkip || this._reducedMotion ? ASSEMBLY_END
      : Math.min(ASSEMBLY_END, (this._snowClock / ASSEMBLY_DURATION) * ASSEMBLY_END);
    const frame = this._snowmanFrame;
    frame.baseX = x;
    frame.baseY = baseY;
    frame.baseZ = -s;
    frame.baseR = radius;
    frame.kit = run.kit;
    frame.hatStyle = this._course!.hatStyle;
    frame.earlier = this._snowEarlier;
    frame.progress = progress;
    frame.done = true;
    this._snowman.update(frame);
    this._assemblyCues(run, progress, x, baseY, -s, radius);
    this._snowDone = progress >= ASSEMBLY_END;
  }

  private _assemblyCues(run: RunState, progress: number, x: number, baseY: number, z: number, r: number): void {
    const from = this._lastProgress;
    this._lastProgress = progress;
    if (progress <= from) return;
    const midR = r * SNOWMAN_BODY_RATIO;
    const headR = r * SNOWMAN_HEAD_RATIO;
    const midY = baseY + r * 0.92 + midR;
    const headY = midY + midR * 0.92 + headR;
    for (const { at, cue } of CUES) {
      if (!(from < at && progress >= at)) continue;
      if ((cue === 'carrot' || cue === 'sticks' || cue === 'scarf' || cue === 'hat') && !run.kit[cue]) continue;
      this.cues.push(cue);
      if (cue === 'body') this.effects.assemblyPuff(x, midY - midR, z, midR, false);
      else if (cue === 'head') this.effects.assemblyPuff(x, headY - headR, z, headR, false);
      else if (cue === 'done') this.effects.celebrate(x, baseY - r, z, 2 * r * (1 + SNOWMAN_BODY_RATIO + SNOWMAN_HEAD_RATIO), false);
      else this.effects.assemblyPuff(x, cue === 'sticks' ? midY : headY, z, headR, true);
    }
  }

  /** A bigger confetti show for a new best. */
  celebrateBest(run: RunState): void {
    const course = this._course!;
    const r = run.ball.radius;
    const y = groundHeight(course, run.ball.s, run.ball.x);
    this.effects.celebrate(run.ball.x, y, -run.ball.s, 2 * r * (1 + SNOWMAN_BODY_RATIO + SNOWMAN_HEAD_RATIO), true);
  }

  private _updateRings(run: RunState, s: number, radius: number): void {
    const course = this._course!;
    const things = course.things;
    const mesh = this._rings;
    let n = 0;
    if (run.phase !== 'done') {
      // things are sorted by s: binary-search the first one just behind the ball.
      let lo = 0;
      let hi = things.length;
      const from = s - 0.5;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (things[mid]!.s < from) lo = mid + 1;
        else hi = mid;
      }
      const to = s + 26 + radius * 26;
      for (let i = lo; i < things.length && n < MAX_RINGS; i++) {
        const t = things[i]!;
        if (t.s > to) break;
        if (run.taken[i] === 1) continue;
        const spec = THINGS[t.kind];
        const isKit = spec.family === 'kit';
        const collectible = canScoop(radius, t.kind);
        const gy = groundHeight(course, t.s, t.x);
        const drop = groundHeight(course, t.s - 0.5, t.x) - groundHeight(course, t.s + 0.5, t.x);
        const pulse = this._reducedMotion || !collectible ? 1 : 1 + 0.1 * Math.sin(this._time * 5 + i * 1.7);
        const modelSize = this._thingKit.get(t.kind)!.size;
        const r = (Math.max(isKit ? 0.28 : 0.18, modelSize * 0.92) + 0.035) * pulse;
        _ringPos.set(t.x, gy + 0.04, -t.s);
        _ringQuat.setFromAxisAngle(_xAxis, -Math.atan(drop));
        _ringScale.set(r, 1, r);
        _m.compose(_ringPos, _ringQuat, _ringScale);
        mesh.setMatrixAt(n, _m);
        mesh.setColorAt(n, isKit ? RING_GOLD : collectible ? RING_BLUE : RING_HAZARD);
        n++;
      }
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /**
   * The meadow's earlier snowmen stand in a row a few metres behind (uphill of) the new one,
   * packed by their own widths so a giant never overlaps its neighbours, tallest in the
   * middle. The finish camera looks back uphill, so the row frames the new snowman.
   */
  private _buildEarlierSnowmen(stopX: number, stopS: number, newR: number): void {
    const course = this._course!;
    const meadow = this._meadow;
    const n = meadow.length;
    if (n === 0) return;
    const ratio = 2 * (1 + SNOWMAN_BODY_RATIO + SNOWMAN_HEAD_RATIO);
    const sorted = [...meadow].sort((a, b) => b.height - a.height);
    const radii = sorted.map((rec) => rec.height / ratio);
    const maxR = Math.max(...radii);
    const sRow = stopS - (newR + maxR + 3);
    // Middle-out order: tallest centre, then alternate left and right.
    const order: number[] = [];
    for (let i = 0; i < n; i++) order[i % 2 === 0 ? 'push' : 'unshift'](i);
    const gap = 0.8;
    const widths = order.map((i) => 2 * radii[i]! + gap);
    const total = widths.reduce((a, w) => a + w, 0);
    let cursor = stopX - total / 2;
    const placed: SnowmanInstance[] = [];
    for (let k = 0; k < n; k++) {
      const i = order[k]!;
      const rec = sorted[i]!;
      const baseR = radii[i]!;
      const x = cursor + widths[k]! / 2;
      cursor += widths[k]!;
      const y = groundHeight(course, sRow, x) + baseR;
      placed.push({ x, y, z: -sRow, baseR, hat: rec.hat, tallest: i === 0 });
    }
    this._snowEarlier = placed;
  }

  assemblyDone(): boolean { return this._snowDone; }

  skipAssembly(): void { this._snowSkip = true; }

  stats(): { calls: number; triangles: number } {
    const info = this.renderer.info.render;
    return { calls: info.calls, triangles: info.triangles };
  }

  onContextLost(callback: () => void): void {
    this._onLost = callback;
  }

  private _contextLost(): void { this._onLost?.(); }

  private _contextRestored(): void { this.rebuild(); }

  rebuild(): void {
    // Three reuploads live resources after a restored context. Keep the same renderer and run.
    if (this.renderer.getContext().isContextLost()) {
      this.renderer.forceContextRestore();
      return;
    }
    this.resize(this.canvas.clientWidth, this.canvas.clientHeight, window.devicePixelRatio);
    this._snapCamera = true;
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this._onLostCtx);
    this.canvas.removeEventListener('webglcontextrestored', this._onRestore);
    this._disposeCourse();
    this._sky.dispose();
    this.effects.dispose();
    this._ball.geometry.dispose();
    (this._ball.material as THREE.Material).dispose();
    this._trailMesh.geometry.dispose();
    (this._trailMesh.material as THREE.Material).dispose();
    this._trailMesh.dispose();
    this._rings.geometry.dispose();
    this._rings.dispose();
    this._ringMat.dispose();
    this._thingMat.dispose();
    this._shadowMat.map?.dispose();
    this._shadowMat.dispose();
    this.renderer.dispose();
  }

  /** Demo-only: flat-snow gallery of every ThingKind. */
  renderGallery(course: Course): void {
    this._gallery = true;
    this.setCourse(course, []);
  }
}

// ----------------------------------------------------------------- helpers

const _spinQ = new THREE.Quaternion();

function attachmentExposure(radius: number, pickedAt: number): number {
  const startOfSink = 1.45;
  return THREE.MathUtils.clamp((SINK_RATIO - radius / pickedAt) / (SINK_RATIO - startOfSink), 0, 1);
}

function attachQuat(out: THREE.Quaternion, up: THREE.Vector3, dir: THREE.Vector3, spin: number): THREE.Quaternion {
  return out.setFromUnitVectors(up, dir).multiply(_spinQ.setFromAxisAngle(dir, spin));
}

function thingSize(kind: ThingKind): number { return THINGS[kind].size; }

