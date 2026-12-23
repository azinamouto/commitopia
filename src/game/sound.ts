class SoundController {
  private ctx: AudioContext | null = null;
  private enabled = true;

  setEnabled(value: boolean) {
    this.enabled = value;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, endFreq: number, duration: number, type: OscillatorType, gainVal: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playPlace() {
    this.tone(240, 380, 0.12, 'triangle', 0.12);
    setTimeout(() => this.tone(480, 520, 0.09, 'sine', 0.08), 55);
  }

  playComplete() {
    this.tone(440, 440, 0.1, 'triangle', 0.09);
    setTimeout(() => this.tone(554, 554, 0.1, 'triangle', 0.09), 70);
    setTimeout(() => this.tone(659, 659, 0.18, 'triangle', 0.1), 140);
  }

  playUpgrade() {
    this.tone(330, 440, 0.1, 'triangle', 0.1);
    setTimeout(() => this.tone(523, 659, 0.18, 'triangle', 0.11), 80);
  }

  playSync() {
    this.tone(392, 523, 0.1, 'sine', 0.09);
    setTimeout(() => this.tone(587, 784, 0.16, 'sine', 0.09), 90);
  }

  playError() {
    this.tone(190, 120, 0.15, 'sawtooth', 0.06);
  }

  playDemolish() {
    this.tone(180, 75, 0.16, 'square', 0.05);
  }

  playSelect() {
    this.tone(420, 490, 0.06, 'sine', 0.06);
  }
}

export const soundFx = new SoundController();
