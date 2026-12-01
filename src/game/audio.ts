/** Procedural SFX — unlocked on first gesture. */

export class GameAudio {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  sfx: GainNode | null = null;
  muted = false;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC({ latencyHint: "interactive" });
      this.master = this.ctx.createGain();
      this.sfx = this.ctx.createGain();
      this.sfx.gain.value = 0.45;
      this.sfx.connect(this.master);
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.03);
    }
  }

  private beep(freq: number, dur: number, type: OscillatorType, vol = 0.12, slide = 0) {
    if (!this.ctx || !this.sfx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol = 0.08) {
    if (!this.ctx || !this.sfx || this.muted) return;
    const n = this.ctx.sampleRate * dur;
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 1800;
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    src.start();
  }

  shoot(heavy = false) {
    this.noise(heavy ? 0.08 : 0.04, heavy ? 0.16 : 0.09);
    this.beep(heavy ? 140 : 420, 0.06, "square", 0.08, heavy ? -80 : -220);
  }
  hit() {
    this.beep(880, 0.04, "square", 0.07, -400);
  }
  hurt() {
    this.beep(160, 0.12, "sawtooth", 0.1, -80);
  }
  pickup() {
    this.beep(520, 0.08, "sine", 0.08, 240);
  }
  build() {
    this.beep(180, 0.07, "triangle", 0.09);
    this.noise(0.05, 0.05);
  }
  harvest() {
    this.beep(90, 0.05, "square", 0.06);
  }
  jump() {
    this.beep(240, 0.08, "sine", 0.05, 180);
  }
  win() {
    this.beep(440, 0.18, "sine", 0.1, 220);
    setTimeout(() => this.beep(660, 0.22, "sine", 0.1, 120), 140);
  }
  lose() {
    this.beep(220, 0.3, "triangle", 0.1, -140);
  }
  zone() {
    this.beep(70, 0.2, "sine", 0.04);
  }
}
