// Points gathered one by one from any reader, then coloured the way survey programs do: photo colours when there are any, height otherwise.
import type { Bytes, Input, Mesh, Opened, View } from '../../core/types.ts';

/** More points than this are thinned evenly while reading. */
export const MOST = 5e6;
const grow = <T extends Float32Array | Uint16Array | Uint8Array>(a: T, n: number): T => { const b = new (a.constructor as new (n: number) => T)(n); b.set(a as never); return b; };

export class Cloud {
  n = 0; seen = 0; ox = 0; oy = 0; oz = 0; pos: Float32Array; rgb?: Uint16Array; amp?: Float32Array; cls?: Uint8Array;
  up: 'y' | 'z' = 'z'; full = 0;   // full: the value that means "brightest", 0 to find out
  facts: Record<string, string | number | undefined> = {}; metres = false; dot?: number; private cap: number; private every: number;
  /** total may be a guess, or wrong: the arrays grow with what really arrives. */
  constructor(total: number, has: { rgb?: boolean; amp?: boolean; cls?: boolean } = {}) {
    if (!(total > 0)) throw new Error('This file holds no points.'); this.every = Math.max(1, Math.ceil(total / MOST)); this.cap = Math.min(65536, Math.ceil(total / this.every)); this.pos = new Float32Array(this.cap * 3);
    if (has.rgb) this.rgb = new Uint16Array(this.cap * 3); if (has.amp) this.amp = new Float32Array(this.cap); if (has.cls) this.cls = new Uint8Array(this.cap);
  }
  add(x: number, y: number, z: number, r = 0, g = 0, b = 0, amp = 0, cls = 0) {
    if (!(Math.abs(x) + Math.abs(y) + Math.abs(z) < 1e30)) return; if (this.seen++ % this.every) return; let n = this.n; if (n === 0) { this.ox = x; this.oy = y; this.oz = z; }
    if (n === this.cap) { if (n >= MOST * 1.2) { this.thin(); n = this.n; } else { this.cap = Math.min(Math.ceil(MOST * 1.2), this.cap * 2); this.pos = grow(this.pos, this.cap * 3); if (this.rgb) this.rgb = grow(this.rgb, this.cap * 3); if (this.amp) this.amp = grow(this.amp, this.cap); if (this.cls) this.cls = grow(this.cls, this.cap); } }
    const i = n * 3; this.pos[i] = x - this.ox; this.pos[i + 1] = y - this.oy; this.pos[i + 2] = z - this.oz; if (this.rgb) { this.rgb[i] = r; this.rgb[i + 1] = g; this.rgb[i + 2] = b; } if (this.amp) this.amp[n] = amp; if (this.cls) this.cls[n] = cls; this.n++;
  }
  private thin() { const h = this.n >> 1; for (let i = 0; i < h; i++) { for (let k = 0; k < 3; k++) { this.pos[i * 3 + k] = this.pos[i * 6 + k]; if (this.rgb) this.rgb[i * 3 + k] = this.rgb[i * 6 + k]; } if (this.amp) this.amp[i] = this.amp[i * 2]; if (this.cls) this.cls[i] = this.cls[i * 2]; } this.n = h; this.every *= 2; }

  show(): Opened {
    const n = this.n; if (!n) throw new Error('This file holds no points.'); const pos = this.pos.slice(0, n * 3), h = this.up === 'z' ? 2 : 1;
    // Dots as wide as the gaps between them. The view takes sizes of a unit or more for pixels, so a wide land is drawn smaller.
    const wide = [0, 1, 2].map(k => { const [a, b] = spread(pos, n, 3, k, 0); return b - a; }), gap = this.dot ? 0 : 1.6 * spacing(pos, n), k = gap > .5 ? .5 / gap : 1, drawn = k === 1 ? pos : pos.map(v => v * k), size = this.dot ?? (gap > 0 ? gap * k : undefined);
    const mesh = (colors: Float32Array): View => ({ kind: 'mesh', up: this.up, meshes: [{ positions: drawn, colors, mode: 'points', size } satisfies Mesh] }), also: { name: string; view: View }[] = [];
    const amp = this.amp && spread(this.amp, n, 1), high = spread(pos, n, 3, h), few = n <= 3e6;
    const photo = this.rgb && this.photo(), kinds = this.cls && new Set(this.cls.subarray(0, n)), looks: [string, () => Float32Array][] = [];
    if (photo) looks.push(['Colours', () => photo]);
    looks.push(['Height', () => { const o = new Float32Array(n * 3), [lo, hi] = high; for (let i = 0; i < n; i++) ramp((pos[i * 3 + h] - lo) / (hi - lo || 1), amp && !photo ? .62 + .5 * unit(this.amp![i], amp) : 1, o, i * 3); return o; }]);
    if (kinds && [...kinds].filter(k => k > 1 && CLASS[k]).length) looks.push(['Kinds', () => { const o = new Float32Array(n * 3); for (let i = 0; i < n; i++) o.set(CLASS[this.cls![i]] ?? CLASS[1], i * 3); return o; }]);
    if (amp && amp[1] > amp[0]) looks.push(['Echo', () => { const o = new Float32Array(n * 3); for (let i = 0; i < n; i++) o.fill(.16 + .7 * Math.sqrt(unit(this.amp![i], amp)), i * 3, i * 3 + 3); return o; }]);
    if (few) for (const [name, f] of looks.slice(1, 4)) also.push({ name, view: mesh(f()) });
    return { view: mesh(looks[0][1]()), also: also.length ? also : undefined, facts: { Points: this.seen.toLocaleString('en-US'), Shown: this.every > 1 ? `1 in ${this.every}` : undefined, Size: this.metres ? wide.map(w => w >= 100 ? Math.round(w) : +w.toPrecision(3)).join(' × ') + ' m' : undefined, ...this.facts } };
  }
  private photo() {
    const c = this.rgb!, n = this.n * 3; let top = 0, low = 65535; for (let i = 0; i < n; i++) { if (c[i] > top) top = c[i]; if (c[i] < low) low = c[i]; } if (top === low) return undefined;
    const by = this.full || (top <= 255 ? 255 : 65535), o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = c[i] / by; return o;
  }
}

const unit = (v: number, [lo, hi]: number[]) => Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1)));
/** The range that holds nearly everything, so that one bird does not flatten the hills. */
function spread(a: Float32Array, n: number, step: number, at = 0, cut = .01): [number, number] { const k = Math.max(1, Math.floor(n / 40000)), s = new Float32Array(Math.ceil(n / k)); for (let i = 0, j = 0; i < n; i += k) s[j++] = a[i * step + at]; s.sort(); return [s[Math.floor(cut * (s.length - 1))], s[Math.ceil((1 - cut) * (s.length - 1))]]; }

/** How far apart neighbours are, from how many small boxes the points touch. */
function spacing(p: Float32Array, n: number) {
  const box = [0, 1, 2].map(k => spread(p, n, 3, k, .004)), diag = Math.hypot(...box.map(b => b[1] - b[0])), step = Math.max(1, Math.floor(n / 300000)); if (!(diag > 0) || n < 50) return 0;
  for (let parts = 96; ; parts /= 2) {
    const side = diag / parts, cells = new Set<number>(); let used = 0; for (let i = 0; i < n; i += step) { let k = 0, out = false; for (let j = 0; j < 3; j++) { const q = p[i * 3 + j]; if (q < box[j][0] || q > box[j][1]) out = true; k = k * 128 + Math.floor((q - box[j][0]) / side); } if (!out) { cells.add(k); used++; } }
    if (used >= cells.size * 5 || parts <= 6) return Math.sqrt(cells.size * .75 / Math.max(1, used * step)) * side;   // boxes smaller than the gaps would see only the points
  }
}

// Low to high: deep water, reed, sand, clay. Mid tones only, to be seen on a white desk and on a black one.
const STOPS = [[.20, .27, .55], [.13, .47, .62], [.22, .62, .53], [.55, .70, .36], [.86, .68, .31], [.87, .45, .28], [.72, .25, .30]];
function ramp(t: number, k: number, o: Float32Array, at: number) { t = Math.min(.9999, Math.max(0, t)) * (STOPS.length - 1); const i = Math.floor(t), f = t - i, a = STOPS[i], b = STOPS[i + 1]; for (let j = 0; j < 3; j++) o[at + j] = Math.min(1, (a[j] + (b[j] - a[j]) * f) * k); }
/** The kinds surveyors sort points into, in the colours maps give them. */
const CLASS: Record<number, number[]> = { 0: [.6, .6, .62], 1: [.6, .6, .62], 2: [.66, .50, .34], 3: [.60, .76, .38], 4: [.36, .64, .32], 5: [.17, .48, .27], 6: [.86, .36, .27], 7: [.8, .2, .6], 9: [.23, .52, .80], 10: [.45, .40, .52], 11: [.42, .42, .46], 13: [.92, .75, .25], 14: [.92, .75, .25], 15: [.55, .35, .72], 16: [.92, .75, .25], 17: [.80, .62, .52], 18: [.8, .2, .6], 19: [.5, .6, .72], 20: [.55, .45, .35] };

/** A part that lives next to the file: by its path, or loose in the same folder. */
export async function near(input: Input, path: string): Promise<Bytes | null> { return await input.sibling(path) ?? (path.includes('/') ? await input.sibling(path.split('/').pop()!) : null); }
