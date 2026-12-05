import { Game } from './game.js';
import { rand, WC, clamp, W, TREE_COLORS } from './level.js';

/* Little Green Man (Web) — the "grove": a quiet rest floor. No pits, pillars, enemies or bosses; just colourful trees standing in the way.
   The little green man automatically carries an axe here. Space (a single press or a double tap) swings it; every tree in the way has to be
   chopped down before he can walk on, and he cannot walk under or through a tree. Nothing to fear, it only takes a little time. */

export const GROVE = { hits: 2, reach: 58, fallDur: 1.0, blockUntil: 0.55, swingHitAt: 0.3, chance: 0.2, minFloor: 3 };

export const groveMethods = {

  isGrove() { return !!(this.world && this.world.layout && this.world.layout.isGrove); },

  /** Every ~5th floor from floor 3 on is a rest grove (never two in a row, never right after an ocean). */
  shouldMakeGrove(nextFloor) {
    if (nextFloor < GROVE.minFloor) return false;
    if (this.groveFloorsAgo < 3) return false;
    return Math.random() < (this.groveFloorsAgo >= 6 ? 0.6 : GROVE.chance);
  },

  treeBlockBox(t) { return { x0: t.x - t.w / 2 - 3, x1: t.x + t.w / 2 + 3 }; },

  /** Runs every playing frame on a grove floor: swing animation, chopping, falling trees and the "no walking through trees" rule. */
  updateGrove(dt) {
    const L = this.world.layout;
    if (!L.isGrove) return;
    const p = this.p, trees = this.world.trees || [];

    for (const t of trees) {
      if (t.shake > 0) t.shake = Math.max(0, t.shake - dt);
      if (t.state === 'falling') {
        t.fall = Math.min(1, t.fall + dt / GROVE.fallDur);
        if (t.fall >= 1) {
          t.state = 'gone';
          this.shake = Math.max(this.shake, 2.5);
          this.audio.playPillarSlam();
          for (let i = 0; i < 14; i++) this.addFx({ k: 'dot', x: t.x + t.dir * t.h * 0.8 + rand(-18, 18), y: WC.groundY + rand(0, 6), vx: rand(-70, 70), vy: rand(10, 80), g: -140, drag: 0.97, life: rand(0.5, 0.9), r: rand(2, 4), color: 'rgba(210,200,170,0.85)' });
          this.spawnCallout(t.x, WC.groundY + 60, 'Timber!', '#fde047');
        }
      }
    }

    // axe swing
    if (p.axe) {
      p.axe.t += dt;
      if (!p.axe.hit && p.axe.t >= p.axe.dur * GROVE.swingHitAt) {
        p.axe.hit = true;
        this.chopAt(p.axe.dir);
      }
      if (p.axe.t >= p.axe.dur) p.axe = null;
    }

    // solid trunks: shove the player out to whichever side they came from
    const w = WC.playerWidth;
    for (const t of trees) {
      if (t.state === 'gone') continue;
      if (t.state === 'falling' && t.fall > GROVE.blockUntil) continue;
      const b = this.treeBlockBox(t);
      if (p.x + w > b.x0 && p.x < b.x1) {
        const fromLeft = (p.x + w / 2) < t.x;
        p.x = fromLeft ? b.x0 - w : b.x1;
        p.vx = 0;
      }
    }
    p.x = clamp(p.x, 4, W - 4 - w);
  },

  /** One axe blow in direction `dir`: hits the nearest standing tree within reach. */
  chopAt(dir) {
    const p = this.p, trees = this.world.trees || [];
    const cx = p.x + WC.playerWidth / 2;
    let best = null, bd = 1e9;
    for (const t of trees) {
      if (t.state !== 'standing') continue;
      const edge = dir > 0 ? t.x - t.w / 2 - cx : cx - (t.x + t.w / 2);
      if (edge < -10 || edge > GROVE.reach) continue;
      if (edge < bd) { bd = edge; best = t; }
    }
    if (!best) return;
    const t = best;
    t.hp--; t.shake = 0.28; t.dir = dir;
    this.shake = Math.max(this.shake, 2);
    this.audio.playBossHit();
    this.hitstop = Math.max(this.hitstop || 0, 0.04);
    const hx = t.x - dir * (t.w / 2), hy = WC.groundY + 38;
    const [r, g, b] = TREE_COLORS[t.color];
    for (let i = 0; i < 9; i++) this.addFx({ k: 'dot', x: hx, y: hy + rand(-8, 8), vx: -dir * rand(30, 120), vy: rand(20, 110), g: -260, drag: 0.98, life: rand(0.4, 0.8), r: rand(1.8, 3.4), color: i % 3 === 0 ? 'rgba(170,120,70,0.95)' : `rgba(${r},${g},${b},0.9)` });
    if (t.hp <= 0) { t.state = 'falling'; t.fall = 0; this.score += 5; this.scoreGoodTimer = 0.4; }
    else this.squash(1.06, 0.94);
  },
};
