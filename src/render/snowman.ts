// Snowman assembly drawing (§8). Pooled meshes whose visibility/matrices are set every frame;
// nothing is added or removed after construction, so the draw call count stays fixed.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { KitSet, HatStyle } from '../sim/types.js';
import { SNOWMAN_BODY_RATIO, SNOWMAN_HEAD_RATIO } from '../sim/constants.js';
import { makeThingKit } from './thing-geometries.js';

const BLACK = 0x1a1a1a;
const ORANGE = 0xff7043;
const BROWN = 0x795548;
const TEAL = 0x4db6ac;
const RED = 0xe53935;
const GREY = 0x8e9aaf;
const RED_BREAST = 0xe74c3c;

export interface SnowmanInstance {
  x: number;
  y: number;
  z: number;
  baseR: number;
  hat: HatStyle | null;
  tallest: boolean;
}

export interface SnowmanFrame {
  baseX: number;
  baseY: number;
  baseZ: number;
  baseR: number;
  kit: KitSet;
  hatStyle: HatStyle;
  earlier: SnowmanInstance[];
  progress: number; // 0..1+ assembly progress
  done: boolean;
}

export class SnowmanDrawer {
  private readonly _scene: THREE.Scene;
  private readonly _matWhite = new THREE.MeshPhongMaterial({
    vertexColors: true, emissive: 0x0d1823, specular: 0x39566b, shininess: 19,
  });
  private readonly _matBlack = new THREE.MeshLambertMaterial({ color: BLACK });
  private readonly _matOrange = new THREE.MeshLambertMaterial({ color: ORANGE });
  // Only geometry painted with a colour attribute may use vertexColors; a plain sphere would read as black.
  private readonly _matPainted = new THREE.MeshLambertMaterial({ vertexColors: true });

  private readonly _mid: THREE.Mesh;
  private readonly _head: THREE.Mesh;
  private readonly _face: THREE.InstancedMesh; // eyes + smile + buttons
  private readonly _carrot: THREE.Mesh;
  private readonly _stickL: THREE.Mesh;
  private readonly _stickR: THREE.Mesh;
  private readonly _scarf: THREE.Mesh;
  private readonly _hat: THREE.Mesh;
  private readonly _robin: THREE.Mesh;
  private readonly _earlier: THREE.InstancedMesh; // base spheres
  private readonly _earlierHats: Map<HatStyle, THREE.InstancedMesh> = new Map();
  private readonly _earlierFlag: THREE.Mesh;
  private readonly _slots: { active: boolean; start: number; mesh: THREE.Mesh; kind: 'carrot' | 'stick' | 'scarf' | 'hat'; side?: number }[];

  constructor(scene: THREE.Scene, hatStyle: HatStyle) {
    this._scene = scene;
    const midGeo = packedSnow(24, 16);
    const headGeo = packedSnow(24, 16);
    const faceGeo = new THREE.SphereGeometry(0.25, 8, 6);
    const carrotGeo = new THREE.CylinderGeometry(0, 0.26, 1, 8);
    const stickGeo = toolGeometry([
      { geometry: new THREE.CylinderGeometry(0.055, 0.11, 1, 6), color: BROWN },
      { geometry: new THREE.CylinderGeometry(0.045, 0.072, 0.43, 5).rotateZ(-0.71).translate(0.12, 0.31, 0), color: 0x947454 },
    ]);
    const scarfGeo = toolGeometry([
      { geometry: new THREE.CylinderGeometry(0.53, 0.55, 0.26, 24), color: TEAL },
      { geometry: new THREE.CylinderGeometry(0.534, 0.54, 0.041, 24).translate(0, 0.063, 0), color: 0xf2ce85 },
      { geometry: new THREE.BoxGeometry(0.14, 0.48, 0.033).rotateZ(-0.17).translate(-0.28, -0.24, -0.46), color: 0x378d88 },
      { geometry: new THREE.BoxGeometry(0.105, 0.37, 0.034).rotateZ(0.32).translate(-0.43, -0.17, -0.38), color: TEAL },
      { geometry: new THREE.BoxGeometry(0.14, 0.038, 0.036).rotateZ(-0.17).translate(-0.316, -0.421, -0.46), color: 0xf2ce85 },
    ]);
    const earlierGeo = packedSnow(16, 12);

    this._mid = new THREE.Mesh(midGeo, this._matWhite);
    this._head = new THREE.Mesh(headGeo, this._matWhite);
    this._face = new THREE.InstancedMesh(faceGeo, this._matBlack, 12);
    this._carrot = new THREE.Mesh(carrotGeo, this._matOrange);
    this._stickL = new THREE.Mesh(stickGeo, this._matPainted);
    this._stickR = new THREE.Mesh(stickGeo, this._matPainted);
    this._scarf = new THREE.Mesh(scarfGeo, this._matPainted);
    this._hat = new THREE.Mesh(makeThingKit('hat', hatStyle).geometry, this._matPainted);
    this._robin = new THREE.Mesh(toolGeometry([
      { geometry: new THREE.SphereGeometry(0.17, 8, 6).scale(1.2, 0.94, 0.9), color: GREY },
      { geometry: new THREE.SphereGeometry(0.12, 8, 6).translate(0.08, -0.035, -0.095), color: RED_BREAST },
      { geometry: new THREE.SphereGeometry(0.10, 8, 6).translate(0.12, 0.12, -0.06), color: 0x52677b },
      { geometry: new THREE.ConeGeometry(0.034, 0.12, 5).rotateZ(-Math.PI / 2).translate(0.24, 0.11, -0.07), color: 0xefb451 },
      { geometry: new THREE.SphereGeometry(0.024, 6, 4).translate(0.16, 0.14, -0.147), color: BLACK },
      { geometry: new THREE.ConeGeometry(0.058, 0.2, 5).rotateZ(Math.PI * 0.42).translate(-0.225, 0.036, 0.035), color: 0x485c70 },
    ]), this._matPainted);
    this._earlier = new THREE.InstancedMesh(earlierGeo, this._matWhite, 18);
    const pennant = new THREE.BufferGeometry();
    pennant.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0.07, 0, 0.23, 0.045, 0, 0, 0.2, 0,
      0, 0.2, 0, 0.23, 0.045, 0, 0, 0.07, 0,
    ], 3));
    pennant.computeVertexNormals();
    this._earlierFlag = new THREE.Mesh(toolGeometry([
      { geometry: new THREE.CylinderGeometry(0.01, 0.012, 0.36, 5).translate(0, 0.02, 0), color: BROWN },
      { geometry: pennant, color: RED },
    ]), this._matPainted);

    this._slots = [
      { active: false, start: 0.62, mesh: this._carrot, kind: 'carrot' },
      { active: false, start: 0.75, mesh: this._stickL, kind: 'stick', side: -1 },
      { active: false, start: 0.75, mesh: this._stickR, kind: 'stick', side: 1 },
      { active: false, start: 0.88, mesh: this._scarf, kind: 'scarf' },
      { active: false, start: 1.0, mesh: this._hat, kind: 'hat' },
    ];

    [this._mid, this._head, this._carrot, this._stickL, this._stickR, this._scarf, this._hat, this._robin, this._earlierFlag]
      .forEach((m) => { m.visible = false; scene.add(m); });
    this._face.visible = false;
    this._earlier.visible = false;
    scene.add(this._face, this._earlier);

  }

  update(frame: SnowmanFrame): void {
    const { baseX, baseY, baseZ, baseR, kit, earlier, progress, done } = frame;
    if (!done) {
      this._hideAll();
      return;
    }
    const midR = baseR * SNOWMAN_BODY_RATIO;
    const headR = baseR * SNOWMAN_HEAD_RATIO;
    // The base ball's centre is baseY; each ball sits on the one below, sunk in a little.
    const midY = baseY + baseR * 0.92 + midR;
    const headY = midY + midR * 0.92 + headR;

    // Pop on with a small overshoot: middle (0.05–0.25), head (0.3–0.45), face (0.5–0.65).
    const sm = pop((progress - 0.05) / 0.2);
    const sh = pop((progress - 0.3) / 0.15);
    const sf = THREE.MathUtils.clamp((progress - 0.5) / 0.15, 0, 1);

    this._mid.visible = sm > 0;
    this._mid.scale.setScalar(Math.max(1e-3, midR * sm));
    this._mid.position.set(baseX, midY, baseZ);

    this._head.visible = sh > 0;
    this._head.scale.setScalar(Math.max(1e-3, headR * sh));
    this._head.position.set(baseX, headY, baseZ);

    // The snowman faces downhill (−z), towards the finish camera.
    const hc = _hc.set(baseX, headY, baseZ);
    const fwd = _fwd.set(0, 0, -1);
    const right = _right.set(-1, 0, 0);
    const up = _up.set(0, 1, 0);

    let fCount = 0;
    if (sf > 0) {
      const eye = headR * 0.13 * sf;
      // Eyes, then a five-pebble smile, all on the head's front surface.
      fCount = this._pebble(fCount, hc, right, up, fwd, headR, -0.32, 0.28, eye);
      fCount = this._pebble(fCount, hc, right, up, fwd, headR, 0.32, 0.28, eye);
      for (let i = 0; i < 5; i++) {
        const t = (i - 2) / 2;
        fCount = this._pebble(fCount, hc, right, up, fwd, headR, t * 0.42, -0.3 + t * t * 0.12, eye * 0.7);
      }
      if (kit.buttons) {
        const mc = _mc.set(baseX, midY, baseZ);
        for (let i = 0; i < 3; i++) fCount = this._pebble(fCount, mc, right, up, fwd, midR, 0, 0.45 - i * 0.42, midR * 0.1 * sf);
      }
      this._face.instanceMatrix.needsUpdate = true;
    }
    this._face.count = fCount;
    this._face.visible = fCount > 0;

    // Kit pieces drop in from above, one after another, each sized to the snowman.
    const slots = this._slots;
    slots[0]!.active = kit.carrot;
    slots[1]!.active = kit.sticks;
    slots[2]!.active = kit.sticks;
    slots[3]!.active = kit.scarf;
    slots[4]!.active = kit.hat;
    for (const slot of slots) {
      if (!slot.active) {
        slot.mesh.visible = false;
        continue;
      }
      const p = THREE.MathUtils.clamp((progress - slot.start) / 0.25, 0, 1);
      if (p <= 0) {
        slot.mesh.visible = false;
        continue;
      }
      const drop = headR * 3 * (1 - p) * (1 - p);
      slot.mesh.visible = true;
      if (slot.kind === 'carrot') {
        // Cone along +y in the geometry; point it forward out of the face.
        slot.mesh.quaternion.setFromUnitVectors(up, fwd);
        slot.mesh.scale.set(headR * 0.55, headR * 0.9, headR * 0.55);
        slot.mesh.position.copy(hc).addScaledVector(fwd, headR * 1.25).addScaledVector(up, drop - headR * 0.02);
      } else if (slot.kind === 'stick') {
        const side = slot.side!;
        const d = _d.set(side * 0.9, 0.45, -0.1).normalize();
        slot.mesh.quaternion.setFromUnitVectors(up, d);
        slot.mesh.scale.set(midR * 0.5, midR * 1.6, midR * 0.5);
        slot.mesh.position.set(baseX, midY, baseZ).addScaledVector(d, midR * 1.55).addScaledVector(up, drop);
      } else if (slot.kind === 'scarf') {
        // A flat teal ring where the head meets the body.
        slot.mesh.quaternion.identity();
        slot.mesh.scale.set(headR * 2.05, headR * 0.9, headR * 2.05);
        slot.mesh.position.set(baseX, midY + midR * 0.86, baseZ).addScaledVector(up, drop);
      } else {
        slot.mesh.quaternion.identity();
        slot.mesh.scale.setScalar(headR * 1.7);
        slot.mesh.position.set(baseX, headY + headR * 0.72 + drop, baseZ);
      }
    }

    // A robin lands on the hat once it has arrived.
    if (kit.hat && progress > 1.3) {
      this._robin.visible = true;
      this._robin.scale.setScalar(Math.max(0.6, headR * 0.9));
      this._robin.position.set(baseX + headR * 0.2, headY + headR * 1.75, baseZ);
    } else {
      this._robin.visible = false;
    }

    // Earlier snowmen: three balls each, in one instanced mesh; the biggest wears a flag.
    let n = 0;
    let tallest = -1;
    let tallestR = 0;
    for (let i = 0; i < earlier.length; i++) {
      const e = earlier[i]!;
      const eMid = e.baseR * SNOWMAN_BODY_RATIO;
      const eHead = e.baseR * SNOWMAN_HEAD_RATIO;
      const y1 = e.y + e.baseR * 0.92 + eMid;
      const y2 = y1 + eMid * 0.92 + eHead;
      _m.makeScale(e.baseR, e.baseR, e.baseR).setPosition(e.x, e.y, e.z);
      this._earlier.setMatrixAt(n++, _m);
      _m.makeScale(eMid, eMid, eMid).setPosition(e.x, y1, e.z);
      this._earlier.setMatrixAt(n++, _m);
      _m.makeScale(eHead, eHead, eHead).setPosition(e.x, y2, e.z);
      this._earlier.setMatrixAt(n++, _m);
      if (e.baseR > tallestR) {
        tallestR = e.baseR;
        tallest = i;
      }
    }
    this._earlier.count = n;
    this._earlier.visible = n > 0;
    this._earlier.instanceMatrix.needsUpdate = true;
    this._earlierFlag.visible = tallest >= 0;
    if (tallest >= 0) {
      const e = earlier[tallest]!;
      const top = e.y + e.baseR * (0.92 + 2 * SNOWMAN_BODY_RATIO * 0.96 + 2 * SNOWMAN_HEAD_RATIO);
      this._earlierFlag.scale.setScalar(Math.max(1, e.baseR * 2));
      this._earlierFlag.position.set(e.x, top + 0.2 * Math.max(1, e.baseR * 2), e.z);
    }

    // Hats on earlier snowmen, one instanced mesh per style present.
    for (const mesh of this._earlierHats.values()) mesh.count = 0;
    for (let i = 0; i < earlier.length; i++) {
      const e = earlier[i]!;
      if (!e.hat) continue;
      let mesh = this._earlierHats.get(e.hat);
      if (!mesh) {
        mesh = new THREE.InstancedMesh(makeThingKit('hat', e.hat).geometry, this._matPainted, 6);
        this._scene.add(mesh);
        this._earlierHats.set(e.hat, mesh);
      }
      const eMid = e.baseR * SNOWMAN_BODY_RATIO;
      const eHead = e.baseR * SNOWMAN_HEAD_RATIO;
      const headTop = e.y + e.baseR * 0.92 + eMid * 2 * 0.96 + eHead * 1.82;
      _m.makeScale(eHead * 1.7, eHead * 1.7, eHead * 1.7).setPosition(e.x, headTop - eHead * 0.1, e.z);
      mesh.setMatrixAt(mesh.count++, _m);
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const mesh of this._earlierHats.values()) mesh.visible = mesh.count > 0;
  }

  /** One dark pebble on a ball's front surface at (ox, oy) in units of that ball's radius. */
  private _pebble(i: number, centre: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, fwd: THREE.Vector3, r: number, ox: number, oy: number, size: number): number {
    const oz = Math.sqrt(Math.max(0, 1 - ox * ox - oy * oy));
    _p.copy(centre).addScaledVector(right, ox * r).addScaledVector(up, oy * r).addScaledVector(fwd, oz * r * 0.98);
    _m.makeScale(size * 4, size * 4, size * 4).setPosition(_p);
    this._face.setMatrixAt(i, _m);
    return i + 1;
  }

  private _hideAll(): void {
    this._mid.visible = false;
    this._head.visible = false;
    this._face.visible = false;
    this._carrot.visible = false;
    this._stickL.visible = false;
    this._stickR.visible = false;
    this._scarf.visible = false;
    this._hat.visible = false;
    this._robin.visible = false;
    this._earlier.visible = false;
    this._earlier.count = 0;
    this._earlierFlag.visible = false;
    for (const mesh of this._earlierHats.values()) { mesh.visible = false; mesh.count = 0; }
  }


  dispose(): void {
    const meshes = [this._mid, this._head, this._carrot, this._stickL, this._stickR, this._scarf, this._hat, this._robin,
      this._earlierFlag, this._face, this._earlier, ...this._earlierHats.values()];
    this._scene.remove(...meshes);
    const geometries = new Set(meshes.map((mesh) => mesh.geometry));
    const materials = new Set(meshes.map((mesh) => mesh.material as THREE.Material));
    for (const mesh of meshes) if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }
}

function toolGeometry(parts: { geometry: THREE.BufferGeometry; color: number }[]): THREE.BufferGeometry {
  const color = new THREE.Color();
  const geometries = parts.map(({ geometry, color: tint }) => {
    const mesh = geometry.index ? geometry.toNonIndexed() : geometry;
    if (mesh !== geometry) geometry.dispose();
    mesh.deleteAttribute('uv');
    color.set(tint);
    const colors = new Float32Array(mesh.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    mesh.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return mesh;
  });
  const merged = mergeGeometries(geometries)!;
  for (const geometry of geometries) geometry.dispose();
  return merged;
}

function packedSnow(width: number, height: number): THREE.BufferGeometry {
  const snow = new THREE.SphereGeometry(1, width, height);
  const position = snow.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const grain = Math.sin(x * 12 + z * 6) * Math.cos(z * 13 + y * 11) * Math.sin(y * 8 - x * 2);
    const size = 1 + grain * 0.019;
    position.setXYZ(i, x * size, y * size, z * size);
    colors[i * 3] = 0.92 + grain * 0.045;
    colors[i * 3 + 1] = 0.96 + grain * 0.028;
    colors[i * 3 + 2] = 0.99;
  }
  snow.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  snow.computeVertexNormals();
  return snow;
}

/** 0 → 1 with a small overshoot, so a ball pops on rather than sliding in. */
function pop(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c = 1.7;
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _hc = new THREE.Vector3();
const _mc = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
