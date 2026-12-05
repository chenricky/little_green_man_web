/* Little Green Man — selectable second character "Deep-Sea Lantern Baby" (深海燈籠寶).
   2D: layered PNG parts (public/characters/lantern/parts + parts.json, 8 px per game unit), drawn in the same pose logic as the green man.
   3D: public/characters/lantern/lantern.glb (named nodes, no skeleton) animated by code. Both fall back to the green man while loading. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FX3 } from './render3d_fx.js';
import { WC, clamp } from './level.js';
import { GFX } from './gfx.js';

const BASE = `${import.meta.env.BASE_URL}characters/lantern/`;
const BODY_CY = 20;     // body centre height above the feet line (game units)
const PPU = 8;          // texture pixels per game unit

export const CHARACTERS = {
  green: { id: 'green', name: '小綠人', sub: 'Little Green Man' },
  lantern: { id: 'lantern', name: '深海燈籠寶', sub: 'Deep-Sea Lantern Baby' },
};

export const lanternMethods = {
  /** Kick off loading of the 2D parts and the 3D model (never throws; failures just keep the green man). */
  loadLantern() {
    if (this._lanternLoading) return;
    this._lanternLoading = true;
    fetch(`${BASE}parts.json`).then((r) => r.json()).then((meta) => {
      const imgs = {}; let left = Object.keys(meta.parts).length;
      for (const name of Object.keys(meta.parts)) {
        const im = new Image();
        im.onload = im.onerror = () => { if (--left === 0) this.lantern2d = { imgs, parts: meta.parts }; };
        im.src = `${BASE}parts/${name}.png`;
        imgs[name] = im;
      }
    }).catch(() => {});
    new GLTFLoader().load(`${BASE}lantern.glb`, (gltf) => {
      gltf.scene.traverse((o) => { if (o.geometry) o.geometry.userData.shared = true; });
      this.lantern3d = gltf.scene;
    }, undefined, () => {});
  },

  setCharacter(id) {
    this.character = id === 'lantern' ? 'lantern' : 'green';
    try { localStorage.setItem('lgm.character', this.character); } catch (e) { /* private mode */ }
  },

  /* ================= 2D ================= */
  lantern2dReady() { return this.character === 'lantern' && !!this.lantern2d; },

  /** Draws the lantern baby at the player origin (feet line, x = centre). Same coordinate space / squash as the green man. */
  drawLantern2D(ctx, flashRed, flashGood) {
    const p = this.p, t = this.gameTime, w = WC.playerWidth, h = WC.playerHeight;
    if (flashRed || flashGood) {
      // flash: render the character to a small offscreen canvas, tint it, then composite
      const cv = this._lcv || (this._lcv = document.createElement('canvas'));
      if (cv.width !== 70 * PPU) { cv.width = 70 * PPU; cv.height = 65 * PPU; }
      const c2 = cv.getContext('2d');
      c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, cv.width, cv.height);
      c2.setTransform(PPU, 0, 0, -PPU, 35 * PPU, 55 * PPU);
      this._drawLanternParts(c2);
      c2.setTransform(1, 0, 0, 1, 0, 0);
      c2.globalCompositeOperation = 'source-atop';
      c2.fillStyle = flashRed ? 'rgba(255,60,60,0.55)' : 'rgba(255,230,120,0.5)';
      c2.fillRect(0, 0, cv.width, cv.height);
      c2.globalCompositeOperation = 'source-over';
      ctx.save(); ctx.scale(1, -1);
      ctx.drawImage(cv, -35, -55, 70, 65);
      ctx.restore();
      return;
    }
    this._drawLanternParts(ctx);
  },

  _drawLanternParts(ctx) {
    const L = this.lantern2d, p = this.p, t = this.gameTime, w = WC.playerWidth, h = WC.playerHeight;
    const hanging = p.state === 'hanging', dying = this.phase === 'dying';
    const fl = this.playerFlags();
    const part = (name, x, y, scale = 1, rot = 0) => {
      const m = L.parts[name], im = L.imgs[name]; if (!m || !im || !im.complete || !im.naturalWidth) return;
      const W_ = m.w / PPU, H_ = m.h / PPU;
      ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot); ctx.scale(scale, -scale);
      ctx.drawImage(im, -m.pivot[0] * W_, -m.pivot[1] * H_, W_, H_);
      ctx.restore();
    };
    const at = (name) => [L.parts[name].ox, BODY_CY + L.parts[name].oy];

    // feet (same stepping as the green man)
    let fL, fR;
    if (hanging) {
      const dx = Math.sin(t * 5.2) * 2.4 - (p.vx / WC.hangMoveSpeed) * 2.5;
      const ky = Math.sin(t * (Math.abs(p.vx) > 5 ? 11 : 8.2)) * 2.4;
      fL = [-5.8 + dx, 3.2 + ky]; fR = [5.8 + dx, 3.2 - ky];
    } else if (p.onStairs) {
      const fs = Math.sin(p.walkCycle) * 2.8;
      fL = [-5.8, 3.2 - fs]; fR = [5.8, 3.2 + fs];
    } else {
      const wo = (p.grounded && Math.abs(p.vx) > 1) ? Math.sin(p.walkCycle) * 3.8 : 0;
      fL = [-5.8 + wo, 3.2]; fR = [5.8 - wo, 3.2];
    }
    part('foot_L', fL[0], fL[1]); part('foot_R', fR[0], fR[1]);

    // hands (always visible for this character; swing a little, reach up when hanging / climbing)
    let hl, hr;
    const shimmy = (hanging && Math.abs(p.vx) > 5 && p.hangAnchored) ? Math.sin(p.hangWalk) : 0;
    if (hanging) {
      hl = [-w / 2 + 4 + shimmy * 3.2, h - 1.5 + Math.max(0, shimmy) * 2.2];
      hr = [w / 2 - 4 - shimmy * 3.2, h - 1.5 + Math.max(0, -shimmy) * 2.2];
    } else if (p.onStairs) {
      const reach = Math.sin(p.walkCycle) * 4.8;
      hl = [-w / 2 + 1, h * 0.56 + reach]; hr = [w / 2 - 1, h * 0.56 - reach];
    } else if (!p.grounded) {
      const up = p.vy > 0;
      hl = [-17.8, 17 + (up ? 5 : 1)]; hr = [17.8, 17 + (up ? 5 : 1)];
    } else {
      const sw = (Math.abs(p.vx) > 1) ? Math.sin(p.walkCycle) * 2.4 : Math.sin(t * 3.4) * 0.6;
      hl = [-17.8, 16 + sw]; hr = [17.8, 16 - sw];
    }
    part('hand_L', hl[0], hl[1]); part('hand_R', hr[0], hr[1]);

    // antenna (behind the body), swaying with the same spring as the green man's sprout
    const ant = at('antenna');
    part('antenna', ant[0], ant[1], 1, p.sprout);
    // body
    part('body', 0, BODY_CY);

    // face
    const flashRed = (p.redFlash > 0 && Math.floor(t * 24) % 2 === 0) || (dying && this.lastDeathReason === 'pitFire');
    const showHappy = !dying && !flashRed && (p.happyEye > 0 || (this.world.layout.isOceanFloor && this.refilling));
    const isChomp = p.chomp > 0;
    const showO = dying || flashRed || isChomp || (!p.grounded && !hanging && !p.onStairs && p.vy < -360);
    let shiftX;
    if (hanging && Math.abs(p.vx) > 5) shiftX = p.facing * 1.9;
    else if (hanging || fl.lowBreath) shiftX = 0;
    else if (fl.teetering) shiftX = fl.teeterDir * 1.9;
    else if (p.idleLookT > 0) shiftX = p.idleLook * 2.0;
    else shiftX = p.facing * 1.9;
    let shiftY = 0;
    if (hanging || fl.lowBreath) shiftY = -2.0; else if (fl.teetering) shiftY = 1.9; else if (p.vy > 80) shiftY = 1.3; else if (p.vy < -220) shiftY = -1.1;
    const puff = fl.lowBreath ? 1.3 + 0.12 * Math.abs(Math.sin(t * 11)) : 1;
    const blink = p.blink < 0 && !flashRed && !dying && !showHappy;
    const eyeSet = dying ? 'dizzy' : (showHappy ? 'happy' : (blink ? 'closed' : 'open'));
    part('cheek_L', ...at('cheek_L'), puff); part('cheek_R', ...at('cheek_R'), puff);
    for (const s of ['L', 'R']) {
      const e = at(`eye_${s}_${eyeSet}`);
      const k = eyeSet === 'open' ? 1 : 0;
      part(`eye_${s}_${eyeSet}`, e[0] + shiftX * 0.4 * k, e[1] + shiftY * 0.3 * k);
      if (eyeSet === 'open') { const hlp = at(`eye_highlight_${s}`); part(`eye_highlight_${s}`, hlp[0] + shiftX * 0.55, hlp[1] + shiftY * 0.4); }
    }
    const mouth = showO ? 'mouth_surprised' : ((showHappy || isChomp) ? 'mouth_laugh' : 'mouth_smile');
    part(mouth, ...at(mouth));

    // glowing lantern orb: follows the antenna sway, soft pulsing halo
    const orb = at('orb'), dxo = orb[0] - ant[0], dyo = orb[1] - ant[1], cs = Math.cos(p.sprout), sn = Math.sin(p.sprout);
    const ox = ant[0] + dxo * cs - dyo * sn, oy = ant[1] + dxo * sn + dyo * cs;
    ctx.save();
    ctx.globalAlpha *= 0.6 + 0.4 * Math.sin(t * 2.4);
    part('orb_glow', ox, oy, 1 + 0.06 * Math.sin(t * 2.4));
    ctx.restore();
    part('orb', ox, oy);
  },

  /* ================= 3D ================= */
  lantern3dReady() { return this.character === 'lantern' && !!this.lantern3d; },

  makeLanternActor() {
    const root = new THREE.Group(), inner = new THREE.Group();
    root.add(inner);
    const obj = this.lantern3d.clone(true);
    const mats = new Map();
    obj.traverse((o) => {
      if (typeof o.userData.visible === 'boolean') o.visible = o.userData.visible;
      if (o.isMesh) {
        const src = o.material;
        if (!mats.has(src)) mats.set(src, src.clone());
        o.material = mats.get(src);
      }
    });
    const P = {}; obj.traverse((o) => { if (o.name) P[o.name] = o; });
    // the file stores the limb colour (#7A88EC) as a linear factor, which renders too pale: reinterpret it as sRGB
    P.foot_L.material.color.setRGB(0.48, 0.53, 0.93, THREE.SRGBColorSpace);
    P.antenna.attach(P.orb); P.antenna.attach(P.orb_glow);
    inner.add(obj);
    const base = {}; for (const k of Object.keys(P)) base[k] = P[k].position.clone();
    const glow = P.orb_glow.material;
    const tintMats = [P.body.material, P.foot_L.material, P.eye_L_open.material, P.cheek_L.material].filter((m, i, a) => a.indexOf(m) === i);
    tintMats.forEach((m) => { m.userData.baseColor = m.color.clone(); });
    const alphaMats = [...mats.values()].filter((m) => m !== glow);
    const sh = new THREE.Mesh(
      FX3.geo('shadowplane', () => { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; }),
      new THREE.MeshBasicMaterial({ map: FX3.blobShadowTex(), transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    sh.renderOrder = 2;
    root.userData = {
      lantern: true, P, base, w: 28, h: 34, inner, bodyMat: P.body.material, mats: alphaMats, glow, tintMats, shadow: sh, oy: 0,
      belly: { material: { opacity: 1, transparent: false } }, hands: [P.hand_L, P.hand_R], feet: [P.foot_L, P.foot_R], eyeSides: [],
    };
    return root;
  },

  tintLantern(a, kind) {
    this._tintC = this._tintC || new THREE.Color();
    const c = kind === 'hurt' ? [1, 0.45, 0.45] : (kind === 'good' ? [1, 1, 0.62] : [1, 1, 1]);
    for (const m of a.userData.tintMats) m.color.copy(m.userData.baseColor).multiply(this._tintC.setRGB(c[0], c[1], c[2]));
  },

  animateLantern(a, st) {
    const u = a.userData, P = u.P, B = u.base, t = this.gameTime;
    const m = st.moving || 0, cyc = st.cycle || 0, w = 28, h = 34;
    u.inner.rotation.y += Math.sin(cyc * 0.5) * 0.16 * m;
    u.inner.rotation.z += Math.sin(cyc) * 0.06 * m;
    u.inner.rotation.x = (st.air ? clamp(-st.vy / 1400, -0.18, 0.22) : 0) + Math.abs(Math.sin(cyc)) * 0.05 * m;
    // feet
    let fL, fR;
    if (st.feet) { fL = st.feet[0]; fR = st.feet[1]; }
    else if (st.air) { const fl = Math.sin(t * 16) * 0.8; fL = [-5.5, 5.8 + fl]; fR = [5.5, 4.6 - fl]; }
    else if (m > 0) {
      fL = [-5.6 + Math.sin(cyc) * 4.2, 3.0 + Math.max(0, Math.cos(cyc)) * 3.4];
      fR = [5.6 - Math.sin(cyc) * 4.2, 3.0 + Math.max(0, -Math.cos(cyc)) * 3.4];
    } else { fL = [-5.6, 3.0]; fR = [5.6, 3.0]; }
    P.foot_L.position.set(fL[0], fL[1], B.foot_L.z); P.foot_R.position.set(fR[0], fR[1], B.foot_R.z);
    // hands
    for (let k = 0; k < 2; k++) {
      const sd = k === 0 ? -1 : 1, hd = k === 0 ? P.hand_L : P.hand_R;
      let pos;
      if (st.hands) pos = st.hands[k];
      else if (st.air) { const up = st.vy > 0; pos = [sd * 16.2, 17 + (up ? 5 : 1) + Math.sin(t * 22 + k * 2) * (up ? 0.6 : 1.4)]; }
      else if (m > 0) pos = [sd * 16.2, 17 + Math.sin(cyc + (k ? 0 : Math.PI)) * 2.6];
      else pos = [sd * 16.2, 17 + Math.sin(t * 3.4 + k * 1.4) * 0.7];
      hd.visible = true;
      hd.position.set(pos[0], pos[1], st.hands ? 5 : B.hand_L.z);
    }
    // eyes / mouth sets
    const set = st.dizzy ? 'dizzy' : (st.happy ? 'happy' : (st.blink ? 'closed' : 'open'));
    for (const s of ['L', 'R']) {
      for (const n of ['open', 'closed', 'happy', 'dizzy']) P[`eye_${s}_${n}`].visible = n === set;
      const eye = P[`eye_${s}_${set}`], bp = B[`eye_${s}_${set}`], k = set === 'open' ? 1 : 0;
      eye.position.set(bp.x + (st.lookX || 0) * 1.3 * k, bp.y + (st.lookY || 0) * 0.8 * k, bp.z);
      const hi = P[`eye_highlight_${s}`]; hi.visible = set === 'open';
      hi.position.set(B[`eye_highlight_${s}`].x + (st.lookX || 0) * 1.7, B[`eye_highlight_${s}`].y + (st.lookY || 0) * 1.1, B[`eye_highlight_${s}`].z);
    }
    const mouth = st.mouthOpen ? 'surprised' : (st.happy ? 'laugh' : 'smile');
    for (const n of ['smile', 'surprised', 'laugh']) P[`mouth_${n}`].visible = n === mouth;
    // lantern: antenna sway + pulsing glow
    P.antenna.rotation.z = -(st.sprout || 0);
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
    u.glow.opacity = (0.45 + 0.4 * pulse) * (this.p.alpha === undefined ? 1 : this.p.alpha);
    P.orb_glow.scale.setScalar(1 + 0.08 * pulse);
    if (P.orb.material.emissiveIntensity !== undefined) P.orb.material.emissiveIntensity = 0.85 + 0.45 * pulse;
  },
};
