import { Game } from './game.js';
import { PILLAR, rand, WC, clamp, W } from './level.js';

/* Little Green Man (Web) — third obstacle: a stone pillar that slowly rises from the floor until it is wedged against the ceiling.
   Ways past it: jump over it while it is still low, ride on top of it and hang from the ceiling, or hang from the ceiling and
   shimmy across before it gets there. A pillar that reaches the ceiling is a wall; anything caught between it and the ceiling is crushed. */

export const pillarMethods = {

  updatePillars(dt) {
    const pills = this.world.pillars;
    if (!pills || !pills.length) return;
    const maxConcurrent = this.floorNum >= 4 ? 2 : 1;
    const activeCount = () => this.world.hazards.filter((h) => h.state !== 'idle').length + pills.filter((q) => q.state !== 'idle').length;

    for (const q of pills) {
      if (this.phase === 'playing') {
        q.timer -= dt;
        switch (q.state) {
          case 'idle': {
            q.h = 0;
            if (q.cool > 0) q.cool -= dt;
            const gap = this.pillarGapAhead(q);   // distance from the player to the pillar, only when the pillar is in front of them
            const start = () => { q.state = 'telegraph'; q.timer = PILLAR.telegraph; this.audio.playPillarRumble(); };
            if (gap !== null && gap >= PILLAR.triggerMin && gap <= PILLAR.triggerMax && !(q.cool > 0)) {
              // the player is walking up to it: rise now so they meet it while it grows (jump it, ride it, or hang over it)
              if (this.hasTrafficInsidePit(q)) q.cool = 0.3; else start();
            } else if (q.timer <= 0) {
              // ambient rise only while it is still ahead of the player (never pops up behind them)
              if (gap !== null && gap > PILLAR.triggerMax && activeCount() < maxConcurrent && !this.hasTrafficInsidePit(q)) start();
              else q.timer = rand(1.0, 2.2);
            }
            break;
          }
          case 'telegraph':
            q.h = 0;
            if (q.timer <= 0) { q.state = 'rising'; this.shake = Math.max(this.shake, 2); }
            break;
          case 'rising':
            q.h = Math.min(q.maxH, q.h + PILLAR.riseSpeed * dt);
            if (q.h >= q.maxH) {
              q.state = 'hold'; q.timer = PILLAR.hold;
              this.shake = Math.max(this.shake, 5);
              this.audio.playPillarSlam();
              for (let i = 0; i < 12; i++) {
                this.addFx({ k: 'dot', x: q.x + rand(0, q.width), y: WC.groundCeilingY - rand(0, 6), vx: rand(-60, 60), vy: rand(-60, -10), g: -120, drag: 0.97,
                  life: rand(0.4, 0.8), r: rand(2, 4), color: 'rgba(200,205,220,0.85)' });
              }
            }
            break;
          case 'hold':
            q.h = q.maxH;
            if (q.timer <= 0) q.state = 'sinking';
            break;
          case 'sinking':
            q.h = Math.max(0, q.h - PILLAR.sinkSpeed * dt);
            if (q.h <= 0) {
              q.h = 0; q.state = 'idle'; q.cool = PILLAR.rearm;
              const speedUp = Math.min(1.4, Math.max(0, this.floorNum - 1) * 0.18);
              q.timer = rand(Math.max(3.0, 4.6 - speedUp), Math.max(5.0, 8.0 - speedUp));
            }
            break;
        }
      } else if (this.phase !== 'dying' && this.phase !== 'pitDead') {
        q.state = 'idle'; q.h = 0;
      }

      // dust and cracks at the base while it works
      if (q.state === 'telegraph' || q.state === 'rising') {
        q.fxAccum += dt;
        if (q.fxAccum >= (q.state === 'telegraph' ? 0.07 : 0.16)) {
          q.fxAccum = 0;
          this.addFx({ k: 'dot', x: q.x + rand(-4, q.width + 4), y: WC.groundY + rand(1, 6), vx: rand(-40, 40), vy: rand(20, 70), g: -60, drag: 0.97,
            life: rand(0.35, 0.65), r: rand(1.6, 3.4), color: q.state === 'telegraph' ? 'rgba(255,190,90,0.9)' : 'rgba(180,170,160,0.85)' });
        }
      }
    }
  },

  /** Gap (px) between the player and a pillar that lies in the direction the player is facing; null when it is behind them. */
  pillarGapAhead(q) {
    const p = this.p;
    if (!p.visible || p.onStairs) return null;
    const pc = p.x + WC.playerWidth / 2, qc = q.x + q.width / 2;
    const toward = qc >= pc ? 1 : -1;
    if (p.facing !== toward) return null;
    const gap = toward > 0 ? q.x - (p.x + WC.playerWidth) : p.x - (q.x + q.width);
    return gap >= 0 ? gap : null;
  },

  crushPlayer() {
    if (this.phase !== 'playing' || this.battle) return;
    this.spawnCallout(this.p.x + WC.playerWidth / 2, Math.min(WC.groundCeilingY - 10, this.p.y + WC.playerHeight + 20), 'CRUSHED!', '#ff6b6b');
    this.audio.playPillarSlam();
    this.beginDying('crush');
  },

  /** Walking / jumping player vs. pillars: stand on top, get pushed out of the column, get crushed against the ceiling. */
  playerVsPillars(prevY) {
    const pills = this.world.pillars;
    if (!pills || !pills.length || this.battle) return;
    const p = this.p, w = WC.playerWidth, h = WC.playerHeight;
    for (const q of pills) {
      if (q.h < 1) continue;
      const top = WC.groundY + q.h, x0 = q.x, x1 = q.x + q.width;
      const overlapX = p.x + w - 2 > x0 && p.x + 2 < x1;
      if (!overlapX) continue;
      const onTop = p.y >= top - 4 && p.y <= top + 6;
      if (onTop && top + h >= WC.groundCeilingY - 0.5) { this.crushPlayer(); return; }   // wedged between the pillar and the ceiling
      if (p.y < top - 1) {
        if (p.vy <= 0 && prevY >= top - 7) {
          // land on (and get carried by) the pillar
          p.y = top; p.vy = 0; p.grounded = true; p.isJumping = false;
        } else {
          // inside the column: it is solid, shove the player out to the nearest side
          const side = (p.x + w / 2) < (x0 + x1) / 2 ? -1 : 1;
          p.x = side < 0 ? x0 - w + 2 : x1 - 2;
          p.x = clamp(p.x, 4, W - 4 - w);
          p.vx = 0;
        }
      }
    }
  },

  /** Hanging player vs. pillars: a pillar that reaches the hanging body blocks the way, or crushes if it rises into it. */
  hangVsPillars(prevX) {
    const pills = this.world.pillars;
    if (!pills || !pills.length || this.battle) return;
    const p = this.p, w = WC.playerWidth;
    const feetY = WC.groundCeilingY - WC.playerHeight;      // y of the feet while hanging
    const overlap = (x, q) => x + w - 2 > q.x && x + 2 < q.x + q.width;
    for (const q of pills) {
      if (q.h < 1 || WC.groundY + q.h < feetY - 1) continue;   // still low enough to pass over
      if (!overlap(p.x, q)) continue;
      if (overlap(prevX, q)) { this.crushPlayer(); return; }   // the pillar came up into the player
      p.x = prevX;                                             // walked into a tall pillar: blocked
      p.vx = 0;
    }
  },
};
