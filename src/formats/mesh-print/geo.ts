import type { Bytes, Mesh } from '../../core/types.ts';

/** A float list that grows without boxing every number. */
export class Floats {
  a: Float32Array; n = 0;
  constructor(size = 3072) { this.a = new Float32Array(size); }
  room(k: number) { if (this.n + k > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  add(x: number, y: number, z: number) { this.room(3); this.a[this.n++] = x; this.a[this.n++] = y; this.a[this.n++] = z; }
  two(x: number, y: number) { this.room(2); this.a[this.n++] = x; this.a[this.n++] = y; }
  done() { return this.a.slice(0, this.n); }
}
export class Ints {
  a: Uint32Array; n = 0;
  constructor(size = 3072) { this.a = new Uint32Array(size); }
  add(x: number, y: number, z: number) { if (this.n + 3 > this.a.length) { const b = new Uint32Array(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = x; this.a[this.n++] = y; this.a[this.n++] = z; }
  done() { return this.a.slice(0, this.n); }
}

const POW = Array.from({ length: 23 }, (_, i) => 10 ** i);
/** Reads words and numbers straight from bytes: text models run to hundreds of megabytes. */
export class Scan {
  p: number; readonly b: Bytes;
  constructor(b: Bytes, p = 0) { this.b = b; this.p = p; if (!p && b[0] === 0xef && b[1] === 0xbb) this.p = 3; }
  get end() { return this.p >= this.b.length; }
  /** Skips blanks, but not the end of the line. */
  gap() { const b = this.b; let p = this.p, c; while ((c = b[p]) === 32 || c === 9 || c === 13 && b[p + 1] === 10 || c === 0 || c === 92 && (b[p + 1] === 10 || b[p + 1] === 13 && b[p + 2] === 10)) p += c === 92 ? b[p + 1] === 10 ? 2 : 3 : 1; this.p = p; return this; }
  get stop() { this.gap(); const c = this.b[this.p]; return c === undefined || c === 10 || c === 13 || c === 35; }
  next() { const b = this.b, n = b.length; let p = this.p; while (p < n && b[p] !== 10 && b[p] !== 13) p++; if (b[p] === 13 && b[p + 1] === 10) p++; this.p = p + 1; }
  rest() { this.gap(); const s = this.p; let p = s; const b = this.b; while (p < b.length && b[p] !== 10 && b[p] !== 13) p++; this.p = p; return new TextDecoder().decode(b.subarray(s, p)).trim(); }
  word() { this.gap(); const b = this.b, s = this.p; let p = s; while (p < b.length && b[p] > 32) p++; this.p = p; let o = ''; for (let i = s; i < Math.min(p, s + 200); i++) o += String.fromCharCode(b[i]); return o; }
  /** Skips blanks, line ends and # comments. */
  space() { const b = this.b; for (;;) { while (b[this.p] <= 32) this.p++; if (b[this.p] === 35) this.next(); else return this; } }
  num() {
    this.gap(); const b = this.b, s = this.p; let p = s, c = b[p], neg = false; if (c === 45) { neg = true; c = b[++p]; } else if (c === 43) c = b[++p];
    let m = 0, e = 0, d = 0, any = false; while (c >= 48 && c <= 57) { if (d < 17) { m = m * 10 + c - 48; if (m) d++; } else e++; any = true; c = b[++p]; }
    if (c === 46) { c = b[++p]; while (c >= 48 && c <= 57) { if (d < 17) { m = m * 10 + c - 48; if (m) d++; e--; } any = true; c = b[++p]; } }
    if (any && (c === 101 || c === 69)) { let q = p + 1, x = 0, en = false; if (b[q] === 45) { en = true; q++; } else if (b[q] === 43) q++; if (b[q] >= 48 && b[q] <= 57) { while (b[q] >= 48 && b[q] <= 57) x = Math.min(999, x * 10 + b[q++] - 48); e += en ? -x : x; p = q; } }
    if (!any) { while (b[p] > 32) p++; this.p = p; return NaN; } this.p = p;
    const v = e === 0 ? m : e > 0 ? m * (POW[e] ?? 10 ** e) : e >= -22 ? m / POW[-e] : m * 10 ** e; return neg ? -v : v;
  }
}

/** Cuts a polygon into triangles. at gives the position of corner i. Fans what is convex, clips ears off the rest. */
export function polygon(n: number, at: (i: number) => ArrayLike<number>, out: (a: number, b: number, c: number) => void) {
  if (n < 3) return; if (n === 3) return out(0, 1, 2);
  let nx = 0, ny = 0, nz = 0; const pts = Array.from({ length: n }, (_, i) => { const q = at(i); return [q[0], q[1], q[2]]; });
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), [u, v, s] = az >= ax && az >= ay ? [0, 1, nz] : ax >= ay ? [1, 2, nx] : [2, 0, ny], sg = s < 0 ? -1 : 1;
  const turn = (a: number[], b: number[], c: number[]) => sg * ((b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u]));
  let flat = true; for (let i = 0; i < n && flat; i++) if (turn(pts[i], pts[(i + 1) % n], pts[(i + 2) % n]) < 0) flat = false;
  if (flat || n > 4000) { for (let i = 1; i < n - 1; i++) out(0, i, i + 1); return; }
  const l = pts.map((_, i) => i); let miss = 0;
  for (let i = 0; l.length > 3 && miss <= l.length;) {
    const m = l.length, ia = l[(i + m - 1) % m], ib = l[i % m], ic = l[(i + 1) % m], a = pts[ia], b = pts[ib], c = pts[ic]; let ear = turn(a, b, c) > 0;
    if (ear) for (const k of l) { if (k === ia || k === ib || k === ic) continue; const q = pts[k]; if (q[u] === a[u] && q[v] === a[v] || q[u] === b[u] && q[v] === b[v] || q[u] === c[u] && q[v] === c[v]) continue; if (turn(a, b, q) >= 0 && turn(b, c, q) >= 0 && turn(c, a, q) >= 0) { ear = false; break; } }
    if (ear || turn(a, b, c) === 0 && miss > m / 2) { if (ear) out(ia, ib, ic); l.splice(i % m, 1); miss = 0; i = i % m ? i % m - 1 : 0; } else { miss++; i = (i + 1) % m; }
  }
  for (let i = 1; i < l.length - 1; i++) out(l[0], l[i], l[i + 1]);
}

export type Shape = { positions: Float32Array; indices: Uint32Array; uvs?: Float32Array };
/** A profile of [radius, height] turned around y. The seam is at the back, so a picture wraps once around. */
export function lathe(profile: [number, number][], seg = 48): Shape {
  const p = new Floats(), t = new Floats(), ix = new Ints(), W = seg + 1, lo = profile[0][1], h = profile[profile.length - 1][1] - lo || 1; for (const [r, y] of profile) for (let i = 0; i < W; i++) { const a = i % seg / seg * Math.PI * 2; p.add(-Math.sin(a) * r, y, -Math.cos(a) * r); t.two(i / seg, 1 - (y - lo) / h); }
  for (let k = 0; k + 1 < profile.length; k++) for (let i = 0; i < seg; i++) { const a = k * W + i, b = a + 1, c = a + W, d = b + W; if (profile[k][0]) ix.add(a, b, c); if (profile[k + 1][0]) ix.add(b, d, c); }
  return { positions: p.done(), indices: ix.done(), uvs: t.done() };
}
export const ball = (r = 1, n = 28) => lathe(Array.from({ length: n + 1 }, (_, i) => [i === 0 || i === n ? 0 : Math.sin(i / n * Math.PI) * r, -Math.cos(i / n * Math.PI) * r] as [number, number]), n * 2);
export const tube = (r0: number, r1: number, h: number, low = true, high = true, side = true, seg = 48): Shape => { const l: [number, number][] = side ? [[r0, -h / 2], [r1, h / 2]] : []; if (low && side) l.unshift([0, -h / 2]); if (high && side) l.push([0, h / 2]); return side ? lathe(l, seg) : merge([...low ? [lathe([[0, -h / 2], [r0, -h / 2]], seg)] : [], ...high ? [lathe([[r1, h / 2], [0, h / 2]], seg)] : []]); };
export function box(x: number, y: number, z: number): Shape {
  const a = x / 2, b = y / 2, c = z / 2, positions = new Float32Array(24), f = [0, 2, 3, 1, 4, 5, 7, 6, 0, 1, 5, 4, 2, 6, 7, 3, 0, 4, 6, 2, 1, 3, 7, 5], ix = new Ints(); for (let i = 0; i < 8; i++) positions.set([i & 1 ? a : -a, i & 2 ? b : -b, i & 4 ? c : -c], i * 3);
  for (let i = 0; i < 24; i += 4) { ix.add(f[i], f[i + 1], f[i + 2]); ix.add(f[i], f[i + 2], f[i + 3]); } return { positions, indices: ix.done() };
}
export function merge(l: Shape[]): Shape { let n = 0, m = 0; for (const s of l) { n += s.positions.length; m += s.indices.length; } const positions = new Float32Array(n), indices = new Uint32Array(m); n = m = 0; for (const s of l) { positions.set(s.positions, n); for (let i = 0; i < s.indices.length; i++) indices[m + i] = s.indices[i] + n / 3; n += s.positions.length; m += s.indices.length; } return { positions, indices }; }

export type Mat = number[];
export const ONE: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const mul = (a: Mat, b: Mat): Mat => { const o = new Array<number>(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
export const move = (x: number, y: number, z: number): Mat => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const grow = (x: number, y: number, z: number): Mat => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
export const spin = (x: number, y: number, z: number, a: number): Mat => { const l = Math.hypot(x, y, z); if (!l || !a) return ONE; x /= l; y /= l; z /= l; const c = Math.cos(a), s = Math.sin(a), t = 1 - c; return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1]; };
export const apply = (m: Mat, x: number, y: number, z: number) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

/** Colours by hand: "#RRGGBB", "#RRGGBBAA" or a few names. */
export const hex = (s: string | undefined): [number, number, number, number] | null => { const m = /^#?([\da-f]{6})([\da-f]{2})?$/i.exec(s?.trim() ?? ''); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, m[2] ? parseInt(m[2], 16) / 255 : 1]; };
export const count = (l: Mesh[]) => { let t = 0; for (const m of l) if ((m.mode ?? 'triangles') === 'triangles') t += (m.indices ? m.indices.length : m.positions.length / 3) / 3; return Math.round(t); };
/** Size of everything, matrices included. */
export function extent(l: Mesh[]) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const m of l) { const p = m.positions, t = m.matrix ?? ONE; for (let i = 0; i + 2 < p.length; i += 3) { for (let k = 0; k < 3; k++) { const v = t[k] * p[i] + t[4 + k] * p[i + 1] + t[8 + k] * p[i + 2] + t[12 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } } } return { lo, hi, size: hi.map((h, k) => h - lo[k]) }; }
export const mm = (s: number[]) => s.every(Number.isFinite) ? `${s.map(v => v < 10 ? +v.toFixed(2) : +v.toFixed(1)).join(' × ')} mm` : undefined;
/** The size of a picture next to a model is asked from its own decoder. */
export const picture = (data: Bytes, name = '') => { const t = data[0] === 0x89 ? 'image/png' : data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg' : data[0] === 0x47 && data[1] === 0x49 ? 'image/gif' : data[0] === 0x42 && data[1] === 0x4d ? 'image/bmp' : data[0] === 0x52 && data[8] === 0x57 ? 'image/webp' : /\.svg$/i.test(name) ? 'image/svg+xml' : ''; return t ? { w: 0, h: 0, blob: { type: t, data } } : undefined; };
