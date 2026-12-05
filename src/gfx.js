import { W, H, rgba, SEASONS, WC } from './level.js';

/* Little Green Man (Web) — procedural scenery & character drawing helpers (Y-UP world coords). */

export const GFX = {};

GFX.rr = function (ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
};

GFX.ellipse = function (ctx, cx, cy, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.abs(rx), Math.abs(ry), rot, 0, Math.PI * 2);
};

GFX.circle = function (ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
};

/** Offscreen layer that uses the same Y-up convention as the main canvas. */
GFX.makeLayer = function (scale = 2) {
  const c = document.createElement('canvas');
  c.width = W * scale;
  c.height = H * scale;
  const ctx = c.getContext('2d');
  ctx.setTransform(scale, 0, 0, -scale, 0, H * scale);
  return { canvas: c, ctx };
};

/** Draw an offscreen layer (rendered Y-up) into the Y-up main context. */
GFX.blitLayer = function (ctx, layer, alpha = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(0, H);
  ctx.scale(1, -1);
  ctx.drawImage(layer.canvas, 0, 0, W, H);
  ctx.restore();
};

/** Draw text in the Y-up context (un-flips locally). */
GFX.text = function (ctx, str, x, y, font, fill, align = 'center', stroke = null, lw = 3) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, -1);
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (stroke) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.strokeText(str, 0, 0);
  }
  ctx.fillStyle = fill;
  ctx.fillText(str, 0, 0);
  ctx.restore();
};

/* ---------------- Sky & background ---------------- */
GFX.drawSky = function (ctx, theme, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, rgba(theme.bottom, 1));
  g.addColorStop(0.44, rgba(theme.mid, 1));
  g.addColorStop(1, rgba(theme.top, 1));
  ctx.fillStyle = g;
  const y0 = GFX.skyFloorY === undefined ? -10 : GFX.skyFloorY;   // portrait view stops the sky at the ground line
  ctx.fillRect(-10, y0, W + 20, H + 10 - y0);
  ctx.restore();
};

GFX.drawSun = function (ctx, theme, t, season) {
  const sx = 842, sy = 448;
  ctx.save();
  ctx.translate(sx, sy);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 96);
  glow.addColorStop(0, rgba(theme.sun, 0.7));
  glow.addColorStop(0.45, rgba(theme.sun, 0.22));
  glow.addColorStop(1, rgba(theme.sun, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(-100, -100, 200, 200);
  if (!theme.stars) {
    ctx.save();
    ctx.rotate(t * 0.12);
    ctx.fillStyle = rgba(theme.sun, season === 'winter' ? 0.05 : 0.09);
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI * 2 / 10;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a - 0.08) * 110, Math.sin(a - 0.08) * 110);
      ctx.lineTo(Math.cos(a + 0.08) * 110, Math.sin(a + 0.08) * 110);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = rgba(theme.sun, 1);
    GFX.circle(ctx, 0, 0, 24);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    GFX.circle(ctx, -6, 7, 9);
    ctx.fill();
  } else {
    ctx.fillStyle = rgba(theme.sun, 0.95);
    GFX.circle(ctx, 0, 0, 22);
    ctx.fill();
    ctx.fillStyle = 'rgba(160,170,210,0.35)';
    GFX.circle(ctx, 8, 5, 5); ctx.fill();
    GFX.circle(ctx, -7, -8, 3.6); ctx.fill();
  }
  ctx.restore();
};

GFX.cloudSprite = (function () {
  let sprite = null;
  return function () {
    if (sprite) return sprite;
    const c = document.createElement('canvas');
    c.width = 240; c.height = 128;
    const x = c.getContext('2d');
    x.scale(2, 2);
    const puffs = [[30, 40, 19], [54, 30, 24], [80, 36, 21], [96, 42, 14], [58, 44, 19]];
    x.fillStyle = 'rgba(184,214,245,0.45)';
    for (const [px, py, r] of puffs) { x.beginPath(); x.arc(px, py + 3, r, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = 'rgba(255,255,255,0.92)';
    for (const [px, py, r] of puffs) { x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill(); }
    sprite = c;
    return c;
  };
})();

GFX.drawCloud = function (ctx, x, y, scale, alpha, tint) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.scale(scale, -scale);
  if (tint) {
    ctx.globalAlpha *= 0.9;
  }
  ctx.drawImage(GFX.cloudSprite(), -60, -32, 120, 64);
  ctx.restore();
};

GFX.drawMountains = function (ctx, color, offX) {
  ctx.save();
  ctx.translate(offX, 0);
  ctx.fillStyle = rgba(color);
  ctx.beginPath();
  ctx.moveTo(-80, 200);
  const pts = [[-80, 230], [60, 318], [170, 262], [300, 372], [430, 286], [560, 350], [690, 276], [810, 352], [930, 290], [1040, 330], [1040, 200]];
  pts.forEach(p => ctx.lineTo(p[0], p[1]));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
};

/* Colour helpers for the atmospheric layers: everything is derived from the sky theme so the Skate-City palette stays intact. */
GFX.mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** A very faint, hazy mountain range far behind everything else. */
GFX.drawFarRange = function (ctx, theme, offX) {
  const c = GFX.mix(theme.hillFar, theme.bottom, 0.62);
  ctx.save();
  ctx.translate(offX, 0);
  ctx.fillStyle = rgba(c, theme.stars ? 0.34 : 0.30);
  ctx.beginPath();
  ctx.moveTo(-120, 200);
  const pts = [[-120, 330], [-20, 392], [90, 344], [210, 410], [330, 352], [450, 398], [575, 340], [700, 404], [820, 356], [940, 400], [1060, 345], [1080, 330]];
  pts.forEach((p) => ctx.lineTo(p[0], p[1]));
  ctx.lineTo(1080, 200);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
};

/** A soft row of rounded tree tops between the mountains and the near hills. */
GFX.drawTreeline = function (ctx, theme, offX) {
  const c = GFX.mix(theme.hillNear, theme.hillFar, 0.5);
  ctx.save();
  ctx.translate(offX, 0);
  ctx.fillStyle = rgba(c, Math.min(0.62, (c[3] === undefined ? 0.5 : 0.5) + 0.08));
  ctx.beginPath();
  ctx.moveTo(-120, 0);
  for (let x = -120; x <= 1080; x += 6) {
    const bump = Math.abs(Math.sin(x * 0.052 + 0.7)) ** 0.55 * 15 + Math.abs(Math.sin(x * 0.021 + 2.1)) * 12;
    ctx.lineTo(x, 168 + bump);
  }
  ctx.lineTo(1080, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
};

/** Atmospheric haze: the sky's horizon colour bleeding into the distance (depth without changing the palette). */
GFX.drawHaze = function (ctx, theme, y0, y1, a) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, rgba(theme.bottom, 0));
  g.addColorStop(0.5, rgba(theme.bottom, a));
  g.addColorStop(1, rgba(theme.bottom, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-20, Math.min(y0, y1), W + 40, Math.abs(y1 - y0));
};

/** Soft, slowly breathing light beams fanning out from the sun (or moon). */
GFX.drawLightRays = function (ctx, theme, t, season) {
  const sx = 842, sy = 448;
  const base = (theme.stars ? 0.05 : 0.085) * (season === 'winter' ? 0.8 : 1);
  const beams = [[-2.62, 0.075], [-2.80, 0.055], [-2.96, 0.085], [-2.45, 0.05], [-3.10, 0.045]];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  beams.forEach(([ang, half], i) => {
    const a = ang + Math.sin(t * 0.13 + i * 1.7) * 0.025;
    const len = 980, k = base * (0.7 + 0.3 * Math.sin(t * 0.35 + i * 2.3));
    const g = ctx.createLinearGradient(sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len);
    g.addColorStop(0, rgba(theme.sun, k));
    g.addColorStop(0.55, rgba(theme.sun, k * 0.45));
    g.addColorStop(1, rgba(theme.sun, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(a - half) * len, sy + Math.sin(a - half) * len);
    ctx.lineTo(sx + Math.cos(a + half) * len, sy + Math.sin(a + half) * len);
    ctx.closePath();
    ctx.fill();
  });
  ctx.restore();
};

GFX.drawHills = function (ctx, color, offX, baseY, amp) {
  ctx.save();
  ctx.translate(offX, 0);
  ctx.fillStyle = rgba(color);
  ctx.beginPath();
  ctx.moveTo(-80, 0);
  for (let x = -80; x <= 1040; x += 16) {
    const y = baseY + amp * Math.sin(x / 92) + amp * 0.55 * Math.sin(x / 37 + 1.3);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(1040, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
};

/* ---------------- Static level painting ---------------- */
GFX.paintTurf = function (ctx, x, yTop, w, season, thick = 13) {
  const sc = SEASONS[season];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, yTop);
  ctx.lineTo(x + w, yTop);
  ctx.lineTo(x + w, yTop - thick);
  const scallop = 18;
  let sx = x + w;
  while (sx > x) {
    const nx = Math.max(x, sx - scallop);
    const mx = (sx + nx) / 2;
    ctx.quadraticCurveTo(mx, yTop - thick - 5.5, nx, yTop - thick);
    sx = nx;
  }
  ctx.closePath();
  ctx.clip();
  const g = ctx.createLinearGradient(0, yTop - 18, 0, yTop);
  g.addColorStop(0, rgba(sc.turfDeep, 1));
  g.addColorStop(0.55, rgba(sc.turfMid, 1));
  g.addColorStop(1, rgba(sc.turfTop, 1));
  ctx.fillStyle = g;
  ctx.fillRect(x, yTop - 20, w, 22);
  ctx.restore();
  ctx.fillStyle = season === 'winter' ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.42)';
  ctx.fillRect(x, yTop - 2.5, w, 2.5);
};

GFX.paintGroundSegment = function (ctx, seg, layout) {
  const { x, width: w } = seg;
  const h = WC.groundY;
  const season = layout.season;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, 0, w, h); ctx.clip();

  if (layout.isOceanFloor) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgb(122,99,56)');
    g.addColorStop(0.6, 'rgb(184,156,92)');
    g.addColorStop(1, 'rgb(224,199,128)');
    ctx.fillStyle = g; ctx.fillRect(x, 0, w, h);
    ctx.fillStyle = 'rgba(107,87,46,0.22)';
    for (let rx = x + 18; rx < x + w - 18; rx += 44) {
      const seed = Math.floor(rx * 11.3);
      const ry = 14 + (seed % 40);
      GFX.ellipse(ctx, rx, ry + 2, 10, 2.3); ctx.fill();
    }
    ctx.fillStyle = 'rgba(168,240,235,0.38)';
    ctx.fillRect(x, h - 5, w, 5);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h - 12);
    if (season === 'winter') {
      g.addColorStop(0, 'rgb(61,61,77)'); g.addColorStop(0.55, 'rgb(97,92,107)'); g.addColorStop(1, 'rgb(122,112,122)');
    } else {
      g.addColorStop(0, 'rgb(88,54,66)'); g.addColorStop(0.55, 'rgb(128,84,84)'); g.addColorStop(1, 'rgb(160,110,96)');
    }
    ctx.fillStyle = g; ctx.fillRect(x, 0, w, h);
    ctx.fillStyle = 'rgba(61,31,13,0.18)';
    ctx.fillRect(x, h * 0.26, w, 6);
    ctx.fillRect(x, h * 0.54, w, 5);
    for (let px = x + 14; px < x + w - 12; px += 32) {
      const seed = Math.floor((px - x + 14) * 13.7);
      const py = 12 + (seed % Math.max(12, h - 32));
      const rw = 7 + (seed % 7), rh = 4.5 + (seed % 4);
      ctx.fillStyle = 'rgba(66,38,20,0.34)';
      GFX.ellipse(ctx, px, py, rw / 2, rh / 2); ctx.fill();
      ctx.fillStyle = 'rgba(184,138,92,0.16)';
      GFX.ellipse(ctx, px, py + 2, rw * 0.3, rh * 0.2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(41,23,10,0.34)';
    ctx.fillRect(x, h - 18, w, 5);
    GFX.paintTurf(ctx, x, h, w, season);
  }

  // Crisp pit cliff borders
  ctx.strokeStyle = 'rgba(41,20,8,0.95)';
  ctx.lineWidth = 3;
  if (x > 0) { ctx.beginPath(); ctx.moveTo(x + 1.5, 0); ctx.lineTo(x + 1.5, h); ctx.stroke(); }
  if (x + w < W) { ctx.beginPath(); ctx.moveTo(x + w - 1.5, 0); ctx.lineTo(x + w - 1.5, h); ctx.stroke(); }
  ctx.restore();
};

GFX.paintStone = function (ctx, s, season) {
  const { x, y, width: w, height: h } = s;
  ctx.save();
  ctx.translate(x, y);
  const body = new Path2D();
  body.moveTo(2, 0);
  body.lineTo(0, h * 0.55);
  body.lineTo(w * 0.22, h - 3);
  body.lineTo(w * 0.68, h);
  body.lineTo(w, h * 0.56);
  body.lineTo(w - 2, 0);
  body.closePath();
  ctx.save();
  ctx.clip(body);
  const g = ctx.createLinearGradient(w * 0.7, 0, w * 0.2, h);
  g.addColorStop(0, 'rgb(71,87,110)');
  g.addColorStop(0.55, 'rgb(122,143,168)');
  g.addColorStop(1, 'rgb(173,191,214)');
  ctx.fillStyle = g; ctx.fillRect(-2, -2, w + 4, h + 4);
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.beginPath();
  ctx.moveTo(w * 0.08, h * 0.54); ctx.lineTo(w * 0.24, h - 3); ctx.lineTo(w * 0.66, h - 1); ctx.lineTo(w * 0.46, h * 0.5);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(26,36,56,0.34)';
  ctx.beginPath();
  ctx.moveTo(w * 0.46, h * 0.5); ctx.lineTo(w, h * 0.54); ctx.lineTo(w, 0); ctx.lineTo(w * 0.35, 0);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(41,54,77,0.55)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(w * 0.44, h * 0.48); ctx.lineTo(w * 0.54, h * 0.3); ctx.lineTo(w * 0.48, h * 0.15); ctx.stroke();
  ctx.fillStyle = rgba(SEASONS[season].cap);
  if (season === 'winter') { GFX.ellipse(ctx, w * 0.46, h - 3.2, w * 0.34, 4.2); ctx.fill(); }
  else { GFX.ellipse(ctx, w * 0.37, h - 3.3, w * 0.19, 3.1); ctx.fill(); }
  ctx.restore();
  ctx.strokeStyle = 'rgb(43,56,77)'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
  ctx.stroke(body);
  ctx.restore();
};

GFX.paintSecondFloor = function (ctx, L) {
  const sf = L.secondFloor;
  const y0 = sf.bottomY, h = sf.height;
  ctx.save();
  ctx.beginPath(); ctx.rect(sf.x, y0, sf.width, h); ctx.clip();
  const g = ctx.createLinearGradient(0, y0, 0, y0 + h);
  g.addColorStop(0, 'rgb(59,33,17)');
  g.addColorStop(1, 'rgb(130,80,43)');
  ctx.fillStyle = g; ctx.fillRect(sf.x, y0, sf.width, h);
  ctx.fillStyle = 'rgba(30,16,8,0.4)';
  ctx.fillRect(sf.x, y0, sf.width, 4);
  for (let px = sf.x + 20; px < sf.x + sf.width - 10; px += 38) {
    ctx.fillStyle = 'rgba(60,34,18,0.35)';
    GFX.ellipse(ctx, px, y0 + 10 + ((px * 7) % 6), 6, 3); ctx.fill();
  }
  GFX.paintTurf(ctx, sf.x, y0 + h, sf.width, L.isOceanFloor ? 'summer' : L.season, 11);
  ctx.restore();
  // Side bevels
  ctx.strokeStyle = 'rgba(30,16,8,0.9)'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(sf.x, y0); ctx.lineTo(sf.x, y0 + h); ctx.moveTo(sf.x + sf.width, y0); ctx.lineTo(sf.x + sf.width, y0 + h); ctx.stroke();

  // Ceiling beam (metallic rail the green man can hang from)
  const b = L.ceilingBeam;
  if (b.width > 0) {
    const bg = ctx.createLinearGradient(0, b.bottomY, 0, b.bottomY + b.height);
    bg.addColorStop(0, 'rgb(89,107,133)');
    bg.addColorStop(1, 'rgb(41,54,77)');
    ctx.fillStyle = bg; ctx.fillRect(b.x, b.bottomY, b.width, b.height);
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(b.x, b.bottomY, b.width, 2);
    ctx.fillStyle = 'rgba(184,201,230,0.5)';
    for (let rx = b.x + 14; rx < b.x + b.width - 6; rx += 46) { GFX.circle(ctx, rx, b.bottomY + 5, 1.7); ctx.fill(); }
  }
  // Metallic rail under the platform too
  const rg = ctx.createLinearGradient(0, y0 - 3, 0, y0 + 2);
  rg.addColorStop(0, 'rgba(60,76,100,0.9)'); rg.addColorStop(1, 'rgba(122,142,170,0.9)');
  ctx.fillStyle = rg; ctx.fillRect(sf.x, y0 - 3, sf.width, 3);
};

GFX.paintStairs = function (ctx, st) {
  ctx.save();
  const x = st.x, w = st.width, y0 = st.bottomY, y1 = st.topY;
  // dark shaft opening through the second floor
  ctx.fillStyle = 'rgba(14,22,38,0.62)';
  ctx.fillRect(x - 2, y0, w + 4, y1 - y0);
  ctx.strokeStyle = 'rgba(8,12,22,0.8)'; ctx.lineWidth = 2;
  ctx.strokeRect(x - 2, y0, w + 4, y1 - y0);
  // wooden stair-ladder
  const cols = ['rgb(204,153,92)', 'rgb(163,112,61)'];
  let i = 0;
  for (let y = y0 + 8; y < y1 - 4; y += 15, i++) {
    ctx.fillStyle = cols[i % 2];
    GFX.rr(ctx, x + 2, y, w - 4, 7, 2.5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(x + 4, y + 5, w - 8, 1.4);
  }
  ctx.fillStyle = 'rgb(122,77,38)';
  ctx.fillRect(x, y0, 3, y1 - y0);
  ctx.fillRect(x + w - 3, y0, 3, y1 - y0);
  ctx.restore();
};

/** Renders the whole static level (ground, stones, pit chasms, second floor, stairs) to an offscreen layer. */
GFX.renderLevelLayer = function (layout) {
  const layer = GFX.makeLayer(2);
  const ctx = layer.ctx;
  // chasm backgrounds
  for (const pit of layout.pits) {
    ctx.fillStyle = pit.kind === 'water' ? 'rgba(8,36,71,0.78)' : 'rgba(56,13,8,0.82)';
    ctx.fillRect(pit.x, 0, pit.width, WC.groundY);
  }
  for (const seg of layout.groundSegments) GFX.paintGroundSegment(ctx, seg, layout);
  GFX.paintSecondFloor(ctx, layout);
  GFX.paintStairs(ctx, layout.stairs);
  for (const s of layout.stones) GFX.paintStone(ctx, s, layout.isOceanFloor ? 'summer' : layout.season);

  // 2.5D: darkened silhouette of the solid geometry (no chasms), stacked behind the level to fake depth.
  const solid = GFX.makeLayer(2);
  const sc = solid.ctx;
  for (const seg of layout.groundSegments) GFX.paintGroundSegment(sc, seg, layout);
  GFX.paintSecondFloor(sc, layout);
  GFX.paintStairs(sc, layout.stairs);
  for (const s of layout.stones) GFX.paintStone(sc, s, layout.isOceanFloor ? 'summer' : layout.season);
  sc.save();
  sc.setTransform(1, 0, 0, 1, 0, 0);
  sc.globalCompositeOperation = 'source-atop';
  sc.fillStyle = 'rgba(8,18,30,0.58)';
  sc.fillRect(0, 0, solid.canvas.width, solid.canvas.height);
  sc.restore();
  layer.solid = solid;
  return layer;
};

/* ---------------- Character helpers ---------------- */
GFX.COLORS = {
  green: { top: 'rgb(64,224,115)', bot: 'rgb(23,158,71)', stroke: 'rgb(15,77,38)', foot: 'rgb(18,128,58)' },
  dino:  { top: 'rgb(78,168,255)', bot: 'rgb(190,226,255)', stroke: 'rgb(26,52,104)', foot: 'rgb(62,114,178)' },
  hurt:  { top: 'rgb(252,92,92)', bot: 'rgb(199,36,36)', stroke: 'rgb(122,15,15)', foot: 'rgb(170,30,30)' },
  good:  { top: 'rgb(133,250,158)', bot: 'rgb(46,204,102)', stroke: 'rgb(250,209,36)', foot: 'rgb(30,160,80)' },
  red:   { top: 'rgb(250,92,92)', bot: 'rgb(194,33,41)', stroke: 'rgb(122,18,20)', foot: 'rgb(150,25,30)' },
  gold:  { top: 'rgb(255,237,107)', bot: 'rgb(242,168,20)', stroke: 'rgb(166,92,8)', foot: 'rgb(214,140,14)' },
};

/** Dino extras (2D). Behind the body: tail + back spikes. Front-facing blob, tail swings out to the side it is facing away from. */
GFX.dinoBack = function (ctx, w, h, facing, t, C) {
  const f = facing || 1, wag = Math.sin(t * 3.2) * 1.6;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  // tail: tapered curl behind the body
  ctx.fillStyle = C.top; ctx.strokeStyle = C.stroke; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-f * (w / 2 - 3), 7);
  ctx.quadraticCurveTo(-f * (w / 2 + 12), 3 + wag * 0.4, -f * (w / 2 + 14), 13 + wag);
  ctx.quadraticCurveTo(-f * (w / 2 + 8), 9 + wag * 0.6, -f * (w / 2 - 3), 17);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // little tail spikes
  ctx.fillStyle = 'rgb(54,108,170)'; ctx.lineWidth = 1.3;
  for (const [x, y, s] of [[w / 2 + 3, 12.5, 2.6], [w / 2 + 9, 11.2, 2.2]]) {
    ctx.beginPath(); ctx.moveTo(-f * (x - 2), y + wag * 0.3); ctx.lineTo(-f * (x - 0.5), y + s * 1.6 + wag * 0.3); ctx.lineTo(-f * (x + 2), y + wag * 0.4); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  // back spikes (a row of triangles peeking over the head)
  ctx.fillStyle = 'rgb(54,108,170)'; ctx.lineWidth = 1.8;
  for (const [x, s] of [[-8.5, 6.5], [0, 9.5], [8.5, 6.5]]) {
    ctx.beginPath(); ctx.moveTo(x - 4.6, h - 4); ctx.lineTo(x, h - 1 + s); ctx.lineTo(x + 4.6, h - 4); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
};

/** Crayon hatching + nostrils over the dino body (drawn after blobBody). */
GFX.dinoFront = function (ctx, w, h, C) {
  ctx.save();
  GFX.rr(ctx, -w / 2, 4, w, h - 4, 8.5); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1.0; ctx.lineCap = 'round';
  for (let i = -w; i < w + h; i += 4.2) { ctx.beginPath(); ctx.moveTo(-w / 2 + i, 4); ctx.lineTo(-w / 2 + i + h * 0.55, h); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(20,50,110,0.14)';
  for (let i = -w + 2; i < w + h; i += 8.4) { ctx.beginPath(); ctx.moveTo(-w / 2 + i, 6); ctx.lineTo(-w / 2 + i + h * 0.5, h - 6); ctx.stroke(); }
  ctx.restore();
  ctx.fillStyle = C.stroke;
  GFX.circle(ctx, -1.7, h - 19, 0.9); ctx.fill(); GFX.circle(ctx, 1.7, h - 19, 0.9); ctx.fill();
};

/** Glossy rounded body with its bottom-left at (x0,y0). */
GFX.blobBody = function (ctx, x0, y0, w, h, cols, r = 7.5, lw = 2.3) {
  ctx.save();
  GFX.rr(ctx, x0, y0, w, h, r);
  ctx.clip();
  const g = ctx.createLinearGradient(0, y0, 0, y0 + h);
  g.addColorStop(0, cols.bot);
  g.addColorStop(1, cols.top);
  ctx.fillStyle = g;
  ctx.fillRect(x0, y0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  GFX.rr(ctx, x0 + 3.5, y0 + h - 9, w - 7, 6, 3); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(x0, y0, w, 4);
  ctx.restore();
  GFX.rr(ctx, x0, y0, w, h, r);
  ctx.strokeStyle = cols.stroke;
  ctx.lineWidth = lw;
  ctx.stroke();
};

/** Cute kawaii face. o: eyeY, eyeSep, eyeR, pupilR, shiftX, shiftY, blink, happy, dizzy, mouthO, cheekY, cheekX, cheekScale, smileY, smileR, stroke, hideEyes */
GFX.face = function (ctx, o) {
  const { eyeY, eyeSep } = o;
  // cheeks
  ctx.fillStyle = o.cheekColor || 'rgba(255,140,158,0.55)';
  const cs = o.cheekScale || 1;
  GFX.ellipse(ctx, -o.cheekX, o.cheekY, 3.4 * cs * (o.cheekW || 1.5), 2.2 * cs * (o.cheekW || 1.5)); ctx.fill();
  GFX.ellipse(ctx, o.cheekX, o.cheekY, 3.4 * cs * (o.cheekW || 1.5), 2.2 * cs * (o.cheekW || 1.5)); ctx.fill();

  if (o.dizzy) {
    ctx.strokeStyle = o.stroke; ctx.lineWidth = 1.9; ctx.lineCap = 'round';
    for (const ex of [-eyeSep, eyeSep]) {
      const d = o.eyeR * 0.62;
      ctx.beginPath();
      ctx.moveTo(ex - d, eyeY - d); ctx.lineTo(ex + d, eyeY + d);
      ctx.moveTo(ex - d, eyeY + d); ctx.lineTo(ex + d, eyeY - d);
      ctx.stroke();
    }
  } else if (o.happy) {
    ctx.strokeStyle = o.stroke; ctx.lineWidth = Math.max(1.7, o.eyeR * 0.42); ctx.lineCap = 'round';
    for (const ex of [-eyeSep, eyeSep]) {
      ctx.beginPath();
      ctx.arc(ex, eyeY - o.eyeR * 0.35, o.eyeR * 0.78, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }
  } else if (!o.hideEyes) {
    const sq = o.blink ? 0.14 : 1;
    for (const ex of [-eyeSep, eyeSep]) {
      ctx.fillStyle = '#fff';
      GFX.ellipse(ctx, ex, eyeY, o.eyeR, o.eyeR * sq); ctx.fill();
      if (!o.blink) {
        ctx.fillStyle = 'rgb(20,26,46)';
        GFX.circle(ctx, ex + o.shiftX, eyeY + o.shiftY, o.pupilR); ctx.fill();
        ctx.fillStyle = '#fff';
        GFX.circle(ctx, ex + o.shiftX - o.pupilR * 0.35, eyeY + o.shiftY + o.pupilR * 0.45, o.pupilR * 0.38); ctx.fill();
      }
    }
  }

  if (o.mouthO) {
    ctx.fillStyle = o.stroke;
    GFX.circle(ctx, 0, o.smileY - 0.4, o.smileR * 0.62 * (o.mouthScale || 1)); ctx.fill();
  } else {
    ctx.strokeStyle = o.stroke; ctx.lineWidth = Math.max(1.3, o.smileR * 0.34); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, o.smileY + o.smileR * 0.35, o.smileR, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }
};
