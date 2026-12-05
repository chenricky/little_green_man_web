import { Game } from './game.js';
import { WC, clamp, rand, W, lerp, easeInCubic, easeOutBack, easeOutCubic, rgba, H, TREE_COLORS, FLOWER_COLORS } from './level.js';
import { GFX } from './gfx.js';
import { D3 } from './render3d.js';
import { BOSS } from './boss.js';

/* Little Green Man (Web) — rendering: world, characters, effects, overlays. Canvas is Y-UP (flipped in main.js). */

export const renderMethods = {

  /* ---------------- Player expressive visuals (springs, blinking, fidgets) ---------------- */
  playerFlags() {
    const p = this.p, L = this.world.layout;
    const lowBreath = L.isOceanFloor && this.breath <= 3.2 && !this.refilling && this.phase === 'playing';
    let teetering = false, teeterDir = 0;
    if (p.grounded && Math.abs(p.vx) < 1 && !p.onStairs && p.state !== 'hanging' && this.phase === 'playing' && !L.isOceanFloor) {
      const leftOver = L.isOverSolidGround(p.x, 6);
      const rightOver = L.isOverSolidGround(p.x + WC.playerWidth - 6, 6);
      if (leftOver !== rightOver) { teetering = true; teeterDir = leftOver ? 1 : -1; }
    }
    const lowGrip = p.state === 'hanging' && p.grip <= 1.5 && this.phase === 'playing';
    return { lowBreath, teetering, teeterDir, lowGrip };
  },

  /** Somersault angle for the current jump (0 when not flipping). Forward flip: clockwise when facing right. */
  flipAngle() {
    const f = this.p.flip;
    if (!f || f.t <= 0) return 0;
    const u = clamp(f.t / f.dur, 0, 1);
    const e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
    return -f.dir * Math.PI * 2 * e;
  },

  updatePlayerVisuals(dt) {
    const p = this.p;
    if (p.flip) {
      // hanging / stairs / dying cancel it; landing mid-flip finishes it quickly so the pose never looks broken
      if (p.state === 'hanging' || p.onStairs || this.phase !== 'playing') p.flip = null;
      else {
        p.flip.t += dt * (p.grounded ? 4 : 1);
        if (p.flip.t >= p.flip.dur) p.flip = null;
      }
    }
    const fl = this.playerFlags();
    const hanging = p.state === 'hanging';
    const dying = this.phase === 'dying';
    if (p.happyEye > 0) p.happyEye = Math.max(0, p.happyEye - dt);
    if (p.chomp > 0) p.chomp = Math.max(0, p.chomp - dt);

    // Idle fidgets
    if (p.grounded && Math.abs(p.vx) < 1 && !p.onStairs && !hanging && this.phase === 'playing' && !fl.lowBreath) {
      p.idle += dt;
      if (p.idleLookT > 0) p.idleLookT = Math.max(0, p.idleLookT - dt);
      if (p.idle >= p.nextFidget) {
        p.idle = 0;
        p.nextFidget = rand(3.4, 5.8);
        if (Math.random() < 0.5) { p.idleLook = Math.random() < 0.5 ? 1 : -1; p.idleLookT = 0.85; p.sproutVel += p.idleLook * 2.8; }
        else { this.squash(0.88, 1.15); p.sproutVel += 3.5; }
      }
    } else p.idle = 0;

    // Squash & stretch spring
    const kS = 280, kD = 17.5;
    const breathe = (p.grounded && Math.abs(p.vx) < 1 && !p.onStairs) ? Math.sin(this.gameTime * 3.4) * 0.032 : 0;
    const airSt = (!p.grounded && !hanging && !p.onStairs && !dying) ? clamp(p.vy / 2100, -0.10, 0.14) : 0;
    const tSX = 1 - breathe * 0.65 - airSt * 0.5, tSY = 1 + breathe + airSt;
    p.sqVX += ((tSX - p.sqX) * kS - p.sqVX * kD) * dt;
    p.sqVY += ((tSY - p.sqY) * kS - p.sqVY * kD) * dt;
    p.sqX += p.sqVX * dt;
    p.sqY += p.sqVY * dt;

    // Sprout spring
    const velTilt = (p.vx / WC.moveSpeed) * 0.36;
    const airTilt = (!p.grounded && !hanging) ? clamp(-p.vy / 1150, -0.24, 0.28) : 0;
    const droop = fl.lowBreath ? 0.55 : 0;
    const breeze = Math.sin(this.gameTime * 3.8) * 0.06;
    const target = clamp(velTilt + airTilt + droop + breeze, -0.8, 0.8);
    p.sproutVel += ((target - p.sprout) * 145 - p.sproutVel * 10.5) * dt;
    p.sprout = clamp(p.sprout + p.sproutVel * dt, -0.88, 0.88);

    // Body lean
    if (!hanging && !dying) {
      let tl;
      if (p.onStairs) tl = Math.sin(p.walkCycle) * 0.075;
      else if (fl.teetering) tl = -fl.teeterDir * 0.14 + Math.sin(this.gameTime * 11) * 0.09;
      else if (Math.abs(p.vx) > 1) tl = -p.facing * 0.085;
      else tl = 0;
      p.lean += (tl - p.lean) * Math.min(1, dt * 14);
    }

    p.blink -= dt;
    if (p.blink < -0.11) p.blink = rand(2.2, 4.8);
  },

  /* ---------------- 2.5D helpers ---------------- */
  // Extrusion direction shifts with the player's x so the scene appears to have real depth (look-around parallax).
  depthVec(scale = 1) {
    if (!this.mode25) return { x: 0, y: 0 };
    const nx = clamp((this.p.x + WC.playerWidth / 2 - W / 2) / (W / 2), -1, 1);
    return { x: -nx * 22 * scale, y: 17 * scale };
  },

  // Draw fn(ctx) normally, preceded by a solid dark extrusion trailing behind it (thickness for characters).
  // The sprite is rendered once to a small offscreen canvas, flattened to a single tone with ONE filter pass,
  // then stamped at small offsets - so the slices merge into a smooth solid instead of stacked stripes.
  drawThick(ctx, fn, cx, cy, depth = 0.7, slices = 9) {
    if (this.mode25 && ('filter' in ctx)) {
      const K = 2, S = 120;
      if (!this._thick) {
        const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S * K; return c; };
        this._thick = { a: mk(), b: mk() };
        this._thick.ac = this._thick.a.getContext('2d');
        this._thick.bc = this._thick.b.getContext('2d');
      }
      const T = this._thick;
      T.ac.setTransform(1, 0, 0, 1, 0, 0);
      T.ac.clearRect(0, 0, S * K, S * K);
      T.ac.setTransform(K, 0, 0, -K, -(cx - S / 2) * K, (cy + S / 2) * K);
      fn(T.ac);
      T.bc.clearRect(0, 0, S * K, S * K);
      T.bc.filter = 'contrast(0) sepia(1) hue-rotate(75deg) saturate(1.4) brightness(0.42)';
      T.bc.drawImage(T.a, 0, 0);
      T.bc.filter = 'none';
      const v = this.depthVec(depth);
      for (let k = slices; k >= 1; k--) {
        ctx.save();
        ctx.translate(cx - S / 2 + v.x * k / slices, cy + S / 2 + v.y * k / slices);
        ctx.scale(1 / K, -1 / K);
        ctx.drawImage(T.b, 0, 0);
        ctx.restore();
      }
    }
    fn(ctx);
  },

  drawContactShadow(ctx, cx, y, w) {
    if (!this.mode25) return;
    ctx.save();
    ctx.fillStyle = 'rgba(6,14,24,0.30)';
    GFX.ellipse(ctx, cx + this.depthVec(0.5).x * 0.5, y + 1, w * 0.62, w * 0.17); ctx.fill();
    ctx.restore();
  },

  /* ---------------- Main draw ---------------- */
  draw(ctx) {
    const tr = this.transition;
    const t = this.gameTime;
    ctx.save();
    if (this.shake > 0.1) ctx.translate(rand(-1, 1) * this.shake, rand(-1, 1) * this.shake);

    const world = this.world;
    const theme = world.skyTheme;
    GFX.drawSky(ctx, theme, 1);
    let starA = theme.stars ? 1 : 0;
    if (this.skyFade) {
      const k = clamp(this.skyFade.t, 0, 1);
      GFX.drawSky(ctx, this.skyFade.to, k);
      starA = lerp(this.skyFade.from.stars ? 1 : 0, this.skyFade.to.stars ? 1 : 0, k);
    }

    // Stars, sun/moon
    if (starA > 0.02) {
      ctx.save();
      ctx.globalAlpha = starA;
      for (const s of this.stars) {
        ctx.globalAlpha = starA * clamp(0.42 + 0.54 * Math.sin(t * 2.5 + s.phase), 0, 1);
        ctx.fillStyle = '#fff';
        GFX.circle(ctx, s.x, s.y, s.r); ctx.fill();
      }
      ctx.restore();
      ctx.save();
      for (const s of this.shootingStars) {
        ctx.globalAlpha = clamp(s.life / 0.55, 0, 1);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + 28, s.y + 10); ctx.stroke();
      }
      ctx.restore();
    }
    GFX.drawSun(ctx, theme, t, world.layout.season);

    const dv = this.depthVec(1);
    for (const c of this.clouds) GFX.drawCloud(ctx, c.x + this.parallaxX * 0.3 + dv.x * 0.6, c.y + dv.y * 0.4, c.s, c.a);

    // Birds
    for (const b of this.birds) {
      const flap = Math.sin(t * b.flap + b.phase) * 5.2;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.scale(b.scale, b.scale);
      ctx.strokeStyle = 'rgba(36,48,71,0.52)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, flap); ctx.quadraticCurveTo(-4, 3.5 + flap * 0.3, 0, 0); ctx.quadraticCurveTo(4, 3.5 + flap * 0.3, 10, flap);
      ctx.stroke();
      ctx.restore();
    }

    GFX.drawFarRange(ctx, theme, this.parallaxX * 0.25 + dv.x * 0.6);
    GFX.drawMountains(ctx, theme.hillFar, this.parallaxX * 0.55 + dv.x * 1.2);
    GFX.drawHaze(ctx, theme, 140, 330, 0.30);
    GFX.drawTreeline(ctx, theme, this.parallaxX * 0.85 + dv.x * 1.7);
    GFX.drawHills(ctx, theme.hillNear, this.parallaxX * 1.15 + dv.x * 2.2, 150, 28);
    GFX.drawHaze(ctx, theme, 80, 190, 0.20);
    GFX.drawLightRays(ctx, theme, t, world.layout.season);
    for (const m of this.motes) {
      ctx.fillStyle = `rgba(255,250,199,${0.28 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.2 + m.ph))})`;
      GFX.circle(ctx, m.bx + Math.sin(t * m.sp + m.ph) * m.ax, m.by + Math.cos(t * m.sp * 0.8 + m.ph) * m.ay, m.r); ctx.fill();
    }

    // World(s) + vertical transition offsets
    let oyOld = 0;
    if (tr && tr.t < WC.transSinkDur + WC.transDropDur) {
      oyOld = -easeInCubic(tr.t / 0.8) * 560;
      this.drawWorld(ctx, tr.oldWorld, oyOld);
      if (tr.t >= WC.transSinkDur) {
        const nOy = (1 - easeOutBack((tr.t - WC.transSinkDur) / WC.transDropDur)) * 560;
        this.drawWorld(ctx, tr.nextWorld, nOy);
      }
    } else {
      this.drawWorld(ctx, world, 0);
    }

    // Stair prompt
    if (this.phase === 'playing' && this.stairPromptVisible) {
      const st = world.layout.stairs;
      const sx = st.x + st.width / 2, sy = WC.groundY + 72 + Math.sin(t * 6) * 4;
      ctx.save();
      ctx.fillStyle = 'rgba(14,22,38,0.82)'; ctx.strokeStyle = 'rgba(250,204,21,0.9)'; ctx.lineWidth = 1.6;
      GFX.rr(ctx, sx - 22, sy - 11, 44, 22, 8); ctx.fill(); ctx.stroke();
      GFX.text(ctx, '▲ Up', sx, sy, '800 12px "SF Pro Rounded", system-ui, sans-serif', '#fde047');
      ctx.restore();
    }

    // Big boss(es)
    for (const o of this.bossList()) this.scaledAt(ctx, o.x, o.y, 1 + (this.charScale - 1) * 0.4, () => this.drawBoss(ctx, o));

    // Enemies
    const CS = this.charScale;
    for (const r of this.reds) { this.drawContactShadow(ctx, r.x + WC.redWidth / 2, r.y, WC.redWidth * CS); this.scaledAt(ctx, r.x + WC.redWidth / 2, r.y, CS, () => this.drawThick(ctx, (c) => this.drawRed(c, r), r.x + WC.redWidth / 2, r.y + WC.redHeight / 2)); }
    for (const f of this.flowers) this.scaledAt(ctx, f.x + 13, f.y, CS, () => this.drawThick(ctx, (c) => this.drawFlower(c, f), f.x + 13, f.y + 14));

    // Player + companions (ride with old world during floor transition)
    ctx.save();
    ctx.translate(0, oyOld);
    for (const c of this.leavingCompanions) {
      const k = c.leaveT / 0.65;
      ctx.save();
      ctx.translate(-c.facing * 18 * easeOutCubic(k), 42 * easeOutCubic(k));
      this.scaledAt(ctx, c.x, c.y, CS, () => this.drawCompanion(ctx, c, 1 - k, 1 - 0.55 * k));
      ctx.restore();
    }
    ctx.save();
    ctx.globalAlpha *= this.p.alpha;
    for (const c of this.companions) { if (!c.hidden && !c.slot.flying) this.scaledAt(ctx, c.x, c.y, CS, () => this.drawCompanion(ctx, c)); }
    if (this.p.grounded) this.drawContactShadow(ctx, this.p.x + WC.playerWidth / 2, this.p.y, WC.playerWidth * CS);
    this.scaledAt(ctx, this.p.x + WC.playerWidth / 2, this.p.y, CS, () => this.drawThick(ctx, (c) => this.drawPlayer(c), this.p.x + WC.playerWidth / 2, this.p.y + WC.playerHeight / 2));
    this.drawAxe(ctx);
    for (const c of this.companions) { if (!c.hidden && c.slot.flying) this.scaledAt(ctx, c.x, c.y, CS, () => this.drawCompanion(ctx, c)); }
    ctx.restore();
    ctx.restore();

    // Ocean water overlay (characters appear submerged)
    if (tr && tr.t < WC.transSinkDur + WC.transDropDur) {
      if (tr.oldWorld.layout.isOceanFloor) this.drawOceanWater(ctx, tr.oldWorld, oyOld);
      if (tr.t >= WC.transSinkDur && tr.nextWorld.layout.isOceanFloor) {
        this.drawOceanWater(ctx, tr.nextWorld, (1 - easeOutBack((tr.t - WC.transSinkDur) / WC.transDropDur)) * 560);
      }
    } else if (world.layout.isOceanFloor) {
      this.drawOceanWater(ctx, world, 0);
    }

    this.drawBattleFx(ctx);

    // Weather
    this.drawWeather(ctx);

    // FX
    this.drawFx(ctx);
    for (const b of this.blackHoles) this.drawBlackHole(ctx, b);

    // Badges (air / grip)
    this.drawBadges(ctx);

    // Metallic roof (the boss arena is open sky: no ceiling)
    if (!this.battle && !this.portraitView) {
    ctx.fillStyle = 'rgb(43,56,77)';
    ctx.fillRect(-30, WC.topRoofY, W + 60, 24);
    ctx.fillStyle = 'rgb(20,28,46)';
    ctx.fillRect(-30, WC.topRoofY, W + 60, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(-30, WC.topRoofY + 12, W + 60, 2);
    }

    ctx.restore();
  },

  /* ---------------- World ---------------- */
  drawWorld(ctx, world, oy) {
    const t = this.gameTime;
    ctx.save();
    ctx.translate(0, oy);
    const L = world.layout;

    if (L.isOceanFloor) {
      for (const f of world.fish) {
        ctx.save();
        ctx.translate(f.x, f.baseY + Math.sin(t * 2.2 + f.phase) * 4.5);
        ctx.scale(f.dir * f.scale, f.scale);
        ctx.fillStyle = f.tint;
        GFX.ellipse(ctx, 0, 0, 9, 4.75); ctx.fill();
        const tw = 0.72 + 0.28 * Math.sin(t * 10.5 + f.phase);
        ctx.beginPath(); ctx.moveTo(-7.5, 0); ctx.lineTo(-7.5 - 8 * tw, 5.5); ctx.lineTo(-7.5 - 8 * tw, -5.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.72)'; GFX.circle(ctx, 5.2, 1.4, 1.2); ctx.fill();
        ctx.restore();
      }
    }

    // Static level layer (with 2.5D extruded depth behind it)
    if (this.mode25 && world.layer.solid) {
      const v = this.depthVec(1), N = 14;
      for (let k = N; k >= 1; k--) {
        ctx.save();
        ctx.translate(v.x * k / N, v.y * k / N);
        GFX.blitLayer(ctx, world.layer.solid);
        ctx.restore();
      }
    }
    GFX.blitLayer(ctx, world.layer);

    // Pit hazards: jets first, then wave/flame surfaces on top
    for (const hz of world.hazards) this.drawPitJet(ctx, hz);
    for (const hz of world.hazards) this.drawPitSurface(ctx, hz);
    for (const q of world.pillars || []) this.drawPillar(ctx, q);
    this.drawGroveTrees(ctx, world);

    // Swaying grass / kelp
    for (const b of world.blades) {
      ctx.save();
      ctx.translate(b.x, WC.groundY - 1);
      ctx.rotate(-b.angle);
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.moveTo(-1.8, 0);
      ctx.quadraticCurveTo(-2.2, b.h * 0.55, 0.6, b.h);
      ctx.quadraticCurveTo(1.8, b.h * 0.45, 1.8, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Cosmetic flowers (swaying a little)
    this.drawGroundFlowers(ctx, world);

    // Goal flag at top of the stairs
    const st = L.stairs;
    const fx = st.x + st.width / 2, fy = WC.secondFloorY;
    ctx.strokeStyle = 'rgb(224,214,196)'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy + 56); ctx.stroke();
    ctx.fillStyle = 'rgb(250,204,21)';
    GFX.circle(ctx, fx, fy + 58, 3); ctx.fill();
    ctx.fillStyle = 'rgb(239,68,68)'; ctx.strokeStyle = 'rgb(153,27,27)'; ctx.lineWidth = 1.3;
    const dir = L.isOdd ? -1 : 1; // flag points toward the level interior
    ctx.beginPath();
    ctx.moveTo(fx, fy + 54);
    for (let i = 1; i <= 6; i++) {
      const u = i / 6;
      ctx.lineTo(fx + dir * u * 30, fy + 54 - u * 4 + Math.sin(t * 5 - u * 5) * 3 * u);
    }
    for (let i = 6; i >= 1; i--) {
      const u = i / 6;
      ctx.lineTo(fx + dir * u * 30, fy + 40 + u * 0 + Math.sin(t * 5 - u * 5) * 3 * u - (u * 2));
    }
    ctx.lineTo(fx, fy + 40);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    ctx.restore();
  },

  drawPillar(ctx, q) {
    const t = this.gameTime, gy = WC.groundY, x = q.x, w = q.width;
    ctx.save();
    // warning on the floor before it rises: pulsing hazard stripes + cracks
    if (q.state === 'telegraph') {
      const pulse = 0.55 + 0.45 * Math.sin(t * 22);
      ctx.fillStyle = `rgba(255,176,40,${0.35 + 0.35 * pulse})`;
      GFX.rr(ctx, x - 5, gy - 1, w + 10, 7, 3); ctx.fill();
      ctx.strokeStyle = `rgba(60,36,10,${0.55 + 0.3 * pulse})`; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 4, gy + 4); ctx.lineTo(x + 12, gy - 2); ctx.lineTo(x + 20, gy + 4); ctx.lineTo(x + 28, gy - 2); ctx.lineTo(x + w - 4, gy + 4);
      ctx.stroke();
      GFX.text(ctx, '!', x + w / 2, gy + 34 + Math.sin(t * 18) * 3, '900 26px "SF Pro Rounded", system-ui, sans-serif', '#ffb02e', 'center', 'rgba(40,20,0,0.9)', 4);
    }
    if (q.h > 0.5) {
      const top = gy + q.h;
      const shake = q.state === 'rising' ? Math.sin(t * 60) * 0.7 : 0;
      ctx.translate(shake, 0);
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgb(132,142,164)'); g.addColorStop(0.45, 'rgb(176,186,206)'); g.addColorStop(1, 'rgb(96,106,130)');
      ctx.fillStyle = g; ctx.strokeStyle = 'rgb(48,56,78)'; ctx.lineWidth = 2.4;
      GFX.rr(ctx, x, gy - 2, w, q.h + 2, 5); ctx.fill(); ctx.stroke();
      // carved bands
      ctx.strokeStyle = 'rgba(48,56,78,0.45)'; ctx.lineWidth = 1.6;
      for (let by = gy + 22; by < top - 6; by += 26) { ctx.beginPath(); ctx.moveTo(x + 2, by); ctx.lineTo(x + w - 2, by); ctx.stroke(); }
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; GFX.rr(ctx, x + 6, gy + 4, 6, Math.max(2, q.h - 10), 3); ctx.fill();
      // cap with hazard stripes
      ctx.fillStyle = 'rgb(242,196,64)'; GFX.rr(ctx, x - 2, top - 9, w + 4, 11, 4); ctx.fill(); ctx.strokeStyle = 'rgb(48,56,78)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = 'rgba(40,30,10,0.75)';
      for (let sx = x + 2; sx < x + w - 6; sx += 14) { ctx.beginPath(); ctx.moveTo(sx, top - 8); ctx.lineTo(sx + 7, top - 8); ctx.lineTo(sx + 3, top + 1); ctx.lineTo(sx - 4, top + 1); ctx.closePath(); ctx.fill(); }
    }
    ctx.restore();
  },

  drawPitSurface(ctx, hz) {
    const pit = hz.pit, t = this.gameTime;
    const x0 = pit.x, x1 = pit.x + pit.width;
    const glowA = hz.state === 'telegraph' ? 0.95 + 0.35 * Math.abs(Math.sin(t * 22)) : (hz.state === 'erupting' ? 1.25 : 0.75);

    // Glow
    ctx.save();
    ctx.translate(pit.x + pit.width / 2, pit.kind === 'water' ? 36 : 34);
    ctx.scale(1, pit.kind === 'water' ? 0.55 : 0.72);
    const r = pit.width * (pit.kind === 'water' ? 0.65 : 0.75);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    const gc = pit.kind === 'water' ? [38, 199, 250] : [255, 112, 20];
    g.addColorStop(0, rgba(gc, 0.65)); g.addColorStop(0.45, rgba(gc, 0.2)); g.addColorStop(1, rgba(gc, 0));
    ctx.globalAlpha = clamp(pit.kind === 'water' ? 0.7 + 0.18 * Math.sin(t * 2.8) : 0.75 + 0.25 * Math.sin(t * 11), 0, 1) * Math.min(1.3, glowA) ;
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();

    if (pit.kind === 'water') {
      const off = hz.wave.offsets;
      const steps = hz.wave.count - 1;
      const sw = pit.width / steps;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      for (let i = 0; i <= steps; i++) ctx.lineTo(x0 + i * sw, 55 + Math.sin(i * 0.65 - t * 3.8) * 3.5 + off[i] * 0.55);
      ctx.lineTo(x1, 0); ctx.closePath();
      ctx.fillStyle = 'rgba(13,107,194,0.85)'; ctx.fill();

      ctx.beginPath();
      ctx.moveTo(x0, 0);
      for (let i = 0; i <= steps; i++) ctx.lineTo(x0 + i * sw, 50 + Math.sin(i * 0.78 + t * 4.8) * 3.8 + Math.cos(i * 0.35 - t * 2.4) * 1.4 + off[i]);
      ctx.lineTo(x1, 0); ctx.closePath();
      ctx.fillStyle = 'rgba(31,173,240,0.82)'; ctx.fill();

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const y = 50 + Math.sin(i * 0.78 + t * 4.8) * 3.8 + Math.cos(i * 0.35 - t * 2.4) * 1.4 + off[i];
        if (i === 0) ctx.moveTo(x0, y); else ctx.lineTo(x0 + i * sw, y);
      }
      ctx.strokeStyle = 'rgba(199,247,255,0.9)'; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.stroke();
    } else {
      const tongues = Math.max(6, Math.floor(pit.width / 13));
      const tw = pit.width / tongues;
      const flame = (baseH, amp, speed, phaseOff, fill) => {
        ctx.beginPath();
        ctx.moveTo(x0, 0);
        ctx.lineTo(x0, baseH * 0.55);
        for (let i = 0; i < tongues; i++) {
          const lx = x0 + i * tw, rx = lx + tw;
          const sway = Math.sin(t * speed + i * 1.7 + phaseOff) * (tw * 0.28);
          const tipY = baseH + Math.sin(t * speed * 1.35 + i * 2.3 + phaseOff) * amp;
          const dipY = baseH * 0.48 + Math.cos(t * speed + i * 1.1) * 4;
          ctx.quadraticCurveTo(lx + tw * 0.25, baseH * 0.78, (lx + rx) / 2 + sway, tipY);
          ctx.quadraticCurveTo(rx - tw * 0.22, baseH * 0.74, rx, dipY);
        }
        ctx.lineTo(x1, 0); ctx.closePath();
        ctx.fillStyle = fill; ctx.fill();
      };
      flame(52, 14, 7.5, 0.0, 'rgba(235,56,15,0.92)');
      flame(38, 11, 9.2, 1.4, 'rgba(255,143,20,0.9)');
      flame(23, 8, 11.4, 2.9, 'rgba(255,235,92,0.92)');
    }
  },

  drawPitJet(ctx, hz) {
    if (hz.state === 'idle' || hz.jetTop <= 56) return;
    const pit = hz.pit, t = this.gameTime;
    const cx = pit.x + pit.width / 2;
    const topY = hz.jetTop, baseY = 34;
    const tele = hz.state === 'telegraph';

    if (pit.kind === 'water') {
      const outerW = tele ? pit.width * 0.78 : pit.width * 0.68;
      const innerW = outerW * 0.54;
      const steps = 8, segH = Math.max(4, (topY - baseY) / steps);
      const column = (halfW, wob, freq, phase) => {
        ctx.beginPath();
        ctx.moveTo(cx - halfW * 1.12, baseY);
        for (let s = 1; s <= steps; s++) {
          const frac = s / steps, y = baseY + s * segH;
          const taper = 1 - 0.16 * Math.sin(frac * Math.PI);
          ctx.lineTo(cx - halfW * taper + Math.sin(t * freq - s * 0.9 + phase) * wob, y);
        }
        for (let s = steps; s >= 1; s--) {
          const frac = s / steps, y = baseY + s * segH;
          const taper = 1 - 0.16 * Math.sin(frac * Math.PI);
          ctx.lineTo(cx + halfW * taper + Math.sin(t * freq - s * 0.9 + phase + 1.3) * wob, y);
        }
        ctx.lineTo(cx + halfW * 1.12, baseY);
        ctx.closePath();
      };
      ctx.save();
      ctx.globalAlpha = tele ? 0.52 : 0.76;
      column(outerW * 0.5, tele ? 2.5 : 4.2, 14, 0); ctx.fillStyle = 'rgb(26,163,245)'; ctx.fill();
      ctx.globalAlpha = tele ? 0.62 : 0.86;
      column(innerW * 0.5, tele ? 1.8 : 3.0, 18, 1.8); ctx.fillStyle = 'rgb(158,240,255)'; ctx.fill();
      const capW = topY >= WC.pitJetMaxY - 12 ? pit.width * 0.96 : outerW * 1.05;
      const capH = tele ? 12 : 18;
      ctx.globalAlpha = tele ? 0.55 + 0.35 * Math.abs(Math.sin(t * 16)) : 0.92;
      ctx.fillStyle = 'rgb(230,252,255)';
      GFX.ellipse(ctx, cx, topY, capW * 0.5, capH * 0.5); ctx.fill();
      GFX.ellipse(ctx, cx, topY + capH * 0.2, capW * 0.34, capH * 0.36); ctx.fill();
      ctx.restore();
    } else {
      const outerW = tele ? pit.width * 0.80 : pit.width * 0.72;
      const innerW = outerW * 0.56;
      const steps = 9, segH = Math.max(4, (topY - baseY) / steps);
      const column = (halfW, sway, freq, phase) => {
        ctx.beginPath();
        ctx.moveTo(cx - halfW * 1.10, baseY);
        for (let s = 1; s <= steps; s++) {
          const frac = s / steps, y = baseY + s * segH;
          const flare = s === steps ? 0.75 : 1 - 0.12 * frac;
          ctx.lineTo(cx - halfW * flare + Math.sin(t * freq - s * 1.1 + phase) * sway * (0.4 + frac), y);
        }
        ctx.lineTo(cx + Math.sin(t * (freq + 3) + phase) * sway, topY + (tele ? 6 : 10));
        for (let s = steps; s >= 1; s--) {
          const frac = s / steps, y = baseY + s * segH;
          const flare = s === steps ? 0.75 : 1 - 0.12 * frac;
          ctx.lineTo(cx + halfW * flare + Math.sin(t * freq - s * 1.1 + phase + 1.5) * sway * (0.4 + frac), y);
        }
        ctx.lineTo(cx + halfW * 1.10, baseY);
        ctx.closePath();
      };
      ctx.save();
      ctx.globalAlpha = tele ? 0.55 : 0.84;
      column(outerW * 0.5, tele ? 3.2 : 5.8, 15, 0); ctx.fillStyle = 'rgb(245,61,15)'; ctx.fill();
      ctx.globalAlpha = tele ? 0.65 : 0.92;
      column(innerW * 0.5, tele ? 2.4 : 4.2, 19, 1.7); ctx.fillStyle = 'rgb(255,163,26)'; ctx.fill();
      const capW = topY >= WC.pitJetMaxY - 12 ? pit.width * 0.90 : outerW * 0.72;
      const capH = tele ? 12 : 16;
      ctx.globalAlpha = tele ? 0.5 + 0.45 * Math.abs(Math.sin(t * 18)) : 0.92;
      ctx.fillStyle = 'rgb(255,242,122)';
      GFX.ellipse(ctx, cx, topY, capW * 0.5, capH * 0.5); ctx.fill();
      ctx.restore();
    }
  },

  drawOceanWater(ctx, world, oy) {
    const t = this.gameTime;
    ctx.save();
    ctx.translate(0, oy);
    const baseY = WC.oceanWaterY;
    const steps = this.oceanWave.count - 1, sw = W / steps;
    const off = this.oceanWave.offsets;

    // Body gradient
    const g = ctx.createLinearGradient(0, WC.groundY, 0, baseY);
    g.addColorStop(0, 'rgba(10,92,163,0.52)');
    g.addColorStop(1, 'rgba(56,199,235,0.34)');
    ctx.beginPath();
    ctx.moveTo(0, WC.groundY);
    for (let i = 0; i <= steps; i++) {
      const y = baseY + Math.sin(i * 0.50 + t * 3.2) * 3.4 + Math.cos(i * 0.22 - t * 1.6) * 1.5 + off[i];
      ctx.lineTo(i * sw, y);
    }
    ctx.lineTo(W, WC.groundY); ctx.closePath();
    ctx.fillStyle = g; ctx.fill();

    // Back wave tint
    ctx.beginPath();
    ctx.moveTo(0, WC.groundY);
    for (let i = 0; i <= steps; i++) ctx.lineTo(i * sw, baseY + 4 + Math.sin(i * 0.4 - t * 2.6) * 3 + off[i] * 0.6);
    ctx.lineTo(W, WC.groundY); ctx.closePath();
    ctx.fillStyle = 'rgba(13,115,199,0.18)'; ctx.fill();

    // Caustics
    ctx.globalAlpha = 0.70 + 0.30 * Math.sin(t * 1.8);
    ctx.fillStyle = 'rgba(190,250,255,0.10)';
    for (let i = 0; i < 9; i++) {
      const cx = ((i * 131 + t * 18) % (W + 80)) - 40;
      ctx.beginPath();
      ctx.moveTo(cx, baseY - 4);
      ctx.lineTo(cx + 22, baseY - 4);
      ctx.lineTo(cx + 8 + Math.sin(t + i) * 10, WC.groundY + 6);
      ctx.lineTo(cx - 6 + Math.sin(t + i) * 10, WC.groundY + 6);
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Crest
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const y = baseY + Math.sin(i * 0.50 + t * 3.2) * 3.4 + Math.cos(i * 0.22 - t * 1.6) * 1.5 + off[i];
      if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * sw, y);
    }
    ctx.strokeStyle = 'rgba(214,252,255,0.9)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.stroke();
    ctx.restore();
  },

  /* ---------------- Characters ---------------- */
  /** Draw something scaled about its feet (visual-only character enlargement on portrait phones). */
  scaledAt(ctx, cx, fy, k, fn) {
    if (k === 1) { fn(); return; }
    ctx.save();
    ctx.translate(cx, fy); ctx.scale(k, k); ctx.translate(-cx, -fy);
    fn();
    ctx.restore();
  },

  /** Camera framing shared by the 2D and 3D renderers: how much of the world is visible (vw), the centre x and the centre y.
      Normal play is unchanged. In the boss arena (no pits, pillars or ceiling) the view eases in so the fighters are bigger;
      it zooms back out when they get far apart so both stay on screen. */
  cameraStep() {
    const portrait = !!this.portraitView;
    const px = this.p.x + WC.playerWidth / 2;
    let nvw, ncx, ncy;
    if (portrait) { nvw = D3.portraitViewW; ncx = px; ncy = D3.portraitCenterY; }
    else { nvw = 768; ncx = W / 2 + (px - W / 2) * 0.55; ncy = H / 2; }
    const zt = (this.battle && this.world.layout.isArena) ? 1 : 0;
    this.battleZ = this.battleZ === undefined ? zt : this.battleZ + (zt - this.battleZ) * 0.06;
    if (Math.abs(zt - this.battleZ) < 0.003) this.battleZ = zt;
    const z = this.battleZ;
    if (z > 0) {
      const b = this.battle && this.battle.boss;
      const bx = b ? b.x : W - 150;
      const gap = Math.abs(px - bx);
      const bvw = clamp(gap + 300, portrait ? D3.battleViewWPortrait : D3.battleViewW, 900);
      const bcx = clamp((px + bx) / 2, px - (bvw / 2 - 110), px + (bvw / 2 - 110));   // fighters' midpoint, but the player always stays well inside the view
      nvw = lerp(nvw, bvw, z); ncx = lerp(ncx, bcx, z); ncy = lerp(ncy, portrait ? D3.portraitCenterY : 172, z);
    }
    if (portrait || z > 0) ncx = clamp(ncx, nvw / 2, W - nvw / 2);
    const f = this.camVisW === undefined ? 1 : 0.07;
    this.camVisW = this.camVisW === undefined ? nvw : this.camVisW + (nvw - this.camVisW) * f;
    this.camCx = this.camCx === undefined ? ncx : this.camCx + (ncx - this.camCx) * f;
    this.camCy = this.camCy === undefined ? ncy : this.camCy + (ncy - this.camCy) * f;
    return { vw: this.camVisW, cx: this.camCx, cy: this.camCy };
  },

  /** Sets the 2D transform for the current view (landscape / zoomed boss arena / portrait phone). */
  apply2DView(ctx, canvas, dpr, portrait) {
    const ct = this.cameraStep();
    const cw = canvas.width, ch = canvas.height;
    if (portrait) {
      const S = cw / ct.vw;
      this.cam2dX = ct.cx - ct.vw / 2;
      const theme = this.world.skyTheme;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgb(${theme.top.join(',')})`;
      ctx.fillRect(0, 0, cw, ch);
      const y0 = ch / 2 + ct.cy * S;                        // canvas row of world y = 0
      GFX.skyFloorY = 0;
      if (y0 < ch) {
        const g = ctx.createLinearGradient(0, y0, 0, ch);
        g.addColorStop(0, 'rgb(160,110,96)'); g.addColorStop(0.5, 'rgb(112,74,78)'); g.addColorStop(1, 'rgb(60,38,56)');
        ctx.fillStyle = g;
        ctx.fillRect(0, y0, cw, ch - y0);
      }
      ctx.setTransform(S, 0, 0, -S, -this.cam2dX * S, y0);
    } else if (this.battleZ > 0.002) {
      const S = cw / ct.vw;
      GFX.skyFloorY = -10;
      ctx.setTransform(S, 0, 0, -S, -(ct.cx - ct.vw / 2) * S, ch / 2 + ct.cy * S);
    } else {
      GFX.skyFloorY = -10;
      ctx.setTransform(dpr, 0, 0, -dpr, 0, H * dpr);
    }
  },

  /* ---------------- Big boss + axe + battle FX ---------------- */
  bossList() {
    const out = [];
    if (this.roamBoss) out.push(this.roamBoss);
    if (this.battle && this.battle.boss) out.push(this.battle.boss);
    return out;
  },

  drawBoss(ctx, o) {
    const t = this.gameTime;
    const bounce = (o.state === 'walk' || o.state === 'idle') ? Math.abs(Math.sin(o.walkCycle)) * 3 : 0;
    const w = BOSS.w, h = BOSS.h;
    ctx.save();
    if (o.dead) ctx.globalAlpha *= clamp(1 - (o.deadT - 0.6) / 0.7, 0, 1);
    ctx.translate(o.x, o.y + bounce);
    ctx.scale(o.sqX, o.sqY);
    const flash = o.flash > 0;
    const C = flash ? { top: 'rgb(255,255,255)', bot: 'rgb(255,226,226)', stroke: 'rgb(255,200,200)', foot: 'rgb(255,255,255)' }
      : (o.phase2 ? { top: 'rgb(226,62,72)', bot: 'rgb(130,18,48)', stroke: 'rgb(60,6,26)', foot: 'rgb(110,16,40)' }
        : { top: 'rgb(176,60,150)', bot: 'rgb(96,24,100)', stroke: 'rgb(40,8,52)', foot: 'rgb(80,18,84)' });
    // feet + arms
    const step = Math.sin(o.walkCycle) * 5;
    ctx.fillStyle = C.foot; ctx.strokeStyle = C.stroke; ctx.lineWidth = 2.2;
    GFX.circle(ctx, -15 + step, 6, 8); ctx.fill(); ctx.stroke();
    GFX.circle(ctx, 15 - step, 6, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.top;
    GFX.circle(ctx, -w / 2 - 3, h * 0.38 - step * 0.5, 7); ctx.fill(); ctx.stroke();
    GFX.circle(ctx, w / 2 + 3, h * 0.38 + step * 0.5, 7); ctx.fill(); ctx.stroke();
    // horns
    ctx.fillStyle = 'rgb(250,236,200)'; ctx.strokeStyle = C.stroke; ctx.lineWidth = 2;
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(sx * 14, h - 6); ctx.lineTo(sx * 30, h + 16); ctx.lineTo(sx * 26, h - 12); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    GFX.blobBody(ctx, -w / 2, 8, w, h - 8, C, 18, 3);
    // face
    const eyeY = h * 0.6;
    const look = o.facing || 1;
    for (const ex of [-14, 14]) {
      ctx.fillStyle = '#fff'; GFX.circle(ctx, ex, eyeY, 9); ctx.fill();
      ctx.fillStyle = 'rgb(26,13,18)'; GFX.circle(ctx, ex + look * 3, eyeY - 1, 4.6); ctx.fill();
      ctx.fillStyle = '#fff'; GFX.circle(ctx, ex + look * 3 - 1.4, eyeY + 0.6, 1.5); ctx.fill();
    }
    ctx.strokeStyle = C.stroke; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-26, eyeY + 14); ctx.lineTo(-6, eyeY + 8); ctx.moveTo(26, eyeY + 14); ctx.lineTo(6, eyeY + 8); ctx.stroke();
    // mouth with fangs
    const open = o.state === 'tele_slam' || o.state === 'tele_dash' || o.state === 'tele_summon' || o.state === 'slam_air';
    const mh = open ? 17 : 10;
    ctx.fillStyle = 'rgb(40,6,26)';
    GFX.rr(ctx, -13, h * 0.2, 26, mh, 5); ctx.fill();
    ctx.fillStyle = '#fff';
    for (const fx of [-8, 8]) { ctx.beginPath(); ctx.moveTo(fx - 3, h * 0.2 + mh); ctx.lineTo(fx, h * 0.2 + mh - 7); ctx.lineTo(fx + 3, h * 0.2 + mh); ctx.closePath(); ctx.fill(); }
    // telegraph marker
    if (o.state === 'tele_slam' || o.state === 'tele_dash' || o.state === 'tele_summon') {
      GFX.text(ctx, '!', 0, h + 40 + Math.sin(t * 18) * 3, '900 34px "SF Pro Rounded", system-ui, sans-serif', '#ff4d4d', 'center', 'rgba(30,0,0,0.9)', 5);
    }
    ctx.restore();
  },

  /** Axe angle (radians, y-up world) for the current swing, or the resting pose. */
  axePose() {
    const p = this.p, ax = p.axe;
    if (!ax) return { phi: 0.55 + Math.sin(this.gameTime * 2.4) * 0.03, swing: 0, u: 0 };
    const u = clamp(ax.t / ax.dur, 0, 1);
    // wind-up (back), fast chop, follow-through
    let phi;
    if (u < 0.16) phi = lerp(0.55, 1.35, u / 0.16);
    else if (u < 0.52) phi = lerp(1.35, -1.55, easeOutCubic((u - 0.16) / 0.36));
    else phi = lerp(-1.55, 0.2, (u - 0.52) / 0.48);
    return { phi, swing: (u >= 0.16 && u < 0.6) ? 1 : 0, u };
  },

  drawGroundFlowers(ctx, world) {
    const L = world.layout;
    if (!L.flowers || !L.flowers.length) return;
    const pal = FLOWER_COLORS[L.season === 'winter' ? 'winter' : 'warm'];
    const t = this.gameTime;
    for (const f of L.flowers) {
      const sway = Math.sin(t * 1.7 + f.phase) * 0.09 + (f.bend || 0) + (this.wind ? this.wind.env * 0.3 : 0);
      const [r, g, b] = pal[f.c % pal.length];
      ctx.save();
      ctx.translate(f.x, WC.groundY - 1);
      ctx.rotate(-sway);
      ctx.strokeStyle = 'rgb(70,150,80)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(1.2, f.h * 0.5, 0, f.h); ctx.stroke();
      ctx.fillStyle = 'rgb(86,170,92)';
      ctx.beginPath(); ctx.ellipse(2.8, f.h * 0.35, 3, 1.4, -0.5, 0, 6.3); ctx.fill();
      const pr = 2.6 + f.h * 0.09;
      ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.strokeStyle = `rgba(${r * 0.6 | 0},${g * 0.6 | 0},${b * 0.6 | 0},0.55)`; ctx.lineWidth = 0.8;
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2 + 0.3;
        ctx.beginPath(); ctx.arc(Math.cos(a) * pr * 0.95, f.h + Math.sin(a) * pr * 0.95, pr * 0.72, 0, 6.3); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = 'rgb(255,214,90)'; ctx.beginPath(); ctx.arc(0, f.h, pr * 0.55, 0, 6.3); ctx.fill();
      ctx.restore();
    }
    this.drawButterflies(ctx, world);
  },

  /** The axe is shown in the boss arena and on the grove rest floor. */
  axeActive() { return !!this.battle || this.isGrove(); },

  /** One colourful tree (also used, smaller and fainter, for the background forest). */
  drawTree(ctx, t, x, opt) {
    const o = opt || {};
    const [r, g, b] = TREE_COLORS[t.color];
    const shade = (k) => `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
    ctx.save();
    ctx.translate(x, WC.groundY - 1);
    if (o.s) ctx.scale(o.s, o.s);
    if (o.alpha) ctx.globalAlpha *= o.alpha;
    const w = t.w, h = t.h, cr = t.crown;
    if (t.state === 'gone') {
      ctx.fillStyle = 'rgb(122,86,52)'; ctx.strokeStyle = 'rgb(66,42,22)'; ctx.lineWidth = 1.6;
      GFX.rr(ctx, -w / 2, 0, w, 11, 3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgb(214,176,120)'; ctx.beginPath(); ctx.ellipse(0, 11, w / 2 - 1, 3, 0, 0, 6.3); ctx.fill();
      ctx.restore(); return;
    }
    if (t.state === 'falling') { const u = easeInCubic ? easeInCubic(t.fall) : t.fall * t.fall; ctx.rotate(-t.dir * u * Math.PI / 2 * 0.98); }
    if (t.shake > 0) ctx.translate(Math.sin(t.shake * 70) * 3 * (t.shake / 0.28), 0);
    ctx.fillStyle = 'rgb(140,98,60)'; ctx.strokeStyle = 'rgb(70,44,24)'; ctx.lineWidth = 1.8;
    GFX.rr(ctx, -w / 2, 0, w, h, 5); ctx.fill(); ctx.stroke();
    if (!o.s) { ctx.fillStyle = 'rgba(255,230,190,0.28)'; ctx.fillRect(-w / 2 + 4, 6, 4, h - 14); }
    // crown: three overlapping puffs
    ctx.strokeStyle = shade(0.55); ctx.lineWidth = 2;
    const puffs = [[0, h + cr * 0.18, cr * 0.5, 1], [-cr * 0.34, h - cr * 0.08, cr * 0.38, 0.9], [cr * 0.34, h - cr * 0.08, cr * 0.38, 0.86]];
    for (const [px, py, pr, k] of puffs) { ctx.fillStyle = shade(k); GFX.circle(ctx, px, py, pr); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = 'rgba(255,255,255,0.3)'; GFX.circle(ctx, -cr * 0.14, h + cr * 0.3, cr * 0.16); ctx.fill();
    ctx.restore();
  },

  drawGroveTrees(ctx, world) {
    const L = world.layout;
    if (!L.isGrove) return;
    for (const d of L.decorTrees || []) {
      const t = { color: d.color, w: 14, h: d.h * 0.5, crown: d.h * 0.52, state: 'standing', fall: 0, shake: 0, dir: 1 };
      this.drawTree(ctx, t, d.x, { s: d.s, alpha: 0.35 + 0.3 * d.depth });
    }
    for (const t of world.trees || []) this.drawTree(ctx, t, t.x);
  },

  drawAxe(ctx) {
    const p = this.p;
    if (!this.axeActive() || !p.visible || this.flipAngle() !== 0) return;
    const pose = this.axePose();
    const f = p.axe ? p.axe.dir : p.facing;
    const CS = this.charScale;
    const hx = p.x + WC.playerWidth / 2 + f * 10 * CS, hy = p.y + WC.playerHeight * 0.52 * CS;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.scale(f * CS, CS);
    ctx.rotate(pose.phi);
    // handle
    ctx.fillStyle = 'rgb(150,100,52)'; ctx.strokeStyle = 'rgb(70,42,20)'; ctx.lineWidth = 1.4;
    GFX.rr(ctx, -2.2, -8, 4.4, 40, 2); ctx.fill(); ctx.stroke();
    // blade
    ctx.fillStyle = 'rgb(205,215,230)'; ctx.strokeStyle = 'rgb(70,84,110)';
    ctx.beginPath(); ctx.moveTo(2, 33); ctx.quadraticCurveTo(22, 40, 21, 16); ctx.lineTo(2, 22); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.moveTo(8, 33); ctx.quadraticCurveTo(18, 35, 18, 22); ctx.lineTo(14, 26); ctx.closePath(); ctx.fill();
    ctx.restore();
  },

  /** Shock waves, slash trail and other battle overlays (shared by the 2D and 3D renderers). */
  drawBattleFx(ctx) {
    for (const w of this.waves || []) {
      ctx.save();
      ctx.translate(w.x, WC.groundY);
      const a = clamp(w.life / 0.5, 0, 1);
      ctx.fillStyle = `rgba(190,150,255,${0.75 * a})`; ctx.strokeStyle = `rgba(255,255,255,${0.9 * a})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-w.dir * 6, 0); ctx.quadraticCurveTo(w.dir * 4, 30, w.dir * 12, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    const p = this.p;
    if (this.axeActive() && p.axe) {
      const pose = this.axePose();
      if (pose.swing) {
        const CS = this.charScale;
        const f = p.axe.dir, cx = p.x + WC.playerWidth / 2 + f * 10 * CS, cy = p.y + WC.playerHeight * 0.52 * CS;
        ctx.save();
        ctx.translate(cx, cy); ctx.scale(f * CS, CS);
        const a1 = Math.PI / 2 + pose.phi;                  // current blade direction (y-up canvas angle)
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(0, 0, 44, a1 - 0.1, a1 + 0.9); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,226,120,0.55)'; ctx.lineWidth = 9;
        ctx.beginPath(); ctx.arc(0, 0, 44, a1 + 0.1, a1 + 1.0); ctx.stroke();
        ctx.restore();
      }
    }
  },

  drawRed(ctx, r) {
    const t = this.gameTime;
    const p = this.p;
    const marching = r.landed && !r.waiting;
    const bounce = marching ? Math.abs(Math.sin(r.walkCycle)) * 2.4 : (r.waiting ? Math.abs(Math.sin(t * 7.5)) * 1.0 : 0);
    const cx = r.x + WC.redWidth / 2;
    ctx.save();
    ctx.translate(cx, r.y + bounce);
    if (!r.landed) { ctx.translate(0, 14); ctx.rotate(r.rot); ctx.translate(0, -14); }
    else if (r.waiting) ctx.rotate(r.walkDir * 0.08 + Math.sin(t * 9) * 0.03);
    else ctx.rotate(-r.walkDir * 0.06 + Math.sin(r.walkCycle) * 0.045);
    ctx.scale(r.sqX, r.sqY);

    const step = marching ? Math.sin(r.walkCycle) * 3.2 : 0;
    const pump = marching ? Math.sin(r.walkCycle) * 2.8 : 0;
    const C = GFX.COLORS.red;
    ctx.fillStyle = C.foot; ctx.strokeStyle = C.stroke; ctx.lineWidth = 1.2;
    GFX.circle(ctx, -5 + step, 2.6, 3.2); ctx.fill(); ctx.stroke();
    GFX.circle(ctx, 5 - step, 2.6, 3.2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.top;
    GFX.circle(ctx, -14, 11 - pump, 3.1); ctx.fill(); ctx.stroke();
    GFX.circle(ctx, 14, 11 + pump, 3.1); ctx.fill(); ctx.stroke();
    GFX.blobBody(ctx, -13, 4, 26, 24, C, 7.5, 2.2);

    // Angry face
    const lookUp = r.landed && p.state === 'hanging' && Math.abs(cx - (p.x + WC.playerWidth / 2)) < 44;
    const eyeY = WC.redHeight - 10.5;
    for (const ex of [-5, 5]) {
      ctx.fillStyle = '#fff'; GFX.circle(ctx, ex, eyeY, 4); ctx.fill();
      ctx.fillStyle = 'rgb(26,13,18)';
      GFX.circle(ctx, ex + (lookUp ? 0 : r.walkDir * 1.4), eyeY + (lookUp ? 2.1 : 0), 2.2); ctx.fill();
      ctx.fillStyle = '#fff'; GFX.circle(ctx, ex + (lookUp ? 0 : r.walkDir * 1.4) - 0.7, eyeY + (lookUp ? 2.1 : 0) + 0.8, 0.8); ctx.fill();
    }
    ctx.strokeStyle = 'rgb(77,10,13)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-9, eyeY + 6); ctx.lineTo(-2, eyeY + 3.4); ctx.moveTo(9, eyeY + 6); ctx.lineTo(2, eyeY + 3.4); ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 7.6, 3.2, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
    ctx.fillStyle = 'rgba(255,170,170,0.35)';
    GFX.ellipse(ctx, -10, eyeY - 5, 3.2, 2); ctx.fill();
    GFX.ellipse(ctx, 10, eyeY - 5, 3.2, 2); ctx.fill();

    if (lookUp) {
      GFX.text(ctx, '?', 0, WC.redHeight + 14 + Math.sin(t * 11) * 2.5, '900 20px "SF Pro Rounded", system-ui, sans-serif', '#fde047', 'center', 'rgba(20,12,0,0.9)', 4);
    }
    ctx.restore();
  },

  drawFlower(ctx, f) {
    const t = this.gameTime;
    const isSkip = f.landed && !f.waiting;
    const hop = isSkip ? Math.abs(Math.sin(f.walkCycle * 0.72)) * 6.8 : (f.waiting ? Math.abs(Math.sin(t * 6)) * 1.6 : 0);
    ctx.save();
    ctx.translate(f.x + 13, f.y + hop);
    // glow halo
    const hs = 0.92 + 0.16 * Math.sin(t * 5.2);
    const g = ctx.createRadialGradient(0, 14, 0, 0, 14, 30 * hs);
    g.addColorStop(0, 'rgba(255,224,102,0.55)'); g.addColorStop(1, 'rgba(255,224,102,0)');
    ctx.fillStyle = g; ctx.fillRect(-34, -20, 68, 68);

    if (!f.landed) { ctx.translate(0, 14); ctx.rotate(f.rot); ctx.translate(0, -14); }
    else if (f.waiting) ctx.rotate(f.walkDir * 0.08 + Math.sin(t * 7.2) * 0.04);
    else ctx.rotate(Math.sin(f.walkCycle * 0.72) * 0.11);
    ctx.scale(f.sqX, f.sqY);

    // petal crown
    ctx.save();
    ctx.translate(0, 14); ctx.rotate(f.crown);
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate(i * Math.PI / 4);
      const pg = ctx.createLinearGradient(0, 5, 0, 18);
      pg.addColorStop(0, 'rgb(245,163,13)'); pg.addColorStop(0.58, 'rgb(255,224,56)'); pg.addColorStop(1, 'rgb(255,247,166)');
      ctx.fillStyle = pg; ctx.strokeStyle = 'rgba(184,102,8,0.9)'; ctx.lineWidth = 1.2;
      GFX.ellipse(ctx, 0, 11.6, 5.2, 6.1); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    const stepF = isSkip ? Math.sin(f.walkCycle) * 3.2 : 0;
    const flutter = isSkip ? Math.sin(f.walkCycle * 1.8) * 0.34 : Math.sin(t * 8) * 0.18;
    const C = GFX.COLORS.gold;
    ctx.fillStyle = C.foot; ctx.strokeStyle = C.stroke; ctx.lineWidth = 1.1;
    GFX.circle(ctx, -5 + stepF, 2.4, 3); ctx.fill(); ctx.stroke();
    GFX.circle(ctx, 5 - stepF, 2.4, 3); ctx.fill(); ctx.stroke();
    // leaf arms
    for (const d of [-1, 1]) {
      ctx.save();
      ctx.translate(d * 12, 11);
      ctx.rotate(d * (0.45 + d * flutter * -1));
      ctx.fillStyle = 'rgb(87,222,112)'; ctx.strokeStyle = 'rgb(31,117,51)'; ctx.lineWidth = 1;
      GFX.ellipse(ctx, d * 4, 0, 4.6, 2.3); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    GFX.blobBody(ctx, -12, 4, 24, 22, C, 7, 2);
    GFX.face(ctx, {
      eyeY: 17, eyeSep: 5, eyeR: 3.4, pupilR: 1.9, shiftX: f.walkDir * 0.9, shiftY: 0, blink: false, happy: isSkip && Math.sin(f.walkCycle * 0.72) > 0.2,
      mouthO: false, cheekY: 12.5, cheekX: 8.8, cheekScale: 1, cheekW: 0.9, smileY: 10, smileR: 3.4, stroke: C.stroke,
      cheekColor: 'rgba(255,128,148,0.6)',
    });
    ctx.restore();
  },

  drawPlayer(ctx) {
    const p = this.p;
    if (!p.visible) return;
    const t = this.gameTime;
    const fl = this.playerFlags();
    const hanging = p.state === 'hanging';
    const dying = this.phase === 'dying';
    const w = WC.playerWidth, h = WC.playerHeight;
    const cx = p.x + w / 2;
    const walkHop = (p.grounded && Math.abs(p.vx) > 1 && !hanging) ? Math.abs(Math.sin(p.walkCycle)) * 2.6 : 0;
    const jitter = fl.lowGrip ? Math.sin(t * 42) * 1.05 : 0;

    ctx.save();
    ctx.translate(cx + jitter, p.y + walkHop);
    if (p.appearScale !== 1) ctx.scale(p.appearScale, p.appearScale);

    // Soft ground shadow handled separately
    if (hanging) {
      ctx.translate(0, h); ctx.rotate(p.lean); ctx.translate(0, -h);
    } else if (dying && this.lastDeathReason === 'pitFire') {
      ctx.translate(0, h / 2); ctx.rotate(p.lean); ctx.translate(0, -h / 2);
    } else {
      ctx.rotate(p.lean);
      const fa = this.flipAngle();
      if (fa) { ctx.translate(0, h / 2); ctx.rotate(fa); ctx.translate(0, -h / 2); }
    }
    ctx.scale(p.sqX, p.sqY);

    if (p.invuln > 0 && p.redFlash <= 0 && !dying) ctx.globalAlpha *= (Math.floor(t * 16) % 2 === 0 ? 0.52 : 1.0);

    const flashRed = (p.redFlash > 0 && Math.floor(t * 24) % 2 === 0) || (dying && this.lastDeathReason === 'pitFire');
    const flashGood = p.goodFlash > 0 && !flashRed && !dying;
    const dino = this.character === 'dino';
    const C = flashRed ? GFX.COLORS.hurt : (flashGood ? GFX.COLORS.good : (dino ? GFX.COLORS.dino : GFX.COLORS.green));

    // Hands
    const shimmy = (hanging && Math.abs(p.vx) > 5 && p.hangAnchored) ? Math.sin(p.hangWalk) : 0;
    if (hanging || p.onStairs) {
      ctx.fillStyle = C.top; ctx.strokeStyle = C.stroke; ctx.lineWidth = 1.6;
      let hl, hr;
      if (hanging) {
        hl = [-w / 2 + 4 + shimmy * 3.2, h - 1.5 + Math.max(0, shimmy) * 2.2];
        hr = [w / 2 - 4 - shimmy * 3.2, h - 1.5 + Math.max(0, -shimmy) * 2.2];
      } else {
        const reach = Math.sin(p.walkCycle) * 4.8;
        hl = [-w / 2 + 1, h * 0.56 + reach]; hr = [w / 2 - 1, h * 0.56 - reach];
      }
      GFX.circle(ctx, hl[0], hl[1], 3.8); ctx.fill(); ctx.stroke();
      GFX.circle(ctx, hr[0], hr[1], 3.8); ctx.fill(); ctx.stroke();
    }

    // Feet
    let fL, fR;
    if (hanging) {
      const dx = Math.sin(t * 5.2) * 2.4 - (p.vx / WC.hangMoveSpeed) * 2.5;
      const ky = Math.sin(t * (Math.abs(p.vx) > 5 ? 11 : 8.2)) * 2.4;
      fL = [-6 + dx, 3.2 + ky]; fR = [6 + dx, 3.2 - ky];
    } else if (p.onStairs) {
      const fs = Math.sin(p.walkCycle) * 2.8;
      fL = [-6, 3.2 - fs]; fR = [6, 3.2 + fs];
    } else {
      const wo = (p.grounded && Math.abs(p.vx) > 1) ? Math.sin(p.walkCycle) * 3.8 : 0;
      fL = [-6 + wo, 3.2]; fR = [6 - wo, 3.2];
    }
    ctx.fillStyle = C.foot; ctx.strokeStyle = C.stroke; ctx.lineWidth = 1.5;
    GFX.circle(ctx, fL[0], fL[1], 3.9); ctx.fill(); ctx.stroke();
    GFX.circle(ctx, fR[0], fR[1], 3.9); ctx.fill(); ctx.stroke();

    // Dino: tail + back spikes behind the body
    if (dino) GFX.dinoBack(ctx, w, h, p.facing, t, C);

    // Sprout (behind body top)
    if (!dino) {
    ctx.save();
    ctx.translate(0, h - 4);
    ctx.rotate(p.sprout);
    ctx.strokeStyle = 'rgb(15,102,46)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-1.5, 5, 0.5, 9); ctx.stroke();
    for (const d of [-1, 1]) {
      ctx.save();
      ctx.translate(0.5, 9);
      ctx.rotate(-d * 0.75 + 0);
      ctx.fillStyle = d < 0 ? 'rgb(97,240,140)' : 'rgb(56,214,102)'; ctx.strokeStyle = 'rgb(15,102,46)'; ctx.lineWidth = 1.2;
      GFX.ellipse(ctx, 0, 4.6, 2.9, 5.2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    }

    // Body
    GFX.blobBody(ctx, -w / 2, 4, w, h - 4, C, 8.5, 2.4);
    if (dino) GFX.dinoFront(ctx, w, h, C);

    // Face
    const hideNormal = dying;
    const showHappy = !dying && !flashRed && (p.happyEye > 0 || (this.world.layout.isOceanFloor && this.refilling));
    const isChomp = p.chomp > 0;
    const showO = dying || flashRed || isChomp || (!p.grounded && !hanging && !p.onStairs && p.vy < -360);
    let shiftX;
    if (hanging && Math.abs(p.vx) > 5) shiftX = p.facing * 1.9;
    else if (hanging || fl.lowBreath) shiftX = 0;
    else if (fl.teetering) shiftX = fl.teeterDir * 1.9;
    else if (p.idleLookT > 0) shiftX = p.idleLook * 2.0;
    else shiftX = p.facing * 1.9;
    let shiftY;
    if (hanging || fl.lowBreath) shiftY = 2.0;
    else if (fl.teetering) shiftY = -1.9;
    else if (p.vy > 80) shiftY = 1.3;
    else if (p.vy < -220) shiftY = -1.1;
    else shiftY = 0;
    const puff = fl.lowBreath ? 1.48 + 0.16 * Math.abs(Math.sin(t * 11)) : 1;

    GFX.face(ctx, {
      eyeY: h - 13, eyeSep: 5.6, eyeR: 4.6, pupilR: 2.7, shiftX, shiftY,
      blink: p.blink < 0 && !flashRed && !hideNormal && !showHappy,
      happy: showHappy, dizzy: dying, mouthO: showO, mouthScale: isChomp ? 1.32 : 1,
      cheekY: h - 18.5, cheekX: 10, cheekScale: puff, cheekW: 1.5,
      cheekColor: fl.lowBreath ? 'rgba(255,92,122,0.78)' : 'rgba(255,140,158,0.52)',
      smileY: h - 22.6, smileR: 4.4, stroke: C.stroke,
    });

    // Sweat drop
    if ((fl.lowBreath || fl.teetering || fl.lowGrip) && !dying) {
      const dc = (t * 1.8) % 1;
      ctx.globalAlpha *= 1 - dc * 0.55;
      ctx.fillStyle = 'rgba(158,224,255,0.95)';
      ctx.beginPath();
      const sx = 12.5, sy = h - 6.5 - dc * 4.5;
      ctx.moveTo(sx, sy + 4); ctx.quadraticCurveTo(sx + 3, sy - 1, sx, sy - 3.5); ctx.quadraticCurveTo(sx - 3, sy - 1, sx, sy + 4);
      ctx.fill();
    }
    ctx.restore();

    // Ground contact shadow
    if (this.phase === 'playing' && this.world.layout.isOverSolidGround(p.x, w) && p.y >= WC.groundY - 2) {
      const above = Math.max(0, p.y - WC.groundY);
      const f = Math.max(0.26, 1 - above / 220);
      ctx.save();
      ctx.globalAlpha *= 0.30 * f;
      ctx.fillStyle = '#000';
      GFX.ellipse(ctx, cx, WC.groundY + 1, 15 * f, 3.4 * f); ctx.fill();
      ctx.restore();
    }
  },

  /* ---------------- Weather & FX ---------------- */
  drawWeather(ctx) {
    for (const w of this.weather) {
      const fadeIn = clamp(w.age / 0.6, 0, 1), fadeOut = clamp((w.maxAge - w.age) / 1.2, 0, 1);
      const a = Math.min(fadeIn, fadeOut);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(w.x, w.y);
      ctx.rotate(w.rot);
      switch (w.kind) {
        case 'petal':
          ctx.fillStyle = 'rgba(255,184,214,0.85)'; GFX.ellipse(ctx, 0, 0, w.size, w.size * 0.55); ctx.fill();
          ctx.fillStyle = 'rgba(255,224,236,0.9)'; GFX.ellipse(ctx, 0.6, 0.4, w.size * 0.5, w.size * 0.25); ctx.fill();
          break;
        case 'firefly': {
          const pulse = 0.5 + 0.5 * Math.sin(w.age * 3.4 + w.phase);
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w.size * 5);
          g.addColorStop(0, `rgba(255,240,128,${0.8 * pulse})`); g.addColorStop(1, 'rgba(255,240,128,0)');
          ctx.fillStyle = g; GFX.circle(ctx, 0, 0, w.size * 5); ctx.fill();
          ctx.fillStyle = `rgba(255,252,199,${0.5 + 0.5 * pulse})`; GFX.circle(ctx, 0, 0, w.size * 0.8); ctx.fill();
          break;
        }
        case 'leaf':
          ctx.fillStyle = w.hue; GFX.ellipse(ctx, 0, 0, w.size, w.size * 0.5); ctx.fill();
          ctx.strokeStyle = 'rgba(80,30,10,0.5)'; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(-w.size, 0); ctx.lineTo(w.size, 0); ctx.stroke();
          break;
        case 'snow':
          ctx.fillStyle = 'rgba(255,255,255,0.92)'; GFX.circle(ctx, 0, 0, w.size); ctx.fill();
          break;
      }
      ctx.restore();
    }
  },

  drawFx(ctx) {
    for (const f of this.fx) {
      const k = clamp(f.life / f.max, 0, 1);
      ctx.save();
      switch (f.k) {
        case 'puff':
          ctx.globalAlpha = k * 0.8; ctx.fillStyle = f.color;
          GFX.circle(ctx, f.x, f.y, f.r * (1.6 - 0.6 * k)); ctx.fill();
          break;
        case 'dot':
          ctx.globalAlpha = Math.min(1, k * 1.6); ctx.fillStyle = f.color;
          GFX.circle(ctx, f.x, f.y, f.r * (0.4 + 0.6 * k)); ctx.fill();
          break;
        case 'bubble':
          ctx.globalAlpha = Math.min(1, k * 1.8);
          ctx.fillStyle = f.color; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 0.9;
          GFX.circle(ctx, f.x, f.y, f.r); ctx.fill(); ctx.stroke();
          break;
        case 'star': {
          ctx.globalAlpha = k; ctx.fillStyle = f.color;
          const r = f.r * (0.5 + k * 0.7);
          ctx.beginPath();
          ctx.moveTo(f.x, f.y + r); ctx.lineTo(f.x + r * 0.32, f.y + r * 0.32); ctx.lineTo(f.x + r, f.y); ctx.lineTo(f.x + r * 0.32, f.y - r * 0.32);
          ctx.lineTo(f.x, f.y - r); ctx.lineTo(f.x - r * 0.32, f.y - r * 0.32); ctx.lineTo(f.x - r, f.y); ctx.lineTo(f.x - r * 0.32, f.y + r * 0.32);
          ctx.closePath(); ctx.fill();
          break;
        }
        case 'rect':
          ctx.globalAlpha = Math.min(1, k * 2); ctx.fillStyle = f.color;
          ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.fillRect(-f.r, -f.r * 0.5, f.r * 2, f.r);
          break;
        case 'petal':
          ctx.globalAlpha = Math.min(1, k * 1.6); ctx.fillStyle = f.color;
          ctx.translate(f.x, f.y); ctx.rotate(f.rot); GFX.ellipse(ctx, 0, 0, f.r, f.r * 0.55); ctx.fill();
          break;
        case 'ring': {
          const u = 1 - k;
          ctx.globalAlpha = k; ctx.strokeStyle = f.color; ctx.lineWidth = f.lw * k + 0.6;
          GFX.circle(ctx, f.x, f.y, f.r + (f.maxR - f.r) * easeOutCubic(u)); ctx.stroke();
          break;
        }
        case 'ghost': {
          ctx.globalAlpha = k * 0.34;
          ctx.fillStyle = 'rgb(122,255,166)';
          GFX.rr(ctx, f.x, f.y + 4, WC.playerWidth, WC.playerHeight - 4, 8); ctx.fill();
          break;
        }
        case 'streak': {
          ctx.globalAlpha = k * 0.7;
          const g = ctx.createLinearGradient(0, f.y, 0, f.y2);
          g.addColorStop(0, 'rgba(166,245,209,0)'); g.addColorStop(1, 'rgba(235,255,245,0.95)');
          ctx.strokeStyle = g; ctx.lineWidth = 5 * k + 1; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x, f.y2 + 20); ctx.stroke();
          break;
        }
        case 'text': {
          const pop = 0.7 + 0.36 * clamp((1 - k) * 8, 0, 1) - 0.06 * clamp((1 - k) * 8 - 1, 0, 1);
          ctx.globalAlpha = clamp(k * 2.2, 0, 1);
          ctx.translate(f.x, f.y); ctx.scale(Math.min(1.06, pop), Math.min(1.06, pop)); ctx.translate(-f.x, -f.y);
          GFX.text(ctx, f.text, f.x, f.y, '800 18px "SF Pro Rounded", ui-rounded, system-ui, sans-serif', f.color, 'center', 'rgba(10,18,36,0.92)', 4);
          break;
        }
      }
      ctx.restore();
    }
  },

  drawBlackHole(ctx, b) {
    let s;
    if (b.age < b.openDur) s = easeOutBack(b.age / b.openDur);
    else if (b.age < b.openDur + b.holdDur) s = 1 + 0.05 * Math.sin(b.age * 22);
    else s = 1 - easeInCubic((b.age - b.openDur - b.holdDur) / b.closeDur);
    s = Math.max(0, s);
    const r = b.maxR * s;
    if (r < 0.5) return;
    const gold = b.golden;
    ctx.save();
    ctx.translate(b.x, b.y);
    // glow
    const g = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 2.1);
    g.addColorStop(0, gold ? 'rgba(255,214,77,0.55)' : 'rgba(160,102,255,0.55)');
    g.addColorStop(1, gold ? 'rgba(255,214,77,0)' : 'rgba(160,102,255,0)');
    ctx.fillStyle = g; GFX.circle(ctx, 0, 0, r * 2.1); ctx.fill();
    // swirl arcs
    ctx.lineCap = 'round';
    ctx.save(); ctx.rotate(b.age * 5);
    ctx.strokeStyle = gold ? 'rgba(255,230,128,0.9)' : 'rgba(199,158,255,0.9)'; ctx.lineWidth = 2.6;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, r * 1.05, i * 2.09, i * 2.09 + 1.1); ctx.stroke(); }
    ctx.restore();
    ctx.save(); ctx.rotate(-b.age * 7.5);
    ctx.strokeStyle = gold ? 'rgba(255,171,46,0.85)' : 'rgba(110,64,224,0.85)'; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, r * 0.78, i * 2.09 + 0.5, i * 2.09 + 1.5); ctx.stroke(); }
    ctx.restore();
    ctx.fillStyle = gold ? 'rgb(66,26,2)' : 'rgb(10,4,28)';
    GFX.circle(ctx, 0, 0, r * 0.62); ctx.fill();
    ctx.restore();
  },

  drawBadges(ctx) {
    const p = this.p, L = this.world.layout;
    if (this.phase !== 'playing' || !p.visible) return;
    const cx = p.x + WC.playerWidth / 2;
    const font = '800 10px "SF Pro Rounded", ui-rounded, system-ui, sans-serif';
    const sideOffset = (p.x > W - 82) ? -38 : 38;

    if (L.isOceanFloor) {
      const ratio = clamp(this.breath / WC.oceanMaxBreath, 0, 1);
      const urgent = this.breath <= 2.8 && !this.refilling;
      let accent = '#33dbfa';
      if (this.refilling) accent = '#40e680';
      else if (this.breath <= 2.5) accent = '#fa5757';
      else if (this.breath <= 4.5) accent = '#fca633';
      // Above the head (not beside it) so the timers never cover the character or its buddies
      const by = Math.min(WC.groundCeilingY - 16, p.y + WC.playerHeight * this.charScale + 22);
      ctx.save();
      ctx.translate(cx, by);
      ctx.globalAlpha *= 0.9;
      ctx.scale(0.9, 0.9);
      if (urgent) { const sc = 1 + 0.09 * Math.abs(Math.sin(this.gameTime * 8.5)); ctx.scale(sc, sc); }
      ctx.fillStyle = urgent ? 'rgba(107,15,20,0.9)' : 'rgba(10,28,51,0.88)';
      ctx.strokeStyle = accent; ctx.lineWidth = 1.6;
      GFX.rr(ctx, -22, -12, 44, 24, 7); ctx.fill(); ctx.stroke();
      GFX.text(ctx, this.breath.toFixed(1) + 's', 0, 3.5, font, urgent ? '#ffc7c7' : '#fff');
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; GFX.rr(ctx, -17, -8, 34, 4, 2); ctx.fill();
      ctx.fillStyle = accent; GFX.rr(ctx, -17, -8, Math.max(2, 34 * ratio), 4, 2); ctx.fill();
      ctx.restore();
    }

    const showGrip = p.state === 'hanging' || p.grip < WC.maxGripDuration - 0.05;
    if (showGrip) {
      const ratio = clamp(p.grip / WC.maxGripDuration, 0, 1);
      const hang = p.state === 'hanging';
      const urgent = hang && p.grip <= 1.5;
      let accent = '#59f099';
      if (!hang) accent = '#59f099';
      else if (p.grip <= 1.5) accent = '#fa5757';
      else if (p.grip <= 2.8) accent = '#fcb838';
      const oc = L.isOceanFloor;
      const by = oc ? Math.min(WC.groundCeilingY - 16, p.y + WC.playerHeight * this.charScale + 48)
                    : Math.min(WC.groundCeilingY - 14, p.y + WC.playerHeight * 0.62);
      ctx.save();
      ctx.translate(cx + (oc ? 0 : sideOffset), by);
      if (oc) { ctx.globalAlpha *= 0.9; ctx.scale(0.9, 0.9); }
      if (urgent) { const sc = 1 + 0.09 * Math.abs(Math.sin(this.gameTime * 9.5)); ctx.scale(sc, sc); }
      ctx.fillStyle = urgent ? 'rgba(107,20,15,0.9)' : 'rgba(13,36,26,0.86)';
      ctx.strokeStyle = accent; ctx.lineWidth = 1.5;
      GFX.rr(ctx, -22, -11, 44, 22, 7); ctx.fill(); ctx.stroke();
      GFX.text(ctx, '✋ ' + p.grip.toFixed(1) + 's', 0, 3.5, font, urgent ? '#ffccbd' : '#fff');
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; GFX.rr(ctx, -17, -7.5, 34, 3.8, 1.9); ctx.fill();
      ctx.fillStyle = accent; GFX.rr(ctx, -17, -7.5, Math.max(2, 34 * ratio), 3.8, 1.9); ctx.fill();
      ctx.restore();
    }
  },
};
