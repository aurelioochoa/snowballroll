import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const root = new URL('..', import.meta.url);
const port = 5350 + process.pid % 300;
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [new URL('node_modules/vite/bin/vite.js', root).pathname, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: root, stdio: 'ignore',
});
let browser;

try {
  for (let attempt = 0; ; attempt++) {
    if (await fetch(base).then((response) => response.ok).catch(() => false)) break;
    if (attempt === 80 || server.exitCode !== null) throw new Error('Vite did not start');
    await new Promise((resolve) => setTimeout(resolve, 125));
  }

  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    await page.route('**/obstacle-fixture.html', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><canvas style="width:100vw;height:100vh"></canvas>',
    }));
    await page.goto(`${base}/obstacle-fixture.html`);

    const result = await page.evaluate(async () => {
      const [{ Renderer }, { generateCourse }, { createRun, startRun }, { Color }] = await Promise.all([
        import('/src/render/renderer.ts'), import('/src/sim/course.ts'), import('/src/sim/run.ts'), import('/node_modules/three/build/three.module.js'),
      ]);
      const renderer = new Renderer(document.querySelector('canvas'));
      renderer.setEffectsLevel('high');
      renderer.resize(innerWidth, innerHeight, 1);
      const course = generateCourse(42);
      course.things = [
        { id: 0, kind: 'log', s: 13, x: 0, rot: 0 },
        { id: 1, kind: 'log', s: 661, x: 0, rot: 0 },
        { id: 2, kind: 'trailKiosk', s: 669, x: -2, rot: 0 },
      ];
      renderer.setCourse(course, []);
      const run = createRun(course, { gentle: false });
      startRun(run);
      const logs = renderer._thingMesh.get('log');
      let draws = 0;
      logs.onAfterRender = () => draws++;
      function renderAt(s) {
        draws = 0;
        run.ball.s = s;
        renderer.render(run, run.ball, 0, 1 / 60);
        return draws;
      }
      const earlyLog = renderAt(2);
      const lateLog = renderAt(652);
      const color = new Color();
      renderer._rings.getColorAt(1, color);
      const beforeGiant = color.getHex();
      run.ball.radius = 0.95;
      renderAt(652);
      renderer._rings.getColorAt(1, color);
      const afterGiant = color.getHex();

      // Negative control. The same camera move with Three's stale sphere used to hide the log.
      run.ball.radius = 0.1;
      logs.frustumCulled = true;
      logs.boundingSphere = null;
      renderAt(2);
      const oldLateLog = renderAt(652);
      renderer.dispose();
      return { earlyLog, lateLog, oldLateLog, beforeGiant, afterGiant };
    });

    assert(result.earlyLog > 0);
    assert(result.lateLog > 0, `late log disappeared at ${viewport.width}px`);
    assert.equal(result.oldLateLog, 0, 'negative control must reproduce the old bug');
    assert.equal(result.beforeGiant, 0xdd5738, 'kiosk should be marked as an obstacle');
    assert.equal(result.afterGiant, 0x1f9dff, 'Giant should see the kiosk marked as collectible');
    console.log(`[${viewport.width}×${viewport.height}] late obstacle draws and Giant pickup ring verified`);
    await page.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
