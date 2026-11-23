// Snowman assembly drawing (§8). Pooled meshes whose visibility/matrices are set every frame;
// nothing is added or removed after construction, so the draw call count stays fixed.
import * as THREE from 'three';
import type { KitSet, HatStyle, SnowmanRecord } from '../sim/types.js';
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
  private readonly _matWhite = new THREE.MeshLambertMaterial({ color: 0xffffff });
  private readonly _matBlack = new THREE.MeshLambertMaterial({ color: BLACK });
  private readonly _matOrange = new THREE.MeshLambertMaterial({ color: ORANGE });
  private readonly _matBrown = new THREE.MeshLambertMaterial({ color: BROWN });
  private readonly _matTeal = new THREE.MeshLambertMaterial({ color: TEAL });
  private readonly _matRed = new THREE.MeshLambertMaterial({ color: RED });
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
  private readonly _flag: THREE.Mesh;
  private readonly _earlier: THREE.InstancedMesh; // base spheres
  private readonly _earlierHats: Map<HatStyle, THREE.InstancedMesh> = new Map();
  private readonly _earlierFlag: THREE.Mesh;
  private readonly _slots: { active: boolean; start: number; mesh: THREE.Mesh; kind: 'carrot' | 'stick' | 'scarf' | 'hat'; side?: number }[];
  private readonly _q = new THREE.Quaternion();

  constructor(scene: THREE.Scene, hatStyle: HatStyle) {
    this._scene = scene;
    const midGeo = new THREE.SphereGeometry(1, 20, 14);
    const headGeo = new THREE.SphereGeometry(1, 20, 14);
    const faceGeo = new THREE.SphereGeometry(0.25, 8, 6);
    const carrotGeo = new THREE.CylinderGeometry(0, 0.26, 1, 8);
    const stickGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 6);
    const scarfGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.22, 16, 1, true);
    const earlierGeo = new THREE.SphereGeometry(1, 16, 12);

    this._mid = new THREE.Mesh(midGeo, this._matWhite);
    this._head = new THREE.Mesh(headGeo, this._matWhite);
    this._face = new THREE.InstancedMesh(faceGeo, this._matBlack, 12);
    this._carrot = new THREE.Mesh(carrotGeo, this._matOrange);
    this._stickL = new THREE.Mesh(stickGeo, this._matBrown);
    this._stickR = new THREE.Mesh(stickGeo, this._matBrown);
    this._scarf = new THREE.Mesh(scarfGeo, this._matTeal);
    this._hat = new THREE.Mesh(makeThingKit('hat', hatStyle).geometry, this._matPainted);
    this._robin = new THREE.Mesh(new THREE.BufferGeometry(), this._matPainted);
    this._flag = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.35, 0.02), this._matRed);
    this._earlier = new THREE.InstancedMesh(earlierGeo, this._matWhite, 18);
    this._earlierFlag = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.02), this._matRed);

    this._slots = [
      { active: false, start: 0.62, mesh: this._carrot, kind: 'carrot' },
      { active: false, start: 0.75, mesh: this._stickL, kind: 'stick', side: -1 },
      { active: false, start: 0.75, mesh: this._stickR, kind: 'stick', side: 1 },
      { active: false, start: 0.88, mesh: this._scarf, kind: 'scarf' },
      { active: false, start: 1.0, mesh: this._hat, kind: 'hat' },
    ];

    [this._mid, this._head, this._carrot, this._stickL, this._stickR, this._scarf, this._hat, this._robin, this._flag, this._earlierFlag]
      .forEach((m) => { m.visible = false; scene.add(m); });
    this._face.visible = false;
    this._earlier.visible = false;
    scene.add(this._face, this._earlier);

    // Robin: body + breast + head.
    const robinGeo = this._robin.geometry as THREE.BufferGeometry;
    this._mergeInto(robinGeo, [
      { geom: new THREE.SphereGeometry(0.18, 6, 4), color: GREY, ox: 0, oy: 0, oz: 0 },
      { geom: new THREE.SphereGeometry(0.12, 6, 4), color: RED_BREAST, ox: 0.14, oy: -0.08, oz: -0.1 },
      { geom: new THREE.SphereGeometry(0.1, 6, 4), color: 0x5d6d7e, ox: 0.22, oy: 0.08, oz: -0.18 },
    ]);
  }

  private _mergeInto(target: THREE.BufferGeometry, parts: { geom: THREE.BufferGeometry; color: number; ox: number; oy: number; oz: number }[]): void {
    let total = 0;
    for (const p of parts) total += p.geom.getAttribute('position')!.count;
    const pos = new Float32Array(total * 3);
    const nrm = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    const idx: number[] = [];
    let vo = 0;
    const c = new THREE.Color();
    for (const p of parts) {
      const g = p.geom;
      const posAttr = g.getAttribute('position')!;
      const nrmAttr = g.getAttribute('normal')!;
      const nc = posAttr.count;
      const m = new THREE.Matrix4().makeTranslation(p.ox, p.oy, p.oz);
      const posArr = posAttr.array as unknown as Float32Array;
      const nrmArr = nrmAttr.array as unknown as Float32Array;
      for (let i = 0; i < nc; i++) {
        const v = new THREE.Vector3(posArr[i * 3], posArr[i * 3 + 1], posArr[i * 3 + 2]).applyMatrix4(m);
        pos[vo * 3] = v.x;
        pos[vo * 3 + 1] = v.y;
        pos[vo * 3 + 2] = v.z;
        const n = new THREE.Vector3(nrmArr[i * 3], nrmArr[i * 3 + 1], nrmArr[i * 3 + 2]).applyMatrix4(m).normalize();
        nrm[vo * 3] = n.x;
        nrm[vo * 3 + 1] = n.y;
        nrm[vo * 3 + 2] = n.z;
        c.set(p.color);
        col[vo * 3] = c.r;
        col[vo * 3 + 1] = c.g;
        col[vo * 3 + 2] = c.b;
        idx.push(vo);
        vo++;
      }
    }
    target.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    target.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    target.setAttribute('color', new THREE.BufferAttribute(col, 3));
    target.setIndex(idx);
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
    this._flag.visible = false;
    this._earlier.visible = false;
    this._earlier.count = 0;
    this._earlierFlag.visible = false;
    for (const mesh of this._earlierHats.values()) { mesh.visible = false; mesh.count = 0; }
  }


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
