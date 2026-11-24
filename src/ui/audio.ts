import type { SimEvent, SimState } from '../sim/sim';

/**
 * Optional, muted-safe Web Audio cues (footsteps, snag thud, tear rustle, alert).
 * Completely safe when AudioContext is unavailable, blocked, headless, or muted.
 * All gameplay cues remain 100% legible visually with audio muted.
 */
export class SoundCues {
  muted = false;
  private ctx: AudioContext | null = null;
  private lastStepCount = 0;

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

  consume(state: SimState, events: readonly SimEvent[]) {
    // Worker heavy boot footfall during walk
    if (state.worker.phase.kind === 'walk') {
      const stepIdx = Math.floor(state.worker.walkDistance / 3.0);
      if (stepIdx !== this.lastStepCount) {
        this.lastStepCount = stepIdx;
        this.beep(92, 42, 0.14, 0.08, 'triangle');
      }
    } else {
      this.lastStepCount = -1;
    }

    for (const e of events) {
      if (e.type === 'snag') this.beep(155, 68, 0.12, 0.09, 'triangle');
      else if (e.type === 'pickup') this.beep(260, 340, 0.08, 0.05, 'sine');
      else if (e.type === 'drop') this.beep(200, 130, 0.08, 0.05, 'sine');
      else if (e.type === 'tearComplete') this.beep(420, 180, 0.16, 0.08, 'sawtooth');
      else if (e.type === 'detected') this.beep(220, 110, 0.25, 0.1, 'sawtooth');
      else if (e.type === 'delivered') this.beep(392, 523, 0.28, 0.07, 'sine');
    }
  }
}
