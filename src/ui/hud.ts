import { SPRINT, TEAR } from '../config';
import { wrapAngle } from '../sim/geometry';
import { type Portion, type PromptId, type SimEvent, type SimState, prompts } from '../sim/sim';

export type HudCallbacks = {
  onStartOrResume(): void;
  onReplay(): void;
  onToggleMute(): boolean;
};

const PROMPT_LABELS: Record<PromptId, string> = {
  pickup: '[E] Pick up',
  drop: '[E] Drop',
  tear: '[Hold R] Tear',
};

export class Hud {
  private readonly root: HTMLDivElement;
  private readonly vignetteEl: HTMLDivElement;
  private readonly objectiveEl: HTMLDivElement;
  private readonly dragHintEl: HTMLDivElement;
  private readonly alertBanner: HTMLDivElement;
  private readonly alertTextEl: HTMLDivElement;
  private readonly searchBarWrap: HTMLDivElement;
  private readonly searchBarFill: HTMLDivElement;
  private readonly promptsEl: HTMLDivElement;
  private readonly tearBarWrap: HTMLDivElement;
  private readonly tearBarFill: HTMLDivElement;
  private readonly staminaWrap: HTMLDivElement;
  private readonly staminaFill: HTMLDivElement;
  private readonly suspicionWrap: HTMLDivElement;
  private readonly suspicionArc: HTMLDivElement;
  private readonly suspicionFill: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly startOverlay: HTMLDivElement;
  private readonly pauseOverlay: HTMLDivElement;
  private readonly endOverlay: HTMLDivElement;
  private readonly endTitleEl: HTMLDivElement;
  private readonly endSubEl: HTMLDivElement;
  private readonly muteBtn: HTMLButtonElement;

  private toastTimer = 0;

  constructor(parent: HTMLElement, callbacks: HudCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'hud-root';

    // Screen-edge chase / search tension vignette (muted-safe)
    this.vignetteEl = document.createElement('div');
    this.vignetteEl.className = 'alert-vignette';
    this.vignetteEl.hidden = true;
    this.root.appendChild(this.vignetteEl);

    // Top-left minimal objective & optional drag-look hint
    this.objectiveEl = document.createElement('div');
    this.objectiveEl.className = 'hud-objective';
    this.objectiveEl.textContent = 'Bring food home.';
    this.root.appendChild(this.objectiveEl);

    this.dragHintEl = document.createElement('div');
    this.dragHintEl.className = 'hud-drag-hint';
    this.dragHintEl.textContent = 'Click & drag to look · Esc to pause';
    this.dragHintEl.hidden = true;
    this.root.appendChild(this.dragHintEl);

    // Top-center live chase / search banner
    this.alertBanner = document.createElement('div');
    this.alertBanner.className = 'alert-banner';
    this.alertBanner.hidden = true;
    this.alertTextEl = document.createElement('div');
    this.alertTextEl.className = 'alert-banner-text';
    this.searchBarWrap = document.createElement('div');
    this.searchBarWrap.className = 'search-bar';
    this.searchBarWrap.hidden = true;
    this.searchBarFill = document.createElement('div');
    this.searchBarFill.className = 'search-bar-fill';
    this.searchBarWrap.appendChild(this.searchBarFill);
    this.alertBanner.append(this.alertTextEl, this.searchBarWrap);
    this.root.appendChild(this.alertBanner);

    // Bottom-right mute button (always muted-safe)
    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.className = 'hud-mute';
    this.muteBtn.textContent = 'Sound: On [M]';
    this.muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const muted = callbacks.onToggleMute();
      this.setMutedLabel(muted);
    });
    this.root.appendChild(this.muteBtn);

    // Directional suspicion / pursuit indicator centered around screen center
    this.suspicionWrap = document.createElement('div');
    this.suspicionWrap.className = 'suspicion-wrap';
    this.suspicionWrap.hidden = true;
    this.suspicionArc = document.createElement('div');
    this.suspicionArc.className = 'suspicion-arrow';
    this.suspicionFill = document.createElement('div');
    this.suspicionFill.className = 'suspicion-fill';
    this.suspicionArc.appendChild(this.suspicionFill);
    this.suspicionWrap.appendChild(this.suspicionArc);
    this.root.appendChild(this.suspicionWrap);

    // Contextual action prompts + tear progress + subtle stamina bar (bottom-center)
    const bottomCenter = document.createElement('div');
    bottomCenter.className = 'hud-bottom-center';
    this.promptsEl = document.createElement('div');
    this.promptsEl.className = 'hud-prompts';
    bottomCenter.appendChild(this.promptsEl);

    this.tearBarWrap = document.createElement('div');
    this.tearBarWrap.className = 'tear-bar';
    this.tearBarWrap.hidden = true;
    this.tearBarFill = document.createElement('div');
    this.tearBarFill.className = 'tear-bar-fill';
    this.tearBarWrap.appendChild(this.tearBarFill);
    bottomCenter.appendChild(this.tearBarWrap);

    this.staminaWrap = document.createElement('div');
    this.staminaWrap.className = 'stamina-bar';
    this.staminaWrap.hidden = true;
    this.staminaFill = document.createElement('div');
    this.staminaFill.className = 'stamina-bar-fill';
    this.staminaWrap.appendChild(this.staminaFill);
    bottomCenter.appendChild(this.staminaWrap);

    this.root.appendChild(bottomCenter);

    // Brief non-blocking feedback toast
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast';
    this.toastEl.hidden = true;
    this.root.appendChild(this.toastEl);

    // Start overlay
    this.startOverlay = document.createElement('div');
    this.startOverlay.className = 'overlay overlay-modal';
    this.startOverlay.innerHTML = `
      <div class="card">
        <div class="eyebrow">Evening 1 · The Heel of the Loaf</div>
        <h1>Small Chops</h1>
        <p class="lead">Bring food home.</p>
        <div class="controls-grid">
          <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move</span>
          <span><kbd>Shift</kbd> Sprint / Scuttle</span>
          <span><kbd>Mouse</kbd> Look</span>
          <span><kbd>E</kbd> Pick up / Drop</span>
          <span><kbd>Esc</kbd> Pause</span>
          <span><kbd>M</kbd> Mute</span>
        </div>
        <button type="button" class="btn-primary" data-action="start">Click to Play</button>
      </div>
    `;
    this.startOverlay.addEventListener('click', () => callbacks.onStartOrResume());
    this.root.appendChild(this.startOverlay);

    // Pause overlay
    this.pauseOverlay = document.createElement('div');
    this.pauseOverlay.className = 'overlay overlay-modal';
    this.pauseOverlay.hidden = true;
    this.pauseOverlay.innerHTML = `
      <div class="card">
        <h2>Paused</h2>
        <p class="lead">Patrol and suspicion are paused.</p>
        <div class="btn-row">
          <button type="button" class="btn-primary" data-action="resume">Click to Resume</button>
          <button type="button" class="btn-secondary" data-action="replay">Replay</button>
        </div>
      </div>
    `;
    this.pauseOverlay.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.dataset.action === 'replay') {
        e.stopPropagation();
        callbacks.onReplay();
      } else {
        callbacks.onStartOrResume();
      }
    });
    this.root.appendChild(this.pauseOverlay);

    // Delivery ending bar
    this.endOverlay = document.createElement('div');
    this.endOverlay.className = 'overlay overlay-ending';
    this.endOverlay.hidden = true;
    const endCard = document.createElement('div');
    endCard.className = 'end-card';
    this.endTitleEl = document.createElement('div');
    this.endTitleEl.className = 'end-title';
    this.endSubEl = document.createElement('div');
    this.endSubEl.className = 'end-sub';
    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'btn-primary';
    replayBtn.textContent = 'Replay';
    replayBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onReplay();
    });
    endCard.append(this.endTitleEl, this.endSubEl, replayBtn);
    this.endOverlay.appendChild(endCard);
    this.root.appendChild(this.endOverlay);

    parent.appendChild(this.root);
  }

  setMutedLabel(muted: boolean) {
    this.muteBtn.textContent = muted ? 'Sound: Off [M]' : 'Sound: On [M]';
  }

  setDragFallback(active: boolean) {
    this.dragHintEl.hidden = !active;
  }

  showToast(text: string, duration = 2.0, calm = false) {
    this.toastEl.textContent = text;
    this.toastEl.classList.toggle('is-calm', calm);
    this.toastEl.hidden = false;
    this.toastTimer = duration;
  }

  consumeEvents(events: readonly SimEvent[]) {
    for (const e of events) {
      if (e.type === 'caught') {
        this.showToast(e.kind === 'stomp' ? 'Stomped — returned to cover' : 'Swatted — returned to cover', 2.4, false);
      } else if (e.type === 'escaped') {
        this.showToast('Escaped — worker returning', 1.8, true);
      }
    }
  }

  update(state: SimState, started: boolean, cameraYaw: number, dt: number) {
    // Overlays
    this.startOverlay.hidden = started;
    this.pauseOverlay.hidden = !started || !state.paused || state.mode !== 'playing';
    this.endOverlay.hidden = state.mode !== 'delivered';
    this.objectiveEl.hidden = !started || state.mode === 'delivered';

    if (state.mode === 'delivered') {
      const p: Portion = state.deliveredPortion ?? state.food.portion;
      this.endTitleEl.textContent = p === 'heel' ? 'Delivered: Whole Heel' : 'Delivered: Torn Piece';
      this.endSubEl.textContent =
        p === 'heel'
          ? 'The family gathers around the heel together.'
          : 'The waiting rat breaks up the piece and shares it.';
    }

    // Chase / search banner & vignette
    const a = state.alert;
    const chasing = a.mode === 'startle' || a.mode === 'chase' || a.mode === 'windup' || a.mode === 'strike' || a.mode === 'recover';
    const searching = a.mode === 'search';
    const showAlert = started && state.mode === 'playing' && !state.paused && (chasing || searching);

    if (showAlert) {
      this.vignetteEl.hidden = false;
      this.vignetteEl.classList.toggle('is-chase', chasing);
      this.vignetteEl.classList.toggle('is-search', searching);

      this.alertBanner.hidden = false;
      this.alertBanner.classList.toggle('is-chase', chasing);
      this.alertBanner.classList.toggle('is-search', searching);

      if (a.mode === 'windup' || a.mode === 'strike') {
        this.alertTextEl.textContent = a.attackKind === 'stomp' ? 'Incoming stomp — dodge!' : 'Incoming broom — dodge!';
        this.searchBarWrap.hidden = true;
      } else if (chasing) {
        this.alertTextEl.textContent =
          state.food.held && state.food.portion === 'heel'
            ? 'Spotted — drop [E] & sprint [Shift] to cover!'
            : 'Spotted — scuttle to cover! [Shift] Sprint';
        this.searchBarWrap.hidden = true;
      } else {
        this.alertTextEl.textContent = 'Worker searching — stay hidden';
        this.searchBarWrap.hidden = false;
        const pct = Math.max(0, Math.min(100, (a.timer / Math.max(0.01, a.duration)) * 100));
        this.searchBarFill.style.width = `${pct.toFixed(1)}%`;
      }
    } else {
      this.vignetteEl.hidden = true;
      this.alertBanner.hidden = true;
    }

    // Contextual prompts strictly from sim prompts(state)
    const activePrompts = started ? prompts(state) : [];
    if (activePrompts.length === 0) {
      this.promptsEl.innerHTML = '';
    } else {
      const html = activePrompts
        .map((id) => `<span class="prompt-pill${id === 'tear' ? ' prompt-tear' : ''}">${PROMPT_LABELS[id]}</span>`)
        .join('');
      if (this.promptsEl.innerHTML !== html) this.promptsEl.innerHTML = html;
    }

    // Tear progress bar
    if (started && !state.paused && state.tear.progress > 0) {
      this.tearBarWrap.hidden = false;
      const pct = Math.min(100, (state.tear.progress / TEAR.holdDuration) * 100);
      this.tearBarFill.style.width = `${pct.toFixed(1)}%`;
    } else {
      this.tearBarWrap.hidden = true;
      this.tearBarFill.style.width = '0%';
    }

    // Stamina bar (only shown while sprinting or recovering)
    const stamFrac = state.rat.stamina / SPRINT.maxStamina;
    if (started && state.mode === 'playing' && !state.paused && (state.rat.sprinting || stamFrac < 0.99)) {
      this.staminaWrap.hidden = false;
      this.staminaWrap.classList.toggle('is-exhausted', state.rat.exhausted);
      this.staminaFill.style.width = `${Math.max(0, Math.min(100, stamFrac * 100)).toFixed(1)}%`;
    } else {
      this.staminaWrap.hidden = true;
    }

    // Directional suspicion / pursuit indicator pointing toward worker relative to camera yaw
    if (started && state.mode === 'playing' && (state.suspicion > 0.01 || chasing || searching)) {
      this.suspicionWrap.hidden = false;
      this.suspicionArc.classList.toggle('is-chase', chasing);
      const toWorker = Math.atan2(state.worker.pos.z - state.rat.pos.z, state.worker.pos.x - state.rat.pos.x);
      const relDeg = (wrapAngle(toWorker - cameraYaw) * 180) / Math.PI;
      this.suspicionArc.style.transform = `translate(-50%, -50%) rotate(${relDeg.toFixed(1)}deg)`;
      const fillPct = Math.min(100, (chasing ? 1 : state.suspicion) * 100);
      this.suspicionFill.style.height = `${fillPct.toFixed(1)}%`;
      this.suspicionArc.style.setProperty('--sus', (chasing ? 1 : state.suspicion).toFixed(3));
    } else {
      this.suspicionWrap.hidden = true;
    }

    // Toast fade timer
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.hidden = true;
    }
  }
}
