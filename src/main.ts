import './ui/style.css';
import { detectLanguage, setLanguage, setBlank, t } from './i18n/index.js';
import { loadSave, writeSave, recordSnowman, kitToBits, recordDaily, dailyStreak } from './save/save.js';
import type { Save } from './save/save.js';
import { createSound } from './audio/sound.js';
import { Renderer } from './render/renderer.js';
import { generateCourse } from './sim/course.js';
import { freshSeed } from './sim/random.js';
import { createRun, startRun, stepRun, resultOf } from './sim/run.js';
import { surfaceAt } from './sim/course-query.js';
import { FINISH_RUNOUT, STEP } from './sim/constants.js';
import { KIT_PIECES } from './sim/types.js';
import type { BallState } from './sim/types.js';
import { Ui } from './ui/ui.js';
import { earnedDailyBadge, getDailyChallenge, isDailyDay, type DailyChallenge, type DailyHost } from './daily.js';
import { utcDay } from './day.js';
import type { DailyRunView } from './ui/daily-view.js';

declare global {
  interface Window {
    __snowballDailyHost?: DailyHost;
  }
}

function startGame(): void {
  const params = new URLSearchParams(location.search);
  const host = window.__snowballDailyHost;
  if (!host && params.get('blank') === '1') setBlank(true);
  setLanguage(detectLanguage());

  let save = loadSave();

  const sound = createSound();
  sound.setMuted(save.muted);
  sound.setMusic(save.music);
  sound.setMix(save.sfxLevel ?? 1, save.musicLevel ?? 1);

  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const app = document.getElementById('app')!;
  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas);
  } catch (error) {
    console.warn('Snowball Roll could not initialize graphics', error);
    const message = document.createElement('p');
    message.className = 'graphics-error';
    message.setAttribute('role', 'alert');
    message.textContent = t('webglRequired');
    app.appendChild(message);
    return;
  }

  const reducedMotion = save.reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderer.setReducedMotion(reducedMotion);
  renderer.setEffectsLevel(save.effects ?? 'auto');

  function resize(): void {
    renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio);
  }
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);

  // The offline query seed is for repeatable captures. The post always chooses the ranked seed.
  const seedParam = Number(params.get('seed'));
  let challenge = getDailyChallenge(utcDay());
  let runDaily: DailyChallenge | null = host ? challenge : null;
  let hostDay: string | null = null;
  let dailyStatus: 'loadingDaily' | 'dailyUnavailable' | null = host ? 'loadingDaily' : null;
  let recordedInputs: [number, number][] = [];
  let course = generateCourse(runDaily?.seed ?? (Number.isInteger(seedParam) && seedParam > 0 ? seedParam : freshSeed()));
  let run = createRun(course, { gentle: !runDaily && save.gentle });
  renderer.setDaylight(runDaily?.palette ?? 'alpine');
  renderer.setCourse(course, save.meadow);

  const prevBall: BallState = {
    s: 0, x: 0, air: 0, vs: 0, vx: 0, vy: 0, radius: 0.1, volume: 0, airborne: false, grace: 0, slow: 0, quat: [0, 0, 0, 1],
  };

  function copyBall(dst: BallState, src: BallState): void {
    dst.s = src.s; dst.x = src.x; dst.air = src.air; dst.vs = src.vs; dst.vx = src.vx; dst.vy = src.vy;
    dst.radius = src.radius; dst.volume = src.volume; dst.airborne = src.airborne; dst.grace = src.grace; dst.slow = src.slow;
    dst.quat[0] = src.quat[0]; dst.quat[1] = src.quat[1]; dst.quat[2] = src.quat[2]; dst.quat[3] = src.quat[3];
  }

  const speedFactor = host ? 1 : Math.min(8, Math.max(1, Number(params.get('speed') ?? 1) || 1));
  const input = { steer: 0 };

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

  const ui = new Ui(app, save, {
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
    onSettingsChange: (s: Save) => {
      save = s;
      sound.setMuted(save.muted);
      sound.setMusic(save.music);
      sound.setMix(save.sfxLevel ?? 1, save.musicLevel ?? 1);
      const lessMotion = save.reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      renderer.setReducedMotion(lessMotion);
      ui.root.classList.toggle('reduced-motion', lessMotion);
      renderer.setEffectsLevel(save.effects ?? 'auto');
      if (!hasStarted && !runDaily) run.options.gentle = save.gentle;
      writeSave(save);
      ui.updateSave(save);
      ui.updateMute(save.muted);
    },
    onContextRebuild: () => {
      renderer.rebuild();
    },
    onStart: startIfNeeded,
    onAlternateStart: () => {
      if (!hasStarted && !paused) newRun(true, runDaily ? null : currentChallenge());
    },
    onHome: showHome,
    onTap: () => sound.ui('tap'),
  });

  // initial UI state
  ui.showTitle(true);
  ui.showHud(false);
  ui.showPause(false);
  ui.showResults(false, undefined);
  ui.showContextLost(false);
  ui.updateKit(run.kit);
  ui.root.classList.toggle('reduced-motion', reducedMotion);
  updateDailyBrief();

  function updateDailyBrief(): void {
    ui.setDailyBrief(challenge, !!runDaily, save.daily?.[challenge.day]?.heightCm, dailyStreak(save, challenge.day), dailyStatus);
  }

  function currentChallenge(): DailyChallenge {
    if (!hostDay) challenge = getDailyChallenge(utcDay());
    return challenge;
  }

  function newRun(immediate = false, daily = runDaily): void {
    runDaily = daily;
    course = generateCourse(daily?.seed ?? freshSeed());
    run = createRun(course, { gentle: !daily && save.gentle });
    recordedInputs = [];
    copyBall(prevBall, run.ball);
    renderer.setDaylight(daily?.palette ?? 'alpine');
    renderer.setCourse(course, save.meadow);
    accumulator = 0;
    paused = false;
    hasStarted = false;
    resultsShown = false;
    resultsVisible = false;
    runClock = 0;
    sound.setIntensity(0);
    ui.hideToasts();
    ui.showCoach(false);
    ui.updateKit(run.kit);
    ui.setRouteProgress(0);
    ui.showResults(false);
    ui.showPause(false);
    ui.showTitle(true);
    ui.showHud(false);
    updateDailyBrief();
    if (immediate) startIfNeeded();
  }

  function startIfNeeded(): void {
    if (hasStarted || paused || (runDaily && dailyStatus === 'loadingDaily')) return;
    hasStarted = true;
    ui.callbacks.onFirstInput();
    sound.resume();
    sound.ui('start');
    startRun(run);
    ui.showTitle(false);
    ui.showHud(true);
    if (!coachDone) ui.showCoach(true);
  }

  function togglePause(): void {
    if (run.phase === 'done' && resultsVisible) return;
    if (paused) { resume(); return; }
    paused = true;
    accumulator = 0;
    copyBall(prevBall, run.ball);
    sound.pause();
    ui.showPause(true);
  }

  function resume(): void {
    paused = false;
    accumulator = 0;
    sound.resume();
    ui.showPause(false);
  }

  function again(): void {
    if (!hasStarted) { resume(); return; }
    newRun(true);
  }

  function showHome(): void {
    currentChallenge();
    newRun(false, host ? challenge : null);
    ui.start.querySelector<HTMLButtonElement>('.play-btn')?.focus();
  }

  if (host) {
    void host.getDay().then((day) => {
      if (!isDailyDay(day)) throw new Error('Invalid Reddit challenge date');
      hostDay = day;
      challenge = getDailyChallenge(day);
      dailyStatus = null;
      if (!hasStarted && runDaily) {
        // Settings can be open while the post loads. Keep the panel and replace only the scene.
        runDaily = challenge;
        course = generateCourse(challenge.seed);
        run = createRun(course, { gentle: false });
        copyBall(prevBall, run.ball);
        renderer.setDaylight(challenge.palette);
        renderer.setCourse(course, save.meadow);
      }
      updateDailyBrief();
    }).catch(() => {
      dailyStatus = 'dailyUnavailable';
      updateDailyBrief();
    });
  }

  // Input: keyboard
  const keys = new Set<string>();
  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (e.key !== 'Escape' && target?.matches?.('input, select, textarea')) return;
    if (!hasStarted && !paused && target?.closest?.('button') && (e.key === 'Enter' || e.key === ' ')) return;
    const gameKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyP', 'Escape', 'KeyM', 'Space', 'Enter'];
    if (gameKeys.includes(e.code)) e.preventDefault();

    // menu nav via ui
    const handled = ui.handleKey(e);
    if (handled) return;

    if (!hasStarted && !paused && !e.ctrlKey && !e.metaKey && !e.altKey
      && (e.key.length === 1 || e.key.startsWith('Arrow') || e.key === 'Enter')
      && e.code !== 'KeyM' && e.code !== 'KeyP') startIfNeeded();

    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.add('left');
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.add('right');
    if (e.code === 'KeyP' || e.code === 'Escape') {
      // pause toggle only if not results
      if (!resultsVisible && !e.repeat) togglePause();
    }
    if (e.code === 'KeyM' && !e.repeat) {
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
    if (!hasStarted) startIfNeeded();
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
  let gamepadSteer = 0;
  let gamepadPause = false;
  let gamepadAgain = false;

  function pollGamepad(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp) continue;
      // left stick x or dpad
      let sx = gp.axes.length ? (gp.axes[0] ?? 0) : 0;
      if (Math.abs(sx) < 0.2) sx = 0;
      if (gp.buttons[14]?.pressed) sx = -1;
      if (gp.buttons[15]?.pressed) sx = 1;
      const start = !!gp.buttons[9]?.pressed;
      const primary = !!gp.buttons[0]?.pressed;
      if (!hasStarted && !paused && (sx || (primary && !gamepadAgain))) startIfNeeded();
      else if (resultsVisible && primary && !gamepadAgain) again();
      else if (!resultsVisible && start && !gamepadPause) togglePause();
      gamepadSteer = sx;
      gamepadPause = start;
      gamepadAgain = primary;
      return;
    }
    gamepadSteer = 0;
    gamepadPause = false;
    gamepadAgain = false;
  }

  function currentSteer(): number {
    const ks = updateSteerFromKeys();
    if (ks !== 0) return ks;
    const ps = pointerSteer();
    if (ps !== 0) return ps;
    return gamepadSteer;
  }

  function clearSteering(): void {
    keys.clear();
    pointerDown = false;
  }

  window.addEventListener('blur', clearSteering);
  document.addEventListener('visibilitychange', () => {
    sound.setVisible(!document.hidden);
    if (document.hidden) {
      clearSteering();
      if (hasStarted && !paused && run.phase !== 'done') togglePause();
    }
  });

  // Context lost
  renderer.onContextLost(() => {
    if (hasStarted && !paused && run.phase !== 'done') togglePause();
    ui.showContextLost(true);
  });

  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) sound.dispose();
  });

  const debugState = {
    phase: run.phase, s: 0, x: 0, radius: run.ball.radius, sizeStep: run.sizeStep,
    kit: run.kit, bumps: 0, paused: false, resultsVisible: false, tier: renderer.tier,
    daily: null as string | null, seed: course.seed,
  };

  // Main loop
  function frame(now: number): void {
    const dt = (now - lastTime) / 1000;
    lastTime = now;
    pollGamepad();
    accumulator += dt * speedFactor;
    const maxSteps = 5 * speedFactor;
    if (accumulator > maxSteps * STEP) accumulator = maxSteps * STEP;

    let steps = 0;
    while (accumulator >= STEP && steps < maxSteps && !paused && hasStarted && run.phase !== 'done') {
      copyBall(prevBall, run.ball);
      input.steer = currentSteer();
      if (runDaily) {
        const value = Math.round(input.steer * 100);
        input.steer = value / 100;
        const last = recordedInputs.at(-1);
        if (last?.[1] === value) last[0]++;
        else recordedInputs.push([1, value]);
      }
      stepRun(run, input, STEP);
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
      if (popped >= 0) ui.updateKit(run.kit, popped);

      if (run.phase === 'rolling') {
        runClock += STEP;
        if (!coachDone) {
          if (Math.abs(input.steer) > 0.3) coachSteered += STEP;
          if (coachSteered > 0.5 || runClock > 10) {
            coachDone = true;
            ui.showCoach(false);
          } else {
            ui.showCoach(true, input.steer);
          }
        }
      }
    }
    if (hasStarted && run.phase !== 'done') {
      ui.updateSize(run.ball.radius, run.sizeStep);
      ui.setRouteProgress(run.ball.s / (course.length - FINISH_RUNOUT));
    }
    if (paused || !hasStarted || run.phase === 'done') accumulator = 0;
    const alpha = run.phase === 'done' ? 1 : accumulator / STEP;
    renderer.render(run, prevBall, alpha, paused ? 0 : Math.min(dt, 0.1));
    for (const cue of renderer.cues) sound.assembly(cue);
    if (run.phase === 'done') ui.showCoach(false);
    const surface = surfaceAt(course, run.ball.s, run.ball.x);
    sound.setTerrain(run.ball.airborne && run.phase === 'rolling' ? 'air' : surface);
    sound.setRoll(run.ball.vs, run.ball.radius, surface, run.phase === 'rolling' && !run.ball.airborne && !paused);

    // done handling
    if (run.phase === 'done' && renderer.assemblyDone() && !resultsShown) {
      resultsShown = true;
      resultsVisible = true;
      sound.finish();
      const result = resultOf(run);
      const record = { height: result.height, kit: kitToBits(result.kit), hat: result.hatStyle };
      const { save: newSave, newBest } = recordSnowman(save, record);
      let daily: DailyRunView | undefined;
      if (runDaily) {
        const completed = runDaily;
        const { day } = completed;
        const inputs = recordedInputs;
        const heightCm = Math.round(result.height * 100);
        const badge = earnedDailyBadge(completed, heightCm, record.kit);
        save = recordDaily(newSave, day, heightCm, record.kit, badge);
        const rankedHost = hostDay === day ? host : undefined;
        daily = {
          challenge: completed,
          heightCm,
          kitMask: record.kit,
          badge,
          streak: dailyStreak(save, day),
          bestHeightCm: save.daily?.[day]?.heightCm ?? heightCm,
          loadScores: rankedHost ? () => rankedHost.getLeaderboard(day) : undefined,
          postScore: rankedHost ? () => rankedHost.submit(day, inputs) : undefined,
          share: rankedHost ? (text) => rankedHost.share(text) : undefined,
        };
      } else {
        save = newSave;
      }
      writeSave(save);
      if (newBest) {
        sound.ui('best');
        renderer.celebrateBest(run);
      }
      ui.updateSave(save);
      ui.updateMute(save.muted);
      ui.setRouteProgress(1);
      ui.showResults(true, result, newBest, daily);
    }

    if (!host) {
      debugState.phase = run.phase;
      debugState.s = run.ball.s;
      debugState.x = run.ball.x;
      debugState.radius = run.ball.radius;
      debugState.sizeStep = run.sizeStep;
      debugState.kit = run.kit;
      debugState.bumps = run.bumps;
      debugState.paused = paused;
      debugState.resultsVisible = resultsVisible;
      debugState.tier = renderer.tier;
      debugState.daily = runDaily?.day ?? null;
      debugState.seed = course.seed;
    }

    requestAnimationFrame(frame);
  }

  Object.assign(window, { __ready: true }, host ? {} : { __snowball: debugState });
  requestAnimationFrame(frame);
}

startGame();
