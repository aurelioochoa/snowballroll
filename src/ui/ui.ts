import { t, formatHeight } from '../i18n/index.js';
import { KIT_PIECES } from '../sim/types.js';
import type { HatStyle, KitPiece, SizeStep, Stretch } from '../sim/types.js';
import { START_RADIUS, STEP_RADII, MAX_SPEED_RADIUS, snowmanHeight } from '../sim/constants.js';
import { ICONS, HOWTO } from './icons.js';
import type { StringKey } from '../i18n/index.js';
import type { Save } from '../save/save.js';
import type { RunResult } from '../sim/types.js';
import type { DailyChallenge } from '../daily.js';
import { displayDay, goalLabel, renderDailyResults, type DailyRunView } from './daily-view.js';

export interface UiCallbacks {
  onFirstInput: () => void;
  onPauseToggle: () => void;
  onResume: () => void;
  onRestart: () => void;
  onMuteToggle: () => void;
  onSettingsChange: (save: Save) => void;
  onContextRebuild: () => void;
  /** The big start button (any key or a tap anywhere on the start screen also starts). */
  onStart: () => void;
  onAlternateStart: () => void;
  onHome: () => void;
  /** Any button press, for its click sound. */
  onTap: () => void;
}

const STEP_KEYS: readonly StringKey[] = ['step0', 'step1', 'step2', 'step3'];
const KIT_KEYS: Record<KitPiece, StringKey> = {
  carrot: 'kitCarrot', sticks: 'kitSticks', scarf: 'kitScarf', hat: 'kitHat', buttons: 'kitButtons',
};
const HAT_KEYS: Record<HatStyle, StringKey> = {
  bobble: 'hatBobble', tophat: 'hatTophat', flowerpot: 'hatFlowerpot', earmuffs: 'hatEarmuffs',
};
const STRETCH_KEYS: Record<Stretch, StringKey> = {
  wood: 'stretchWood', garden: 'stretchGarden', pond: 'stretchPond', meadow: 'stretchMeadow',
};

export class Ui {
  root: HTMLElement;
  title: HTMLElement;
  start: HTMLElement;
  chevrons: HTMLElement;
  hud: HTMLElement;
  private gaugePips: HTMLElement[] = [];
  private gaugeFill: HTMLElement;
  private gaugeHeight: HTMLElement;
  private gaugeStep = -1;
  private gaugePct = -1;
  private gaugeCm = -1;
  private routeProgress: HTMLProgressElement;
  private dailyDate: HTMLTimeElement;
  private dailyGoal: HTMLElement;
  private dailyStats: HTMLElement;
  private dailyStatus: HTMLElement;
  private playBtn: HTMLButtonElement;
  private alternateBtn: HTMLButtonElement;
  private toastEl: HTMLElement;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private areaEl: HTMLElement;
  private areaTimer: ReturnType<typeof setTimeout> | null = null;
  kitSlots: HTMLElement[] = [];
  pauseBtn: HTMLButtonElement;
  muteBtn: HTMLButtonElement;
  pauseOverlay: HTMLElement;
  resultsOverlay: HTMLElement;
  contextOverlay: HTMLElement;

  callbacks: UiCallbacks;
  private save: Save;
  private settingsOpen = false;
  private pauseMenuEl: HTMLElement;
  private settingsEl: HTMLElement;
  /** The button that opened the settings panel, so Back can hand focus back to it. */
  private settingsOpener: HTMLElement | null = null;
  private resultsCard: HTMLElement;

  constructor(container: HTMLElement, save: Save, callbacks: UiCallbacks) {
    this.save = save;
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.id = 'ui';
    container.appendChild(this.root);

    // Start screen: the name, four pictures that say how to play, how to steer, and a big
    // button. Any key or a tap anywhere on it starts the run, so a kid who cannot read yet
    // just presses something.
    this.start = document.createElement('div');
    this.start.className = 'start-screen';
    this.title = document.createElement('h1');
    this.title.className = 'title-panel';
    this.title.textContent = t('title');
    this.start.appendChild(this.title);

    const howto = document.createElement('div');
    howto.className = 'panel glass howto';
    const grid = document.createElement('div');
    grid.className = 'howto-grid';
    const tiles: [string, StringKey][] = [
      [HOWTO.grow, 'howGrow'], [HOWTO.grab, 'howGrab'], [HOWTO.kit, 'howKit'], [HOWTO.snowman, 'howSnowman'],
    ];
    tiles.forEach(([svg, key], i) => {
      const tile = document.createElement('div');
      tile.className = 'howto-tile';
      tile.style.animationDelay = `${0.08 * i}s`;
      tile.innerHTML = `<div class="howto-pic">${svg}</div>`;
      const cap = document.createElement('div');
      cap.className = 'howto-cap';
      cap.textContent = t(key);
      tile.appendChild(cap);
      grid.appendChild(tile);
    });
    howto.appendChild(grid);

    const steer = document.createElement('div');
    steer.className = 'howto-steer';
    steer.innerHTML = `<span class="steer-pic steer-keys">${HOWTO.keys}</span><span class="steer-pic steer-touch">${HOWTO.touch}</span>`;
    const steerKeys = document.createElement('span');
    steerKeys.className = 'steer-cap steer-keys';
    steerKeys.textContent = t('steerHint');
    const steerTouch = document.createElement('span');
    steerTouch.className = 'steer-cap steer-touch';
    steerTouch.textContent = t('steerHintTouch');
    steer.appendChild(steerKeys);
    steer.appendChild(steerTouch);
    howto.appendChild(steer);

    this.playBtn = this.makeBtn(t('play'), 'btn-primary play-btn', ICONS.play);
    this.playBtn.addEventListener('click', callbacks.onStart);
    this.alternateBtn = this.makeBtn(t('daily'), 'btn-secondary alternate-btn', '');
    this.alternateBtn.addEventListener('click', callbacks.onAlternateStart);
    const startGear = this.makeIconBtn('settings', t('settings'), ICONS.gear);
    startGear.addEventListener('click', () => {
      callbacks.onPauseToggle();
      this.toggleSettings(true, this.pauseMenuEl, settingsBtn);
    });
    const dailyBrief = document.createElement('section');
    dailyBrief.className = 'daily-brief';
    const dailyHeading = document.createElement('div');
    dailyHeading.className = 'daily-brief-heading';
    const dailyTitle = document.createElement('strong');
    dailyTitle.textContent = t('daily');
    this.dailyDate = document.createElement('time');
    dailyHeading.append(dailyTitle, this.dailyDate);
    this.dailyGoal = document.createElement('p');
    this.dailyGoal.className = 'daily-brief-goal';
    this.dailyStats = document.createElement('p');
    this.dailyStats.className = 'daily-brief-stats';
    this.dailyStatus = document.createElement('p');
    this.dailyStatus.className = 'daily-status';
    this.dailyStatus.setAttribute('role', 'status');
    dailyBrief.append(dailyHeading, this.dailyGoal, this.dailyStats, this.dailyStatus);
    howto.prepend(dailyBrief);
    const startActions = document.createElement('div');
    startActions.className = 'start-actions';
    startActions.append(this.playBtn, this.alternateBtn, startGear);
    howto.appendChild(startActions);
    this.start.appendChild(howto);
    this.start.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('button')) return;
      e.preventDefault();
      callbacks.onStart();
    });
    this.root.appendChild(this.start);

    // Steering coach: two big chevrons that stay up after the start until the kid has steered.
    this.chevrons = document.createElement('div');
    this.chevrons.className = 'chevrons title-hidden';
    this.chevrons.setAttribute('aria-hidden', 'true');
    const cl = document.createElement('div');
    cl.className = 'chevron chevron-left';
    cl.innerHTML = ICONS.chevronLeft;
    const cr = document.createElement('div');
    cr.className = 'chevron chevron-right';
    cr.innerHTML = ICONS.chevronRight;
    this.chevrons.appendChild(cl);
    this.chevrons.appendChild(cr);
    this.root.appendChild(this.chevrons);

    // Toasts: a big one for size steps and kit pieces, a small one for a new part of the course.
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast hidden';
    this.toastEl.setAttribute('role', 'status');
    this.root.appendChild(this.toastEl);
    this.areaEl = document.createElement('div');
    this.areaEl.className = 'area-toast hidden';
    this.root.appendChild(this.areaEl);

    // HUD
    this.hud = document.createElement('div');
    this.hud.className = 'hud hidden';
    this.pauseBtn = this.makeIconBtn('pause', t('pause'), ICONS.pause);
    this.pauseBtn.addEventListener('click', () => callbacks.onPauseToggle());
    const kitWrap = document.createElement('div');
    kitWrap.className = 'kit-strip';
    for (let i = 0; i < KIT_PIECES.length; i++) {
      const slot = document.createElement('div');
      slot.className = 'kit-slot';
      slot.innerHTML = this.kitIcon(KIT_PIECES[i]!);
      this.kitSlots.push(slot);
      kitWrap.appendChild(slot);
    }
    this.muteBtn = this.makeIconBtn('mute', t('mute'), ICONS.mute);
    this.muteBtn.addEventListener('click', () => callbacks.onMuteToggle());
    // Size gauge under the kit strip: four balls for the four size steps, a bar to the next
    // one, and the height the snowman would be right now.
    const middle = document.createElement('div');
    middle.className = 'hud-middle';
    middle.appendChild(kitWrap);
    const gauge = document.createElement('div');
    gauge.className = 'gauge';
    const pips = document.createElement('div');
    pips.className = 'gauge-pips';
    for (let i = 0; i < 4; i++) {
      const pip = document.createElement('span');
      pip.className = 'gauge-pip';
      const d = 10 + i * 5;
      pip.style.width = `${d}px`;
      pip.style.height = `${d}px`;
      this.gaugePips.push(pip);
      pips.appendChild(pip);
    }
    const bar = document.createElement('div');
    bar.className = 'gauge-bar';
    this.gaugeFill = document.createElement('div');
    this.gaugeFill.className = 'gauge-fill';
    bar.appendChild(this.gaugeFill);
    this.gaugeHeight = document.createElement('span');
    this.gaugeHeight.className = 'gauge-height';
    gauge.appendChild(pips);
    gauge.appendChild(bar);
    gauge.appendChild(this.gaugeHeight);
    middle.appendChild(gauge);
    this.routeProgress = document.createElement('progress');
    this.routeProgress.className = 'route-progress';
    this.routeProgress.max = 100;
    this.routeProgress.value = 0;
    this.routeProgress.setAttribute('aria-label', t('routeProgress'));
    middle.appendChild(this.routeProgress);
    this.hud.appendChild(this.pauseBtn);
    this.hud.appendChild(middle);
    this.hud.appendChild(this.muteBtn);
    this.root.appendChild(this.hud);

    // Pause overlay
    this.pauseOverlay = document.createElement('div');
    this.pauseOverlay.className = 'overlay hidden';
    const pauseCard = document.createElement('div');
    pauseCard.className = 'panel glass panel-card';
    const pauseTitle = document.createElement('h2');
    pauseTitle.textContent = t('paused');
    pauseCard.appendChild(pauseTitle);
    const resumeBtn = this.makeBtn(t('resume'), 'btn-primary', ICONS.play);
    resumeBtn.addEventListener('click', () => callbacks.onResume());
    const restartBtn = this.makeBtn(t('restart'), 'btn-secondary', ICONS.again);
    restartBtn.addEventListener('click', () => callbacks.onRestart());
    const settingsBtn = this.makeBtn(t('settings'), 'btn-secondary', ICONS.gear);
    settingsBtn.addEventListener('click', () => this.toggleSettings(undefined, pauseCard, settingsBtn));
    pauseCard.appendChild(resumeBtn);
    pauseCard.appendChild(restartBtn);
    pauseCard.appendChild(settingsBtn);

    this.settingsEl = document.createElement('div');
    this.settingsEl.className = 'hidden';
    this.buildSettings(this.settingsEl);
    pauseCard.appendChild(this.settingsEl);

    const backBtn = this.makeBtn(t('back'), 'btn-secondary', ICONS.back);
    backBtn.addEventListener('click', () => this.toggleSettings(false));
    this.settingsEl.appendChild(backBtn);

    this.pauseOverlay.appendChild(pauseCard);
    this.root.appendChild(this.pauseOverlay);
    this.pauseMenuEl = pauseCard;

    // Results overlay
    this.resultsOverlay = document.createElement('div');
    this.resultsOverlay.className = 'overlay results-overlay hidden';
    this.resultsCard = document.createElement('div');
    this.resultsCard.className = 'panel glass panel-card';
    this.resultsOverlay.appendChild(this.resultsCard);
    this.root.appendChild(this.resultsOverlay);

    // Context lost
    this.contextOverlay = document.createElement('div');
    this.contextOverlay.className = 'overlay hidden';
    const ctxCard = document.createElement('div');
    ctxCard.className = 'panel glass panel-card';
    const ctxBtn = this.makeBtn(t('contextLost'), 'btn-primary', ICONS.rebuild);
    ctxBtn.addEventListener('click', () => {
      callbacks.onContextRebuild();
      this.showContextLost(false);
    });
    ctxCard.appendChild(ctxBtn);
    this.contextOverlay.appendChild(ctxCard);
    this.root.appendChild(this.contextOverlay);

    this.updateMute(save.muted);
    this.applySettingsToDom(save);
    // Every button clicks (captured first, so it also covers buttons built later).
    this.root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('button')) callbacks.onTap();
    }, true);
  }

  private makeIconBtn(kind: string, label: string, svg: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'icon-btn';
    b.setAttribute('aria-label', label);
    b.dataset.kind = kind;
    b.innerHTML = svg;
    return b;
  }

  private makeBtn(label: string, cls: string, svg: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = cls;
    b.innerHTML = `${svg}<span>${label}</span>`;
    return b;
  }

  private kitIcon(piece: string): string {
    switch (piece) {
      case 'carrot': return ICONS.carrot;
      case 'sticks': return ICONS.sticks;
      case 'scarf': return ICONS.scarf;
      case 'hat': return ICONS.hat;
      case 'buttons': return ICONS.buttons;
      default: return '';
    }
  }

  showTitle(on: boolean): void {
    this.start.classList.toggle('title-hidden', !on);
  }

  setDailyBrief(challenge: DailyChallenge, primaryDaily: boolean, bestHeightCm: number | undefined, streak: number, status: 'loadingDaily' | 'dailyUnavailable' | null): void {
    this.start.classList.toggle('daily-primary', primaryDaily);
    this.dailyDate.dateTime = challenge.day;
    this.dailyDate.textContent = displayDay(challenge.day);
    this.dailyGoal.textContent = goalLabel(challenge);
    this.dailyStats.textContent = bestHeightCm === undefined ? '' : [
      t('dailyBest', { height: formatHeight(bestHeightCm / 100, 2) }),
      streak > 0 ? t('dailyStreak', { count: streak }) : '',
    ].filter(Boolean).join(' · ');
    this.dailyStatus.textContent = status ? t(status) : '';
    this.playBtn.querySelector('span')!.textContent = t(primaryDaily ? 'daily' : 'play');
    this.alternateBtn.querySelector('span')!.textContent = t(primaryDaily ? 'freeRoll' : 'daily');
    this.playBtn.disabled = status === 'loadingDaily';
  }

  setRouteProgress(ratio: number): void {
    const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
    if (this.routeProgress.value !== percent) this.routeProgress.value = percent;
  }

  /** The steering coach; `dir` lights the chevron the kid is steering towards. */
  showCoach(on: boolean, dir = 0): void {
    this.chevrons.classList.toggle('title-hidden', !on);
    this.chevrons.classList.toggle('steer-l', dir < 0);
    this.chevrons.classList.toggle('steer-r', dir > 0);
  }

  /** Size gauge: touches the DOM only when something visible changes. */
  updateSize(radius: number, step: number): void {
    const lo = step === 0 ? START_RADIUS : STEP_RADII[step - 1]!;
    const hi = step < 3 ? STEP_RADII[step]! : MAX_SPEED_RADIUS;
    const pct = Math.round(Math.max(0, Math.min(1, (radius - lo) / (hi - lo))) * 100);
    if (step !== this.gaugeStep) {
      this.gaugePips.forEach((pip, i) => {
        pip.classList.toggle('done', i < step);
        pip.classList.toggle('now', i === step);
      });
      this.gaugeStep = step;
    }
    if (pct !== this.gaugePct) {
      this.gaugeFill.style.transform = `scaleX(${pct / 100})`;
      this.gaugePct = pct;
    }
    const cm = Math.round(snowmanHeight(radius) * 10);
    if (cm !== this.gaugeCm) {
      this.gaugeHeight.textContent = formatHeight(cm / 10);
      this.gaugeCm = cm;
    }
  }

  /** A pop-up in the middle of the screen: a new size step or a kit piece found. */
  toast(kind: 'step' | 'kit', step: SizeStep | 0, piece?: KitPiece, hat?: HatStyle): void {
    const el = this.toastEl;
    let icon: string;
    let text: string;
    if (kind === 'step') {
      icon = HOWTO.ball;
      text = t(STEP_KEYS[step]!);
    } else {
      icon = this.kitIcon(piece!);
      text = piece === 'hat' && hat ? t(HAT_KEYS[hat]) : t(KIT_KEYS[piece!]);
    }
    el.className = `toast toast-${kind}`;
    el.innerHTML = `<span class="toast-icon">${icon}</span>`;
    const label = document.createElement('span');
    label.textContent = text;
    el.appendChild(label);
    if (kind === 'step') {
      const sz = document.createElement('span');
      sz.className = 'toast-icon toast-star';
      sz.innerHTML = HOWTO.star;
      el.appendChild(sz);
    }
    void el.offsetWidth; // restart the pop animation
    el.classList.add('show');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), 1700);
  }

  /** The name of the part of the course the ball just rolled into. */
  area(stretch: Stretch): void {
    const el = this.areaEl;
    el.className = 'area-toast';
    el.innerHTML = `<span class="toast-icon">${HOWTO.flake}</span>`;
    const label = document.createElement('span');
    label.textContent = t(STRETCH_KEYS[stretch]);
    el.appendChild(label);
    void el.offsetWidth;
    el.classList.add('show');
    if (this.areaTimer) clearTimeout(this.areaTimer);
    this.areaTimer = setTimeout(() => el.classList.add('hidden'), 2200);
  }

  hideToasts(): void {
    this.toastEl.classList.add('hidden');
    this.areaEl.classList.add('hidden');
  }

  showHud(on: boolean): void {
    this.hud.classList.toggle('hidden', !on);
  }

  showPause(on: boolean): void {
    this.pauseOverlay.classList.toggle('hidden', !on);
    // The kit strip and gauge would show through the glass card, right under its title.
    this.hud.classList.toggle('under-menu', on);
    if (on) {
      this.settingsOpen = false;
      this.settingsEl.classList.add('hidden');
      this.pauseMenuEl.appendChild(this.settingsEl);
      // focus resume
      const btn = this.pauseMenuEl.querySelector('button') as HTMLButtonElement | null;
      btn?.focus();
    }
  }

  showResults(on: boolean, result?: RunResult, newBest?: boolean, daily?: DailyRunView): void {
    this.resultsOverlay.classList.toggle('hidden', !on);
    if (on) {
      this.settingsOpen = false;
      this.settingsEl.classList.add('hidden');
    }
    if (on && result) this.renderResults(result, !!newBest, daily);
  }

  showContextLost(on: boolean): void {
    this.contextOverlay.classList.toggle('hidden', !on);
  }

  updateMute(muted: boolean): void {
    this.muteBtn.setAttribute('aria-label', muted ? t('unmute') : t('mute'));
    this.muteBtn.innerHTML = muted ? ICONS.mute : ICONS.unmute;
  }

  updateKit(kit: Record<string, boolean>, poppedIndex?: number): void {
    for (let i = 0; i < KIT_PIECES.length; i++) {
      const piece = KIT_PIECES[i]!;
      const slot = this.kitSlots[i]!;
      const filled = !!kit[piece];
      slot.classList.toggle('filled', filled);
      if (filled && poppedIndex === i) {
        slot.classList.remove('pop');
        void slot.offsetWidth;
        slot.classList.add('pop');
      }
    }
  }

  private buildSettings(container: HTMLElement): void {
    container.innerHTML = '';
    let n = 0;
    const mkToggle = (label: string, value: boolean, onChange: (v: boolean) => void) => {
      const row = document.createElement('div');
      row.className = 'toggle-row';
      const lab = document.createElement('span');
      lab.textContent = label;
      lab.id = `setting-${n++}`;
      // A switch named by its row's label, so a screen reader says "Gentle mode, switch, off"
      // rather than a bare "Off".
      const btn = document.createElement('button');
      btn.className = 'toggle btn-secondary';
      btn.setAttribute('role', 'switch');
      btn.setAttribute('aria-labelledby', lab.id);
      let on = value;
      const show = () => {
        btn.textContent = on ? t('on') : t('off');
        btn.setAttribute('aria-checked', String(on));
      };
      show();
      btn.addEventListener('click', () => {
        on = !on;
        show();
        onChange(on);
      });
      row.appendChild(lab);
      row.appendChild(btn);
      container.appendChild(row);
    };
    mkToggle(t('sound'), !this.save.muted, (v) => {
      // onSettingsChange applies the mute; calling onMuteToggle too would flip it straight back.
      this.save.muted = !v;
      this.callbacks.onSettingsChange(this.save);
    });
    mkToggle(t('music'), this.save.music, (v) => {
      this.save.music = v;
      this.callbacks.onSettingsChange(this.save);
    });
    mkToggle(t('reducedMotion'), this.save.reducedMotion === true, (v) => {
      this.save.reducedMotion = v;
      this.callbacks.onSettingsChange(this.save);
    });
    mkToggle(t('gentle'), this.save.gentle, (v) => {
      this.save.gentle = v;
      this.callbacks.onSettingsChange(this.save);
    });
    const rule = document.createElement('p');
    rule.className = 'setting-note';
    rule.textContent = t('dailyRule');
    container.appendChild(rule);

    const addLevel = (label: StringKey, key: 'sfxLevel' | 'musicLevel') => {
      const row = document.createElement('label');
      row.className = 'setting-control';
      const name = document.createElement('span');
      name.textContent = t(label);
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '100';
      slider.value = String((this.save[key] ?? 1) * 100);
      slider.addEventListener('input', () => {
        this.save[key] = slider.valueAsNumber / 100;
        this.callbacks.onSettingsChange(this.save);
      });
      row.append(name, slider);
      container.appendChild(row);
    };
    addLevel('sfxVolume', 'sfxLevel');
    addLevel('musicVolume', 'musicLevel');

    const effects = document.createElement('label');
    effects.className = 'setting-control';
    const name = document.createElement('span');
    name.textContent = t('fx');
    const select = document.createElement('select');
    for (const [value, label] of [['auto', 'fxAuto'], ['low', 'fxLow'], ['high', 'fxHigh']] as const) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = t(label);
      select.appendChild(option);
    }
    select.value = this.save.effects ?? 'auto';
    select.addEventListener('change', () => {
      const level = select.value;
      if (level !== 'auto' && level !== 'low' && level !== 'high') return;
      this.save.effects = level;
      this.callbacks.onSettingsChange(this.save);
    });
    effects.append(name, select);
    container.appendChild(effects);
  }

  /**
   * Opens or closes the one settings panel inside `host` (the pause card or the results card;
   * it used to live only in the pause card, so the results card's gear opened it out of sight).
   * Focus moves to the first switch on open and back to `opener` on close.
   */
  toggleSettings(force?: boolean, host?: HTMLElement, opener?: HTMLElement): void {
    this.settingsOpen = force ?? !this.settingsOpen;
    if (host && this.settingsEl.parentElement !== host) host.appendChild(this.settingsEl);
    if (opener) this.settingsOpener = opener;
    this.settingsEl.classList.toggle('hidden', !this.settingsOpen);
    if (this.settingsOpen) {
      // rebuild to reflect current save
      this.buildSettings(this.settingsEl);
      // re-add back button
      const backBtn = document.createElement('button');
      backBtn.className = 'btn-secondary';
      backBtn.innerHTML = `${ICONS.back}<span>${t('back')}</span>`;
      backBtn.addEventListener('click', () => this.toggleSettings(false));
      this.settingsEl.appendChild(backBtn);
      (this.settingsEl.querySelector('button') as HTMLButtonElement | null)?.focus();
    } else if (this.settingsOpener?.isConnected) {
      this.settingsOpener.focus();
    }
  }

  applySettingsToDom(save: Save): void {
    this.save = save;
  }

  updateSave(save: Save): void {
    this.save = save;
    this.updateMute(save.muted);
  }

  private renderResults(result: RunResult, newBest: boolean, daily?: DailyRunView): void {
    const card = this.resultsCard;
    card.innerHTML = '';
    card.classList.toggle('daily-results-card', !!daily);
    if (daily) {
      const heading = document.createElement('h2');
      heading.className = 'daily-results-title';
      heading.textContent = `${t('daily')} · ${displayDay(daily.challenge.day)}`;
      card.appendChild(heading);
    }
    if (newBest) {
      const flag = document.createElement('div');
      flag.className = 'flag';
      flag.textContent = '🚩';
      card.appendChild(flag);
      const sparkle = document.createElement('div');
      sparkle.className = 'sparkle';
      for (let i = 0; i < 12; i++) {
        const s = document.createElement('span');
        s.style.left = Math.random() * 100 + '%';
        s.style.top = Math.random() * 100 + '%';
        s.style.animationDelay = Math.random() * 0.5 + 's';
        sparkle.appendChild(s);
      }
      card.appendChild(sparkle);
      const nb = document.createElement('div');
      nb.textContent = t('newBest');
      nb.style.textAlign = 'center';
      card.appendChild(nb);
    }
    const heightEl = document.createElement('div');
    heightEl.className = 'results-height';
    heightEl.textContent = formatHeight(result.height, daily ? 2 : 1);
    card.appendChild(heightEl);

    // Scale row (§8): the kid's snowman drawn to scale beside things they know.
    card.appendChild(scaleRow(result.height));

    // kit slots
    const kitRow = document.createElement('div');
    kitRow.style.display = 'flex';
    kitRow.style.justifyContent = 'center';
    kitRow.style.gap = '8px';
    for (let i = 0; i < KIT_PIECES.length; i++) {
      const piece = KIT_PIECES[i]!;
      const slot = document.createElement('div');
      slot.className = 'kit-slot' + (result.kit[piece] ? ' filled' : '');
      slot.innerHTML = this.kitIcon(piece);
      kitRow.appendChild(slot);
    }
    card.appendChild(kitRow);

    const rolledUp = result.pickups - KIT_PIECES.filter((piece) => result.kit[piece]).length;
    if (rolledUp > 0) {
      const pickupCount = document.createElement('p');
      pickupCount.className = 'pickup-count';
      pickupCount.textContent = t('pickupCount', { count: rolledUp });
      card.appendChild(pickupCount);
    }

    // bumps
    const bumps = document.createElement('div');
    bumps.className = 'bumps';
    const count = Math.min(result.bumps, 9);
    for (let i = 0; i < count; i++) {
      const p = document.createElement('span');
      p.innerHTML = ICONS.puff;
      p.style.width = '20px';
      bumps.appendChild(p);
    }
    card.appendChild(bumps);

    const againBtn = this.makeBtn(t('again'), 'btn-primary', ICONS.again);
    againBtn.classList.add('again');
    againBtn.addEventListener('click', () => this.callbacks.onRestart());
    card.appendChild(againBtn);

    if (daily) card.appendChild(renderDailyResults(daily));

    const gearBtn = this.makeIconBtn('settings', t('settings'), ICONS.gear);
    gearBtn.addEventListener('click', () => this.toggleSettings(undefined, card, gearBtn));
    const gearWrap = document.createElement('div');
    gearWrap.className = 'result-footer';
    const backBtn = this.makeBtn(t('back'), 'btn-secondary', ICONS.back);
    backBtn.addEventListener('click', this.callbacks.onHome);
    gearWrap.append(gearBtn, backBtn);
    card.appendChild(gearWrap);

    card.setAttribute('aria-label', t('heightLabel', { height: formatHeight(result.height) }));
    setTimeout(() => againBtn.focus(), 50);
  }

  // keyboard menu nav: call from main on keydown when overlay open
  handleKey(e: KeyboardEvent): boolean {
    const pauseOpen = !this.pauseOverlay.classList.contains('hidden');
    const resultsOpen = !this.resultsOverlay.classList.contains('hidden');
    if (pauseOpen || resultsOpen) {
      if (e.key === 'Escape') {
        if (pauseOpen) { this.callbacks.onResume(); return true; }
        // results: Escape closes the settings panel if it is open, and is ignored otherwise
        if (this.settingsOpen) { this.toggleSettings(false); return true; }
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // move focus
        const overlay = pauseOpen ? this.pauseOverlay : this.resultsOverlay;
        // Only buttons that are rendered: focus() on one inside the closed settings panel does
        // nothing, which left ArrowDown stuck on Settings and never wrapping to Keep rolling.
        const focusable = ([...overlay.querySelectorAll('button')] as HTMLElement[])
          .filter((b) => !b.matches(':disabled') && b.getClientRects().length > 0);
        const idx = focusable.indexOf(document.activeElement as HTMLElement);
        let next = idx;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (idx + 1) % focusable.length;
        else next = (idx - 1 + focusable.length) % focusable.length;
        focusable[next]?.focus();
        e.preventDefault();
        return true;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        const el = document.activeElement as HTMLElement | null;
        if (el && el.tagName === 'BUTTON') { (el as HTMLButtonElement).click(); e.preventDefault(); return true; }
      }
    }
    // results Again shortcuts
    if (resultsOpen && (e.key === 'ArrowUp')) {
      // already handled by arrow nav; but spec says Up = Again
    }
    return false;
  }
}
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

/**
 * The snowman to scale beside a mailbox (1.2 m), a front door (2.1 m), a house (6 m) and a
 * tall pine (10 m), with a dashed line at its height. Wordless: shapes a kid already knows.
 */
function scaleRow(height: number): HTMLElement {
  const W = 320;
  const ground = 104;
  const top = 10;
  const maxH = Math.max(10, height * 1.08);
  const k = (ground - top) / maxH;
  const svg = svgEl('svg', { class: 'scale-svg', viewBox: `0 0 ${W} 112`, 'aria-hidden': 'true' });
  const ink = 'rgba(11,61,102,0.38)';
  svg.appendChild(svgEl('line', { x1: 4, x2: W - 4, y1: ground, y2: ground, stroke: 'rgba(11,61,102,0.35)', 'stroke-width': 1.5 }));

  // Mailbox: a post and a round-topped box.
  const mb = 1.2 * k;
  svg.appendChild(svgEl('rect', { x: 98, y: ground - mb, width: 3, height: mb, fill: ink }));
  svg.appendChild(svgEl('path', { d: `M92 ${ground - mb * 0.72} v${-mb * 0.2} a7 6 0 0 1 15 0 v${mb * 0.2} z`, fill: ink }));
  // Door: a frame with a knob.
  const dh = 2.1 * k;
  svg.appendChild(svgEl('rect', { x: 128, y: ground - dh, width: dh * 0.45, height: dh, rx: 1.5, fill: ink }));
  svg.appendChild(svgEl('circle', { cx: 128 + dh * 0.36, cy: ground - dh * 0.48, r: 1.2, fill: 'rgba(255,255,255,0.8)' }));
  // House: walls, a roof and a window.
  const hh = 6 * k;
  const hw = hh * 0.9;
  const hx = 168;
  svg.appendChild(svgEl('path', { d: `M${hx} ${ground} v${-hh * 0.58} l${hw / 2} ${-hh * 0.42} l${hw / 2} ${hh * 0.42} v${hh * 0.58} z`, fill: ink }));
  svg.appendChild(svgEl('rect', { x: hx + hw * 0.2, y: ground - hh * 0.5, width: hw * 0.2, height: hh * 0.18, fill: 'rgba(255,255,255,0.7)' }));
  // Tall pine: three tiers and a trunk.
  const ph = 10 * k;
  const px = 280;
  svg.appendChild(svgEl('rect', { x: px - 1.5, y: ground - ph * 0.12, width: 3, height: ph * 0.12, fill: ink }));
  for (let i = 0; i < 3; i++) {
    const base = ground - ph * (0.1 + i * 0.27);
    const half = ph * (0.2 - i * 0.045);
    svg.appendChild(svgEl('path', { d: `M${px - half} ${base} L${px} ${base - ph * 0.36} L${px + half} ${base} z`, fill: ink }));
  }

  // The kid's snowman, three balls to the same scale, with a dashed line at its height.
  const r = height / (2 * (1 + 0.72 + 0.5));
  const sx = 40;
  const lineY = ground - height * k;
  svg.appendChild(svgEl('line', { x1: 8, x2: W - 8, y1: lineY, y2: lineY, stroke: '#2a6bff', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
  let y = ground;
  for (const ratio of [1, 0.72, 0.5]) {
    const rr = r * ratio * k;
    svg.appendChild(svgEl('circle', { cx: sx, cy: y - rr, r: rr, fill: '#ffffff', stroke: '#7aa7d6', 'stroke-width': 1.2 }));
    y -= rr * 2 * 0.96;
  }
  const wrap = document.createElement('div');
  wrap.className = 'scale-row';
  wrap.appendChild(svg);
  return wrap;
}
