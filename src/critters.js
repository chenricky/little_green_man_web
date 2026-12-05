/* Little Green Man — flower/grass interaction + butterflies (cosmetic only, no gameplay effect). */
import { WC, W, rand, clamp } from './level.js';

const BF_COLORS = [[255, 170, 205], [255, 214, 110], [170, 215, 255], [255, 255, 255], [200, 170, 255]];

export const critterMethods = {
  /** Flowers lean away from the player and butterflies flutter between flowers (flee when approached). */
  updateCritters(dt) {
    const L = this.world.layout, p = this.p, fl = L.flowers;
    if (!fl || !fl.length) { this.butterflies = []; this._bfLayout = L; return; }
    const px = p.x + WC.playerWidth / 2, low = p.y < WC.groundY + 60;
    // bend: push flowers sideways while the player brushes past, then spring back
    for (const f of fl) {
      const d = f.x - px, near = low && p.visible !== false && Math.abs(d) < 34;
      const target = near ? Math.sign(d || 1) * (1 - Math.abs(d) / 34) * 0.9 : 0;
      f.bend = (f.bend || 0) + (target - (f.bend || 0)) * Math.min(1, dt * (near ? 14 : 4));
    }
    // butterflies (daytime, not winter / ocean)
    const ok = !L.isOceanFloor && L.season !== 'winter' && !this.world.skyTheme.stars && !this.battle;
    if (this._bfLayout !== L) {
      this._bfLayout = L;
      this.butterflies = [];
      if (ok) {
        const n = L.season === 'spring' ? 5 : 3;
        for (let i = 0; i < n; i++) {
          const f = fl[(i * 7 + 3) % fl.length];
          this.butterflies.push({ x: f.x, y: WC.groundY + 30, vx: 0, vy: 0, col: BF_COLORS[i % BF_COLORS.length], ph: rand(0, 6.28), z: f.z, perch: -1, timer: rand(0.5, 3), tx: f.x, ty: WC.groundY + 40, fear: 0 });
        }
      }
    }
    for (const b of this.butterflies) {
      const dx = b.x - px, dist = Math.hypot(dx, b.y - (p.y + 20));
      if (dist < 70 && low) { b.fear = 1.6; b.perch = -1; b.tx = b.x + (dx >= 0 ? 1 : -1) * rand(80, 160); b.ty = WC.groundY + rand(90, 150); }
      b.fear = Math.max(0, b.fear - dt);
      b.timer -= dt;
      if (b.perch >= 0) {
        const f = fl[b.perch]; if (!f) { b.perch = -1; continue; }
        b.x = f.x + (f.bend || 0) * -f.h * 0.9; b.y = WC.groundY - 1 + f.h + 5; b.z = f.z;
        if (b.timer <= 0) b.perch = -1;
      } else {
        if (b.timer <= 0 && b.fear <= 0) {
          b.timer = rand(1.5, 4);
          if (Math.random() < 0.55) { const i = Math.floor(Math.random() * fl.length); b.perchTarget = i; b.tx = fl[i].x; b.ty = WC.groundY + fl[i].h + 6; }
          else { b.perchTarget = -1; b.tx = clamp(b.x + rand(-140, 140), 20, W - 20); b.ty = WC.groundY + rand(35, 110); }
        }
        const sp = b.fear > 0 ? 150 : 55;
        const ax = b.tx - b.x, ay = b.ty - b.y + Math.sin(this.gameTime * 5 + b.ph) * 14, d = Math.hypot(ax, ay) || 1;
        b.vx += ((ax / d) * sp - b.vx) * Math.min(1, dt * 3);
        b.vy += ((ay / d) * sp - b.vy) * Math.min(1, dt * 3);
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.perchTarget >= 0 && b.fear <= 0 && d < 8) { b.perch = b.perchTarget; b.perchTarget = -1; b.timer = rand(2, 5); }
      }
    }
  },

  drawButterflies(ctx, world) {
    if (!this.butterflies || world !== this.world) return;
    const t = this.gameTime;
    for (const b of this.butterflies) {
      const flap = b.perch >= 0 ? 0.35 + 0.25 * Math.sin(t * 2.5 + b.ph) : Math.abs(Math.sin(t * 16 + b.ph));
      const [r, g, bl] = b.col;
      ctx.save();
      ctx.translate(b.x, b.y); ctx.scale(1.45, 1.45);
      ctx.fillStyle = `rgb(${r},${g},${bl})`; ctx.strokeStyle = 'rgba(80,50,90,0.5)'; ctx.lineWidth = 0.7;
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(s * 3.2 * (0.3 + flap), 2, 3.6 * (0.3 + flap), 4.4, s * 0.5, 0, 6.3); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(70,45,80,0.9)'; ctx.fillRect(-0.6, -3, 1.2, 8);
      ctx.restore();
    }
  },
};
