import type { Mesh } from '../../core/types.ts';
import { Floats } from './geo.ts';

type RGB = [number, number, number];
const c = (h: number): RGB => [(h >> 16) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];
/** What the nozzle is doing. The order is the order people care about. */
const KINDS: [string, RegExp, RGB][] = [
  ['Outer wall', /outer|external|inset|overhang p|overhang w/i, c(0xf0803c)], ['Bridge', /bridge/i, c(0x5b93d6)], ['Support', /support|raft/i, c(0x74c08a)], ['Skirt and brim', /skirt|brim|draft/i, c(0x3f9d8d)], ['Tower', /tower|prime|wipe|flush/i, c(0xa9b8b0)],
  ['Top', /top|iron|roof/i, c(0xe2574c)], ['Inner wall', /inner|perimeter|wall|shell|loop/i, c(0xf5c451)], ['Solid', /solid|skin|floor|bottom|surface/i, c(0x9a78cf)], ['Gap', /gap/i, c(0xe9e6df)], ['Infill', /fill|sparse/i, c(0xb8453f)], ['Start', /custom|start|purge/i, c(0x8d979c)], ['Print', /./, c(0xef8a4a)],
];
const seen = new Map<string, number>();
export const kindOf = (s: string) => { let k = seen.get(s); if (k === undefined) { k = KINDS.findIndex(x => x[1].test(s)); if (k < 0) k = KINDS.length - 1; if (seen.size < 5000) seen.set(s, k); } return k; };
export const PRINT = KINDS.length - 1;
const TOOLS = [0xef8a4a, 0x4a90d9, 0x5fb878, 0xb07cd8, 0xe2574c, 0x3fb3b0, 0xf0c04a, 0x8d979c].map(c);

/** Collects lines of plastic. Points on a straight line are dropped as they come. */
export class Track {
  bins = new Map<number, { p: Floats; w: Floats; starts: number[] }>(); segs = 0; tools = new Set<number>(); layers = 0; lo = Infinity; heights = new Map<number, number>();
  private key = -1; private x = NaN; private y = NaN; private z = NaN; private top = -Infinity; private under = 0; private h = .2;
  /** From a to b. w: width in mm, or minus the filament length per mm of path. h: 0 when it must be found out. */
  line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, kind: number, tool: number, w: number, h: number) {
    if (!Number.isFinite(ax + ay + az + bx + by + bz)) return;
    if (bz > this.top + 1e-4) { this.under = this.top < -1e9 ? 0 : this.top; const d = bz - this.under; if (d < 2.5) { this.h = d; const k = Math.round(d * 1000); this.heights.set(k, (this.heights.get(k) ?? 0) + 1); } this.top = bz; this.layers++; } if (!h) h = this.h; if (w < 0) w = -Math.max(1e-5, -w / h);
    const key = tool * 100 + kind; let b = this.bins.get(key); if (!b) this.bins.set(key, b = { p: new Floats(), w: new Floats(), starts: [] }); this.tools.add(tool); this.segs++;
    const n = b.p.n, joined = key === this.key && ax === this.x && ay === this.y && az === this.z; this.key = key; this.x = bx; this.y = by; this.z = bz;
    if (joined && n / 3 - b.starts[b.starts.length - 1] >= 2 && Math.abs(b.w.a[b.w.n - 2] - w) < .02) { const p = b.p.a, ux = bx - p[n - 6], uy = by - p[n - 5], uz = bz - p[n - 4], l = Math.hypot(ux, uy, uz), vx = p[n - 3] - p[n - 6], vy = p[n - 2] - p[n - 5], vz = p[n - 1] - p[n - 4], t = (vx * ux + vy * uy + vz * uz) / (l * l || 1); if (l < 60 && t > 0 && t < 1 && Math.hypot(vx - ux * t, vy - uy * t, vz - uz * t) < .006) { p[n - 3] = bx; p[n - 2] = by; p[n - 1] = bz; return; } }
    if (!joined) { b.starts.push(n / 3); b.p.add(ax, ay, az); b.w.two(w, h); } b.p.add(bx, by, bz); b.w.two(w, h);
  }
  get points() { let n = 0; for (const b of this.bins.values()) n += b.p.n / 3; return n; }
  /** Filament length says how wide a line is once the filament's own thickness is known: 1.75 mm or 2.85 mm. */
  private thick() { const l: number[] = []; for (const b of this.bins.values()) for (let i = 0; i < b.w.n; i += Math.max(2, (b.w.n >> 12) * 2)) if (b.w.a[i] < 0) l.push(-b.w.a[i]); if (!l.length) return 0; const m = l.sort((a, b) => a - b)[l.length >> 1], a = Math.PI / 4 * 1.75 ** 2, b = Math.PI / 4 * 2.85 ** 2; return Math.abs(Math.log(m * a / .45)) <= Math.abs(Math.log(m * b / .45)) ? a : b; }
  private look(key: number, colours: RGB[]): { name: string; color: RGB } { const k = KINDS[key % 100], t = Math.floor(key / 100); return this.tools.size > 1 ? { name: `Tool ${t + 1}`, color: colours[t] ?? TOOLS[t % TOOLS.length] } : { name: k[0], color: k[2] }; }
  /** Every line as a bead of plastic: four corners at each point, shaded round. */
  beads(colours: RGB[]): Mesh[] {
    const area = this.thick(), out: Mesh[] = [];
    for (const [key, b] of this.bins) {
      const N = b.p.n / 3, p = b.p.a, pos = new Float32Array(N * 12), nor = new Float32Array(N * 12), ix = new Uint32Array((N - b.starts.length) * 24 + b.starts.length * 12); let q = 0;
      for (let s = 0; s < b.starts.length; s++) {
        const from = b.starts[s], to = s + 1 < b.starts.length ? b.starts[s + 1] : N, loop = to - from > 3 && Math.hypot(p[from * 3] - p[to * 3 - 3], p[from * 3 + 1] - p[to * 3 - 2], p[from * 3 + 2] - p[to * 3 - 1]) < .05; let dx = 1, dy = 0;
        for (let i = from; i < to; i++) {
          const a = i > from ? i - 1 : loop ? to - 2 : -1, c = i < to - 1 ? i + 1 : loop ? from + 1 : -1, dir = (j: number, k: number) => { const x = p[k * 3] - p[j * 3], y = p[k * 3 + 1] - p[j * 3 + 1], l = Math.hypot(x, y); return l > 1e-9 ? [x / l, y / l] : null; }, u = a >= 0 ? dir(a, i) : null, v = c >= 0 ? dir(i, c) : null, e = u ?? v ?? [dx, dy], f = v ?? e; let mx = e[0] + f[0], my = e[1] + f[1], l = Math.hypot(mx, my); if (l < .3) { mx = e[0]; my = e[1]; l = 1; } dx = mx / l; dy = my / l; const stretch = Math.min(1.6, 1 / Math.max(.5, dx * e[0] + dy * e[1]));
          const w0 = b.w.a[i * 2], h = b.w.a[i * 2 + 1], w = (w0 < 0 ? Math.min(Math.max(-w0 * area, .25), 1.4) : w0) / 2 * stretch, x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], o = i * 12;
          pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; pos[o + 3] = x + dy * w; pos[o + 4] = y - dx * w; pos[o + 5] = z - h / 2; pos[o + 6] = x; pos[o + 7] = y; pos[o + 8] = z - h; pos[o + 9] = x - dy * w; pos[o + 10] = y + dx * w; pos[o + 11] = z - h / 2; nor[o + 2] = 1; nor[o + 3] = dy; nor[o + 4] = -dx; nor[o + 8] = -1; nor[o + 9] = -dy; nor[o + 10] = dx;
          if (i > from) { const A = (i - 1) * 4, B = i * 4; for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; ix[q++] = A + k; ix[q++] = A + n; ix[q++] = B + k; ix[q++] = A + n; ix[q++] = B + n; ix[q++] = B + k; } }
        }
        const A = from * 4, B = (to - 1) * 4; ix.set([A, A + 2, A + 1, A, A + 3, A + 2, B, B + 1, B + 2, B, B + 2, B + 3], q); q += 12;
      }
      out.push({ ...this.look(key, colours), positions: pos, normals: nor, indices: ix, rough: .5 });
    }
    return out;
  }
  lines(colours: RGB[], every = 1): Mesh[] { const out: Mesh[] = []; for (const [key, b] of this.bins) { const N = b.p.n / 3, ix = new Uint32Array((N - b.starts.length) * 2); let q = 0, s = 0; for (let i = 0; i < N; i++) { if (b.starts[s] === i) { s++; continue; } ix[q++] = i - 1; ix[q++] = i; } out.push({ ...this.look(key, colours), positions: b.p.done(), indices: ix, mode: 'lines', size: every }); } return out; }
}
