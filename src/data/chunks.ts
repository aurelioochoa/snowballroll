// Chunk library for the course generator (design docs/DESIGN.md §B). Pure data: no
// Three.js, no DOM, no Math.random. Chunks are terrain patches + things + ramps in
// chunk-relative metres; the generator stitches them per stretch.

import type { Stretch } from '../sim/types.js';
import type { Surface, ThingKind } from '../sim/types.js';

// Re-export the Chunk type shape is already declared by the task's public API.
// (The interface below is defined here per the spec.)

export interface Chunk {
  id: string;
  stretch: Stretch;
  length: number;
  weight: number;
  patches: Array<{ s0: number; s1: number; x0: number; x1: number; surface: Surface }>;
  things: Array<{ kind: ThingKind; s: number; x: number; rot?: number }>;
  ramps?: Array<{ s: number; x: number; width: number; length: number; airtime: number }>;
}

// ---- helpers for building INTRO content -------------------------------------------

const pinecones: Chunk['things'] = [];
for (let i = 0; i < 9; i++) {
  const s = 28 + i * 2.5;
  pinecones.push({ kind: 'pinecone', s, x: -0.2 * (s - 28), rot: 0 });
}

// Logs side by side, close enough that a ball going straight cannot slip between them:
// the first bump of the run (§3). Following the pinecones to the left misses the row.
const logRow1: Chunk['things'] = [];
for (let i = 0; i < 19; i++) {
  logRow1.push({ kind: 'log', s: 58, x: -0.75 + i * 0.5, rot: Math.PI / 2 });
}

// The second row comes after the first size step, so this time the logs are scooped up.
const logRow2: Chunk['things'] = [];
for (let i = 0; i < 17; i++) {
  logRow2.push({ kind: 'log', s: 100, x: -4 + i * 0.5, rot: Math.PI / 2 });
}

const introSmall: Chunk['things'] = [
  { kind: 'acorn', s: 101, x: -7, rot: 0 },
  { kind: 'twig', s: 103, x: -5, rot: 0 },
  { kind: 'mitten', s: 105, x: -2, rot: 0 },
  { kind: 'stone', s: 107, x: 1, rot: 0 },
  { kind: 'pinecone', s: 109, x: 4, rot: 0 },
  { kind: 'acorn', s: 111, x: 6, rot: 0 },
  { kind: 'twig', s: 113, x: -3, rot: 0 },
  { kind: 'mitten', s: 115, x: 0, rot: 0 },
  { kind: 'stone', s: 117, x: 3, rot: 0 },
  { kind: 'pinecone', s: 119, x: -6, rot: 0 },
  { kind: 'acorn', s: 102, x: 8, rot: 0 },
  { kind: 'twig', s: 104, x: -8, rot: 0 },
  { kind: 'mitten', s: 106, x: 5, rot: 0 },
  { kind: 'stone', s: 108, x: -1, rot: 0 },
  { kind: 'pinecone', s: 110, x: 2, rot: 0 },
  { kind: 'acorn', s: 112, x: -4, rot: 0 },
  { kind: 'twig', s: 114, x: 7, rot: 0 },
  { kind: 'mitten', s: 116, x: -2, rot: 0 },
  { kind: 'stone', s: 118, x: 4, rot: 0 },
  { kind: 'pinecone', s: 119.5, x: 0, rot: 0 },
];
// extra small things to guarantee wood small count
const introSmall2: Chunk['things'] = [
  { kind: 'acorn', s: 14, x: -5, rot: 0 },
  { kind: 'twig', s: 16, x: 2, rot: 0 },
  { kind: 'mitten', s: 18, x: -1, rot: 0 },
  { kind: 'stone', s: 20, x: 5, rot: 0 },
  { kind: 'pinecone', s: 22, x: -3, rot: 0 },
  { kind: 'acorn', s: 32, x: 4, rot: 0 },
  { kind: 'twig', s: 36, x: -6, rot: 0 },
  { kind: 'mitten', s: 42, x: 1, rot: 0 },
  { kind: 'stone', s: 46, x: -4, rot: 0 },
  { kind: 'pinecone', s: 50, x: 6, rot: 0 },
  { kind: 'acorn', s: 62, x: -2, rot: 0 },
  { kind: 'twig', s: 68, x: 3, rot: 0 },
  { kind: 'mitten', s: 74, x: -7, rot: 0 },
  { kind: 'stone', s: 82, x: 5, rot: 0 },
  { kind: 'pinecone', s: 90, x: 0, rot: 0 },
];


export const INTRO: Chunk = {
  id: 'intro',
  stretch: 'wood',
  length: 160,
  weight: 1,
  patches: [
    { s0: 12, s1: 45, x0: -2, x1: 2, surface: 'powder' },
    { s0: 60, s1: 95, x0: -2, x1: 2, surface: 'powder' },
    { s0: 95, s1: 120, x0: -4, x1: 4, surface: 'powder' },
    { s0: 100, s1: 160, x0: -4, x1: 4, surface: 'powder' },
  ],
  things: [...pinecones, ...logRow1, ...logRow2, ...introSmall, ...introSmall2],
  ramps: [{ s: 140, x: 4.5, width: 3, length: 6, airtime: 0.8 }],
};

// ---- wood chunks -------------------------------------------------------------------

const W: Chunk[] = [
  {
    id: 'w_small_1',
    stretch: 'wood',
    length: 30,
    weight: 3,
    patches: [{ s0: 0, s1: 28, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'pinecone', s: 4, x: -6, rot: 0 },
      { kind: 'acorn', s: 7, x: -2, rot: 0 },
      { kind: 'twig', s: 10, x: 1, rot: 0 },
      { kind: 'mitten', s: 13, x: 4, rot: 0 },
      { kind: 'stone', s: 16, x: -4, rot: 0 },
      { kind: 'pinecone', s: 19, x: 7, rot: 0 },
    ],
  },
  {
    id: 'w_small_2',
    stretch: 'wood',
    length: 40,
    weight: 3,
    patches: [{ s0: 0, s1: 38, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'acorn', s: 3, x: -7, rot: 0 },
      { kind: 'twig', s: 8, x: -3, rot: 0 },
      { kind: 'mitten', s: 12, x: 0, rot: 0 },
      { kind: 'stone', s: 17, x: 3, rot: 0 },
      { kind: 'pinecone', s: 22, x: 6, rot: 0 },
      { kind: 'acorn', s: 27, x: -1, rot: 0 },
      { kind: 'twig', s: 33, x: 5, rot: 0 },
      { kind: 'log', s: 20, x: 8, rot: 0 },
    ],
  },
  {
    id: 'w_powder',
    stretch: 'wood',
    length: 35,
    weight: 2,
    patches: [{ s0: 0, s1: 33, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'pinecone', s: 5, x: -5, rot: 0 },
      { kind: 'acorn', s: 11, x: -1, rot: 0 },
      { kind: 'twig', s: 17, x: 2, rot: 0 },
      { kind: 'mitten', s: 23, x: 5, rot: 0 },
      { kind: 'stone', s: 29, x: -3, rot: 0 },
    ],
  },
  {
    id: 'w_mixed',
    stretch: 'wood',
    length: 40,
    weight: 2,
    patches: [{ s0: 0, s1: 38, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'pinecone', s: 2, x: -8, rot: 0 },
      { kind: 'acorn', s: 6, x: -4, rot: 0 },
      { kind: 'twig', s: 10, x: 0, rot: 0 },
      { kind: 'mitten', s: 14, x: 3, rot: 0 },
      { kind: 'stone', s: 18, x: 7, rot: 0 },
      { kind: 'pinecone', s: 22, x: -6, rot: 0 },
      { kind: 'acorn', s: 26, x: -2, rot: 0 },
      { kind: 'log', s: 32, x: 5, rot: 0 },
    ],
  },
  {
    id: 'w_edge',
    stretch: 'wood',
    length: 30,
    weight: 2,
    patches: [{ s0: 0, s1: 28, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'pine', s: 6, x: -8, rot: 0 },
      { kind: 'rock', s: 14, x: 8, rot: 0 },
      { kind: 'pinecone', s: 10, x: 0, rot: 0 },
      { kind: 'acorn', s: 20, x: -2, rot: 0 },
      { kind: 'twig', s: 24, x: 3, rot: 0 },
    ],
  },
  {
    id: 'w_dense',
    stretch: 'wood',
    length: 35,
    weight: 2,
    patches: [{ s0: 0, s1: 33, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'pinecone', s: 2, x: -7, rot: 0 },
      { kind: 'acorn', s: 5, x: -4, rot: 0 },
      { kind: 'twig', s: 8, x: -1, rot: 0 },
      { kind: 'mitten', s: 11, x: 2, rot: 0 },
      { kind: 'stone', s: 14, x: 5, rot: 0 },
      { kind: 'pinecone', s: 18, x: 8, rot: 0 },
      { kind: 'acorn', s: 22, x: -3, rot: 0 },
      { kind: 'twig', s: 26, x: 1, rot: 0 },
      { kind: 'mitten', s: 30, x: 4, rot: 0 },
    ],
  },
  {
    id: 'w_ramp',
    stretch: 'wood',
    length: 40,
    weight: 1,
    patches: [{ s0: 0, s1: 38, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'pinecone', s: 8, x: -4, rot: 0 },
      { kind: 'acorn', s: 14, x: 1, rot: 0 },
      { kind: 'twig', s: 20, x: -2, rot: 0 },
      { kind: 'mitten', s: 26, x: 3, rot: 0 },
      { kind: 'stone', s: 32, x: -6, rot: 0 },
    ],
    ramps: [{ s: 20, x: 0, width: 3, length: 6, airtime: 0.8 }],
  },
];

// ---- garden chunks -----------------------------------------------------------------

const G: Chunk[] = [
  {
    id: 'g_medium_1',
    stretch: 'garden',
    length: 40,
    weight: 3,
    patches: [{ s0: 0, s1: 20, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'log', s: 5, x: -6, rot: 0 },
      { kind: 'bucket', s: 12, x: -2, rot: 0 },
      { kind: 'sled', s: 20, x: 2, rot: 0 },
      { kind: 'crate', s: 28, x: 6, rot: 0 },
    ],
  },
  {
    id: 'g_powder',
    stretch: 'garden',
    length: 35,
    weight: 2,
    patches: [{ s0: 0, s1: 35, x0: -5, x1: 5, surface: 'powder' }],
    things: [
      { kind: 'log', s: 6, x: -7, rot: 0 },
      { kind: 'bucket', s: 16, x: 0, rot: 0 },
      { kind: 'hay', s: 26, x: 5, rot: 0 },
    ],
  },
  {
    id: 'g_edge',
    stretch: 'garden',
    length: 40,
    weight: 2,
    patches: [],
    things: [
      { kind: 'crate', s: 4, x: -8, rot: 0 },
      { kind: 'sled', s: 12, x: -4, rot: 0 },
      { kind: 'bucket', s: 20, x: 4, rot: 0 },
      { kind: 'log', s: 28, x: 8, rot: 0 },
    ],
  },
  {
    id: 'g_mixed',
    stretch: 'garden',
    length: 45,
    weight: 2,
    patches: [{ s0: 15, s1: 35, x0: -3, x1: 3, surface: 'powder' }],
    things: [
      { kind: 'log', s: 3, x: -5, rot: 0 },
      { kind: 'bucket', s: 9, x: -1, rot: 0 },
      { kind: 'sled', s: 15, x: 2, rot: 0 },
      { kind: 'crate', s: 21, x: 6, rot: 0 },
      { kind: 'hay', s: 30, x: -3, rot: 0 },
    ],
  },
  {
    id: 'g_ramp',
    stretch: 'garden',
    length: 40,
    weight: 1,
    patches: [{ s0: 0, s1: 38, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'log', s: 8, x: -6, rot: 0 },
      { kind: 'bucket', s: 18, x: 1, rot: 0 },
      { kind: 'sled', s: 30, x: 5, rot: 0 },
    ],
    ramps: [{ s: 22, x: 2, width: 3, length: 6, airtime: 0.9 }],
  },
  {
    id: 'g_dense',
    stretch: 'garden',
    length: 35,
    weight: 2,
    patches: [],
    things: [
      { kind: 'log', s: 3, x: -7, rot: 0 },
      { kind: 'bucket', s: 8, x: -3, rot: 0 },
      { kind: 'sled', s: 13, x: 1, rot: 0 },
      { kind: 'crate', s: 18, x: 5, rot: 0 },
      { kind: 'hay', s: 24, x: -1, rot: 0 },
    ],
  },
  {
    id: 'g_wide',
    stretch: 'garden',
    length: 40,
    weight: 2,
    patches: [{ s0: 0, s1: 40, x0: -6, x1: 6, surface: 'packed' }],
    things: [
      { kind: 'log', s: 10, x: -8, rot: 0 },
      { kind: 'bucket', s: 22, x: 0, rot: 0 },
      { kind: 'sled', s: 34, x: 7, rot: 0 },
    ],
  },
];

// ---- pond chunks -------------------------------------------------------------------

const POND: Chunk[] = [
  {
    id: 'p_ice_1',
    stretch: 'pond',
    length: 40,
    weight: 3,
    patches: [{ s0: 4, s1: 36, x0: -9, x1: -1, surface: 'ice' }],
    things: [
      { kind: 'post', s: 8, x: 6, rot: 0 },
      { kind: 'bush', s: 22, x: 7, rot: 0 },
      { kind: 'rock', s: 30, x: 5, rot: 0 },
    ],
  },
  {
    id: 'p_ice_2',
    stretch: 'pond',
    length: 40,
    weight: 3,
    patches: [{ s0: 4, s1: 36, x0: 1, x1: 9, surface: 'ice' }],
    things: [
      { kind: 'bench', s: 8, x: -6, rot: 0 },
      { kind: 'sapling', s: 22, x: -7, rot: 0 },
      { kind: 'pine', s: 30, x: -5, rot: 0 },
    ],
  },
  {
    id: 'p_large_1',
    stretch: 'pond',
    length: 45,
    weight: 2,
    patches: [
      { s0: 0, s1: 45, x0: -3, x1: 3, surface: 'powder' },
      { s0: 6, s1: 39, x0: -9, x1: -1, surface: 'ice' },
    ],
    things: [
      { kind: 'post', s: 6, x: 6, rot: 0 },
      { kind: 'bench', s: 18, x: 7, rot: 0 },
      { kind: 'bush', s: 30, x: 5, rot: 0 },
      { kind: 'rock', s: 38, x: 8, rot: 0 },
    ],
  },
  {
    id: 'p_mixed',
    stretch: 'pond',
    length: 40,
    weight: 2,
    patches: [{ s0: 8, s1: 32, x0: -8, x1: 0, surface: 'ice' }],
    things: [
      { kind: 'sapling', s: 5, x: 6, rot: 0 },
      { kind: 'post', s: 18, x: 7, rot: 0 },
      { kind: 'bush', s: 30, x: 5, rot: 0 },
      { kind: 'pine', s: 35, x: 8, rot: 0 },
    ],
  },
  {
    id: 'p_ramp',
    stretch: 'pond',
    length: 40,
    weight: 1,
    patches: [
      { s0: 5, s1: 35, x0: 1, x1: 9, surface: 'ice' },
    ],
    things: [
      { kind: 'bench', s: 8, x: 6, rot: 0 },
      { kind: 'post', s: 22, x: 7, rot: 0 },
    ],
    ramps: [{ s: 18, x: -2, width: 3, length: 6, airtime: 0.7 }],
  },
  {
    id: 'p_dense',
    stretch: 'pond',
    length: 35,
    weight: 2,
    patches: [
      { s0: 0, s1: 35, x0: -4, x1: 4, surface: 'powder' },
      { s0: 4, s1: 32, x0: 4, x1: 9, surface: 'ice' },
    ],
    things: [
      { kind: 'post', s: 4, x: -8, rot: 0 },
      { kind: 'bench', s: 12, x: -7, rot: 0 },
      { kind: 'bush', s: 20, x: -5, rot: 0 },
      { kind: 'sapling', s: 28, x: -6, rot: 0 },
    ],
  },
  {
    id: 'p_edge',
    stretch: 'pond',
    length: 40,
    weight: 2,
    patches: [{ s0: 6, s1: 34, x0: -8, x1: 0, surface: 'ice' }],
    things: [
      { kind: 'rock', s: 6, x: 8, rot: 0 },
      { kind: 'pine', s: 14, x: 7, rot: 0 },
      { kind: 'post', s: 20, x: 6, rot: 0 },
      { kind: 'bush', s: 30, x: 5, rot: 0 },
    ],
  },
];

// ---- meadow chunks -----------------------------------------------------------------

const M: Chunk[] = [
  {
    id: 'm_large_1',
    stretch: 'meadow',
    length: 40,
    weight: 3,
    patches: [{ s0: 0, s1: 40, x0: -6, x1: 6, surface: 'powder' }],
    things: [
      { kind: 'sapling', s: 8, x: -7, rot: 0 },
      { kind: 'bench', s: 22, x: 5, rot: 0 },
    ],
  },
  {
    id: 'm_gentle',
    stretch: 'meadow',
    length: 45,
    weight: 2,
    patches: [{ s0: 0, s1: 45, x0: -8, x1: 8, surface: 'packed' }],
    things: [
      { kind: 'bush', s: 10, x: -4, rot: 0 },
      { kind: 'post', s: 25, x: 6, rot: 0 },
    ],
  },
  {
    id: 'm_finish',
    stretch: 'meadow',
    length: 40,
    weight: 2,
    patches: [],
    things: [
      { kind: 'sapling', s: 8, x: -5, rot: 0 },
      { kind: 'bush', s: 20, x: 3, rot: 0 },
    ],
  },
  {
    id: 'm_mixed',
    stretch: 'meadow',
    length: 35,
    weight: 2,
    patches: [{ s0: 5, s1: 30, x0: -4, x1: 4, surface: 'powder' }],
    things: [
      { kind: 'bench', s: 8, x: -7, rot: 0 },
      { kind: 'sapling', s: 20, x: 6, rot: 0 },
    ],
  },
  {
    id: 'm_ramp',
    stretch: 'meadow',
    length: 40,
    weight: 1,
    patches: [{ s0: 5, s1: 35, x0: -3, x1: 3, surface: 'powder' }],
    things: [
      { kind: 'bush', s: 10, x: -5, rot: 0 },
      { kind: 'post', s: 25, x: 4, rot: 0 },
    ],
    ramps: [{ s: 18, x: 0, width: 4, length: 6, airtime: 1.0 }],
  },
  {
    id: 'm_wide',
    stretch: 'meadow',
    length: 40,
    weight: 2,
    patches: [{ s0: 0, s1: 40, x0: -7, x1: 7, surface: 'packed' }],
    things: [
      { kind: 'sapling', s: 12, x: -6, rot: 0 },
      { kind: 'bench', s: 28, x: 5, rot: 0 },
    ],
  },
  {
    id: 'm_edge',
    stretch: 'meadow',
    length: 40,
    weight: 2,
    patches: [],
    things: [
      { kind: 'rock', s: 6, x: -8, rot: 0 },
      { kind: 'pine', s: 14, x: 8, rot: 0 },
      { kind: 'bush', s: 22, x: 0, rot: 0 },
    ],
  },
];

export const CHUNKS: readonly Chunk[] = [...W, ...G, ...POND, ...M];
