// The whole stack as one solid thing: light walks through it. What the window makes bright is solid, what it makes black is air.
type Data = Int16Array | Uint16Array | Uint8Array | Float32Array;
const MOST = 256;
const VERT = `#version 300 es
out vec2 p; void main(){ p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); gl_Position=vec4(p,0.,1.); }`;
const FRAG = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 p; out vec4 o; uniform sampler3D t; uniform mat3 m; uniform vec3 box, cell; uniform vec2 win, view; uniform float zoom, steps;
float at(vec3 q){ return clamp((texture(t,q).r-win.x)*win.y,0.,1.); }
void main(){
  vec3 a=m*vec3(p*view/zoom,-3.2), d=normalize(m*vec3(p*view/zoom*.72,3.2)), inv=1./d, u=(-box-a)*inv, v=(box-a)*inv, lo=min(u,v), hi=max(u,v);
  float n=max(max(lo.x,lo.y),max(lo.z,0.)), f=min(hi.x,min(hi.y,hi.z)); o=vec4(0.); if(f<=n) return;
  float s=2.*length(box)/steps; n+=s*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  vec3 L=normalize(m*vec3(-.45,.75,-1.)), c=vec3(0.); float A=0.;
  for(int i=0;i<900;i++){
    if(n>f||A>.985) break; vec3 w=a+d*n, q=w/box*.5+.5; float x=at(q), k=smoothstep(.13,.5,x); k*=k;
    if(k>.004){
      vec3 g=vec3(at(q+vec3(cell.x,0,0))-at(q-vec3(cell.x,0,0)),at(q+vec3(0,cell.y,0))-at(q-vec3(0,cell.y,0)),at(q+vec3(0,0,cell.z))-at(q-vec3(0,0,cell.z)));
      float e=length(g), z=1.-exp(-k*s*70.); vec3 N=e>1e-4?-g/e:-d; float l=max(dot(N,L),0.), r=pow(max(dot(reflect(d,N),L),0.),24.), edge=smoothstep(.02,.16,e);
      vec3 h=mix(vec3(.74,.70,.68),vec3(1.,.985,.955),smoothstep(.25,.9,x))*(mix(.7,.16+1.04*l,edge))+r*.14*edge; c+=(1.-A)*z*h; A+=(1.-A)*z;
    }
    n+=s;
  }
  o=vec4(c,A);
}`;
export class Solid {
  readonly canvas = document.createElement('canvas'); ok = false; done = false; private gl: WebGL2RenderingContext | null; private u: Record<string, WebGLUniformLocation | null> = {}; private yaw = -.55; private pitch = .16; private near = 1; private raf = 0; private rest = 0; private off = false; private lo = 0; private hi = 1; private slow = false; private last = 0;
  private box: [number, number, number]; private cell: [number, number, number]; private min: number; private span: number;
  constructor(data: Data, w: number, h: number, d: number, mm: [number, number, number], range: [number, number]) {
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' }); const k = [w, h, d].map(n => Math.max(1, Math.ceil(n / MOST))), [tw, th, td] = [Math.floor(w / k[0]) || 1, Math.floor(h / k[1]) || 1, Math.floor(d / k[2]) || 1];
    const size = [w * mm[0], h * mm[1], d * mm[2]], m = Math.hypot(...size) / 2.2; this.box = size.map(s => s / m) as [number, number, number]; this.cell = [1 / tw, 1 / th, 1 / td]; this.min = range[0]; this.span = range[1] - range[0] || 1; if (!gl) return;
    const pr = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(pr, x); } gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(pr)); return; } gl.useProgram(pr); for (const n of ['m', 'box', 'cell', 'win', 'view', 'zoom', 'steps']) this.u[n] = gl.getUniformLocation(pr, n);
    gl.bindTexture(gl.TEXTURE_3D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R16F, tw, th, td); if (gl.getError()) return; for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, a, b);
    this.ok = true; this.canvas.addEventListener('webglcontextlost', () => { this.ok = false; });
    /* Filled a few layers per frame, so nothing stalls. */
    const [kx, ky, kz] = k, layer = new Float32Array(tw * th), wh = w * h, share = 1 / (kx * ky * kz * this.span); let z = 0;
    const fill = () => { if (this.off || !this.ok) return; const t0 = performance.now(); for (; z < td && performance.now() - t0 < 9; z++) { layer.fill(0); for (let c = 0; c < kz; c++) for (let b = 0; b < ky; b++) for (let y = 0, q = 0; y < th; y++) { let s = (z * kz + c) * wh + (y * ky + b) * w; for (let x = 0; x < tw; x++, q++) for (let a = 0; a < kx; a++) layer[q] += data[s++] - this.min; } for (let q = 0; q < layer.length; q++) { const v = layer[q] * share; layer[q] = v > 0 ? Math.min(v, 4) : 0; } gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, z, tw, th, 1, gl.RED, gl.FLOAT, layer); } if (z < td) requestAnimationFrame(fill); else { this.done = true; this.canvas.style.opacity = '1'; this.draw(); } };
    this.canvas.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;opacity:0;transition:opacity .5s var(--ease)'; requestAnimationFrame(fill);
  }
  window(lo: number, hi: number) { if (lo === this.lo && hi === this.hi) return; this.lo = lo; this.hi = hi; this.draw(true); }
  turn(dx: number, dy: number) { this.yaw -= dx * .008; this.pitch = Math.min(1.57, Math.max(-1.57, this.pitch + dy * .008)); this.draw(true); }
  zoom(k: number) { this.near = Math.min(8, Math.max(.5, this.near * k)); this.draw(true); }
  reset() { this.yaw = -.55; this.pitch = .16; this.near = 1; this.draw(); }
  size(w: number, h: number) { const d = Math.min(2, devicePixelRatio), a = Math.max(1, Math.round(w)), b = Math.max(1, Math.round(h)); this.canvas.style.width = a + 'px'; this.canvas.style.height = b + 'px'; this.want = [a * d, b * d]; this.draw(); }
  private want = [1, 1];
  /** Coarse while it moves, fine once it rests. */
  draw(moving = false) { if (!this.done || !this.ok) return; cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => { this.paint(moving); clearTimeout(this.rest); if (moving) this.rest = window.setTimeout(() => { this.last = 0; this.paint(false); }, 140); }); }
  private paint(moving: boolean) {
    const gl = this.gl!; if (this.off || !this.ok) return; const now = performance.now(); if (moving && this.last && now - this.last > 60 && now - this.last < 400) this.slow = true; this.last = moving ? now : 0;
    const f = Math.min(1, Math.sqrt((moving ? this.slow ? 9e4 : 5e5 : 2.4e6) / (this.want[0] * this.want[1]))), w = Math.max(1, Math.round(this.want[0] * f)), h = Math.max(1, Math.round(this.want[1] * f)); if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), u = this.u, a = w / h;
    // Columns: right, up and forward of the eye, in the stack's own axes. Rows run front to back (+y), layers run up (+z).
    gl.viewport(0, 0, w, h); gl.uniformMatrix3fv(u.m, false, [cy, sy, 0, sy * sp, -cy * sp, cp, -sy * cp, cy * cp, sp]); gl.uniform3fv(u.box, this.box); gl.uniform3fv(u.cell, this.cell);
    const lo = (this.lo - this.min) / this.span, hi = (this.hi - this.min) / this.span; gl.uniform2f(u.win, lo, 1 / Math.max(1e-6, hi - lo)); gl.uniform2f(u.view, a > 1 ? a : 1, a > 1 ? 1 : 1 / a); gl.uniform1f(u.zoom, this.near); gl.uniform1f(u.steps, moving ? 200 : 520);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  dispose() { this.off = true; cancelAnimationFrame(this.raf); clearTimeout(this.rest); this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.remove(); }
}
