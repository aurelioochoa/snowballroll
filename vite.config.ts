import { defineConfig } from 'vite';

// base: './' is load-bearing: the bundle runs unmodified under /g/snowball-roll/ on the site
// and at the root in dev (design §12).
export default defineConfig({
  base: './',
  server: { port: 5197, host: true },
  preview: { port: 4197 },
  build: {
    target: 'es2020',
    // Three.js alone is ~550 kB minified; the 1.5 MiB total budget is the real gate.
    chunkSizeWarningLimit: 1600,
  },
});
