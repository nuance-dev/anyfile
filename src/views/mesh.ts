// Models, wireframes and point clouds. Colours are taken as sRGB, the way people pick them. Texture row 0 is v = 0, as in glTF: files with v pointing up pass 1 - v.
// Lines are pairs of points; their size, and a point's, is in CSS pixels (a point size under 1 is in the model's units). Matrices are column-major. A model with y up faces +z, one with z up faces -y.
import * as THREE from 'three';
import type { Mount } from '../core/host.ts';
import { watchResolution } from '../core/resolution.ts';
import type { Bitmap } from '../core/types.ts';
import { build, type Part } from './mesh-build.ts';
import { Orbit } from './mesh-orbit.ts';
import { looks, Studio } from './mesh-shade.ts';

const DECODE = 'float far_(float d){ return near*far/(far - d*(far - near)); }', STRIDE = 16;   // a big cloud is drawn as 16 interleaved thin ones

const mount: Mount<'mesh'> = async (host, v, ctx) => {
  const look = looks(ctx.dark, getComputedStyle(host).getPropertyValue('--desk').trim() || (ctx.dark ? '#18181a' : '#f2f2f3')), made = build(v.meshes, v.up ?? 'y', look.clay); host.style.background = 'var(--desk)';
  const pics = new Map<unknown, { map: THREE.Texture; alpha: 'none' | 'cut' | 'soft'; bmp: ImageBitmap }>(), picKey = (b: Bitmap) => (b.rgba ?? b.blob?.data)?.buffer ?? b;
  for (const p of made.parts) if (p.texture && !pics.has(picKey(p.texture))) { const bmp = await ctx.bitmap(p.texture).catch(() => null); if (bmp) pics.set(picKey(p.texture), { map: picture(bmp), alpha: alphaOf(bmp), bmp }); }

  const gl = new THREE.WebGLRenderer({ antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' }), c = gl.domElement; gl.autoClear = false; gl.setClearColor(0, 0); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; host.append(c);
  const raw = gl.getContext(), info = raw.getExtension('WEBGL_debug_renderer_info'), weak = /swiftshader|llvmpipe|software|basic render/i.test(String(info ? raw.getParameter(info.UNMASKED_RENDERER_WEBGL) : '')), T = made.triangles, cloud = made.points > 0, baked = T > 0 && T < (weak ? 400e3 : 8e6);
  const st = new Studio(gl, look, weak), scene = new THREE.Scene(), solid = new THREE.Scene(), sh = st.shared, thin: THREE.Points[] = []; scene.matrixWorldAutoUpdate = solid.matrixWorldAutoUpdate = false;
  const size = made.hi.map((h, i) => h - made.lo[i]), diag = Math.hypot(...size) || 1;

  /* Parts */
  const shapes = new Map<unknown, THREE.BufferGeometry[]>(), put = (to: THREE.Scene, o: THREE.Object3D, p: Part) => { o.matrixAutoUpdate = false; o.matrix.fromArray(p.matrix); o.matrixWorld.copy(o.matrix); o.frustumCulled = false; to.add(o); };
  const surface = (p: Part) => { const near = shapes.get(p.pos) ?? [], old = near.find(g => (g.index?.array ?? undefined) === p.index && (g.attributes.uv?.array ?? undefined) === p.uv && (g.attributes.color?.array ?? undefined) === p.col && g.attributes.normal?.array === p.nor); if (old) return old; const g = st.keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); if (p.nor) g.setAttribute('normal', new THREE.BufferAttribute(p.nor, 3)); if (p.uv) g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2)); if (p.col) g.setAttribute('color', new THREE.BufferAttribute(p.col, 4, true)); if (p.index) g.setIndex(new THREE.BufferAttribute(p.index, 1)); shapes.set(p.pos, [...near, g]); return g; };
  for (const p of made.parts) {
    if (p.mode === 'triangles') {
      const pic = p.texture && pics.get(picKey(p.texture)), g = surface(p), m = new THREE.Mesh(g, st.solid(p, pic?.map ?? null, pic?.alpha ?? 'none', baked)); put(scene, m, p); if (p.opacity < 1) { g.computeBoundingSphere(); m.renderOrder = 1; }
      if (baked && p.opacity > .6 && pic?.alpha !== 'soft') put(solid, new THREE.Mesh(g, st.depth(pic?.map ?? null, pic?.alpha === 'cut')), p);
    } else if (p.mode === 'lines') {
      const n = p.pos.length / 6 | 0; if (!n) continue; const g = st.keep(new THREE.InstancedBufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -.5, 0, 1, -.5, 0, 1, .5, 0, 0, .5, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      const b = new THREE.InstancedInterleavedBuffer(p.pos.subarray(0, n * 6), 6), k = new THREE.InstancedInterleavedBuffer(p.col ? p.col.subarray(0, n * 8) : new Uint8Array(8).fill(255), 8, p.col ? 1 : 1e9); g.setAttribute('a', new THREE.InterleavedBufferAttribute(b, 3, 0)); g.setAttribute('b', new THREE.InterleavedBufferAttribute(b, 3, 3)); g.setAttribute('ca', new THREE.InterleavedBufferAttribute(k, 4, 0, true)); g.setAttribute('cb', new THREE.InterleavedBufferAttribute(k, 4, 4, true)); g.instanceCount = n; put(scene, new THREE.Mesh(g, st.line(p)), p);
    } else {
      const n = p.pos.length / 3 | 0, k = n > 1.2e6 ? STRIDE : 1, m = st.point(p, p.size && p.size < 1 ? p.size : diag * 1.5 / Math.sqrt(made.points)), a = new THREE.InterleavedBuffer(p.pos, 3 * k), q = p.col && new THREE.InterleavedBuffer(p.col, 4 * k);
      for (let j = 0; j < k; j++) { const g = st.keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.InterleavedBufferAttribute(a, 3, 3 * j)); if (q) g.setAttribute('color', new THREE.InterleavedBufferAttribute(q, 4, 4 * j, true)); g.setDrawRange(0, Math.floor(n / k)); const o = new THREE.Points(g, m); o.userData.turn = j; if (k > 1) thin.push(o); put(scene, o, p); }
    }
  }
  const relight = () => { if (baked && solid.children.length) { st.bake(solid, made.lo, made.hi, weak ? (T < 20e3 ? 5 : T < 80e3 ? 2 : 1) : T < 400e3 ? 4 : 1); if (st.floor && !st.floor.parent) { st.floor.updateMatrixWorld(true); scene.add(st.floor); } } };
  relight();

  /* Passes: scene into frame, frame averaged into sum, sum onto the page */
  const target = (depth: boolean) => st.keep(new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: depth, samples: depth && !cloud ? 4 : 0, ...(depth && cloud ? { depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) } : {}) })), frame = target(true), sum = target(false);
  const blend = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor, blendAlpha: 1 } as const;
  const add = st.sheet(cloud ? `varying vec2 vU; uniform sampler2D map, deep; uniform float near, far, ratio; uniform vec2 one; ${DECODE}
    void main(){ vec4 c = texture2D(map, vU); if (c.a > 0.) { float d = log2(far_(texture2D(deep, vU).r)), s = 0.; for (int i = 0; i < 8; i++) { float a = float(i)*.7854; float n = texture2D(deep, vU + vec2(cos(a), sin(a))*one*ratio*(i % 2 == 0 ? 1.3 : 2.4)).r; if (n < 1.) s += max(0., d - log2(far_(n))); } c.rgb *= max(.28, exp(-s*7.)); } gl_FragColor = c; }`
    : 'varying vec2 vU; uniform sampler2D map; void main(){ gl_FragColor = texture2D(map, vU); }', { map: { value: frame.texture }, deep: { value: frame.depthTexture }, near: { value: 1 }, far: { value: 2 }, ratio: sh.ratio, one: { value: new THREE.Vector2() } }, blend);
  const out = st.sheet(`varying vec2 vU; uniform sampler2D map; uniform vec3 paper;
    vec3 film(vec3 c){ float p = max(c.r, max(c.g, c.b)); if (p <= .72) return c; float n = 1. - .0784/(p + .28 - .72); c *= n/p; return mix(vec3(n), c, 1./(.18*(p - n) + 1.)); }
    void main(){ vec4 c = texture2D(map, vU); vec3 s = film(max(c.rgb/max(c.a, 1e-4), 0.)); s = mix(s*12.92, 1.055*pow(s, vec3(1./2.4)) - .055, step(.0031308, s)); float n = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5; gl_FragColor = vec4(mix(paper, s, min(c.a, 1.)) + n/255., 1.); }`, { map: { value: sum.texture }, paper: { value: look.bg } });

  /* The loop runs only while something changes, and a moment longer to finish the picture. */
  let raf = 0, last = 0, still = 0, scale = 1, slow = 0, w = 0, h = 0, rw = 0, rh = 0, gone = false, few = Math.max(1, Math.min(STRIDE, Math.round(STRIDE * 2.5e6 / (made.points || 1)))); const shots = weak ? 5 : T > 3e6 ? 6 : 16;
  const wake = () => { still = 0; if (!raf && !gone) { last = 0; raf = requestAnimationFrame(tick); } };
  const o = new Orbit(host, made.lo, made.hi, made.sample, made.far, wake, (x, y) => { const p = pick(x, y); p ? o.look(p) : o.fit(); }), cam = o.cam;
  const fitTargets = (s: number) => { const d = Math.min(devicePixelRatio || 1, 2) * s, W = Math.max(1, Math.round(w * d)), H = Math.max(1, Math.round(h * d)); if (W === rw && H === rh) return; rw = W; rh = H; frame.setSize(W, H); sum.setSize(W, H); sh.ratio.value = d; sh.view.value.set(W / 2, H / 2); sh.px.value = H / 2 / Math.tan(cam.fov * Math.PI / 360); add.uniforms.one.value.set(1 / W, 1 / H); };
  const render = (moving: boolean) => {
    if (!w || !h) return; fitTargets(moving ? scale : 1); const n = still, a = o.now.az; sh.turn.value = n * .618034 % 1; const ca = Math.cos(a), sa = Math.sin(a); sh.spin.value.set(ca, 0, -sa, 0, 1, 0, sa, 0, ca); if (st.floor) (st.floor.material as THREE.ShaderMaterial).uniforms.force.value = (look.dark ? .75 : .52) * THREE.MathUtils.smoothstep(o.now.el, 0, .14);
    const fill = thin.length > 0, clear = !fill || moving || n === 0; if (fill) for (const p of thin) p.visible = moving ? p.userData.turn < few : p.userData.turn >= n * few && p.userData.turn < (n + 1) * few; for (const x of fill ? scene.children : []) if (x.userData.turn === undefined) x.visible = clear;
    if (!fill && n > 0) cam.setViewOffset(rw, rh, halton(n, 2) - .5, halton(n, 3) - .5, rw, rh); else cam.clearViewOffset(); cam.updateProjectionMatrix();
    gl.setRenderTarget(frame); if (clear) gl.clear(true, true, false); gl.render(scene, cam); add.uniforms.near.value = cam.near; add.uniforms.far.value = cam.far; add.blendAlpha = fill ? 1 : 1 / (n + 1); st.pass(add, sum); st.pass(out, null);
  };
  const tick = (t: number) => {
    raf = 0; const dt = last ? (t - last) / 1000 : 1 / 60, moving = o.step(dt); if (moving && last) { slow += ((dt > .03 ? 1 : dt < .019 ? -1 : 0) - slow) * .12; if (slow > .5) { slow = 0; if (few > 1 && thin.length) few = Math.max(1, few >> 1); else if (scale > .5) scale -= .25; } else if (slow < -.93) { slow = 0; if (scale < 1) scale += .25; } } last = t;
    if (moving) still = 0; render(moving); if (!moving) still++; if (moving || still < (thin.length ? Math.ceil(STRIDE / few) : shots)) raf = requestAnimationFrame(tick);
  };

  /* What is under the pointer: the depth there, drawn into a few pixels */
  const probe = new THREE.WebGLRenderTarget(9, 9, { type: THREE.UnsignedByteType, depthTexture: new THREE.DepthTexture(9, 9, THREE.UnsignedIntType) }), read = st.keep(new THREE.WebGLRenderTarget(9, 9, { depthBuffer: false })); st.keep(probe);
  const pack = st.sheet('varying vec2 vU; uniform sampler2D deep; void main(){ float d = texture2D(deep, vU).r; vec3 e = fract(d*vec3(1., 255., 65025.)); e.xy -= e.yz/255.; gl_FragColor = vec4(e, d < 1. ? 1. : 0.); }', { deep: { value: probe.depthTexture } });
  const pick = (cx: number, cy: number) => {
    const r = host.getBoundingClientRect(), x = Math.round(cx - r.left), y = Math.round(cy - r.top); cam.setViewOffset(w, h, x - 4, y - 4, 9, 9); cam.updateProjectionMatrix(); const floor = st.floor?.visible; if (st.floor) st.floor.visible = false; for (const p of thin) p.visible = true;
    gl.setRenderTarget(probe); gl.clear(); gl.render(scene, cam); if (st.floor) st.floor.visible = floor!; st.pass(pack, read); const b = new Uint8Array(324); gl.readRenderTargetPixels(read, 0, 0, 9, 9, b); cam.clearViewOffset(); cam.updateProjectionMatrix();
    let best = 99, hit: THREE.Vector3 | null = null; for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) { const k = (j * 9 + i) * 4, d = Math.hypot(i - 4, j - 4); if (b[k + 3] && d < best) { best = d; hit = new THREE.Vector3((x + i - 4 + .5) / w * 2 - 1, 1 - (y - (j - 4) + .5) / h * 2, (b[k] / 255 + b[k + 1] / 65025 + b[k + 2] / 16581375) * 2 - 1).unproject(cam); } } return hit;
  };

  const measure = () => {
    const width = host.clientWidth, height = host.clientHeight, d = Math.min(devicePixelRatio || 1, 2);
    const resized = w !== width || h !== height;
    if (!resized && gl.getPixelRatio() === d) return false;
    w = width; h = height; if (!w || !h) return false;
    gl.setDrawingBufferSize(w, h, d);
    if (resized) o.resize(); else wake();
    return true;
  };
  measure(); if (!weak && !matchMedia('(prefers-reduced-motion: reduce)').matches) o.enter(); o.place(); render(true);
  const resize = () => { if (measure()) { o.place(); render(true); } };
  const ro = new ResizeObserver(resize), unwatch = watchResolution(resize); ro.observe(host);
  c.addEventListener('webglcontextrestored', () => { gl.setClearColor(0, 0); gl.setClearAlpha(0); relight(); wake(); }); const [aw, ah] = o.seen, k = Math.sqrt(760e3 / (Math.min(1.7, Math.max(.8, aw / ah)))); ctx.shape(Math.round(k * Math.min(1.7, Math.max(.8, aw / ah))), Math.round(k)); wake();
  return {
    zoom: by => { const r = host.getBoundingClientRect(); by === 'fit' || by === 'actual' ? o.fit() : o.zoomAt(r.left + w / 2, r.top + h / 2, by, 8); },
    dispose() { gone = true; cancelAnimationFrame(raf); unwatch(); ro.disconnect(); for (const p of pics.values()) { p.map.dispose(); p.bmp.close(); } st.dispose(); gl.dispose(); gl.forceContextLoss(); },
  };
};
export default mount;

const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = i / b | 0; } return r; };
function picture(b: ImageBitmap) { const t = new THREE.Texture(b); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (Math.max(b.width, b.height) <= 64) t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; }
/** Leaves and fences are cut out, glass is mixed, and most pictures are neither. */
function alphaOf(b: ImageBitmap): 'none' | 'cut' | 'soft' { const n = 128, c = new OffscreenCanvas(n, n), g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingEnabled = false; g.drawImage(b, 0, 0, n, n); const d = g.getImageData(0, 0, n, n).data; let clear = 0, half = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 24) clear++; else if (d[i] < 232) half++; const all = n * n; return clear + half < all * .002 ? 'none' : half > all * .12 && half > clear * .5 ? 'soft' : 'cut'; }
