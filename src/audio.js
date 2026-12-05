/* Little Green Man (Web) — Web Audio synthesizer: procedural SFX + 74 BPM swung Lo-Fi Chill background music. */

/* Recorded sound effects (CC0/MIT, Kenney starter kits - see public/audio/CREDITS.md). Anything missing or not yet decoded falls back to the synth below. */
const SAMPLE_NAMES = ['jump_a', 'jump_b', 'jump_c', 'land', 'coin', 'chop', 'fall', 'hurt', 'destroy', 'attack'];

/* Background music (Tanner Helland, CC BY 4.0 - see public/music/CREDITS.md). The generated Lo-Fi plays by default; now and then a new
   floor swaps in one of the soft tracks (or back to the Lo-Fi), cross-faded. The boss fight has its own track. If a track is missing or
   cannot play, the Lo-Fi simply keeps going. */
const THEME_TRACKS = { home: 'home', deserve: 'deserve', hidden: 'hidden', boss: 'boss' };
const FLOOR_POOL = ['lofi', 'home', 'deserve', 'hidden'];
const SHUFFLE_CHANCE = 0.3;
const MUSIC_VOL = 0.5;

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.bgmEnabled = true;
    this.underwater = false;
    this.paused = false;
    this.nextStepTime = 0;
    this.stepIndex = 0;
    this.barCycle = 0;
    this.timer = null;

    // Classic chill Lo-Fi 4-bar progression in C major (MIDI): Dm9, G13, Cmaj9, Am9
    this.chords = [
      [50, 53, 57, 60, 64],
      [43, 53, 57, 59, 64],
      [48, 52, 55, 59, 62],
      [45, 55, 59, 60, 64],
    ];
    this.bass = [38, 43, 36, 45];
    this.melody = [67, 69, 72, 74, 76, 79, 81];
  }

  /** Must be called from a user gesture (click / touch / key). */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    if (this._ac) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    // Create + resume the context inside the user gesture, but build the (heavy) node graph and noise
    // buffers in the next task so the first key press / tap is not blocked (INP).
    const ac = this._ac = new AC();
    if (ac.state === 'suspended') ac.resume();
    setTimeout(() => this._buildGraph(ac), 0);
  }

  _buildGraph(ac) {
    const ctx = this.ctx = ac;

    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -10;
    this.comp.knee.value = 18;
    this.comp.ratio.value = 6;
    this.master.connect(this.comp);
    this.comp.connect(ctx.destination);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);
    this._loadSamples(ctx);

    // BGM bus: gain -> warm low-pass -> (dry + dreamy ping-pong tape echo) -> master
    this.bgmGain = ctx.createGain();
    this.bgmGain.gain.value = 0.62;
    this.bgmLp = ctx.createBiquadFilter();
    this.bgmLp.type = 'lowpass';
    this.bgmLp.frequency.value = 1450;
    this.bgmLp.Q.value = 0.5;
    this.bgmIn = ctx.createGain();
    this.bgmIn.connect(this.bgmLp);
    this.bgmLp.connect(this.bgmGain);
    this.bgmGain.connect(this.master);

    this.delayL = ctx.createDelay(1.0);
    this.delayR = ctx.createDelay(1.0);
    this.delayL.delayTime.value = 0.275;
    this.delayR.delayTime.value = 0.365;
    const fbL = ctx.createGain(), fbR = ctx.createGain();
    fbL.gain.value = 0.25; fbR.gain.value = 0.25;
    const dLp = ctx.createBiquadFilter(); dLp.type = 'lowpass'; dLp.frequency.value = 1100;
    const dLp2 = ctx.createBiquadFilter(); dLp2.type = 'lowpass'; dLp2.frequency.value = 1100;
    const wet = ctx.createGain(); wet.gain.value = 0.28;
    this.bgmLp.connect(this.delayL);
    this.delayL.connect(dLp); dLp.connect(this.delayR); this.delayR.connect(dLp2);
    dLp.connect(fbL); fbL.connect(this.delayL);
    dLp2.connect(fbR); fbR.connect(this.delayR);
    dLp.connect(wet); dLp2.connect(wet);
    wet.connect(this.bgmGain);

    // Noise buffers
    const sr = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, sr * 1, sr);
    const nd = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // Cozy vinyl air + occasional dust pops
    const vLen = sr * 6;
    const vBuf = ctx.createBuffer(1, vLen, sr);
    const vd = vBuf.getChannelData(0);
    let pink = 0, pop = 0;
    for (let i = 0; i < vLen; i++) {
      const n = Math.random() * 2 - 1;
      pink = 0.94 * pink + 0.06 * n;
      if (Math.random() < 2.5 / sr) pop = 0.55 * (n >= 0 ? 1 : -1);
      pop *= 0.86;
      vd[i] = pink * 0.22 + pop;
    }
    this.vinyl = ctx.createBufferSource();
    this.vinyl.buffer = vBuf;
    this.vinyl.loop = true;
    const vg = ctx.createGain(); vg.gain.value = 0.05;
    this.vinylGain = vg;
    this.vinyl.connect(vg); vg.connect(this.bgmIn);
    this.vinyl.start();

    this.nextStepTime = ctx.currentTime + 0.25;
    this.timer = setInterval(() => this._scheduler(), 40);
    this._applyBgmState();
    this._applyTheme();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.03);
  }

  setBgmEnabled(on) {
    this.bgmEnabled = on;
    this._applyBgmState();
  }

  setUnderwater(v) {
    this.underwater = v;
    this._applyBgmState();
  }

  setPaused(v) {
    this.paused = v;
    this._applyBgmState();
  }

  _applyBgmState() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    let cutoff = 1450;
    if (this.underwater) cutoff = 340;
    if (this.paused) cutoff = Math.min(cutoff, 800);
    this.bgmLp.frequency.setTargetAtTime(cutoff, t, this.underwater ? 0.16 : 0.1);
    const themed = !!this._themeActive;
    let g = this.bgmEnabled && !themed ? 0.62 : 0;
    if (this.paused) g *= 0.42;
    this.bgmGain.gain.setTargetAtTime(g, t, themed ? 0.6 : 0.12);
    this._applyMusicGains();
    this.vinylGain.gain.setTargetAtTime(this.underwater ? 0.012 : 0.05, t, 0.2);
  }

  /* ---------------- Per-theme music (cross-faded) ---------------- */
  /** The boss fight overrides the floor music; afterwards the floor music resumes. */
  setBoss(on) {
    on = !!on;
    if (this._boss === on) return;
    this._boss = on;
    this._pickTheme();
  }

  /** Called when a new floor starts: sometimes (randomly) change the floor music. */
  maybeShuffle() {
    if (Math.random() >= SHUFFLE_CHANCE) return;
    const cur = this.floorMusic || 'lofi';
    const options = FLOOR_POOL.filter((n) => n !== cur && (n === 'lofi' || !this._music || !this._music[n] || this._music[n].ok));
    this.floorMusic = options[Math.floor(Math.random() * options.length)];
    this._pickTheme();
  }

  _pickTheme() {
    const theme = this._boss ? 'boss' : (this.floorMusic || 'lofi');
    if (this.theme === theme) return;
    this.theme = theme;
    this._applyTheme();
  }

  _musicFor(name) {
    this._music = this._music || {};
    if (this._music[name]) return this._music[name];
    const el = new Audio(`${import.meta.env.BASE_URL}music/${THEME_TRACKS[name]}.mp3`);
    el.loop = true; el.preload = 'auto'; el.crossOrigin = 'anonymous';
    const m = this._music[name] = { el, gain: null, ok: true };
    el.addEventListener('error', () => { m.ok = false; if (this.theme === name) { this._themeActive = false; this._applyBgmState(); } });
    if (this.ctx) {
      try { const node = this.ctx.createMediaElementSource(el); m.gain = this.ctx.createGain(); m.gain.gain.value = 0; node.connect(m.gain); m.gain.connect(this.master); } catch (e) { m.ok = false; }
    }
    return m;
  }

  _applyMusicGains() {
    if (!this.ctx || !this._music) return;
    const t = this.ctx.currentTime;
    for (const [name, m] of Object.entries(this._music)) {
      if (!m.gain) continue;
      const on = this.theme === name && m.ok && this.bgmEnabled;
      m.gain.gain.setTargetAtTime(on ? MUSIC_VOL * (this.paused ? 0.42 : 1) : 0, t, 0.7);   // ~2 s cross-fade
      if (!on && !m.stopTimer && !m.el.paused) m.stopTimer = setTimeout(() => { m.stopTimer = null; if (!(this.theme === name && this.bgmEnabled)) m.el.pause(); }, 3500);
    }
  }

  _applyTheme() {
    if (!this.ctx) return;   // re-applied once the audio graph exists
    const name = this.theme;
    let active = false;
    if (name && THEME_TRACKS[name]) {
      const m = this._musicFor(name);
      if (m.ok && m.gain) {
        active = true;
        if (m.stopTimer) { clearTimeout(m.stopTimer); m.stopTimer = null; }
        if (m.el.paused) { m.el.currentTime = 0; const pr = m.el.play(); if (pr && pr.catch) pr.catch(() => { m.ok = false; this._themeActive = false; this._applyBgmState(); }); }
      }
    }
    this._themeActive = active;
    this._applyBgmState();
  }

  /* ---------------- Lo-Fi sequencer ---------------- */
  _scheduler() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (this.nextStepTime < ctx.currentTime - 0.5) this.nextStepTime = ctx.currentTime + 0.05;
    while (this.nextStepTime < ctx.currentTime + 0.25) {
      if (this.bgmEnabled && !this._themeActive) this._lofiStep(this.stepIndex, this.nextStepTime);
      const baseEighth = 60 / 74 / 2;
      const even = this.stepIndex % 2 === 0;
      this.nextStepTime += even ? baseEighth * 1.14 : baseEighth * 0.86;
      this.stepIndex = (this.stepIndex + 1) % 32;
      if (this.stepIndex === 0) this.barCycle++;
    }
  }

  _hz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  _lofiStep(step, t) {
    const bar = Math.floor(step / 8);
    const sub = step % 8;

    if (sub === 0) {
      const chord = this.chords[bar];
      chord.forEach((m, i) => {
        this._rhodes(this._hz(m), t + i * 0.022, 2.95, 0.105, -0.35 + i * 0.175);
      });
      this._sub(this._hz(this.bass[bar]), t, 2.4, 0.19);
    } else if (sub === 5) {
      this.chords[bar].slice(1).forEach((m, i) => {
        this._rhodes(this._hz(m), t + i * 0.015, 1.05, 0.048, 0.28 - i * 0.18);
      });
    }

    if (sub === 0 || sub === 5 || (bar % 2 === 1 && sub === 3)) this._kick(t, sub === 0 ? 0.30 : 0.21);
    if (sub === 2 || sub === 6) this._snare(t + 0.006, 0.145);
    this._hat(t, sub % 2 === 0 ? 0.045 : 0.028);

    const melodyMask = { 3: 4, 7: 2, 10: 3, 14: 0, 19: 5, 22: 4, 27: 2, 30: 1 };
    if (melodyMask[step] !== undefined && (this.barCycle % 2 === 0 || sub === 3)) {
      const idx = (melodyMask[step] + (this.barCycle % 3 === 2 ? 1 : 0)) % this.melody.length;
      this._rhodes(this._hz(this.melody[idx]), t, 1.55, 0.095, step % 2 === 0 ? -0.32 : 0.32);
    }
  }

  _out(pan) {
    const ctx = this.ctx;
    if (ctx.createStereoPanner && pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      return p;
    }
    return null;
  }

  _rhodes(freq, t, dur, vol, pan) {
    const ctx = this.ctx;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(vol, t + 0.03);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2;
    const g2 = ctx.createGain(); g2.gain.setValueAtTime(0.16, t); g2.gain.exponentialRampToValueAtTime(0.002, t + Math.min(dur, 1.2));
    const o3 = ctx.createOscillator(); o3.type = 'sine'; o3.frequency.value = freq * 3.003;
    const g3 = ctx.createGain(); g3.gain.setValueAtTime(0.24, t); g3.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    const g1 = ctx.createGain(); g1.gain.value = 0.76;
    o1.connect(g1); g1.connect(amp);
    o2.connect(g2); g2.connect(amp);
    o3.connect(g3); g3.connect(amp);
    const p = this._out(pan);
    if (p) { amp.connect(p); p.connect(this.bgmIn); } else amp.connect(this.bgmIn);
    // gentle tape wobble
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.52 + Math.random() * 0.1;
    const lg = ctx.createGain(); lg.gain.value = freq * 0.0022;
    lfo.connect(lg); lg.connect(o1.frequency); lg.connect(o2.frequency);
    [o1, o2, o3, lfo].forEach(o => { o.start(t); o.stop(t + dur + 0.05); });
  }

  _sub(freq, t, dur, vol) {
    const ctx = this.ctx;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(vol, t + 0.04);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2;
    const g2 = ctx.createGain(); g2.gain.value = 0.16;
    o.connect(amp); o2.connect(g2); g2.connect(amp);
    amp.connect(this.bgmIn);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }

  _kick(t, vol) {
    const ctx = this.ctx;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(vol, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(112, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
    o.connect(amp); amp.connect(this.bgmIn);
    o.start(t); o.stop(t + 0.3);
  }

  _snare(t, vol) {
    const ctx = this.ctx;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(vol, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.6;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 178;
    const og = ctx.createGain(); og.gain.setValueAtTime(0.42, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    src.connect(bp); bp.connect(amp); o.connect(og); og.connect(amp);
    amp.connect(this.bgmIn);
    src.start(t, Math.random() * 0.5); src.stop(t + 0.2);
    o.start(t); o.stop(t + 0.1);
  }

  _hat(t, vol) {
    const ctx = this.ctx;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(vol, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6000;
    src.connect(hp); hp.connect(amp); amp.connect(this.bgmIn);
    src.start(t, Math.random() * 0.5); src.stop(t + 0.08);
  }

  /* ---------------- SFX primitives ---------------- */
  _tone(type, f0, f1, dur, vol, delay = 0, pan = 0, attack = 0.008) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(vol, t + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    o.connect(amp);
    const p = this._out(pan);
    if (p) { amp.connect(p); p.connect(this.sfxBus); } else amp.connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.03);
  }

  _noise(dur, vol, delay = 0, lp0 = 1200, lp1 = 300) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(vol, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(lp0, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(40, lp1), t + dur);
    src.connect(lp); lp.connect(amp); amp.connect(this.sfxBus);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.03);
  }

  _thud(f0, f1, dur, vol, delay = 0) {
    this._tone('sine', f0, f1, dur, vol * 0.8, delay, 0, 0.004);
    this._noise(dur * 0.8, vol * 0.5, delay, f0 * 5, f1 * 2);
  }

  _loadSamples(ctx) {
    this.samples = {};
    for (const n of SAMPLE_NAMES) {
      fetch(`${import.meta.env.BASE_URL}audio/${n}.wav`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
        .then((buf) => new Promise((res, rej) => ctx.decodeAudioData(buf, res, rej)))
        .then((b) => { this.samples[n] = b; })
        .catch(() => { /* keep the synth fallback */ });
    }
  }

  /** Plays a recorded effect; returns false (so the caller can use the synth) when it is not available. */
  _sample(name, vol = 1, rate = 1, pan = 0) {
    const b = this.samples && this.samples[name];
    if (!b || !this.ctx || this.muted) return false;
    const ctx = this.ctx, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = b; src.playbackRate.value = rate * (0.97 + Math.random() * 0.06);
    g.gain.value = vol;
    src.connect(g);
    if (pan && ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = pan; g.connect(pn); pn.connect(this.sfxBus); } else g.connect(this.sfxBus);
    src.start();
    return true;
  }

  /* ---------------- Game SFX ---------------- */
  playBlackHoleWarp() { this._tone('sine', 310, 135, 0.26, 0.14, 0, 0, 0.02); this._tone('triangle', 155, 90, 0.28, 0.09, 0, 0, 0.03); }
  playJump() { if (this._sample(['jump_a', 'jump_b', 'jump_c'][Math.floor(Math.random() * 3)], 0.7)) return; this._tone('sine', 270, 510, 0.13, 0.14); }
  playLand(impact = 1) { if (this._sample('land', Math.min(1, Math.max(0.3, 0.55 * impact)))) return; this._thud(135, 58, 0.11, Math.min(0.22, Math.max(0.07, 0.14 * impact))); }
  playCeilingGrab() { this._tone('triangle', 360, 740, 0.14, 0.15, 0, 0, 0.006); this._tone('sine', 880, 1120, 0.09, 0.07, 0.04); }
  playCeilingDrop() { this._tone('triangle', 360, 165, 0.12, 0.12); }
  playCeilingShimmyStep() { this._thud(250, 155, 0.042, 0.055); }
  playGripSlip() { this._tone('triangle', 460, 150, 0.22, 0.15); this._tone('sine', 310, 120, 0.18, 0.10, 0.03); }
  playStairStep() { this._thud(210, 130, 0.045, 0.06); }
  playAxeSwing() { this._noise(0.16, 0.18, 0, 3200, 700); this._tone('triangle', 520, 190, 0.14, 0.08); }
  playChop() { if (this._sample('chop', 0.85)) return; this.playBossHit(); }
  playBossHit() { if (this._sample('hurt', 0.8)) return; this._thud(210, 70, 0.20, 0.22); this._tone('square', 330, 120, 0.12, 0.08); }
  playBossRoar() { if (this._sample('attack', 0.9, 0.75)) return; this._tone('sawtooth', 150, 62, 0.55, 0.12, 0, -0.1); this._tone('square', 96, 48, 0.6, 0.08, 0.04, 0.1); this._noise(0.5, 0.1, 0, 900, 200); }
  playBossTelegraph() { this._tone('square', 220, 330, 0.12, 0.07); this._tone('square', 220, 330, 0.12, 0.07, 0.16); }
  playBossDie() { if (this._sample('destroy', 0.95, 0.8)) return; this._thud(150, 40, 0.7, 0.26); this._tone('sawtooth', 220, 40, 0.9, 0.12); this._noise(0.8, 0.14, 0.05, 1600, 120); }
  playPillarRumble() { this._noise(0.9, 0.12, 0, 380, 90); this._tone('sine', 70, 46, 0.9, 0.12); }
  playPillarSlam() { this._thud(120, 38, 0.5, 0.26); this._noise(0.4, 0.14, 0.02, 1400, 200); }
  playFlip() { this._noise(0.2, 0.06, 0.03, 2800, 800); this._tone('sine', 420, 760, 0.16, 0.05, 0.02); }
  playShutter() { this._noise(0.05, 0.16, 0, 6000, 2500); this._tone('square', 1800, 900, 0.05, 0.05, 0.02); this._noise(0.06, 0.12, 0.09, 4000, 1500); }
  playHitWrong() { this._tone('square', 185, 92, 0.20, 0.10); }
  playPitFall() { if (this._sample('fall', 0.8)) return; this._tone('triangle', 340, 68, 0.40, 0.18); }
  playFloorAdvanceChime() {
    [[440, 0, 0.16], [554.37, 0.09, 0.16], [659.25, 0.18, 0.26]].forEach(([hz, d, dur]) => this._tone('triangle', hz, hz, dur, 0.15, d));
  }
  playFloorSinkRumble() { this._thud(95, 48, 0.45, 0.12); }
  playFloorSettleBoom() { this._thud(120, 42, 0.20, 0.21); this._tone('sine', 392, 523.25, 0.16, 0.11, 0.06); }
  playEatFlowerChime() {
    this._sample('coin', 0.55);
    this._tone('sine', 520, 840, 0.08, 0.16);
    this._tone('triangle', 659.25, 659.25, 0.16, 0.15, 0.05, -0.15);
    this._tone('triangle', 783.99, 783.99, 0.18, 0.15, 0.11, 0.15);
    this._tone('sine', 1046.5, 1046.5, 0.28, 0.14, 0.17);
  }
  playWaterSplash() {
    this._thud(260, 95, 0.28, 0.22);
    this._tone('sine', 220, 540, 0.16, 0.13, 0.04, -0.2);
    this._tone('sine', 310, 690, 0.14, 0.09, 0.10, 0.2);
  }
  playFireBurn() { this._thud(420, 110, 0.34, 0.22); this._tone('square', 240, 78, 0.28, 0.08); }
  playBreathRefill() { this._tone('sine', 420, 780, 0.16, 0.14); this._tone('sine', 660, 1020, 0.14, 0.09, 0.05, 0.15); }
  playBreathWarnTick() { this._tone('sine', 310, 240, 0.10, 0.13); }
  playDrownOut() { this._tone('sine', 380, 120, 0.36, 0.18, 0, -0.1); this._thud(210, 70, 0.32, 0.16, 0.06); }
  playCompanionJoin() { [[587.33, 0], [783.99, 0.07], [1046.5, 0.14]].forEach(([hz, d], i) => this._tone('sine', hz, hz * 1.01, 0.18, 0.13, d, i === 1 ? 0.15 : -0.12)); }
  playCompanionEvolve() { [[523.25, 0], [659.25, 0.06], [783.99, 0.12], [1046.5, 0.18], [1318.51, 0.24]].forEach(([hz, d], i) => this._tone('triangle', hz, hz, 0.24, 0.13, d, (i - 2) * 0.18)); }
  playCompanionLeave() { this._tone('sine', 523.25, 440, 0.16, 0.11, 0, -0.1); this._tone('sine', 415.3, 329.63, 0.22, 0.10, 0.11, 0.1); }
  playPitTelegraph(isFire) {
    if (isFire) this._noise(0.24, 0.085, 0, 400, 1200);
    else this._tone('sine', 160, 310, 0.22, 0.08, 0, 0, 0.03);
  }
  playGeyserErupt() {
    this._noise(0.36, 0.17, 0, 600, 2400);
    this._tone('sine', 210, 680, 0.24, 0.11, 0, -0.18, 0.012);
    this._tone('sine', 290, 760, 0.22, 0.09, 0.05, 0.18, 0.012);
  }
  playFirePillarErupt() { this._noise(0.40, 0.19, 0, 500, 1800); this._tone('square', 125, 240, 0.28, 0.07, 0, 0, 0.015); }
}
