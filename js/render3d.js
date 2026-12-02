'use strict';
/* Little Green Man (Web) — true 3D renderer (Three.js). Gameplay stays 2D (x,y); the scene adds depth (z).
   World units: x 0..960, y 0..540 (Y-up, same as the 2D game). Characters walk on the z=0 plane.
   A transparent 2D canvas on top still draws particles / weather / badges through an affine map of the z=0 plane. */

const D3 = {
  depth: 160,          // platform depth (z from -80 .. +80)
  fov: 36,
};

const col = (c, a) => new THREE.Color(Array.isArray(c) ? `rgb(${c[0]},${c[1]},${c[2]})` : c);

Object.assign(Game.prototype, {

  /* ---------------- Setup ---------------- */
  init3D(glCanvas, dpr) {
    const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: false });
    renderer.setPixelRatio(1);
    renderer.setSize(W * dpr, H * dpr, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(D3.fov, W / H, 10, 4000);

    const hemi = new THREE.HemisphereLight(0xdff2ff, 0x6a5a48, 0.95);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.55);
    sun.position.set(W / 2 - 220, 620, 380);
    sun.target.position.set(W / 2, 80, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(...(window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? [1024, 1024] : [2048, 2048]));
    const sc = sun.shadow.camera;
    sc.left = -620; sc.right = 620; sc.top = 420; sc.bottom = -200; sc.near = 50; sc.far = 1600;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 1.2;
    scene.add(sun, sun.target);

    this.t3 = {
      renderer, scene, camera, sun, hemi, dpr,
      worlds: new Map(),          // world -> group
      actors: new Map(),          // entity -> blob
      scenery: new THREE.Group(),
      sceneryKey: null,
      skyTex: null, skyKey: null,
      camX: W / 2,
      yaw: 0,
      lava: [],
    };
    scene.add(this.t3.scenery);
    this.t3.actorRoot = new THREE.Group();
    scene.add(this.t3.actorRoot);
    this.t3.fxRoot = new THREE.Group();
    scene.add(this.t3.fxRoot);
  },

  resize3D(dpr) {
    if (!this.t3) return;
    this.t3.dpr = dpr;
    this.t3.renderer.setSize(W * dpr, H * dpr, false);
  },

  /* ---------------- Level geometry ---------------- */
  box(group, x0, x1, y0, y1, material, z0 = -D3.depth / 2, z1 = D3.depth / 2, shadow = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.castShadow = shadow; m.receiveShadow = true;
    group.add(m);
    return m;
  },

  build3DWorld(world) {
    const L = world.layout;
    const g = new THREE.Group();
    const sc = SEASONS[L.isOceanFloor ? 'summer' : L.season];
    const oc = L.isOceanFloor;
    const top = new THREE.MeshStandardMaterial({ color: oc ? col('rgb(240,194,88)') : col(sc.turfMid), roughness: 0.9 });
    const topLight = new THREE.MeshStandardMaterial({ color: oc ? col('rgb(252,214,118)') : col(sc.turfTop), roughness: 0.85 });
    const soil = new THREE.MeshStandardMaterial({ color: oc ? col('rgb(208,152,58)') : col('rgb(120,78,44)'), roughness: 0.95 });
    const soilDark = new THREE.MeshStandardMaterial({ color: col('rgb(84,52,28)'), roughness: 1 });
    const plank = new THREE.MeshStandardMaterial({ color: col('rgb(150,102,56)'), roughness: 0.8 });

    const EXT = 700;
    // Ground
    for (const seg of L.groundSegments) {
      let x0 = seg.x, x1 = seg.x + seg.width;
      if (x0 <= 0.5) x0 = -EXT;
      if (x1 >= W - 0.5) x1 = W + EXT;
      this.box(g, x0, x1, -60, WC.groundY - 9, soil);
      this.box(g, x0, x1, WC.groundY - 9, WC.groundY, top);
      // lighter grass lip toward the camera
      this.box(g, x0, x1, WC.groundY - 9, WC.groundY + 0.5, topLight, D3.depth / 2 - 18, D3.depth / 2);
    }

    // Pits: liner + hot/cold liquid
    for (const pit of L.pits) {
      this.box(g, pit.x, pit.x + pit.width, -60, 6, soilDark, -D3.depth / 2, D3.depth / 2, false);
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
        const light = new THREE.PointLight(0xff6a1a, 1.4, 320, 1.6);
        light.position.set(pit.x + pit.width / 2, 74, 40);
        g.add(light);
        pit._light3 = light;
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

    // Stones
    for (const s of L.stones) {
      const m = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1, 0),
        new THREE.MeshStandardMaterial({ color: L.isOceanFloor ? col('rgb(88,128,182)') : col('rgb(120,134,160)'), roughness: 0.55, flatShading: true })
      );
      m.scale.set(s.width / 2, s.height / 2 + 2, s.width * 0.55);
      m.position.set(s.x + s.width / 2, s.y + s.height / 2 - 2, 0);
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
    }

    // Second floor (with stair shaft cut out) and ceiling beam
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
    const lad = new THREE.Group();
    const railM = new THREE.MeshStandardMaterial({ color: col('rgb(122,77,38)'), roughness: 0.8 });
    const rungM = new THREE.MeshStandardMaterial({ color: col('rgb(240,186,110)'), roughness: 0.6 });
    const y0 = st.bottomY, y1 = st.topY;
    for (const sx of [st.x + 3, st.x + st.width - 3]) this.box(lad, sx - 2.5, sx + 2.5, y0, y1 + 4, railM, -6, 6);
    for (let y = y0 + 8; y < y1; y += 14) this.box(lad, st.x + 3, st.x + st.width - 3, y - 2.5, y + 2.5, rungM, -3.5, 3.5);
    // dark shaft backing
    this.box(lad, st.x, st.x + st.width, y0, y1, new THREE.MeshStandardMaterial({ color: col('rgb(20,28,46)') }), -D3.depth / 2, -20, false);
    g.add(lad);

    // Goal flag
    const fxp = st.x + st.width / 2, fyp = WC.secondFloorY;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 56, 10), new THREE.MeshStandardMaterial({ color: col('rgb(224,214,196)') }));
    pole.position.set(fxp, fyp + 28, 0); pole.castShadow = true; g.add(pole);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 10), new THREE.MeshStandardMaterial({ color: col('rgb(250,204,21)'), emissive: col('rgb(120,90,0)'), emissiveIntensity: 0.5 }));
    knob.position.set(fxp, fyp + 58, 0); g.add(knob);
    const flagGeo = new THREE.PlaneGeometry(30, 14, 10, 1);
    flagGeo.translate(15, 0, 0);
    const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ color: col('rgb(239,68,68)'), side: THREE.DoubleSide, roughness: 0.7 }));
    flag.position.set(fxp, fyp + 47, 0);
    flag.scale.x = L.isOdd ? -1 : 1;
    flag.castShadow = true;
    g.add(flag);
    world._flag3 = flag;

    // Ocean: tinted water volume, rippling surface, god rays, floor caustics, bubbles and proper fish
    if (L.isOceanFloor) this.buildOcean3D(world, g, EXT);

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

    return g;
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
    const sm = new THREE.MeshPhysicalMaterial({ color: col('rgb(110,220,250)'), transparent: true, opacity: 0.34, roughness: 0.08, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide, depthWrite: false });
    const surf = new THREE.Mesh(sg, sm);
    surf.position.set(W / 2, y1, 0);
    surf.renderOrder = 9;
    O.surf = surf; O.surfBase = Float32Array.from(sg.attributes.position.array);
    g.add(surf);
    // bright foam line along the front edge of the surface
    const foam = new THREE.Mesh(new THREE.PlaneGeometry(xw, 2.6, segX, 1), new THREE.MeshBasicMaterial({ color: 0xf2fdff, transparent: true, opacity: 0.95, depthWrite: false, fog: false }));
    foam.position.set(W / 2, y1, Dp / 2 - 0.5);
    foam.renderOrder = 10;
    O.foam = foam; O.foamBase = Float32Array.from(foam.geometry.attributes.position.array);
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
    const off = this.oceanWave.offsets, n = this.oceanWave.count;
    const waveAt = (x) => {
      const u = clamp(x / W, 0, 1) * (n - 1), i = Math.floor(u), k = u - i;
      const a = off[i] || 0, b = off[Math.min(n - 1, i + 1)] || 0;
      return a + (b - a) * k;
    };
    const hgt = (x, z) => Math.sin(x * 0.045 + t * 2.6 + z * 0.03) * 2.1 + Math.cos(x * 0.019 - t * 1.5 + z * 0.05) * 1.5 + Math.sin(x * 0.11 + t * 4.1) * 0.7 + waveAt(x);
    // surface
    const sp = O.surf.geometry.attributes.position, sb = O.surfBase;
    for (let i = 0; i < sp.count; i++) {
      const x = sb[i * 3] + W / 2, z = sb[i * 3 + 2];
      sp.setY(i, hgt(x, z));
    }
    sp.needsUpdate = true;
    O.surf.geometry.computeVertexNormals();
    // foam line follows the front edge
    const fp = O.foam.geometry.attributes.position, fb = O.foamBase;
    for (let i = 0; i < fp.count; i++) {
      const x = fb[i * 3] + W / 2;
      fp.setY(i, fb[i * 3 + 1] + hgt(x, D3.depth / 2) + 0.4);
    }
    fp.needsUpdate = true;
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
  skyTexture(theme) {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 256;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, `rgb(${theme.top.join(',')})`);
    g.addColorStop(0.55, `rgb(${theme.mid.join(',')})`);
    g.addColorStop(1, `rgb(${theme.bottom.join(',')})`);
    x.fillStyle = g; x.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  },

  buildSceneryFor(theme) {
    const T = this.t3;
    const grp = new THREE.Group();
    // hills (low poly silhouettes)
    const hill = (color, z, baseY, amp, seed, width) => {
      const pts = [new THREE.Vector2(-width, -200)];
      for (let x = -width; x <= width; x += 40) pts.push(new THREE.Vector2(x, baseY + amp * (0.55 + 0.45 * Math.sin(x * 0.0065 + seed) * Math.cos(x * 0.0021 + seed * 1.7))));
      pts.push(new THREE.Vector2(width, -200));
      const m = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)), new THREE.MeshBasicMaterial({ color: col(color.slice(0, 3)), transparent: true, opacity: 0.85, fog: false }));
      m.position.set(W / 2, 0, z);
      grp.add(m);
    };
    hill(theme.hillFar, -420, 120, 210, 1.3, 1500);
    hill(theme.hillNear, -240, 70, 120, 4.1, 1300);
    // sun / moon
    const sunM = new THREE.Mesh(new THREE.SphereGeometry(36, 24, 16), new THREE.MeshBasicMaterial({ color: col(theme.sun), fog: false }));
    sunM.position.set(W * 0.82, 430, -520);
    grp.add(sunM);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(70, 24, 16), new THREE.MeshBasicMaterial({ color: col(theme.sun), transparent: true, opacity: 0.18, fog: false, depthWrite: false }));
    halo.position.copy(sunM.position);
    grp.add(halo);
    // stars
    if (theme.stars) {
      const pos = [];
      this.stars.forEach((s, i) => pos.push((s.x - W / 2) * 2.2 + W / 2, s.y + 20, -560 - (i % 4) * 30));
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      grp.add(new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffffff, size: 5, sizeAttenuation: false, fog: false })));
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
    const { w, h, top, bot, foot, stroke, eyeScale = 1, sprout = true, petals = false, wings = false } = opts;
    const root = new THREE.Group();
    const inner = new THREE.Group();   // lean/rotate here
    root.add(inner);
    const mats = [];
    const std = (c, extra = {}) => { const m = new THREE.MeshPhysicalMaterial(Object.assign({ color: col(c), roughness: 0.42, metalness: 0.0, clearcoat: 0.55, clearcoatRoughness: 0.28 }, extra)); mats.push(m); return m; };
    const outlineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(stroke), side: THREE.BackSide });
    const outline = (mesh, k) => { const o = new THREE.Mesh(mesh.geometry, outlineMat); o.scale.setScalar(k); mesh.add(o); return o; };
    const bodyMat = std(top);
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), bodyMat);
    body.castShadow = true;
    outline(body, 1.055);
    inner.add(body);
    // belly tint
    const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), std(bot));
    belly.scale.set(0.97, 0.55, 0.97); belly.position.y = -0.38;
    inner.add(belly);
    // eyes
    const eyes = new THREE.Group();
    const eyeW = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 });
    const pupM = new THREE.MeshStandardMaterial({ color: 0x141a2e, roughness: 0.2 });
    const eyeSides = [];
    for (const sx of [-1, 1]) {
      const e = new THREE.Group();
      const ew = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 16), eyeW);
      const pu = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), pupM);
      pu.position.set(sx * -0.04, -0.02, 0.5);
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      hl.position.set(pu.position.x - 0.18, 0.2, 1.0);
      const ring = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 16), outlineMat);
      ring.scale.setScalar(1.12);
      e.add(ring, ew, pu, hl);
      e.userData = { pu, hl, pbase: pu.position.clone(), hbase: hl.position.clone() };
      e.position.set(sx * w * 0.21, h * 0.05, w * 0.44);
      e.scale.setScalar(w * 0.145 * eyeScale);
      eyes.add(e);
      eyeSides.push(e);
    }
    inner.add(eyes);
    const cheekM = new THREE.MeshBasicMaterial({ color: 0xff8c9e, transparent: true, opacity: 0.8 });
    for (const sx of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), cheekM);
      c.scale.set(w * 0.1, w * 0.06, 0.7);
      c.position.set(sx * w * 0.32, -h * 0.1, w * 0.4);
      eyes.add(c);
    }
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(w * 0.085, w * 0.022, 8, 16, Math.PI), new THREE.MeshBasicMaterial({ color: new THREE.Color(stroke) }));
    mouth.rotation.z = Math.PI; mouth.position.set(0, -h * 0.05, w * 0.51);
    eyes.add(mouth);
    const mouthO = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(stroke) }));
    mouthO.scale.set(w * 0.075, w * 0.09, 0.8); mouthO.position.set(0, -h * 0.07, w * 0.5); mouthO.visible = false;
    eyes.add(mouthO);
    // feet
    const feet = [];
    for (const sx of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(w * 0.17, 16, 12), std(foot));
      f.castShadow = true;
      outline(f, 1.14);
      inner.add(f);
      feet.push(f);
    }
    // sprout
    let sproutG = null;
    if (sprout) {
      sproutG = new THREE.Group();
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 9, 8), new THREE.MeshStandardMaterial({ color: col('rgb(15,102,46)') }));
      stem.position.y = 4.5; sproutG.add(stem);
      for (const sx of [-1, 1]) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshStandardMaterial({ color: col('rgb(70,220,110)'), roughness: 0.5 }));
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
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const p = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshStandardMaterial({ color: i % 2 ? col('rgb(255,153,196)') : col('rgb(255,236,246)'), roughness: 0.5 }));
        p.scale.set(4.2, 4.2, 2.2);
        p.position.set(Math.cos(a) * 9, Math.sin(a) * 9, 0);
        petalG.add(p);
      }
      inner.add(petalG);
    }
    // wings (pixie)
    const wingL = [];
    if (wings) {
      for (const sx of [-1, 1]) {
        const wg = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshStandardMaterial({ color: 0xdff6ff, transparent: true, opacity: 0.75, roughness: 0.2 }));
        wg.scale.set(w * 0.5, w * 0.28, 0.5);
        wingL.push([wg, sx]);
        inner.add(wg);
      }
    }
    // hands (for hanging / stairs)
    const hands = [];
    for (const sx of [-1, 1]) {
      const hd = new THREE.Mesh(new THREE.SphereGeometry(w * 0.14, 12, 10), std(top));
      outline(hd, 1.15);
      hd.visible = false;
      inner.add(hd);
      hands.push(hd);
    }
    root.userData = { mouth, mouthO, w, h, inner, body, belly, bodyMat, eyes, eyeSides, feet, sprout: sproutG, petals: petalG, wingL, hands, mats, opts };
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
    u.feet[0].position.set(fL[0], fL[1], 3); u.feet[1].position.set(fR[0], fR[1], 3);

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

  getActor(ent, builder) {
    const T = this.t3;
    let a = T.actors.get(ent);
    if (!a) {
      a = builder();
      T.actorRoot.add(a);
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

    // Player
    {
      const w = WC.playerWidth, h = WC.playerHeight;
      const a = this.getActor('player', () => this.makeBlob({ w, h, top: 'rgb(64,224,115)', bot: 'rgb(23,158,71)', foot: 'rgb(18,128,58)', stroke: 'rgb(15,77,38)' }));
      const u = a.userData;
      a.visible = !!p.visible;
      const hanging = p.state === 'hanging';
      const fl = this.playerFlags();
      const walkHop = (p.grounded && Math.abs(p.vx) > 1 && !hanging) ? Math.abs(Math.sin(p.walkCycle)) * 2.6 : 0;
      const jitter = fl.lowGrip ? Math.sin(t * 42) * 1.05 : 0;
      a.position.set(p.x + w / 2 + jitter, p.y + walkHop + oyOld, 0);
      a.scale.setScalar(p.appearScale);
      // face direction (smoothed) + a bit of 3/4 turn
      const targetYaw = p.onStairs ? 0 : (hanging ? 0.15 * p.facing : p.facing * 0.42);
      T.pYaw = (T.pYaw || 0) + (targetYaw - (T.pYaw || 0)) * 0.22;
      u.inner.rotation.set(0, T.pYaw, -p.lean * 1.0, 'YXZ');
      u.inner.position.set(0, 0, 0);
      if (hanging) { u.inner.position.y = 0; }
      this.fitBlob(a, p.sqX, p.sqY);
      const flashRed = (p.redFlash > 0 && Math.floor(t * 24) % 2 === 0) || (dying && this.lastDeathReason === 'pitFire');
      const flashGood = p.goodFlash > 0 && !flashRed && !dying;
      this.setBlobColors(a, flashRed ? GFX.COLORS.hurt : (flashGood ? GFX.COLORS.good : GFX.COLORS.green));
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
      a.scale.setScalar(scale);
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

    // Remove actors no longer present
    for (const [ent, a] of T.actors) {
      if (a.userData.seen !== T.frameId) {
        T.actorRoot.remove(a);
        a.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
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
      if (!g) { g = this.build3DWorld(w); T.scene.add(g); T.worlds.set(w, g); }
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
        if (pit._light3) pit._light3.intensity = (hz.state === 'idle' ? 1.0 : 2.2) + 0.4 * Math.sin(t * 11);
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
      if (w._flag3) {
        const f = w._flag3, pos = f.geometry.attributes.position;
        if (!f.userData.base) f.userData.base = Float32Array.from(pos.array);
        const b = f.userData.base;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(t * 5 - b[i * 3] * 0.22) * 3 * (b[i * 3] / 30));
        pos.needsUpdate = true;
        f.geometry.computeVertexNormals();
      }
      this.update3DBlades(w);
      if (w._ocean3) this.update3DOcean(w, t);
    };
    if (tr && tr.t < WC.transSinkDur + WC.transDropDur) {
      place(tr.oldWorld, oyOld);
      if (tr.t >= WC.transSinkDur) place(tr.nextWorld, nOy);
    } else {
      place(this.world, 0);
    }
    // drop anything not live
    for (const [w, g] of T.worlds) {
      if (!live.includes(w)) {
        T.scene.remove(g);
        g.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        T.worlds.delete(w);
      }
    }
  },

  /* ---------------- Main 3D draw ---------------- */
  draw3D(ctx, dpr) {
    const T = this.t3;
    if (!T) return;
    T.frameId = (T.frameId || 0) + 1;
    const t = this.gameTime;
    const tr = this.transition;
    const world = this.world;
    let theme = world.skyTheme;
    if (this.skyFade && this.skyFade.t > 0.5) theme = this.skyFade.to;

    // transition offsets (same maths as the 2D renderer)
    let oyOld = 0, nOy = 0;
    if (tr && tr.t < WC.transSinkDur + WC.transDropDur) {
      oyOld = -easeInCubic(tr.t / 0.8) * 560;
      if (tr.t >= WC.transSinkDur) nOy = (1 - easeOutBack((tr.t - WC.transSinkDur) / WC.transDropDur)) * 560;
    }

    // Sky + far scenery (rebuild only when theme changes)
    if (T.skyKey !== theme) {
      T.skyKey = theme;
      if (T.skyTex) T.skyTex.dispose();
      T.skyTex = this.skyTexture(theme);
      T.scene.background = T.skyTex;
      T.scene.remove(T.scenery);
      T.scenery.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      T.scenery = this.buildSceneryFor(theme);
      T.scene.add(T.scenery);
      T.scene.fog = new THREE.Fog(col(theme.bottom), 900, 2200);
      const night = theme.stars;
      T.hemi.intensity = night ? 0.55 : 0.95;
      T.hemi.color.set(night ? 0x9aa6ff : 0xdff2ff);
      T.sun.intensity = night ? 0.8 : 1.55;
      T.sun.color.set(night ? 0xaab8ff : 0xffffff);
    }
    // drifting clouds / motes
    if (T.clouds) this.clouds.forEach((c, i) => T.clouds[i].position.set(c.x + this.parallaxX * 0.3 - 80, c.y + 40, -380 - i * 22));
    if (T.motes) this.motes.forEach((m, i) => {
      T.motes[i].position.x = m.bx + Math.sin(t * m.sp + m.ph) * m.ax;
      T.motes[i].position.y = m.by + Math.cos(t * m.sp * 0.8 + m.ph) * m.ay;
      T.motes[i].material.opacity = 0.28 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.2 + m.ph));
    });

    this.update3DWorlds(oyOld, nOy);
    this.updateActors3D(oyOld);

    // Camera: modest follow + elevated 3/4 view looking down at the play field
    const px = this.p.x + WC.playerWidth / 2;
    const tx = W / 2 + (px - W / 2) * 0.55;
    T.camX += (tx - T.camX) * Math.min(1, 0.06 * 60 * 0.016 * 1.0);
    const dist = (H / 2) / Math.tan(THREE.MathUtils.degToRad(D3.fov / 2)) * 0.80;
    const cam = T.camera;
    const sh = this.shake > 0.1 ? this.shake : 0;
    cam.position.set(T.camX + rand(-sh, sh), H / 2 + 90 + rand(-sh, sh), dist + 110);
    cam.lookAt(T.camX, H / 2 - 25, 0);
    cam.updateMatrixWorld();
    // sun follows camera for shadows
    T.sun.position.set(T.camX - 220, 640, 400);
    T.sun.target.position.set(T.camX, 80, 0);

    T.renderer.render(T.scene, cam);

    // 2D overlay: map the z=0 plane onto the canvas so particles/weather/badges line up with the 3D scene
    const cw = W * dpr, ch = H * dpr;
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
    this.drawWeather(ctx);
    this.drawFx(ctx);
    for (const b of this.blackHoles) this.drawBlackHole(ctx, b);
    this.drawBadges(ctx);
    ctx.restore();
  },
});
