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
  private readonly _tmp = new THREE.Vector3();
  private readonly _q = new THREE.Quaternion();

  constructor(scene: THREE.Scene, hatStyle: HatStyle) {
    this._scene = scene;
    const midGeo = new THREE.SphereGeometry(1, 10, 8);
    const headGeo = new THREE.SphereGeometry(1, 10, 8);
    const faceGeo = new THREE.SphereGeometry(0.25, 6, 4);
    const carrotGeo = new THREE.CylinderGeometry(0, 0.26, 1, 8);
    const stickGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 6);
    const scarfGeo = new THREE.BoxGeometry(1, 0.3, 0.14);
    const earlierGeo = new THREE.SphereGeometry(1, 10, 8);

    this._mid = new THREE.Mesh(midGeo, this._matWhite);
    this._head = new THREE.Mesh(headGeo, this._matWhite);
    this._face = new THREE.InstancedMesh(faceGeo, this._matBlack, 10);
    this._carrot = new THREE.Mesh(carrotGeo, this._matOrange);
    this._stickL = new THREE.Mesh(stickGeo, this._matBrown);
    this._stickR = new THREE.Mesh(stickGeo, this._matBrown);
    this._scarf = new THREE.Mesh(scarfGeo, this._matTeal);
    this._hat = new THREE.Mesh(makeThingKit('hat', hatStyle).geometry, this._matPainted);
    this._robin = new THREE.Mesh(new THREE.BufferGeometry(), this._matPainted);
    this._flag = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.35, 0.02), this._matRed);
    this._earlier = new THREE.InstancedMesh(earlierGeo, this._matWhite, 6);
    this._earlierFlag = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.02), this._matRed);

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
    const { baseX, baseY, baseZ, baseR, kit, hatStyle, earlier, progress, done } = frame;
    const midR = baseR * SNOWMAN_BODY_RATIO;
    const headR = baseR * SNOWMAN_HEAD_RATIO;

    if (!done) {
      this._hideAll();
      return;
    }

    // Middle ball (0.05-0.25), head (0.3-0.45), face (0.5-0.65).
    const sm = THREE.MathUtils.clamp((progress - 0.05) / 0.2, 0, 1);
    const sh = THREE.MathUtils.clamp((progress - 0.3) / 0.15, 0, 1);
    const sf = THREE.MathUtils.clamp((progress - 0.5) / 0.15, 0, 1);

    this._mid.visible = sm > 0;
    this._mid.scale.setScalar(sm);
    this._mid.position.set(baseX, baseY + baseR, baseZ);

    this._head.visible = sh > 0;
    this._head.scale.setScalar(sh);
    this._head.position.set(baseX, baseY + baseR + 2 * midR, baseZ);

    const hc = new THREE.Vector3(baseX, baseY + baseR + 2 * midR + headR, baseZ);
    const dir = new THREE.Vector3(0, 0.3, -1).normalize();
    const right = new THREE.Vector3(1, 0, 0);
    const up = new THREE.Vector3(0, 1, 0);

    this._face.visible = sf > 0;
    let fCount = 0;
    if (sf > 0) {
      this._face.scale.setScalar(sf);
      // Eyes.
      this._face.setMatrixAt(fCount++, this._at(hc, dir, right, up, -0.3, 0.3, -0.85, headR));
      this._face.setMatrixAt(fCount++, this._at(hc, dir, right, up, 0.3, 0.3, -0.85, headR));
      // Smile arc.
      for (let i = 0; i < 5; i++) {
        const t = (i - 2) / 2;
        this._face.setMatrixAt(fCount++, this._at(hc, dir, right, up, t * 0.45, -0.2 - Math.abs(t) * 0.1, -0.9 + Math.abs(t) * 0.1, headR));
      }
      // Buttons down the front of the base ball.
      if (kit.buttons) {
        for (let i = 0; i < 3; i++) {
          this._face.setMatrixAt(fCount++, new THREE.Matrix4().setPosition(baseX, baseY + baseR * (0.75 - i * 0.35), baseZ - baseR * 0.95));
        }
      }
      this._face.instanceMatrix.needsUpdate = true;
    }
    this._face.count = fCount;

    // Kit pieces fly on sequentially: carrot, stick L, stick R, scarf, hat.
    const slots: { active: boolean; start: number; mesh: THREE.Mesh; kind: string; side?: number }[] = [
      { active: kit.carrot, start: 0.55, mesh: this._carrot, kind: 'carrot' },
      { active: kit.sticks, start: 0.72, mesh: this._stickL, kind: 'stick', side: -1 },
      { active: kit.sticks, start: 0.72, mesh: this._stickR, kind: 'stick', side: 1 },
      { active: kit.scarf, start: 0.9, mesh: this._scarf, kind: 'scarf' },
      { active: kit.hat, start: 1.08, mesh: this._hat, kind: 'hat' },
    ];
    for (const slot of slots) {
      if (!slot.active) { slot.mesh.visible = false; continue; }
      const p = THREE.MathUtils.clamp((progress - slot.start) / 0.3, 0, 1);
      const lift = new THREE.Vector3(0, 1.6 * (1 - p), 0);
      slot.mesh.visible = true;
      slot.mesh.scale.setScalar(Math.min(1, 0.25 + p));
      if (slot.kind === 'carrot') {
        this._q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1));
        slot.mesh.position.copy(hc).add(new THREE.Vector3(0, 0, -1).multiplyScalar(headR * 0.9)).add(lift);
        slot.mesh.quaternion.copy(this._q);
      } else if (slot.kind === 'stick') {
        const d = new THREE.Vector3(slot.side! * 0.85, 0.35, -0.45).normalize();
        this._q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
        slot.mesh.position.copy(new THREE.Vector3(baseX, baseY + baseR + midR, baseZ)).add(d.clone().multiplyScalar(midR * 1)).add(lift);
        slot.mesh.quaternion.copy(this._q);
      } else if (slot.kind === 'scarf') {
        slot.mesh.position.set(baseX, baseY + baseR + midR * 0.55, baseZ - midR * 0.2).add(lift);
      } else {
        // hat: sits on the head, flies in from above.
        slot.mesh.position.set(baseX, baseY + baseR + 2 * midR + headR + 0.06 + lift.y, baseZ);
      }
    }

    // Robin lands on the hat once the hat has arrived.
    if (kit.hat && progress > 1.35) {
      this._robin.visible = true;
      this._robin.position.set(baseX + 0.13, baseY + baseR + 2 * midR + headR + 0.3, baseZ - 0.15);
      this._robin.scale.setScalar(0.85);
    } else {
      this._robin.visible = false;
    }

    // Earlier snowmen in a row (static). Biggest wears a flag.
    this._earlier.visible = earlier.length > 0;
    this._earlier.count = earlier.length;
    let tallestIdx = -1;
    let tallestH = 0;
    for (let i = 0; i < earlier.length; i++) {
      const inst = earlier[i]!;
      const m = new THREE.Matrix4().makeScale(inst.baseR, inst.baseR, inst.baseR);
      m.setPosition(new THREE.Vector3(inst.x, inst.y + inst.baseR, inst.z));
      this._earlier.setMatrixAt(i, m);
      if (inst.baseR > tallestH) { tallestH = inst.baseR; tallestIdx = i; }
    }
    this._earlier.instanceMatrix.needsUpdate = true;
    this._earlierFlag.visible = false;
    if (tallestIdx >= 0) {
      const inst = earlier[tallestIdx]!;
      this._earlierFlag.position.set(inst.x, inst.y + inst.baseR * 2 + 0.2, inst.z);
      this._earlierFlag.visible = true;
    }

    // Hats on earlier snowmen, one InstancedMesh per hat style present.
    const byStyle = new Map<HatStyle, number[]>();
    for (let i = 0; i < earlier.length; i++) {
      const h = earlier[i]!.hat;
      if (!h) continue;
      const arr = byStyle.get(h) || [];
      arr.push(i);
      byStyle.set(h, arr);
    }
    for (const [style, arr] of byStyle) {
      let mesh = this._earlierHats.get(style);
      if (!mesh) {
        mesh = new THREE.InstancedMesh(makeThingKit('hat', style).geometry, this._matPainted, 6);
        mesh.visible = false;
        this._scene.add(mesh);
        this._earlierHats.set(style, mesh);
      }
      mesh.visible = true;
      mesh.count = arr.length;
      for (let i = 0; i < arr.length; i++) {
        const inst = earlier[arr[i]!]!;
        mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(inst.x, inst.y + inst.baseR * 2 + 0.05, inst.z));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const [style, mesh] of this._earlierHats) {
      if (!byStyle.has(style)) { mesh.visible = false; mesh.count = 0; }
    }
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

  private _at(center: THREE.Vector3, dir: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, ox: number, oy: number, oz: number, r: number): THREE.Matrix4 {
    const off = this._tmp.copy(right).multiplyScalar(ox * r).addScaledVector(up, oy * r).addScaledVector(dir, oz * r);
    return new THREE.Matrix4().setPosition(center.x + off.x, center.y + off.y, center.z + off.z);
  }
}
