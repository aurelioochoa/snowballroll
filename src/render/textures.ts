// Small runtime canvases supply grain, groom marks, ice and soft contact shadows.
import * as THREE from 'three';
import { SeededRandom } from '../sim/random.js';

const SIZE = 256;

function makeTexture(paint: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  paint(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** Overlapping soft snow grains and tiny ice crystals. */
export function makeSparkleTexture(): THREE.CanvasTexture {
  return makeTexture((ctx) => {
    const random = new SeededRandom(0x27d4eb2d);
    ctx.fillStyle = '#edf5f9';
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 32; i++) {
      const x = random.next() * SIZE;
      const y = random.next() * SIZE;
      const r = 10 + random.next() * 26;
      const drift = ctx.createRadialGradient(x, y, 0, x, y, r);
      drift.addColorStop(0, i % 3 ? 'rgba(255,255,255,0.42)' : 'rgba(122,163,190,0.27)');
      drift.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = drift;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 640; i++) {
      const x = random.next() * SIZE;
      const y = random.next() * SIZE;
      const speck = 0.45 + random.next() * 1.28;
      ctx.fillStyle = i % 4 ? 'rgba(255,255,255,0.44)' : 'rgba(96,152,178,0.23)';
      ctx.fillRect(x, y, speck, speck);
    }
  });
}

/** Longitudinal corduroy on packed snow (the longitudinal coordinate is u). */
export function makeTrackTexture(): THREE.CanvasTexture {
  return makeTexture((ctx) => {
    const random = new SeededRandom(0xc812a8ea);
    ctx.fillStyle = '#e5f0f6';
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let y = 0; y < SIZE; y += 16) {
      ctx.fillStyle = 'rgba(92,138,157,0.20)';
      ctx.fillRect(0, y, SIZE, 2.3);
      ctx.fillStyle = 'rgba(255,255,255,0.40)';
      ctx.fillRect(0, y + 3, SIZE, 2.6);
    }
    for (let i = 0; i < 330; i++) {
      const x = random.next() * SIZE;
      const y = random.next() * SIZE;
      ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.28)' : 'rgba(64,100,128,0.18)';
      ctx.fillRect(x, y, 1 + random.next() * 3, 0.75);
    }
  });
}

/** Frozen fine fractures with alternating translucent layers under the specular pass. */
export function makeSheenTexture(): THREE.CanvasTexture {
  return makeTexture((ctx) => {
    const random = new SeededRandom(0x8f3037ab);
    const water = ctx.createLinearGradient(0, 0, SIZE, SIZE);
    water.addColorStop(0, '#c9e6ed');
    water.addColorStop(0.4, '#9bc7da');
    water.addColorStop(0.64, '#d6edf4');
    water.addColorStop(1, '#c9e6ed');
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 34; i++) {
      const x = random.next() * SIZE;
      const y = random.next() * SIZE;
      const run = (random.next() < 0.5 ? -1 : 1) * (13 + random.next() * 28);
      const rise = (random.next() - 0.5) * 35;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + run * 0.46, y + rise * 0.16);
      ctx.lineTo(x + run * 0.64, y + rise * 0.78);
      ctx.lineTo(x + run, y + rise);
      ctx.lineWidth = i % 4 === 0 ? 1.6 : 0.66;
      ctx.strokeStyle = i % 3 ? 'rgba(242,249,255,0.72)' : 'rgba(87,151,172,0.50)';
      ctx.stroke();
    }
  });
}

export function makeShadowTexture(): THREE.CanvasTexture {
  return makeTexture((ctx) => {
    const half = SIZE * 0.5;
    const shade = ctx.createRadialGradient(half, half, 0, half, half, half);
    shade.addColorStop(0, 'rgba(255,255,255,0.75)');
    shade.addColorStop(0.45, 'rgba(255,255,255,0.42)');
    shade.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, SIZE, SIZE);
  });
}
