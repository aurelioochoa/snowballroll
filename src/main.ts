import './ui/style.css';
import { detectLanguage, setLanguage, setBlank, t } from './i18n/index.js';
import { loadSave, writeSave, recordSnowman, kitToBits } from './save/save.js';
import type { Save } from './save/save.js';
import { createSound } from './audio/sound.js';
import { Renderer } from './render/renderer.js';
import { generateCourse } from './sim/course.js';
import { freshSeed } from './sim/random.js';
import { createRun, startRun, stepRun, resultOf } from './sim/run.js';
import { surfaceAt } from './sim/course-query.js';
import { STEP } from './sim/constants.js';
import { KIT_PIECES } from './sim/types.js';
import type { RunState, BallState, Phase } from './sim/types.js';
import { Ui } from './ui/ui.js';

const params = new URLSearchParams(location.search);
if (params.get('blank') === '1') setBlank(true);
setLanguage(detectLanguage());

const save0 = loadSave();
let save: Save = save0;

const sound = createSound();
sound.setMuted(save.muted);
sound.setMusic(save.music);

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new Renderer(canvas);

const reducedMotion = save.reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;
renderer.setReducedMotion(reducedMotion);

function resize(): void {
  renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio);
}
resize();
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);

// `?seed=N` fixes the first course (the site's screenshot pose uses it); every later run is fresh.
const seedParam = Number(params.get('seed'));
let course = generateCourse(Number.isInteger(seedParam) && seedParam > 0 ? seedParam : freshSeed());
let run = createRun(course, { gentle: save.gentle });
renderer.setCourse(course, save.meadow);

const prevBall: BallState = {
  s: 0, x: 0, air: 0, vs: 0, vx: 0, vy: 0, radius: 0.1, volume: 0, airborne: false, grace: 0, slow: 0, quat: [0, 0, 0, 1],
};

function copyBall(dst: BallState, src: BallState): void {
  dst.s = src.s; dst.x = src.x; dst.air = src.air; dst.vs = src.vs; dst.vx = src.vx; dst.vy = src.vy;
  dst.radius = src.radius; dst.volume = src.volume; dst.airborne = src.airborne; dst.grace = src.grace; dst.slow = src.slow;
  dst.quat[0] = src.quat[0]; dst.quat[1] = src.quat[1]; dst.quat[2] = src.quat[2]; dst.quat[3] = src.quat[3];
}

// speed factor
const speedFactor = Math.min(8, Math.max(1, Number(params.get('speed') ?? 1) || 1));

let steer = 0;
let paused = false;
let hasStarted = false;
let resultsShown = false;
let resultsVisible = false;
let firstInputDone = false;
// Steering coach: up from the start until the kid has steered for half a second (or 10 s pass).
let coachSteered = 0;
let coachDone = false;
let runClock = 0;

let accumulator = 0;
let lastTime = performance.now();

const ui = new Ui(document.getElementById('app') as HTMLElement, save, {
  onFirstInput: () => {
    if (!firstInputDone) {
      firstInputDone = true;
      sound.unlock();
    }
  },
  onPauseToggle: () => togglePause(),
  onResume: () => resume(),
  onRestart: () => again(),
  onMuteToggle: () => {
    save.muted = !save.muted;
    sound.setMuted(save.muted);
    writeSave(save);
    ui.updateMute(save.muted);
    ui.updateSave(save);
  },
  onSettingsChange: (s) => {
    save = s;
    sound.setMuted(save.muted);
    sound.setMusic(save.music);
    renderer.setReducedMotion(save.reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    writeSave(save);
    ui.updateSave(save);
    ui.updateMute(save.muted);
  },
  onContextRebuild: () => {
    renderer.rebuild();
  },
  onStart: () => {
    ui.callbacks.onFirstInput();
    startIfNeeded();
  },
  onTap: () => sound.ui('tap'),
});

// initial UI state
ui.showTitle(true);
ui.showHud(false);
ui.showPause(false);
ui.showResults(false, undefined);
ui.showContextLost(false);
ui.updateKit(run.kit);

function newRun(immediate = false): void {
  course = generateCourse(freshSeed());
  run = createRun(course, { gentle: save.gentle });
  renderer.setCourse(course, save.meadow);
  accumulator = 0;
  paused = false;
  resultsShown = false;
  resultsVisible = false;
  runClock = 0;
  sound.setIntensity(0);
  ui.hideToasts();
  ui.showCoach(false);
  ui.updateKit(run.kit);
  if (immediate) {
    startRun(run);
    hasStarted = true;
    firstInputDone = true;
    sound.unlock();
    ui.showTitle(false);
    ui.showHud(true);
    ui.showResults(false, undefined);
    ui.showPause(false);
  } else {
    hasStarted = false;
    ui.showTitle(true);
    ui.showHud(false);
    ui.showResults(false, undefined);
    ui.showPause(false);
  }
}

function startIfNeeded(): void {
  if (hasStarted) return;
  hasStarted = true;
  firstInputDone = true;
  sound.unlock();
  startRun(run);
  ui.showTitle(false);
  ui.showHud(true);
  if (!coachDone) ui.showCoach(true);
}

function togglePause(): void {
  if (run.phase === 'done' && resultsVisible) return;
  if (paused) { resume(); return; }
  paused = true;
  sound.pause();
  ui.showPause(true);
}

function resume(): void {
  paused = false;
  sound.resume();
  ui.showPause(false);
}

function again(): void {
  // from results or pause
  ui.showPause(false);
  ui.showResults(false, undefined);
  newRun(true);
}

// Input: keyboard
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  const gameKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyP', 'Escape', 'KeyM', 'Space', 'Enter'];
  if (gameKeys.includes(e.code)) e.preventDefault();

  // first input
  if (!hasStarted && run.phase === 'ready') {
    ui.callbacks.onFirstInput();
    startIfNeeded();
  }

  // menu nav via ui
  const handled = ui.handleKey(e);
  if (handled) return;

  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.add('left');
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.add('right');
  if (e.code === 'KeyP' || e.code === 'Escape') {
    // pause toggle only if not results
    if (!resultsVisible) togglePause();
  }
  if (e.code === 'KeyM') {
    save.muted = !save.muted;
    sound.setMuted(save.muted);
    writeSave(save);
    ui.updateMute(save.muted);
    ui.updateSave(save);
  }
  if (resultsVisible && (e.code === 'Enter' || e.code === 'Space' || e.code === 'ArrowUp')) {
    again();
  }
}, true);

window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.delete('left');
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.delete('right');
});

function updateSteerFromKeys(): number {
  const l = keys.has('left') ? 1 : 0;
  const r = keys.has('right') ? 1 : 0;
  return r - l;
}

// Pointer
let pointerDown = false;
let pointerX = 0;
function isButtonTarget(target: EventTarget | null): boolean {
  return !!(target && (target as HTMLElement).closest && (target as HTMLElement).closest('button'));
}
canvas.addEventListener('pointerdown', (e) => {
  if (isButtonTarget(e.target)) return;
  if (!hasStarted) { ui.callbacks.onFirstInput(); startIfNeeded(); }
  pointerDown = true;
  pointerX = e.clientX;
  canvas.setPointerCapture?.(e.pointerId);
});
window.addEventListener('pointermove', (e) => {
  if (pointerDown) pointerX = e.clientX;
});
window.addEventListener('pointerup', () => { pointerDown = false; });
window.addEventListener('pointercancel', () => { pointerDown = false; });

function pointerSteer(): number {
  if (!pointerDown) return 0;
  const w = window.innerWidth;
  const centre = w / 2;
  const v = (pointerX - centre) / (0.35 * w);
  return Math.max(-1, Math.min(1, v));
}

// Gamepad polling
function pollGamepad(): void {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (!gp) continue;
    // left stick x or dpad
    let sx = gp.axes.length ? (gp.axes[0] ?? 0) : 0;
    if (Math.abs(sx) < 0.2) sx = 0;
    if (gp.buttons[14]?.pressed) sx = -1;
    if (gp.buttons[15]?.pressed) sx = 1;
    // first input via gamepad
    if (!hasStarted && (Math.abs(sx) > 0 || gp.buttons.some((b) => b?.pressed))) {
      ui.callbacks.onFirstInput();
      startIfNeeded();
    }
    if (Math.abs(sx) > 0) steer = sx; // will be overridden? We'll combine below
    // buttons
    if (gp.buttons[0]?.pressed) {
      if (resultsVisible) again();
    }
    if (gp.buttons[9]?.pressed) {
      if (!resultsVisible) togglePause();
    }
    break;
  }
}

function currentSteer(): number {
  const ks = updateSteerFromKeys();
  if (ks !== 0) return ks;
  const ps = pointerSteer();
  if (ps !== 0) return ps;
  // gamepad: recompute quickly
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (!gp) continue;
    let sx = gp.axes.length ? (gp.axes[0] ?? 0) : 0;
    if (Math.abs(sx) < 0.2) sx = 0;
    if (gp.buttons[14]?.pressed) sx = -1;
    if (gp.buttons[15]?.pressed) sx = 1;
    if (Math.abs(sx) > 0) return sx;
    break;
  }
  return 0;
}

// Visibility
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (hasStarted && !paused && run.phase !== 'done') togglePause();
  }
});

// Context lost
renderer.onContextLost(() => {
  ui.showContextLost(true);
});

// Main loop
function frame(now: number): void {
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  accumulator += dt * speedFactor;
  const maxSteps = 5 * speedFactor;
  if (accumulator > maxSteps * STEP) accumulator = maxSteps * STEP;

  let steps = 0;
  while (accumulator >= STEP && steps < maxSteps && !paused) {
    copyBall(prevBall, run.ball);
    const steerNow = currentSteer();
    stepRun(run, { steer: steerNow }, STEP);
    steps++;
    accumulator -= STEP;
    renderer.handle(run.events, run);
    sound.handle(run.events);

    let popped = -1;
    for (const ev of run.events) {
      if (ev.type === 'kit') {
        popped = KIT_PIECES.indexOf(ev.piece);
        ui.toast('kit', 0, ev.piece, course.hatStyle);
      } else if (ev.type === 'step') {
        ui.toast('step', ev.step);
        sound.setIntensity(ev.step);
      } else if (ev.type === 'stretch') {
        ui.area(ev.stretch);
      }
    }
    ui.updateKit(run.kit, popped >= 0 ? popped : undefined);

    if (run.phase === 'rolling') {
      runClock += STEP;
      if (!coachDone) {
        if (Math.abs(steerNow) > 0.3) coachSteered += STEP;
        if (coachSteered > 0.5 || runClock > 10) {
          coachDone = true;
          ui.showCoach(false);
        } else {
          ui.showCoach(true, steerNow);
        }
      }
    }
  }
  if (hasStarted && run.phase !== 'done') ui.updateSize(run.ball.radius, run.sizeStep);

  // if paused, keep prevBall in sync? leave.

  const alpha = paused ? 0 : (accumulator / STEP);
  renderer.render(run, prevBall, alpha, Math.min(dt, 0.1));
  for (const cue of renderer.cues) sound.assembly(cue);
  if (run.phase === 'done') ui.showCoach(false);
  const surface = surfaceAt(course, run.ball.s, run.ball.x);
  sound.setRoll(run.ball.vs, run.ball.radius, surface, run.phase === 'rolling' && !run.ball.airborne && !paused);

  pollGamepad();

  // done handling
  if (run.phase === 'done' && renderer.assemblyDone() && !resultsShown) {
    resultsShown = true;
    resultsVisible = true;
    sound.finish();
    const result = resultOf(run);
    const record = { height: result.height, kit: kitToBits(result.kit), hat: result.hatStyle };
    const { save: newSave, newBest } = recordSnowman(save, record);
    save = newSave;
    writeSave(save);
    if (newBest) {
      sound.ui('best');
      renderer.celebrateBest(run);
    }
    ui.updateSave(save);
    ui.updateMute(save.muted);
    ui.showResults(true, result, newBest);
  }

  // update __snowball
  (window as any).__snowball = {
    phase: run.phase,
    s: run.ball.s,
    x: run.ball.x,
    radius: run.ball.radius,
    sizeStep: run.sizeStep,
    kit: run.kit,
    bumps: run.bumps,
    paused,
    resultsVisible,
    tier: renderer.tier,
  };
  (window as any).__ready = true;

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);