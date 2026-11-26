import { Renderer } from './renderer.js';
import type { RunState } from '../sim/types.js';
import type { RunEvent } from '../sim/types.js';
import { makeDemoCourse, makeDemoMeadow, runStateAt, snowmanRunState, makeGalleryCourse } from './demo-course.js';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);
const tParam = params.get('t');
const view = params.get('view');

const course = makeDemoCourse();
const meadow = makeDemoMeadow();
const renderer = new Renderer(canvas);
const light = params.get('light');
const effects = params.get('effects');
if (light === 'alpine' || light === 'rose' || light === 'moon') renderer.setDaylight(light);
if (effects === 'low' || effects === 'high') renderer.setEffectsLevel(effects);
renderer.setReducedMotion(params.get('reduced') === '1');

function resize(): void {
  renderer.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);
}
resize();
window.addEventListener('resize', resize);

if (view === 'gallery') {
  renderer.renderGallery(makeGalleryCourse());
} else if (view === 'snowman') {
  // setCourse resets the assembly, so skip it afterwards.
  renderer.setCourse(course, meadow);
  renderer.skipAssembly();
} else {
  renderer.setCourse(course, meadow);
}

let lastScheduled = -1;
let lastNow = performance.now();
const startTime = performance.now();

function frame(): void {
  const now = performance.now();
  const dt = Math.min((now - lastNow) / 1000, 0.1);
  lastNow = now;
  const t = tParam != null ? Math.min(Number(tParam), 100) : (now - startTime) / 1000;
  const frozen = tParam != null;

  const scheduled = Math.floor(t / 0.5);
  let run: RunState;
  let events: RunEvent[] = [];
  if (view === 'snowman') {
    run = snowmanRunState(course, meadow);
  } else {
    const out = runStateAt(course, t, lastScheduled);
    run = out.run;
    events = out.events;
    lastScheduled = scheduled;
  }

  renderer.handle(events, run);
  renderer.render(run, run.ball, 0, dt);
  (window as any).__stats = renderer.stats();
  if ((window as any).__ready !== true) (window as any).__ready = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
