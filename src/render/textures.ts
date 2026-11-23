// Runtime canvas textures (design §9: no asset files; textures are drawn at boot).
import * as THREE from 'three';

function hash11(n: number): number {
  let m = Math.imul(n ^ (n >>> 15), 0x85ebca77);
  m ^= m >>> 13;
  m = Math.imul(m, 0xc2b2ae35);
  m ^= m >>> 16;
  return (m >>> 0) / 4294967296;
}

/** Deep-blue sky gradient with puffy clouds, horizon matching the fog colour. */
export function makeSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const cx = canvas.getContext('2d')!;
  const top = cx.createLinearGradient(0, 0, 0, canvas.height);
  top.addColorStop(0, '#3a8fd9');
  top.addColorStop(0.45, '#7ab8e8');
  top.addColorStop(1, '#bfe6ff');
  cx.fillStyle = top;
  cx.fillRect(0, 0, canvas.width, canvas.height);
  const rnd = () => hash11(Math.floor(hash11(1) * 1000000) + arguments.length);
  let seed = 0x9e3779b9;
  const next = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let mixed = seed;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 26; i++) {
    const cx2 = next() * canvas.width;
    const cy = next() * canvas.height * 0.6 + canvas.height * 0.1;
    const rx = 40 + next() * 90;
    const ry = 14 + next() * 34;
    const g = cx.createRadialGradient(cx2, cy, 0, cx2, cy, rx);
    g.addColorStop(0, `rgba(255,255,255,${0.18 + next() * 0.22})`);
    g.addColorStop(0.55, `rgba(255,255,255,${0.05 + next() * 0.08})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = g;
    cx.save();
    cx.translate(cx2, cy);
    cx.rotate(next() * 0.8);
    cx.scale(1, 0.55);
    cx.beginPath();
    cx.arc(0, 0, rx, 0, Math.PI * 2);
    cx.fill();
    cx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Subtle sparkle dots on powder. */
export function makeSparkleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const cx = canvas.getContext('2d')!;
  cx.fillStyle = '#eef6ff';
  cx.fillRect(0, 0, 256, 256);
  let seed = 0x27d4eb2d;
  const next = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let mixed = seed;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 110; i++) {
    const x = next() * 256;
    const y = next() * 256;
    const r = 0.6 + next() * 1.6;
    const a = 0.25 + next() * 0.45;
    cx.fillStyle = `rgba(255,255,255,${a})`;
    cx.beginPath();
    cx.arc(x, y, r, 0, Math.PI * 2);
    cx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Faint sled-track lines on packed snow, running along the slope (u axis = s). */
export function makeTrackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const cx = canvas.getContext('2d')!;
  cx.fillStyle = '#e3eaf2';
  cx.fillRect(0, 0, 256, 256);
  cx.fillStyle = 'rgba(255,255,255,0.42)';
  for (let i = 0; i < 256; i += 18) {
    cx.fillRect(i, 0, 1.5, 256);
  }
  cx.fillStyle = 'rgba(60,85,110,0.10)';
  for (let i = 9; i < 256; i += 18) {
    cx.fillRect(i, 0, 1, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Glossy pale blue ice with a moving sheen band (animated via texture offset). */
export function makeSheenTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const cx = canvas.getContext('2d')!;
  const g = cx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, 'rgba(255,255,255,0.38)');
  g.addColorStop(0.42, 'rgba(255,255,255,0)');
  g.addColorStop(0.46, 'rgba(200,225,245,0.25)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.05)');
  g.addColorStop(1, '#cfe9fa');
  cx.fillStyle = g;
  cx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
