import { WaterWaveSim, FloorLayout, WC, clamp, rand, H, easeOutBack, easeOutCubic, W, seasonForFloor } from './level.js';
import { BOSS, bossMethods } from './boss.js';
import { worldMethods } from './world.js';
import { groveMethods } from './grove.js';
import { pillarMethods } from './pillar.js';
import { companionMethods } from './companions.js';
import { renderMethods } from './render.js';
import { render3dMethods } from './render3d.js';
import { critterMethods } from './critters.js';
import { lanternMethods } from './lantern.js';

/* Little Green Man (Web) — core game state, input, player physics, floor flow. (Normal mode, Y-up world.) */

export class Game {
  constructor(audio) {
    this.audio = audio;

    // High scores (persisted)
    this.records = { bestScore: 100, bestFloor: 1 };
    try {
      const r = JSON.parse(localStorage.getItem('lgm.web.records') || 'null');
      if (r) this.records = { bestScore: Math.max(100, r.bestScore | 0), bestFloor: Math.max(1, r.bestFloor | 0) };
    } catch (e) { /* ignore */ }
    this.newBestThisRun = false;

    this.running = false;       // false until the start overlay is dismissed
    this.paused = false;
    this.phase = 'spawning';    // spawning | playing | transitioning | dying | pitDead
    this.gameTime = 0;
    this.hitstop = 0;
    this.shake = 0;

    this.floorNum = 1;
    this.score = 100;
    this.cleanStreak = 0;
    this.dryFloorsInRow = 1;
    this.oceanFloorsInRow = 0;
    this.groveFloorsAgo = 1;
    this.lastDeathReason = null;

    this.keys = { left: false, right: false, up: false, down: false, space: false };
    this.lastSpaceTap = -100;
    this.spacePressStart = -100;
    this.lastSpaceHold = 0;
    this.ignoreSpaceHoldUntilRelease = false;
    this.jumpBuffer = 0;

    this.fx = [];
    this.weather = [];
    this.weatherAccum = 0;
    this.blackHoles = [];
    this.reds = [];
    this.flowers = [];
    this.birds = [];
    this.birdTimer = 3.5;
    this.shootingStars = [];
    this.shootingTimer = 5;
    this.redTimer = 3.2;
    this.flowerTimer = 4.2;
    this.companions = [];
    this.leavingCompanions = [];
    this.companionTier = 1;
    this.history = [];
    this.transition = null;
    this.parallaxX = 0;
    this.oceanWave = new WaterWaveSim(41);
    this.oceanAmbientAccum = 0;
    this.scoreBadTimer = 0;
    this.scoreGoodTimer = 0;
    this.skyFade = null;
    this.stairPromptT = 0;
    this.initBoss();
    this.character = 'green';   // 'green' | 'lantern' (selected on the title screen)
    try { if (localStorage.getItem('lgm.character') === 'lantern') this.character = 'lantern'; } catch (e) { /* ignore */ }
    this.charScale = 1;   // visual character scale; kept at 1 so what you see matches the hitboxes

    this.initScenery();
    this._resetPlayer();
    this.world = this.buildWorld(FloorLayout.build(1));
  }

  /* ---------------- Player state ---------------- */
  _resetPlayer() {
    this.p = {
      x: 54, y: 457, vx: 0, vy: 0, facing: 1,
      state: 'onGround', grounded: false, coyote: 0,
      isJumping: false, jumpHold: 0,
      onStairs: false, stairAccum: 0,
      hangAnchored: false, grip: WC.maxGripDuration, regrabCd: 0,
      hangWalk: 0, hangStepAccum: 0,
      kbVX: 0, kbT: 0,
      invuln: 0, redFlash: 0, goodFlash: 0,
      walkCycle: 0, walkDust: 0, trailAccum: 0,
      blink: 2.6, visible: false,
      sqX: 1, sqY: 1, sqVX: 0, sqVY: 0,
      sprout: 0, sproutVel: 0, lean: 0, hangAngle: 0, hangAngVel: 0,
      happyEye: 0, chomp: 0, idle: 0, nextFidget: 3.8, idleLook: 0, idleLookT: 0,
      dyingT: 0, appearScale: 1, alpha: 1, flip: null,
    };
  }

  squash(sx, sy) {
    const p = this.p;
    p.sqX = sx; p.sqY = sy; p.sqVX = 0; p.sqVY = 0;
  }

  get comboMultiplier() {
    if (this.cleanStreak >= 10) return 2.0;
    if (this.cleanStreak >= 6) return 1.5;
    if (this.cleanStreak >= 3) return 1.25;
    return 1.0;
  }

  comboTag() {
    const m = this.comboMultiplier;
    if (m >= 2) return ' ×2';
    if (m >= 1.5) return ' ×1.5';
    if (m >= 1.25) return ' ×1.25';
    return '';
  }

  /* ---------------- Control API ---------------- */
  start() {
    if (this.running) return;
    this.running = true;
    this.resetLevel();
  }

  resetLevel() {
    this.setPaused(false);
    this.spawnPlayer(1, true);
  }

  retryFloor() {
    this.setPaused(false);
    this.spawnPlayer(this.floorNum, false);
  }

  get canPause() {
    return this.running && (this.phase === 'playing' || this.phase === 'spawning' || this.phase === 'transitioning');
  }

  setPaused(v) {
    if (v) {
      if (!this.canPause || this.paused) return;
      this.paused = true;
      this.clearInputs();
      this.audio.setPaused(true);
    } else {
      if (!this.paused) return;
      this.paused = false;
      this.audio.setPaused(false);
    }
    // update() returns early while paused, so refresh the HUD snapshot here or the Paused window never appears
    this.syncHud();
  }

  togglePause() { this.setPaused(!this.paused); }

  autoPause() {
    this.clearInputs();
    if (!this.paused && this.canPause) this.setPaused(true);
  }

  clearInputs() {
    this.keys.left = this.keys.right = this.keys.up = this.keys.down = false;
    if (this.keys.space) this.spaceUp();
    this.keys.space = false;
  }

  /** Unified input entry point for keyboard & touch controls. */
  press(name, down, isRepeat = false) {
    if (!this.running) return;
    if (this.paused) {
      return;
    }
    switch (name) {
      case 'left': this.keys.left = down; break;
      case 'right': this.keys.right = down; break;
      case 'up': this.keys.up = down; break;
      case 'down': this.keys.down = down; break;
      case 'space':
        if (down) {
          if (isRepeat || this.keys.space) return;
          this.keys.space = true;
          if (this.phase === 'playing') this.spaceDown();
        } else {
          this.keys.space = false;
          this.spaceUp();
        }
        break;
    }
  }

  /* ---------------- Space state machine: hold-to-jump + double-tap hang/drop ---------------- */
  spaceDown() {
    const p = this.p;
    const now = performance.now() / 1000;
    const elapsed = now - this.lastSpaceTap;
    if (this.isGrove()) { this.axeSwing(); return; }   // rest grove: Space (once or twice) just swings the auto-equipped axe
    const isDouble = elapsed <= WC.doubleTapWindow && this.lastSpaceHold < WC.doubleTapMaxFirstHold;

    if (isDouble) {
      this.lastSpaceTap = -100;
      this.spacePressStart = -100;
      p.isJumping = false;
      p.jumpHold = 0;
      this.jumpBuffer = 0;
      this.ignoreSpaceHoldUntilRelease = true;

      // (the grove handles every press before this point)
      // In the boss arena there is no ceiling to grab, so a double tap swings the axe instead.
      if (this.battle) { this.axeSwing(); return; }

      if (p.state === 'onGround') {
        if (p.regrabCd > 0 || p.grip <= 0.25) {
          this.squash(1.12, 0.90);
          this.audio.playGripSlip();
          return;
        }
        this.spawnZipStreak(p.x + WC.playerWidth / 2, p.y, WC.groundCeilingY - WC.playerHeight);
        p.hangAngle = 0;
        p.hangAngVel = clamp(-p.vx * 0.011, -2.6, 2.6);
        p.sproutVel -= 4.5;
        p.state = 'hanging';
        p.hangAnchored = false;
        p.onStairs = false;
        p.grounded = false;
        p.vx = 0; p.vy = 0;
        this.audio.playCeilingGrab();
      } else {
        p.state = 'onGround';
        p.hangAnchored = false;
        p.grounded = false;
        p.hangAngle = 0; p.hangAngVel = 0;
        p.sproutVel += 3.5;
        p.vy = -20;
        this.squash(0.88, 1.14);
        this.audio.playCeilingDrop();
      }
      return;
    }

    this.lastSpaceTap = now;
    this.spacePressStart = now;
    this.lastSpaceHold = 0;
    this.ignoreSpaceHoldUntilRelease = false;

    if (p.state === 'hanging') return;
    if ((p.grounded || p.coyote > 0) && !p.onStairs) this.initiateJump();
    else if (!p.onStairs) this.jumpBuffer = WC.jumpBufferTime;
  }

  spaceUp() {
    const p = this.p;
    const now = performance.now() / 1000;
    if (this.spacePressStart > 0) this.lastSpaceHold = now - this.spacePressStart;
    this.ignoreSpaceHoldUntilRelease = false;
    if (p.state === 'onGround' && p.isJumping) {
      p.isJumping = false;
      if (p.vy > 0) p.vy = 0;
    }
  }

  initiateJump() {
    const p = this.p;
    p.vy = WC.jumpInitialVY;
    p.grounded = false;
    p.coyote = 0;
    this.jumpBuffer = 0;
    p.isJumping = true;
    p.jumpHold = 0;
    p.flip = { t: -0.03, dur: 0.38, dir: p.facing || 1 };   // one somersault per jump (visual only)
    this.audio.playFlip();
    this.squash(0.76, 1.28);
    for (const c of this.companions) c.triggerJump();
    const cx = p.x + WC.playerWidth / 2;
    this.spawnDust(cx, p.y, 7, 'rgba(250,250,250,0.78)');
    this.spawnRing(cx, p.y + 2, 'rgba(255,255,255,0.55)', 22);
    this.disturbGrass(cx, 34, 5.5);
    this.audio.playJump();
  }

  /* ---------------- Spawn / floor flow ---------------- */
  spawnPlayer(targetFloor, resetScore) {
    if (resetScore) {
      this.score = 100;
      this.cleanStreak = 0;
      this.newBestThisRun = false;
      this.dryFloorsInRow = 1;
      this.oceanFloorsInRow = 0;
      this.groveFloorsAgo = 1;
    }
    const keepOcean = !resetScore && this.world.layout.isOceanFloor;
    const keepGrove = !resetScore && !!this.world.layout.isGrove;
    this.audio.setUnderwater(false);
    this.floorNum = targetFloor;
    this.transition = null;
    this.phase = 'spawning';
    this.hitstop = 0;
    this.shake = 0;
    this.lastDeathReason = null;
    this.pitSplashTriggered = false;
    this.resetBreath(keepOcean);
    this.clearEntities();

    const layout = FloorLayout.build(targetFloor, keepOcean, keepGrove);
    this.world = this.buildWorld(layout);
    this.skyFade = null;

    this.redTimer = this.randomRedInterval();
    this.flowerTimer = rand(2.6, 4.6);
    this.lastSpaceTap = -100;
    this.spacePressStart = -100;
    this.lastSpaceHold = 0;
    this.ignoreSpaceHoldUntilRelease = false;
    this.jumpBuffer = 0;

    this._resetPlayer();
    const p = this.p;
    const spawnX = layout.spawnX;
    const holeY = H - 66;
    p.x = spawnX - WC.playerWidth / 2;
    p.y = holeY - WC.playerHeight / 2;
    p.facing = layout.dir;
    p.nextFidget = rand(3.5, 5.5);
    p.visible = false;

    this.createBlackHole(spawnX, holeY, 32, false, () => {
      p.visible = true;
      p.x = spawnX - WC.playerWidth / 2;
      p.y = holeY - WC.playerHeight / 2;
      p.vx = 0; p.vy = -30;
      this.companionTier = this.tierForScore(this.score);
      this.syncCompanions(true);
      this.audio.playBlackHoleWarp();
    });

    this.syncHud();
  }

  randomRedInterval() { return rand(3.0, 6.0); }

  clearEntities() {
    this.blackHoles = [];
    this.reds = [];
    this.flowers = [];
    this.fx = [];
    this.weather = [];
    this.birds = [];
    this.roamBoss = null; this.bossTimer = null; this.battle = null; this.waves = [];
    this.companions = [];
    this.leavingCompanions = [];
    this.history = [];
  }

  resetBreath(isOcean) {
    this.breath = WC.oceanMaxBreath;
    this.refilling = false;
    this.wasSubmerged = !!isOcean;
    this.breathBubbleAccum = 0;
    this.lastBreathWarn = 4;
    this.lowBreathHint = false;
  }

  shouldMakeOcean(nextFloor) {
    if (nextFloor < 2) return false;
    if (this.oceanFloorsInRow >= 2) return false;
    const chance = this.dryFloorsInRow >= 2 ? 0.65 : 0.40;
    return Math.random() < chance;
  }

  beginFloorTransition() {
    const p = this.p;
    const nextNum = this.floorNum + 1;
    const makeGrove = this.shouldMakeGrove(nextNum);
    const makeOcean = !makeGrove && this.shouldMakeOcean(nextNum);
    this.groveFloorsAgo = makeGrove ? 0 : (this.groveFloorsAgo || 0) + 1;
    if (makeOcean) { this.oceanFloorsInRow++; this.dryFloorsInRow = 0; }
    else { this.dryFloorsInRow++; this.oceanFloorsInRow = 0; }

    const nextWorld = this.buildWorld(FloorLayout.build(nextNum, makeOcean, makeGrove));
    this.audio.setUnderwater(false);

    this.score += 20;
    this.scoreGoodTimer = 0.55;
    this.syncCompanions(false);
    this.spawnCallout(p.x + WC.playerWidth / 2, p.y + WC.playerHeight + 22, `Floor ${nextNum}!  +20`, '#facc15');
    this.audio.playFloorAdvanceChime();
    this.audio.playFloorSinkRumble();
    this.spawnSparkles(p.x + WC.playerWidth / 2, p.y + WC.playerHeight / 2, '#fde047', 14);

    this.reds = [];
    this.flowers = [];
    this.blackHoles = [];
    this.roamBoss = null; this.bossTimer = null;
    this.transition = { t: 0, oldWorld: this.world, nextWorld, nextNum, boomed: false, swapped: false };
    this.phase = 'transitioning';
    p.onStairs = false;
    p.vx = 0; p.vy = 0;
    this.syncHud();
  }

  updateTransition(dt) {
    const tr = this.transition;
    if (!tr) return;
    const p = this.p;
    tr.t += dt;
    const t = tr.t;
    const sinkEnd = WC.transSinkDur;
    const dropEnd = sinkEnd + WC.transDropDur;

    // Player + old world ride downward; player fades out
    if (t < dropEnd) {
      p.alpha = clamp(1 - (t - sinkEnd * 0.4) / (sinkEnd * 0.6 + 0.1), 0, 1);
    }

    if (t >= sinkEnd && !tr.swapped) {
      tr.swapped = true;
      this.skyFade = { from: tr.oldWorld.skyTheme, to: tr.nextWorld.skyTheme, t: 0 };
    }
    if (this.skyFade) this.skyFade.t += dt / WC.transDropDur;

    if (t >= dropEnd && !tr.boomed) {
      tr.boomed = true;
      this.floorNum = tr.nextNum;
      this.world = tr.nextWorld;
      this.skyFade = null;
      this.audio.playFloorSettleBoom();
      this.shake = Math.max(this.shake, 3.4);
      p.y = WC.groundY;
      p.grounded = true;
      p.state = 'onGround';
      p.vx = 0; p.vy = 0;
      p.facing = this.world.layout.dir;
      p.alpha = 0;
      p.appearScale = 0.2;
      this.history = [];
      this.pitSplashTriggered = false;
      this.lastDeathReason = null;
      this.resetBreath(this.world.layout.isOceanFloor);
      if (this.world.layout.isOceanFloor) {
        this.spawnWaterSplashFX(p.x + WC.playerWidth / 2, WC.oceanWaterY);
        this.audio.playWaterSplash();
        this.audio.setUnderwater(true);
      }
      this.spawnDust(p.x + WC.playerWidth / 2, WC.groundY, 14);
      this.spawnRing(p.x + WC.playerWidth / 2, WC.groundY + 2, 'rgba(255,255,255,0.6)', 30);
    }

    if (t >= dropEnd) {
      const k = clamp((t - dropEnd) / WC.transAppearDur, 0, 1);
      p.alpha = Math.min(1, k * 2.4);
      p.appearScale = 0.2 + 0.8 * easeOutBack(k);
    }

    if (t >= WC.transTotalDur) {
      this.transition = null;
      p.alpha = 1;
      p.appearScale = 1;
      p.y = WC.groundY;
      this.redTimer = this.randomRedInterval();
      this.flowerTimer = rand(2.6, 5.2);
      this.phase = 'playing';
      this.rollBoss();
      this.syncHud();
    }
  }

  /* ---------------- Dying ---------------- */
  beginDying(reason) {
    if (this.phase !== 'playing') return;
    const p = this.p;
    this.phase = 'dying';
    p.dyingT = 0;
    this.lastDeathReason = reason;
    this.cleanStreak = 0;
    p.state = 'onGround';
    p.onStairs = false;
    p.isJumping = false;
    p.vx = 0;
    this.audio.setUnderwater(false);
    if (reason === 'pitFire') { p.vy = 320; this.squash(0.78, 1.28); }
    else if (reason === 'pitWater') p.vy = -40;
    else if (reason === 'outOfBreath') p.vy = 36;
    else if (reason === 'crush') { p.vy = -40; this.squash(1.6, 0.3); this.shake = 8; }
    else p.vy = -80;
    this.syncHud();
  }

  updateDying(dt) {
    const p = this.p;
    p.dyingT += dt;
    const reason = this.lastDeathReason;
    if (reason === 'pitFire') {
      p.vy += WC.gravity * 0.72 * dt;
      p.y += p.vy * dt;
      p.lean += 7.5 * dt;
      if (Math.random() < dt * 24) this.spawnDust(p.x + WC.playerWidth / 2, p.y + 12, 1, 'rgba(64,56,56,0.72)');
    } else if (reason === 'pitWater') {
      p.y += (-24 + Math.sin(p.dyingT * 14) * 18) * dt;
      p.lean = Math.sin(p.dyingT * 9) * 0.35;
    } else if (reason === 'outOfBreath') {
      p.y = Math.min(WC.oceanWaterY - 12, p.y + 32 * dt);
      p.lean = Math.sin(p.dyingT * 6) * 0.28;
    } else {
      p.vy += WC.gravity * dt;
      p.y += p.vy * dt;
    }
    if (p.dyingT >= 0.68) {
      // No game-over window. Falling into a water / fire pit just pulls you back out beside the pit and play continues;
      // every other death (out of breath, crush) still drops a fresh character in at the start of the floor.
      this.syncHud();
      if ((reason === 'pitWater' || reason === 'pitFire' || reason === 'pitGeneric') && this.rescueFromPit()) return;
      if (reason === 'outOfBreath' && this.reviveInPlace()) return;
      this.retryFloor();
    }
  }

  /** Ran out of air in the ocean: take a fresh breath and carry on right where you are (same floor, same spot). */
  reviveInPlace() {
    const p = this.p, L = this.world.layout;
    if (!L.isOceanFloor) return false;
    const cx = p.x + WC.playerWidth / 2;
    p.y = Math.max(WC.groundY, p.y); p.vx = 0; p.vy = 0;
    p.state = 'onGround'; p.grounded = false; p.onStairs = false; p.isJumping = false;
    p.lean = 0; p.dyingT = 0; p.alpha = 1; p.appearScale = 1; p.visible = true;
    p.redFlash = 0; p.invuln = 1.6; p.happyEye = 0.8;
    this.squash(1.15, 0.88);
    this.phase = 'playing';
    this.lastDeathReason = null;
    this.resetBreath(true);
    this.lastBreathWarn = 4; this.lowBreathHint = false;
    this.audio.setUnderwater(!!this.wasSubmerged);
    this.audio.playBreathRefill();
    this.spawnSparkles(cx, p.y + WC.playerHeight, '#a6f7ff', 14);
    for (let i = 0; i < 10; i++) this.spawnBubble(cx + rand(-10, 10), p.y + WC.playerHeight / 2, rand(-30, 30), rand(40, 100), rand(2, 4.5));
    this.syncHud();
    return true;
  }

  /** A free standing spot next to the pit the player fell into (nearest side first). Returns the player's left x, or null. */
  findPitRescueX() {
    const L = this.world.layout, w = WC.playerWidth, cx = this.p.x + w / 2;
    let pit = this.pitAt(cx), best = Infinity;
    if (!pit) for (const q of L.pits) { const d = Math.min(Math.abs(cx - q.x), Math.abs(cx - (q.x + q.width))); if (d < best) { best = d; pit = q; } }
    if (!pit) return null;
    const free = (x) => {
      if (x < 6 || x + w > W - 6 || !L.isOverSolidGround(x, w)) return false;
      for (const q of L.pits) if (x + w > q.x - 6 && x < q.x + q.width + 6) return false;
      for (const s of L.stones || []) if (x + w > s.x - 6 && x < s.x + s.width + 6) return false;
      for (const q of L.pillars || []) if (x + w > q.x - 10 && x < q.x + q.width + 10) return false;
      return true;
    };
    const leftFirst = cx < pit.x + pit.width / 2;
    for (const side of leftFirst ? [-1, 1] : [1, -1]) {
      for (let off = 0; off <= 160; off += 8) {
        const x = side < 0 ? pit.x - 8 - w - off : pit.x + pit.width + 8 + off;
        if (free(x)) return { x, pit, side };
      }
    }
    return null;
  }

  /** Pull the player out of the pit and let them carry on from beside it. */
  rescueFromPit() {
    const info = this.findPitRescueX();
    if (!info) return false;
    this.beginPitClimb(info);
    return true;
  }

  /** The player grabs the lip of the pit, hauls themself up, and stands on the ground beside it (water drips / fire smokes on the way). */
  beginPitClimb({ x, pit, side }) {
    const p = this.p, w = WC.playerWidth, h = WC.playerHeight;
    const edge = side < 0 ? pit.x : pit.x + pit.width;
    p.vx = 0; p.vy = 0; p.lean = 0; p.alpha = 1; p.appearScale = 1; p.visible = true; p.redFlash = 0; p.onStairs = false; p.isJumping = false;
    p.state = 'hanging'; p.hangAnchored = true; p.grounded = false; p.invuln = 3; p.grip = WC.maxGripDuration;
    this.phase = 'climbing';
    this.climb = {
      t: 0, kind: pit.kind, side, standX: x, x0: p.x, y0: p.y,
      hx: edge + (side < 0 ? 3 : -3) - w / 2,       // hands on the lip: body centre just inside the pit
      hy: WC.groundY - (h - 1.5),                    // body hangs below the ground line
      acc: 0, started: false,
    };
    this.pitSplashTriggered = false;
  }

  updateClimb(dt) {
    const c = this.climb, p = this.p, w = WC.playerWidth, cx = p.x + w / 2;
    if (!c) { this.phase = 'playing'; return; }
    c.t += dt;
    const t = c.t, lerp = (a, b, s) => a + (b - a) * s;
    const A = 0.45, B = 1.15;    // reach the lip, then haul up and over
    if (!c.started) {
      c.started = true;
      if (c.kind === 'water') { this.spawnWaterSplashFX(cx, 52, 115); this.audio.playWaterSplash(); }
      else { this.spawnSparkles(cx, 56, 'rgba(255,170,60,0.95)', 8); }
    }
    if (t < A) {
      const s = easeOutCubic(t / A);
      p.x = lerp(c.x0, c.hx, s);
      p.y = lerp(c.y0, c.hy, s) + Math.sin(Math.PI * s) * 16;
      p.vx = 0; p.lean = 0;
    } else if (t < B) {
      const s = (t - A) / (B - A), e = s * s * (3 - 2 * s);
      p.y = lerp(c.hy, WC.groundY, e);
      p.x = lerp(c.hx, c.standX, Math.max(0, (s - 0.45) / 0.55));
      p.vx = c.side * 24;                            // kicks the legs like a ceiling shimmy
      p.hangWalk += dt * 14;
      p.lean = c.side * Math.sin(Math.PI * s) * -0.22;
      if (Math.floor(t * 9) !== Math.floor((t - dt) * 9)) this.audio.playCeilingShimmyStep();
    } else {
      // over the edge: stand up, shake it off
      p.x = c.standX; p.y = WC.groundY; p.vx = 0; p.vy = 0; p.lean = 0;
      p.state = 'onGround'; p.grounded = true; p.hangAnchored = false;
      p.invuln = 1.4; p.happyEye = 0.7;
      this.squash(1.28, 0.78);
      this.audio.playLand(0.9);
      this.spawnDust(p.x + w / 2, WC.groundY + 2, 8);
      this.spawnSparkles(p.x + w / 2, WC.groundY + 18, 'rgba(255,255,255,0.9)', 6);
      this.phase = 'playing'; this.lastDeathReason = null; this.climb = null;
      this.syncHud();
      return;
    }
    // drips / smoke while climbing
    c.acc += dt;
    if (c.acc >= 0.05) {
      c.acc = 0;
      const bx = p.x + w / 2 + rand(-9, 9), by = p.y + rand(2, WC.playerHeight);
      if (c.kind === 'water') {
        this.addFx({ k: 'dot', x: bx, y: by, vx: rand(-12, 12), vy: rand(-10, 20), g: -420, drag: 0.98, life: rand(0.35, 0.6), r: rand(1.4, 2.6), color: 'rgba(150,222,255,0.9)' });
      } else {
        this.spawnDust(bx, by + 4, 1, 'rgba(58,50,50,0.7)');
        if (Math.random() < 0.5) this.addFx({ k: 'dot', x: bx, y: by, vx: rand(-14, 14), vy: rand(20, 55), g: -60, drag: 0.97, life: rand(0.3, 0.55), r: rand(1.2, 2.2), color: 'rgba(255,170,70,0.9)' });
      }
    }
  }


  /* ---------------- Main update ---------------- */
  update(rawDt) {
    let dt = Math.min(0.05, Math.max(0, rawDt));

    if (!this.running) {
      this.updateAmbient(dt);
      return;
    }
    if (this.paused) return;

    // Boss ending: the action is frozen while the snapshot card is on screen (sparks keep drifting)
    if (this.battle && this.battle.state === 'ending') {
      const b = this.battle;
      this.gameTime += dt; b.endT += dt;
      this.updateAmbient(dt); this.updateFx(dt); this.updateShake(dt);
      if (this.endingSnap ? b.endT > 8 : b.endT > 1.2) this.finishEnding();   // no snapshot available -> do not hang here
      this.syncHud();
      return;
    }

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
      this.updateShake(dt);
      return;
    }

    this.gameTime += dt;
    this.updateAmbient(dt);

    if (this.scoreBadTimer > 0) this.scoreBadTimer = Math.max(0, this.scoreBadTimer - dt);
    if (this.scoreGoodTimer > 0) this.scoreGoodTimer = Math.max(0, this.scoreGoodTimer - dt);

    this.updateBlackHoles(dt);
    this.updateFx(dt);
    this.updateWeather(dt);
    this.updateWildlife(dt);
    this.updateGrass(dt);
    this.updateCritters(dt);
    this.updateOceanVisuals(dt);
    this.updateShake(dt);

    switch (this.phase) {
      case 'spawning': this.updateSpawning(dt); break;
      case 'playing':
        this.updatePlayer(dt);
        this.checkPitJetCollision();
        this.updatePitHazards(dt);
        this.updateOceanBreath(dt);
        this.updateReds(dt);
        this.updateFlowers(dt);
        this.updateBossRoam(dt);
        this.updateBattle(dt);
        this.updateGrove(dt);
        break;
      case 'transitioning':
        this.updateTransition(dt);
        break;
      case 'dying':
        this.updatePitHazards(dt);
        this.updateDying(dt);
        break;
      case 'climbing':
        this.updatePitHazards(dt);
        this.updateReds(dt);
        this.updateFlowers(dt);
        this.updateClimb(dt);
        break;
      case 'pitDead':
        this.updatePitHazards(dt);
        break;
    }

    this.updatePlayerVisuals(dt);
    this.recordSnapshot();
    this.updateCompanions(dt);
    this.syncHud();
  }

  updateShake(dt) {
    if (this.shake > 0.1) this.shake *= Math.pow(0.0006, dt); // fast decay
    else this.shake = 0;
  }

  updateSpawning(dt) {
    const p = this.p;
    if (!p.visible) { this.updatePitHazards(dt); return; }
    const L = this.world.layout;
    const prevY = p.y;
    const inWater = L.isOceanFloor && (p.y + WC.playerHeight * 0.5 < WC.oceanWaterY);
    p.vy += (inWater ? WC.gravity * 0.52 : WC.gravity) * dt;
    if (inWater && p.vy < -240) p.vy = -240;
    p.y += p.vy * dt;

    if (L.isOceanFloor && prevY + WC.playerHeight * 0.5 >= WC.oceanWaterY && p.y + WC.playerHeight * 0.5 < WC.oceanWaterY) {
      this.spawnWaterSplashFX(p.x + WC.playerWidth / 2, WC.oceanWaterY, -125);
      this.audio.playWaterSplash();
      this.audio.setUnderwater(true);
    }

    if (p.y <= WC.groundY) {
      p.y = WC.groundY;
      p.vy = 0;
      p.grounded = true;
      this.squash(1.34, 0.70);
      this.shake = 3.2;
      const cx = p.x + WC.playerWidth / 2;
      this.spawnDust(cx, WC.groundY, 18);
      this.spawnRing(cx, WC.groundY + 2, 'rgba(242,242,242,0.65)', 34);
      this.disturbGrass(cx, 56, 9);
      if (L.isOceanFloor) this.audio.setUnderwater(true);
      this.audio.playLand(1.25);
      this.phase = 'playing';
      this.rollBoss();
      this.syncHud();
    }
  }

  /* ---------------- Player physics ---------------- */
  isNearStairs() {
    const st = this.world.layout.stairs, p = this.p;
    const cx = p.x + WC.playerWidth / 2;
    return cx >= st.x - 10 && cx <= st.x + st.width + 10 && p.y >= WC.groundY - 4 && p.y <= WC.secondFloorY + 4;
  }

  updatePlayer(dt) {
    const p = this.p;
    const L = this.world.layout;
    const keys = this.keys;
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.redFlash > 0) p.redFlash = Math.max(0, p.redFlash - dt);
    if (p.goodFlash > 0) p.goodFlash = Math.max(0, p.goodFlash - dt);
    if (this.jumpBuffer > 0) this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (p.regrabCd > 0) p.regrabCd = Math.max(0, p.regrabCd - dt);
    if (p.kbT > 0) { p.kbT = Math.max(0, p.kbT - dt); if (p.kbT === 0) p.kbVX = 0; }

    /* ---- HANGING: monkey-bar shimmy + grip stamina + pendulum ---- */
    if (p.state === 'hanging') {
      p.vy = 0; p.isJumping = false; p.grounded = false; p.coyote = 0;
      let moveDir = 0;
      if (p.hangAnchored) {
        if (keys.left) moveDir -= 1;
        if (keys.right) moveDir += 1;
      }
      p.vx = moveDir * WC.hangMoveSpeed;
      const hangPrevX = p.x;
      if (moveDir !== 0) {
        p.facing = moveDir;
        p.x = clamp(p.x + p.vx * dt, 4, W - 4 - WC.playerWidth);
        p.hangAngVel = clamp(p.hangAngVel - moveDir * 3.8 * dt, -2.2, 2.2);
        p.hangWalk += dt * 11.5;
        p.hangStepAccum += dt;
        if (p.hangStepAccum >= 0.24) {
          p.hangStepAccum = 0;
          this.audio.playCeilingShimmyStep();
          this.spawnDust(p.x + WC.playerWidth / 2, WC.groundCeilingY - 1, 2, 'rgba(199,245,219,0.72)');
        }
      } else {
        p.hangStepAccum = 0;
      }
      this.hangVsPillars(hangPrevX);
      if (this.phase !== 'playing') return;

      p.grip = Math.max(0, p.grip - dt * (moveDir !== 0 ? WC.gripMoveDrain : 1.0));
      if (p.grip <= 0) {
        p.state = 'onGround';
        p.hangAnchored = false;
        p.grounded = false;
        p.regrabCd = WC.gripSlipCooldown;
        p.hangAngle = 0; p.hangAngVel = 0;
        p.vx = 0; p.vy = -35;
        p.sproutVel += 4.0;
        this.squash(0.86, 1.16);
        this.audio.playGripSlip();
        this.spawnCallout(p.x + WC.playerWidth / 2, p.y + WC.playerHeight + 16, 'Grip!', '#ffad3d');
        return;
      }

      const accel = -28.0 * p.hangAngle - 3.6 * p.hangAngVel;
      p.hangAngVel += accel * dt;
      p.hangAngle += p.hangAngVel * dt;
      p.lean = p.hangAngle + Math.sin(this.gameTime * 3.1) * 0.03;

      const targetY = WC.groundCeilingY - WC.playerHeight;
      if (p.y < targetY) {
        p.y = Math.min(targetY, p.y + WC.hangZipSpeed * dt);
        if (p.y === targetY && !p.hangAnchored) {
          p.hangAnchored = true;
          this.squash(1.22, 0.82);
          this.shake = Math.max(this.shake, 1.6);
          const cx = p.x + WC.playerWidth / 2;
          this.spawnSparkles(cx, WC.groundCeilingY, '#a6f5d1', 12);
          this.spawnRing(cx, WC.groundCeilingY, 'rgba(166,245,209,0.7)', 24);
        }
      } else {
        p.y = targetY;
        p.hangAnchored = true;
      }
      return;
    }

    // Grip stamina recharges ONLY on the ground / stairs (no mid-air re-grab cheese)
    if ((p.grounded || p.onStairs) && p.grip < WC.maxGripDuration) {
      p.grip = Math.min(WC.maxGripDuration, p.grip + dt * WC.gripRegenRate);
    }

    /* ---- ON GROUND ---- */
    const nearStairs = this.isNearStairs();
    this.stairPromptVisible = nearStairs && !p.onStairs;

    if (keys.up && nearStairs && !p.onStairs) {
      p.onStairs = true;
      p.isJumping = false;
      p.grounded = false;
      p.vy = 0;
    }

    if (p.onStairs) {
      const st = L.stairs;
      const centerX = st.x + st.width / 2 - WC.playerWidth / 2;
      p.x += (centerX - p.x) * Math.min(1, dt * 12);
      if (keys.up) {
        p.y += WC.climbSpeed * dt;
        p.walkCycle += dt * 13;
        p.stairAccum += dt;
        if (p.stairAccum >= 0.19) {
          p.stairAccum = 0;
          this.audio.playStairStep();
          this.squash(1.08, 0.94);
          this.spawnDust(p.x + WC.playerWidth / 2, p.y + 2, 2, 'rgba(240,194,112,0.72)');
        }
      } else if (keys.down) {
        p.y -= WC.climbSpeed * dt;
        p.walkCycle += dt * 10;
      }
      if (p.y <= WC.groundY) {
        p.y = WC.groundY;
        if (keys.left || keys.right || !keys.up) { p.onStairs = false; p.grounded = true; }
      }
      if (p.y >= WC.secondFloorY) { this.beginFloorTransition(); }
      return;
    }

    const inWater = L.isOceanFloor && (p.y + WC.playerHeight * 0.52 < WC.oceanWaterY);
    let moveDir = 0;
    if (keys.left) moveDir -= 1;
    if (keys.right) moveDir += 1;
    if (p.kbT > 0) {
      const w = p.kbT / 0.28;
      p.vx = p.kbVX * w + moveDir * WC.moveSpeed * (1 - w * 0.65);
    } else {
      p.vx = moveDir * WC.moveSpeed * (inWater ? 0.84 : 1.0);
    }

    if (moveDir !== 0) {
      p.facing = moveDir;
      if (p.grounded) {
        p.walkCycle += dt * (inWater ? 12.5 : 15);
        p.walkDust += dt;
        if (p.walkDust >= 0.16) {
          p.walkDust = 0;
          if (inWater) {
            this.spawnBubble(p.x + WC.playerWidth / 2 - moveDir * 7, p.y + 4, -moveDir * rand(8, 22), rand(36, 70), rand(1.4, 2.6));
          } else {
            this.spawnDust(p.x + WC.playerWidth / 2 - moveDir * 8, p.y + 1, 2);
            if (Math.random() < 0.5) this.kickSeason(p.x + WC.playerWidth / 2 - moveDir * 8, p.y + 1, moveDir);
          }
        }
        this.disturbGrass(p.x + WC.playerWidth / 2, 22, moveDir * 2.2);
      }
    } else {
      p.walkCycle = 0;
      p.walkDust = 0;
    }

    const prevX = p.x;
    p.x += p.vx * dt;
    p.x = clamp(p.x, 4, W - 4 - WC.playerWidth);

    // Pit wall clipping prevention
    if (p.y < WC.groundY - 4) {
      for (const seg of L.groundSegments) {
        if (p.x + WC.playerWidth > seg.x && p.x < seg.x + seg.width) {
          if (prevX + WC.playerWidth <= seg.x + 2) p.x = seg.x - WC.playerWidth;
          else if (prevX >= seg.x + seg.width - 2) p.x = seg.x + seg.width;
        }
      }
    }

    // Stone horizontal collision
    for (const s of L.stones) {
      if (p.x < s.x + s.width && p.x + WC.playerWidth > s.x && p.y < s.y + s.height && p.y + WC.playerHeight > s.y) {
        if (prevX + WC.playerWidth <= s.x + 2) p.x = s.x - WC.playerWidth;
        else if (prevX >= s.x + s.width - 2) p.x = s.x + s.width;
      }
    }

    // Vertical: hold-to-jump with floaty underwater variant
    const g = inWater ? WC.gravity * 0.46 : WC.gravity;
    const gBoost = inWater ? WC.jumpBoostGravity * 0.90 : WC.jumpBoostGravity;
    const gGlide = inWater ? WC.jumpGlideGravity * 0.58 : WC.jumpGlideGravity;
    if (p.isJumping && keys.space && !this.ignoreSpaceHoldUntilRelease) {
      p.jumpHold += dt;
      p.trailAccum += dt;
      if (p.trailAccum >= 0.045) { p.trailAccum = 0; this.spawnAfterimage(); }
      if (p.jumpHold <= WC.jumpBoostDuration) p.vy += gBoost * dt;
      else if (p.jumpHold <= WC.jumpGlideMaxHold) p.vy += gGlide * dt;
      else { p.isJumping = false; p.vy += g * dt; }
    } else {
      p.isJumping = false;
      p.trailAccum = 0;
      p.vy += g * dt;
    }
    if (inWater && p.vy < -235) p.vy = -235;

    const prevY = p.y;
    const wasGrounded = p.grounded;
    p.y += p.vy * dt;
    p.grounded = false;

    const maxTopY = this.battle ? 9999 : WC.groundCeilingY - WC.playerHeight;   // open sky in the boss arena
    if (p.y > maxTopY) { p.y = maxTopY; if (p.vy > 0) p.vy = 0; p.isJumping = false; }

    // Land on stones
    if (p.vy <= 0) {
      for (const s of L.stones) {
        const horiz = p.x + WC.playerWidth - 3 > s.x && p.x + 3 < s.x + s.width;
        const top = s.y + s.height;
        if (horiz && prevY >= top - 6 && p.y <= top) {
          const impact = Math.abs(p.vy);
          p.y = top; p.vy = 0; p.grounded = true; p.isJumping = false;
          if (!wasGrounded && impact > 130) {
            const ratio = Math.min(1.3, impact / 450);
            this.spawnDust(p.x + WC.playerWidth / 2, top, 9, 'rgba(204,217,235,0.88)');
            this.squash(1 + 0.22 * ratio, 1 - 0.18 * ratio);
            this.audio.playLand(ratio);
          }
        }
      }
    }

    // Land on solid ground
    if (p.vy <= 0 && !p.grounded) {
      if (L.isOverSolidGround(p.x, WC.playerWidth) && prevY >= WC.groundY - 8 && p.y <= WC.groundY) {
        const impact = Math.abs(p.vy);
        p.y = WC.groundY; p.vy = 0; p.grounded = true; p.isJumping = false;
        if (!wasGrounded && impact > 120) {
          const ratio = Math.min(1.5, impact / 430);
          const cx = p.x + WC.playerWidth / 2;
          this.spawnDust(cx, WC.groundY, Math.floor(8 + ratio * 7));
          this.spawnRing(cx, WC.groundY + 2, 'rgba(242,242,242,0.55)', 20 + ratio * 16);
          this.disturbGrass(cx, 42 + ratio * 16, 6.5 * ratio);
          this.squash(1 + 0.25 * ratio, 1 - 0.20 * ratio);
          if (impact > 460) this.shake = Math.max(this.shake, 2.4 * ratio);
          this.audio.playLand(ratio);
        }
      }
    }

    this.playerVsPillars(prevY);
    if (this.phase !== 'playing') return;

    // Coyote time & buffered jump
    if (p.grounded) {
      p.coyote = WC.coyoteTime;
      if (this.jumpBuffer > 0 && keys.space && !this.ignoreSpaceHoldUntilRelease) this.initiateJump();
    } else if (p.coyote > 0) {
      p.coyote = Math.max(0, p.coyote - dt);
    }

    // Clean-streak shimmer trail
    if (this.cleanStreak >= 2 && (Math.abs(p.vx) > 10 || !p.grounded)) {
      this.streakAccum = (this.streakAccum || 0) + dt;
      if (this.streakAccum >= 0.085) {
        this.streakAccum = 0;
        this.addFx({
          k: 'dot', x: p.x + WC.playerWidth / 2 + rand(-8, 8), y: p.y + rand(4, WC.playerHeight - 4),
          vx: rand(-18, 18), vy: rand(12, 42), g: -20, drag: 0.97, life: rand(0.30, 0.52),
          r: rand(1.6, 3.0), color: Math.random() < 0.5 ? 'rgba(255,235,89,0.9)' : 'rgba(158,255,189,0.85)',
        });
      }
    }

    // Water / fire pit contact
    if (p.y < 54 && !this.pitSplashTriggered) {
      const pit = this.pitAt(p.x + WC.playerWidth / 2);
      if (pit) {
        this.pitSplashTriggered = true;
        const cx = p.x + WC.playerWidth / 2;
        if (pit.kind === 'water') {
          this.spawnWaterSplashFX(cx, 52, -155);
          this.audio.playWaterSplash();
          this.shake = 4.2;
          this.beginDying('pitWater');
        } else {
          this.spawnFireBurstFX(cx, 48);
          this.audio.playFireBurn();
          this.shake = 6.5;
          this.beginDying('pitFire');
        }
        return;
      }
    }
    if (p.y + WC.playerHeight < -24) {
      this.shake = 6.5;
      this.audio.playPitFall();
      const pit = this.pitAt(p.x + WC.playerWidth / 2);
      this.beginDying(pit ? (pit.kind === 'water' ? 'pitWater' : 'pitFire') : 'pitGeneric');
    }
  }

  pitAt(x) {
    for (const pit of this.world.layout.pits) {
      if (x >= pit.x - 10 && x <= pit.x + pit.width + 10) return pit;
    }
    return null;
  }

  /* ---------------- Ocean breath ---------------- */
  updateOceanBreath(dt) {
    const L = this.world.layout, p = this.p;
    if (!L.isOceanFloor || this.phase !== 'playing') return;
    const headY = p.y + WC.playerHeight * 0.68;
    const submerged = p.state !== 'hanging' && headY < WC.oceanWaterY;
    const cx = p.x + WC.playerWidth / 2;

    if (submerged !== this.wasSubmerged) {
      this.wasSubmerged = submerged;
      this.audio.setUnderwater(submerged);
      this.spawnWaterSplashFX(cx, WC.oceanWaterY, submerged ? -135 : 115);
      if (!submerged) {
        p.happyEye = 0.55;
        this.squash(1.12, 0.92);
        if (this.breath < WC.oceanMaxBreath - 0.4) {
          this.audio.playBreathRefill();
          this.spawnSparkles(cx, p.y + WC.playerHeight, '#a6f7ff', 10);
        }
        this.lastBreathWarn = 4;
        this.lowBreathHint = false;
      } else {
        this.audio.playWaterSplash();
      }
    }

    if (submerged) {
      this.refilling = false;
      this.breath = Math.max(0, this.breath - dt);
      this.breathBubbleAccum += dt;
      const rate = this.breath <= 3 ? 0.16 : 0.36;
      if (this.breathBubbleAccum >= rate) {
        this.breathBubbleAccum = 0;
        this.spawnBubble(cx + p.facing * 5, p.y + WC.playerHeight - 6, rand(-14, 14), rand(45, 85), rand(2.0, 4.2));
      }
      if (this.breath <= 3 && this.breath > 0) {
        const sec = Math.ceil(this.breath);
        if (sec < this.lastBreathWarn) { this.lastBreathWarn = sec; this.audio.playBreathWarnTick(); }
        if (!this.lowBreathHint) {
          this.lowBreathHint = true;
          this.spawnCallout(cx, p.y + WC.playerHeight + 26, '↑ 2× Jump for Air!', '#8ff2ff');
        }
      }
      if (this.breath <= 0) {
        this.shake = 5.5;
        this.audio.playDrownOut();
        for (let i = 0; i < 22; i++) {
          this.spawnBubble(cx + rand(-12, 12), p.y + WC.playerHeight / 2, rand(-55, 55), rand(55, 150), rand(2.5, 5.8));
        }
        this.beginDying('outOfBreath');
        return;
      }
    } else {
      const wasFull = this.breath >= WC.oceanMaxBreath - 0.01;
      this.refilling = !wasFull;
      this.breath = Math.min(WC.oceanMaxBreath, this.breath + dt * 5.5);
    }
  }

  /* ---------------- Damage ---------------- */
  applyHit(label) {
    const p = this.p;
    this.score = Math.max(0, this.score - 10);
    this.cleanStreak = 0;
    p.sproutVel -= 6.0;
    this.syncCompanions(false);
    p.invuln = WC.invulnDuration;
    p.redFlash = 0.48;
    this.scoreBadTimer = 0.50;
    this.shake = 6.2;
    this.hitstop = 0.045;
    this.squash(1.32, 0.72);
    const cx = p.x + WC.playerWidth / 2;
    this.spawnRing(cx, p.y + WC.playerHeight / 2, 'rgba(250,82,82,0.85)', 34);
    this.spawnSparkles(cx, p.y + WC.playerHeight / 2, '#fa6161', 10);
    this.spawnCallout(cx, p.y + WC.playerHeight + 20, label, '#f55252');
    this.audio.playHitWrong();
    this.syncHud();
  }

  /* ---------------- Persistence ---------------- */
  saveRecords() {
    try { localStorage.setItem('lgm.web.records', JSON.stringify(this.records)); } catch (e) { /* ignore */ }
  }

  /* ---------------- HUD sync ---------------- */
  syncHud() {
    const displayFloor = this.transition ? this.transition.nextNum : this.floorNum;
    let changed = false;
    if (this.score > this.records.bestScore) {
      this.records.bestScore = this.score;
      if (this.score > 100) this.newBestThisRun = true;
      changed = true;
    }
    if (displayFloor > this.records.bestFloor) { this.records.bestFloor = displayFloor; changed = true; }
    if (changed) this.saveRecords();
    this.hud = {
      score: this.score,
      bestScore: this.records.bestScore,
      bestFloor: this.records.bestFloor,
      floor: displayFloor,
      isOcean: this.world.layout.isOceanFloor,
      isGrove: !!this.world.layout.isGrove,
      season: seasonForFloor(displayFloor),
      hanging: this.p.state === 'hanging',
      combo: this.cleanStreak,
      mult: this.comboMultiplier,
      paused: this.paused,
      dead: this.phase === 'pitDead',
      deathReason: this.lastDeathReason,
      newBest: this.newBestThisRun,
      scoreBad: this.scoreBadTimer > 0,
      scoreGood: this.scoreGoodTimer > 0,
      battle: this.battle ? {
        state: this.battle.state, hp: this.battle.boss ? this.battle.boss.hp : BOSS.hp, maxHp: BOSS.hp,
        hearts: this.hearts, maxHearts: BOSS.hearts, fade: this.battle.fade, banner: this.battle.banner,
      } : null,
      fade: Math.max(this.battle ? this.battle.fade : 0, this.fadeIn || 0),
      ending: (this.battle && this.battle.state === 'ending' && this.endingSnap)
        ? { kind: this.battle.endKind, img: this.endingSnap, floor: this.floorNum, score: this.score, gain: this.battle.gain || 0, t: this.battle.endT } : null,
    };
  }
}


/* Feature mixins (kept in their own files) */
Object.assign(Game.prototype, worldMethods, bossMethods, groveMethods, pillarMethods, companionMethods, critterMethods, lanternMethods, renderMethods, render3dMethods);
