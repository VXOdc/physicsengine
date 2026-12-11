// Tiny synthesized impact audio. No samples, no network: a filtered noise
// tick plus a low sine thump, scaled by impact speed and panned by position.
export class ImpactAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.master = null;
    this.noiseBuffer = null;
    this.lastPlay = 0;
  }

  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let seed = 9;
      for (let i = 0; i < len; i++) {
        seed = (seed * 16807) % 2147483647;
        data[i] = (seed / 1073741823.5 - 1) * (1 - i / len);
      }
      this.noiseBuffer = buf;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setEnabled(on) {
    this.enabled = on;
    if (on) this.unlock();
  }

  play(event) {
    if (!this.enabled || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPlay < 0.045) return;
    const speed = Number.isFinite(event.speed) ? Math.min(event.speed, 18) : 0;
    if (speed < 0.9) return;
    this.lastPlay = now;

    const level = Math.min(1, speed / 9);
    const pan = this.ctx.createStereoPanner?.();
    if (pan) {
      pan.pan.value = Math.max(-0.8, Math.min(0.8, event.x / 7));
      pan.connect(this.master);
    }
    const out = pan || this.master;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 620 + level * 1400;
    band.Q.value = 1.1;
    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.16 * level, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    noise.connect(band).connect(noiseGain).connect(out);
    noise.start(now);
    noise.stop(now + 0.11);

    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(115 + level * 40, now);
    thump.frequency.exponentialRampToValueAtTime(58, now + 0.18);
    const thumpGain = this.ctx.createGain();
    thumpGain.gain.setValueAtTime(0.2 * level, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    thump.connect(thumpGain).connect(out);
    thump.start(now);
    thump.stop(now + 0.24);
  }

  dispose() {
    if (this.ctx && this.ctx.state !== 'closed') {
      try {
        this.ctx.close()?.catch?.(() => {});
      } catch {
        // Context already torn down by the browser; nothing left to release.
      }
    }
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
  }
}
