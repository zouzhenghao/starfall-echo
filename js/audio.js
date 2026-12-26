// WebAudio 合成音效与低频氛围音（零外部音频文件）
export class Sound {
  constructor(settings = {}) {
    this.ctx = null;
    this.sfxVol = (settings.sfx ?? 70) / 100;
    this.bgmVol = (settings.bgm ?? 45) / 100;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.lastShoot = 0;
  }
  setSettings(s) {
    if (s.sfx !== undefined) this.sfxVol = s.sfx / 100;
    if (s.bgm !== undefined) this.bgmVol = s.bgm / 100;
  }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC(); } catch { return; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  tone({ freq = 440, end = null, dur = 0.12, type = 'sine', volume = 0.18, delay = 0 } = {}) {
    if (!this.ctx || this.sfxVol <= 0) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freq), now);
    if (end) osc.frequency.exponentialRampToValueAtTime(Math.max(30, end), now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, volume * this.sfxVol), now + Math.min(0.012, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain); gain.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + dur + 0.02);
  }
  noise(dur = 0.14, volume = 0.12, lowpass = 1400) {
    if (!this.ctx || this.sfxVol <= 0) return;
    const n = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filt = this.ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = lowpass;
    const gain = this.ctx.createGain(); gain.gain.value = volume * this.sfxVol;
    src.connect(filt); filt.connect(gain); gain.connect(this.ctx.destination);
    src.start();
  }
  play(name) {
    if (!this.ctx || this.sfxVol <= 0) return;
    switch (name) {
      case 'shoot': {
        const t = performance.now();
        if (t - this.lastShoot < 55) return;
        this.lastShoot = t;
        this.tone({ freq: 720, end: 260, dur: 0.07, type: 'triangle', volume: 0.08 });
        break;
      }
      case 'pickup': this.tone({ freq: 680, end: 1020, dur: 0.08, type: 'sine', volume: 0.09 }); break;
      case 'dust': this.tone({ freq: 940, end: 1380, dur: 0.11, type: 'sine', volume: 0.1 }); break;
      case 'levelup':
        [523, 659, 784, 1046].forEach((f, i) => this.tone({ freq: f, dur: 0.22, type: 'triangle', volume: 0.14, delay: i * 0.065 }));
        break;
      case 'select': this.tone({ freq: 520, end: 780, dur: 0.12, type: 'sine', volume: 0.14 }); break;
      case 'evolve':
        [392, 523, 659, 784, 1046, 1318].forEach((f, i) => this.tone({ freq: f, dur: 0.26, type: 'triangle', volume: 0.14, delay: i * 0.055 }));
        break;
      case 'hurt': this.tone({ freq: 180, end: 70, dur: 0.18, type: 'sawtooth', volume: 0.16 }); break;
      case 'dodge': this.tone({ freq: 360, end: 900, dur: 0.14, type: 'sine', volume: 0.13 }); break;
      case 'explosion': this.noise(0.22, 0.14, 900); this.tone({ freq: 120, end: 45, dur: 0.22, type: 'sawtooth', volume: 0.12 }); break;
      case 'boss':
        this.tone({ freq: 140, end: 90, dur: 0.6, type: 'sawtooth', volume: 0.18 });
        this.tone({ freq: 280, end: 180, dur: 0.6, type: 'triangle', volume: 0.12, delay: 0.12 });
        break;
      case 'bossDefeat':
        this.noise(0.4, 0.18, 1200);
        [440, 554, 659, 880].forEach((f, i) => this.tone({ freq: f, dur: 0.35, type: 'triangle', volume: 0.13, delay: i * 0.09 }));
        break;
      case 'victory':
        [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone({ freq: f, dur: 0.42, type: 'triangle', volume: 0.15, delay: i * 0.11 }));
        break;
      case 'defeat':
        [392, 330, 262, 196].forEach((f, i) => this.tone({ freq: f, dur: 0.35, type: 'sine', volume: 0.13, delay: i * 0.12 }));
        break;
      case 'event': this.tone({ freq: 440, end: 660, dur: 0.24, type: 'triangle', volume: 0.12 }); break;
      default: break;
    }
  }
  startBgm() {
    if (this.bgmTimer || this.bgmVol <= 0) return;
    const notes = [110, 130.8, 146.8, 164.8, 130.8, 110, 98, 123.5];
    this.bgmTimer = setInterval(() => {
      if (!this.ctx || this.bgmVol <= 0 || this.ctx.state !== 'running') return;
      const f = notes[this.bgmStep % notes.length];
      this.bgmStep++;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
      osc.type = 'sine'; osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055 * this.bgmVol, now + 0.3);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
      osc.connect(gain); gain.connect(this.ctx.destination);
      osc.start(now); osc.stop(now + 1.55);
    }, 1450);
  }
  stopBgm() {
    if (this.bgmTimer) { clearInterval(this.bgmTimer); this.bgmTimer = null; }
  }
}
