import { rand, WC, clamp, W, rgba } from './level.js';
import { Game } from './game.js';
import { col } from './render3d.js';
import { GFX } from './gfx.js';

/* Little Green Man (Web) — score-based companions: Mint Sprout (130+), Sky Pixie (175+), Peach Berry (225+),
   evolving: Blossom (280+) and Royal (380+). */

export const COMPANION_SLOTS = [
  { id: 'mint', flying: false, unlock: 130, w: 18, h: 20, delay: 0.17, landIdx: 1,
    pal: { top: 'rgb(143,247,199)', bot: 'rgb(56,204,158)', stroke: 'rgb(20,107,77)', aura: [128, 255, 209] },
    join: '✿ Mint Buddy Joined!', leave: 'Mint Buddy left...', z: 0 },
  { id: 'pixie', flying: true, unlock: 175, w: 16, h: 16, delay: 0.10, landIdx: 0,
    pal: { top: 'rgb(184,235,255)', bot: 'rgb(122,184,252)', stroke: 'rgb(46,87,168)', aura: [179, 235, 255] },
    join: '✦ Sky Pixie Joined!', leave: 'Sky Pixie flew away...', z: 1 },
  { id: 'peach', flying: false, unlock: 225, w: 17, h: 19, delay: 0.34, landIdx: 2,
    pal: { top: 'rgb(255,209,184)', bot: 'rgb(250,138,148)', stroke: 'rgb(143,46,66)', aura: [255, 199, 209] },
    join: '♥ Peach Buddy Joined!', leave: 'Peach Buddy left...', z: 2 },
];

export class Companion {
  constructor(slot, tier, x, y) {
    this.slot = slot;
    this.tier = tier;
    this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.facing = 1;
    this.sqX = 1; this.sqY = 1;
    this.lean = 0;
    this.isHanging = false;
    this.isOnStairs = false;
    this.wasGrounded = true;
    this.walkCycle = 0;
    this.happy = 0.85;
    this.spin = 0; this.spinVel = 0;
    this.hangAngle = 0; this.hangAngVel = 0;
    this.blink = rand(1.8, 4.2);
    this.sparkle = 0;
    this.leaveT = -1;
    this.worried = false;
  }
  triggerJump() {
    if (this.slot.flying) this.spinVel = 10.5;
    else { this.sqX = 0.84; this.sqY = 1.20; }
  }
  triggerHappy(d = 0.75) {
    this.happy = Math.max(this.happy, d);
    this.sqX = 1.24; this.sqY = 0.80;
    if (this.slot.flying) this.spinVel = 11.5;
  }
}

export const companionMethods = {

  tierForScore(score) {
    if (score >= 380) return 3;
    if (score >= 280) return 2;
    return 1;
  },

  syncCompanions(silent) {
    const p = this.p;
    const desired = COMPANION_SLOTS.filter(s => this.score >= s.unlock);
    const newTier = this.tierForScore(this.score);
    const cx = p.x + WC.playerWidth / 2;

    // Leaving companions
    for (let i = this.companions.length - 1; i >= 0; i--) {
      const c = this.companions[i];
      if (!desired.includes(c.slot)) {
        this.companions.splice(i, 1);
        if (!silent) {
          c.leaveT = 0;
          this.leavingCompanions.push(c);
          this.spawnCallout(c.x, c.y + 28, c.slot.leave, '#c4d4ff');
          this.audio.playCompanionLeave();
        }
      }
    }
    // Joining companions
    for (const slot of desired) {
      if (!this.companions.find(c => c.slot === slot)) {
        const c = new Companion(slot, newTier, cx - p.facing * 18, slot.flying ? p.y + 40 : p.y);
        c.facing = p.facing;
        this.companions.push(c);
        if (!silent) {
          c.triggerHappy(1.0);
          this.spawnCallout(cx, p.y + WC.playerHeight + 40, slot.join, '#fff3b0');
          this.spawnSparkles(c.x, c.y + 10, '#ffffff', 10);
          this.audio.playCompanionJoin();
        }
      }
    }
    this.companions.sort((a, b) => a.slot.z - b.slot.z);

    // Evolution
    if (newTier !== this.companionTier) {
      const up = newTier > this.companionTier;
      this.companionTier = newTier;
      for (const c of this.companions) {
        c.tier = newTier;
        if (up && !silent) { c.happy = 1.1; c.sqX = 0.76; c.sqY = 1.32; if (c.slot.flying) c.spinVel = 12.5; }
      }
      if (up && !silent && this.companions.length > 0) {
        this.spawnCallout(cx, p.y + WC.playerHeight + 56, newTier === 2 ? '✿ Buddies Evolved! (Blossom)' : '★ Royal Cutie Buddies!', '#ffd1f0');
        this.audio.playCompanionEvolve();
      }
    } else {
      for (const c of this.companions) c.tier = newTier;
    }
  },

  recordSnapshot() {
    const p = this.p;
    this.history.push({
      t: this.gameTime, x: p.x, y: p.y, vx: p.vx, vy: p.vy, facing: p.facing,
      state: p.state, onStairs: p.onStairs, grounded: p.grounded,
    });
    while (this.history.length > 2 && this.history[0].t < this.gameTime - 1.2) this.history.shift();
  },

  snapshotAt(delay) {
    const target = this.gameTime - delay;
    let best = null;
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i].t <= target) { best = this.history[i]; break; }
    }
    return best || this.history[0] || null;
  },

  safeRestX(slotIdx, facing) {
    const p = this.p, L = this.world.layout;
    const cx = p.x + WC.playerWidth / 2;
    const pref = clamp(cx - facing * slotIdx * 24, 16, W - 16);
    if (L.isOverSolidGround(pref - 8, 16)) return pref;
    const alt = clamp(cx + facing * slotIdx * 24, 16, W - 16);
    if (L.isOverSolidGround(alt - 8, 16)) return alt;
    return clamp(cx - facing * 10, 16, W - 16);
  },

  updateCompanions(dt) {
    // Leaving animation
    for (let i = this.leavingCompanions.length - 1; i >= 0; i--) {
      const c = this.leavingCompanions[i];
      c.leaveT += dt;
      c.worried = true;
      if (c.leaveT >= 0.65) this.leavingCompanions.splice(i, 1);
    }
    if (!this.companions.length) return;

    const p = this.p;
    const hideAll = !p.visible || this.phase === 'pitDead';
    const L = this.world.layout;
    const cx = p.x + WC.playerWidth / 2;

    for (const c of this.companions) {
      c.hidden = hideAll;
      if (hideAll) continue;
      if (c.happy > 0) c.happy = Math.max(0, c.happy - dt);
      c.blink -= dt;
      if (c.blink < -0.11) c.blink = rand(1.8, 4.2);
      const snap = this.snapshotAt(c.slot.delay);
      const w = c.slot.w, h = c.slot.h;
      const prevX = c.x, prevY = c.y;

      if (c.slot.flying) {
        let tx, ty;
        if (p.state === 'hanging') {
          tx = clamp(cx - p.facing * 28 + Math.sin(this.gameTime * 3.0) * 8, 24, W - 24);
          ty = WC.groundCeilingY - 26 + Math.cos(this.gameTime * 3.8) * 5;
        } else if (this.phase === 'dying') {
          tx = cx + Math.sin(this.gameTime * 6.0) * 22;
          ty = Math.max(WC.groundY + 20, p.y + 34);
        } else {
          tx = clamp(cx - p.facing * 26 + Math.sin(this.gameTime * 2.3) * 15, 24, W - 24);
          ty = Math.min(WC.groundCeilingY - 24, Math.max(WC.groundY + 26, p.y + WC.playerHeight + 22 + Math.cos(this.gameTime * 3.4) * 9.5));
        }
        const stiff = 24, damp = 6.2;
        c.vx += ((tx - c.x) * stiff - c.vx * damp) * dt;
        c.vy += ((ty - c.y) * stiff - c.vy * damp) * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.facing = Math.abs(c.vx) > 8 ? (c.vx >= 0 ? 1 : -1) : p.facing;

        if (Math.abs(c.spinVel) > 0.1 || Math.abs(c.spin) > 0.05) {
          c.spin += c.spinVel * dt;
          c.spinVel *= Math.pow(0.86, dt * 60);
          if (Math.abs(c.spinVel) < 0.8) {
            c.spin *= Math.pow(0.82, dt * 60);
            if (Math.abs(c.spin) < 0.04) { c.spin = 0; c.spinVel = 0; }
          }
        }
        c.lean = clamp(-c.vx * 0.0014, -0.32, 0.32) + c.spin;
        c.flap = Math.sin(this.gameTime * (c.tier >= 2 ? 24 : 19)) * 0.52;
        c.bubble = L.isOceanFloor && c.y + h * 0.5 < WC.oceanWaterY;

        c.sparkle += dt;
        const gi = c.tier === 3 ? 0.14 : (c.tier === 2 ? 0.22 : 0.34);
        if (c.sparkle >= gi && this.phase === 'playing') {
          c.sparkle = 0;
          this.addFx({ k: 'dot', x: c.x + rand(-5, 5), y: c.y + 4, vx: rand(-12, 12), vy: rand(-14, -4), g: 10, drag: 0.98, life: rand(0.28, 0.52), r: rand(1.2, 2.2),
            color: c.tier === 3 ? 'rgba(255,240,122,0.85)' : 'rgba(204,242,255,0.82)' });
        }
      } else {
        const tState = snap ? snap.state : p.state;
        const tOnStairs = snap ? snap.onStairs : p.onStairs;
        const tGrounded = snap ? snap.grounded : p.grounded;
        const tFacing = snap ? snap.facing : p.facing;
        c.facing = tFacing;
        const wasHanging = c.isHanging;
        c.isHanging = tState === 'hanging' && this.phase === 'playing';
        c.isOnStairs = tOnStairs && this.phase === 'playing';
        c.bubble = false;

        if (this.phase === 'transitioning') {
          const rx = clamp(cx - p.facing * c.slot.landIdx * 24, 18, W - 18);
          c.x += (rx - c.x) * Math.min(1, dt * 12);
          c.y = p.y;
          c.isHanging = false; c.isOnStairs = false;
        } else if (this.phase === 'dying') {
          c.isHanging = false; c.isOnStairs = false;
          c.lean = Math.sin(this.gameTime * 14) * 0.14;
        } else if (c.isHanging) {
          const ceilY = WC.groundCeilingY - h;
          const hx = clamp(cx - p.facing * c.slot.landIdx * 24, 18, W - 18);
          if (!wasHanging) {
            c.hangAngle = 0;
            c.hangAngVel = clamp(-c.vx * 0.012, -2.4, 2.4);
            c.sqX = 0.78; c.sqY = 1.26;
          }
          c.x += (hx - c.x) * Math.min(1, dt * 12);
          c.y = Math.min(ceilY, c.y + WC.hangZipSpeed * 0.92 * dt);
          const acc = -32.0 * c.hangAngle - 3.8 * c.hangAngVel;
          c.hangAngVel += acc * dt;
          c.hangAngle += c.hangAngVel * dt;
          c.lean = c.hangAngle + Math.sin(this.gameTime * 3.4 + c.slot.z) * 0.04;
        } else if (c.isOnStairs && snap) {
          const sx = L.stairs.x + L.stairs.width / 2;
          const ty = clamp(snap.y - c.slot.landIdx * 14, WC.groundY, WC.secondFloorY);
          c.x += (sx - c.x) * Math.min(1, dt * 14);
          c.y += (ty - c.y) * Math.min(1, dt * 14);
          c.walkCycle += dt * 13;
          c.lean = Math.sin(c.walkCycle) * 0.08;
        } else if (snap) {
          const airborne = !snap.grounded && (snap.y > this.groundH(snap.x + WC.playerWidth / 2) + 3 || !L.isOverSolidGround(snap.x, WC.playerWidth));
          let tx, ty;
          if (airborne) { tx = snap.x + WC.playerWidth / 2; ty = snap.y; }
          else { tx = this.safeRestX(c.slot.landIdx, snap.facing); const onGround = snap.y <= this.groundH(snap.x + WC.playerWidth / 2) + 3; ty = (onGround ? this.groundH(tx) : Math.max(WC.groundY, snap.y)) + (onGround ? this.pitHopOffset(c.x) : 0); }
          c.x += (tx - c.x) * Math.min(1, dt * (airborne ? 18 : 11.5));
          c.y += (ty - c.y) * Math.min(1, dt * (airborne ? 20 : 14));
          if (!c.wasGrounded && tGrounded && c.y <= this.groundH(c.x) + 4) { c.sqX = 1.24; c.sqY = 0.78; }
          c.wasGrounded = tGrounded;
        }

        c.vx = dt > 0.0001 ? (c.x - prevX) / dt : 0;
        c.vy = dt > 0.0001 ? (c.y - prevY) / dt : 0;
        c.moving = Math.abs(c.vx) > 14 && !c.isHanging && !c.isOnStairs && c.y <= this.groundH(c.x) + 6;
        if (c.moving) c.walkCycle += dt * 16.5;
        else if (!c.isOnStairs) c.walkCycle = 0;
        if (!c.isHanging && !c.isOnStairs && this.phase !== 'dying') {
          const tl = c.moving ? -c.facing * 0.095 : 0;
          c.lean += (tl - c.lean) * Math.min(1, dt * 14);
        }
      }

      // Spring squash & stretch
      c.sqX += (1 - c.sqX) * Math.min(1, dt * 12);
      c.sqY += (1 - c.sqY) * Math.min(1, dt * 12);
      c.worried = this.phase === 'dying' || (L.isOceanFloor && this.breath <= 2.5 && !this.refilling);
    }
  },

  /* ---------------- Companion drawing ---------------- */
  drawCompanion(ctx, c, alpha = 1, scale = 1) {
    const s = c.slot, pal = s.pal;
    const w = s.w, h = s.h;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(c.x, c.y + (c.moving ? Math.abs(Math.sin(c.walkCycle)) * 2.4 : 0));
    if (scale !== 1) ctx.scale(scale, scale);
    if (c.isHanging) {
      ctx.translate(0, h);
      ctx.rotate(c.lean);
      ctx.translate(0, -h);
    } else {
      ctx.rotate(c.lean);
    }
    ctx.scale(c.facing >= 0 ? 1 : -1, 1);
    ctx.scale(c.sqX, c.sqY);

    // aura
    const aa = s.flying ? [0.38, 0.58, 0.80][c.tier - 1] : [0.16, 0.34, 0.54][c.tier - 1];
    const ag = ctx.createRadialGradient(0, h * 0.5, 0, 0, h * 0.5, Math.max(w, h) * 1.15);
    ag.addColorStop(0, rgba(pal.aura, 0.65 * aa * 1.6));
    ag.addColorStop(0.45, rgba(pal.aura, 0.2 * aa * 1.6));
    ag.addColorStop(1, rgba(pal.aura, 0));
    ctx.fillStyle = ag;
    ctx.fillRect(-w * 1.3, -h * 0.3, w * 2.6, h * 2);

    if (s.flying) {
      const flap = c.flap || 0;
      const wing = (dir, sw, sh, yOff, col, rotAdd) => {
        ctx.save();
        ctx.translate(dir * (w * 0.46), h * 0.56 + yOff);
        ctx.rotate(dir * (-flap) + 0);
        ctx.fillStyle = col;
        ctx.strokeStyle = 'rgba(117,189,250,0.85)';
        ctx.lineWidth = 1;
        GFX.ellipse(ctx, dir * sw * 0.42, 1.5, sw, sh, dir * 0.22 + rotAdd);
        ctx.fill(); ctx.stroke();
        ctx.restore();
      };
      wing(-1, 11 / 2 * 1.9, 6.2 / 2 * 1.9, 2, 'rgba(240,250,255,0.85)', 0);
      wing(1, 11 / 2 * 1.9, 6.2 / 2 * 1.9, 2, 'rgba(240,250,255,0.85)', 0);
      if (c.tier >= 2) {
        wing(-1, 8.5 / 2 * 1.9, 5 / 2 * 1.9, -2.6, 'rgba(255,214,245,0.86)', 0);
        wing(1, 8.5 / 2 * 1.9, 5 / 2 * 1.9, -2.6, 'rgba(255,214,245,0.86)', 0);
      }
      if (c.bubble) {
        ctx.fillStyle = 'rgba(184,245,255,0.16)';
        ctx.strokeStyle = 'rgba(209,250,255,0.75)'; ctx.lineWidth = 1.2;
        GFX.circle(ctx, 0, h * 0.5, w * 0.78); ctx.fill(); ctx.stroke();
      }
    } else {
      // hands
      if (c.isHanging || c.isOnStairs) {
        ctx.fillStyle = pal.top; ctx.strokeStyle = pal.stroke; ctx.lineWidth = 1.2;
        let hl, hr;
        if (c.isHanging) {
          const sh = Math.abs(c.vx) > 8 ? Math.sin(this.gameTime * 13 + s.z) : 0;
          hl = [-w / 2 + 2.5 + sh * 2.2, h - 1 + Math.max(0, sh) * 1.4];
          hr = [w / 2 - 2.5 - sh * 2.2, h - 1 + Math.max(0, -sh) * 1.4];
        } else {
          const r = Math.sin(c.walkCycle) * 3.4;
          hl = [-w / 2 + 0.5, h * 0.55 + r];
          hr = [w / 2 - 0.5, h * 0.55 - r];
        }
        GFX.circle(ctx, hl[0], hl[1], 3.1); ctx.fill(); ctx.stroke();
        GFX.circle(ctx, hr[0], hr[1], 3.1); ctx.fill(); ctx.stroke();
      }
      // feet
      let fL = [-4, 2.2], fR = [4, 2.2];
      if (c.isHanging) {
        const k = Math.sin(this.gameTime * 9.0 + s.z) * 1.8, d = Math.sin(this.gameTime * 5.6) * 1.6;
        fL = [-4 + d, 2.2 + k]; fR = [4 + d, 2.2 - k];
      } else if (c.isOnStairs) {
        const f = Math.sin(c.walkCycle) * 2.0; fL = [-4, 2.2 - f]; fR = [4, 2.2 + f];
      } else if (c.moving) {
        const st = Math.sin(c.walkCycle) * 2.8; fL = [-4 + st, 2.2]; fR = [4 - st, 2.2];
      }
      ctx.fillStyle = pal.bot; ctx.strokeStyle = pal.stroke; ctx.lineWidth = 1.1;
      GFX.circle(ctx, fL[0], fL[1], 3); ctx.fill(); ctx.stroke();
      GFX.circle(ctx, fR[0], fR[1], 3); ctx.fill(); ctx.stroke();
    }

    // body
    const bodyH = h - (s.flying ? 0 : 2);
    GFX.blobBody(ctx, -w / 2, s.flying ? 0 : 2, w, bodyH, { top: pal.top, bot: pal.bot, stroke: pal.stroke }, 5.5, 1.4);

    // face
    const isBlink = c.blink < 0;
    GFX.face(ctx, {
      eyeY: h * 0.60, eyeSep: w * 0.21, eyeR: 3.3, pupilR: 1.8,
      shiftX: 0.8, shiftY: 0, blink: isBlink && c.happy <= 0, happy: c.happy > 0 && !c.worried, dizzy: false,
      mouthO: c.worried, cheekY: h * 0.44, cheekX: w * 0.34, cheekScale: [1.0, 1.16, 1.26][c.tier - 1], cheekW: 0.75,
      smileY: h * 0.42 - 2.2, smileR: 2.4, stroke: pal.stroke,
    });

    this.drawCompanionDecor(ctx, c, w, h);
    ctx.restore();
  },

  drawCompanionDecor(ctx, c, w, h) {
    const s = c.slot, pal = s.pal;
    const tier = c.tier;
    ctx.lineJoin = 'round';
    // Tier 1
    if (s.id === 'mint') {
      ctx.strokeStyle = pal.stroke; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, h - 1); ctx.quadraticCurveTo(-1, h + 2, 1, h + 4.5); ctx.stroke();
      ctx.fillStyle = 'rgb(92,240,163)'; ctx.lineWidth = 1;
      GFX.ellipse(ctx, 2.6, h + 5.2, 3.0, 1.6, 0.35); ctx.fill(); ctx.stroke();
    } else if (s.id === 'peach') {
      for (const d of [-1, 1]) {
        ctx.fillStyle = 'rgb(87,219,112)'; ctx.strokeStyle = 'rgb(31,117,51)'; ctx.lineWidth = 0.9;
        GFX.ellipse(ctx, d * 2.8, h + 0.8, 2.6, 1.4, d * 0.42); ctx.fill(); ctx.stroke();
      }
    } else {
      ctx.fillStyle = 'rgba(250,242,158,0.95)'; ctx.strokeStyle = pal.stroke; ctx.lineWidth = 0.8;
      GFX.circle(ctx, 0, h + 2.2, 2.3); ctx.fill(); ctx.stroke();
    }
    // Tier 2
    if (tier >= 2) {
      if (s.id === 'mint') {
        ctx.save(); ctx.translate(0, h + 4.5);
        for (let k = 0; k < 5; k++) {
          const a = k * Math.PI * 2 / 5;
          ctx.fillStyle = 'rgb(255,184,219)'; ctx.strokeStyle = 'rgba(219,97,148,0.85)'; ctx.lineWidth = 0.7;
          GFX.circle(ctx, Math.cos(a) * 3, Math.sin(a) * 3, 2.6); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = 'rgb(255,230,82)'; GFX.circle(ctx, 0, 0, 1.8); ctx.fill();
        ctx.restore();
      } else if (s.id === 'peach') {
        ctx.save(); ctx.translate(0, h + 1.8);
        for (const d of [-1, 1]) {
          ctx.fillStyle = 'rgb(255,107,168)'; ctx.strokeStyle = 'rgb(163,36,87)'; ctx.lineWidth = 1;
          GFX.ellipse(ctx, d * 3.8, 0.6, 3.1, 2.1, -d * 0.28); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = 'rgb(255,199,224)'; ctx.strokeStyle = 'rgb(163,36,87)'; ctx.lineWidth = 0.9;
        GFX.circle(ctx, 0, 0, 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else {
        ctx.save(); ctx.translate(0, h + 1.8);
        ctx.fillStyle = 'rgb(255,235,87)'; ctx.strokeStyle = 'rgba(204,122,10,0.9)'; ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = k * Math.PI / 4, r = k % 2 === 0 ? 4.2 : 1.5;
          const x = Math.cos(a) * r, y = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
    // Tier 3
    if (tier >= 3) {
      if (s.flying) {
        ctx.strokeStyle = 'rgba(255,230,82,0.96)'; ctx.lineWidth = 2;
        GFX.ellipse(ctx, 0, h + 6, 6.7, 2.2); ctx.stroke();
        ctx.save(); ctx.translate(0, h * 0.5); ctx.rotate(this.gameTime * 2.4);
        for (let k = 0; k < 3; k++) {
          const a = k * Math.PI * 2 / 3;
          ctx.fillStyle = k % 2 === 0 ? 'rgba(255,240,115,0.96)' : 'rgba(255,194,235,0.96)';
          GFX.circle(ctx, Math.cos(a) * 14.5, Math.sin(a) * 10.5, 1.8); ctx.fill();
        }
        ctx.restore();
      } else {
        ctx.save(); ctx.translate(0, h + (s.id === 'mint' ? 6.5 : 4.2));
        ctx.fillStyle = 'rgb(255,219,56)'; ctx.strokeStyle = 'rgb(184,107,10)'; ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-5.5, 0); ctx.lineTo(-6.2, 6.2); ctx.lineTo(-2.4, 3.4); ctx.lineTo(0, 7.4);
        ctx.lineTo(2.4, 3.4); ctx.lineTo(6.2, 6.2); ctx.lineTo(5.5, 0); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = s.id === 'mint' ? 'rgb(255,92,148)' : 'rgb(97,214,255)';
        GFX.circle(ctx, 0, 2.4, 1.5); ctx.fill();
        ctx.restore();
      }
    }
  },
};
