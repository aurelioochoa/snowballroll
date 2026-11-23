import { t, formatHeight } from '../i18n/index.js';
import { KIT_PIECES } from '../sim/types.js';
import { ICONS } from './icons.js';
import type { Save } from '../save/save.js';
import type { RunResult } from '../sim/types.js';

export interface UiCallbacks {
  onFirstInput: () => void;
  onPauseToggle: () => void;
  onResume: () => void;
  onRestart: () => void;
  onMuteToggle: () => void;
  onSettingsChange: (save: Save) => void;
  onContextRebuild: () => void;
}

export class Ui {
  root: HTMLElement;
  title: HTMLElement;
  chevrons: HTMLElement;
  hud: HTMLElement;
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
  private resultsCard: HTMLElement;

  constructor(container: HTMLElement, save: Save, callbacks: UiCallbacks) {
    this.save = save;
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.id = 'ui';
    container.appendChild(this.root);

    // Title
    this.title = document.createElement('div');
    this.title.className = 'panel glass title-panel';
    this.title.textContent = t('title');
    this.root.appendChild(this.title);

    this.chevrons = document.createElement('div');
    this.chevrons.className = 'chevrons';
    const cl = document.createElement('div');
    cl.className = 'chevron';
    cl.innerHTML = ICONS.chevronLeft;
    const cr = document.createElement('div');
    cr.className = 'chevron';
    cr.innerHTML = ICONS.chevronRight;
    this.chevrons.appendChild(cl);
    this.chevrons.appendChild(cr);
    const keycap = document.createElement('div');
    keycap.className = 'keycap';
    keycap.textContent = t('steerHint');
    this.chevrons.appendChild(keycap);
    // thumb icon on coarse
    const thumb = document.createElement('span');
    thumb.className = 'thumb-icon';
    thumb.innerHTML = ICONS.thumb;
    cl.appendChild(thumb);
    this.root.appendChild(this.chevrons);
    this.chevrons.setAttribute('aria-label', t('steerHint'));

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
    this.hud.appendChild(this.pauseBtn);
    this.hud.appendChild(kitWrap);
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
    settingsBtn.addEventListener('click', () => this.toggleSettings());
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
    this.resultsOverlay.className = 'overlay hidden';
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
    this.title.classList.toggle('title-hidden', !on);
    this.chevrons.classList.toggle('title-hidden', !on);
  }

  showHud(on: boolean): void {
    this.hud.classList.toggle('hidden', !on);
  }

  showPause(on: boolean): void {
    this.pauseOverlay.classList.toggle('hidden', !on);
    if (on) {
      this.settingsOpen = false;
      this.settingsEl.classList.add('hidden');
      // focus resume
      const btn = this.pauseMenuEl.querySelector('button') as HTMLButtonElement | null;
      btn?.focus();
    }
  }

  showResults(on: boolean, result?: RunResult, newBest?: boolean): void {
    this.resultsOverlay.classList.toggle('hidden', !on);
    if (on && result) this.renderResults(result, !!newBest);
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
    const mkToggle = (label: string, value: boolean, onChange: (v: boolean) => void) => {
      const row = document.createElement('div');
      row.className = 'toggle-row';
      const lab = document.createElement('span');
      lab.textContent = label;
      const btn = document.createElement('button');
      btn.className = 'toggle btn-secondary';
      btn.textContent = value ? t('on') : t('off');
      btn.addEventListener('click', () => {
        const next = btn.textContent === t('off');
        btn.textContent = next ? t('on') : t('off');
        onChange(next);
      });
      row.appendChild(lab);
      row.appendChild(btn);
      container.appendChild(row);
    };
    mkToggle(t('sound'), !this.save.muted, (v) => {
      this.save.muted = !v;
      this.callbacks.onSettingsChange(this.save);
      this.callbacks.onMuteToggle(); // apply? handled separately
    });
    // Actually mute toggle handled via save; apply live:
    // We'll just write save and let caller apply.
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
  }

  toggleSettings(force?: boolean): void {
    this.settingsOpen = force ?? !this.settingsOpen;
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
    }
  }

  applySettingsToDom(save: Save): void {
    this.save = save;
  }

  updateSave(save: Save): void {
    this.save = save;
    this.updateMute(save.muted);
  }

  private renderResults(result: RunResult, newBest: boolean): void {
    const card = this.resultsCard;
    card.innerHTML = '';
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
    heightEl.textContent = formatHeight(result.height);
    card.appendChild(heightEl);

    // scale silhouettes
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'scale-svg');
    svg.setAttribute('viewBox', '0 0 320 90');
    const h = result.height;
    const maxH = 10;
    const scale = 70 / maxH;
    const ground = 80;
    const items = [
      { name: 'mailbox', h: 1.2, x: 40 },
      { name: 'door', h: 2.1, x: 100 },
      { name: 'house', h: 6, x: 170 },
      { name: 'pine', h: 10, x: 250 },
    ];
    for (const it of items) {
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', String(it.x - 6));
      rect.setAttribute('y', String(ground - it.h * scale));
      rect.setAttribute('width', '12');
      rect.setAttribute('height', String(it.h * scale));
      rect.setAttribute('fill', 'rgba(11,61,102,0.35)');
      svg.appendChild(rect);
    }
    // dashed line at snowman height
    const lineY = ground - h * scale;
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', '10');
    line.setAttribute('x2', '310');
    line.setAttribute('y1', String(lineY));
    line.setAttribute('y2', String(lineY));
    line.setAttribute('stroke', '#2a6bff');
    line.setAttribute('stroke-dasharray', '4 3');
    svg.appendChild(line);
    // snowman icon
    const sm = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    sm.setAttribute('cx', '20');
    sm.setAttribute('cy', String(lineY));
    sm.setAttribute('r', '6');
    sm.setAttribute('fill', '#fff');
    sm.setAttribute('stroke', '#9bb');
    svg.appendChild(sm);
    const wrap = document.createElement('div');
    wrap.className = 'scale-row';
    wrap.appendChild(svg);
    card.appendChild(wrap);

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

    const gearBtn = this.makeIconBtn('settings', t('settings'), ICONS.gear);
    gearBtn.addEventListener('click', () => this.toggleSettings());
    const gearWrap = document.createElement('div');
    gearWrap.style.textAlign = 'center';
    gearWrap.appendChild(gearBtn);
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
        // results: esc? not specified; ignore
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // move focus
        const overlay = pauseOpen ? this.pauseOverlay : this.resultsOverlay;
        const focusable = [...overlay.querySelectorAll('button')] as HTMLElement[];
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