import * as THREE from 'three';
import { W } from './level.js';
import { col } from './render3d.js';

/* Little Green Man (Web) — 3D helpers: shared geometry/material cache, rounded boxes, mesh batching,
   GPU wave shaders, soft textures and the optional post-processing chain (bloom + tilt-shift + vignette + soft grade). */

export const FX3 = {};

/* ---------------- Shared caches (geometry is never disposed per actor) ---------------- */
FX3._geo = {};
FX3.geo = (key, make) => {
  if (!FX3._geo[key]) {
    const v = make();
    if (v && v.isBufferGeometry) v.userData.shared = true;   // shared geometry: used by many meshes, must never be disposed with one of them
    FX3._geo[key] = v;
  }
  return FX3._geo[key];
};

/** Dispose the geometries under an object, except shared ones (they are still in use by other meshes - e.g. the next floor). */
FX3.disposeTree = (obj) => obj.traverse((o) => { if (o.geometry && !(o.geometry.userData && o.geometry.userData.shared)) o.geometry.dispose(); });

FX3._mat = {};
FX3.mat = (key, make) => FX3._mat[key] || (FX3._mat[key] = make());

/* Rounded box centred on the origin. */
FX3.roundedBox = function (w, h, d, r) {
  const key = `rb|${w.toFixed(1)}|${h.toFixed(1)}|${d.toFixed(1)}|${r.toFixed(2)}`;
  return FX3.geo(key, () => {
    if (r < 0.6) return new THREE.BoxGeometry(w, h, d);
    const sw = w / 2 - r, sh = h / 2 - r;
    const shape = new THREE.Shape();
    shape.moveTo(-sw, -sh); shape.lineTo(sw, -sh); shape.lineTo(sw, sh); shape.lineTo(-sw, sh); shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.01, d - 2 * r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 3, curveSegments: 1 });
    g.translate(0, 0, -(d - 2 * r) / 2);
    return g;
  });
};

/* Collects many static boxes and merges them into one mesh per (material, shadow) pair. */
FX3.Batch = class {
  constructor() { this.map = new Map(); }
  add(geo, x, y, z, mat, cast) {
    const k = mat.uuid + (cast ? 'c' : 'n');
    let e = this.map.get(k);
    if (!e) { e = { mat, cast, items: [] }; this.map.set(k, e); }
    e.items.push([geo, x, y, z]);
  }
  flush(group) {
    for (const e of this.map.values()) {
      const parts = e.items.map(([g, x, y, z]) => [g.index ? g.toNonIndexed() : g, x, y, z]);
      let n = 0;
      for (const p of parts) n += p[0].attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
      let o = 0;
      for (const [g, x, y, z] of parts) {
        const p = g.attributes.position.array, nn = g.attributes.normal.array;
        for (let i = 0; i < p.length; i += 3) {
          pos[o + i] = p[i] + x; pos[o + i + 1] = p[i + 1] + y; pos[o + i + 2] = p[i + 2] + z;
          nor[o + i] = nn[i]; nor[o + i + 1] = nn[i + 1]; nor[o + i + 2] = nn[i + 2];
        }
        o += p.length;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      const m = new THREE.Mesh(geo, e.mat);
      m.castShadow = e.cast; m.receiveShadow = true;
      group.add(m);
    }
    this.map.clear();
  }
};

/* ---------------- GPU wave shaders (no per-frame CPU vertex work) ---------------- */
FX3.U = { uTime: { value: 0 }, uOff: { value: new Float32Array(41) } };

FX3.patchWave = function (mat, kind) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = FX3.U.uTime;
    sh.uniforms.uOff = FX3.U.uOff;
    sh.uniforms.uX0 = { value: W / 2 };
    const common = `#include <common>
      uniform float uTime; uniform float uOff[41]; uniform float uX0;
      float offAt(float x){ float u = clamp(x / 960.0, 0.0, 1.0) * 40.0; int i = int(floor(u)); float k = u - float(i); int j = min(i + 1, 40); return mix(uOff[i], uOff[j], k); }
      float oceanH(float x, float z){ return sin(x*0.045 + uTime*2.6 + z*0.03)*2.1 + cos(x*0.019 - uTime*1.5 + z*0.05)*1.5 + sin(x*0.11 + uTime*4.1)*0.7 + offAt(x); }`;
    let vs = sh.vertexShader.replace('#include <common>', common);
    if (kind === 'surf') {
      vs = vs.replace('#include <beginnormal_vertex>', `
        float wxn = position.x + uX0;
        float dh = (oceanH(wxn + 1.0, position.z) - oceanH(wxn - 1.0, position.z)) * 0.5;
        vec3 objectNormal = normalize(vec3(-dh, 1.0, 0.0));
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3( tangent.xyz );
        #endif`);
      vs = vs.replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
        transformed.y += oceanH(position.x + uX0, position.z);`);
    } else if (kind === 'foam') {
      vs = vs.replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
        transformed.y += oceanH(position.x + uX0, 80.0) + 0.4;`);
    } else if (kind === 'flag') {
      vs = vs.replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
        transformed.z += sin(uTime * 5.0 - position.x * 0.22) * 3.0 * (position.x / 30.0);`);
    }
    sh.vertexShader = vs;
  };
  mat.customProgramCacheKey = () => 'lgm-' + kind;
  return mat;
};

/* ---------------- Soft textures ---------------- */
FX3.radialTexture = function (stops, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([p, col]) => g.addColorStop(p, col));
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
};
FX3.blobShadowTex = () => FX3.geo('tex-blobshadow', () => FX3.radialTexture([[0, 'rgba(28,40,64,0.62)'], [0.55, 'rgba(28,40,64,0.28)'], [1, 'rgba(28,40,64,0)']]));
FX3.starTex = () => FX3.geo('tex-star', () => FX3.radialTexture([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']], 32));
FX3.glowTex = () => FX3.geo('tex-glow', () => FX3.radialTexture([[0, 'rgba(255,190,110,0.95)'], [0.35, 'rgba(255,120,40,0.45)'], [1, 'rgba(255,90,20,0)']]));
FX3.cloudShadowTex = () => FX3.geo('tex-cloudshadow', () => FX3.radialTexture([[0, 'rgba(20,40,70,0.9)'], [0.6, 'rgba(20,40,70,0.45)'], [1, 'rgba(20,40,70,0)']], 128));

/* ---------------- Post-processing: bloom + tilt-shift + vignette + soft filmic grade ---------------- */
FX3.createPost = function (renderer, w, h) {
  const msaa = renderer.capabilities.isWebGL2 ? 4 : 0;
  const mk = (ww, hh, samples) => new THREE.WebGLRenderTarget(ww, hh, { type: THREE.HalfFloatType, samples, depthBuffer: samples > 0 || ww === w, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  let rtS, rtA, rtB;
  const qw = () => Math.max(2, w >> 2), qh = () => Math.max(2, h >> 2);
  function build() {
    if (rtS) { rtS.dispose(); rtA.dispose(); rtB.dispose(); }
    rtS = mk(w, h, msaa);
    rtA = mk(qw(), qh(), 0);
    rtB = mk(qw(), qh(), 0);
  }
  build();

  const vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const brightMat = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null } }, vertexShader: vert, depthTest: false, depthWrite: false,
    fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse;
      void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = max(c.r, max(c.g, c.b));
        float k = smoothstep(1.0, 1.6, l); gl_FragColor = vec4(c * k, 1.0); }`,
  });
  const blurMat = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2(1, 0) } }, vertexShader: vert, depthTest: false, depthWrite: false,
    fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uDir;
      void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
        c += texture2D(tDiffuse, vUv + uDir * 1.3846153846).rgb * 0.3162162162; c += texture2D(tDiffuse, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
        c += texture2D(tDiffuse, vUv + uDir * 3.2307692308).rgb * 0.0702702703; c += texture2D(tDiffuse, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const compMat = new THREE.ShaderMaterial({
    uniforms: { tScene: { value: null }, tBloom: { value: null }, uTexel: { value: new THREE.Vector2(1 / w, 1 / h) }, uBloom: { value: 0.10 }, uExposure: { value: 1.0 } },
    vertexShader: vert, depthTest: false, depthWrite: false,
    fragmentShader: `varying vec2 vUv; uniform sampler2D tScene, tBloom; uniform vec2 uTexel; uniform float uBloom, uExposure;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
      void main(){
        vec3 c = texture2D(tScene, vUv).rgb;
        // tilt-shift: blur ramps up toward the top and bottom edges, the play band stays sharp
        float amt = smoothstep(0.40, 0.78, abs(vUv.y - 0.46));
        if (amt > 0.02) {
          vec3 acc = c; float tot = 1.0;
          for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.7853982; vec2 o = vec2(cos(a), sin(a)) * uTexel * (1.0 + amt * 2.2);
            acc += texture2D(tScene, vUv + o).rgb; acc += texture2D(tScene, vUv + o * 2.0).rgb; tot += 2.0;
          }
          c = mix(c, acc / tot, amt);
        }
        c += texture2D(tBloom, vUv).rgb * uBloom;
        // mostly-linear tone curve (ACES alone greys the image): only the brightest highlights roll off
        vec3 lin = clamp(c * uExposure, 0.0, 1.0);
        c = mix(lin, aces(c * uExposure * 1.12), 0.3);
        c = pow(max(c, 0.0), vec3(1.0 / 2.2));               // grade in display space so darks stay natural
        c = (c - 0.5) * 1.04 + 0.5;                          // a touch of contrast so it never looks foggy
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(vec3(l), c, 1.06);                           // slightly richer colour
        c *= vec3(1.01, 1.0, 0.99);                          // very light warm tint
        vec2 q = vUv - 0.5; c *= 1.0 - dot(q, q) * 0.22;     // barely-there vignette
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), brightMat);
  quad.frustumCulled = false;
  const scene2 = new THREE.Scene(); scene2.add(quad);
  const cam2 = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  return {
    resize(nw, nh) { w = nw; h = nh; build(); compMat.uniforms.uTexel.value.set(1 / w, 1 / h); },
    render(scene, camera) {
      renderer.setRenderTarget(rtS); renderer.render(scene, camera);
      const pass = (mat, src, dst) => { quad.material = mat; mat.uniforms.tDiffuse.value = src.texture; renderer.setRenderTarget(dst); renderer.render(scene2, cam2); };
      pass(brightMat, rtS, rtA);
      const tx = 1 / qw(), ty = 1 / qh();
      for (let i = 0; i < 2; i++) {
        blurMat.uniforms.uDir.value.set(tx * (1 + i), 0); pass(blurMat, rtA, rtB);
        blurMat.uniforms.uDir.value.set(0, ty * (1 + i)); pass(blurMat, rtB, rtA);
      }
      quad.material = compMat; compMat.uniforms.tScene.value = rtS.texture; compMat.uniforms.tBloom.value = rtA.texture;
      renderer.setRenderTarget(null); renderer.render(scene2, cam2);
    },
  };
};
