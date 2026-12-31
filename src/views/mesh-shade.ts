// The studio: one set of lights for every model. Shadows are baked once from many directions, so they are soft, cost nothing while turning, and never flicker.
import * as THREE from 'three';
import type { Part } from './mesh-build.ts';

export interface Look { dark: boolean; bg: THREE.Color; clay: [number, number, number]; line: [number, number, number] }
export const looks = (dark: boolean, bg: string): Look => ({ dark, bg: new THREE.Color(bg).convertLinearToSRGB(), clay: dark ? [.74, .745, .76] : [.725, .73, .745], line: dark ? [.8, .81, .83] : [.2, .205, .22] });

const golden = Math.PI * (3 - Math.sqrt(5));
const sphere = (n: number) => Array.from({ length: n }, (_, i) => { const y = 1 - (i + .5) * 2 / n, r = Math.sqrt(1 - y * y), a = i * golden; return new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a)); });
const dome = (n: number, turn: number) => Array.from({ length: n }, (_, i) => { const y = Math.sqrt(1 - (i + .5) / n) * .985 + .01, r = Math.sqrt(1 - y * y), a = i * golden + turn; return new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a)); });   // even in light received, not in angle

const LOOKUP = `
uniform highp sampler2DShadow atlas; uniform vec3 dirs[DIRS]; uniform vec4 ball; uniform float bias;
void basis(vec3 w, out vec3 r, out vec3 u){ float s = w.z >= 0. ? 1. : -1., a = -1./(s + w.z), b = w.x*w.y*a; r = vec3(1. + s*w.x*w.x*a, s*b, -s*w.x); u = vec3(b, s + w.y*w.y*a, -w.y); }
float seen(int i, vec3 q){ vec3 r, u, w = dirs[i]; basis(w, r, u); vec3 l = vec3(dot(q, r), dot(q, u), -dot(q, w))/ball.w; if (max(abs(l.x), abs(l.y)) > .985) return 1.;
  vec2 cell = vec2(float(i % GRID), float(i / GRID)); return textureLod(atlas, vec3((cell + l.xy*.5 + .5)/float(GRID), min(l.z*.5 + .5, .99999)), 0.); }`;
const LINEAR = `vec3 linear(vec3 c){ return c*(c*(c*.305306011 + .682171111) + .012522878); }`;

const SOLID_V = `
attribute vec4 color; varying vec3 vP, vN, vC; varying vec2 vU; uniform vec3 tint; ${LINEAR}
void main(){ vec4 w = modelMatrix*vec4(position, 1.); vP = w.xyz; mat3 m = mat3(modelMatrix); vN = mat3(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1]))*normal*sign(determinant(m)); float l = length(vN); vN = l > 0. ? vN/l : vN; vC = linear(color.rgb)*linear(tint); vU = uv; gl_Position = projectionMatrix*viewMatrix*w; }`;
const SOLID_F = `
varying vec3 vP, vN, vC; varying vec2 vU; uniform mat3 spin; uniform float opacity, metal, rough, night, turn; uniform sampler2D map; ${LOOKUP}
// A softbox: a rectangle of light, its edge as soft as the surface is rough.
float box(vec3 w, vec3 at, vec3 side, vec2 half_, float r){ float z = dot(w, at); vec2 p = abs(vec2(dot(w, side), dot(w, cross(at, side))))/max(z, .05) - half_; float d = length(max(p, 0.)) + min(max(p.x, p.y), 0.), e = .02 + r*1.1; return (1. - smoothstep(-e*.5, e, d))*smoothstep(.0, .3, z)/(1. + r*.7); }
// Light arriving from a direction, seen from the camera's side of the room: a wide key above left, a tall strip at the right, a little from the front.
float studio(vec3 w, float r){ float room = mix(mix(.27, .07, night), mix(.4, .2, night), smoothstep(-.08 - r, .1 + r, w.y)) + mix(.16, .12, night)*max(w.y, 0.)*max(w.y, 0.);
  return room + mix(3.3, 3.5, night)*box(w, vec3(-.4657, .7763, .4249), vec3(.6740, 0., .7387), vec2(.75, .55), r) + mix(1.3, 2.4, night)*box(w, vec3(.8944, .2683, -.3578), vec3(.3714, 0., .9285), vec2(.22, .9), r*.7) + .5*box(w, vec3(.4472, .1789, .8764), vec3(.8907, 0., -.4545), vec2(.12, .6), r); }
void main(){
  vec4 base = vec4(vC, opacity);
  #ifdef MAP
  vec4 t = texture2D(map, vU); base.rgb *= t.rgb;
  #ifdef CUT
  if (t.a < .5) discard;
  #else
  base.a *= t.a;
  #endif
  #endif
  vec3 V = normalize(cameraPosition - vP), G = normalize(cross(dFdx(vP), dFdy(vP))); if (!(dot(G, V) >= 0.)) G = -G; vec3 N = dot(vN, vN) < .01 ? G : normalize(vN); if (dot(N, V) < -.18) N = -N;   // seen from behind; at the outline the derivatives are too rough to ask G
  float all = 0., lit = 0.; vec3 q = vP - ball.xyz + (G + N)*bias, T = normalize(abs(G.y) < .9 ? vec3(G.z, 0., -G.x) : vec3(0., -G.z, G.y)), B = cross(G, T); float spot = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + turn);
  for (int i = 0; i < DIRS; i++) { float c = dot(N, dirs[i]); if (c <= 0.) continue; c *= studio(spin*dirs[i], .4); all += c;
  #ifdef BAKED
  float o = 6.2832*fract(spot + float(i)*.618034); lit += c*seen(i, q + (T*cos(o) + B*sin(o))*ball.w*.028*sqrt(fract(spot*7. + float(i)*.7548777)));   // blurs the edges of the single shadows
  #else
  lit += c;
  #endif
  }
  float ao = lit/max(all, 1e-4), nv = clamp(dot(N, V), .02, 1.), a = clamp(rough, .06, 1.); vec3 F0 = mix(vec3(.04), base.rgb, metal);
  vec3 light = vec3(lit*4./float(DIRS))/(1. - min(base.rgb, .9)*(1. - ao)*.75);   // light that bounces between close surfaces keeps their colour
  vec3 R = spin*reflect(-V, N); vec4 k = a*vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); float s = min(k.x*k.x, exp2(-9.28*nv))*k.x + k.y; vec2 ab = vec2(-1.04, 1.04)*s + k.zw;
  float hide = clamp(pow(nv + ao, exp2(-16.*a - 1.)) - 1. + ao, 0., 1.); vec3 spec = studio(R, a*.9)*(F0*ab.x + ab.y)*hide;
  #ifdef GLASS
  base.a = mix(base.a, 1., pow(1. - nv, 3.)*.5);
  #endif
  gl_FragColor = vec4(base.rgb*(1. - metal)*light*base.a + spec, base.a);
}`;
const DEPTH_F = `varying vec2 vU; uniform sampler2D map; void main(){
  #ifdef CUT
  if (texture2D(map, vU).a < .5) discard;
  #endif
  gl_FragColor = vec4(1.); }`;

const CONTRAST = `uniform vec3 paper, ink; vec3 legible(vec3 c){ return mix(ink, c, smoothstep(.06, .16, distance(c, paper))); }`;   // white lines meant for a black screen
const LINE_V = `
attribute vec3 a, b; attribute vec4 ca, cb; varying vec4 vC; uniform vec2 view; uniform float width, ratio; uniform vec3 tint; ${LINEAR} ${CONTRAST}
void main(){ vec4 p = projectionMatrix*modelViewMatrix*vec4(a, 1.), q = projectionMatrix*modelViewMatrix*vec4(b, 1.); float n = projectionMatrix[3][2]/(projectionMatrix[2][2] - 1.)*1.0001;
  if (p.w < n && q.w < n) { gl_Position = vec4(2., 2., 2., 1.); return; } if (p.w < n) p = mix(p, q, (n - p.w)/(q.w - p.w)); else if (q.w < n) q = mix(q, p, (n - q.w)/(p.w - q.w));
  vec2 d = (q.xy/q.w - p.xy/p.w)*view; float l = length(d); d = l > 1e-5 ? d/l : vec2(1., 0.); vec4 o = position.x < .5 ? p : q; vec2 off = (vec2(-d.y, d.x)*position.y + d*(position.x*2. - 1.)*.5)*width*ratio; o.xy += off/view*o.w; o.z -= .0004*o.w; gl_Position = o; vC = vec4(linear(legible((position.x < .5 ? ca : cb).rgb*tint)), 1.); }`;
const FLAT_F = `varying vec4 vC; uniform float opacity; void main(){ gl_FragColor = vec4(vC.rgb, opacity); }`;
const POINT_V = `
attribute vec4 color; varying vec4 vC; uniform vec3 tint; uniform float grain, px, least, most, ratio; ${LINEAR}
void main(){ vec4 p = modelViewMatrix*vec4(position, 1.); gl_Position = projectionMatrix*p; float s = grain*px/max(-p.z, 1e-9); vC = vec4(linear(color.rgb*tint), 1.); gl_PointSize = clamp(s, least*ratio, most*ratio); }`;
const POINT_F = `varying vec4 vC; uniform float opacity; void main(){ vec2 d = gl_PointCoord - .5; if (dot(d, d) > .27) discard; gl_FragColor = vec4(vC.rgb, opacity); }`;

const QUAD_V = `varying vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

export class Studio {
  readonly shared: Record<string, THREE.IUniform>; readonly look: Look; readonly dirs: number; readonly grid: number; private made: { dispose(): void }[] = []; private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); private flat = new THREE.Scene(); private eye = new THREE.Camera();
  atlas?: THREE.WebGLRenderTarget; floorMap?: THREE.WebGLRenderTarget; floor?: THREE.Mesh; private floorBake?: THREE.ShaderMaterial;
  readonly gl: THREE.WebGLRenderer; readonly tile: number;
  constructor(gl: THREE.WebGLRenderer, look: Look, weak: boolean) {
    this.gl = gl; this.look = look; this.dirs = 64; this.grid = 8; this.tile = weak ? 256 : 512; this.flat.add(this.quad); this.quad.frustumCulled = false;
    this.shared = { atlas: { value: null }, dirs: { value: sphere(this.dirs) }, ball: { value: new THREE.Vector4(0, 0, 0, 1) }, bias: { value: 0 }, turn: { value: 0 }, spin: { value: new THREE.Matrix3() }, night: { value: look.dark ? 1 : 0 }, view: { value: new THREE.Vector2(1, 1) }, px: { value: 1 }, ratio: { value: 1 }, paper: { value: look.bg }, ink: { value: new THREE.Vector3(...look.line) } };
  }
  keep<T extends { dispose(): void }>(x: T) { this.made.push(x); return x; }
  private mat(p: THREE.ShaderMaterialParameters) { return this.keep(new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, ...p, uniforms: { ...this.shared, ...p.uniforms } })); }
  tint(c: [number, number, number]) { return { value: new THREE.Vector3(...c) }; }
  solid(p: Part, map: THREE.Texture | null, alpha: 'none' | 'cut' | 'soft', baked: boolean) {
    const glass = p.opacity < .995, soft = glass || alpha === 'soft', defines: Record<string, unknown> = { DIRS: this.dirs, GRID: this.grid }; if (map) defines.MAP = 1; if (alpha === 'cut') defines.CUT = 1; if (baked) defines.BAKED = 1; if (glass) defines.GLASS = 1;
    const m = this.mat({ vertexShader: SOLID_V, fragmentShader: SOLID_F, defines, transparent: soft, depthWrite: !soft, uniforms: { tint: this.tint(p.tint ?? (p.col || map ? [1, 1, 1] : this.look.clay)), opacity: { value: p.opacity }, metal: { value: p.metal }, rough: { value: p.rough }, map: { value: map } } }); m.forceSinglePass = false; if (soft) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; } m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 1; return m;
  }
  depth(map: THREE.Texture | null, cut: boolean) { return this.mat({ vertexShader: SOLID_V, fragmentShader: DEPTH_F, colorWrite: false, defines: cut ? { CUT: 1 } : {}, uniforms: { tint: this.tint([1, 1, 1]), map: { value: map } } }); }
  line(p: Part) { return this.mat({ vertexShader: LINE_V, fragmentShader: FLAT_F, transparent: p.opacity < .995, uniforms: { tint: this.tint(p.tint ?? (p.col ? [1, 1, 1] : this.look.line)), width: { value: p.size ?? 1.3 }, opacity: { value: p.opacity } } }); }
  point(p: Part, grain: number) { const fixed = p.size !== undefined && p.size >= 1; return this.mat({ vertexShader: POINT_V, fragmentShader: POINT_F, transparent: p.opacity < .995, uniforms: { tint: this.tint(p.tint ?? (p.col ? [1, 1, 1] : this.look.dark ? [.78, .79, .81] : [.62, .63, .66])), grain: { value: grain }, least: { value: fixed ? p.size! : 1.5 }, most: { value: fixed ? p.size! : 40 }, opacity: { value: p.opacity } } }); }

  /** Draws a full-screen pass into a target, or onto the page. */
  pass(m: THREE.Material, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; this.gl.setRenderTarget(to); this.gl.render(this.flat, this.eye); }
  sheet(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) { return this.keep(new THREE.ShaderMaterial({ vertexShader: QUAD_V, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra })); }

  /** Depth of the model from every direction, in one big sheet. */
  private bakeDepth(scene: THREE.Scene, c: THREE.Vector3, r: number, dirs: THREE.Vector3[]) {
    const T = this.tile, G = this.grid, at = this.atlas!, cam = new THREE.OrthographicCamera(-r, r, r, -r, 0, 2 * r), u = new THREE.Vector3(), v = new THREE.Vector3(); cam.matrixAutoUpdate = false; at.scissorTest = true;
    dirs.forEach((w, i) => {
      const s = w.z >= 0 ? 1 : -1, a = -1 / (s + w.z), b = w.x * w.y * a; u.set(1 + s * w.x * w.x * a, s * b, -s * w.x); v.set(b, s + w.y * w.y * a, -w.y); cam.matrix.makeBasis(u, v, w).setPosition(c.x + w.x * r, c.y + w.y * r, c.z + w.z * r); cam.updateMatrixWorld(true);
      const x = i % G * T, y = (i / G | 0) * T; at.viewport.set(x, y, T, T); at.scissor.set(x, y, T, T); this.gl.setRenderTarget(at); this.gl.clear(true, true, false); this.gl.render(scene, cam);
    }); at.scissorTest = false;
  }
  bake(scene: THREE.Scene, lo: number[], hi: number[], batches: number) {
    const c = new THREE.Vector3(...[0, 1, 2].map(k => (lo[k] + hi[k]) / 2)), size = new THREE.Vector3(...[0, 1, 2].map(k => hi[k] - lo[k])), r = size.length() / 2 * 1.03 || 1, S = this.tile * this.grid;
    if (!this.atlas) { const depthTexture = new THREE.DepthTexture(S, S, THREE.UnsignedIntType); depthTexture.compareFunction = THREE.LessEqualCompare; depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter; this.atlas = this.keep(new THREE.WebGLRenderTarget(S, S, { depthTexture, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false })); }
    const sh = this.shared; sh.ball.value.set(c.x, c.y, c.z, r); sh.bias.value = 2 * r / this.tile * .9; sh.atlas.value = this.atlas.depthTexture;
    if (batches) {
      const gx = size.x / 2 + size.y * .8 + r * .25, gz = size.z / 2 + size.y * .8 + r * .25, y = lo[1] - r * .002, own = { value: [] as THREE.Vector3[] };
      this.floorMap ??= this.keep(new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, generateMipmaps: false, depthBuffer: false }));
      this.floorBake ??= this.sheet(`varying vec2 vU; uniform vec2 half_; uniform float y, part; ${LOOKUP} void main(){ vec3 q = vec3((vU.x*2. - 1.)*half_.x + ball.x, y, (vU.y*2. - 1.)*half_.y + ball.z) - ball.xyz; float d = 0., n = 0.; for (int i = 0; i < DIRS; i++) { float l = .25 + dirs[i].y*dirs[i].y; n += l; d += l*(1. - seen(i, q)); } gl_FragColor = vec4(vec3(d/n*part), 1.); }`, { ...sh, dirs: own, half_: { value: new THREE.Vector2(gx, gz) }, y: { value: y }, part: { value: 1 / batches } }, { defines: { DIRS: this.dirs, GRID: this.grid }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
      this.gl.setRenderTarget(this.floorMap); this.gl.clear(true, false, false);
      for (let b = 0; b < batches; b++) { own.value = dome(this.dirs, b * golden / batches * 1.7 + b); this.bakeDepth(scene, c, r, own.value); this.pass(this.floorBake, this.floorMap); }
      if (!this.floor) {
        const g = this.keep(new THREE.PlaneGeometry(2 * gx, 2 * gz).rotateX(-Math.PI / 2)), m = this.keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, uniforms: { map: { value: this.floorMap.texture }, force: { value: 1 } }, vertexShader: `varying vec2 vU; void main(){ vU = vec2(uv.x, 1. - uv.y); gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }`,
          fragmentShader: `varying vec2 vU; uniform sampler2D map; uniform float force; void main(){ vec2 e = vU*2. - 1., t = vec2(1.2/512.); float s = (texture2D(map, vU).r*2. + texture2D(map, vU + t).r + texture2D(map, vU - t).r + texture2D(map, vU + vec2(t.x, -t.y)).r + texture2D(map, vU + vec2(-t.x, t.y)).r)/6.; s = s*s/(s + .14)*1.14*(1. - smoothstep(.3, 1., length(e))); gl_FragColor = vec4(0., 0., 0., s*force); }` }));
        this.floor = new THREE.Mesh(g, m); this.floor.position.set(c.x, y, c.z); this.floor.renderOrder = -1; this.floor.frustumCulled = false;
      }
    }
    this.bakeDepth(scene, c, r, sh.dirs.value);
  }
  dispose() { this.made.forEach(m => m.dispose()); this.quad.geometry.dispose(); }
}
