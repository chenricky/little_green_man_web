import * as THREE from 'three';
import { Game } from './game.js';
import { W, SEASONS, WC, TREE_COLORS, clamp, easeOutCubic, easeInCubic, SKY_THEMES, easeOutBack, rand, H, FLOWER_COLORS } from './level.js';
import { FX3 } from './render3d_fx.js';
import { BOSS } from './boss.js';
import { GFX } from './gfx.js';

/* Little Green Man (Web) — true 3D renderer (Three.js). Gameplay stays 2D (x,y); the scene adds depth (z).
   World units: x 0..960, y 0..540 (Y-up, same as the 2D game). Characters walk on the z=0 plane.
   A transparent 2D canvas on top still draws particles / weather / badges through an affine map of the z=0 plane. */

export const D3 = {
  depth: 160,          // platform depth (z from -80 .. +80)
  fov: 26,             // narrow lens: spheres (stones) near the screen edges are barely stretched
  portraitViewW: 560,  // world units visible across a portrait phone screen (slightly zoomed in)
  portraitCenterY: 320,
  battleViewW: 560,        // boss arena: world units visible across the screen when the fighters are close (landscape)
  battleViewWPortrait: 420, // ...and on a portrait phone
};

export const col = (c, a) => new THREE.Color(Array.isArray(c) ? `rgb(${c[0]},${c[1]},${c[2]})` : c);

export const render3dMethods = {

  /* ---------------- Setup ---------------- */
  init3D(glCanvas, pxW, pxH, portrait) {
    const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    // Desktop renders through a post chain (MSAA render target), so the canvas itself needs no antialiasing.
    const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: coarse, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(1);
    renderer.setSize(pxW, pxH, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;        // terrain is static: only re-render shadows when the level changes
    renderer.shadowMap.needsUpdate = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Phones skip the post chain: plain linear output keeps colours clear (ACES would grey them out)
    renderer.toneMapping = THREE.NoToneMapping;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(D3.fov, pxW / pxH, 10, 4000);

    const hemi = new THREE.HemisphereLight(0xeaf4ff, 0xd9c2a2, 1.0);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0d8, 1.4);
    sun.position.set(W / 2 - 440, 470, 420);   // low golden-hour sun: long soft shadows
    sun.target.position.set(W / 2, 80, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(...(window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? [1024, 1024] : [2048, 2048]));
    const sc = sun.shadow.camera;
    sc.left = -780; sc.right = 780; sc.top = 470; sc.bottom = -230; sc.near = 50; sc.far = 1700;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 1.2;
    scene.add(sun, sun.target);

    this.t3 = {
      renderer, scene, camera, sun, hemi, portrait: !!portrait,
      worlds: new Map(),          // world -> group
      actors: new Map(),          // entity -> blob
      scenery: new THREE.Group(),
      sceneryKey: null,
      skyTex: null, skyKey: null,
      camX: W / 2,
      yaw: 0,
      lava: [],
      usePost: !coarse,
      post: null,
    };
    // Sky gradient lives in one persistent canvas texture so floor changes can cross-fade smoothly.
    const skyCv = document.createElement('canvas'); skyCv.width = 4; skyCv.height = 256;
    this.t3.skyCv = skyCv;
    this.t3.skyTex = new THREE.CanvasTexture(skyCv);
    this.t3.skyTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = this.t3.skyTex;
    if (!coarse) this.t3.post = FX3.createPost(renderer, pxW, pxH);
    scene.add(this.t3.scenery);
    this.t3.actorRoot = new THREE.Group();
    scene.add(this.t3.actorRoot);
    this.t3.fxRoot = new THREE.Group();
    scene.add(this.t3.fxRoot);
  },

  resize3D(pxW, pxH, portrait) {
    const T = this.t3;
    if (!T) return;
    T.portrait = !!portrait;
    T.renderer.setSize(pxW, pxH, false);
    T.camera.aspect = pxW / pxH;
    T.camera.updateProjectionMatrix();
    if (T.post) T.post.resize(pxW, pxH);
  },

  /* ---------------- Level geometry ---------------- */
  box(group, x0, x1, y0, y1, material, z0 = -D3.depth / 2, z1 = D3.depth / 2, shadow = true) {
    const bw = x1 - x0, bh = y1 - y0, bd = z1 - z0;
    if (group._batch) {
      // Static terrain: rounded edges, merged into a handful of meshes (far fewer draw calls)
      let rad = Math.min(3.5, bw / 3, bh / 3, bd / 3);
      if (rad < 0.6) rad = 0;
      group._batch.add(FX3.roundedBox(bw, bh, bd, rad), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, material, shadow);
      return null;
    }
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.castShadow = shadow; m.receiveShadow = true;
    group.add(m);
    return m;
  },

  build3DWorld(world) {
    const L = world.layout;
    const g = new THREE.Group();
    g._batch = new FX3.Batch();
    const sc = SEASONS[L.isOceanFloor ? 'summer' : L.season];
    const oc = L.isOceanFloor;
    const top = new THREE.MeshStandardMaterial({ color: oc ? col('rgb(240,194,88)') : col(sc.turfMid), roughness: 0.9 });
    const topLight = new THREE.MeshStandardMaterial({ color: oc ? col('rgb(252,214,118)') : col(sc.turfTop), roughness: 0.85 });
    const soil = new THREE.MeshStandardMaterial({ color: oc ? col('rgb(208,152,58)') : col('rgb(132,88,86)'), roughness: 0.95 });
    const soilDark = new THREE.MeshStandardMaterial({ color: col('rgb(84,52,28)'), roughness: 1 });
    const soilStrata = [0.86, 0.72, 0.58].map((f) => new THREE.MeshStandardMaterial({ color: soil.color.clone().multiplyScalar(f), roughness: 1 }));
    const plank = new THREE.MeshStandardMaterial({ color: col('rgb(150,102,56)'), roughness: 0.8 });

    const EXT = 700;
    // Ground
    for (const seg of L.groundSegments) {
      let x0 = seg.x, x1 = seg.x + seg.width;
      if (x0 <= 0.5) x0 = -EXT;
      if (x1 >= W - 0.5) x1 = W + EXT;
      // Layered earth strata far below the floor: tall portrait screens show a lot of ground under the play field
      this.box(g, x0, x1, -1100, -420, soilStrata[2]);
      this.box(g, x0, x1, -420, -240, soilStrata[1]);
      this.box(g, x0, x1, -240, -90, soilStrata[0]);
      this.box(g, x0, x1, -90, WC.groundY - 9, soil);
      this.box(g, x0, x1, WC.groundY - 9, WC.groundY, top);
      // lighter grass lip toward the camera
      this.box(g, x0, x1, WC.groundY - 9, WC.groundY + 0.5, topLight, D3.depth / 2 - 18, D3.depth / 2);
    }

    // Pits: liner + hot/cold liquid
    for (const pit of L.pits) {
      this.box(g, pit.x, pit.x + pit.width, -1100, 6, soilDark, -D3.depth / 2, D3.depth / 2, false);
      // back + front-hidden walls of the chasm so it reads as a hole
      const isWater = pit.kind === 'water';
      const mat = isWater
        ? new THREE.MeshStandardMaterial({ color: col('rgb(31,173,240)'), transparent: true, opacity: 0.86, roughness: 0.15, metalness: 0.1 })
        : new THREE.MeshStandardMaterial({ color: col('rgb(255,112,20)'), emissive: col('rgb(255,90,10)'), emissiveIntensity: 1.1, roughness: 0.6 });
      const surf = new THREE.Mesh(new THREE.BoxGeometry(pit.width - 1, 6, D3.depth - 2), mat);
      surf.position.set(pit.x + pit.width / 2, 46, 0);
      g.add(surf);
      pit._mesh3 = surf;
      if (!isWater) {
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(pit.width * 1.9, 120),
          new THREE.MeshBasicMaterial({ map: FX3.glowTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.55 }));
        glow.position.set(pit.x + pit.width / 2, 70, 50);
        glow.renderOrder = 6;
        g.add(glow);
        pit._light3 = glow;
      }
    }

    // Hazard jets (animated each frame)
    world.hazards.forEach((hz) => {
      const pit = hz.pit, isWater = pit.kind === 'water';
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 20, 1, true),
        new THREE.MeshStandardMaterial({
          color: isWater ? col('rgb(26,163,245)') : col('rgb(255,150,30)'),
          emissive: isWater ? col('rgb(10,70,140)') : col('rgb(255,90,10)'), emissiveIntensity: isWater ? 0.3 : 1.2,
          transparent: true, opacity: 0.72, side: THREE.DoubleSide,
        })
      );
      m.visible = false;
      g.add(m);
      hz._jet3 = m;
    });

    // Rising pillars (animated each frame)
    for (const q of world.pillars || []) {
      const stoneM = FX3.mat('pillarStone', () => new THREE.MeshStandardMaterial({ color: col('rgb(168,178,200)'), roughness: 0.65 }));
      const capM = FX3.mat('pillarCap', () => new THREE.MeshStandardMaterial({ color: col('rgb(242,196,64)'), roughness: 0.5, emissive: col('rgb(90,60,0)'), emissiveIntensity: 0.35 }));
      const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stoneM);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), capM);
      const warn = new THREE.Mesh((() => { const gg = new THREE.PlaneGeometry(1, 1); gg.rotateX(-Math.PI / 2); return gg; })(),
        new THREE.MeshBasicMaterial({ map: FX3.glowTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }));
      body.visible = cap.visible = false;
      warn.position.set(q.x + q.width / 2, WC.groundY + 0.8, 0);
      warn.scale.set(q.width * 2.4, 1, 110);
      warn.renderOrder = 4;
      g.add(body, cap, warn);
      q._m3 = { body, cap, warn };
    }

    // Grove trees (the choppable ones animate each frame; the background forest is static)
    if (L.isGrove) {
      const mkTree = (t, z, sc, dim) => {
        const grp = new THREE.Group();
        const trunkM = FX3.mat('treeTrunk', () => new THREE.MeshStandardMaterial({ color: col('rgb(140,98,60)'), roughness: 0.85 }));
        const crownM = FX3.mat('treeCrown' + t.color, () => new THREE.MeshStandardMaterial({ color: col(TREE_COLORS[t.color]), roughness: 0.7, flatShading: true }));
        const trunk = new THREE.Mesh(FX3.geo('treeTrunk', () => { const cg = new THREE.CylinderGeometry(0.85, 1, 1, 10); cg.translate(0, 0.5, 0); return cg; }), trunkM);
        trunk.scale.set(t.w / 2, t.h, t.w / 2);
        const crown = new THREE.Group();
        const puff = FX3.geo('treePuff', () => new THREE.IcosahedronGeometry(1, 1));
        const cr = t.crown;
        for (const [px, py, pr, pz] of [[0, t.h + cr * 0.18, cr * 0.52, 0], [-cr * 0.34, t.h - cr * 0.08, cr * 0.4, 4], [cr * 0.34, t.h - cr * 0.08, cr * 0.4, -4]]) {
          const m = new THREE.Mesh(puff, crownM); m.position.set(px, py, pz); m.scale.set(pr, pr * 0.92, pr); crown.add(m);
        }
        const stump = new THREE.Mesh(trunk.geometry, trunkM); stump.scale.set(t.w / 2, 11, t.w / 2); stump.visible = false;
        grp.add(trunk, crown, stump);
        grp.position.set(t.x, WC.groundY, z);
        grp.scale.setScalar(sc);
        grp.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
        g.add(grp);
        return { grp, trunk, crown, stump };
      };
      for (const d of L.decorTrees || []) mkTree({ x: d.x, color: d.color, w: 14, h: d.h * 0.5, crown: d.h * 0.52 }, -50 - d.depth * 90, d.s, true);
      for (const t of world.trees || []) t._m3 = mkTree(t, 0, 1, false);
    }

    // Stones
    for (const s of L.stones) {
      // original low-poly rock (faceted dodecahedron), own geometry per stone so a floor change can never dispose it
      const m = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1, 0),
        new THREE.MeshStandardMaterial({ color: L.isOceanFloor ? col('rgb(88,128,182)') : col('rgb(120,134,160)'), roughness: 0.55, flatShading: true })
      );
      m.scale.set(s.width / 2, s.height / 2 + 2, s.width * 0.55);
      m.position.set(s.x + s.width / 2, s.y + s.height / 2 - 2, 0);
      // No long hard cast shadow (it read as a flattened second stone); a soft round contact shadow instead
      m.castShadow = false; m.receiveShadow = true;
      g.add(m);
      const sd = new THREE.Mesh(
        FX3.geo('shadowplane', () => { const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2); return pg; }),
        new THREE.MeshBasicMaterial({ map: FX3.blobShadowTex(), transparent: true, depthWrite: false, fog: false, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      );
      sd.position.set(s.x + s.width / 2 + 1, s.y + 0.7, 0);
      sd.scale.set(s.width * 1.55, 1, s.width * 1.1);
      sd.renderOrder = 2;
      g.add(sd);
    }

    // Second floor (with stair shaft cut out), ceiling beam, ladder and goal flag - none of it exists in the boss arena
    if (!L.isArena) {
    const sf = L.secondFloor, st = L.stairs;
    const fl = (x0, x1) => {
      if (x1 - x0 < 1) return;
      this.box(g, x0, x1, sf.bottomY, sf.bottomY + sf.height - 9, soil);
      this.box(g, x0, x1, sf.bottomY + sf.height - 9, sf.bottomY + sf.height, top);
      this.box(g, x0, x1, sf.bottomY + sf.height - 9, sf.bottomY + sf.height + 0.5, topLight, D3.depth / 2 - 18, D3.depth / 2);
    };
    let fx0 = sf.x, fx1 = sf.x + sf.width;
    if (fx0 <= 10) fx0 = -EXT;
    if (fx1 >= W - 6) fx1 = W + EXT;
    fl(fx0, Math.min(fx1, st.x));
    if (st.x + st.width < fx1) fl(Math.max(fx0, st.x + st.width), fx1);
    const cb = L.ceilingBeam;
    let cx0 = cb.x, cx1 = cb.x + cb.width;
    if (cx0 <= 0.5) cx0 = -EXT;
    if (cx1 >= W - 0.5) cx1 = W + EXT;
    if (cx1 - cx0 > 1) this.box(g, cx0, cx1, cb.bottomY, cb.bottomY + cb.height, soilDark);

    // Ladder / stairs
    const lad = g;
    const railM = new THREE.MeshStandardMaterial({ color: col('rgb(122,77,38)'), roughness: 0.8 });
    const rungM = new THREE.MeshStandardMaterial({ color: col('rgb(240,186,110)'), roughness: 0.6 });
    const y0 = st.bottomY, y1 = st.topY;
    for (const sx of [st.x + 3, st.x + st.width - 3]) this.box(lad, sx - 2.5, sx + 2.5, y0, y1 + 4, railM, -6, 6);
    for (let y = y0 + 8; y < y1; y += 14) this.box(lad, st.x + 3, st.x + st.width - 3, y - 2.5, y + 2.5, rungM, -3.5, 3.5);
    // dark shaft backing
    this.box(lad, st.x, st.x + st.width, y0, y1, new THREE.MeshStandardMaterial({ color: col('rgb(20,28,46)') }), -D3.depth / 2, -20, false);

    // Goal flag
    const fxp = st.x + st.width / 2, fyp = WC.secondFloorY;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 56, 10), new THREE.MeshStandardMaterial({ color: col('rgb(224,214,196)') }));
    pole.position.set(fxp, fyp + 28, 0); g.add(pole);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 10), new THREE.MeshStandardMaterial({ color: col('rgb(250,204,21)'), emissive: col('rgb(120,90,0)'), emissiveIntensity: 0.5 }));
    knob.position.set(fxp, fyp + 58, 0); g.add(knob);
    const flagGeo = new THREE.PlaneGeometry(30, 14, 10, 1);
    flagGeo.translate(15, 0, 0);
    const flag = new THREE.Mesh(flagGeo, FX3.patchWave(new THREE.MeshStandardMaterial({ color: col('rgb(239,68,68)'), side: THREE.DoubleSide, roughness: 0.7 }), 'flag'));
    flag.position.set(fxp, fyp + 47, 0);
    flag.scale.x = L.isOdd ? -1 : 1;
    g.add(flag);
    world._flag3 = flag;
    }

    // Ocean: tinted water volume, rippling surface, god rays, floor caustics, bubbles and proper fish
    if (L.isOceanFloor) this.buildOcean3D(world, g, EXT);

    g._batch.flush(g);

    // Grass blades (instanced cones)
    if (world.blades.length) {
      const cone = new THREE.ConeGeometry(1.8, 1, 5);
      cone.translate(0, 0.5, 0);
      const inst = new THREE.InstancedMesh(cone, new THREE.MeshStandardMaterial({ color: L.isOceanFloor ? col('rgb(30,190,158)') : col(sc.turfTop), roughness: 0.8 }), world.blades.length);
      inst.castShadow = false;
      world.blades.forEach((b, i) => { b.z3 = ((i * 53) % 150) - 72; });
      g.add(inst);
      world._blades3 = inst;
    }

    // Cosmetic flowers: instanced stems, petals and centres (sway is animated in update3DFlowers)
    if (L.flowers && L.flowers.length) {
      const n = L.flowers.length, pal = FLOWER_COLORS[L.season === 'winter' ? 'winter' : 'warm'];
      const stemG = new THREE.CylinderGeometry(0.7, 0.9, 1, 5); stemG.translate(0, 0.5, 0);
      const headG = new THREE.IcosahedronGeometry(1, 1);
      const stems = new THREE.InstancedMesh(stemG, new THREE.MeshStandardMaterial({ color: col('rgb(78,160,88)'), roughness: 0.8 }), n);
      const heads = new THREE.InstancedMesh(headG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 }), n);
      const ctrs = new THREE.InstancedMesh(headG, new THREE.MeshStandardMaterial({ color: col('rgb(255,208,80)'), roughness: 0.6 }), n);
      L.flowers.forEach((f, i) => { const [r, gg, b] = pal[f.c % pal.length]; heads.setColorAt(i, new THREE.Color(`rgb(${r},${gg},${b})`)); });
      for (const m of [stems, heads, ctrs]) { m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false; g.add(m); }
      world._flowers3 = { stems, heads, ctrs };
    }

    return g;
  },

  update3DFlowers(world, t) {
    const F = world._flowers3, list = world.layout.flowers;
    if (!F || !list) return;
    const o = new THREE.Object3D();
    list.forEach((f, i) => {
      const sway = Math.sin(t * 1.7 + f.phase) * 0.09 + (f.bend || 0) + (this.wind ? this.wind.env * 0.3 : 0), H3 = f.h * 1.4;
      const hx = -Math.sin(sway) * H3, hy = Math.cos(sway) * H3;
      o.position.set(f.x, WC.groundY - 1, f.z); o.rotation.set(0, 0, -sway); o.scale.set(1.3, H3, 1.3); o.updateMatrix(); F.stems.setMatrixAt(i, o.matrix);
      const pr = (2.6 + f.h * 0.1) * 1.7;
      o.position.set(f.x + hx, WC.groundY - 1 + hy, f.z); o.rotation.set(0, 0, 0); o.scale.set(pr, pr * 0.8, pr * 0.8); o.updateMatrix(); F.heads.setMatrixAt(i, o.matrix);
      o.position.set(f.x + hx, WC.groundY - 1 + hy, f.z + pr * 0.6); o.scale.setScalar(pr * 0.5); o.updateMatrix(); F.ctrs.setMatrixAt(i, o.matrix);
    });
    F.stems.instanceMatrix.needsUpdate = F.heads.instanceMatrix.needsUpdate = F.ctrs.instanceMatrix.needsUpdate = true;
  },

  /** Butterflies: up to 6 pooled meshes (two flapping wing planes + body), shown only for the current floor. */
  update3DButterflies(t) {
    const T = this.t3;
    if (!T.bfGroup) {
      T.bfGroup = new THREE.Group(); T.scene.add(T.bfGroup);
      T.bfMeshes = [];
      const wingGeo = FX3.geo('bf-wing', () => { const g = new THREE.CircleGeometry(1, 10); g.translate(1, 0, 0); g.scale(1, 1.15, 1); return g; });
      for (let i = 0; i < 6; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false });
        const grp = new THREE.Group(), l = new THREE.Mesh(wingGeo, mat), r = new THREE.Mesh(wingGeo, mat);
        l.rotation.y = Math.PI; grp.add(l, r); grp.userData = { l, r, mat }; T.bfGroup.add(grp); T.bfMeshes.push(grp);
      }
    }
    const list = this.butterflies || [], tr = this.transition;
    T.bfMeshes.forEach((g, i) => {
      const b = list[i];
      g.visible = !!b && !tr;
      if (!g.visible) return;
      const flap = b.perch >= 0 ? 0.35 + 0.25 * Math.sin(t * 2.5 + b.ph) : Math.abs(Math.sin(t * 16 + b.ph));
      g.userData.mat.color.setRGB(b.col[0] / 255, b.col[1] / 255, b.col[2] / 255);
      g.position.set(b.x, b.y, b.z);
      g.rotation.set(0.5, 0, b.vx < -4 ? 0.25 : b.vx > 4 ? -0.25 : 0);
      const a = 0.25 + flap * 1.1;
      g.userData.r.rotation.y = a; g.userData.l.rotation.y = Math.PI - a;
      g.userData.l.scale.setScalar(7); g.userData.r.scale.setScalar(7);
    });
  },

  update3DBlades(world) {
    const inst = world._blades3;
    if (!inst) return;
    const o = new THREE.Object3D();
    world.blades.forEach((b, i) => {
      o.position.set(b.x, WC.groundY - 1, b.z3);
      o.rotation.set(0, 0, -b.angle);
      o.scale.set(1, b.h * 1.2, 1);
      o.updateMatrix();
      inst.setMatrixAt(i, o.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
  },


  /* ---------------- Ocean floor ---------------- */
  oceanTextures() {
    if (this._oceanTex) return this._oceanTex;
    const grad = (stops, w = 4, h = 256) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); const gr = x.createLinearGradient(0, 0, 0, h);
      stops.forEach(([p, col]) => gr.addColorStop(p, col));
      x.fillStyle = gr; x.fillRect(0, 0, w, h);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    // caustics: sum of crossing sine ridges -> bright net pattern, tileable
    const cs = 256, cc = document.createElement('canvas'); cc.width = cc.height = cs;
    const cx = cc.getContext('2d'), img = cx.createImageData(cs, cs);
    const TAU = Math.PI * 2;
    for (let y = 0; y < cs; y++) for (let x = 0; x < cs; x++) {
      const u = x / cs * TAU, v = y / cs * TAU;
      let a = Math.sin(u * 2 + Math.sin(v * 3) * 1.3) + Math.sin(v * 2 + Math.sin(u * 3 + 1) * 1.3) + Math.sin((u + v) * 2 + Math.sin(u - v) * 1.1);
      a = 1 - Math.abs(a) / 3;               // ridge lines
      a = Math.pow(Math.max(0, a), 5.5);
      const i = (y * cs + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 238; img.data[i + 2] = 168; img.data[i + 3] = Math.min(255, a * 330);
    }
    cx.putImageData(img, 0, 0);
    const caustic = new THREE.CanvasTexture(cc); caustic.wrapS = caustic.wrapT = THREE.RepeatWrapping; caustic.colorSpace = THREE.SRGBColorSpace;
    // soft round sprite for bubbles
    const bc = document.createElement('canvas'); bc.width = bc.height = 32;
    const bx = bc.getContext('2d');
    bx.strokeStyle = 'rgba(255,255,255,0.95)'; bx.lineWidth = 2.4; bx.beginPath(); bx.arc(16, 16, 11, 0, TAU); bx.stroke();
    bx.fillStyle = 'rgba(255,255,255,0.25)'; bx.beginPath(); bx.arc(16, 16, 10, 0, TAU); bx.fill();
    bx.fillStyle = 'rgba(255,255,255,0.9)'; bx.beginPath(); bx.arc(12, 12, 2.6, 0, TAU); bx.fill();
    const bubble = new THREE.CanvasTexture(bc);
    // god-ray: horizontal soft falloff + fade with depth
    const rc = document.createElement('canvas'); rc.width = 64; rc.height = 128;
    const rx = rc.getContext('2d'); const rg = rx.createLinearGradient(0, 0, 0, 128);
    rg.addColorStop(0, 'rgba(255,255,255,0.9)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    rx.fillStyle = rg; rx.fillRect(0, 0, 64, 128);
    rx.globalCompositeOperation = 'destination-in';
    const rh = rx.createLinearGradient(0, 0, 64, 0);
    rh.addColorStop(0, 'rgba(0,0,0,0)'); rh.addColorStop(0.5, 'rgba(0,0,0,1)'); rh.addColorStop(1, 'rgba(0,0,0,0)');
    rx.fillStyle = rh; rx.fillRect(0, 0, 64, 128);
    const ray = new THREE.CanvasTexture(rc);
    this._oceanTex = {
      back: grad([[0, 'rgba(64,205,240,0.50)'], [0.5, 'rgba(24,140,215,0.66)'], [1, 'rgba(8,80,160,0.58)']]),
      veil: grad([[0, 'rgba(70,210,245,0.14)'], [0.5, 'rgba(30,150,225,0.24)'], [1, 'rgba(10,92,163,0.18)']]),
      caustic, bubble, ray,
    };
    return this._oceanTex;
  },

  buildOcean3D(world, g, EXT) {
    const TX = this.oceanTextures();
    const y0 = WC.groundY, y1 = WC.oceanWaterY, hgt = y1 - y0, xw = W + 2 * EXT, Dp = D3.depth;
    const O = world._ocean3 = {};

    // Back wall (tints scenery seen through the water) + front veil (tints characters standing in it)
    const wallMat = (tex, order) => new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(xw, hgt + 260), wallMat(TX.back));
    back.position.set(W / 2, y0 + (hgt + 260) / 2 - 130 + 130 - 130, -Dp / 2 - 4);
    back.position.y = y0 + hgt / 2 - 10 + 0;
    back.scale.y = 1;
    back.geometry = new THREE.PlaneGeometry(xw, hgt + 8);
    back.position.y = y0 + hgt / 2 + 4;
    back.renderOrder = 1;
    g.add(back);
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(xw, hgt), wallMat(TX.veil));
    veil.position.set(W / 2, y0 + hgt / 2, Dp / 2 + 2);
    veil.renderOrder = 8;
    g.add(veil);
    // Side-view volume sides so the water reads as a body, not a sheet
    const sideM = new THREE.MeshBasicMaterial({ color: col('rgb(20,120,210)'), transparent: true, opacity: 0.10, depthWrite: false, fog: false });
    const vol = new THREE.Mesh(new THREE.BoxGeometry(xw, hgt, Dp), sideM);
    vol.position.set(W / 2, y0 + hgt / 2, 0);
    vol.renderOrder = 2;
    g.add(vol);

    // Rippling surface
    const segX = 220, segZ = 10;
    const sg = new THREE.PlaneGeometry(xw, Dp, segX, segZ);
    sg.rotateX(-Math.PI / 2);
    const sm = FX3.patchWave(new THREE.MeshPhysicalMaterial({ color: col('rgb(110,220,250)'), transparent: true, opacity: 0.34, roughness: 0.08, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide, depthWrite: false }), 'surf');
    const surf = new THREE.Mesh(sg, sm);
    surf.position.set(W / 2, y1, 0);
    surf.renderOrder = 9;
    O.surf = surf;
    g.add(surf);
    // bright foam line along the front edge of the surface
    const foam = new THREE.Mesh(new THREE.PlaneGeometry(xw, 2.6, segX, 1), FX3.patchWave(new THREE.MeshBasicMaterial({ color: 0xf2fdff, transparent: true, opacity: 0.95, depthWrite: false, fog: false }), 'foam'));
    foam.position.set(W / 2, y1, Dp / 2 - 0.5);
    foam.renderOrder = 10;
    O.foam = foam;
    g.add(foam);

    // God rays
    O.rays = [];
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(46 + (i % 3) * 18, hgt * 1.02), new THREE.MeshBasicMaterial({ map: TX.ray, color: 0xd8f8ff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      m.position.set(60 + i * 150, y0 + hgt / 2, -30 + (i % 3) * 18);
      m.rotation.z = 0.28;
      m.renderOrder = 3;
      g.add(m);
      O.rays.push(m);
    }

    // Caustics on the sea floor (two layers drifting in opposite directions)
    O.caus = [];
    for (let i = 0; i < 2; i++) {
      const tex = TX.caustic.clone(); tex.needsUpdate = true; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(xw / 220, Dp / 220);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(xw, Dp), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.17 - i * 0.06, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(W / 2, y0 + 0.5 + i * 0.2, 0);
      m.renderOrder = 4;
      g.add(m);
      O.caus.push(m);
    }

    // Bubbles
    const N = 70, pos = new Float32Array(N * 3);
    O.bub = { N, seed: [], mesh: null };
    for (let i = 0; i < N; i++) {
      O.bub.seed.push({ x: Math.random() * W, ph: Math.random() * 40, sp: 14 + Math.random() * 26, sw: Math.random() * 6.28, z: (Math.random() - 0.5) * 120 });
    }
    const bgeo = new THREE.BufferGeometry();
    bgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const bm = new THREE.Points(bgeo, new THREE.PointsMaterial({ map: TX.bubble, size: 7, sizeAttenuation: false, transparent: true, depthWrite: false, opacity: 0.8, fog: false }));
    bm.frustumCulled = false; bm.renderOrder = 7;
    O.bub.mesh = bm; g.add(bm);

    // Fish: body + tail + dorsal fin + eye
    O.fish = world.fish.map((f, i) => {
      const base = f.tint.replace(/rgba\((\d+),(\d+),(\d+),[^)]+\)/, 'rgb($1,$2,$3)');
      const fg = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: col(base), roughness: 0.35, emissive: col(base), emissiveIntensity: 0.35 });
      const body = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), mat); body.scale.set(9, 4.8, 3.2);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 3), mat); tail.rotation.z = Math.PI / 2; tail.scale.set(5.2, 8, 0.8); tail.position.x = -10;
      const tailPivot = new THREE.Group(); tailPivot.position.x = -6; tailPivot.add(tail); tail.position.x = -4.6;
      const fin = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 3), mat); fin.scale.set(4.5, 4, 0.6); fin.position.set(-1, 4.6, 0);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); eye.scale.setScalar(1.35); eye.position.set(5.2, 1.3, 2.4);
      const pup = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0x10182c })); pup.scale.setScalar(0.65); pup.position.set(5.9, 1.3, 3.1);
      fg.add(body, tailPivot, fin, eye, pup);
      fg.scale.setScalar(f.scale);
      fg.userData = { tailPivot, z: ((i * 37) % 100) - 50 };
      g.add(fg);
      return fg;
    });
  },

  update3DOcean(w, t) {
    const O = w._ocean3, baseY = WC.oceanWaterY;
    // surface + foam are displaced on the GPU (see FX3.patchWave); only splash offsets are uploaded as a uniform
    // rays sway + pulse
    O.rays.forEach((m, i) => {
      m.material.opacity = 0.12 + 0.1 * (0.5 + 0.5 * Math.sin(t * 0.9 + i * 1.7));
      m.position.x = 60 + i * 150 + Math.sin(t * 0.35 + i) * 26;
      m.rotation.z = 0.28 + Math.sin(t * 0.4 + i * 2.1) * 0.05;
    });
    // caustics drift
    O.caus[0].material.map.offset.set(t * 0.012, t * 0.007);
    O.caus[1].material.map.offset.set(-t * 0.009, t * 0.011 + 0.4);
    // bubbles
    const bp = O.bub.mesh.geometry.attributes.position, span = baseY - WC.groundY;
    O.bub.seed.forEach((b, i) => {
      const life = ((t * b.sp + b.ph * 8) % span);
      bp.setXYZ(i, b.x + Math.sin(t * 1.6 + b.sw) * 4, WC.groundY + 4 + life, b.z);
    });
    bp.needsUpdate = true;
    // fish
    w.fish.forEach((fi, i) => {
      const fg = O.fish[i];
      fg.position.set(fi.x, fi.baseY + Math.sin(t * 2.2 + fi.phase) * 4.5, fg.userData.z);
      fg.rotation.y = fi.dir < 0 ? Math.PI : 0;
      fg.rotation.z = Math.sin(t * 2.2 + fi.phase) * 0.08;
      fg.userData.tailPivot.rotation.y = Math.sin(t * 10.5 + fi.phase) * 0.55;
    });
  },

  /* ---------------- Sky / far scenery ---------------- */
  buildSceneryFor(theme) {
    const T = this.t3;
    const grp = new THREE.Group();
    // hills (low poly silhouettes)
    const hill = (color, z, baseY, amp, seed, width, opacity = 0.85) => {
      const pts = [new THREE.Vector2(-width, -200)];
      for (let x = -width; x <= width; x += 40) pts.push(new THREE.Vector2(x, baseY + amp * (0.55 + 0.45 * Math.sin(x * 0.0065 + seed) * Math.cos(x * 0.0021 + seed * 1.7))));
      pts.push(new THREE.Vector2(width, -200));
      const m = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)), new THREE.MeshBasicMaterial({ color: col(color.slice(0, 3)), transparent: true, opacity, fog: false }));
      m.position.set(W / 2, 0, z);
      grp.add(m);
    };
    const mixc = (a, b, k) => a.slice(0, 3).map((v, i) => Math.round(v + (b[i] - v) * k));
    // far-away hazy range, then mid hills, then a darker treeline-ish ridge
    hill(mixc(theme.hillFar, theme.bottom, 0.62), -520, 150, 230, 7.7, 1800, theme.stars ? 0.34 : 0.30);
    hill(theme.hillFar, -420, 120, 210, 1.3, 1500);
    hill(mixc(theme.hillNear, theme.hillFar, 0.5), -330, 85, 90, 2.9, 1400, 0.6);
    hill(theme.hillNear, -240, 70, 120, 4.1, 1300);
    // atmospheric haze bands (vertical gradient in the horizon colour)
    const hazeTex = FX3.geo('tex-haze', () => {
      const c = document.createElement('canvas'); c.width = 4; c.height = 128;
      const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
      const tx = new THREE.CanvasTexture(c); return tx;
    });
    [[-380, 200, 260, 0.30], [-210, 120, 170, 0.18]].forEach(([z, y, h, a]) => {
      const m = new THREE.Mesh(FX3.geo('haze-plane', () => new THREE.PlaneGeometry(3200, 1)), new THREE.MeshBasicMaterial({ map: hazeTex, color: col(theme.bottom), transparent: true, opacity: a, fog: false, depthWrite: false }));
      m.scale.y = h; m.position.set(W / 2, y, z); m.renderOrder = -1;
      grp.add(m);
    });
    // sun / moon
    const sunM = new THREE.Mesh(new THREE.SphereGeometry(36, 24, 16), new THREE.MeshBasicMaterial({ color: col(theme.sun), fog: false }));
    sunM.position.set(W * 0.82, 430, -520);
    grp.add(sunM);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(70, 24, 16), new THREE.MeshBasicMaterial({ color: col(theme.sun), transparent: true, opacity: 0.18, fog: false, depthWrite: false }));
    halo.position.copy(sunM.position);
    grp.add(halo);
    // soft light beams fanning out from the sun (additive, breathing)
    const beamTex = FX3.geo('tex-beam', () => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 256;
      const g = c.getContext('2d'), gx = g.createLinearGradient(0, 0, 64, 0);
      gx.addColorStop(0, 'rgba(255,255,255,0)'); gx.addColorStop(0.5, 'rgba(255,255,255,1)'); gx.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gx; g.fillRect(0, 0, 64, 256);
      g.globalCompositeOperation = 'destination-in';
      const gy = g.createLinearGradient(0, 0, 0, 256);
      gy.addColorStop(0, 'rgba(0,0,0,1)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gy; g.fillRect(0, 0, 64, 256);
      return new THREE.CanvasTexture(c);
    });
    const winter = this.world && this.world.layout && this.world.layout.season === 'winter';
    T.beams = [-1.0, -0.78, -0.58, -0.38, -0.18].map((ang, i) => {
      const m = new THREE.Mesh(FX3.geo('beam-plane', () => { const g = new THREE.PlaneGeometry(1, 1); g.translate(0, -0.5, 0); return g; }),
        new THREE.MeshBasicMaterial({ map: beamTex, color: col(theme.sun), transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, fog: false, depthWrite: false }));
      m.scale.set(60 + (i % 3) * 30, 900, 1);
      m.position.copy(sunM.position); m.position.z += 20;
      m.rotation.z = ang + 0.0; m.userData.base = (theme.stars ? 0.05 : 0.09) * (winter ? 0.8 : 1); m.userData.ph = i * 1.7;
      grp.add(m);
      return m;
    });
    // stars
    if (theme.stars) {
      const pos = [];
      this.stars.forEach((s, i) => pos.push((s.x - W / 2) * 2.2 + W / 2, s.y + 20, -560 - (i % 4) * 30));
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      grp.add(new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffffff, size: 7, sizeAttenuation: false, fog: false, map: FX3.starTex(), transparent: true, depthWrite: false, alphaTest: 0.02 })));
    }
    // clouds
    T.clouds = this.clouds.map((c) => {
      const cg = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: c.a * 0.9, fog: false, depthWrite: false });
      [[0, 0, 30], [30, 6, 24], [-30, 4, 22], [14, 14, 20]].forEach(([dx, dy, r]) => {
        const s = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
        s.position.set(dx, dy, 0); s.scale.y = 0.72; cg.add(s);
      });
      cg.scale.setScalar(c.s * 1.1);
      grp.add(cg);
      return cg;
    });
    // soft cloud shadows on the ground
    T.cshadows = [0, 1, 2].map(() => {
      const m = new THREE.Mesh(
        FX3.geo('cshadowplane', () => { const g = new THREE.PlaneGeometry(260, 110); g.rotateX(-Math.PI / 2); return g; }),
        new THREE.MeshBasicMaterial({ map: FX3.cloudShadowTex(), transparent: true, opacity: 0.16, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
      );
      m.position.y = WC.groundY + 0.35; m.renderOrder = 1;
      grp.add(m);
      return m;
    });
    // fireflies / motes
    T.motes = this.motes.map((m) => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(m.r * 0.9, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfffac7, transparent: true, opacity: 0.6, fog: false }));
      s.position.z = -20 + (m.ph * 13) % 40;
      grp.add(s);
      return s;
    });
    return grp;
  },

  /* ---------------- Characters ---------------- */
  makeBlob(opts) {
    const { w, h, top, bot, foot, stroke, eyeScale = 1, sprout = true, petals = false, wings = false, dino = false } = opts;
    const root = new THREE.Group();
    const inner = new THREE.Group();   // lean/rotate here
    root.add(inner);

    // Unit geometries are shared by every character (scaled per use); only the 3 colour materials are per-actor.
    const SPH = FX3.geo('sph24', () => new THREE.SphereGeometry(1, 24, 16));
    const SPH_S = FX3.geo('sph12', () => new THREE.SphereGeometry(1, 12, 9));
    const SPH_XS = FX3.geo('sph8', () => new THREE.SphereGeometry(1, 8, 6));
    const mkStd = (c) => new THREE.MeshStandardMaterial({ color: col(c), roughness: 0.42, metalness: 0.0 });
    const bodyMat = new THREE.MeshPhysicalMaterial({ color: col(top), roughness: 0.42, metalness: 0.0, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    const bellyMat = mkStd(bot), footMat = mkStd(foot);
    const mats = [bodyMat, bellyMat, footMat];
    // softer outline: stroke colour blended toward the body colour
    const outlineMat = FX3.mat('ol|' + stroke + '|' + top, () => new THREE.MeshBasicMaterial({ color: new THREE.Color(stroke).lerp(new THREE.Color(top), 0.38), side: THREE.BackSide }));
    const outline = (mesh, k) => { const o = new THREE.Mesh(mesh.geometry, outlineMat); o.scale.setScalar(k); mesh.add(o); return o; };

    const body = new THREE.Mesh(SPH, bodyMat);
    outline(body, 1.055);
    inner.add(body);
    const belly = new THREE.Mesh(SPH, bellyMat);
    belly.scale.set(0.97, 0.55, 0.97); belly.position.y = -0.38;
    inner.add(belly);

    // eyes (shared materials)
    const eyes = new THREE.Group();
    const eyeW = FX3.mat('eyeW', () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 }));
    const pupM = FX3.mat('pupM', () => new THREE.MeshStandardMaterial({ color: 0x141a2e, roughness: 0.2 }));
    const hlM = FX3.mat('hlM', () => new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const cheekM = FX3.mat('cheekM', () => new THREE.MeshBasicMaterial({ color: 0xff8c9e, transparent: true, opacity: 0.8 }));
    const mouthM = FX3.mat('mouth|' + stroke, () => new THREE.MeshBasicMaterial({ color: new THREE.Color(stroke) }));
    const eyeSides = [];
    for (const sx of [-1, 1]) {
      const e = new THREE.Group();
      const ew = new THREE.Mesh(SPH_S, eyeW);
      const pu = new THREE.Mesh(SPH_S, pupM); pu.scale.setScalar(0.62);
      pu.position.set(sx * -0.04, -0.02, 0.5);
      const hl = new THREE.Mesh(SPH_XS, hlM); hl.scale.setScalar(0.2);
      hl.position.set(pu.position.x - 0.18, 0.2, 1.0);
      e.add(ew, pu, hl);
      e.userData = { pu, hl, pbase: pu.position.clone(), hbase: hl.position.clone() };
      e.position.set(sx * w * 0.21, h * 0.05, w * 0.44);
      e.scale.setScalar(w * 0.145 * eyeScale);
      eyes.add(e);
      eyeSides.push(e);
    }
    inner.add(eyes);
    for (const sx of [-1, 1]) {
      const c = new THREE.Mesh(SPH_XS, cheekM);
      c.scale.set(w * 0.1, w * 0.06, 0.7);
      c.position.set(sx * w * 0.32, -h * 0.1, w * 0.4);
      eyes.add(c);
    }
    const mouth = new THREE.Mesh(FX3.geo('torus', () => new THREE.TorusGeometry(1, 0.26, 6, 12, Math.PI)), mouthM);
    mouth.scale.setScalar(w * 0.085);
    mouth.rotation.z = Math.PI; mouth.position.set(0, -h * 0.05, w * 0.51);
    eyes.add(mouth);
    const mouthO = new THREE.Mesh(SPH_S, mouthM);
    mouthO.scale.set(w * 0.075, w * 0.09, 0.8); mouthO.position.set(0, -h * 0.07, w * 0.5); mouthO.visible = false;
    eyes.add(mouthO);

    // feet
    const feet = [];
    for (const sx of [-1, 1]) {
      const f = new THREE.Mesh(SPH_S, footMat);
      f.scale.setScalar(w * 0.17);
      inner.add(f);
      feet.push(f);
    }
    // sprout
    let sproutG = null;
    if (sprout) {
      sproutG = new THREE.Group();
      const stemM = FX3.mat('stem', () => new THREE.MeshStandardMaterial({ color: col('rgb(40,140,70)') }));
      const leafM = FX3.mat('leaf', () => new THREE.MeshStandardMaterial({ color: col('rgb(110,230,140)'), roughness: 0.5 }));
      const stem = new THREE.Mesh(FX3.geo('stem', () => new THREE.CylinderGeometry(0.9, 1.2, 9, 6)), stemM);
      stem.position.y = 4.5; sproutG.add(stem);
      for (const sx of [-1, 1]) {
        const leaf = new THREE.Mesh(SPH_S, leafM);
        leaf.scale.set(5.8, 2.4, 0.9);
        leaf.position.set(sx * 4.4, 10, 0);
        leaf.rotation.z = sx * -0.55;
        sproutG.add(leaf);
      }
      inner.add(sproutG);
    }
    // petals (flower enemy)
    let petalG = null;
    if (petals) {
      petalG = new THREE.Group();
      const pA = FX3.mat('petalA', () => new THREE.MeshStandardMaterial({ color: col('rgb(255,170,205)'), roughness: 0.5 }));
      const pB = FX3.mat('petalB', () => new THREE.MeshStandardMaterial({ color: col('rgb(255,240,248)'), roughness: 0.5 }));
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const p = new THREE.Mesh(SPH_S, i % 2 ? pA : pB);
        p.scale.set(4.2, 4.2, 2.2);
        p.position.set(Math.cos(a) * 9, Math.sin(a) * 9, 0);
        petalG.add(p);
      }
      inner.add(petalG);
    }
    // wings (pixie)
    const wingL = [];
    if (wings) {
      const wingM = FX3.mat('wing', () => new THREE.MeshStandardMaterial({ color: 0xdff6ff, transparent: true, opacity: 0.75, roughness: 0.2 }));
      for (const sx of [-1, 1]) {
        const wg = new THREE.Mesh(SPH_S, wingM);
        wg.scale.set(w * 0.5, w * 0.28, 0.5);
        wingL.push([wg, sx]);
        inner.add(wg);
      }
    }
    // hands (for hanging / stairs / arm swing) share the body material
    const hands = [];
    for (const sx of [-1, 1]) {
      const hd = new THREE.Mesh(SPH_S, bodyMat);
      hd.scale.setScalar(w * 0.14);
      hd.visible = false;
      inner.add(hd);
      hands.push(hd);
    }
    // dino extras: crayon-hatch texture, back spikes (u.crown) and a swaying tail
    let tailG = null, crownG = null;
    if (dino) {
      const hatch = FX3.geo('tex-crayon', () => {
        const c = document.createElement('canvas'); c.width = c.height = 128;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
        g.lineCap = 'round';
        for (let i = -128; i < 256; i += 7) { g.strokeStyle = 'rgba(40,80,150,0.07)'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 70, 128); g.stroke(); }
        for (let i = -128; i < 256; i += 15) { g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(i + 3, 0); g.lineTo(i + 73, 128); g.stroke(); }
        const tx = new THREE.CanvasTexture(c); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(2, 1.5); return tx;
      });
      bodyMat.map = hatch; bodyMat.needsUpdate = true;
      const spikeM = mkStd('rgb(54,108,170)');
      crownG = new THREE.Group();
      for (const [x, s] of [[-0.3, 0.7], [0, 1], [0.3, 0.7]]) {
        const sp = new THREE.Mesh(FX3.geo('spike', () => new THREE.ConeGeometry(1, 1, 4)), spikeM);
        sp.scale.set(w * 0.2, w * 0.3 * s, w * 0.16); sp.position.set(x * w, w * 0.12 * s, -w * 0.08);
        crownG.add(sp);
      }
      inner.add(crownG);
      tailG = new THREE.Group();
      [[0, 0, 0.2, 1], [0, 0.04, 0.17, 0.75], [0, 0.12, 0.13, 0.5]].forEach(([x, y, r, k], i) => {
        const s = new THREE.Mesh(SPH_S, bodyMat); s.scale.setScalar(w * r); s.position.set(x, w * y + 0, -w * (0.2 + i * 0.2)); tailG.add(s);
        if (i < 2) { const sp = new THREE.Mesh(FX3.geo('spike', () => new THREE.ConeGeometry(1, 1, 4)), spikeM); sp.scale.set(w * 0.07, w * 0.14, w * 0.07); sp.position.set(0, w * (r + 0.02), -w * (0.2 + i * 0.2)); tailG.add(sp); }
      });
      inner.add(tailG);
    }
    root.userData = { tail: tailG, crown: crownG, mouth, mouthO, w, h, inner, body, belly, bodyMat, eyes, eyeSides, feet, sprout: sproutG, petals: petalG, wingL, hands, mats, opts, oy: 0 };

    // Soft contact shadow (replaces real-time character shadows: cheaper and gentler)
    const sh = new THREE.Mesh(
      FX3.geo('shadowplane', () => { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; }),
      new THREE.MeshBasicMaterial({ map: FX3.blobShadowTex(), transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    sh.renderOrder = 2;
    root.userData.shadow = sh;
    this.fitBlob(root, 1, 1);
    return root;
  },

  fitBlob(root, sx, sy) {
    const u = root.userData, w = u.w, h = u.h;
    u.body.scale.set(w / 2 * sx, h / 2 * sy, w * 0.5 * sx);
    u.body.position.y = h / 2 * sy;
    u.belly.scale.set(w / 2 * sx * 0.97, h / 2 * sy * 0.55, w * 0.5 * sx * 0.97);
    u.belly.position.y = h / 2 * sy - h * 0.2 * sy;
    u.eyes.position.y = h / 2 * sy;
    if (u.sprout) u.sprout.position.set(0, h * sy - 3, 0);
    if (u.petals) u.petals.position.set(0, h * sy + 4, 0);
    if (u.crown) u.crown.position.set(0, h * sy - (u.tail ? 3 : 6), 0);
    if (u.tail) u.tail.position.set(0, h * sy * 0.28, 0);
  },

  /** Shared, lively pose: foot steps, swinging arms, airborne tuck/cheer, eye look-at, open mouth, squint. */
  animateBlob(a, st) {
    const u = a.userData, w = u.w, h = u.h, t = this.gameTime;
    const m = st.moving || 0, cyc = st.cycle || 0;
    // body wobble while walking (head sways, body rolls)
    u.inner.rotation.y += Math.sin(cyc * 0.5) * 0.16 * m;
    u.inner.rotation.z += Math.sin(cyc) * 0.06 * m;
    u.inner.rotation.x = (st.air ? clamp(-st.vy / 1400, -0.18, 0.22) : 0) + Math.abs(Math.sin(cyc)) * 0.05 * m;

    // feet
    let fL, fR;
    if (st.feet) { fL = st.feet[0]; fR = st.feet[1]; }
    else if (st.air) {
      const fl = Math.sin(t * 16) * 0.8;
      fL = [-5.5, 5.8 + fl]; fR = [5.5, 4.6 - fl];
    } else if (m > 0) {
      fL = [-6 + Math.sin(cyc) * 4.2, 3.2 + Math.max(0, Math.cos(cyc)) * 3.4];
      fR = [6 - Math.sin(cyc) * 4.2, 3.2 + Math.max(0, -Math.cos(cyc)) * 3.4];
    } else { fL = [-6, 3.2]; fR = [6, 3.2]; }
    const fk = u.w > 40 ? u.w / 28 : 1;   // big characters (the boss) need proportionally bigger steps
    u.feet[0].position.set(fL[0] * fk, fL[1] * fk, 3 * fk); u.feet[1].position.set(fR[0] * fk, fR[1] * fk, 3 * fk);

    // arms
    for (let k = 0; k < 2; k++) {
      const sd = k === 0 ? -1 : 1, hd = u.hands[k];
      let pos;
      if (st.hands) pos = st.hands[k];
      else if (st.air) {
        const up = st.vy > 0;
        pos = [sd * (w * (up ? 0.66 : 0.6)), h * (up ? 0.74 : 0.64) + Math.sin(t * 22 + k * 2) * (up ? 0.6 : 2)];
      } else if (m > 0) {
        pos = [sd * (w * 0.52 + 1.5), h * 0.42 + Math.sin(cyc + (k ? 0 : Math.PI)) * 3.2];
      } else {
        pos = [sd * (w * 0.5 + 1.5), h * 0.4 + Math.sin(t * 3.4 + k * 1.4) * 0.9];
      }
      hd.visible = st.showHands !== false;
      hd.position.set(pos[0], pos[1], st.hands ? 5 : 1.5);
    }

    // eyes look toward a target; squint when happy
    const lx = st.lookX || 0, ly = st.lookY || 0;
    for (const e of u.eyeSides) {
      const d = e.userData;
      if (!d) continue;
      d.pu.position.set(d.pbase.x + lx * 0.3, d.pbase.y + ly * 0.22, d.pbase.z);
      d.hl.position.set(d.hbase.x + lx * 0.2, d.hbase.y + ly * 0.15, d.hbase.z);
      const sq = st.blink ? 0.14 : (st.happy ? 0.5 : (st.angry ? 0.78 : 1));
      e.scale.y = e.scale.x * sq;
    }
    // mouth: smile vs open "o"
    if (u.mouthO) {
      const open = !!st.mouthOpen;
      u.mouthO.visible = open;
      u.mouth.visible = !open;
      if (open) u.mouthO.scale.y = u.w * (0.07 + 0.03 * Math.abs(Math.sin(t * 12)));
    }
  },

  /** The big boss: a 64x76 blob with horns. */
  makeBossBlob() {
    const w = BOSS.w, h = BOSS.h;
    const a = this.makeBlob({ w, h, top: 'rgb(176,60,150)', bot: 'rgb(96,24,100)', foot: 'rgb(80,18,84)', stroke: 'rgb(40,8,52)', sprout: false, eyeScale: 1.15 });
    const crown = new THREE.Group();
    const hornM = FX3.mat('horn', () => new THREE.MeshStandardMaterial({ color: col('rgb(252,240,208)'), roughness: 0.5, emissive: col('rgb(120,110,80)'), emissiveIntensity: 0.4 }));
    const cone = FX3.geo('horn', () => new THREE.ConeGeometry(1, 1, 10));
    for (const sx of [-1, 1]) {
      const hn = new THREE.Mesh(cone, hornM);
      hn.scale.set(7, 24, 7);
      hn.position.set(sx * 17, 8, 0);
      hn.rotation.z = -sx * 0.42;
      crown.add(hn);
    }
    a.userData.inner.add(crown);
    a.userData.crown = crown;
    this.fitBlob(a, 1, 1);
    return a;
  },

  /** The little green man's battle axe (attached to the actor root so it never inherits the body lean/yaw). */
  ensureAxe3D(a) {
    const u = a.userData;
    if (u.axeG) return u.axeG;
    const g = new THREE.Group();
    const handleM = FX3.mat('axeHandle', () => new THREE.MeshStandardMaterial({ color: col('rgb(150,100,52)'), roughness: 0.7 }));
    const steelM = FX3.mat('axeSteel', () => new THREE.MeshStandardMaterial({ color: col('rgb(226,233,246)'), roughness: 0.3, metalness: 0.15, emissive: col('rgb(90,100,120)'), emissiveIntensity: 0.5 }));
    const handle = new THREE.Mesh(FX3.geo('axeHandle', () => { const gg = new THREE.CylinderGeometry(1.7, 1.7, 40, 8); gg.translate(0, 16, 0); return gg; }), handleM);
    const head = new THREE.Mesh(FX3.geo('axeHead', () => new THREE.BoxGeometry(18, 13, 3.4)), steelM);
    head.position.set(10, 28, 0);
    const edge = new THREE.Mesh(FX3.geo('axeEdge', () => new THREE.BoxGeometry(2.6, 17, 3.8)), steelM);
    edge.position.set(19.5, 28, 0);
    g.add(handle, head, edge);
    a.add(g);
    u.axeG = g;
    return g;
  },

  /** Highest walkable surface under (cx, y) - used to drop soft shadows onto the right platform. */
  surfaceBelow3(cx, y) {
    const L = this.world.layout;
    let best = null;
    const take = (top) => { if (top <= y + 4 && (best === null || top > best)) best = top; };
    if (L.isOverSolidGround(cx - 3, 6)) take(WC.groundY);
    const sf = L.secondFloor, st = L.stairs;
    if (cx >= sf.x && cx <= sf.x + sf.width && !(cx > st.x && cx < st.x + st.width)) take(sf.bottomY + sf.height);
    for (const s of L.stones) if (cx >= s.x && cx <= s.x + s.width) take(s.y + s.height);
    return best;
  },

  getActor(ent, builder) {
    const T = this.t3;
    let a = T.actors.get(ent);
    if (!a) {
      a = builder();
      T.actorRoot.add(a);
      if (a.userData.shadow) T.actorRoot.add(a.userData.shadow);
      T.actors.set(ent, a);
    }
    a.userData.seen = this.t3.frameId;
    return a;
  },

  setBlobColors(root, C) {
    const u = root.userData;
    u.bodyMat.color.set(C.top);
    u.belly.material.color.set(C.bot);
    for (const f of u.feet) f.material.color.set(C.foot);
    for (const hd of u.hands) hd.material.color.set(C.top);
  },

  /* ---------------- Per-frame sync ---------------- */
  updateActors3D(oyOld) {
    const T = this.t3;
    const t = this.gameTime;
    const p = this.p;
    const dying = this.phase === 'dying';

    const CS = this.charScale;   // 1 everywhere (hook for a future size option)
    // Player
    {
      const w = WC.playerWidth, h = WC.playerHeight;
      const dino = this.character === 'dino';
      if (T.pChar !== this.character) {   // character changed: rebuild the player actor
        const old = T.actors.get('player');
        if (old) { T.actorRoot.remove(old); if (old.userData.shadow) T.actorRoot.remove(old.userData.shadow); FX3.disposeTree(old); T.actors.delete('player'); }
        T.pChar = this.character;
      }
      const a = this.getActor('player', () => dino
        ? this.makeBlob({ w, h, top: 'rgb(78,168,255)', bot: 'rgb(190,226,255)', foot: 'rgb(62,114,178)', stroke: 'rgb(26,52,104)', sprout: false, dino: true })
        : this.makeBlob({ w, h, top: 'rgb(64,224,115)', bot: 'rgb(23,158,71)', foot: 'rgb(18,128,58)', stroke: 'rgb(15,77,38)' }));
      const u = a.userData;
      a.visible = !!p.visible;
      const hanging = p.state === 'hanging';
      const fl = this.playerFlags();
      const walkHop = (p.grounded && Math.abs(p.vx) > 1 && !hanging) ? Math.abs(Math.sin(p.walkCycle)) * 2.6 : 0;
      const jitter = fl.lowGrip ? Math.sin(t * 42) * 1.05 : 0;
      a.position.set(p.x + w / 2 + jitter, p.y + walkHop + oyOld, 0);
      u.oy = oyOld;
      a.scale.setScalar(p.appearScale * CS);
      // face direction (smoothed) + a bit of 3/4 turn
      const targetYaw = p.onStairs ? 0 : (hanging ? 0.15 * p.facing : p.facing * 0.42);
      T.pYaw = (T.pYaw || 0) + (targetYaw - (T.pYaw || 0)) * 0.22;
      const fa = this.flipAngle();
      u.inner.rotation.set(0, T.pYaw, -p.lean * 1.0 + fa, 'YXZ');
      if (fa) {
        // rotate about the body centre instead of the feet
        const hc = (h / 2) * p.sqY, v = new THREE.Vector3(0, hc, 0).applyQuaternion(u.inner.quaternion);
        u.inner.position.set(-v.x, hc - v.y, -v.z);
      } else u.inner.position.set(0, 0, 0);
      if (hanging) { u.inner.position.y = 0; }
      this.fitBlob(a, p.sqX, p.sqY);
      const flashRed = (p.redFlash > 0 && Math.floor(t * 24) % 2 === 0) || (dying && this.lastDeathReason === 'pitFire');
      const flashGood = p.goodFlash > 0 && !flashRed && !dying;
      this.setBlobColors(a, flashRed ? GFX.COLORS.hurt : (flashGood ? GFX.COLORS.good : (dino ? GFX.COLORS.dino : GFX.COLORS.green)));
      if (u.tail) u.tail.rotation.y = p.facing * 1.0 + Math.sin(t * 3.2) * 0.22 + Math.sin(p.walkCycle) * 0.2 * ((p.grounded && Math.abs(p.vx) > 1) ? 1 : 0);
      // sprout sway
      if (u.sprout) u.sprout.rotation.z = -p.sprout;
      // pose: steps, swinging arms, airborne cheer/tuck, eyes tracking the nearest red, open mouth
      const blink = p.blink < 0 && p.blink > -0.11;
      const air = !p.grounded && !hanging && !p.onStairs && !dying;
      let feet, hands;
      if (hanging) {
        const dx = Math.sin(t * 5.2) * 2.4 - (p.vx / WC.hangMoveSpeed) * 2.5;
        const ky = Math.sin(t * (Math.abs(p.vx) > 5 ? 11 : 8.2)) * 2.4;
        feet = [[-6 + dx, 3.2 + ky], [6 + dx, 3.2 - ky]];
        const shimmy = (Math.abs(p.vx) > 5 && p.hangAnchored) ? Math.sin(p.hangWalk) : 0;
        hands = [[-w / 2 + 4 + shimmy * 3.2, h - 1.5 + Math.max(0, shimmy) * 2.2], [w / 2 - 4 - shimmy * 3.2, h - 1.5 + Math.max(0, -shimmy) * 2.2]];
      } else if (p.onStairs) {
        const fs = Math.sin(p.walkCycle) * 2.8, reach = Math.sin(p.walkCycle) * 4.8;
        feet = [[-6, 3.2 - fs], [6, 3.2 + fs]];
        hands = [[-w / 2 + 1, h * 0.56 + reach], [w / 2 - 1, h * 0.56 - reach]];
      }
      let lookX = p.facing * 0.35 + (p.idleLookT > 0 ? p.idleLook * 0.8 : 0), lookY = (air && p.vy > 0) ? 0.5 : 0, near = 280;
      for (const rr of this.reds) {
        if (rr.dead) continue;
        const dx = (rr.x + WC.redWidth / 2) - (p.x + w / 2);
        if (Math.abs(dx) < near) { near = Math.abs(dx); lookX = Math.sign(dx) * 0.95; lookY = (rr.y + 14) < p.y ? -0.5 : 0; }
      }
      this.animateBlob(a, {
        moving: (p.grounded && Math.abs(p.vx) > 1 && !hanging && !p.onStairs) ? 1 : 0, cycle: p.walkCycle,
        air, vy: p.vy, feet, hands, lookX, lookY, blink, happy: p.happyEye > 0,
        mouthOpen: p.chomp > 0 || dying || (air && Math.abs(p.vy) > 260),
      });
      // translucency (invulnerability flicker / fade)
      let alpha = p.alpha;
      if (p.invuln > 0 && p.redFlash <= 0 && !dying) alpha *= (Math.floor(t * 16) % 2 === 0 ? 0.52 : 1);
      for (const m of u.mats) { m.transparent = alpha < 0.999; m.opacity = alpha; }
      u.belly.material.opacity = alpha; u.belly.material.transparent = alpha < 0.999;
    }

    // Enemies
    for (const r of this.reds) {
      const a = this.getActor(r, () => this.makeBlob({ w: WC.redWidth, h: WC.redHeight, top: 'rgb(250,92,92)', bot: 'rgb(194,33,41)', foot: 'rgb(150,25,30)', stroke: 'rgb(122,18,20)', sprout: false }));
      const u = a.userData;
      const marching = r.landed && !r.waiting;
      const bounce = marching ? Math.abs(Math.sin(r.walkCycle)) * 2.4 : (r.waiting ? Math.abs(Math.sin(t * 7.5)) * 1.0 : 0);
      a.position.set(r.x + WC.redWidth / 2, r.y + bounce, 0);
      a.scale.setScalar(CS);
      const yaw = r.walkDir * 0.5;
      u.inner.rotation.set(0, yaw, r.landed ? -r.walkDir * 0.06 + Math.sin(r.walkCycle) * 0.045 : r.rot, 'YXZ');
      u.inner.position.set(0, 0, 0);
      this.fitBlob(a, r.sqX, r.sqY);
      this.animateBlob(a, {
        moving: marching && !r.air ? 1 : 0, cycle: r.walkCycle, air: !r.landed || !!r.air, vy: r.vy || (r.air ? 1 : 0),
        angry: !r.dead, mouthOpen: !r.landed || !!r.air || !!r.dead, blink: !!r.dead,
        lookX: Math.sign((p.x + WC.playerWidth / 2) - (r.x + WC.redWidth / 2)) * 0.9, lookY: 0,
      });
    }
    for (const f of this.flowers) {
      const a = this.getActor(f, () => this.makeBlob({ w: 26, h: 28, top: 'rgb(255,237,107)', bot: 'rgb(242,168,20)', foot: 'rgb(214,140,14)', stroke: 'rgb(166,92,8)', sprout: false, petals: true }));
      const u = a.userData;
      const isSkip = f.landed && !f.waiting;
      const hop = isSkip ? Math.abs(Math.sin(f.walkCycle * 0.72)) * 6.8 : (f.waiting ? Math.abs(Math.sin(t * 6)) * 1.6 : 0);
      a.position.set(f.x + 13, f.y + hop, 0);
      a.scale.setScalar(CS);
      u.inner.rotation.set(0, f.walkDir * 0.45, f.landed ? 0 : f.rot, 'YXZ');
      this.fitBlob(a, f.sqX, f.sqY);
      if (u.petals) u.petals.rotation.z = t * 1.4;
      this.animateBlob(a, {
        moving: isSkip && !f.air ? 1 : 0, cycle: f.walkCycle, air: !f.landed || !!f.air, vy: f.vy || (f.air ? 1 : 0),
        happy: true, mouthOpen: !f.landed || !!f.air, lookX: Math.sign((p.x + WC.playerWidth / 2) - (f.x + 13)) * 0.5, lookY: 0,
      });
    }

    // Companions
    const comp = (c, alpha, scale, leaveOff) => {
      if (c.hidden) return;
      const s = c.slot, pal = s.pal;
      const a = this.getActor(c, () => this.makeBlob({ w: s.w, h: s.h, top: pal.top, bot: pal.bot, foot: pal.stroke, stroke: pal.stroke, sprout: !s.flying, wings: !!s.flying, eyeScale: 1.15 }));
      const u = a.userData;
      const bob = c.moving ? Math.abs(Math.sin(c.walkCycle)) * 2.4 : 0;
      a.position.set(c.x + (leaveOff ? leaveOff[0] : 0), c.y + bob + oyOld + (leaveOff ? leaveOff[1] : 0), 0);
      u.oy = oyOld;
      a.scale.setScalar(scale * CS);
      u.inner.rotation.set(0, c.facing * 0.45, -c.lean, 'YXZ');
      this.fitBlob(a, c.sqX, c.sqY);
      const cAir = !s.flying && c.y > WC.groundY + 5 && !c.isHanging && !c.isOnStairs;
      this.animateBlob(a, {
        moving: c.moving ? 1 : 0, cycle: c.walkCycle, air: s.flying || cAir, vy: c.vy || 0, showHands: !s.flying,
        happy: c.happy > 0, blink: c.blink < 0 && c.blink > -0.11, lookX: c.facing * 0.4, lookY: 0, mouthOpen: c.happy > 0.4,
      });
      for (const [wg, sx] of u.wingL) {
        wg.position.set(sx * s.w * 0.62, s.h * 0.55, -3);
        wg.rotation.z = sx * (0.5 + Math.sin(t * 24 + sx) * 0.35);
      }
      for (const m of u.mats) { m.transparent = alpha < 0.999; m.opacity = alpha; }
    };
    for (const c of this.companions) comp(c, 1, 1, null);
    for (const c of this.leavingCompanions) {
      const k = clamp(c.leaveT / 0.65, 0, 1);
      comp(c, 1 - k, 1 - 0.55 * k, [-c.facing * 18 * easeOutCubic(k), 42 * easeOutCubic(k)]);
    }

    // Axe (only while in the boss arena)
    {
      const pa = T.actors.get('player');
      if (pa) {
        const g = this.ensureAxe3D(pa);
        g.visible = this.axeActive() && !!p.visible && !p.flip;
        if (g.visible) {
          const pose = this.axePose(), f = p.axe ? p.axe.dir : p.facing;
          g.position.set(f * 10, WC.playerHeight * 0.52, 7);
          g.scale.x = f;
          g.rotation.z = f * pose.phi;
        }
      }
    }

    // Big boss (roaming or in the arena)
    for (const o of this.bossList()) {
      const a = this.getActor(o, () => this.makeBossBlob());
      const u = a.userData;
      const bounce = (o.state === 'walk' || o.state === 'idle') ? Math.abs(Math.sin(o.walkCycle)) * 3 : 0;
      a.position.set(o.x, o.y + bounce, 0);
      a.scale.setScalar(1 + (CS - 1) * 0.4);
      u.oy = 0;
      u.inner.rotation.set(0, (o.facing || 1) * 0.5, 0, 'YXZ');
      this.fitBlob(a, o.sqX, o.sqY);
      const C = o.flash > 0 ? { top: 'rgb(255,255,255)', bot: 'rgb(255,226,226)', foot: 'rgb(255,255,255)' }
        : (o.phase2 ? { top: 'rgb(226,62,72)', bot: 'rgb(130,18,48)', foot: 'rgb(110,16,40)' } : { top: 'rgb(176,60,150)', bot: 'rgb(96,24,100)', foot: 'rgb(80,18,84)' });
      this.setBlobColors(a, C);
      const tele = o.state === 'tele_slam' || o.state === 'tele_dash' || o.state === 'tele_summon';
      this.animateBlob(a, {
        moving: (o.state === 'walk' || o.state === 'idle' || o.state === 'dash') ? 1 : 0, cycle: o.walkCycle,
        air: !!o.air || o.state === 'slam_air' || o.state === 'drop', vy: o.vy || 0,
        angry: true, mouthOpen: tele || o.state === 'slam_air' || o.state === 'dying', lookX: (o.facing || 1) * 0.9, lookY: 0, showHands: true,
      });
      const alpha = o.dead ? clamp(1 - (o.deadT - 0.6) / 0.7, 0, 1) : 1;
      for (const m of u.mats) { m.transparent = alpha < 0.999; m.opacity = alpha; }
    }

    // Soft contact shadows under every character
    for (const a of T.actors.values()) {
      const u = a.userData, sh = u.shadow;
      if (!sh) continue;
      const feetY = a.position.y - (u.oy || 0), cx = a.position.x;
      const surf = a.visible ? this.surfaceBelow3(cx, feetY) : null;
      if (surf === null) { sh.visible = false; continue; }
      const gap = Math.max(0, feetY - surf);
      sh.visible = true;
      sh.position.set(cx, surf + (u.oy || 0) + 0.7, 0);
      const k = 1 - Math.min(0.5, gap / 180);
      sh.scale.set(u.w * 1.5 * k * a.scale.x, 1, u.w * 1.05 * k * a.scale.x);
      sh.material.opacity = 0.95 * (1 - Math.min(0.85, gap / 150)) * (u.bodyMat.opacity === undefined ? 1 : u.bodyMat.opacity);
    }

    // Remove actors no longer present
    for (const [ent, a] of T.actors) {
      if (a.userData.seen !== T.frameId) {
        T.actorRoot.remove(a);
        if (a.userData.shadow) { T.actorRoot.remove(a.userData.shadow); a.userData.shadow.material.dispose(); }
        for (const m of a.userData.mats) m.dispose();   // geometry is shared - never disposed
        T.actors.delete(ent);
      }
    }
  },

  update3DWorlds(oyOld, nOy) {
    const T = this.t3;
    const t = this.gameTime;
    const tr = this.transition;
    const live = [];
    const place = (w, oy) => {
      let g = T.worlds.get(w);
      if (!g) {
        g = this.build3DWorld(w); T.scene.add(g); T.worlds.set(w, g);
        T.renderer.shadowMap.needsUpdate = true;
        try { T.renderer.compile(T.scene, T.camera); } catch (e) { /* precompile is best-effort */ }   // avoid first-use shader hitches
      }
      g.position.y = oy;
      g.visible = true;
      live.push(w);
      // animate hazards / flag / blades / fish
      for (const hz of w.hazards) {
        const pit = hz.pit, m = pit._mesh3;
        if (m) {
          if (pit.kind === 'water') m.position.y = 46 + Math.sin(t * 3 + pit.x) * 1.4 + (hz.wave ? hz.wave.offsets[8] * 0.2 : 0);
          else m.material.emissiveIntensity = 0.9 + 0.35 * Math.sin(t * 9 + pit.x);
        }
        if (pit._light3) pit._light3.material.opacity = (hz.state === 'idle' ? 0.45 : 0.9) + 0.1 * Math.sin(t * 11 + pit.x);
        const j = hz._jet3;
        if (j) {
          const show = hz.state !== 'idle' && hz.jetTop > 56;
          j.visible = show;
          if (show) {
            const hgt = hz.jetTop - 34;
            const r = pit.width * (hz.state === 'telegraph' ? 0.36 : 0.32);
            j.scale.set(r * (1 + 0.06 * Math.sin(t * 20)), hgt, r * 0.9);
            j.position.set(pit.x + pit.width / 2, 34 + hgt / 2, 0);
            j.material.opacity = hz.state === 'telegraph' ? 0.45 : 0.75;
          }
        }
      }
      for (const q of w.pillars || []) {
        const m = q._m3;
        if (!m) continue;
        const gy = WC.groundY, show = q.h > 0.5;
        m.body.visible = m.cap.visible = show;
        if (show) {
          const sh = q.state === 'rising' ? Math.sin(t * 60) * 0.6 : 0;
          m.body.scale.set(q.width, q.h, 96);
          m.body.position.set(q.x + q.width / 2 + sh, gy + q.h / 2, 0);
          m.cap.scale.set(q.width + 5, 10, 100);
          m.cap.position.set(q.x + q.width / 2 + sh, gy + q.h - 3, 0);
        }
        const warn = q.state === 'telegraph';
        m.warn.material.opacity = warn ? 0.55 + 0.4 * Math.sin(t * 22) : 0;
      }
      for (const t of w.trees || []) {
        const m = t._m3;
        if (!m) continue;
        const gone = t.state === 'gone';
        m.trunk.visible = m.crown.visible = !gone;
        m.stump.visible = gone;
        let rz = 0, ox = 0;
        if (t.state === 'falling') rz = -t.dir * easeInCubic(t.fall) * Math.PI / 2 * 0.98;
        if (t.shake > 0) ox = Math.sin(t.shake * 70) * 3 * (t.shake / 0.28);
        m.grp.rotation.z = rz;
        m.grp.position.x = t.x + ox;
      }
      this.update3DBlades(w);
      this.update3DFlowers(w, t);
      if (w._ocean3) this.update3DOcean(w, t);
    };
    if (tr && tr.t < WC.transSinkDur + WC.transDropDur) {
      place(tr.oldWorld, oyOld);
      if (tr.t >= WC.transSinkDur) place(tr.nextWorld, nOy);
    } else {
      place(this.world, 0);
    }
    if (tr && tr.t < WC.transSinkDur + WC.transDropDur) T.renderer.shadowMap.needsUpdate = true;   // terrain is sliding between floors
    // drop anything not live
    for (const [w, g] of T.worlds) {
      if (!live.includes(w)) {
        T.scene.remove(g);
        FX3.disposeTree(g);   // shared geometry (stone/pillar/shadow planes...) is still used by the new floor: never dispose it
        T.worlds.delete(w);
      }
    }
  },

  /* ---------------- Main 3D draw ---------------- */
  draw3D(ctx) {
    const T = this.t3;
    if (!T) return;
    T.frameId = (T.frameId || 0) + 1;
    const t = this.gameTime;
    const tr = this.transition;
    const world = this.world;
    let theme = world.skyTheme;
    if (this.skyFade && this.skyFade.t > 0.5) theme = this.skyFade.to;
    // smooth sky colour cross-fade between floors (scenery pops at the midpoint, the gradient never does)
    {
      const from = this.skyFade ? this.skyFade.from : world.skyTheme, to = this.skyFade ? this.skyFade.to : world.skyTheme;
      const k = this.skyFade ? clamp(this.skyFade.t, 0, 1) : 0;
      const key = SKY_THEMES.indexOf(from) + '|' + SKY_THEMES.indexOf(to) + '|' + Math.round(k * 40);
      if (T.skyPaint !== key) {
        T.skyPaint = key;
        const x = T.skyCv.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 256);
        const mix = (a, b) => `rgb(${[0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k)).join(',')})`;
        gr.addColorStop(0, mix(from.top, to.top)); gr.addColorStop(0.55, mix(from.mid, to.mid)); gr.addColorStop(1, mix(from.bottom, to.bottom));
        x.fillStyle = gr; x.fillRect(0, 0, 4, 256);
        T.skyTex.needsUpdate = true;
      }
    }

    // transition offsets (same maths as the 2D renderer)
    let oyOld = 0, nOy = 0;
    if (tr && tr.t < WC.transSinkDur + WC.transDropDur) {
      oyOld = -easeInCubic(tr.t / 0.8) * 560;
      if (tr.t >= WC.transSinkDur) nOy = (1 - easeOutBack((tr.t - WC.transSinkDur) / WC.transDropDur)) * 560;
    }

    // Sky + far scenery (rebuild only when theme changes)
    if (T.skyKey !== theme) {
      T.skyKey = theme;
      T.scene.remove(T.scenery);
      FX3.disposeTree(T.scenery);
      T.scenery = this.buildSceneryFor(theme);
      T.scene.add(T.scenery);
      T.scene.fog = new THREE.Fog(col(theme.bottom), 900, 2200);
      // Skate-City-style light: warm key light from the sky's horizon colour, cool teal-violet bounce light from below
      const night = theme.stars;
      const warm = new THREE.Color(`rgb(${theme.bottom.join(',')})`), mid = new THREE.Color(`rgb(${theme.mid.join(',')})`);
      T.hemi.intensity = night ? 0.62 : 1.18;
      T.hemi.color.copy(mid).lerp(new THREE.Color(0xffffff), 0.45);
      T.hemi.groundColor.set(night ? 0x3c3a70 : 0x6a72a8);
      T.sun.intensity = night ? 0.85 : 1.5;
      T.sun.color.copy(warm).lerp(new THREE.Color(0xffd9a0), 0.5);
    }
    // slow cloud shadows gliding across the ground
    if (T.cshadows) T.cshadows.forEach((m, i) => { m.position.x = ((t * (7 + i * 3) + i * 420) % (W + 700)) - 350; m.position.z = (i % 2 ? 26 : -26); m.visible = !world.layout.isOceanFloor; });
    if (T.beams) T.beams.forEach((m) => { m.material.opacity = m.userData.base * (0.7 + 0.3 * Math.sin(t * 0.5 + m.userData.ph)); });
    // drifting clouds / motes
    if (T.clouds) this.clouds.forEach((c, i) => T.clouds[i].position.set(c.x + this.parallaxX * 0.3 - 80, c.y + 40, -380 - i * 22));
    if (T.motes) this.motes.forEach((m, i) => {
      T.motes[i].position.x = m.bx + Math.sin(t * m.sp + m.ph) * m.ax;
      T.motes[i].position.y = m.by + Math.cos(t * m.sp * 0.8 + m.ph) * m.ay;
      T.motes[i].material.opacity = 0.28 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.2 + m.ph));
    });

    this.update3DButterflies(t);
    this.update3DWorlds(oyOld, nOy);
    this.updateActors3D(oyOld);

    // Camera: modest follow + elevated 3/4 view looking down at the play field
    const px = this.p.x + WC.playerWidth / 2;
    const cam = T.camera;
    const sh = this.shake > 0.1 ? this.shake : 0;
    const halfFov = Math.tan(THREE.MathUtils.degToRad(D3.fov / 2));
    // The framing (how much is visible, where it is centred) comes from the shared camera: normal play follows the player,
    // the boss arena eases in for a closer look. Portrait phones show a narrow slice of the tall screen.
    const ct = this.cameraStep();
    const dist = ct.vw / (2 * halfFov * cam.aspect);
    const k = T.portrait ? dist / 665 : 1;
    const cy = ct.cy;
    T.camX = ct.cx;
    // gentle "breathing" camera drift keeps the scene alive without being distracting
    const bx = Math.sin(t * 0.37) * 3.2 * k, by = Math.sin(t * 0.55) * 2.0 * k;
    const camZ = dist + 110 * k;
    cam.position.set(T.camX + bx + rand(-sh, sh), cy + 90 * k + by + rand(-sh, sh), camZ);
    cam.lookAt(T.camX, cy - 25 * k, 0);
    cam.updateMatrixWorld();
    if (T.scene.fog) { T.scene.fog.near = camZ + 125; T.scene.fog.far = camZ + 1425; }   // keep the play plane fog-free at any camera distance

    // GPU wave uniforms (ocean surface, foam, flag)
    FX3.U.uTime.value = t;
    FX3.U.uOff.value.set(this.oceanWave.offsets);

    if (T.post && T.usePost) T.post.render(T.scene, cam);
    else { T.renderer.setRenderTarget(null); T.renderer.render(T.scene, cam); }

    // 2D overlay: map the z=0 plane onto the canvas so particles/weather/badges line up with the 3D scene
    const cw = ctx.canvas.width, ch = ctx.canvas.height;
    const P = (x, y) => {
      const v = new THREE.Vector3(x, y, 0).project(cam);
      return [(v.x + 1) / 2 * cw, (1 - v.y) / 2 * ch];
    };
    const p0 = P(0, 0), p1 = P(W, 0), p2 = P(0, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.setTransform((p1[0] - p0[0]) / W, (p1[1] - p0[1]) / W, (p2[0] - p0[0]) / H, (p2[1] - p0[1]) / H, p0[0], p0[1]);
    ctx.save();
    ctx.translate(0, oyOld * 0); // fx live in the old-world frame during transitions
    if (this.phase === 'playing' && this.stairPromptVisible) {
      const st = world.layout.stairs;
      const sx = st.x + st.width / 2, sy = WC.groundY + 72 + Math.sin(t * 6) * 4;
      ctx.save();
      ctx.fillStyle = 'rgba(14,22,38,0.82)'; ctx.strokeStyle = 'rgba(250,204,21,0.9)'; ctx.lineWidth = 1.6;
      GFX.rr(ctx, sx - 22, sy - 11, 44, 22, 8); ctx.fill(); ctx.stroke();
      GFX.text(ctx, '▲ Up', sx, sy, '800 12px "SF Pro Rounded", system-ui, sans-serif', '#fde047');
      ctx.restore();
    }
    this.drawBattleFx(ctx);
    for (const o of this.bossList()) {
      if (o.state === 'tele_slam' || o.state === 'tele_dash' || o.state === 'tele_summon') {
        GFX.text(ctx, '!', o.x, o.y + BOSS.h * (1 + (this.charScale - 1) * 0.4) + 44 + Math.sin(t * 18) * 3, '900 34px "SF Pro Rounded", system-ui, sans-serif', '#ff4d4d', 'center', 'rgba(30,0,0,0.9)', 5);
      }
    }
    for (const q of world.pillars || []) {
      if (q.state === 'telegraph') GFX.text(ctx, '!', q.x + q.width / 2, WC.groundY + 38 + Math.sin(t * 18) * 3, '900 26px "SF Pro Rounded", system-ui, sans-serif', '#ffb02e', 'center', 'rgba(40,20,0,0.9)', 4);
    }
    this.drawWeather(ctx);
    this.drawFx(ctx);
    for (const b of this.blackHoles) this.drawBlackHole(ctx, b);
    this.drawBadges(ctx);
    ctx.restore();
  },
};
