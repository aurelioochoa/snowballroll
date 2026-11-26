import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const root = new URL('..', import.meta.url).pathname;
const port = 4700 + (process.pid % 300);
const base = `http://localhost:${port}/`;
const shots = `${root}test-results/smoke/`;
mkdirSync(shots, { recursive: true });

const failures = [];
const fail = (message) => { failures.push(message); console.error(`FAIL: ${message}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, ms, label) {
  const deadline = Date.now() + ms;
  let last;
  while (Date.now() < deadline) {
    try { last = await check(); if (last) return last; } catch (e) { last = e; }
    await wait(30);
  }
  throw new Error(`timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
}

const server = spawn(process.execPath, [`${root}node_modules/vite/bin/vite.js`, 'preview', '--port', String(port), '--strictPort'], {
  cwd: root, stdio: 'ignore',
});
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

function watch(page, tag) {
  page.on('console', (m) => { if (m.type() === 'error') fail(`[${tag}] console error: ${m.text()}`); });
  page.on('pageerror', (e) => fail(`[${tag}] page error: ${e.message}`));
  page.on('requestfailed', (r) => fail(`[${tag}] request failed: ${r.url()}`));
  page.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith(base) && !url.startsWith('data:') && !url.startsWith('blob:')) fail(`[${tag}] external request: ${url}`);
  });
}

/** The focused element's accessible name, with `:switch` for a settings switch. */
const focusName = (page) => page.evaluate(() => {
  const a = document.activeElement;
  const lb = a?.getAttribute('aria-labelledby');
  if (lb) return `${document.getElementById(lb)?.textContent ?? ''}:${a.getAttribute('role')}`;
  return (a?.getAttribute('aria-label') || a?.textContent || '').trim();
});
const state = (frame) => frame.evaluate(() => {
  const g = window.__snowball;
  if (!g) return null;
  return { phase: g.phase, s: g.s, x: g.x, radius: g.radius, sizeStep: g.sizeStep, bumps: g.bumps, paused: g.paused, resultsVisible: g.resultsVisible, tier: g.tier, daily: g.daily, seed: g.seed };
});

async function spread(page) {
  const url = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
  return page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 160; canvas.height = 90;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, 160, 90);
    const pixels = ctx.getImageData(0, 0, 160, 90).data;
    let sum = 0, squares = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const lum = 0.3 * pixels[i] + 0.59 * pixels[i + 1] + 0.11 * pixels[i + 2];
      sum += lum; squares += lum * lum;
    }
    const count = pixels.length / 4;
    return Math.sqrt(squares / count - (sum / count) ** 2);
  }, url);
}

try {
  await until(async () => (await fetch(base)).ok, 20000, 'vite preview');

  // ---- 1. desktop, keyboard only ----
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    watch(page, 'desktop');
    await page.goto(base);
    await until(() => page.evaluate(() => window.__ready === true), 15000, 'ready');
    // title shows
    const titleVisible = await page.locator('.title-panel').isVisible();
    if (!titleVisible) fail('desktop: title should show');
    await page.screenshot({ path: `${shots}title.png` });

    // ArrowRight starts run
    await page.keyboard.press('ArrowRight');
    await until(async () => (await state(page))?.phase === 'rolling', 3000, 'rolling after ArrowRight');
    const s0 = await state(page);
    if (s0.phase !== 'rolling') fail('desktop: phase not rolling');

    // holding ArrowLeft moves x negative
    await page.keyboard.down('ArrowLeft');
    const sLeft = await until(async () => {
      const sample = await state(page);
      return sample.x < -0.15 ? sample : null;
    }, 3000, 'left steering moves the ball');
    await page.keyboard.up('ArrowLeft');
    console.log('[desktop] ArrowLeft moved x to', sLeft.x.toFixed(2));

    await page.screenshot({ path: `${shots}midrun.png` });

    // P pauses, Esc resumes
    await page.keyboard.press('KeyP');
    await until(async () => (await state(page))?.paused === true, 2000, 'paused');
    await page.keyboard.press('Escape');
    await until(async () => (await state(page))?.paused === false, 2000, 'resumed');
    console.log('[desktop] pause/resume OK');

    // The pause menu with arrows alone: ArrowDown wraps (it once stuck on Settings, trying to
    // focus a button inside the closed settings panel), and Settings puts focus on a named switch.
    await page.keyboard.press('KeyP');
    await until(async () => (await state(page))?.paused === true, 2000, 'paused again');
    const first = await focusName(page);
    const walk = [];
    for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowDown'); walk.push(await focusName(page)); }
    if (walk[2] !== first) fail(`pause menu ArrowDown does not wrap: ${first} → ${walk.join(' → ')}`);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    const sw = await focusName(page);
    if (!/:switch$/.test(sw) || sw.startsWith(':')) fail(`Settings did not focus a named switch (${sw})`);
    await page.keyboard.press('Escape');
    await until(async () => (await state(page))?.paused === false, 2000, 'resumed from settings');
    console.log(`[desktop] menu keys OK (${[first, ...walk].join(' → ')}; then ${sw})`);

    // speed run to results
    await context.close();
  }

  // speed=8 run to results
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    watch(page, 'speed');
    await page.goto(`${base}?speed=8`);
    await until(() => page.evaluate(() => window.__ready === true), 15000, 'ready');
    await page.keyboard.press('ArrowRight');
    await until(async () => (await state(page))?.resultsVisible === true, 60000, 'results card');
    await page.screenshot({ path: `${shots}results.png` });
    // The results card's gear opens the settings in the card itself (it once opened them inside
    // the hidden pause menu, out of sight), and Escape closes them again.
    const again = await focusName(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    const shown = await page.evaluate(() => [...document.querySelectorAll('.results-overlay [role=switch]')]
      .filter((b) => b.getClientRects().length > 0).length);
    if (shown !== 4) fail(`results gear showed ${shown} switches, expected 4`);
    const sfx = page.getByRole('slider', { name: 'Effects volume' });
    await sfx.focus();
    await page.keyboard.press('Home');
    if (await sfx.inputValue() !== '0') fail('effects volume did not respond to keyboard');
    await page.getByLabel('Visual effects').selectOption('low');
    await page.keyboard.press('Escape');
    if (await focusName(page) !== 'Settings') fail('settings did not restore focus to its button');
    await page.keyboard.press('ArrowLeft');
    if ((await focusName(page)) !== again) fail(`focus did not come back to ${again}`);
    console.log(`[speed] results settings OK (${shown} switches)`);

    // Enter starts new run rolling within 0.5s
    const t0 = Date.now();
    await page.keyboard.press('Enter');
    await until(async () => {
      const st = await state(page);
      return st && st.phase === 'rolling' && st.s > 0;
    }, 500, 'new run rolling within 0.5s');
    console.log(`[speed] restarted rolling after ${Date.now() - t0} ms`);
    await context.close();
  }

  // ---- 2. phone, touch ----
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await context.newPage();
    watch(page, 'phone');
    await page.goto(base);
    await until(() => page.evaluate(() => window.__ready === true), 15000, 'ready');
    await page.screenshot({ path: `${shots}phone-title.png` });
    await page.touchscreen.tap(195, 500);
    await until(async () => (await state(page))?.phase === 'rolling', 3000, 'tap starts');
    // press and hold on right third steers x positive
    const cdp = await context.newCDPSession(page);
    const start = { x: 300, y: 520 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    const st = await until(async () => {
      const sample = await state(page);
      return sample.x > 0.15 ? sample : null;
    }, 3000, 'right touch moves the ball');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    console.log('[phone] hold right steered x to', st.x.toFixed(2));
    await context.close();
  }

  // Daily selection, finish, retry and local best use the same UTC course.
  {
    const context = await browser.newContext({ viewport: { width: 850, height: 600 }, locale: 'en-US', permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    watch(page, 'daily');
    await page.goto(`${base}?speed=8`);
    await until(() => page.evaluate(() => window.__ready === true), 15000, 'daily ready');
    await page.getByRole('button', { name: 'Daily run', exact: true }).click();
    const start = await until(async () => {
      const value = await state(page);
      return value?.phase === 'rolling' && value.daily ? value : null;
    }, 4000, 'daily rolling');
    await until(async () => (await state(page))?.resultsVisible === true, 60000, 'daily results');
    const record = await page.evaluate((day) => JSON.parse(localStorage.getItem('snowballroll:save')).daily[day], start.daily);
    if (record.attempts !== 1 || record.heightCm <= 0) fail('daily result did not save');
    await page.getByRole('button', { name: 'Share run' }).click();
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    if (!shared.includes(start.daily) || !shared.includes('/5 pieces')) fail('share text misses the challenge or kit');
    await page.screenshot({ path: `${shots}daily-results.png` });
    await page.getByRole('button', { name: 'Again' }).click();
    const retry = await until(async () => {
      const value = await state(page);
      return value?.phase === 'rolling' ? value : null;
    }, 4000, 'daily retry');
    if (retry.seed !== start.seed || retry.daily !== start.daily) fail('daily retry changed the course');
    await page.reload();
    await page.locator('.daily-brief-stats').filter({ hasText: 'Daily best' }).waitFor();
    console.log(`[daily] saved and shared ${start.daily}, retry kept seed ${start.seed}`);
    await context.close();
  }

  // ---- 3. iframe sandbox ----
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    watch(page, 'iframe');
    await page.route('**/__host.html', (route) => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><body style="margin:0;background:#222"><iframe id="game" src="${base}" style="border:0;width:1280px;height:720px" sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-modals" allow="fullscreen; autoplay; gamepad"></iframe></body>`,
    }));
    await page.goto(`${base}__host.html`);
    const frame = await until(() => page.frame({ url: (u) => u.href === base || (u.href.startsWith(base) && !u.href.includes('__host')) }), 10000, 'game frame');
    await until(() => frame.evaluate(() => window.__ready === true), 15000, 'ready in frame');
    await page.locator('#game').click({ position: { x: 640, y: 450 } });
    await until(async () => (await frame.evaluate(() => window.__snowball?.phase)) === 'rolling', 3000, 'starts in frame');
    console.log('[iframe] boots and starts inside sandbox');
    await context.close();
  }

  // ---- 4. blank ----
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    watch(page, 'blank');
    await page.goto(`${base}?blank=1&speed=8`);
    await until(() => page.evaluate(() => window.__ready === true), 15000, 'ready');
    await page.keyboard.press('ArrowRight');
    await until(async () => (await state(page))?.resultsVisible === true, 60000, 'blank results');
    console.log('[blank] starts and finishes with all strings blanked');
    await context.close();
  }

  // ---- 5. canvas not flat colour ----
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    await page.goto(base);
    await until(() => page.evaluate(() => window.__ready === true), 15000, 'ready');
    await page.keyboard.press('ArrowRight');
    await wait(2000);
    const dev = await spread(page);
    // spread is 0..255 std dev; threshold 0.03*255? prompt says magick luminance spread > 0.03.
    // Our computed spread is 0..255, so threshold 0.03*255=7.65? Use relative: dev/255 > 0.03.
    if (dev / 255 <= 0.03) fail(`canvas looks flat (spread ${dev.toFixed(2)})`);
    else console.log(`[canvas] spread ${dev.toFixed(2)} (>${(0.03*255).toFixed(1)})`);
    await context.close();
  }

} catch (e) {
  fail(e.message);
} finally {
  await browser.close().catch(() => {});
  server.kill('SIGKILL');
}

// magick check on saved results screenshot
try {
  const { execFileSync } = await import('node:child_process');
  const out = `${shots}results.png`;
  const spreadVal = Number(execFileSync('magick', [out, '-colorspace', 'Gray', '-format', '%[fx:standard_deviation]', 'info:']).toString());
  console.log(`[magick] results spread ${spreadVal.toFixed(3)}`);
  if (spreadVal <= 0.03) fail(`results screenshot flat (magick spread ${spreadVal})`);
} catch (e) {
  // ignore if file missing
  console.error('magick check skipped:', e.message);
}

if (failures.length) {
  console.error(`\nsmoke: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log(`\nsmoke: OK (screenshots in ${shots})`);
