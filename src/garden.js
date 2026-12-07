import * as THREE from 'three';
import { FX3 } from './render3d_fx.js';
import { render3dMethods } from './render3d.js';
import { lanternMethods } from './lantern.js';
import { GFX } from './gfx.js';
import { clamp, easeOutBack } from './level.js';

/* Little Green Man — "庭園漫步" (Garden Walk) mode.
   A relaxed top-down / 3-quarter-view mode: wander a Japanese-style garden, gently shoo away the wandering reds with a spin,
   collect coins and pay them into build pads to grow the garden. Own scene + renderer + HUD; the side-scrolling game is untouched.
   World units match the main game (a character is 28 x 34). Ground is the y = 0 plane; x to the right, z toward the camera. */

const BOUND = { rx: 860, rz: 640 };                    // walkable ellipse
const WALK = { rx: BOUND.rx * 1.3, rz: BOUND.rz * 1.3 };   // outer limit of the invisible wall: boulders and trees block, the gaps between them are open
const POND = { x: -430, z: -40, r: 125 };
const SHRINE = { x: 0, z: -340 };
const START = { x: 0, z: 300 };
const PATH_PTS = [[0, 380], [45, 230], [-25, 70], [35, -90], [0, -262]];
const PADS = [
  { id: 'flowers', x: -190, z: 130, cost: 5, label: '花圃' },
  { id: 'lantern', x: 190, z: 70, cost: 10, label: '石燈籠' },
  { id: 'tree', x: 350, z: -170, cost: 15, label: '櫻花樹' },
  { id: 'bridge', x: -300, z: 190, cost: 20, label: '拱橋' },
  { id: 'koi', x: -440, z: -250, cost: 25, label: '錦鯉' },
];
const SAVE_KEY = 'lgm.garden';
// little friends join as the total coins earned grows; they follow you and help chop trees / shoo reds / fetch coins
const FRIEND_AT = [12, 35, 70];
const FRIENDS = [
  { top: 'rgb(143,247,199)', bot: 'rgb(56,204,158)', stroke: 'rgb(20,107,77)' },
  { top: 'rgb(184,235,255)', bot: 'rgb(122,184,252)', stroke: 'rgb(46,87,168)' },
  { top: 'rgb(255,209,184)', bot: 'rgb(250,138,148)', stroke: 'rgb(143,46,66)' },
];

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();
function setInst(mesh, i, x, y, z, sx, sy, sz, ry = 0) {
  _p.set(x, y, z); _q.setFromEuler(_e.set(0, ry, 0)); _s.set(sx, sy, sz);
  mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
}
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o });
const SPH = new THREE.SphereGeometry(1, 14, 10);
const SPH_S = new THREE.SphereGeometry(1, 8, 6);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const ICO = new THREE.IcosahedronGeometry(1, 1);

export class Garden {
  constructor(game, audio) {
    this.game = game; this.audio = audio;
    this.active = false; this.mode3d = true; this.ready = false;
    this.gameTime = 0; this.p = { alpha: 1 };          // fields the borrowed character-animation methods read
    this._tintC = null;
    this.keys = { up: 0, down: 0, left: 0, right: 0 };
    this.stick = { x: 0, y: 0 };
    this.view = { w: 960, h: 540, portrait: false };
    this.canvas = document.getElementById('garden-canvas');
    this.hud = document.getElementById('garden-hud');
    this.elCoins = document.getElementById('gh-coins');
    this.elProg = document.getElementById('gh-prog');
    this.elPal = document.getElementById('gh-pal');
    this.elTip = document.getElementById('gh-tip');
    this.load();
  }
  get lantern3d() { return this.game.lantern3d; }
  get character() { return this.game.character; }
  lantern3dReady() { return this.game.lantern3dReady(); }

  /* ---------------- Save ---------------- */
  load() {
    this.coins = 0; this.paid = {}; this.built = {}; this.felled = []; this.earned = 0;
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (s) { this.coins = s.coins | 0; this.paid = s.paid || {}; this.built = s.built || {}; this.felled = s.felled || []; this.earned = s.earned | 0; }
    } catch (e) { /* ignore */ }
  }
  save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ coins: this.coins, paid: this.paid, built: this.built, felled: this.felled, earned: this.earned })); } catch (e) { /* ignore */ } }
  resetSave() { this.coins = 0; this.paid = {}; this.built = {}; this.felled = []; this.earned = 0; this.save(); }

  /* ---------------- Lifecycle ---------------- */
  enter(pxW, pxH, portrait, mode3d) {
    if (!this.ready) this.init(pxW, pxH, portrait);
    this.active = true;
    this.canvas.style.display = 'block';
    this.hud.classList.remove('hidden');
    this.resize(pxW, pxH, portrait);
    this.set3D(mode3d);
    this.tipT = 9; this.elTip.style.opacity = 1;
    this.syncHud(true);
  }
  exit() {
    this.active = false;
    this.canvas.style.display = 'none';
    this.hud.classList.add('hidden');
    this.keys = { up: 0, down: 0, left: 0, right: 0 }; this.stick = { x: 0, y: 0 };
  }
  set3D(on) {
    this.mode3d = !!on;
    if (!this.ready) return;
    this.sun.castShadow = this.mode3d && !this.noShadow;
    this.scene.fog = this.mode3d ? this.fog : null;
    this.rebuildCam();
  }
  resize(pxW, pxH, portrait) {
    this.view = { w: pxW, h: pxH, portrait: !!portrait };
    if (!this.ready) return;
    this.renderer.setSize(pxW, pxH, false);
    this.rebuildCam();
  }
  rebuildCam() {
    const a = this.view.w / this.view.h;
    this.cam = this.mode3d ? new THREE.PerspectiveCamera(30, a, 20, 4000) : new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 4000);
    this.camOrtho = !this.mode3d;
  }

  /* ---------------- Input ---------------- */
  key(code, down) {
    const m = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' }[code];
    if (m) this.keys[m] = down ? 1 : 0;
    if (code === 'Space' && down) this.spin();
  }
  setStick(x, y) { this.stick.x = x; this.stick.y = y; }
  inputVec() {
    let x = this.keys.right - this.keys.left + this.stick.x, z = this.keys.down - this.keys.up + this.stick.y;
    const l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    return [x, z];
  }
  sfx(name, ...a) { try { this.audio[name](...a); } catch (e) { /* audio not ready */ } }

  /* ---------------- Scene ---------------- */
  init(pxW, pxH, portrait) {
    this.view = { w: pxW, h: pxH, portrait: !!portrait };
    const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(1);
    renderer.setSize(pxW, pxH, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0xcfe7e6);
    this.fog = new THREE.Fog(0xcfe7e6, 1100, 2600);
    scene.fog = this.fog;
    scene.add(new THREE.HemisphereLight(0xeaf4ff, 0xd9c2a2, 1.0));
    const sun = this.sun = new THREE.DirectionalLight(0xfff0d8, 1.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
    const sc = sun.shadow.camera; sc.left = -520; sc.right = 520; sc.top = 520; sc.bottom = -520; sc.near = 50; sc.far = 1800;
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 1.0;
    scene.add(sun, sun.target);
    this.rnd = rng(20260607);
    this.obstacles = [];
    this.updaters = [];
    this.buildGround();
    this.buildPath();
    this.buildPond();
    this.buildShrine();
    this.buildTrees();
    for (const T of this.choppable) if (this.felled.includes(T.i)) { T.state = 'done'; T.obs.r = -100; this.writeTree(T, 0, 0); this.makePatch(T, true); }
    this.buildFlowers();
    this.buildPads();
    this.initParticles();
    this.initButterflies();
    this.actors = new THREE.Group(); scene.add(this.actors);
    this.P = { x: START.x, z: START.z, vx: 0, vz: 0, yaw: 0, cycle: 0, spinT: 0, spinCd: 0, hurtT: 0, y: 0, tinted: false };
    this.camT = { x: START.x, z: START.z };
    this.reds = []; this.coinList = []; this.golds = [];
    this.redTimer = 1.5; this.goldTimer = 5; this.slowT = 0;
    this.rings = [];
    this.friends = []; this.helpT = 0;
    for (let i = 0; i < FRIEND_AT.length; i++) if (this.earned >= FRIEND_AT[i]) this.spawnFriend(i, true);
    for (const id of Object.keys(this.built)) if (this.built[id]) this.buildItem(id, true);
    this.rebuildCam();
    this.set3D(this.mode3d);
    this.ready = true;
  }

  buildGround() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    g.fillStyle = '#86c155'; g.fillRect(0, 0, 256, 256);
    const r = rng(7);
    for (let i = 0; i < 420; i++) {      // blobs are drawn wrapped around the edges so the texture tiles seamlessly
      g.fillStyle = r() < 0.55 ? 'rgba(168,214,98,0.28)' : 'rgba(96,160,70,0.22)';
      const bx = r() * 256, by = r() * 256, br = 5 + r() * 22;
      for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { g.beginPath(); g.arc(bx + ox, by + oy, br, 0, 7); g.fill(); }
    }
    for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(206,232,120,0.35)'; g.fillRect(r() * 254, r() * 251, 2, 5); }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(16, 16); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), std(0xffffff, { map: tex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    this.scene.add(ground);
  }

  buildPath() {
    const curve = this.pathCurve = new THREE.CatmullRomCurve3(PATH_PTS.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const N = 90, W = 52, r = rng(11);
    const pos = [], idx = [];
    this.pathPts = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, p = curve.getPointAt(t), tg = curve.getTangentAt(t);
      const nx = -tg.z, nz = tg.x, w = W * (0.9 + r() * 0.25);
      pos.push(p.x + nx * w, 0.2, p.z + nz * w, p.x - nx * w, 0.2, p.z - nz * w);
      this.pathPts.push([p.x, p.z]);
      if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const ribbon = new THREE.Mesh(geo, std(0xdcc38c, { side: THREE.DoubleSide, roughness: 1 }));
    ribbon.receiveShadow = true; this.scene.add(ribbon);
    // cobblestones
    const stones = [];
    const len = curve.getLength();
    for (let d = 0; d < len; d += 15) {
      const t = d / len, p = curve.getPointAt(t), tg = curve.getTangentAt(t);
      for (let k = -2; k <= 2; k++) {
        const lat = k * 19 + (r() - 0.5) * 7, ax = p.x + -tg.z * lat + (r() - 0.5) * 5, az = p.z + tg.x * lat + (r() - 0.5) * 5;
        stones.push([ax, az, 9 + r() * 4.5, r() * 6, r()]);
      }
    }
    const inst = new THREE.InstancedMesh(CYL, std(0xffffff, { roughness: 0.95 }), stones.length);
    const cols = [0xeed9a8, 0xdcc593, 0xcfb582, 0xe6d2a0];
    stones.forEach(([x, z, rad, ry, c], i) => {
      setInst(inst, i, x, 1.0, z, rad, 2, rad * (0.8 + c * 0.3), ry);
      inst.setColorAt(i, new THREE.Color(cols[Math.floor(c * 4)]));
    });
    inst.receiveShadow = true; this.scene.add(inst);
  }

  distPath(x, z) {
    let best = 1e9;
    for (const [px, pz] of this.pathPts) best = Math.min(best, Math.hypot(x - px, z - pz));
    return best;
  }

  buildPond() {
    const water = new THREE.Mesh(new THREE.CircleGeometry(POND.r, 40), std(0x56b0dc, { roughness: 0.15, metalness: 0.05 }));
    water.rotation.x = -Math.PI / 2; water.position.set(POND.x, 0.5, POND.z); water.receiveShadow = true;
    this.scene.add(water);
    const rim = new THREE.Mesh(new THREE.RingGeometry(POND.r - 2, POND.r + 8, 40), std(0xcdbf9c));
    rim.rotation.x = -Math.PI / 2; rim.position.set(POND.x, 0.45, POND.z); this.scene.add(rim);
    const shine = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.set(POND.x + (i - 1.5) * 24, 0.7, POND.z + ((i * 37) % 60) - 30); this.scene.add(m); shine.push(m);
    }
    this.updaters.push((dt) => { shine.forEach((m, i) => { const k = (this.gameTime * 0.35 + i * 0.27) % 1; m.scale.setScalar(4 + k * 26); m.material.opacity = 0.35 * (1 - k); }); });
    // rocks around the pond
    const r = rng(23), rocks = new THREE.InstancedMesh(ICO, std(0x9a9a92, { roughness: 1 }), 18);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + r() * 0.2, rr = POND.r + 6 + r() * 12, s = 9 + r() * 12;
      setInst(rocks, i, POND.x + Math.cos(a) * rr, s * 0.35, POND.z + Math.sin(a) * rr, s, s * 0.7, s * 0.9, r() * 6);
      rocks.setColorAt(i, new THREE.Color().setHSL(0.1, 0.05, 0.5 + r() * 0.14));
    }
    rocks.castShadow = rocks.receiveShadow = true; this.scene.add(rocks);
    // decorative stone lantern near the pond
    const sl = this.stoneLantern(); sl.position.set(POND.x + 150, 0, POND.z + 95); this.scene.add(sl);
    this.obstacles.push({ x: sl.position.x, z: sl.position.z, r: 12 });
  }

  stoneLantern() {
    const g = new THREE.Group(), stone = std(0xb9b7ac, { roughness: 1 });
    const add = (geo, mat, x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    add(CYL, stone, 0, 3, 0, 9, 6, 9);
    add(CYL, stone, 0, 14, 0, 3.4, 16, 3.4);
    add(CYL, stone, 0, 24, 0, 8, 3, 8);
    const light = add(BOX, std(0xffe3a0, { emissive: 0xffc15a, emissiveIntensity: 0.9 }), 0, 30, 0, 8, 8, 8);
    const roof = add(new THREE.ConeGeometry(1, 1, 4), stone, 0, 39, 0, 11, 8, 11); roof.rotation.y = Math.PI / 4;
    add(SPH_S, stone, 0, 44.5, 0, 2.6, 2.6, 2.6);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: FX3.glowTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
    glow.scale.set(60, 60, 1); glow.position.y = 30; g.add(glow);
    g.userData.light = light;
    return g;
  }

  buildShrine() {
    const g = new THREE.Group(); g.position.set(SHRINE.x, 0, SHRINE.z);
    const stone = std(0xb7b2a2, { roughness: 1 }), wall = std(0xe9dcc0), wood = std(0x7a4a2b), slate = std(0x3e4a69, { roughness: 0.7 }), red = std(0xc23a3a);
    const add = (geo, mat, x, y, z, sx, sy, sz, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    add(BOX, stone, 0, 5, 0, 190, 10, 140);                       // platform
    add(BOX, stone, 0, 3, 78, 70, 6, 24);                         // step
    add(BOX, wall, 0, 38, 0, 120, 56, 92);                        // ground floor
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(BOX, wood, sx * 60, 38, sz * 46, 7, 58, 7);
    add(BOX, wood, 0, 12, 46, 120, 5, 6);
    add(BOX, std(0x5a3a22), 0, 28, 47, 28, 40, 3);               // door
    const cone = new THREE.ConeGeometry(1, 1, 4);
    add(cone, slate, 0, 76, 0, 128, 26, 108, Math.PI / 4);        // lower roof (flared)
    add(BOX, wall, 0, 100, 0, 70, 34, 56);                        // upper floor
    add(BOX, red, 0, 100, 29, 72, 3, 3);
    add(cone, slate, 0, 130, 0, 82, 26, 70, Math.PI / 4);
    add(SPH_S, std(0xe8c14a, { metalness: 0.4, roughness: 0.4 }), 0, 148, 0, 4, 4, 4);
    add(CYL, std(0xe8c14a), 0, 154, 0, 1.2, 14, 1.2);
    for (const [x, y, z] of [[-52, 62, 62], [52, 62, 62], [-34, 90, 36], [34, 90, 36]]) {  // paper lanterns
      add(SPH, std(0xfff4dc, { emissive: 0xffe0a0, emissiveIntensity: 0.55 }), x, y, z, 6, 7.5, 6);
      add(CYL, red, x, y + 7, z, 3.2, 1.6, 3.2);
    }
    for (const sx of [-1, 1]) {                                   // banners
      add(CYL, std(0xc9a44a), sx * 100, 40, 62, 1.6, 80, 1.6);
      add(BOX, red, sx * 100 + sx * 9, 60, 62, 16, 38, 1.2);
      add(BOX, std(0x2a2f48), sx * 100 + sx * 9, 36, 62, 16, 6, 1.4);
    }
    this.scene.add(g);
    this.obstacles.push({ x: SHRINE.x, z: SHRINE.z, r: 92 }, { x: SHRINE.x - 62, z: SHRINE.z, r: 56 }, { x: SHRINE.x + 62, z: SHRINE.z, r: 56 });
  }

  tooClose(x, z, list, d) { for (const o of list) if (Math.hypot(x - o[0], z - o[1]) < d) return true; return false; }

  buildTrees() {
    const r = this.rnd;
    const keep = [[START.x, START.z, 110], [SHRINE.x, SHRINE.z, 175], [POND.x, POND.z, POND.r + 60], ...PADS.map((p) => [p.x, p.z, 85])];
    const trees = [];
    const ok = (x, z, sp) => {
      for (const [kx, kz, kr] of keep) if (Math.hypot(x - kx, z - kz) < kr) return false;
      if (this.distPath(x, z) < 78) return false;
      for (const t of trees) if (Math.hypot(x - t.x, z - t.z) < sp) return false;
      return true;
    };
    for (let i = 0, tries = 0; i < 40 && tries < 900; tries++) {
      const a = r() * Math.PI * 2, k = Math.sqrt(r()) * 0.93;
      const x = Math.cos(a) * BOUND.rx * k, z = Math.sin(a) * BOUND.rz * k;
      if (ok(x, z, 78)) { trees.push({ x, z, s: 0.9 + r() * 0.5, c: r() }); i++; }
    }
    for (let i = 0; i < 64; i++) {                                   // dense ring just outside the walkable area
      const a = (i / 64) * Math.PI * 2 + r() * 0.06, k = 1.02 + r() * 0.22;
      trees.push({ x: Math.cos(a) * BOUND.rx * k, z: Math.sin(a) * BOUND.rz * k, s: 1.1 + r() * 0.6, c: r(), outer: true });
    }
    const n = trees.length;
    const trunks = new THREE.InstancedMesh(CYL, std(0x7b5233), n);
    const leaves = new THREE.InstancedMesh(ICO, std(0xffffff, { roughness: 0.8 }), n * 4);
    const cherry = [0xf5a9c4, 0xf08db0, 0xffc3d6], maple = [0xc8403a, 0xd9553c], green = [0x5fae4a, 0x4f9a43, 0x74b955];
    this.choppable = [];
    this.treeMeshes = { trunks, leaves };
    trees.forEach((t, i) => {
      const s = t.s * 1.1;
      setInst(trunks, i, t.x, 17 * s, t.z, 4.6 * s, 34 * s, 4.6 * s);
      const pal = t.c < 0.45 ? cherry : (t.c < 0.65 ? maple : green);
      for (let k = 0; k < 4; k++) {
        const a = k * 1.7 + t.x, rr = k === 3 ? 0 : 11 * s, rad = (k === 3 ? 20 : 17) * s;
        setInst(leaves, i * 4 + k, t.x + Math.cos(a) * rr, (k === 3 ? 56 : 42 + k * 5) * s, t.z + Math.sin(a) * rr, rad, rad * 0.86, rad);
        leaves.setColorAt(i * 4 + k, new THREE.Color(pal[(i + k) % pal.length]));
      }
      if (t.outer) this.obstacles.push({ x: t.x, z: t.z, r: 8 * s });
      else {
        const obs = { x: t.x, z: t.z, r: 9 * s };
        this.obstacles.push(obs);
        const leafP = [];
        for (let k = 0; k < 4; k++) { const a = k * 1.7 + t.x, rr = k === 3 ? 0 : 11 * s, rad = (k === 3 ? 20 : 17) * s; leafP.push([t.x + Math.cos(a) * rr, (k === 3 ? 56 : 42 + k * 5) * s, t.z + Math.sin(a) * rr, rad]); }
        this.choppable.push({ i, x: t.x, z: t.z, s, obs, r0: obs.r, leafP, hp: 3, state: 'alive', t: 0, shake: 0, col: pal[i % pal.length] });
      }
    });
    trunks.castShadow = leaves.castShadow = true; trunks.receiveShadow = leaves.receiveShadow = true;
    this.scene.add(trunks, leaves);
    // boulders along the rim
    const rocks = new THREE.InstancedMesh(ICO, std(0xa6a69c, { roughness: 1 }), 46);
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2, k = 0.99 + r() * 0.05, s = 14 + r() * 14;
      setInst(rocks, i, Math.cos(a) * BOUND.rx * k, s * 0.4, Math.sin(a) * BOUND.rz * k, s * 1.2, s * 0.8, s, r() * 6);
      this.obstacles.push({ x: Math.cos(a) * BOUND.rx * k, z: Math.sin(a) * BOUND.rz * k, r: s });
      rocks.setColorAt(i, new THREE.Color().setHSL(0.11, 0.06, 0.52 + r() * 0.12));
    }
    rocks.castShadow = rocks.receiveShadow = true; this.scene.add(rocks);
  }

  buildFlowers() {
    const r = rng(99), N = 380, M = 520;
    const heads = new THREE.InstancedMesh(SPH_S, std(0xffffff, { roughness: 0.6 }), N);
    const tufts = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 3), std(0xffffff, { roughness: 1 }), M);
    const fc = [0xff9ec0, 0xffffff, 0xffe27a, 0xb6a2ff, 0xff8f8f];
    const centers = []; for (let i = 0; i < 16; i++) centers.push([(r() - 0.5) * BOUND.rx * 1.7, (r() - 0.5) * BOUND.rz * 1.7]);
    const place = (cx, cz, spread) => { for (let t = 0; t < 12; t++) { const a = r() * 7, d = Math.sqrt(r()) * spread, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (this.distPath(x, z) > 62 && Math.hypot(x - POND.x, z - POND.z) > POND.r + 14 && Math.hypot(x - SHRINE.x, z - SHRINE.z) > 130 && !this.tooClose(x, z, PADS.map((p) => [p.x, p.z]), 46)) return [x, z]; } return null; };
    let n = 0;
    for (let i = 0; i < N; i++) {
      const c = centers[i % centers.length], p = place(c[0], c[1], 70);
      if (!p) { setInst(heads, i, 0, -50, 0, 0.01, 0.01, 0.01); continue; }
      setInst(heads, i, p[0], 4.2, p[1], 2.2, 2.2, 2.2); heads.setColorAt(i, new THREE.Color(fc[Math.floor(r() * fc.length)])); n++;
    }
    for (let i = 0; i < M; i++) {
      const a = r() * 7, k = Math.sqrt(r()), x = Math.cos(a) * BOUND.rx * k, z = Math.sin(a) * BOUND.rz * k;
      if (this.distPath(x, z) < 60 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 8) { setInst(tufts, i, 0, -50, 0, 0.01, 0.01, 0.01); continue; }
      const h = 5 + r() * 6;
      setInst(tufts, i, x, h / 2, z, 2.2, h, 2.2, r() * 3); tufts.setColorAt(i, new THREE.Color().setHSL(0.25 + r() * 0.04, 0.55, 0.38 + r() * 0.12));
    }
    this.scene.add(heads, tufts);
  }

  /* ---------------- Build pads + buildings ---------------- */
  padTexture(pad) {
    const S = 128, cv = pad.cv || (pad.cv = document.createElement('canvas'));
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, S, S);
    g.fillStyle = 'rgba(40,86,34,0.55)'; g.fillRect(8, 8, S - 16, S - 16);
    g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 7; g.lineCap = 'round';
    for (const [cx, cy, dx, dy] of [[10, 10, 1, 1], [S - 10, 10, -1, 1], [10, S - 10, 1, -1], [S - 10, S - 10, -1, -1]]) {
      g.beginPath(); g.moveTo(cx + dx * 26, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + dy * 26); g.stroke();
    }
    const left = Math.max(0, pad.cost - (this.paid[pad.id] || 0));
    g.fillStyle = '#fff'; g.font = '700 54px Fredoka, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.4)'; g.shadowBlur = 4;
    g.fillText(String(left), S / 2, S / 2 - 8);
    g.shadowBlur = 0;
    g.fillStyle = '#f4b92a'; g.strokeStyle = '#a56a0e'; g.lineWidth = 3;
    g.beginPath(); g.arc(S / 2, S - 30, 12, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#ffe27a'; g.beginPath(); g.arc(S / 2, S - 30, 6, 0, 7); g.fill();
    if (!pad.tex) { pad.tex = new THREE.CanvasTexture(cv); pad.tex.colorSpace = THREE.SRGBColorSpace; }
    pad.tex.needsUpdate = true;
  }

  buildPads() {
    this.padMeshes = {};
    for (const pad of PADS) {
      if (this.built[pad.id]) continue;
      this.padTexture(pad);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(64, 64), new THREE.MeshBasicMaterial({ map: pad.tex, transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.set(pad.x, 0.9, pad.z);
      this.scene.add(m); this.padMeshes[pad.id] = m;
    }
  }

  buildItem(id, instant) {
    const pad = PADS.find((p) => p.id === id), g = new THREE.Group();
    const add = (geo, mat, x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    if (id === 'flowers') {
      g.position.set(pad.x, 0, pad.z);
      add(CYL, std(0x8d6a4a), 0, 2, 0, 44, 4, 44);
      add(CYL, std(0x6a4a32), 0, 3, 0, 40, 4, 40);
      const r = rng(5), cs = [0xff9ec0, 0xffe27a, 0xffffff, 0xb6a2ff, 0xff8f8f];
      for (let i = 0; i < 46; i++) {
        const a = r() * 7, d = Math.sqrt(r()) * 34;
        add(SPH_S, std(cs[i % cs.length], { roughness: 0.6 }), Math.cos(a) * d, 7 + r() * 3, Math.sin(a) * d, 3.2, 3.2, 3.2);
        add(CYL, std(0x4b9a3e), Math.cos(a) * d, 3.5, Math.sin(a) * d, 0.6, 7, 0.6);
      }
      this.obstacles.push({ x: pad.x, z: pad.z, r: 16 });
      this.flowerBed = pad;
    } else if (id === 'lantern') {
      const sl = this.stoneLantern(); g.add(sl); g.position.set(pad.x, 0, pad.z);
      this.obstacles.push({ x: pad.x, z: pad.z, r: 12 });
    } else if (id === 'tree') {
      g.position.set(pad.x, 0, pad.z);
      add(CYL, std(0x7b5233), 0, 24, 0, 7.5, 48, 7.5);
      const cs = [0xf5a9c4, 0xf08db0, 0xffc3d6, 0xf5a9c4];
      [[0, 66, 0, 30], [17, 52, 6, 22], [-16, 54, -4, 22], [4, 50, -17, 20]].forEach(([x, y, z, rad], i) => add(ICO, std(cs[i], { roughness: 0.8 }), x, y, z, rad, rad * 0.85, rad));
      this.obstacles.push({ x: pad.x, z: pad.z, r: 11 });
    } else if (id === 'bridge') {
      g.position.set(POND.x, 0, POND.z);
      const span = POND.r * 2 + 36, segs = 11, wood = std(0x9d6e3e), red = std(0xc23a3a);
      for (let i = 0; i < segs; i++) {
        const u = (i / (segs - 1)) * 2 - 1, u2 = ((i + 0.5) / (segs - 1)) * 2 - 1;
        const x = u * span / 2, y = this.bridgeY(POND.x + x), slope = Math.atan2(this.bridgeY(POND.x + x + 4) - this.bridgeY(POND.x + x - 4), 8);
        const pl = add(BOX, wood, x, y + 2, 0, span / (segs - 1) + 1.5, 3.5, 44); pl.rotation.z = slope;
        for (const sz of [-21, 21]) { const rl = add(BOX, red, x, y + 12, sz, span / (segs - 1) + 1, 2.2, 2.2); rl.rotation.z = slope; add(BOX, red, x, y + 6, sz, 2.2, 10, 2.2); }
        void u2;
      }
    } else if (id === 'koi') {
      g.position.set(POND.x, 0, POND.z);
      const fish = [];
      [[0xff7a3c, 52, 0.55], [0xffffff, 80, -0.4], [0xffb02e, 36, 0.8], [0xff5a4a, 66, -0.65]].forEach(([c, rad, sp], i) => {
        const f = new THREE.Group();
        const b = new THREE.Mesh(SPH, std(c, { roughness: 0.4 })); b.scale.set(9, 3, 3.6); f.add(b);
        const t = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 3), std(c)); t.rotation.z = Math.PI / 2; t.position.x = -10; t.scale.set(4, 6, 1); f.add(t);
        f.position.y = 1.3; g.add(f); fish.push({ f, rad, sp, ph: i * 1.7 });
      });
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3 + 0.4, d = 30 + i * 17;
        add(CYL, std(0x5fae4a), Math.cos(a) * d, 1.1, Math.sin(a) * d, 12, 0.8, 12);
        if (i % 2 === 0) add(SPH_S, std(0xffb6d0), Math.cos(a) * d + 2, 3, Math.sin(a) * d, 3.4, 2.4, 3.4);
      }
      g.userData.anim = (t) => fish.forEach(({ f, rad, sp, ph }) => { const a = t * sp + ph; f.position.x = Math.cos(a) * rad; f.position.z = Math.sin(a) * rad * 0.9; f.rotation.y = -a + (sp > 0 ? -Math.PI / 2 : Math.PI / 2); });
    }
    this.scene.add(g);
    this.items = this.items || {}; this.items[id] = g;
    if (!instant) { g.scale.setScalar(0.001); g.userData.pop = 0; }
    if (this.padMeshes && this.padMeshes[id]) { this.scene.remove(this.padMeshes[id]); delete this.padMeshes[id]; }
    if (id === 'flowers' || id === 'koi' || id === 'lantern') this.moreButterflies();
  }

  bridgeY(x) { const u = (x - POND.x) / (POND.r + 20); return Math.abs(u) >= 1 ? 0 : 17 * (1 - u * u); }

  /* ---------------- Particles + critters ---------------- */
  initParticles() {
    const N = 360;
    this.pp = { n: N, pos: new Float32Array(N * 3), col: new Float32Array(N * 3), base: new Float32Array(N * 3), v: new Float32Array(N * 3), life: new Float32Array(N), max: new Float32Array(N), g: new Float32Array(N), i: 0 };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pp.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pp.col, 3));
    this.ppPoints = new THREE.Points(geo, new THREE.PointsMaterial({ size: 7, map: FX3.starTex(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.ppPoints.frustumCulled = false; this.scene.add(this.ppPoints);
    for (let i = 0; i < N; i++) this.pp.pos[i * 3 + 1] = -999;
    // drifting petals
    const M = 150; this.petals = { n: M, pos: new Float32Array(M * 3), ph: new Float32Array(M) };
    const r = rng(3);
    for (let i = 0; i < M; i++) { this.petals.pos[i * 3] = (r() - 0.5) * 1100; this.petals.pos[i * 3 + 1] = r() * 240; this.petals.pos[i * 3 + 2] = (r() - 0.5) * 800; this.petals.ph[i] = r() * 6; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(this.petals.pos.slice(), 3));
    this.petalPts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 4.2, color: 0xffb6cf, transparent: true, opacity: 0.9, depthWrite: false }));
    this.petalPts.frustumCulled = false; this.scene.add(this.petalPts);
  }
  burst(x, y, z, n, color, speed = 70, up = 60, grav = 150) {
    const P = this.pp, c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = P.i = (P.i + 1) % P.n, a = Math.random() * 6.283, s = speed * (0.35 + Math.random() * 0.65);
      P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z;
      P.v[i * 3] = Math.cos(a) * s; P.v[i * 3 + 1] = up * (0.4 + Math.random() * 0.8); P.v[i * 3 + 2] = Math.sin(a) * s;
      P.base[i * 3] = c.r; P.base[i * 3 + 1] = c.g; P.base[i * 3 + 2] = c.b;
      P.life[i] = P.max[i] = 0.7 + Math.random() * 0.6; P.g[i] = grav;
    }
  }
  updateParticles(dt) {
    const P = this.pp;
    for (let i = 0; i < P.n; i++) {
      if (P.life[i] <= 0) { P.col[i * 3] = P.col[i * 3 + 1] = P.col[i * 3 + 2] = 0; continue; }
      P.life[i] -= dt; const k = Math.max(0, P.life[i] / P.max[i]);
      P.v[i * 3 + 1] -= P.g[i] * dt;
      P.pos[i * 3] += P.v[i * 3] * dt; P.pos[i * 3 + 1] = Math.max(1, P.pos[i * 3 + 1] + P.v[i * 3 + 1] * dt); P.pos[i * 3 + 2] += P.v[i * 3 + 2] * dt;
      P.col[i * 3] = P.base[i * 3] * k; P.col[i * 3 + 1] = P.base[i * 3 + 1] * k; P.col[i * 3 + 2] = P.base[i * 3 + 2] * k;
    }
    this.ppPoints.geometry.attributes.position.needsUpdate = true; this.ppPoints.geometry.attributes.color.needsUpdate = true;
    // petals drift around the camera target
    const pt = this.petals, arr = this.petalPts.geometry.attributes.position.array, t = this.gameTime, cx = this.camT.x, cz = this.camT.z;
    for (let i = 0; i < pt.n; i++) {
      const o = i * 3;
      pt.pos[o + 1] -= (14 + (i % 5) * 3) * dt; pt.pos[o] += (10 + Math.sin(t * 0.7 + pt.ph[i]) * 14) * dt; pt.pos[o + 2] += Math.cos(t * 0.5 + pt.ph[i]) * 8 * dt;
      if (pt.pos[o + 1] < 0) { pt.pos[o + 1] = 230; }
      let dx = pt.pos[o] - cx; if (dx > 560) pt.pos[o] -= 1120; else if (dx < -560) pt.pos[o] += 1120;
      let dz = pt.pos[o + 2] - cz; if (dz > 420) pt.pos[o + 2] -= 840; else if (dz < -420) pt.pos[o + 2] += 840;
      arr[o] = pt.pos[o]; arr[o + 1] = pt.pos[o + 1]; arr[o + 2] = pt.pos[o + 2];
    }
    this.petalPts.geometry.attributes.position.needsUpdate = true;
  }

  initButterflies() {
    this.flies = [];
    this.flyGroup = new THREE.Group(); this.scene.add(this.flyGroup);
    this.wingGeo = new THREE.PlaneGeometry(6, 5); this.wingGeo.translate(3, 0, 0);
    const r = rng(41);
    for (let i = 0; i < 7; i++) this.addButterfly(r() * 600 - 300, r() * 500 - 150, r);
  }
  addButterfly(cx, cz, r = Math.random) {
    const cols = [0xffd24d, 0xff8fb6, 0xffffff, 0x8fd6ff, 0xc7a0ff];
    const m = new THREE.MeshBasicMaterial({ color: cols[Math.floor(r() * cols.length)], side: THREE.DoubleSide });
    const g = new THREE.Group(), a = new THREE.Mesh(this.wingGeo, m), b = new THREE.Mesh(this.wingGeo, m);
    b.rotation.y = Math.PI; g.add(a, b); this.flyGroup.add(g);
    this.flies.push({ g, a, b, cx, cz, ph: r() * 9, rad: 40 + r() * 60, sp: 0.5 + r() * 0.5 });
  }
  moreButterflies() {
    if (this.flies.length > 16) return;
    const pad = this.flowerBed || PADS[0];
    for (let i = 0; i < 3; i++) this.addButterfly(pad.x, pad.z);
  }
  updateButterflies(dt) {
    const t = this.gameTime;
    for (const f of this.flies) {
      const a = t * f.sp + f.ph;
      f.g.position.set(f.cx + Math.cos(a) * f.rad + Math.sin(a * 2.3) * 12, 16 + Math.sin(a * 1.7) * 6, f.cz + Math.sin(a * 0.9) * f.rad * 0.8);
      f.g.rotation.y = -a + 1.2;
      const fl = Math.sin(t * 18 + f.ph) * 0.9;
      f.a.rotation.z = fl; f.b.rotation.z = -fl;
    }
  }

  /* ---------------- Gameplay ---------------- */
  blocked(x, z) {
    if ((x * x) / (WALK.rx * WALK.rx) + (z * z) / (WALK.rz * WALK.rz) > 1) return true;
    for (const o of this.obstacles) if (Math.hypot(x - o.x, z - o.z) < o.r + 10) return true;
    const dp = Math.hypot(x - POND.x, z - POND.z);
    if (dp < POND.r - 4) { if (!(this.built.bridge && Math.abs(z - POND.z) < 24)) return true; }
    return false;
  }
  moveEntity(e, dx, dz) {
    if (this.blocked(e.x, e.z)) { e.x += dx; e.z += dz; return; }   // already inside something (e.g. a building just grew under you): walk free
    if (!this.blocked(e.x + dx, e.z)) e.x += dx;
    if (!this.blocked(e.x, e.z + dz)) e.z += dz;
  }

  spin() {
    const P = this.P;
    if (!this.active || !P || P.spinCd > 0) return;
    P.spinT = 0.5; P.spinCd = 0.85; this.helpT = 10;   // friends join in the chopping for a while after you spin
    this.sfx('playFlip');
    this.burst(P.x, 8, P.z, 16, 0xffb6cf, 90, 40, 80);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(P.x, 1.2, P.z); this.scene.add(ring);
    this.rings.push({ m: ring, t: 0 });
    for (const r of this.reds) {
      if (r.state === 'tamed') continue;
      if (Math.hypot(r.x - P.x, r.z - P.z) < 82) this.tame(r);
    }
    for (const T of this.choppable) {   // the spin also chops trees: 3 hits fell one; flowers and grass grow in its place
      if (T.state === 'alive' && Math.hypot(T.x - P.x, T.z - P.z) < 66) this.chop(T);
    }
  }
  chop(T) {
    T.hp--; T.shake = 0.38;
    this.sfx('playChop');
    this.burst(T.x, 22, T.z, 10, 0xa8723c, 70, 90, 220);
    this.burst(T.x, 46 * T.s, T.z, 14, T.col, 60, 60, 120);
    if (T.hp <= 0) {
      T.state = 'falling'; T.t = 0; T.obs.r = -100;
      this.sfx('playBossHit');
      this.burst(T.x, 30, T.z, 30, T.col, 110, 120, 160);
      this.dropCoins(T.x, T.z, 3);
      if (!this.felled.includes(T.i)) { this.felled.push(T.i); this.save(); }
    }
  }
  /** Where a tree was felled, a little patch of flowers and grass grows (decoration only: it cannot be chopped). */
  makePatch(T, instant) {
    const g = new THREE.Group(), r = rng(T.i * 131 + 7);
    this.patchMats = this.patchMats || {};
    const mat = (c) => this.patchMats[c] || (this.patchMats[c] = std(c, { roughness: 0.7 }));
    const fc = [0xff9ec0, 0xffe27a, 0xffffff, 0xb6a2ff, 0xff8f8f];
    for (let i = 0; i < 18; i++) {
      const a = r() * 6.283, d = 4 + Math.sqrt(r()) * 32, x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = new THREE.Mesh(SPH_S, mat(fc[Math.floor(r() * fc.length)])); h.position.set(x, 6.4, z); h.scale.setScalar(3.4); g.add(h);
      const st = new THREE.Mesh(CYL, mat(0x4b9a3e)); st.position.set(x, 3.1, z); st.scale.set(0.6, 6.2, 0.6); g.add(st);
    }
    const cone = this.tuftGeo || (this.tuftGeo = new THREE.ConeGeometry(1, 1, 3));
    for (let i = 0; i < 34; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 38, hh = 7 + r() * 7;
      const t = new THREE.Mesh(cone, mat(new THREE.Color().setHSL(0.25 + r() * 0.04, 0.55, 0.38 + r() * 0.12).getHex()));
      t.position.set(Math.cos(a) * d, hh / 2, Math.sin(a) * d); t.scale.set(3, hh, 3); t.rotation.y = r() * 3; g.add(t);
    }
    g.position.set(T.x, 0, T.z); this.scene.add(g); T.patch = g;
    if (instant) T.patchK = 1; else { g.scale.setScalar(0.001); T.patchK = 0; }
  }
  writeTree(T, k, off) {
    const { trunks, leaves } = this.treeMeshes, s = T.s, kk = Math.max(0.0001, k);
    setInst(trunks, T.i, T.x + off * 0.25, 17 * s * kk, T.z, 4.6 * s * kk, 34 * s * kk, 4.6 * s * kk);
    T.leafP.forEach(([x, y, z, rad], j) => setInst(leaves, T.i * 4 + j, T.x + (x - T.x) * kk + off, y * kk, T.z + (z - T.z) * kk, rad * kk, rad * 0.86 * kk, rad * kk));
    trunks.instanceMatrix.needsUpdate = true; leaves.instanceMatrix.needsUpdate = true;
  }
  updateTrees(dt) {
    for (const T of this.choppable) {
      if (T.state === 'alive') {
        if (T.shake > 0) { T.shake = Math.max(0, T.shake - dt); this.writeTree(T, 1, Math.sin(this.gameTime * 55) * 2.6 * (T.shake / 0.38)); }
      } else if (T.state === 'falling') {
        T.t += dt; const k = Math.min(1, T.t / 0.4);
        this.writeTree(T, 1 - k * k, Math.sin(this.gameTime * 40) * 2 * (1 - k));
        if (k >= 1) { T.state = 'felled'; T.t = 0; this.makePatch(T, false); }
      } else if (T.state === 'felled') {
        T.t += dt; const k = Math.min(1, T.t / 1.4);
        T.patch.scale.setScalar(Math.max(0.001, easeOutBack(k)));
        if (k >= 1) { T.state = 'done'; T.patch.scale.setScalar(1); }
      }
    }
  }
  tame(r) {
    r.state = 'tamed'; r.t = 0;
    this.sfx('playCompanionJoin');
    this.burst(r.x, 14, r.z, 18, 0xff8fb6, 80, 80, 140);
    this.dropCoins(r.x, r.z, 2 + (Math.random() < 0.5 ? 1 : 0));
  }
  dropCoins(x, z, n) {
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(this.coinGeo || (this.coinGeo = new THREE.CylinderGeometry(5.5, 5.5, 1.8, 16).rotateZ(Math.PI / 2)), this.coinMat || (this.coinMat = std(0xffc83a, { metalness: 0.5, roughness: 0.35, emissive: 0x7a4a00, emissiveIntensity: 0.35 })));
      m.castShadow = true; this.scene.add(m);
      const a = Math.random() * 6.283, s = 40 + Math.random() * 50;
      this.coinList.push({ m, x, z, y: 16, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 150 + Math.random() * 60, t: 0, ground: false });
    }
  }
  addCoins(n) {
    this.coins += n; this.earned += n;
    for (let i = this.friends.length; i < FRIEND_AT.length; i++) if (this.earned >= FRIEND_AT[i]) { this.spawnFriend(i, false); this.tipMsg('✨ 新的小夥伴加入了！牠會跟著你，幫忙撿金幣、砍樹、趕紅怪'); }
    this.save(); this.syncHud(); this.hudBump = 0.3;
  }
  /** A walkable spot close to (x, z): used so friends never appear inside the pond, a tree or a rock. */
  freeSpotNear(x, z) {
    for (let rad = 0; rad <= 160; rad += 24) for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 6.283, px = x + Math.cos(a) * rad, pz = z + Math.sin(a) * rad;
      if (!this.blocked(px, pz)) return [px, pz];
    }
    return [this.P.x, this.P.z];
  }
  tipMsg(t) { this.elTip.textContent = t; this.elTip.style.opacity = 1; this.tipT = 6; }
  spawnFriend(i, instant) {
    const P = this.P, pal = FRIENDS[i];
    const root = this.makeBlob({ w: 22, h: 24, top: pal.top, bot: pal.bot, foot: pal.stroke, stroke: pal.stroke, sprout: true, eyeScale: 1.1 });
    this.actors.add(root); this.actors.add(root.userData.shadow);
    const a = i * 2.1 + 2.5, [x, z] = this.freeSpotNear(P.x + Math.cos(a) * 46, P.z + Math.sin(a) * 46);
    this.friends.push({ root, i, x, z, vx: 0, vz: 0, yaw: 0, cycle: 0, cd: 0, tt: 0, target: null, spinT: 0, stuck: 0, pop: instant ? 1 : 0 });
    if (!instant) { this.sfx('playCompanionJoin'); this.burst(x, 16, z, 40, pal.top.match(/\d+/g).reduce((n, v) => n * 256 + (+v), 0), 100, 110, 100); }
  }

  spawnRed() {
    const P = this.P;
    for (let t = 0; t < 20; t++) {
      const a = Math.random() * 6.283, x = Math.cos(a) * BOUND.rx * 0.85, z = Math.sin(a) * BOUND.rz * 0.85;
      if (Math.hypot(x - P.x, z - P.z) < 320 || this.blocked(x, z)) continue;
      const root = this.makeBlob({ w: 26, h: 28, top: 'rgb(250,92,92)', bot: 'rgb(194,33,41)', foot: 'rgb(150,25,30)', stroke: 'rgb(122,18,20)', sprout: false });
      this.actors.add(root); this.actors.add(root.userData.shadow);
      this.reds.push({ root, x, z, vx: 0, vz: 0, yaw: 0, cycle: Math.random() * 6, wx: 0, wz: 0, wt: 0, state: 'wander', t: 0, cd: 0 });
      return;
    }
  }
  spawnGold() {
    for (let t = 0; t < 20; t++) {
      const a = Math.random() * 6.283, k = Math.sqrt(Math.random()) * 0.85, x = Math.cos(a) * BOUND.rx * k, z = Math.sin(a) * BOUND.rz * k;
      if (this.blocked(x, z) || this.distPath(x, z) < 20) continue;
      const g = new THREE.Group(), pm = std(0xffd23a, { emissive: 0x8a5a00, emissiveIntensity: 0.45, roughness: 0.4 });
      for (let i = 0; i < 6; i++) { const p = new THREE.Mesh(SPH_S, pm); const a2 = i * 1.047; p.position.set(Math.cos(a2) * 6, 0, Math.sin(a2) * 6); p.scale.set(4, 1.6, 4); g.add(p); }
      const c = new THREE.Mesh(SPH_S, std(0xff9a2e)); c.scale.setScalar(3.4); c.position.y = 1; g.add(c);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: FX3.glowTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
      glow.scale.set(34, 34, 1); g.add(glow);
      g.position.set(x, 9, z); this.scene.add(g);
      this.golds.push({ g, x, z, t: 0 });
      return;
    }
  }

  ensureActor() {
    const lant = this.game.lantern3dReady();
    const key = lant ? 'lantern' : 'green';
    if (this.pKey === key && this.pActor) return;
    if (this.pActor) { this.actors.remove(this.pActor); this.actors.remove(this.pActor.userData.shadow); FX3.disposeTree(this.pActor); }
    this.pKey = key;
    this.pActor = lant ? this.makeLanternActor() : this.makeBlob({ w: 28, h: 34, top: 'rgb(64,224,115)', bot: 'rgb(23,158,71)', foot: 'rgb(18,128,58)', stroke: 'rgb(15,77,38)' });
    this.actors.add(this.pActor); this.actors.add(this.pActor.userData.shadow);
    this.P.tinted = false;
  }

  update(dt) {
    if (!this.active || !this.ready) return;
    dt = Math.min(dt, 0.05);
    this.gameTime += dt;
    const P = this.P, t = this.gameTime;
    // adaptive quality: drop shadows if the frame rate is poor
    if (dt > 0.034) this.slowT += dt; else this.slowT = Math.max(0, this.slowT - dt * 2);
    if (this.slowT > 2.5 && this.sun.castShadow) { this.noShadow = true; this.sun.castShadow = false; }

    // player movement
    const [ix, iz] = this.inputVec();
    const speed = 135, ax = ix * speed, az = iz * speed, k = 1 - Math.exp(-12 * dt);
    P.vx += (ax - P.vx) * k; P.vz += (az - P.vz) * k;
    P.spinCd = Math.max(0, P.spinCd - dt); P.hurtT = Math.max(0, P.hurtT - dt);
    this.moveEntity(P, P.vx * dt, P.vz * dt);
    const spd = Math.hypot(P.vx, P.vz);
    if (spd > 12) { const ty = Math.atan2(P.vx, P.vz); let d = ty - P.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); P.yaw += d * (1 - Math.exp(-14 * dt)); }
    P.cycle += spd * dt * 0.115;
    const onBridge = this.built.bridge && Math.abs(P.z - POND.z) < 28 ? this.bridgeY(P.x) : 0;
    P.y += (onBridge - P.y) * (1 - Math.exp(-18 * dt));
    if (P.spinT > 0) P.spinT = Math.max(0, P.spinT - dt);

    // player actor
    this.ensureActor();
    const a = this.pActor, u = a.userData, sp = P.spinT > 0 ? 1 - P.spinT / 0.5 : 0;
    a.position.set(P.x, P.y + (sp > 0 ? Math.sin(sp * Math.PI) * 14 : 0), P.z);
    a.rotation.y = P.yaw;
    u.inner.rotation.set(0, sp > 0 ? sp * Math.PI * 2 : 0, 0);
    u.inner.position.set(0, 0, 0);
    this.fitBlob(a, 1 + (sp > 0 ? 0.08 * Math.sin(sp * Math.PI) : 0), 1);
    if (u.sprout) u.sprout.rotation.z = Math.sin(t * 2.1) * 0.12 - ix * 0.2;
    const tint = P.hurtT > 0 && Math.floor(t * 20) % 2 === 0;
    if (tint !== P.tinted) { this.setBlobColors(a, tint ? GFX.COLORS.hurt : GFX.COLORS.green); P.tinted = tint; }
    this.animateBlob(a, { moving: spd > 14 ? 1 : 0, cycle: P.cycle, lookX: 0, lookY: -0.1, blink: (t % 3.4) < 0.1, happy: sp > 0, mouthOpen: sp > 0, sprout: Math.sin(t * 2.1) * 0.12 - ix * 0.2 });
    const sh = u.shadow; sh.position.set(P.x, P.y + 0.7, P.z); sh.scale.set(34, 1, 34);

    // camera target
    const ct = this.camT, ck = 1 - Math.exp(-4.5 * dt);
    ct.x += (P.x - ct.x) * ck; ct.z += (P.z - ct.z) * ck;

    this.updateReds(dt);
    this.updateCoins(dt);
    this.updateFriends(dt);
    this.updateGolds(dt);
    this.updatePads(dt);

    // spawners
    this.redTimer -= dt; this.goldTimer -= dt;
    if (this.redTimer <= 0) { this.redTimer = 3; if (this.reds.filter((r) => r.state !== 'tamed').length < 4) this.spawnRed(); }
    if (this.goldTimer <= 0) { this.goldTimer = 11; if (this.golds.length < 3) this.spawnGold(); }

    // rings, build pops, animated items, particles, critters
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt; const k = r.t / 0.5;
      r.m.position.set(P.x, 1.2, P.z); r.m.scale.setScalar(10 + k * 74); r.m.material.opacity = 0.8 * (1 - k);
      if (k >= 1) { this.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); this.rings.splice(i, 1); }
    }
    for (const id in this.items || {}) {
      const g = this.items[id];
      if (g.userData.pop !== undefined) { g.userData.pop += dt; const k = Math.min(1, g.userData.pop / 0.8); g.scale.setScalar(Math.max(0.001, easeOutBack(k))); if (k >= 1) delete g.userData.pop; }
      if (g.userData.anim) g.userData.anim(t);
    }
    this.updateTrees(dt);
    for (const fn of this.updaters) fn(dt);
    this.updateParticles(dt);
    this.updateButterflies(dt);

    // hud
    if (this.tipT > 0) { this.tipT -= dt; if (this.tipT < 1.2) this.elTip.style.opacity = Math.max(0, this.tipT / 1.2); }
    if (this.hudBump > 0) { this.hudBump -= dt; if (this.hudBump <= 0) this.elCoins.parentElement.classList.remove('bump'); else this.elCoins.parentElement.classList.add('bump'); }
  }

  updateReds(dt) {
    const P = this.P;
    for (let i = this.reds.length - 1; i >= 0; i--) {
      const r = this.reds[i], u = r.root.userData;
      r.t += dt; r.cd = Math.max(0, r.cd - dt);
      if (r.state === 'tamed') {
        const hop = Math.abs(Math.sin(r.t * 9)) * 18;
        r.root.position.set(r.x, hop, r.z); r.root.rotation.y += dt * 9;
        r.root.scale.setScalar(Math.max(0.01, 1 - Math.max(0, r.t - 0.7) / 0.35));
        u.shadow.position.set(r.x, 0.7, r.z); u.shadow.scale.set(26 * r.root.scale.x, 1, 26 * r.root.scale.x);
        u.inner.rotation.set(0, 0, 0);
        this.animateBlob(r.root, { moving: 0, cycle: 0, happy: true, mouthOpen: true });
        if (r.t > 1.05) { this.actors.remove(r.root); this.actors.remove(u.shadow); FX3.disposeTree(r.root); this.reds.splice(i, 1); }
        continue;
      }
      const dx = P.x - r.x, dz = P.z - r.z, d = Math.hypot(dx, dz) || 1;
      let tx, tz, sp;
      if (d < 360) { tx = dx / d; tz = dz / d; sp = 34; } else {
        r.wt -= dt;
        if (r.wt <= 0) { const a = Math.random() * 6.283; r.wx = Math.cos(a); r.wz = Math.sin(a); r.wt = 2 + Math.random() * 3; }
        tx = r.wx; tz = r.wz; sp = 22;
      }
      r.vx += (tx * sp - r.vx) * (1 - Math.exp(-3 * dt)); r.vz += (tz * sp - r.vz) * (1 - Math.exp(-3 * dt));
      const ox = r.x, oz = r.z;
      this.moveEntity(r, r.vx * dt, r.vz * dt);
      if (r.x === ox && r.z === oz) r.wt = 0;
      // gentle bump into the player: pushed apart, never any penalty
      if (d < 27 && r.cd <= 0 && P.spinT <= 0) {
        r.cd = 1.0; P.hurtT = 0.5;
        const nx = -dx / d, nz = -dz / d;
        r.vx = nx * 230; r.vz = nz * 230; P.vx += dx / d * 190; P.vz += dz / d * 190;
        this.sfx('playLand', 0.6); this.burst((P.x + r.x) / 2, 14, (P.z + r.z) / 2, 8, 0xffe0e0, 50, 40, 120);
      }
      const spd = Math.hypot(r.vx, r.vz);
      if (spd > 6) r.yaw = Math.atan2(r.vx, r.vz);
      r.cycle += spd * dt * 0.14;
      r.root.position.set(r.x, 0, r.z); r.root.rotation.y = r.yaw;
      u.inner.rotation.set(0, 0, 0);
      this.animateBlob(r.root, { moving: spd > 8 ? 1 : 0, cycle: r.cycle, lookX: 0, lookY: 0, angry: d < 120 });
      u.shadow.position.set(r.x, 0.7, r.z); u.shadow.scale.set(28, 1, 28);
    }
  }

  pickFriendTarget(c) {
    const P = this.P, taken = (ref) => this.friends.some((o) => o !== c && o.target && o.target.ref === ref);
    let best = null, bd = 1e9;
    const consider = (type, ref, x, z, maxFromPlayer) => {
      if (Math.hypot(x - P.x, z - P.z) > maxFromPlayer || taken(ref)) return;
      const d = Math.hypot(x - c.x, z - c.z); if (d < bd) { bd = d; best = { type, ref }; }
    };
    for (const k of this.coinList) if (k.ground && k.t > 0.5) consider('coin', k, k.x, k.z, 240);
    if (best) return best;
    if (this.helpT > 0) {
      for (const r of this.reds) if (r.state !== 'tamed') consider('red', r, r.x, r.z, 280);
      if (best) return best;
      for (const T of this.choppable) if (T.state === 'alive') consider('tree', T, T.x, T.z, 260);
    }
    return best;
  }
  updateFriends(dt) {
    const P = this.P;
    this.helpT = Math.max(0, this.helpT - dt);
    this.friends.forEach((c, n) => {
      const u = c.root.userData;
      c.cd = Math.max(0, c.cd - dt); c.spinT = Math.max(0, c.spinT - dt); c.tt -= dt;
      if (c.pop < 1) c.pop = Math.min(1, c.pop + dt * 2.5);
      const tg = c.target;
      const valid = tg && ((tg.type === 'coin' && this.coinList.includes(tg.ref)) || (tg.type === 'red' && tg.ref.state !== 'tamed' && this.reds.includes(tg.ref)) || (tg.type === 'tree' && tg.ref.state === 'alive'));
      if (!valid) c.target = null;
      if (c.tt <= 0 || !c.target) { c.tt = 0.35; c.target = this.pickFriendTarget(c); }
      // where to go
      let gx, gz, stop = 8;
      if (c.target) {
        const r = c.target.ref; gx = r.x; gz = r.z; stop = c.target.type === 'coin' ? 4 : (c.target.type === 'red' ? 34 : 38);
      } else {
        const back = 36 + n * 16, side = (n - (this.friends.length - 1) / 2) * 30;
        gx = P.x - Math.sin(P.yaw) * back + Math.cos(P.yaw) * side; gz = P.z - Math.cos(P.yaw) * back - Math.sin(P.yaw) * side; stop = 10;
      }
      const dx = gx - c.x, dz = gz - c.z, d = Math.hypot(dx, dz);
      if (Math.hypot(P.x - c.x, P.z - c.z) > 430) { [c.x, c.z] = this.freeSpotNear(P.x + 40, P.z + 40); this.burst(c.x, 14, c.z, 10, 0xffffff, 40, 40, 80); }
      const sp = d > stop ? Math.min(175, 30 + (d - stop) * 4) : 0;
      const tx = d > 0.01 ? dx / d * sp : 0, tz = d > 0.01 ? dz / d * sp : 0;
      c.vx += (tx - c.vx) * (1 - Math.exp(-9 * dt)); c.vz += (tz - c.vz) * (1 - Math.exp(-9 * dt));
      const ox = c.x, oz = c.z;
      this.moveEntity(c, c.vx * dt, c.vz * dt);
      c.stuck = (Math.hypot(c.x - ox, c.z - oz) < sp * dt * 0.25 && sp > 20) ? c.stuck + dt : 0;
      if (c.stuck > 1.2) { c.target = null; c.tt = 1.5; c.stuck = 0; }   // blocked by a rock or tree: give up that target for a moment
      const spd = Math.hypot(c.vx, c.vz);
      if (spd > 8) { let a = Math.atan2(c.vx, c.vz) - c.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); c.yaw += a * (1 - Math.exp(-12 * dt)); }
      c.cycle += spd * dt * 0.14;
      // actions
      if (c.target) {
        const tgt = c.target, r = tgt.ref, dd = Math.hypot(r.x - c.x, r.z - c.z);
        if (tgt.type === 'coin' && dd < 16) {
          this.coinList.splice(this.coinList.indexOf(r), 1); this.scene.remove(r.m);
          this.addCoins(1); this.sfx('playBreathRefill'); this.burst(r.x, 10, r.z, 5, 0xffd24d, 35, 50, 120); c.target = null;
        } else if (tgt.type === 'red' && dd < 46 && c.cd <= 0) {
          c.cd = 1.6; c.spinT = 0.5; this.tame(r); c.target = null;
        } else if (tgt.type === 'tree' && dd < 52 && c.cd <= 0) {
          c.cd = 0.95; c.spinT = 0.45; this.chop(r);
        }
        if (tgt.type !== 'coin') { const fx = r.x - c.x, fz = r.z - c.z; if (c.spinT <= 0 && Math.hypot(fx, fz) < 60) c.yaw = Math.atan2(fx, fz); }
      }
      const sp2 = c.spinT > 0 ? 1 - c.spinT / 0.5 : 0, hop = c.spinT > 0 ? Math.sin(sp2 * Math.PI) * 9 : 0;
      c.root.position.set(c.x, hop, c.z); c.root.rotation.y = c.yaw; c.root.scale.setScalar(Math.max(0.01, c.pop < 1 ? easeOutBack(c.pop) : 1));
      u.inner.rotation.set(0, c.spinT > 0 ? sp2 * Math.PI * 2 : 0, 0);
      this.animateBlob(c.root, { moving: spd > 14 ? 1 : 0, cycle: c.cycle, lookX: 0, lookY: 0, happy: c.spinT > 0, mouthOpen: c.spinT > 0, blink: ((this.gameTime + n) % 3.7) < 0.1 });
      if (u.sprout) u.sprout.rotation.z = Math.sin(this.gameTime * 2.3 + n) * 0.14;
      u.shadow.position.set(c.x, 0.7, c.z); u.shadow.scale.set(24 * c.root.scale.x, 1, 24 * c.root.scale.x);
    });
  }

  updateCoins(dt) {
    const P = this.P;
    for (let i = this.coinList.length - 1; i >= 0; i--) {
      const c = this.coinList[i]; c.t += dt;
      if (!c.ground) {
        c.vy -= 520 * dt; c.x += c.vx * dt; c.z += c.vz * dt; c.y += c.vy * dt;
        if (c.y <= 4.5) { c.y = 4.5; if (Math.abs(c.vy) > 60) { c.vy = -c.vy * 0.4; c.vx *= 0.6; c.vz *= 0.6; } else { c.ground = true; } }
      } else if (c.t > 0.5) {
        const dx = P.x - c.x, dz = P.z - c.z, d = Math.hypot(dx, dz);
        if (d < 80) { const s = 260 * dt; c.x += dx / d * s; c.z += dz / d * s; }
        if (d < 18) { this.addCoins(1); this.sfx('playBreathRefill'); this.burst(c.x, 10, c.z, 5, 0xffd24d, 35, 50, 120); this.scene.remove(c.m); this.coinList.splice(i, 1); continue; }
      }
      c.m.position.set(c.x, c.y + (c.ground ? Math.sin(this.gameTime * 4 + i) * 1.2 : 0), c.z); c.m.rotation.y += dt * 6;
    }
  }
  updateGolds(dt) {
    const P = this.P;
    for (let i = this.golds.length - 1; i >= 0; i--) {
      const f = this.golds[i]; f.t += dt;
      f.g.position.y = 9 + Math.sin(f.t * 3) * 2.5; f.g.rotation.y += dt * 1.4;
      if (Math.hypot(P.x - f.x, P.z - f.z) < 24) {
        this.addCoins(3); this.sfx('playEatFlowerChime'); this.burst(f.x, 12, f.z, 22, 0xffd24d, 90, 90, 120);
        this.scene.remove(f.g); this.golds.splice(i, 1);
      }
    }
  }
  updatePads(dt) {
    const P = this.P;
    this.payT = (this.payT || 0) + dt;
    for (const pad of PADS) {
      if (this.built[pad.id]) continue;
      if (Math.abs(P.x - pad.x) < 32 && Math.abs(P.z - pad.z) < 32 && this.coins > 0 && this.payT > 0.1) {
        this.payT = 0;
        this.coins--; this.paid[pad.id] = (this.paid[pad.id] || 0) + 1;
        this.sfx('playStairStep'); this.burst(P.x, 22, P.z, 4, 0xffd24d, 25, 70, 160);
        this.padTexture(pad);
        if (this.paid[pad.id] >= pad.cost) {
          this.built[pad.id] = true; this.buildItem(pad.id, false);
          this.sfx('playCompanionEvolve');
          this.burst(pad.x, 16, pad.z, 60, 0xffe9a0, 130, 150, 120); this.burst(pad.x, 16, pad.z, 40, 0xff9ec0, 100, 130, 120);
          if (Object.keys(this.built).length === PADS.length) { this.sfx('playFloorAdvanceChime'); this.burst(P.x, 20, P.z, 90, 0xffffff, 160, 160, 90); this.celebrate = true; }
        }
        this.save(); this.syncHud();
      }
    }
  }

  syncHud(force) {
    const n = Object.keys(this.built).filter((k) => this.built[k]).length;
    this.elCoins.textContent = this.coins;
    this.elProg.textContent = n + '/' + PADS.length;
    if (this.elPal) this.elPal.textContent = (this.friends ? this.friends.length : 0) + '/' + FRIEND_AT.length;
    if (this.celebrate) { this.celebrate = false; this.elTip.textContent = '🌸 庭園完成了！慢慢逛、慢慢看吧 🌸'; this.elTip.style.opacity = 1; this.tipT = 8; }
  }

  /* ---------------- Render ---------------- */
  render() {
    if (!this.active || !this.ready) return;
    const T = this.camT, v = this.view, aspect = v.w / v.h, cam = this.cam;
    const visW = v.portrait ? 380 : 560, visH = visW / aspect, pitch = (58 * Math.PI) / 180;
    this.sun.position.set(T.x - 260, 520, T.z + 340); this.sun.target.position.set(T.x, 0, T.z);
    if (this.camOrtho) {
      const hh = visH * 0.62, hw = hh * aspect;
      cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh; cam.updateProjectionMatrix();
      cam.position.set(T.x, 900 * Math.sin(pitch), T.z + 900 * Math.cos(pitch));
    } else {
      cam.aspect = aspect; cam.updateProjectionMatrix();
      const d = (visH * 1.15) / 2 / Math.tan((cam.fov * Math.PI) / 360);
      cam.position.set(T.x, d * Math.sin(pitch), T.z + d * Math.cos(pitch));
    }
    cam.lookAt(T.x, 8, T.z);
    this.renderer.render(this.scene, cam);
  }
}

// borrow the shared character builders / animators from the main renderer (they only need gameTime, p.alpha, lantern3d, character)
Object.assign(Garden.prototype, {
  makeBlob: render3dMethods.makeBlob, fitBlob: render3dMethods.fitBlob, animateBlob: render3dMethods.animateBlob, setBlobColors: render3dMethods.setBlobColors,
  makeLanternActor: lanternMethods.makeLanternActor, tintLantern: lanternMethods.tintLantern, animateLantern: lanternMethods.animateLantern,
});
export { PADS, clamp };
