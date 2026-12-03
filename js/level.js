'use strict';
/* Little Green Man (Web) — world constants, seasons, sky themes, floor layouts, water wave sim.
   World coordinates are Y-UP (identical to the macOS SpriteKit version): 960 x 540. */

const W = 960;
const H = 540;

const WC = {
  width: 960,
  height: 540,
  groundY: 80,
  secondFloorY: 300,
  secondFloorThickness: 26,
  groundCeilingY: 274,
  oceanWaterY: 216,
  oceanMaxBreath: 8.0,
  topRoofY: 524,

  playerWidth: 28,
  playerHeight: 34,
  redWidth: 26,
  redHeight: 28,

  moveSpeed: 220,
  climbSpeed: 165,
  gravity: -1650,
  jumpInitialVY: 255,
  jumpBoostDuration: 0.24,
  jumpBoostGravity: 160,
  jumpGlideMaxHold: 0.64,
  jumpGlideGravity: -760,
  hangZipSpeed: 1800,
  hangMoveSpeed: 125,
  maxGripDuration: 5.0,
  gripMoveDrain: 1.2,
  gripRegenRate: 2.8,
  gripSlipCooldown: 0.35,

  pitTelegraphDur: 0.78,
  pitEruptMin: 1.12,
  pitEruptMax: 1.42,
  pitSubsideDur: 0.34,
  pitJetMaxY: 268,

  redWalkSpeed: 145,
  flowerWalkSpeed: 124,
  invulnDuration: 1.0,
  coyoteTime: 0.085,
  jumpBufferTime: 0.085,
  doubleTapWindow: 0.300,
  doubleTapMaxFirstHold: 0.220,

  transSinkDur: 0.55,
  transDropDur: 0.65,
  transAppearDur: 0.55,
};
WC.transTotalDur = WC.transSinkDur + WC.transDropDur + WC.transAppearDur;

const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a === undefined ? (c[3] === undefined ? 1 : c[3]) : a})`;

/* ---------- Seasons ---------- */
const SEASON_ORDER = ['spring', 'summer', 'fall', 'winter'];
const SEASONS = {
  spring: { label: 'Spring', icon: '🌸', color: '#ffb8d6', turfTop: [107, 235, 143], turfMid: [66, 209, 117], turfDeep: [36, 163, 87], hillFar: [133, 199, 168, 0.36], hillNear: [97, 189, 133, 0.40], cap: [87, 214, 122, 0.88] },
  summer: { label: 'Summer', icon: '☀️', color: '#73f28f', turfTop: [61, 214, 112], turfMid: [36, 184, 87], turfDeep: [20, 138, 66], hillFar: [87, 189, 143, 0.36], hillNear: [56, 163, 102, 0.42], cap: [51, 184, 97, 0.88] },
  fall:   { label: 'Fall', icon: '🍁', color: '#fca63d', turfTop: [235, 158, 56], turfMid: [199, 107, 36], turfDeep: [143, 66, 23], hillFar: [194, 117, 71, 0.38], hillNear: [168, 87, 41, 0.44], cap: [219, 122, 41, 0.88] },
  winter: { label: 'Winter', icon: '❄️', color: '#c7ebff', turfTop: [237, 247, 255], turfMid: [204, 230, 250], turfDeep: [153, 194, 235], hillFar: [184, 214, 245, 0.42], hillNear: [158, 194, 230, 0.46], cap: [240, 250, 255, 0.95] },
};
const seasonForFloor = (f) => SEASON_ORDER[(Math.max(1, f) - 1) % 4];

/* ---------- Sky themes ---------- */
const SKY_THEMES = [
  { top: [89, 184, 245], mid: [171, 224, 252], bottom: [227, 245, 255], sun: [255, 242, 143], hillFar: [122, 204, 163, 0.34], hillNear: [92, 191, 133, 0.30], stars: false },
  { top: [71, 148, 242], mid: [148, 209, 252], bottom: [219, 237, 255], sun: [255, 232, 92], hillFar: [102, 194, 153, 0.32], hillNear: [71, 179, 122, 0.28], stars: false },
  { top: [61, 158, 230], mid: [163, 199, 242], bottom: [252, 214, 168], sun: [252, 189, 107], hillFar: [122, 171, 143, 0.34], hillNear: [89, 148, 115, 0.32], stars: false },
  { top: [92, 97, 199], mid: [224, 115, 166], bottom: [252, 209, 148], sun: [252, 158, 143], hillFar: [97, 82, 140, 0.38], hillNear: [66, 61, 112, 0.34], stars: true },
  { top: [28, 33, 87], mid: [61, 64, 148], bottom: [122, 140, 209], sun: [235, 240, 255], hillFar: [41, 56, 107, 0.45], hillNear: [31, 46, 87, 0.42], stars: true },
];
const skyThemeForFloor = (f) => SKY_THEMES[(Math.max(1, f) - 1) % SKY_THEMES.length];

/* ---------- Floor layout ---------- */
const FLOOR_TEMPLATES = [
  { pits: [[272, 96, 'water'], [568, 108, 'fire']], stones: [[158, 32, 28], [450, 36, 34], [758, 34, 30]] },
  { pits: [[266, 104, 'fire'], [572, 100, 'water']], stones: [[158, 32, 28], [456, 36, 34], [762, 34, 30]] },
  { pits: [[156, 88, 'water'], [432, 100, 'fire'], [716, 92, 'water']], stones: [[326, 34, 32], [616, 36, 34]] },
  { pits: [[154, 92, 'fire'], [428, 100, 'water'], [716, 88, 'fire']], stones: [[318, 36, 32], [604, 34, 34]] },
];

/* Third obstacle: a stone pillar that slowly rises from the floor until it touches the ceiling. */
const PILLAR = {
  width: 40,
  telegraph: 1.0,       // ground cracks / rumble before it starts to rise
  riseSpeed: 46,        // px/s -> ~4.2 s from the floor to the ceiling
  hold: 1.5,            // stays wedged against the ceiling
  sinkSpeed: 110,       // px/s going back down
};

/* Small deterministic PRNG so a floor keeps the same obstacles when the player respawns on it. */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class FloorLayout {
  static build(floorNum, isOceanFloor = false) {
    const L = new FloorLayout();
    const isOdd = floorNum % 2 === 1;
    const tmpl = FLOOR_TEMPLATES[(floorNum - 1) % FLOOR_TEMPLATES.length];
    L.floorNum = floorNum;
    L.isOdd = isOdd;
    L.dir = isOdd ? 1 : -1;
    L.isOceanFloor = isOceanFloor;
    L.season = seasonForFloor(floorNum);

    // Obstacle slots come from the floor template, but each slot randomly becomes a water pit, a fire pit,
    // a rising pillar, or stays plain ground - so not every floor has every kind (shorter on portrait phones).
    L.pillars = [];
    if (isOceanFloor) {
      L.pits = [];
    } else {
      const rng = mulberry32((FloorLayout.seed ^ Math.imul(floorNum, 2654435761)) >>> 0);
      const kinds = tmpl.pits.map(() => {
        const r = rng();
        return r < 0.27 ? 'water' : r < 0.54 ? 'fire' : r < 0.82 ? 'pillar' : 'none';
      });
      if (kinds.every((k) => k === 'none')) kinds[Math.floor(rng() * kinds.length)] = ['water', 'fire', 'pillar'][Math.floor(rng() * 3)];
      L.pits = [];
      tmpl.pits.forEach((p, i) => {
        if (kinds[i] === 'water' || kinds[i] === 'fire') L.pits.push({ x: p[0], width: p[1], kind: kinds[i] });
        else if (kinds[i] === 'pillar') L.pillars.push({ x: Math.round(p[0] + p[1] / 2 - PILLAR.width / 2), width: PILLAR.width });
      });
      L.pits.sort((a, b) => a.x - b.x);
    }

    L.groundSegments = [];
    let cursor = 0;
    for (const pit of L.pits) {
      L.groundSegments.push({ x: cursor, width: pit.x - cursor });
      cursor = pit.x + pit.width;
    }
    L.groundSegments.push({ x: cursor, width: W - cursor });

    if (isOceanFloor) {
      L.stones = [
        { x: 215, y: WC.groundY, width: 34, height: 30 },
        { x: 472, y: WC.groundY, width: 38, height: 34 },
        { x: 718, y: WC.groundY, width: 34, height: 30 },
      ];
    } else {
      L.stones = tmpl.stones.map(s => ({ x: s[0], y: WC.groundY, width: s[1], height: s[2] }))
        .filter(s => !L.pillars.some(q => s.x + s.width > q.x - 26 && s.x < q.x + q.width + 26));
    }

    const sfW = 492;
    L.secondFloor = isOdd
      ? { x: 460, bottomY: WC.groundCeilingY, width: sfW, height: WC.secondFloorThickness }
      : { x: 8, bottomY: WC.groundCeilingY, width: sfW, height: WC.secondFloorThickness };
    L.ceilingBeam = isOdd
      ? { x: 0, bottomY: WC.groundCeilingY, width: L.secondFloor.x, height: 10 }
      : { x: L.secondFloor.x + L.secondFloor.width, bottomY: WC.groundCeilingY, width: W - (L.secondFloor.x + L.secondFloor.width), height: 10 };
    L.stairs = isOdd
      ? { x: 882, width: 48, bottomY: WC.groundY, topY: WC.secondFloorY }
      : { x: 30, width: 48, bottomY: WC.groundY, topY: WC.secondFloorY };
    L.spawnX = isOdd ? 68 : 892;
    return L;
  }

  isOverSolidGround(x, width) {
    const l = x + 4, r = x + width - 4;
    for (const s of this.groundSegments) {
      if (r > s.x && l < s.x + s.width) return true;
    }
    return false;
  }
}

FloorLayout.seed = (Math.random() * 4294967296) >>> 0;   // new obstacle arrangement every time the page loads

/* ---------- 1D spring-column water surface ---------- */
class WaterWaveSim {
  constructor(columns) {
    this.count = Math.max(6, columns);
    this.offsets = new Float32Array(this.count);
    this.velocities = new Float32Array(this.count);
  }
  splash(u, velocity, spread = 2) {
    const c = Math.round(Math.max(0, Math.min(1, u)) * (this.count - 1));
    for (let d = -spread; d <= spread; d++) {
      const i = c + d;
      if (i >= 0 && i < this.count) {
        this.velocities[i] += velocity * (1 - Math.abs(d) / (spread + 1));
      }
    }
  }
  step(dt) {
    const fdt = Math.min(0.033, dt);
    const tension = 155, damping = 3.2, spread = 0.24;
    const n = this.count, o = this.offsets, v = this.velocities;
    for (let i = 0; i < n; i++) {
      v[i] += (-tension * o[i] - damping * v[i]) * fdt;
      o[i] += v[i] * fdt;
      o[i] = Math.max(-22, Math.min(22, o[i]));
    }
    const ld = new Float32Array(n), rd = new Float32Array(n);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        if (i > 0) { ld[i] = spread * (o[i] - o[i - 1]); v[i - 1] += ld[i] * 14; }
        if (i < n - 1) { rd[i] = spread * (o[i] - o[i + 1]); v[i + 1] += rd[i] * 14; }
      }
      for (let i = 0; i < n; i++) {
        if (i > 0) o[i - 1] += ld[i] * 0.25;
        if (i < n - 1) o[i + 1] += rd[i] * 0.25;
      }
    }
  }
}

/* ---------- Small utilities ---------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInCubic = (t) => Math.pow(clamp(t, 0, 1), 3);
const easeOutBack = (t) => {
  const r = clamp(t, 0, 1), c1 = 1.35, c3 = c1 + 1;
  return 1 + c3 * Math.pow(r - 1, 3) + c1 * Math.pow(r - 1, 2);
};
