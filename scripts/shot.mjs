// Screenshot any page of the dev build in headless Chromium (SwiftShader WebGL), for checking
// rendering by eye. Starts its own Vite dev server, so nothing else needs to be running.
//
//   node scripts/shot.mjs <page path> <out.png> [--size=1280x720] [--wait=4000] [--eval="js"]
//   node scripts/shot.mjs /demo.html /tmp/demo.png
//
// Waits until `window.__ready === true` (or --wait ms, whichever is first), optionally runs
// --eval in the page, waits 300 ms, then captures. Prints console errors and page errors,
// and the luminance standard deviation of the shot (0 = one flat colour = broken).
// Exit code 1 on any page error or console error, or a flat image.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const [path = '/', out = '/tmp/snowball-shot.png', ...rest] = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = rest.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const [width, height] = flag('size', '1280x720').split('x').map(Number);
const waitMs = Number(flag('wait', '4000'));
const evalJs = flag('eval', '');

const root = new URL('..', import.meta.url).pathname;
const server = await createServer({ root, logLevel: 'error', server: { port: 0, strictPort: false } });
await server.listen();
const address = server.httpServer.address();
const base = `http://localhost:${address.port}`;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const problems = [];
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  await page.goto(base + path, { waitUntil: 'load' });
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    if (await page.evaluate(() => window.__ready === true).catch(() => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (evalJs) await page.evaluate(evalJs);
  await new Promise((resolve) => setTimeout(resolve, 300));
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  const spread = Number(execFileSync('magick', [out, '-colorspace', 'Gray', '-format', '%[fx:standard_deviation]', 'info:']).toString());
  console.log(`saved ${out} (${width}x${height}), luminance spread ${spread.toFixed(3)}`);
  if (spread < 0.02) problems.push('the shot is (nearly) one flat colour');
} finally {
  await browser.close();
  await server.close();
}
for (const problem of problems) console.error(problem);
process.exit(problems.length ? 1 : 0);
