// Light and touch for molecules. Balls are drawn as true spheres on flat cards, so they are round at any size and a hundred thousand of them cost little.
import * as THREE from 'three';

const LIGHT = `
uniform vec3 paper; uniform float near_, far_, haze, night;
vec3 lin(vec3 c){ return mix(c/12.92, pow((c + .055)/1.055, vec3(2.4)), step(.04045, c)); }
vec3 srgb(vec3 c){ return mix(c*12.92, 1.055*pow(max(c, vec3(0.)), vec3(1./2.4)) - .055, step(.0031308, c)); }
vec4 lit(vec3 ink, vec3 n, vec3 v, vec4 crowd, mat3 turn, float gloss){
  vec3 a = lin(ink), m = n*turn;   // back into the molecule, where the crowding was counted
  float ao = exp(-max(0., crowd.w*.25 + dot(m, crowd.xyz)*.5)*1.15);
  vec3 open = ao/(1. - a*(1. - ao)*.75);
  vec3 k = normalize(vec3(-.42, .72, .62)), f = normalize(vec3(.75, -.1, .5)), h = normalize(k + v);
  float d = max(0., dot(n, k)*.62 + .38), sky = n.y*.5 + .5;
  vec3 c = a*open*(mix(vec3(.30,.31,.34), vec3(.62,.64,.67), sky) + d*d*.78*mix(.55, 1., ao) + max(0., dot(n, f))*vec3(.13,.135,.15));
  float e = 1. - max(0., dot(n, v)); c *= 1. - .28*e*e*e*(1. - night); c += (pow(max(0., dot(n, h)), 70.)*.2 + e*e*e*e*.05*sky*night)*ao*gloss;
  float p = max(c.r, max(c.g, c.b)); if (p > .72) { float n = 1. - .0784/(p - .44); c = mix(vec3(n), c*n/p, 1./(.2*(p - n) + 1.)); }
  return vec4(srgb(c), 1.);
}
vec3 away(vec3 c, float z){ float t = clamp((-z - near_)/max(1e-3, far_ - near_), 0., 1.); return mix(c, paper, t*t*(3. - 2.*t)*haze); }`;
const BALL_V = `attribute vec4 ball; attribute vec4 ink; attribute vec4 crowd; uniform float swell; varying vec3 vP; flat varying vec4 vB; flat varying vec4 vI; flat varying vec4 vC;
void main(){ vec3 c = (modelViewMatrix*vec4(ball.xyz, 1.)).xyz; float r = ball.w*swell, l = length(c); vec3 z = -c/l, x = normalize(cross(vec3(0.,1.,0.), z)), y = cross(z, x); float k = r*l/sqrt(max(1e-6, l*l - r*r))*1.04; vP = c + (x*position.x + y*position.y)*k; vB = vec4(c, r); vI = ink; vC = crowd; gl_Position = projectionMatrix*vec4(vP, 1.); }`;
const BALL_F = `precision highp float; varying vec3 vP; flat varying vec4 vB; flat varying vec4 vI; flat varying vec4 vC; uniform mat4 projectionMatrix; uniform mat3 turn; ${LIGHT}
void main(){ vec3 d = normalize(vP); float b = dot(d, vB.xyz); vec3 q = d*b - vB.xyz; float off = length(q), px = fwidth(off), a = clamp((vB.w - off)/max(px, 1e-6) + .5, 0., 1.); if (a <= 0.) discard; float s = sqrt(max(0., vB.w*vB.w - off*off)); vec3 p = d*(b - s), n = normalize(p - vB.xyz);
  vec4 c = projectionMatrix*vec4(p, 1.); gl_FragDepth = c.z/c.w*.5 + .5; vec4 o = lit(vI.rgb, n, -d, vC, turn, 1.); gl_FragColor = vec4(away(o.rgb, p.z), a); }`;
const ROD_V = `attribute vec4 from; attribute vec3 to; attribute vec4 inkA, inkB, crowdA, crowdB; varying vec3 vP; varying vec3 vN; varying float vT; flat varying vec4 vA; flat varying vec4 vZ; varying vec4 vC;
void main(){ vec3 d = to - from.xyz; float l = max(1e-5, length(d)); vec3 z = d/l, x = normalize(abs(z.y) < .9 ? cross(vec3(0.,1.,0.), z) : cross(vec3(1.,0.,0.), z)), y = cross(z, x), n = x*position.x + y*position.y; vT = position.z; vec4 p = modelViewMatrix*vec4(from.xyz + n*from.w + d*position.z, 1.); vP = p.xyz; vN = mat3(modelViewMatrix)*n; vA = inkA; vZ = inkB; vC = mix(crowdA, crowdB, position.z); gl_Position = projectionMatrix*p; }`;
const ROD_F = `precision highp float; varying vec3 vP; varying vec3 vN; varying float vT; flat varying vec4 vA; flat varying vec4 vZ; varying vec4 vC; uniform mat3 turn; ${LIGHT}
void main(){ float w = fwidth(vT); vec3 ink = mix(vA.rgb, vZ.rgb, clamp((vT - .5)/max(w, 1e-6) + .5, 0., 1.)); vec4 o = lit(ink, normalize(vN), normalize(-vP), vC, turn, 1.); gl_FragColor = vec4(away(o.rgb, vP.z), 1.); }`;
const SKIN_V = `attribute vec4 ink; attribute vec4 crowd; varying vec3 vP; varying vec3 vN; varying vec4 vI; varying vec4 vC; void main(){ vec4 p = modelViewMatrix*vec4(position, 1.); vP = p.xyz; vN = mat3(modelViewMatrix)*normal; vI = ink; vC = crowd; gl_Position = projectionMatrix*p; }`;
const SKIN_F = `precision highp float; varying vec3 vP; varying vec3 vN; varying vec4 vI; varying vec4 vC; uniform mat3 turn; ${LIGHT}
void main(){ vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; vec4 o = lit(vI.rgb, n, normalize(-vP), vC, turn, .7); gl_FragColor = vec4(away(o.rgb, vP.z), 1.); }`;

export class Paint {
  readonly shared: Record<string, THREE.IUniform>; private junk: { dispose(): void }[] = [];
  constructor(paper: THREE.Color, dark: boolean) { this.shared = { paper: { value: new THREE.Vector3(paper.r, paper.g, paper.b) }, near_: { value: 0 }, far_: { value: 1 }, haze: { value: 0 }, night: { value: dark ? 1 : 0 }, turn: { value: new THREE.Matrix3() }, swell: { value: 1 } }; }
  private mat(v: string, f: string, extra: Partial<THREE.ShaderMaterialParameters> = {}) { const m = new THREE.ShaderMaterial({ vertexShader: v, fragmentShader: f, uniforms: this.shared, ...extra }); this.junk.push(m); return m; }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material) { this.junk.push(g); const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o; }
  balls(ball: Float32Array, ink: Uint8Array, crowd: Float32Array) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('ball', new THREE.InstancedBufferAttribute(ball, 4)); g.setAttribute('ink', new THREE.InstancedBufferAttribute(ink, 4, true)); g.setAttribute('crowd', new THREE.InstancedBufferAttribute(crowd, 4)); g.instanceCount = ball.length / 4; return this.mesh(g, this.mat(BALL_V, BALL_F, { alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide })); }
  rods(r: { from: number[]; to: number[]; inkA: number[]; inkB: number[]; crowdA: number[]; crowdB: number[] }) {
    const n = r.to.length / 3, S = n > 60000 ? 6 : n > 8000 ? 10 : 24, p: number[] = [], ix: number[] = [], g = new THREE.InstancedBufferGeometry(); for (let i = 0; i < S; i++) { const a = i / S * 2 * Math.PI; p.push(Math.cos(a), Math.sin(a), 0, Math.cos(a), Math.sin(a), 1); const q = i * 2, w = (i + 1) % S * 2; ix.push(q, w, q + 1, w, w + 1, q + 1); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setIndex(ix); const f = (k: string, a: number[], s: number) => g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a), s)), u = (k: string, a: number[]) => g.setAttribute(k, new THREE.InstancedBufferAttribute(new Uint8Array(a), 4, true)); f('from', r.from, 4); f('to', r.to, 3); u('inkA', r.inkA); u('inkB', r.inkB); f('crowdA', r.crowdA, 4); f('crowdB', r.crowdB, 4); g.instanceCount = n; return this.mesh(g, this.mat(ROD_V, ROD_F));
  }
  skin(s: { pos: Float32Array; nor: Int8Array; col: Uint8Array; ao: Float32Array; idx: Uint32Array }) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 4, true)); g.setAttribute('ink', new THREE.BufferAttribute(s.col, 4, true)); g.setAttribute('crowd', new THREE.BufferAttribute(s.ao, 4)); g.setIndex(new THREE.BufferAttribute(s.idx, 1)); return this.mesh(g, this.mat(SKIN_V, SKIN_F, { side: THREE.DoubleSide })); }
  dispose() { this.junk.forEach(j => j.dispose()); }
}

/** A thing held in the hand: it tumbles freely, with a little weight, and stops. */
export class Hand {
  readonly q = new THREE.Quaternion(); readonly at = new THREE.Vector3(); dist = 1; private want = 1; private wantAt = new THREE.Vector3(); private v = [0, 0]; private pts = new Map<number, [number, number]>(); private last = 0; private slide = false; busy = false; touched = false;
  private off = new AbortController(); readonly host: HTMLElement; readonly wake: () => void; least = 1; most = 1e9; fov = 28; private home = 1;
  constructor(host: HTMLElement, wake: () => void, focus: (x: number, y: number) => void) {
    this.host = host; this.wake = wake; host.style.touchAction = 'none'; const o = { signal: this.off.signal, passive: false }, on = <T extends Event>(t: string, f: (e: T) => void) => host.addEventListener(t, f as (e: Event) => void, o);
    on<WheelEvent>('wheel', e => { e.preventDefault(); const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)), dy = Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode === 1 ? 20 : 1))); if (e.ctrlKey || e.metaKey || mouse) this.zoom(Math.exp(-dy * (mouse ? .005 : .012)), e.clientX, e.clientY); else if (e.shiftKey) this.pan(-e.deltaX, -e.deltaY); else this.turn(-e.deltaX, -e.deltaY); });
    on<PointerEvent>('pointerdown', e => { try { host.setPointerCapture(e.pointerId); } catch { /* gone already */ } this.pts.set(e.pointerId, [e.clientX, e.clientY]); this.slide = e.button > 0 || e.shiftKey; this.v = [0, 0]; this.last = performance.now(); this.busy = this.touched = true; });
    on<PointerEvent>('pointermove', e => {
      const p = this.pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; if (this.pts.size > 1) { const o = [...this.pts].find(([i]) => i !== e.pointerId)![1], a = [p[0] - o[0], p[1] - o[1]], b = [e.clientX - o[0], e.clientY - o[1]], la = Math.hypot(...a), lb = Math.hypot(...b); if (la > 8 && lb > 8) { this.zoom(lb / la, (e.clientX + o[0]) / 2, (e.clientY + o[1]) / 2); this.spin(0, 0, 1, Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * -1); } this.pan(dx / 2, dy / 2); }
      else if (this.slide) this.pan(dx, dy); else { const n = performance.now(), dt = Math.max(1, n - this.last); this.last = n; this.v = [this.v[0] * .6 + dx / dt * .4, this.v[1] * .6 + dy / dt * .4]; this.turn(dx, dy); } this.pts.set(e.pointerId, [e.clientX, e.clientY]);
    });
    const up = (e: PointerEvent) => { if (!this.pts.delete(e.pointerId) || this.pts.size) return; this.busy = false; if (this.slide || performance.now() - this.last > 60) this.v = [0, 0]; this.wake(); }; on('pointerup', up); on('pointercancel', up); on('contextmenu', e => e.preventDefault()); on<MouseEvent>('dblclick', e => focus(e.clientX, e.clientY));
    let g = 1; on<Event>('gesturestart', e => { e.preventDefault(); g = 1; }); on<Event>('gesturechange', e => { e.preventDefault(); const x = e as unknown as { scale: number; clientX: number; clientY: number }; this.zoom(x.scale / g, x.clientX, x.clientY); g = x.scale; });
  }
  get unit() { return 2 * this.want * Math.tan(this.fov * Math.PI / 360) / (this.host.clientHeight || 1); }
  spin(x: number, y: number, z: number, a: number) { this.q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z), a)); this.at.applyAxisAngle(new THREE.Vector3(x, y, z), 0); this.touched = true; this.wake(); }
  turn(dx: number, dy: number) { const l = Math.hypot(dx, dy); if (l) this.spin(dy / l, dx / l, 0, l * .0075); }
  pan(dx: number, dy: number) { const u = this.unit; this.at.x -= dx * u; this.at.y += dy * u; this.wantAt.copy(this.at); this.touched = true; this.wake(); }
  zoom(k: number, x?: number, y?: number) { const was = this.unit; this.want = Math.max(this.least, Math.min(this.most, this.want / k)); if (x !== undefined) { const r = this.host.getBoundingClientRect(), d = was - this.unit; this.wantAt.x += (x - r.left - r.width / 2) * d; this.wantAt.y -= (y! - r.top - r.height / 2) * d; } this.touched = true; this.wake(); }
  /** at is the point in the turned molecule that sits in the middle. */
  go(x: number, y: number, z: number, dist: number, now = false) { this.wantAt.set(x, y, z); this.want = dist; if (now) { this.at.copy(this.wantAt); this.dist = dist; } this.wake(); }
  frame(home: number) { this.home = home; }
  fit() { this.go(0, 0, 0, this.home); }
  /** One step of time. Returns true while anything still moves. */
  step(dt: number) { let on = this.busy; const k = 1 - Math.exp(-dt / 70), d = this.want / this.dist; if (Math.abs(d - 1) > .0005) { this.dist *= d ** k; on = true; } else this.dist = this.want; if (this.at.distanceTo(this.wantAt) > this.want * 1e-4) { this.at.lerp(this.wantAt, k); on = true; } else this.at.copy(this.wantAt); if (!this.busy && Math.hypot(...this.v) > .012) { this.turn(this.v[0] * dt, this.v[1] * dt); const f = Math.exp(-dt / 230); this.v = [this.v[0] * f, this.v[1] * f]; on = true; } return on; }
  dispose() { this.off.abort(); }
}
