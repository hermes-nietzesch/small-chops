import type { Evening2Event } from '../sim/evening2';
import type { SimState } from '../sim/sim';

/**
 * Optional, muted-safe Web Audio cues (footsteps, chase stomp/broom, snag thud, tear rustle, alert).
 * Completely safe when AudioContext is unavailable, blocked, headless, or muted.
 * All gameplay cues remain 100% legible visually with audio muted.
 */
export class SoundCues {
  muted = false;
  private ctx: AudioContext | null = null;
  private lastStepCount = -1;
  private lastChaseStepCount = -1;

  unlock() {
    if (this.muted || typeof window === 'undefined') return;
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  private beep(freq: number, endFreq: number, dur: number, gainPeak: number, type: OscillatorType = 'sine') {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch {
      // Ignore audio failures
    }
  }

  consume(
    state: { alert: Pick<SimState['alert'], 'mode' | 'chaseWalkDistance'>; worker: Pick<SimState['worker'], 'phase' | 'walkDistance'> },
    events: readonly { type: string; kind?: 'stomp' | 'broom' }[],
  ) {
    // Worker heavy boot footfall during patrol walk or active chase/return
    if (state.alert.mode === 'patrol' && state.worker.phase.kind === 'walk') {
      const stepIdx = Math.floor(state.worker.walkDistance / 3.0);
      if (stepIdx !== this.lastStepCount) {
        this.lastStepCount = stepIdx;
        this.beep(92, 42, 0.14, 0.08, 'triangle');
      }
      this.lastChaseStepCount = -1;
    } else if (state.alert.mode === 'chase' || state.alert.mode === 'return') {
      const stride = state.alert.mode === 'chase' ? 2.25 : 2.75;
      const stepIdx = Math.floor(state.alert.chaseWalkDistance / stride);
      if (stepIdx !== this.lastChaseStepCount) {
        this.lastChaseStepCount = stepIdx;
        const loud = state.alert.mode === 'chase';
        this.beep(loud ? 118 : 92, loud ? 40 : 44, loud ? 0.13 : 0.14, loud ? 0.12 : 0.07, 'triangle');
      }
      this.lastStepCount = -1;
    } else {
      this.lastStepCount = -1;
      this.lastChaseStepCount = -1;
    }

    for (const e of events) {
      if (e.type === 'snag') this.beep(155, 68, 0.12, 0.09, 'triangle');
      else if (e.type === 'pickup') this.beep(260, 340, 0.08, 0.05, 'sine');
      else if (e.type === 'drop') this.beep(200, 130, 0.08, 0.05, 'sine');
      else if (e.type === 'tearComplete') this.beep(420, 180, 0.16, 0.08, 'sawtooth');
      else if (e.type === 'spotted') this.beep(310, 520, 0.22, 0.11, 'sawtooth');
      else if (e.type === 'attackWindup') this.beep(180, e.kind === 'stomp' ? 110 : 340, 0.18, 0.07, 'triangle');
      else if (e.type === 'attackStrike') {
        if (e.kind === 'stomp') this.beep(120, 28, 0.22, 0.16, 'triangle');
        else this.beep(360, 95, 0.18, 0.12, 'sawtooth');
      } else if (e.type === 'caught') {
        this.beep(680, 240, 0.2, 0.11, 'sawtooth');
      } else if (e.type === 'escaped') {
        this.beep(330, 440, 0.22, 0.06, 'sine');
      } else if (e.type === 'delivered') {
        this.beep(392, 523, 0.28, 0.07, 'sine');
      }
    }
  }

  consumeEvening2(state: Parameters<SoundCues['consume']>[0], events: readonly Evening2Event[]) {
    this.consume(state, events);
    for (const e of events) {
      if (e.type === 'discovered') this.beep(290, 380, 0.16, 0.06, 'sine');
      else if (e.type === 'pickupCloth') this.beep(240, 310, 0.08, 0.05, 'sine');
      else if (e.type === 'dropCloth') this.beep(200, 140, 0.08, 0.04, 'sine');
      else if (e.type === 'clothDeployed') this.beep(330, 440, 0.22, 0.08, 'triangle');
      else if (e.type === 'pawTouch') this.beep(440, 520, 0.1, 0.04, 'sine');
      else if (e.type === 'companionLanded') this.beep(370, 494, 0.14, 0.06, 'sine');
      else if (e.type === 'reunionCheckpoint') this.beep(440, 587, 0.22, 0.07, 'sine');
      else if (e.type === 'home') this.beep(392, 523, 0.3, 0.08, 'sine');
    }
  }
}
