/* Little Green Man (Web) — world constants, seasons, sky themes, floor layouts, water wave sim.
   World coordinates are Y-UP (identical to the macOS SpriteKit version): 960 x 540. */

export const W = 960;
export const H = 540;

export const WC = {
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

export const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a === undefined ? (c[3] === undefined ? 1 : c[3]) : a})`;

/* ---------- Seasons ---------- */
export const SEASON_ORDER = ['spring', 'summer', 'fall', 'winter'];
export const SEASONS = {
  // Dusty, harmonised turf colours: a bright accent on top, muted body below (Skate-City-style limited palette)
  spring: { label: 'Spring', icon: '🌸', color: '#ffb8d6', turfTop: [140, 208, 152], turfMid: [92, 168, 132], turfDeep: [58, 116, 104], hillFar: [150, 126, 168, 0.42], hillNear: [112, 112, 150, 0.46], cap: [112, 190, 138, 0.88] },
  summer: { label: 'Summer', icon: '☀️', color: '#73f28f', turfTop: [168, 212, 118], turfMid: [114, 172, 100], turfDeep: [70, 122, 88], hillFar: [110, 150, 160, 0.40], hillNear: [78, 120, 128, 0.46], cap: [128, 182, 106, 0.88] },
  fall:   { label: 'Fall', icon: '🍁', color: '#fca63d', turfTop: [246, 176, 96], turfMid: [208, 120, 78], turfDeep: [146, 80, 72], hillFar: [186, 104, 120, 0.42], hillNear: [138, 80, 108, 0.48], cap: [226, 138, 84, 0.88] },
  winter: { label: 'Winter', icon: '❄️', color: '#c7ebff', turfTop: [236, 242, 255], turfMid: [192, 206, 238], turfDeep: [142, 160, 208], hillFar: [170, 170, 214, 0.44], hillNear: [138, 140, 196, 0.48], cap: [240, 246, 255, 0.95] },
};
export const seasonForFloor = (f) => SEASON_ORDER[(Math.max(1, f) - 1) % 4];

/* ---------- Sky themes ---------- */
export const SKY_THEMES = [
  // golden morning
  { top: [96, 150, 196], mid: [244, 178, 150], bottom: [255, 224, 180], sun: [255, 228, 176], hillFar: [150, 122, 166, 0.46], hillNear: [112, 98, 148, 0.50], stars: false },
  // teal afternoon
  { top: [58, 126, 164], mid: [128, 184, 192], bottom: [250, 216, 170], sun: [255, 232, 156], hillFar: [98, 152, 164, 0.44], hillNear: [66, 120, 134, 0.48], stars: false },
  // magenta sunset
  { top: [80, 74, 152], mid: [232, 112, 132], bottom: [255, 186, 124], sun: [255, 172, 114], hillFar: [150, 82, 124, 0.50], hillNear: [102, 62, 114, 0.55], stars: false },
  // indigo dusk
  { top: [42, 48, 108], mid: [142, 86, 152], bottom: [250, 152, 124], sun: [255, 156, 124], hillFar: [76, 62, 122, 0.55], hillNear: [52, 46, 98, 0.60], stars: true },
  // night
  { top: [20, 24, 58], mid: [54, 58, 122], bottom: [130, 112, 172], sun: [228, 234, 255], hillFar: [36, 42, 94, 0.60], hillNear: [26, 32, 76, 0.62], stars: true },
];
export const skyThemeForFloor = (f) => SKY_THEMES[(Math.max(1, f) - 1) % SKY_THEMES.length];

/* ---------- Floor layout ---------- */
export const FLOOR_TEMPLATES = [
  { pits: [[272, 96, 'water'], [568, 108, 'fire']], stones: [[158, 32, 28], [450, 36, 34], [758, 34, 30]] },
  { pits: [[266, 104, 'fire'], [572, 100, 'water']], stones: [[158, 32, 28], [456, 36, 34], [762, 34, 30]] },
  { pits: [[156, 88, 'water'], [432, 100, 'fire'], [716, 92, 'water']], stones: [[326, 34, 32], [616, 36, 34]] },
  { pits: [[154, 92, 'fire'], [428, 100, 'water'], [716, 88, 'fire']], stones: [[318, 36, 32], [604, 34, 34]] },
];

/* Third obstacle: a stone pillar that slowly rises from the floor until it touches the ceiling. */
export const PILLAR = {
  width: 40,
  telegraph: 1.0,       // ground cracks / rumble before it starts to rise
  riseSpeed: 46,        // px/s -> ~4.2 s from the floor to the ceiling
  hold: 1.5,            // stays wedged against the ceiling
  sinkSpeed: 110,       // px/s going back down
  triggerMin: 20,       // starts rising when the player is this close in front of it...
  triggerMax: 250,      // ...up to this far (about 1.1 s of running): they arrive while it grows
  rearm: 1.6,           // seconds before the same pillar can rise again
};

/* Grove (rest) floor: no hazards, just a row of colourful trees the little green man has to chop down to get through. */
export const TREE_COLORS = [[111, 207, 106], [47, 181, 155], [246, 201, 74], [240, 138, 60], [229, 86, 79], [236, 127, 180], [154, 123, 220], [88, 166, 232]];

/* Small deterministic PRNG so a floor keeps the same obstacles when the player respawns on it. */
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class FloorLayout {
  static build(floorNum, isOceanFloor = false, isGrove = false) {
    const L = new FloorLayout();
    L.isGrove = !!isGrove;
    L.treeDefs = []; L.decorTrees = [];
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
    if (L.isGrove) {
      L.pits = [];            // a quiet floor: no pits, pillars or stones
      const grng = mulberry32((FloorLayout.seed ^ Math.imul(floorNum + 4242, 3266489917)) >>> 0);
      const n = 5 + (grng() < 0.5 ? 1 : 0), step = 620 / (n - 1);
      const order = TREE_COLORS.map((_, i) => i).sort(() => grng() - 0.5);
      for (let i = 0; i < n; i++) {
        L.treeDefs.push({ x: Math.round(170 + i * step + (grng() - 0.5) * 22), w: Math.round(26 + grng() * 7), h: Math.round(118 + grng() * 46), crown: Math.round(74 + grng() * 30), color: order[i % order.length] });
      }
      for (let i = 0; i < 18; i++) {
        L.decorTrees.push({ x: Math.round(10 + grng() * 940), s: 0.5 + grng() * 0.4, color: Math.floor(grng() * TREE_COLORS.length), h: Math.round(110 + grng() * 60), depth: grng() });
      }
    } else if (isOceanFloor) {
      L.pits = [];
      // the sea floor has no pits, so pillars are its main obstacle (placed between the fixed ocean stones)
      const orng = mulberry32((FloorLayout.seed ^ Math.imul(floorNum + 977, 2246822519)) >>> 0);
      const spots = [340, 594].filter(() => orng() < 0.75);
      if (!spots.length) spots.push(orng() < 0.5 ? 340 : 594);
      for (const x of spots) L.pillars.push({ x, width: PILLAR.width });
    } else {
      const rng = mulberry32((FloorLayout.seed ^ Math.imul(floorNum, 2654435761)) >>> 0);
      const kinds = tmpl.pits.map(() => {
        const r = rng();
        return r < 0.27 ? 'water' : r < 0.54 ? 'fire' : r < 0.82 ? 'pillar' : 'none';
      });
      if (kinds.every((k) => k === 'none')) kinds[Math.floor(rng() * kinds.length)] = ['water', 'fire', 'pillar'][Math.floor(rng() * 3)];
      // make sure most dry floors get at least one pillar (the third obstacle should be seen regularly, even on short portrait levels)
      if (!kinds.includes('pillar') && rng() < 0.8) {
        const spare = kinds.map((k, i) => (k === 'none' ? i : -1)).filter((i) => i >= 0);
        kinds[spare.length ? spare[Math.floor(rng() * spare.length)] : Math.floor(rng() * kinds.length)] = 'pillar';
      }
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

    if (L.isGrove) {
      L.stones = [];
    } else if (isOceanFloor) {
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

    // Rolling terrain: gentle hills in the open stretches (never near pits, pillars, stones, trees, the spawn point or the stairs)
    L.hills = [];
    if (!isOceanFloor) {
      const hrng = mulberry32((FloorLayout.seed ^ Math.imul(floorNum + 31337, 1597334677)) >>> 0);
      const zones = [];
      for (const p of L.pits) zones.push([p.x - 30, p.x + p.width + 30]);
      for (const q of L.pillars) zones.push([q.x - 30, q.x + q.width + 30]);
      for (const t of L.treeDefs) zones.push([t.x - 36, t.x + 36]);
      zones.push([L.spawnX - 56, L.spawnX + 56], [L.stairs.x - 50, L.stairs.x + L.stairs.width + 50]);
      zones.sort((a, b) => a[0] - b[0]);
      let cursor = 8;
      const gaps = [];
      for (const [z0, z1] of zones) { if (z0 - cursor >= 84) gaps.push([cursor, z0]); cursor = Math.max(cursor, z1); }
      if (W - 8 - cursor >= 84) gaps.push([cursor, W - 8]);
      for (const [g0, g1] of gaps) {
        const n = g1 - g0 >= 300 ? 2 : 1, part = (g1 - g0) / n;
        for (let i = 0; i < n; i++) {
          if (hrng() < 0.1) continue;
          const r = Math.min(part / 2 - 3, 56 + hrng() * 40);
          if (r < 36) continue;
          const cx = g0 + part * i + part / 2 + (hrng() - 0.5) * Math.max(0, part - 2 * r - 8);
          L.hills.push({ cx, r, h: Math.round(Math.min(r * 0.4, 15 + hrng() * 17)) });
        }
      }
    }
    // stones can sit on a hill: lift each one to the crest under it
    for (const st of L.stones) {
      let m = 0;
      for (let x = st.x; x <= st.x + st.width; x += 4) m = Math.max(m, L.heightAt(x));
      if (m > 0) st.y = WC.groundY + m - 2;
    }
    return L;
  }

  /** Extra ground height (above the flat floor level) at world x. */
  heightAt(x) {
    let h = 0;
    for (const k of this.hills) {
      const dx = Math.abs(x - k.cx);
      if (dx < k.r) h += k.h * 0.5 * (1 + Math.cos(Math.PI * dx / k.r));
    }
    return h;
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
export class WaterWaveSim {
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
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeInCubic = (t) => Math.pow(clamp(t, 0, 1), 3);
export const easeOutBack = (t) => {
  const r = clamp(t, 0, 1), c1 = 1.35, c3 = c1 + 1;
  return 1 + c3 * Math.pow(r - 1, 3) + c1 * Math.pow(r - 1, 2);
};
