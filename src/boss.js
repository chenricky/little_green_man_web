import { FloorLayout, W, WC, rand, SKY_THEMES, clamp } from './level.js';
import { Game } from './game.js';

/* Little Green Man (Web) — Big Boss: random roaming boss (floor 3+), 1-on-1 axe battle arena, return to the same floor.
   Controls in battle: single Space = jump, double Space = axe swing (there is no ceiling, so "hang" is unused). */

export const BOSS = {
  minFloor: 3,          // boss can only appear after the player has advanced above floor 2
  chance: 0.45,         // per eligible floor
  pity: 3,              // ...and guaranteed on the 3rd eligible floor in a row without one
  delayMin: 1.0,        // seconds after the floor starts: early enough that the player has not left the floor yet
  delayMax: 2.4,
  w: 64, h: 76,
  hp: 10,
  walkSpeed: 62,
  hearts: 3,
  axeDur: 0.42,         // total swing time
  axeActiveFrom: 0.07,
  axeActiveTo: 0.26,
  axeReach: 62,
};

/* Arena layout: one flat open-air floor, no pits, no stones, no second floor / ceiling / stairs. */
FloorLayout.buildArena = function (floorNum, season) {
  const L = new FloorLayout();
  L.floorNum = floorNum;
  L.isOdd = true; L.dir = 1;
  L.isOceanFloor = false; L.isArena = true; L.hills = [];
  L.season = season || 'spring';
  L.pits = [];
  L.pillars = [];
  L.groundSegments = [{ x: 0, width: W }];
  L.stones = [];
  // Unused structures are parked far off-screen so existing code that reads them stays harmless.
  L.secondFloor = { x: -4000, bottomY: WC.groundCeilingY, width: 10, height: WC.secondFloorThickness };
  L.ceilingBeam = { x: -4000, bottomY: WC.groundCeilingY, width: 10, height: 10 };
  L.stairs = { x: -4000, width: 10, bottomY: WC.groundY, topY: WC.secondFloorY };
  L.spawnX = 120;
  return L;
};

export const bossMethods = {

  initBoss() {
    this.roamBoss = null;
    this.bossTimer = null;
    this.battle = null;
    this.waves = [];
    this.hearts = BOSS.hearts;
    this.noBossFloor = -1;
    this.fadeIn = 0;
  },

  /* Called whenever a floor starts: maybe schedule a roaming boss (never on floors 1-2, never underwater). */
  rollBoss() {
    this.roamBoss = null;
    this.bossTimer = null;
    if (this.floorNum < BOSS.minFloor || this.world.layout.isOceanFloor || this.world.layout.isGrove || this.noBossFloor === this.floorNum) return;
    this.bossDryFloors = (this.bossDryFloors || 0) + 1;
    if (Math.random() < BOSS.chance || this.bossDryFloors >= BOSS.pity) {
      // appear early in the floor (it used to wait 7-15 s, by then the player had usually already climbed the stairs)
      this.bossTimer = rand(BOSS.delayMin, BOSS.delayMax);
    }
  },

  /** Debug / test helper: make a boss show up right now. */
  forceBoss() { if (this.phase === 'playing' && !this.battle) this.bossTimer = 0.01; },

  makeBoss(x, y) {
    return {
      x, y, w: BOSS.w, h: BOSS.h, vx: 0, vy: 0, facing: -1, hp: BOSS.hp, maxHp: BOSS.hp,
      state: 'drop', t: 0, flash: 0, hitCd: 0, sqX: 1, sqY: 1, walkCycle: 0, tele: 0, phase2: false,
      air: false, dead: false, deadT: 0, bodyH: BOSS.h,
    };
  },

  /* ---------------- Roaming boss (before the fight) ---------------- */
  updateBossRoam(dt) {
    const p = this.p, L = this.world.layout;
    if (this.fadeIn > 0) this.fadeIn = Math.max(0, this.fadeIn - dt / 0.45);
    if (this.skyFade && !this.battle && !this.transition) { this.skyFade.t += dt / 0.9; if (this.skyFade.t >= 1) this.skyFade = null; }   // finish the sky cross-fade after leaving the arena
    if (this.battle || L.isArena) return;

    if (this.bossTimer !== null) {
      this.bossTimer -= dt;
      if (this.bossTimer <= 0) { this.bossTimer = null; this.spawnRoamBoss(); }
    }
    const b = this.roamBoss;
    if (!b) return;

    b.sqX += (1 - b.sqX) * Math.min(1, dt * 12);
    b.sqY += (1 - b.sqY) * Math.min(1, dt * 12);
    if (b.state === 'drop') {
      b.vy += WC.gravity * dt; b.y += b.vy * dt;
      if (b.y <= this.groundH(b.x)) {
        b.y = this.groundH(b.x); b.vy = 0; b.state = 'walk'; b.sqX = 1.35; b.sqY = 0.7;
        this.shake = Math.max(this.shake, 6); this.audio.playLand(1.6);
        this.spawnDust(b.x, this.groundH(b.x), 16, 'rgba(190,150,255,0.8)');
      }
    } else {
      // walk across the floor like the little reds do, waiting at erupting pits and hopping over idle ones
      const blocked = !!this.blockingPitAhead(b.x - b.w / 2, b.w, b.walkDir);
      if (!blocked) {
        b.x += b.walkDir * BOSS.walkSpeed * dt;
        b.walkCycle += dt * 8;
        const hop = this.pitHopOffset(b.x) * 1.15;
        b.y = this.groundH(b.x) + hop;
        b.air = hop > 0.5;
      } else { b.y = this.groundH(b.x); b.air = false; }
      b.facing = b.walkDir;
      if (b.x < -b.w || b.x > W + b.w) { this.roamBoss = null; return; }
    }

    // Meeting the boss starts the 1-on-1 battle (not while climbing stairs or hanging from the ceiling)
    if (b.state === 'walk' && !p.onStairs && p.state !== 'hanging' && this.phase === 'playing') {
      const pcx = p.x + WC.playerWidth / 2;
      if (Math.abs(pcx - b.x) < b.w * 0.5 + 8 && p.y < b.y + b.h * 0.9 && p.y + WC.playerHeight > b.y) this.startBattle();
    }
  },

  spawnRoamBoss() {
    const L = this.world.layout, dir = L.dir, p = this.p;
    this.bossDryFloors = 0;
    // drop in ahead of the player (on solid ground, between them and the stairs) and walk toward them
    const pc = p.x + WC.playerWidth / 2;
    const cands = [330, 260, 400, 200, 460].map((d) => pc + dir * d)
      .filter((x) => x > 110 && x < W - 110 && L.isOverSolidGround(x - 36, 72));
    const spawnX = cands.length ? cands[0] : (dir === 1 ? 842 : 118);
    const holeY = WC.groundCeilingY - 50;
    this.spawnCallout(W / 2, 400, '⚠ BIG BOSS!', '#ff6b6b');
    this.audio.playBossRoar();
    this.shake = Math.max(this.shake, 3);
    this.createBlackHole(spawnX, holeY, 58, false, () => {
      this.roamBoss = this.makeBoss(spawnX, holeY - BOSS.h / 2);
      this.roamBoss.walkDir = -dir;
      this.roamBoss.facing = -dir;
      this.roamBoss.vy = -40;
    });
  },

  /* ---------------- Battle flow ---------------- */
  startBattle() {
    const p = this.p;
    const saved = {
      world: this.world, x: p.x, y: p.y, facing: p.facing, floorNum: this.floorNum,
      sky: this.world.skyTheme,
    };
    this.roamBoss = null; this.bossTimer = null;
    this.battle = { state: 'in', t: 0, swapped: false, saved, boss: null, fade: 0, banner: 0, locked: true, hurtT: 0 };
    this.hearts = BOSS.hearts;
    this.waves = [];
    this.audio.playBossRoar();
    this.hitstop = 0.08; this.shake = 6;
  },

  enterArena() {
    const b = this.battle, p = this.p;
    const saved = b.saved;
    this.reds = []; this.flowers = []; this.blackHoles = []; this.fx = [];
    const layout = FloorLayout.buildArena(saved.floorNum, saved.world.layout.season);
    const arena = this.buildWorld(layout);
    arena.skyTheme = SKY_THEMES[3];
    this.world = arena;
    this.skyFade = { from: saved.sky, to: arena.skyTheme, t: 0 };
    p.x = 110; p.y = WC.groundY; p.vx = 0; p.vy = 0; p.grounded = true; p.state = 'onGround';
    p.onStairs = false; p.facing = 1; p.axe = null; p.kbT = 0;
    this.syncCompanions(true);
    b.boss = this.makeBoss(W - 150, 520);
    b.boss.facing = -1;
    b.swapped = true;
  },

  leaveArena() {
    const b = this.battle, p = this.p, saved = b.saved;
    this.reds = []; this.flowers = []; this.blackHoles = []; this.fx = []; this.waves = [];
    this.world = saved.world;
    this.skyFade = { from: SKY_THEMES[3], to: saved.sky, t: 0 };
    p.x = saved.x; p.y = saved.y; p.vx = 0; p.vy = 0; p.facing = saved.facing; p.axe = null;
    p.grounded = false; p.state = 'onGround'; p.onStairs = false; p.kbT = 0;
    p.invuln = 1.6;
    this.redTimer = this.randomRedInterval();
    this.flowerTimer = rand(2.6, 5.2);
    this.syncCompanions(true);
    this.noBossFloor = saved.floorNum;
    this.battle = null;
    this.fadeIn = 1;   // fade back in from black
  },

  /** Player lost all hearts: leave the arena and fall into the normal "die -> respawn same floor" flow. */
  battleLost() {
    const b = this.battle;
    if (!b) return;
    this.leaveArena();
    this.noBossFloor = this.floorNum;
    this.beginDying('boss');
  },

  hurtPlayerInBattle(fromX) {
    const p = this.p;
    if (!this.battle || p.invuln > 0) return;
    this.hearts--;
    p.invuln = 1.25; p.redFlash = 0.48;
    const dir = (p.x + WC.playerWidth / 2) >= fromX ? 1 : -1;
    p.kbVX = dir * 300; p.kbT = 0.28; p.vy = 210; p.grounded = false;
    this.cleanStreak = 0;
    this.shake = 7; this.hitstop = 0.06;
    this.squash(1.3, 0.74);
    const cx = p.x + WC.playerWidth / 2;
    this.spawnRing(cx, p.y + WC.playerHeight / 2, 'rgba(250,82,82,0.85)', 36);
    this.spawnSparkles(cx, p.y + WC.playerHeight / 2, '#fa6161', 12);
    this.spawnCallout(cx, p.y + WC.playerHeight + 22, '💔', '#f55252');
    this.audio.playHitWrong();
    if (this.hearts <= 0) this.beginEnding('lose');
  },

  /* ---------------- Axe ---------------- */
  axeSwing() {
    const b = this.battle, p = this.p;
    if (!(b && b.state === 'fight') && !this.isGrove()) return;
    if (p.axe && p.axe.t < p.axe.dur * 0.62) return;   // can't spam: finish most of the swing first
    p.axe = { t: 0, dur: BOSS.axeDur, hit: false, dir: p.facing };
    // A double tap starts with the first tap's jump: on the ground, cancel the hop so it reads as a standing swing.
    if (p.y - WC.groundY < 46 && p.vy > 0) { p.vy = -40; p.isJumping = false; p.jumpHold = 0; p.flip = null; }
    this.squash(1.14, 0.88);
    this.audio.playAxeSwing();
  },

  axeHitBox() {
    const p = this.p, ax = p.axe;
    if (!ax) return null;
    const cx = p.x + WC.playerWidth / 2, f = ax.dir;
    return { x0: f > 0 ? cx - 6 : cx - BOSS.axeReach, x1: f > 0 ? cx + BOSS.axeReach : cx + 6, y0: p.y - 8, y1: p.y + WC.playerHeight + 16 };
  },

  /* ---------------- Battle update (runs every frame while this.battle is set) ---------------- */
  updateBattle(dt) {
    const b = this.battle, p = this.p;
    if (!b) return;
    b.t += dt;
    if (this.skyFade) { this.skyFade.t += dt / 0.9; if (this.skyFade.t >= 1) this.skyFade = null; }
    if (p.axe) { p.axe.t += dt; if (p.axe.t >= p.axe.dur) p.axe = null; }
    if (b.state !== 'fight') p.invuln = Math.max(p.invuln, 0.3);

    // ---- intro: fade out -> swap to the arena -> fade in -> boss drops in -> banner -> fight ----
    if (b.state === 'in') {
      b.fade = clamp(b.t / 0.45, 0, 1);
      if (b.t >= 0.45 && !b.swapped) this.enterArena();
      if (b.t >= 0.45) {
        b.fade = clamp(1 - (b.t - 0.45) / 0.45, 0, 1);
        this.updateBossBody(dt, true);
        if (b.t >= 0.75 && !b.bannerShown) { b.bannerShown = true; this.audio.playBossRoar(); }
        b.banner = (b.t > 0.75 && b.t < 2.2) ? 1 : 0;
        if (b.t >= 2.2) { b.state = 'fight'; b.locked = false; b.banner = 0; b.boss.state = 'idle'; b.boss.t = 0.5; }
      }
      return;
    }

    if (b.state === 'fight') {
      this.updateBossBody(dt, false);
      this.updateWaves(dt);
      this.updateAxeHits(dt);
      this.updateBossContact();
      return;
    }

    if (b.state === 'won') {
      b.wt += dt;
      this.updateBossBody(dt, false);
      if (b.wt < 1.5) {
        b.fade = 0;
      } else if (b.wt < 1.95) {
        b.fade = clamp((b.wt - 1.5) / 0.45, 0, 1);
      } else {
        if (b.swapped) { b.swapped = false; this.leaveArena(); }
      }
      return;
    }
  },

  /* ---------------- Boss body / AI ---------------- */
  updateBossBody(dt, intro) {
    const b = this.battle, o = b.boss, p = this.p;
    if (!o) return;
    o.sqX += (1 - o.sqX) * Math.min(1, dt * 12);
    o.sqY += (1 - o.sqY) * Math.min(1, dt * 12);
    if (o.flash > 0) o.flash = Math.max(0, o.flash - dt);
    if (o.hitCd > 0) o.hitCd = Math.max(0, o.hitCd - dt);
    o.t -= dt;
    const pcx = p.x + WC.playerWidth / 2;
    const toward = pcx >= o.x ? 1 : -1;

    const land = (power) => {
      o.y = WC.groundY; o.vy = 0; o.air = false;
      o.sqX = 1.4; o.sqY = 0.68;
      this.shake = Math.max(this.shake, power);
      this.audio.playLand(1.7);
      this.spawnDust(o.x, WC.groundY, 16, 'rgba(190,150,255,0.8)');
      this.spawnRing(o.x, WC.groundY + 3, 'rgba(255,255,255,0.7)', 54);
    };

    switch (o.state) {
      case 'drop':
        o.vy += WC.gravity * dt; o.y += o.vy * dt;
        if (o.y <= WC.groundY) { land(7); o.state = intro ? 'idle' : 'idle'; o.t = 0.4; }
        break;

      case 'idle': {
        o.facing = toward;
        o.x = clamp(o.x + toward * 34 * dt * (Math.abs(pcx - o.x) > 90 ? 1 : 0), 50, W - 50);
        o.walkCycle += dt * 6;
        if (intro) break;
        if (o.t <= 0) this.pickBossAttack(o);
        break;
      }

      case 'tele_slam':
        o.facing = toward;
        o.sqY = 0.8 + Math.sin(this.gameTime * 40) * 0.02; o.sqX = 1.14;
        if (o.t <= 0) { o.state = 'slam_air'; o.vy = 640; o.vx = clamp((pcx - o.x) * 1.5, -250, 250); o.air = true; this.audio.playBossRoar(); o.sqX = 0.84; o.sqY = 1.25; }
        break;

      case 'slam_air':
        o.vy += WC.gravity * dt; o.y += o.vy * dt; o.x = clamp(o.x + o.vx * dt, 50, W - 50);
        if (o.vy < 0 && o.y <= WC.groundY) {
          land(9);
          this.waves.push({ x: o.x, dir: -1, speed: 255, life: 1.7 }, { x: o.x, dir: 1, speed: 255, life: 1.7 });
          o.state = 'recover'; o.t = o.phase2 ? 0.55 : 0.85;
        }
        break;

      case 'tele_dash':
        o.facing = toward;
        o.sqX = 1.2; o.sqY = 0.74;
        o.x += Math.sin(this.gameTime * 70) * 0.6;
        if (o.t <= 0) { o.state = 'dash'; o.t = 1.0; o.vx = o.facing * (o.phase2 ? 470 : 400); this.audio.playBossRoar(); }
        break;

      case 'dash': {
        o.x += o.vx * dt;
        o.sqX = 1.25; o.sqY = 0.55; o.bodyH = BOSS.h * 0.55;
        o.walkCycle += dt * 30;
        if (Math.random() < dt * 30) this.spawnDust(o.x - Math.sign(o.vx) * 24, WC.groundY, 1, 'rgba(210,190,255,0.8)');
        const wall = o.x <= 50 || o.x >= W - 50;
        if (wall || o.t <= 0) {
          o.x = clamp(o.x, 50, W - 50);
          if (wall) { this.shake = Math.max(this.shake, 8); this.audio.playLand(1.8); this.spawnRing(o.x, WC.groundY + 20, 'rgba(255,255,255,0.7)', 46); }
          o.state = 'recover'; o.t = o.phase2 ? 0.6 : 0.9; o.vx = 0; o.bodyH = BOSS.h;
        }
        break;
      }

      case 'tele_summon':
        o.facing = toward;
        o.sqY = 1.18; o.sqX = 0.9;
        if (o.t <= 0) {
          for (let i = 0; i < 2; i++) {
            const sx = clamp(pcx + (i ? 150 : -150) + rand(-40, 40), 60, W - 60);
            this.reds.push({
              x: sx - WC.redWidth / 2, y: 500 + i * 40, vx: 0, vy: -40, walkDir: Math.random() < 0.5 ? 1 : -1, landed: false,
              dropSpin: (Math.random() < 0.5 ? 1 : -1) * rand(7.5, 11), rot: 0, walkCycle: 0, dust: 0, sqX: 1, sqY: 1, waiting: false,
            });
          }
          this.audio.playBossRoar();
          o.state = 'recover'; o.t = 0.8;
        }
        break;

      case 'recover':
        o.bodyH = BOSS.h;
        if (o.t <= 0) { o.state = 'idle'; o.t = o.phase2 ? rand(0.35, 0.7) : rand(0.7, 1.2); }
        break;

      case 'dying':
        o.deadT += dt;
        o.sqX = 1 + Math.sin(o.deadT * 40) * 0.06; o.sqY = 1 - o.deadT * 0.25;
        if (Math.random() < dt * 40) {
          this.spawnSparkles(o.x + rand(-26, 26), o.y + rand(6, 66), Math.random() < 0.5 ? '#ffd23f' : '#ff6b6b', 6);
          this.spawnDust(o.x + rand(-26, 26), o.y + rand(6, 66), 2, 'rgba(255,220,150,0.9)');
        }
        this.shake = Math.max(this.shake, 3);
        // the "photo" of the victory: mid-explosion, while the boss is still on screen
        if (o.deadT >= 0.45 && !b.snapTaken) { b.snapTaken = true; this.requestSnapshot(); }
        if (o.deadT > 1.3 && b.state === 'fight') this.bossDefeated();
        break;
    }
    o.x = clamp(o.x, 40, W - 40);
  },

  pickBossAttack(o) {
    const opts = ['slam', 'dash'];
    if (o.phase2) opts.push('summon', 'slam', 'dash');
    // avoid repeating the same attack twice in a row
    const choices = opts.filter((k) => k !== o.last);
    const k = choices[Math.floor(Math.random() * choices.length)];
    o.last = k;
    if (k === 'slam') { o.state = 'tele_slam'; o.t = o.phase2 ? 0.55 : 0.75; }
    else if (k === 'dash') { o.state = 'tele_dash'; o.t = o.phase2 ? 0.5 : 0.7; }
    else { o.state = 'tele_summon'; o.t = 0.85; }
    this.audio.playBossTelegraph();
  },

  updateWaves(dt) {
    const p = this.p;
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.x += w.dir * w.speed * dt;
      w.life -= dt;
      if (Math.random() < dt * 40) this.spawnDust(w.x, WC.groundY + 2, 1, 'rgba(210,175,255,0.8)');
      const pcx = p.x + WC.playerWidth / 2;
      if (Math.abs(pcx - w.x) < 20 && p.y < WC.groundY + 18 && p.invuln <= 0) this.hurtPlayerInBattle(w.x);
      if (this.waves[i] !== w) break;   // a hit can end the fight and clear the list
      if (w.life <= 0 || w.x < -30 || w.x > W + 30) this.waves.splice(i, 1);
    }
  },

  bossBodyRect(o) {
    return { x0: o.x - o.w * 0.42, x1: o.x + o.w * 0.42, y0: o.y, y1: o.y + o.bodyH * 0.92 };
  },

  updateAxeHits(dt) {
    const b = this.battle, o = b.boss, p = this.p, ax = p.axe;
    if (!ax || o.dead || o.state === 'dying') return;
    if (ax.t < BOSS.axeActiveFrom || ax.t > BOSS.axeActiveTo) return;
    const hb = this.axeHitBox();
    // little reds die to the axe too
    for (const r of this.reds) {
      if (r.dead) continue;
      if (hb.x0 < r.x + WC.redWidth && hb.x1 > r.x && hb.y0 < r.y + WC.redHeight && hb.y1 > r.y) {
        r.dead = true; r.deadT = 0; r.landed = true; r.waiting = false; r.air = false; r.y = Math.min(r.y, WC.groundY);
        this.spawnDust(r.x + 13, r.y + 12, 8, 'rgba(250,120,120,0.9)');
        this.spawnSparkles(r.x + 13, r.y + 12, '#ff6b6b', 8);
        this.audio.playBossHit();
      }
    }
    if (ax.hit || o.hitCd > 0) return;
    const br = this.bossBodyRect(o);
    if (hb.x0 < br.x1 && hb.x1 > br.x0 && hb.y0 < br.y1 && hb.y1 > br.y0) {
      ax.hit = true;
      this.damageBoss(1, ax.dir);
    }
  },

  damageBoss(n, dir) {
    const o = this.battle.boss;
    if (o.state === 'dying') return;
    o.hp = Math.max(0, o.hp - n);
    o.flash = 0.2; o.hitCd = 0.16;
    o.sqX = 1.22; o.sqY = 0.82;
    if (o.state === 'idle' || o.state === 'recover') o.x = clamp(o.x + dir * 12, 50, W - 50);
    this.hitstop = 0.07; this.shake = Math.max(this.shake, 5);
    this.spawnRing(o.x, o.y + o.h * 0.55, 'rgba(255,255,255,0.9)', 40);
    this.spawnSparkles(o.x, o.y + o.h * 0.55, '#ffe066', 14);
    this.spawnCallout(o.x, o.y + o.h + 22, `-${n}`, '#ffd23f');
    this.audio.playBossHit();
    if (!o.phase2 && o.hp <= o.maxHp / 2) {
      o.phase2 = true;
      this.spawnCallout(W / 2, 420, '🔥 BOSS IS ANGRY!', '#ff8f3f');
      this.audio.playBossRoar();
      this.shake = 8;
    }
    if (o.hp <= 0) {
      o.state = 'dying'; o.deadT = 0; o.dead = true; o.bodyH = BOSS.h;
      this.audio.playBossDie();
      this.waves = [];
    }
  },

  updateBossContact() {
    const b = this.battle, o = b.boss, p = this.p;
    if (o.state === 'dying' || o.state === 'drop') return;
    const br = this.bossBodyRect(o);
    const pr = { x0: p.x + 3, x1: p.x + WC.playerWidth - 3, y0: p.y, y1: p.y + WC.playerHeight };
    if (pr.x0 < br.x1 && pr.x1 > br.x0 && pr.y0 < br.y1 && pr.y1 > br.y0) {
      // stomping the boss's head from above hurts it and bounces the player (like the little reds)
      if (!p.grounded && p.vy < -40 && p.y >= br.y1 - 20 && o.hitCd <= 0) {
        p.vy = 380; p.grounded = false;
        this.damageBoss(1, 0);
        this.squash(0.8, 1.26);
        return;
      }
      if (p.invuln <= 0) this.hurtPlayerInBattle(o.x);
    }
  },

  bossDefeated() {
    const b = this.battle, p = this.p;
    const gain = Math.round(100 * this.comboMultiplier);
    b.gain = gain;
    this.score += gain;
    this.cleanStreak += 3;
    this.scoreGoodTimer = 0.8;
    p.happyEye = 1.2; p.goodFlash = 0.5; p.invuln = 3;
    this.hearts = BOSS.hearts;
    this.spawnCallout(W / 2, 360, `🏆 BOSS DEFEATED!  +${gain}`, '#ffe642');
    this.spawnPetals(b.boss.x, b.boss.y + 40, 40);
    this.spawnSparkles(b.boss.x, b.boss.y + 40, '#ffeb5c', 28);
    this.audio.playFloorAdvanceChime();
    this.beginEnding('win');
    this.syncHud();
  },

  /* ---------------- Ending snapshot: a photo of the final moment, shown before returning to the game ---------------- */
  requestSnapshot() { this.snapReq = true; this.endingSnap = null; },

  beginEnding(kind) {
    const b = this.battle;
    if (!b || b.state === 'ending') return;
    b.state = 'ending'; b.endKind = kind; b.endT = 0;
    this.clearInputs();
    if (kind === 'lose') { this.requestSnapshot(); this.waves = []; }   // freeze this very moment
    this.audio.playShutter();
  },

  /** Called when the player taps the card or it times out: carry on with the normal win / lose flow. */
  finishEnding() {
    const b = this.battle;
    if (!b || b.state !== 'ending') return;
    this.endingSnap = null; this.snapReq = false;
    if (b.endKind === 'win') { b.state = 'won'; b.wt = 0; }
    else this.battleLost();
  },
};
