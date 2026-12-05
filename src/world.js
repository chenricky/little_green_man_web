import { Game } from './game.js';
import { W, rand, skyThemeForFloor, WC, SEASONS, rgba, WaterWaveSim, clamp, pick, H, easeOutCubic } from './level.js';
import { GFX } from './gfx.js';
import { GROVE } from './grove.js';

/* Little Green Man (Web) — world building, pit hazards (random water/fire eruptions), enemies, particles, weather. */

export const worldMethods = {

  /* ---------------- Scenery (persistent) ---------------- */
  initScenery() {
    this.stars = [];
    for (let i = 0; i < 44; i++) {
      this.stars.push({
        x: ((i * 197 + 43) % (W - 30)) + 15,
        y: ((i * 89 + 31) % 235) + 285,
        r: 1.1 + (i % 3) * 0.65,
        phase: i * 0.7,
      });
    }
    this.clouds = [
      { x: 110, y: 456, s: 1.05, v: 11.0, a: 0.88 },
      { x: 360, y: 482, s: 0.76, v: 6.5, a: 0.72 },
      { x: 620, y: 440, s: 1.18, v: 13.0, a: 0.90 },
      { x: 845, y: 470, s: 0.72, v: 8.2, a: 0.75 },
      { x: 235, y: 388, s: 0.60, v: 4.8, a: 0.55 },
    ];
    this.motes = [];
    for (let i = 0; i < 18; i++) {
      this.motes.push({
        bx: ((i * 149 + 50) % (W - 80)) + 40,
        by: ((i * 73 + 95) % 210) + 95,
        ax: rand(12, 28), ay: rand(8, 18),
        sp: rand(0.6, 1.4), ph: i * 1.1, r: rand(1.5, 2.8),
      });
    }
  },

  /** Builds a floor "world": static level layer + dynamic blades, pit hazards and (ocean) fish. */
  buildWorld(layout) {
    const world = {
      layout,
      skyTheme: skyThemeForFloor(layout.floorNum),
      layer: GFX.renderLevelLayer(layout),
      blades: [],
      hazards: [],
      pillars: (layout.pillars || []).map((q, i) => ({
        x: q.x, width: q.width, state: 'idle', timer: rand(3.4, 6.5) + i * 1.8, h: 0, cool: 0,
        maxH: WC.groundCeilingY - WC.groundY, fxAccum: 0,
      })),
      trees: (layout.treeDefs || []).map((d) => ({ x: d.x, w: d.w, h: d.h, crown: d.crown, color: d.color, hp: GROVE.hits, state: 'standing', fall: 0, shake: 0, dir: 1 })),
      fish: [],
    };
    const sc = SEASONS[layout.season];
    for (const seg of layout.groundSegments) {
      const step = layout.isOceanFloor ? 20 : 10;
      for (let gx = seg.x + 8; gx < seg.x + seg.width - 8; gx += step) {
        const h = layout.isOceanFloor ? 14 + ((Math.floor(gx) * 7) % 16) : 6 + ((Math.floor(gx) * 7) % 6);
        let color;
        if (layout.isOceanFloor) color = (Math.floor(gx) % 3 === 0) ? 'rgba(36,199,163,0.88)' : 'rgba(20,158,128,0.88)';
        else color = (Math.floor(gx) % 3 === 0) ? rgba(sc.turfTop, 0.95) : rgba(sc.turfMid, 0.95);
        world.blades.push({ x: gx, h, angle: 0, vel: 0, phase: rand(0, 6.28), color });
      }
    }
    layout.pits.forEach((pit, idx) => {
      world.hazards.push({
        pit,
        state: 'idle',
        timer: rand(2.4, 5.2) + idx * 1.65,
        eruptDur: 1.25,
        jetTop: 52,
        fxAccum: 0,
        jetFxAccum: 0,
        wave: pit.kind === 'water' ? new WaterWaveSim(17) : null,
      });
    });
    if (layout.isOceanFloor) {
      const tints = ['rgba(255,166,92,0.5)', 'rgba(255,209,102,0.5)', 'rgba(140,224,255,0.5)', 'rgba(255,140,170,0.45)'];
      for (let i = 0; i < 6; i++) {
        const dir = i % 2 === 0 ? 1 : -1;
        world.fish.push({
          x: rand(40, W - 40), baseY: rand(WC.groundY + 24, WC.oceanWaterY - 22),
          dir, vx: dir * rand(24, 46), scale: rand(0.8, 1.3), phase: rand(0, 6.28), tint: tints[i % tints.length],
        });
      }
    }
    return world;
  },

  /* ---------------- Grass blades ---------------- */
  disturbGrass(x, radius, impulse) {
    for (const b of this.world.blades) {
      const d = Math.abs(b.x - x);
      if (d > radius) continue;
      const f = 1 - d / radius;
      if (impulse < 0) b.vel += impulse * f * 0.35;
      else b.vel += impulse * f * 0.35 * (b.x < x ? -1 : 1);
    }
  },

  updateGrass(dt) {
    const t = this.gameTime;
    for (const b of this.world.blades) {
      const target = Math.sin(t * 1.7 + b.phase) * 0.06 + Math.sin(t * 0.6 + b.x * 0.01) * 0.04;
      b.vel += ((target - b.angle) * 65 - b.vel * 4.2) * dt;
      b.angle = clamp(b.angle + b.vel * dt, -1.0, 1.0);
    }
  },

  /* ---------------- Particles / FX ---------------- */
  addFx(o) {
    o.max = o.life;
    if (this.fx.length > 700) this.fx.shift();
    this.fx.push(o);
  },

  spawnDust(x, y, count = 10, color = 'rgba(240,230,204,0.88)') {
    for (let i = 0; i < count; i++) {
      this.addFx({ k: 'puff', x: x + rand(-6, 6), y: y + rand(0, 3), vx: rand(-60, 60), vy: rand(10, 60), g: -40, drag: 0.94,
        life: rand(0.28, 0.5), r: rand(3, 6), color });
    }
  },

  spawnRing(x, y, color, maxR) {
    this.addFx({ k: 'ring', x, y, life: 0.38, r: 4, maxR, color, lw: 2.6 });
  },

  spawnSparkles(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(40, 150);
      this.addFx({ k: 'star', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: -200, drag: 0.96,
        life: rand(0.35, 0.7), r: rand(2.4, 5), color });
    }
  },

  spawnConfetti(x, y, count = 36) {
    const cols = ['#fde047', '#fb7185', '#34d399', '#60a5fa', '#c084fc', '#fb923c'];
    for (let i = 0; i < count; i++) {
      this.addFx({ k: 'rect', x: x + rand(-10, 10), y, vx: rand(-150, 150), vy: rand(120, 340), g: -520, drag: 0.985,
        life: rand(0.9, 1.5), r: rand(3, 5.5), color: pick(cols), rot: rand(0, 6.28), spin: rand(-12, 12) });
    }
  },

  spawnPetals(x, y, count = 18) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(50, 170);
      this.addFx({ k: 'petal', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 40, g: -260, drag: 0.97,
        life: rand(0.55, 0.95), r: rand(3.2, 5.4), color: Math.random() < 0.5 ? '#ffd23a' : '#fff1a1', rot: rand(0, 6.28), spin: rand(-9, 9) });
    }
  },

  spawnBubble(x, y, vx, vy, r) {
    this.addFx({ k: 'bubble', x, y, vx, vy, g: 12, drag: 0.98, life: rand(0.75, 1.3), r, color: 'rgba(209,250,255,0.62)' });
  },

  spawnCallout(x, y, text, color) {
    this.addFx({ k: 'text', x: clamp(x, 80, W - 80), y, vx: 0, vy: 40, g: 0, drag: 0.98, life: 1.18, text, color, r: 18 });
  },

  spawnAfterimage() {
    const p = this.p;
    this.addFx({ k: 'ghost', x: p.x, y: p.y, life: 0.2, facing: p.facing });
  },

  spawnZipStreak(x, fromY, toY) {
    this.addFx({ k: 'streak', x, y: fromY, y2: toY, life: 0.26 });
  },

  spawnWaterSplashFX(x, y, waveVelocity = -115) {
    const L = this.world.layout;
    if (L.isOceanFloor && Math.abs(y - WC.oceanWaterY) < 40) {
      this.oceanWave.splash(x / W, waveVelocity, 3);
    } else {
      for (const hz of this.world.hazards) {
        if (hz.pit.kind === 'water' && x >= hz.pit.x - 8 && x <= hz.pit.x + hz.pit.width + 8) {
          hz.wave.splash((x - hz.pit.x) / hz.pit.width, waveVelocity * 1.15, 2);
        }
      }
    }
    for (let i = 0; i < 14; i++) {
      this.addFx({ k: 'dot', x: x + rand(-8, 8), y, vx: rand(-90, 90), vy: rand(110, 260), g: -620, drag: 0.99,
        life: rand(0.45, 0.8), r: rand(1.8, 4), color: Math.random() < 0.5 ? 'rgba(184,245,255,0.9)' : 'rgba(46,194,250,0.85)' });
    }
    this.spawnRing(x, y, 'rgba(184,245,255,0.7)', 26);
  },

  spawnFireBurstFX(x, y) {
    for (let i = 0; i < 20; i++) {
      this.addFx({ k: 'dot', x: x + rand(-8, 8), y, vx: rand(-100, 100), vy: rand(120, 300), g: -420, drag: 0.98,
        life: rand(0.4, 0.8), r: rand(2, 4.4), color: Math.random() < 0.5 ? 'rgba(255,235,82,0.95)' : 'rgba(255,107,20,0.92)' });
    }
    this.spawnRing(x, y, 'rgba(255,140,40,0.75)', 30);
  },

  updateFx(dt) {
    const fr = Math.pow;
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.life -= dt;
      if (f.life <= 0) { this.fx.splice(i, 1); continue; }
      if (f.vx !== undefined) {
        f.vy += (f.g || 0) * dt * (f.k === 'puff' ? -1 : 1) * (f.k === 'puff' ? 1 : 1);
        if (f.k === 'puff') f.vy = Math.max(0, f.vy + 0);
        const d = fr(f.drag || 0.99, dt * 60);
        f.vx *= d;
        if (f.k !== 'puff') { /* gravity already applied */ }
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        if (f.k === 'puff') f.vy *= d;
      }
      if (f.spin) f.rot += f.spin * dt;
    }
  },

  /* ---------------- Black holes ---------------- */
  createBlackHole(x, y, maxR, golden, onRelease) {
    this.blackHoles.push({ x, y, maxR, golden, age: 0, released: false, onRelease, openDur: 0.42, holdDur: 0.35, closeDur: 0.38, suck: 0 });
  },

  updateBlackHoles(dt) {
    for (let i = this.blackHoles.length - 1; i >= 0; i--) {
      const b = this.blackHoles[i];
      b.age += dt;
      if (!b.released && b.age >= b.openDur) {
        b.released = true;
        b.onRelease && b.onRelease();
      }
      b.suck += dt;
      if (b.suck >= 0.05 && b.age < b.openDur + b.holdDur) {
        b.suck = 0;
        const a = rand(0, 6.28), d = b.maxR * rand(1.2, 1.8);
        this.addFx({ k: 'dot', x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, vx: -Math.cos(a) * 120, vy: -Math.sin(a) * 120, g: 0, drag: 0.96,
          life: 0.25, r: rand(1.3, 2.4), color: b.golden ? 'rgba(255,224,102,0.9)' : 'rgba(190,150,255,0.85)' });
      }
      if (b.age >= b.openDur + b.holdDur + b.closeDur) this.blackHoles.splice(i, 1);
    }
  },

  /* ---------------- Ambient (always runs) ---------------- */
  updateAmbient(dt) {
    this.ambientT = (this.ambientT || 0) + dt;
    if (!this.running) this.gameTime += dt;
    for (const c of this.clouds) {
      c.x += c.v * dt;
      if (c.x > W + 95) c.x = -95;
    }
    const nx = (this.p.x + WC.playerWidth / 2 - W / 2) / (W / 2);
    const tp = -nx * 18;
    this.parallaxX += (tp - this.parallaxX) * Math.min(1, dt * 5);
    this.shootingTimer -= dt;
    const theme = this.world.skyTheme;
    if (theme.stars && this.shootingTimer <= 0) {
      this.shootingTimer = rand(4.5, 9);
      this.shootingStars.push({ x: rand(240, 880), y: rand(410, 510), life: 0.55 });
    }
    for (let i = this.shootingStars.length - 1; i >= 0; i--) {
      const s = this.shootingStars[i];
      s.life -= dt; s.x -= 330 * dt; s.y -= 120 * dt;
      if (s.life <= 0) this.shootingStars.splice(i, 1);
    }
  },

  /* ---------------- Weather ---------------- */
  updateWeather(dt) {
    const L = this.world.layout;
    const season = L.season;
    if (!L.isOceanFloor) {
      this.weatherAccum += dt;
      const interval = { spring: 0.24, summer: 0.45, fall: 0.30, winter: 0.10 }[season];
      while (this.weatherAccum >= interval && this.weather.length < 90) {
        this.weatherAccum -= interval;
        this.spawnSeasonal(season);
      }
      if (this.weatherAccum > 1) this.weatherAccum = 0;
    }
    // occasional wind gust: weather streams sideways, grass + flowers lean
    const wd = this.wind || (this.wind = { timer: rand(8, 14), t: 0, dur: 0, dir: 1, env: 0 });
    if (wd.dur > 0) {
      wd.t += dt;
      if (wd.t >= wd.dur) { wd.dur = 0; wd.env = 0; wd.timer = rand(16, 28); }
      else wd.env = Math.sin(Math.PI * wd.t / wd.dur) * wd.dir;
    } else if (!L.isOceanFloor && !this.battle && (wd.timer -= dt) <= 0) { wd.dur = rand(2.4, 3.6); wd.t = 0; wd.dir = Math.random() < 0.5 ? 1 : -1; }
    if (wd.env) for (const b of this.world.blades) b.vel += wd.env * 20 * dt;
    for (let i = this.weather.length - 1; i >= 0; i--) {
      const w = this.weather[i];
      w.age += dt;
      if (wd.env) w.x += wd.env * 130 * dt;
      if (w.kicked && w.vy < 0 && w.y <= WC.groundY + 2) { w.y = WC.groundY + 2; w.vy = 0; w.vx = 0; w.sway = 0; w.spin = 0; w.g = 0; }
      if (w.g) { w.vy += w.g * dt; w.vx *= 0.985; if (w.vy < -50) w.g = 0; }
      if (w.age >= w.maxAge || w.y < WC.groundY - 4 && w.kind !== 'firefly' && w.y < 70) { this.weather.splice(i, 1); continue; }
      w.y += w.vy * dt;
      w.x += (w.vx + Math.sin(w.age * w.freq + w.phase) * w.sway) * dt;
      w.rot += w.spin * dt;
      if (w.kind === 'firefly') w.vy = Math.sin(w.age * 0.9 + w.phase) * 14;
    }
  },

  /** Footsteps kick up a bit of the season: petals, leaves, snow, pollen. */
  kickSeason(x, y, dir) {
    const L = this.world.layout;
    if (L.isOceanFloor || this.battle || this.weather.length > 140) return;
    for (let i = 0; i < 2; i++) {
      const w = { kind: L.season, x: x + rand(-6, 6), y: y + rand(2, 8), vx: -dir * rand(10, 50) + rand(-15, 15), vy: rand(50, 110), g: -rand(170, 230), sway: rand(10, 24), freq: rand(2, 4), spin: rand(-6, 6), phase: rand(0, 6.28), rot: rand(0, 6.28), age: 0, maxAge: rand(1.6, 2.6), size: 3, kicked: true };
      switch (L.season) {
        case 'spring': w.kind = 'petal'; w.size = rand(2.6, 4); break;
        case 'summer': w.kind = 'firefly'; w.size = rand(1.4, 2.2); w.g = 0; w.vy = 0; w.vx = rand(-20, 20); w.maxAge = rand(1.8, 2.8); break;
        case 'fall': w.kind = 'leaf'; w.size = rand(3, 4.6); w.hue = pick(['#e8661f', '#d9482b', '#f0a32b', '#b8431e']); break;
        case 'winter': w.kind = 'snow'; w.size = rand(1.6, 2.8); break;
      }
      this.weather.push(w);
    }
  },

  spawnSeasonal(season) {
    const w = { kind: season, x: rand(-20, W + 20), y: H - 10, vx: rand(-10, 10), vy: -30, sway: 20, freq: 2, spin: 0, phase: rand(0, 6.28), rot: rand(0, 6.28), age: 0, maxAge: 12, size: 3 };
    switch (season) {
      case 'spring': w.kind = 'petal'; w.vy = -rand(26, 46); w.sway = rand(18, 34); w.freq = rand(1.6, 2.8); w.spin = rand(-3, 3); w.size = rand(3, 5); w.maxAge = 14; break;
      case 'summer': w.kind = 'firefly'; w.y = rand(WC.groundY + 14, 330); w.vy = 0; w.vx = rand(-12, 12); w.sway = rand(10, 24); w.freq = rand(0.8, 1.6); w.maxAge = rand(6, 10); w.size = rand(1.8, 3); break;
      case 'fall': w.kind = 'leaf'; w.vy = -rand(36, 62); w.sway = rand(28, 50); w.freq = rand(1.8, 3.2); w.spin = rand(-4.5, 4.5); w.size = rand(3.6, 5.6); w.maxAge = 12; w.hue = pick(['#e8661f', '#d9482b', '#f0a32b', '#b8431e']); break;
      case 'winter': w.kind = 'snow'; w.vy = -rand(38, 74); w.sway = rand(10, 24); w.freq = rand(1.2, 2.4); w.size = rand(1.5, 3.4); w.maxAge = 11; break;
    }
    this.weather.push(w);
  },

  updateWildlife(dt) {
    const L = this.world.layout;
    if (!L.isOceanFloor && L.season !== 'winter') {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0 && this.birds.length < 4) {
        this.birdTimer = rand(4, 9);
        const dir = Math.random() < 0.5 ? 1 : -1;
        this.birds.push({ x: dir === 1 ? -20 : W + 20, y: rand(360, 480), vx: dir * rand(38, 64), phase: rand(0, 6.28), flap: rand(6.5, 9), scale: rand(0.8, 1.2) });
      }
    }
    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      b.x += b.vx * dt;
      if (b.x < -40 || b.x > W + 40) this.birds.splice(i, 1);
    }
    for (const f of this.world.fish) {
      f.x += f.vx * dt;
      if (f.dir > 0 && f.x > W + 36) f.x = -36;
      else if (f.dir < 0 && f.x < -36) f.x = W + 36;
    }
  },

  updateOceanVisuals(dt) {
    const L = this.world.layout;
    if (!L.isOceanFloor) return;
    this.oceanWave.step(dt);
    if (this.phase === 'playing') {
      this.oceanAmbientAccum += dt;
      if (this.oceanAmbientAccum >= 0.24) {
        this.oceanAmbientAccum = 0;
        this.spawnBubble(rand(24, W - 24), WC.groundY + rand(4, 24), rand(-10, 10), rand(36, 64), rand(1.8, 3.6));
      }
    }
  },

  /* ---------------- Pit hazards: random brief Water Geyser / Fire Pillar eruptions ---------------- */
  hasTrafficInsidePit(pit) {
    const minX = pit.x - 4, maxX = pit.x + pit.width + 4;
    for (const r of this.reds) if (r.landed && r.x + WC.redWidth > minX && r.x < maxX) return true;
    for (const f of this.flowers) if (f.landed && f.x + 26 > minX && f.x < maxX) return true;
    return false;
  },

  hazardBlocking(hz) {
    return hz.state === 'telegraph' || hz.state === 'erupting' || hz.jetTop > WC.groundY + 14;
  },

  hazardJetActive(hz) {
    return hz.state === 'erupting' || (hz.state === 'subsiding' && hz.jetTop > WC.groundY + 26);
  },

  /** Hop arc (in px above the ground) for something whose centre is at cx: lifts it over a pit gap, 0 elsewhere. */
  pitHopOffset(cx) {
    let best = 0;
    for (const pit of this.world.layout.pits) {
      const x0 = pit.x - 24, x1 = pit.x + pit.width + 24;
      if (cx > x0 && cx < x1) {
        const s = (cx - x0) / (x1 - x0);
        best = Math.max(best, 4 * s * (1 - s) * (22 + pit.width * 0.16));
      }
    }
    return best;
  },

  blockingPitAhead(x, width, walkDir) {
    const zones = [];
    for (const hz of this.world.hazards) if (this.hazardBlocking(hz)) zones.push(hz.pit);
    for (const q of this.world.pillars || []) if (q.state !== 'idle') zones.push(q);
    for (const pit of zones) {
      const hz = pit;
      if (walkDir < 0) {
        const edge = pit.x + pit.width;
        if (x >= edge - 6 && x <= edge + 18) return hz;
      } else {
        const right = x + width;
        if (right <= pit.x + 6 && right >= pit.x - 18) return hz;
      }
    }
    return null;
  },

  updatePitHazards(dt) {
    const hazards = this.world.hazards;
    const maxConcurrent = this.floorNum >= 4 ? 2 : 1;
    let active = hazards.filter(h => h.state !== 'idle').length + (this.world.pillars || []).filter(q => q.state !== 'idle').length;
    this.updatePillars(dt);

    for (const hz of hazards) {
      if (hz.wave) hz.wave.step(dt);

      if (this.phase === 'playing') {
        hz.timer -= dt;
        switch (hz.state) {
          case 'idle':
            hz.jetTop = 52;
            if (hz.timer <= 0) {
              if (active >= maxConcurrent) hz.timer = rand(0.7, 1.4);
              else if (this.hasTrafficInsidePit(hz.pit)) hz.timer = 0.35;
              else {
                hz.state = 'telegraph';
                hz.timer = WC.pitTelegraphDur;
                hz.eruptDur = rand(WC.pitEruptMin, WC.pitEruptMax);
                active++;
                this.audio.playPitTelegraph(hz.pit.kind === 'fire');
                if (hz.wave) hz.wave.splash(0.5, 95, 3);
              }
            }
            break;
          case 'telegraph': {
            const prog = clamp(1 - hz.timer / WC.pitTelegraphDur, 0, 1);
            hz.jetTop = 56 + prog * 34 + Math.sin(this.gameTime * 28) * 3.5;
            if (hz.timer <= 0) {
              hz.state = 'erupting';
              hz.timer = hz.eruptDur;
              if (hz.wave) hz.wave.splash(0.5, 155, 4);
              this.shake = Math.max(this.shake, 2.2);
              if (hz.pit.kind === 'water') this.audio.playGeyserErupt(); else this.audio.playFirePillarErupt();
            }
            break;
          }
          case 'erupting': {
            const elapsed = hz.eruptDur - hz.timer;
            const ease = easeOutCubic(elapsed / 0.16);
            hz.jetTop = 86 + (WC.pitJetMaxY - 86) * ease + Math.sin(this.gameTime * 20) * 5;
            if (hz.timer <= 0) { hz.state = 'subsiding'; hz.timer = WC.pitSubsideDur; }
            break;
          }
          case 'subsiding': {
            const f = clamp(hz.timer / WC.pitSubsideDur, 0, 1);
            hz.jetTop = 52 + (WC.pitJetMaxY - 52) * f * f;
            if (hz.timer <= 0) {
              hz.state = 'idle';
              hz.jetTop = 52;
              const speedUp = Math.min(1.4, Math.max(0, this.floorNum - 1) * 0.18);
              hz.timer = rand(Math.max(2.4, 3.8 - speedUp), Math.max(4.6, 7.2 - speedUp));
              active = Math.max(0, active - 1);
            }
            break;
          }
        }
      } else if (this.phase !== 'dying' && this.phase !== 'pitDead') {
        hz.state = 'idle';
        hz.jetTop = 52;
      }

      // Particles for telegraph / eruption + ambient bubbles/embers
      if (hz.state === 'telegraph' || hz.state === 'erupting') {
        hz.jetFxAccum += dt;
        const rate = hz.state === 'erupting' ? 0.055 : 0.11;
        if (hz.jetFxAccum >= rate) {
          hz.jetFxAccum = 0;
          const px = hz.pit.x + rand(10, hz.pit.width - 10);
          const py = hz.state === 'erupting' ? rand(WC.groundY + 12, Math.max(WC.groundY + 16, hz.jetTop)) : rand(58, 84);
          if (hz.pit.kind === 'water') {
            this.addFx({ k: 'dot', x: px, y: py, vx: rand(-75, 75), vy: rand(55, 155), g: -460, drag: 0.98, life: rand(0.35, 0.65), r: rand(2, 4.2),
              color: Math.random() < 0.5 ? 'rgba(184,245,255,0.88)' : 'rgba(46,194,250,0.85)' });
          } else {
            this.addFx({ k: 'dot', x: px, y: py, vx: rand(-68, 68), vy: rand(85, 180), g: -25, drag: 0.97, life: rand(0.32, 0.62), r: rand(2, 4),
              color: Math.random() < 0.5 ? 'rgba(255,235,82,0.96)' : 'rgba(255,107,20,0.92)' });
          }
        }
      }
      hz.fxAccum += dt;
      if (hz.pit.kind === 'water') {
        if (hz.fxAccum >= 0.34) {
          hz.fxAccum = 0;
          this.addFx({ k: 'bubble', x: hz.pit.x + rand(8, hz.pit.width - 8), y: rand(12, 36), vx: rand(-8, 8), vy: rand(24, 44), g: 10, drag: 0.99,
            life: rand(0.45, 0.75), r: rand(1.8, 3.4), color: 'rgba(191,245,255,0.72)' });
        }
      } else if (hz.fxAccum >= 0.14) {
        hz.fxAccum = 0;
        this.addFx({ k: 'dot', x: hz.pit.x + rand(6, hz.pit.width - 6), y: rand(26, 52), vx: rand(-22, 22), vy: rand(48, 95), g: -15, drag: 0.98,
          life: rand(0.45, 0.85), r: rand(1.6, 3), color: Math.random() < 0.5 ? 'rgba(255,224,71,0.95)' : 'rgba(255,107,20,0.92)' });
      }
    }
  },

  /** Option A penalty: -10, combo reset, invulnerability, outward knockback. */
  checkPitJetCollision() {
    const p = this.p;
    if (this.phase !== 'playing' || p.invuln > 0) return;
    const pr = { x: p.x + 2, y: p.y + 2, w: WC.playerWidth - 4, h: WC.playerHeight - 4 };
    const cx = p.x + WC.playerWidth / 2;
    for (const hz of this.world.hazards) {
      if (!this.hazardJetActive(hz)) continue;
      const pit = hz.pit;
      const jx = pit.x + 8, jw = Math.max(12, pit.width - 16);
      const jy = WC.groundY - 4, jh = Math.max(0, hz.jetTop - WC.groundY + 4);
      if (!(pr.x < jx + jw && pr.x + pr.w > jx && pr.y < jy + jh && pr.y + pr.h > jy)) continue;

      const pitCX = pit.x + pit.width / 2;
      let push = cx < pitCX ? -1 : 1;
      if (pit.x < 40) push = 1;
      if (pit.x + pit.width > W - 40) push = -1;

      if (p.state === 'hanging') {
        p.state = 'onGround';
        p.hangAnchored = false;
        p.hangAngle = 0; p.hangAngVel = 0;
        p.regrabCd = 0.25;
      }
      p.grounded = false;
      p.isJumping = false;
      p.onStairs = false;
      p.kbVX = push * 255;
      p.kbT = 0.28;
      p.vy = pit.kind === 'water' ? 245 : 265;

      this.score = Math.max(0, this.score - 10);
      this.cleanStreak = 0;
      p.sproutVel -= 6.5;
      this.syncCompanions(false);
      p.invuln = WC.invulnDuration;
      p.redFlash = 0.48;
      this.scoreBadTimer = 0.5;
      this.shake = 6.5;
      this.hitstop = 0.045;
      this.squash(1.32, 0.72);

      if (pit.kind === 'water') {
        this.spawnWaterSplashFX(cx, p.y + WC.playerHeight / 2, -120);
        this.audio.playWaterSplash();
        this.spawnCallout(cx, p.y + WC.playerHeight + 22, 'Splash! -10', '#6beaff');
      } else {
        this.spawnFireBurstFX(cx, p.y + WC.playerHeight / 2);
        this.audio.playFireBurn();
        this.spawnCallout(cx, p.y + WC.playerHeight + 22, 'Burn! -10', '#ff9433');
      }
      this.syncHud();
      return;
    }
  },

  /* ---------------- Red enemies ---------------- */
  spawnRed() {
    const dir = this.world.layout.dir;
    const spawnX = dir === 1 ? 842 : 118;
    const holeY = WC.groundCeilingY - 34;
    this.createBlackHole(spawnX, holeY, 24, false, () => {
      this.reds.push({
        x: spawnX - WC.redWidth / 2, y: holeY - WC.redHeight / 2, vx: 0, vy: -40,
        walkDir: -dir, landed: false, dropSpin: (Math.random() < 0.5 ? 1 : -1) * rand(7.5, 11), rot: 0,
        walkCycle: 0, dust: 0, sqX: 1, sqY: 1, waiting: false,
      });
    });
  },

  updateReds(dt) {
    const p = this.p;
    const L = this.world.layout;
    this.redTimer -= dt;
    if (this.redTimer <= 0 && !this.battle && !L.isGrove) { this.spawnRed(); this.redTimer = this.randomRedInterval(); }

    const pr = { x: p.x, y: p.y, w: WC.playerWidth, h: WC.playerHeight };
    for (let i = this.reds.length - 1; i >= 0; i--) {
      const r = this.reds[i];
      if (r.dead) {
        // flattened by a stomp: stay squashed for a moment, then vanish
        r.deadT += dt;
        r.sqX = 1.6; r.sqY = 0.2; r.vx = 0; r.waiting = false; r.y = Math.min(r.y, WC.groundY);
        if (r.deadT > 0.42) this.reds.splice(i, 1);
        continue;
      }
      r.sqX += (1 - r.sqX) * Math.min(1, dt * 14);
      r.sqY += (1 - r.sqY) * Math.min(1, dt * 14);

      if (!r.landed) {
        const prevY = r.y;
        r.vy += WC.gravity * dt;
        r.y += r.vy * dt;
        r.rot += r.dropSpin * dt;
        if (L.isOceanFloor && prevY >= WC.oceanWaterY && r.y < WC.oceanWaterY) {
          this.oceanWave.splash((r.x + WC.redWidth / 2) / W, -95, 2);
        }
        if (r.y <= WC.groundY) {
          r.y = WC.groundY; r.vy = 0; r.landed = true; r.rot = 0;
          r.vx = r.walkDir * WC.redWalkSpeed;
          r.sqX = 1.32; r.sqY = 0.72;
          this.spawnDust(r.x + WC.redWidth / 2, WC.groundY, 8, 'rgba(252,173,173,0.86)');
          this.disturbGrass(r.x + WC.redWidth / 2, 34, 5);
        }
      } else {
        const wasWaiting = r.waiting;
        const blockedByPit = !!this.blockingPitAhead(r.x, WC.redWidth, r.walkDir);
        const blockedByQueue = this.reds.some(o => {
          if (o === r || !o.landed || !o.waiting || o.walkDir !== r.walkDir) return false;
          const gap = r.walkDir < 0 ? (r.x - (o.x + WC.redWidth)) : (o.x - (r.x + WC.redWidth));
          return gap >= -4 && gap <= 10;
        });
        r.waiting = blockedByPit || blockedByQueue;
        if (r.waiting) {
          if (!wasWaiting) { r.sqX = 1.16; r.sqY = 0.86; }
          r.y = WC.groundY; r.air = false;
        } else {
          if (wasWaiting) { r.sqX = 0.88; r.sqY = 1.15; }
          r.x += r.vx * dt;
          const hop = this.pitHopOffset(r.x + WC.redWidth / 2);
          r.y = WC.groundY + hop;
          if (hop > 0.5) { if (!r.air) { r.air = true; r.sqX = 0.84; r.sqY = 1.22; } }
          else if (r.air) { r.air = false; r.sqX = 1.28; r.sqY = 0.78; this.spawnDust(r.x + WC.redWidth / 2, WC.groundY, 6, 'rgba(252,173,173,0.86)'); }
          if (!r.air) r.walkCycle += dt * 14;
          r.dust += dt;
          if (r.dust >= 0.24 && !r.air) {
            r.dust = 0;
            this.spawnDust(r.x + WC.redWidth / 2 - r.walkDir * 8, WC.groundY + 1, 1, 'rgba(250,184,184,0.6)');
          }
          this.disturbGrass(r.x + WC.redWidth / 2, 18, r.walkDir * 1.8);
        }
      }

      if (r.x < -WC.redWidth - 14 || r.x > W + 14) { this.reds.splice(i, 1); continue; }

      if (pr.x < r.x + WC.redWidth && pr.x + pr.w > r.x && pr.y < r.y + WC.redHeight && pr.y + pr.h > r.y) {
        // Drop (or jump) onto the little red man from above to squash it!
        const stomp = p.state !== 'hanging' && !p.onStairs && !p.grounded && p.vy < -10 && p.y >= r.y + 4;
        if (stomp) { this.stompRed(r); continue; }
        if (this.battle) { if (p.invuln <= 0) this.hurtPlayerInBattle(r.x + WC.redWidth / 2); }
        else if (p.invuln <= 0) this.applyHit('-10');
      }
    }
  },

  stompRed(r) {
    const p = this.p;
    r.dead = true; r.deadT = 0; r.landed = true; r.waiting = false; r.air = false;
    r.y = WC.groundY;
    this.cleanStreak++;
    const gain = Math.round(10 * this.comboMultiplier);
    this.score += gain;
    this.scoreGoodTimer = 0.55;
    // bounce the little green man back up
    p.vy = 360; p.grounded = false; p.coyote = 0;
    p.happyEye = 0.6; p.goodFlash = 0.2; p.sproutVel += 6;
    p.invuln = Math.max(p.invuln, 0.35);
    this.squash(0.78, 1.28);
    this.hitstop = 0.05;
    this.shake = Math.max(this.shake, 3.4);
    const rx = r.x + WC.redWidth / 2, ry = WC.groundY + 8;
    this.spawnDust(rx, WC.groundY, 14, 'rgba(250,120,120,0.9)');
    this.spawnSparkles(rx, ry, '#ff6b6b', 14);
    this.spawnRing(rx, WC.groundY + 4, 'rgba(255,255,255,0.9)', 38);
    this.spawnCallout(p.x + WC.playerWidth / 2, p.y + WC.playerHeight + 26, `💥 Squash! +${gain}${this.comboTag()}`, '#ffd23f');
    this.syncCompanions(false);
    for (const c of this.companions) c.triggerHappy(0.7);
    this.audio.playLand(1.7);
    this.audio.playJump();
    this.syncHud();
  },

  /* ---------------- Golden flower men ---------------- */
  spawnFlower() {
    const dir = this.world.layout.dir;
    const spawnX = dir === 1 ? 824 : 136;
    const holeY = WC.groundCeilingY - 34;
    this.createBlackHole(spawnX, holeY, 23, true, () => {
      this.flowers.push({
        x: spawnX - 13, y: holeY - 14, vx: 0, vy: -40, walkDir: -dir, landed: false,
        dropSpin: rand(6.5, 9.5), rot: 0, walkCycle: 0, sparkle: 0, sqX: 1, sqY: 1, waiting: false, crown: 0,
      });
    });
  },

  updateFlowers(dt) {
    const p = this.p;
    const L = this.world.layout;
    this.flowerTimer -= dt;
    if (this.flowerTimer <= 0 && !this.battle && !L.isGrove) { this.spawnFlower(); this.flowerTimer = rand(4.5, 7.8); }

    const pr = { x: p.x, y: p.y, w: WC.playerWidth, h: WC.playerHeight };
    for (let i = this.flowers.length - 1; i >= 0; i--) {
      const f = this.flowers[i];
      f.sqX += (1 - f.sqX) * Math.min(1, dt * 14);
      f.sqY += (1 - f.sqY) * Math.min(1, dt * 14);
      f.crown += dt * 2.6;

      if (!f.landed) {
        const prevY = f.y;
        f.vy += WC.gravity * dt;
        f.y += f.vy * dt;
        f.rot += f.dropSpin * dt;
        if (L.isOceanFloor && prevY >= WC.oceanWaterY && f.y < WC.oceanWaterY) this.oceanWave.splash((f.x + 13) / W, -85, 2);
        if (f.y <= WC.groundY) {
          f.y = WC.groundY; f.vy = 0; f.landed = true; f.rot = 0;
          f.vx = f.walkDir * WC.flowerWalkSpeed;
          f.sqX = 1.30; f.sqY = 0.74;
          this.spawnDust(f.x + 13, WC.groundY, 8, 'rgba(255,235,115,0.9)');
          this.disturbGrass(f.x + 13, 32, 4.8);
        }
      } else {
        const wasWaiting = f.waiting;
        const blockedByPit = !!this.blockingPitAhead(f.x, 26, f.walkDir);
        const blockedByQueue = this.flowers.some(o => {
          if (o === f || !o.landed || !o.waiting || o.walkDir !== f.walkDir) return false;
          const gap = f.walkDir < 0 ? (f.x - (o.x + 26)) : (o.x - (f.x + 26));
          return gap >= -4 && gap <= 10;
        });
        f.waiting = blockedByPit || blockedByQueue;
        if (f.waiting) {
          if (!wasWaiting) { f.sqX = 1.18; f.sqY = 0.84; }
          f.y = WC.groundY; f.air = false;
        } else {
          if (wasWaiting) { f.sqX = 0.86; f.sqY = 1.18; }
          f.x += f.vx * dt;
          const hop = this.pitHopOffset(f.x + 13);
          f.y = WC.groundY + hop;
          if (hop > 0.5) { if (!f.air) { f.air = true; f.sqX = 0.84; f.sqY = 1.22; } }
          else if (f.air) { f.air = false; f.sqX = 1.26; f.sqY = 0.8; this.spawnDust(f.x + 13, WC.groundY, 6, 'rgba(255,235,115,0.9)'); }
          if (!f.air) f.walkCycle += dt * 11.5;
          f.sparkle += dt;
          if (f.sparkle >= 0.22) {
            f.sparkle = 0;
            this.addFx({ k: 'dot', x: f.x + 13 + rand(-6, 6), y: f.y + rand(8, 24), vx: rand(-18, 18), vy: rand(15, 40), g: 25, drag: 0.97,
              life: rand(0.35, 0.6), r: rand(1.5, 2.8), color: 'rgba(255,230,77,0.92)' });
          }
          this.disturbGrass(f.x + 13, 18, f.walkDir * 1.6);
        }
      }

      if (f.x < -40 || f.x > W + 40) { this.flowers.splice(i, 1); continue; }

      // Eat the golden flower man!
      if (pr.x < f.x + 28 && pr.x + pr.w > f.x - 2 && pr.y < f.y + 30 && pr.y + pr.h > f.y) {
        const fx = f.x + 13, fy = f.y + 15;
        this.flowers.splice(i, 1);
        this.cleanStreak++;
        const gain = Math.round(15 * this.comboMultiplier);
        this.score += gain;
        this.scoreGoodTimer = 0.55;
        p.goodFlash = 0.42;
        p.happyEye = 0.65;
        p.chomp = 0.24;
        p.sproutVel += 5.0;
        p.invuln = Math.max(p.invuln, 0.28);
        this.squash(1.30, 0.76);
        this.syncCompanions(false);
        for (const c of this.companions) c.triggerHappy(0.75);
        this.spawnPetals(fx, fy, 20);
        this.spawnSparkles(fx, fy, '#ffeb5c', 14);
        this.spawnRing(fx, fy, 'rgba(255,219,56,0.9)', 40);
        this.spawnCallout(p.x + WC.playerWidth / 2, p.y + WC.playerHeight + 24, `✿ +${gain}${this.comboTag()}`, '#ffe642');
        this.audio.playEatFlowerChime();
        this.syncHud();
      }
    }
  },
};
