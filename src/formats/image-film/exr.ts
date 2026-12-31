import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened, View } from '../../core/types.ts';
import { unpack, NAMES, LINES, type Lane } from './exr-codecs.ts';
import { halves } from './half.ts';
import { develop, paint, primaries, roomFor, square, stretch, toXyz, R709, type Row } from './tone.ts';

interface Channel { name: string; type: 0 | 1 | 2; xs: number; ys: number; linear: boolean }
interface Part { name: string; view: string; attr: Record<string, unknown>; ch: Channel[]; how: number; dw: number[]; sw: number[]; w: number; h: number; tile?: { w: number; h: number; mode: number; up: boolean }; deep: boolean; at: number[] }
export interface Plane { w: number; h: number; xs: number; ys: number; type: 0 | 1 | 2; d: Uint32Array | Uint16Array | Float32Array }
const SIZE = [4, 2, 4], count = (a: number, b: number, s: number) => Math.floor(b / s) - Math.ceil(a / s) + 1;

function header(r: Reader, multi: boolean): Part {
  const a: Record<string, unknown> = {}; const str = () => { const s = r.cstr(); if (s.length > 255) throw new Error('bad name'); return s; };
  for (let n = 0; n < 4096; n++) {
    const name = str(); if (!name) break; const type = str(), size = r.i32(); if (size < 0 || size > r.left) throw new Error('bad header'); const end = r.pos + size, f = (n: number) => Array.from({ length: n }, () => r.f32());
    if (type === 'chlist') { const c: Channel[] = []; while (r.pos < end - 1 && c.length < 4096) { const name = str(), t = r.i32(), lin = r.u8(); r.skip(3); const xs = r.i32(), ys = r.i32(); if (t < 0 || t > 2 || xs < 1 || ys < 1 || xs > 64 || ys > 64) throw new Error('bad channel'); c.push({ name, type: t as 0, linear: !!lin, xs, ys }); } a[name] = c; }
    else if (type === 'box2i') a[name] = [r.i32(), r.i32(), r.i32(), r.i32()]; else if (type === 'compression' || type === 'lineOrder' || type === 'envmap') a[name] = r.u8(); else if (type === 'float') a[name] = r.f32(); else if (type === 'double') a[name] = r.f64(); else if (type === 'int') a[name] = r.i32();
    else if (type === 'chromaticities') a[name] = f(8); else if (type === 'rational') a[name] = r.i32() / r.u32(); else if (type === 'v2f') a[name] = f(2); else if (type === 'v3f') a[name] = f(3); else if (type === 'tiledesc') { const w = r.u32(), h = r.u32(), m = r.u8(); a[name] = { w, h, mode: m & 15, up: m >> 4 === 1 }; }
    else if (type === 'string') a[name] = r.text(size); else if (type === 'stringvector') { const l: string[] = []; while (r.pos + 4 <= end) { const n = r.i32(); if (n < 0 || r.pos + n > end) break; l.push(r.str(n)); } a[name] = l; }
    r.seek(end);
  }
  const dw = a.dataWindow as number[], ch = a.channels as Channel[], how = a.compression as number, t = a.tiles as Part['tile'], kind = String(a.type ?? ''); if (!dw || !ch?.length || how === undefined) throw new Error('incomplete header'); if (how >= NAMES.length) throw new Error('packed in a way that is not read yet');
  const w = dw[2] - dw[0] + 1, h = dw[3] - dw[1] + 1; roomFor(w, h, r.b.length, 20000); if (t && (!t.w || !t.h || t.w > 65536 || t.h > 65536)) throw new Error('bad tiles');
  return { name: String(a.name ?? ''), view: String(a.view ?? ''), attr: a, ch, how, dw, sw: a.displayWindow as number[] ?? dw, w, h, tile: kind ? (/tile/.test(kind) ? t : undefined) : multi ? undefined : t, deep: /^deep/.test(kind), at: [] };
}

export function parse(b: Bytes) {
  const r = new Reader(b); if (r.u32() !== 20000630) throw new Error('not OpenEXR'); const flags = r.u32(), multi = !!(flags & 0x1000), parts: Part[] = [];
  if (multi) { while (parts.length < 1024 && b[r.pos]) parts.push(header(r, true)); r.skip(1); } else { const p = header(r, false); if (flags & 0x800) p.deep = true; if (!(flags & 0x200) && !p.attr.type) p.tile = undefined; parts.push(p); }
  for (const p of parts) {
    let n = 0; const t = p.tile, lv = (s: number, l: number) => Math.max(1, t!.up ? Math.ceil(s / 2 ** l) : Math.floor(s / 2 ** l)), lg = (s: number) => { const v = Math.log2(s); return (t!.up ? Math.ceil(v) : Math.floor(v)) + 1; };
    if (!t) n = Math.ceil(p.h / LINES[p.how]); else if (t.mode === 0) n = Math.ceil(p.w / t.w) * Math.ceil(p.h / t.h); else if (t.mode === 1) for (let l = 0, k = lg(Math.max(p.w, p.h)); l < k; l++) n += Math.ceil(lv(p.w, l) / t.w) * Math.ceil(lv(p.h, l) / t.h); else for (let j = 0; j < lg(p.h); j++) for (let i = 0; i < lg(p.w); i++) n += Math.ceil(lv(p.w, i) / t.w) * Math.ceil(lv(p.h, j) / t.h);
    n = Number(p.attr.chunkCount ?? n) || n; if (n * 8 > r.left) { if (n > 1e7) throw new Error('bad table'); n = Math.floor(r.left / 8); } const first = t ? Math.ceil(p.w / t.w) * Math.ceil(p.h / t.h) : n;
    for (let i = 0; i < n; i++) { const o = r.u64(); if (i < first) p.at.push(o); }
  }
  // A crashed render leaves the table empty; the blocks themselves are still in order.
  if (parts.length === 1 && !parts[0].deep && parts[0].at.some(o => !o)) { const p = parts[0], head = p.tile ? 20 : 8; let o = r.pos; p.at = []; while (o + head <= b.length) { const n = r.v.getInt32(o + head - 4, true); if (n <= 0 || o + head + n > b.length) break; p.at.push(o); o += head + n; } }
  return { parts, multi };
}

/** Channel planes at full size. Damaged blocks stay black. */
export function planes(b: Bytes, p: Part, part: number, multi: boolean, want: Set<string>): Map<string, Plane> {
  const out = new Map<string, Plane>(), v = new DataView(b.buffer, b.byteOffset, b.byteLength), [X0, Y0, X1, Y1] = p.dw, t = p.tile; let good = 0, why: unknown;
  for (const c of p.ch) if (want.has(c.name)) { const w = count(X0, X1, c.xs), h = count(Y0, Y1, c.ys); if (w > 0 && h > 0) out.set(c.name, { w, h, xs: c.xs, ys: c.ys, type: c.type, d: c.type === 1 ? new Uint16Array(w * h) : c.type === 2 ? new Float32Array(w * h) : new Uint32Array(w * h) }); }
  for (const o0 of p.at) {
    try {
      let o = o0; if (!o || o + 8 > b.length) continue; if (multi) { if (v.getInt32(o, true) !== part) continue; o += 4; }
      let x0 = X0, y0: number, w = p.w, h: number;
      if (t) { const tx = v.getInt32(o, true), ty = v.getInt32(o + 4, true); if (v.getInt32(o + 8, true) || v.getInt32(o + 12, true)) continue; o += 16; x0 = X0 + tx * t.w; y0 = Y0 + ty * t.h; w = Math.min(t.w, X1 - x0 + 1); h = Math.min(t.h, Y1 - y0 + 1); }
      else { y0 = v.getInt32(o, true); o += 4; h = Math.min(LINES[p.how], Y1 - y0 + 1); }
      if (w < 1 || h < 1 || y0 < Y0 || x0 < X0) continue;
      if (p.deep) { deep(b, v, o, p, x0 - X0, y0 - Y0, w, h, out); good++; continue; }
      const n = v.getInt32(o, true); o += 4; if (n < 0 || n > b.length) continue; let raw = 0; const lanes: Lane[] = p.ch.map(c => ({ name: c.name, type: c.type, size: SIZE[c.type], linear: c.linear, w: Math.max(0, count(x0, x0 + w - 1, c.xs)), rows: [] }));
      const starts: Int32Array[] = lanes.map(() => new Int32Array(h).fill(-1)); for (let y = 0; y < h; y++) lanes.forEach((l, i) => { if ((y0 + y) % p.ch[i].ys === 0) { starts[i][y] = raw; l.rows.push(raw); raw += l.w * l.size; } });
      const s = unpack(p.how, b.subarray(o, o + n), raw, lanes, h, (l, y) => starts[lanes.indexOf(l)][y]);
      lanes.forEach((l, i) => { const q = out.get(l.name); if (!q || !l.w) return; const c = p.ch[i], bytes = new Uint8Array(q.d.buffer), ox = Math.ceil(x0 / c.xs) - Math.ceil(X0 / c.xs); let oy = Math.ceil(y0 / c.ys) - Math.ceil(Y0 / c.ys); for (const r of l.rows) { if (r + l.w * l.size <= s.length) bytes.set(s.subarray(r, r + l.w * l.size), (oy * q.w + ox) * l.size); oy++; } });
      good++;
    } catch (e) { why ??= e; }
  }
  if (!good) throw why ?? new Error('no pixels'); return out;
}

/** Deep pixels hold many samples at different depths. Sorted front to back, they are laid over each other. */
function deep(b: Bytes, v: DataView, o: number, p: Part, x0: number, y0: number, w: number, h: number, out: Map<string, Plane>) {
  const tz = Number(v.getBigUint64(o, true)), dz = Number(v.getBigUint64(o + 8, true)), dn = Number(v.getBigUint64(o + 16, true)); o += 24; if (tz + dz + o > b.length || dn > 2 ** 30 || dn > b.length * 1100) throw new Error('bad block');
  const none = () => 0, tb = unpack(p.how, b.subarray(o, o + tz), w * h * 4, [], h, none), tv = new DataView(tb.buffer, tb.byteOffset, tb.byteLength), s = unpack(p.how, b.subarray(o + tz, o + tz + dz), dn, [], h, none), sv = new DataView(s.buffer, s.byteOffset, s.byteLength), hv = halves(), names = [...out.keys()], iz = p.ch.findIndex(c => c.name === 'Z'), ia = p.ch.findIndex(c => c.name === 'A'); let at = 0;
  const read = (c: Channel, q: number) => c.type === 1 ? hv[sv.getUint16(q, true)] : c.type === 2 ? sv.getFloat32(q, true) : sv.getUint32(q, true);
  for (let y = 0; y < h; y++) {
    const total = tv.getUint32((y * w + w - 1) * 4, true), base = p.ch.map(c => { const q = at; at += total * SIZE[c.type]; return q; }); if (at > s.length) throw new Error('short block');
    for (let x = 0; x < w; x++) {
      const a = x ? tv.getUint32((y * w + x - 1) * 4, true) : 0, e = tv.getUint32((y * w + x) * 4, true); if (e <= a || e > total) continue; const order = Array.from({ length: Math.min(e - a, 1 << 16) }, (_, i) => a + i);
      if (iz >= 0 && order.length > 1) { const c = p.ch[iz], z = new Map(order.map(i => [i, read(c, base[iz] + i * SIZE[c.type])])); order.sort((m, n) => z.get(m)! - z.get(n)!); }
      const sum = new Float64Array(names.length); let through = 1; for (const i of order) { const al = ia >= 0 ? read(p.ch[ia], base[ia] + i * SIZE[p.ch[ia].type]) : 1; names.forEach((n, k) => { const j = p.ch.findIndex(c => c.name === n), c = p.ch[j], q = read(c, base[j] + i * SIZE[c.type]); if (/^Z/.test(n)) { if (i === order[0]) sum[k] = q; } else sum[k] += q * through; }); through *= 1 - Math.min(1, Math.max(0, al)); if (through < 1e-4) break; }
      names.forEach((n, k) => { const q = out.get(n)!; if (!(q.d instanceof Float32Array)) { q.d = new Float32Array(q.w * q.h); q.type = 2; } q.d[(y0 + y) * q.w + x0 + x] = sum[k]; });
    }
  }
}

/* Layers: what an artist calls beauty, normal, depth, matte. */
type Look = 'colour' | 'yc' | 'grey' | 'depth' | 'vector' | 'ids';
interface Layer { name: string; part: number; look: Look; ch: string[]; more?: string[] }
const group = <T, K>(l: T[], by: (v: T) => K) => { const m = new Map<K, T[]>(); for (const v of l) { const k = by(v), a = m.get(k); if (a) a.push(v); else m.set(k, [v]); } return m; };
const tail = (n: string) => n.slice(n.lastIndexOf('.') + 1), stem = (n: string) => n.slice(0, Math.max(0, n.lastIndexOf('.')));
function layers(parts: Part[]): Layer[] {
  const out: Layer[] = [];
  parts.forEach((p, part) => {
    const views = p.attr.multiView as string[] | undefined, g = group(p.ch, c => stem(c.name)), ids = new Map<string, string[]>();
    for (const [s, list] of g) {
      const pick = (...n: string[]) => { for (const k of n) { const c = list.find(c => tail(c.name).toLowerCase() === k); if (c) return c.name; } return ''; }, used = new Set<string>(), who = [p.name && parts.length > 1 ? p.name : '', s || (p.name && parts.length > 1 ? '' : views?.[0] ?? '')].filter(Boolean).filter((v, i, a) => a.findIndex(z => z.includes(v)) === i || !i).join(' '), add = (look: Look, ch: string[], n = '') => { if (ch.some(c => c && used.has(c))) return; ch.forEach(c => used.add(c)); out.push({ name: [who, n].filter(Boolean).join(' '), part, look, ch }); };
      const cm = /^(.*crypto\w*?)(\d\d)$/i.exec(s); if (cm) { ids.set(cm[1], [...ids.get(cm[1]) ?? [], ...['r', 'g', 'b', 'a'].map(k => pick(k, { r: 'red', g: 'green', b: 'blue', a: 'alpha' }[k]!))]); continue; }
      const a = pick('a', 'alpha'), R = pick('r', 'red'), G = pick('g', 'green'), B = pick('b', 'blue');
      if (R && G && B) add(/(^|[._ ])(n|normals?|pworld|position|motion|velocity|uv|st)\d*$/i.test(s) ? 'vector' : 'colour', [R, G, B, a]); else { const Y = pick('y'), ry = pick('ry'), by = pick('by'); if (Y && ry && by) add('yc', [Y, ry, by, a]); }
      const x = pick('x', 'nx', 'u'), y = pick('y', 'ny', 'v'), z = pick('z', 'nz', 'w'); if (x && y) add('vector', [x, y, z, '']);
      for (const c of list) if (!used.has(c.name) && !/^(a|alpha|zback)$/i.test(tail(c.name))) add(/^(z|depth|.*depth)$/i.test(tail(c.name)) ? 'depth' : 'grey', [c.name], list.length > 1 || !who ? tail(c.name) === 'Z' ? 'depth' : tail(c.name) : '');
      if (!used.size) for (const c of list) add('grey', [c.name], tail(c.name));
    }
    for (const [n, ch] of ids) out.push({ name: n, part, look: 'ids', ch });
  });
  const rank = (l: Layer) => (l.look === 'colour' || l.look === 'yc' ? 0 : 100) + (stem(l.ch[0]) && !/^(rgba?|beauty|combined|composite|main|left|default|.*\.(beauty|combined))$/i.test(stem(l.ch[0])) ? 10 : 0) + (/beauty|combined|rgba|composite|left/i.test(l.name) ? 0 : 1) + l.part * .001;
  return out.map((l, i) => ({ l, i, r: rank(l) })).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.l);
}

const reader = (q: Plane | undefined, miss = 0) => { if (!q) return () => miss; const d = q.d; if (q.type === 1) { const h = halves(); return (i: number) => h[d[i]]; } return (i: number) => d[i]; };
type Pic = { w: number; h: number; rgba: Uint8ClampedArray; stops?: number };
function draw(l: Layer, p: Part, pl: Map<string, Plane>): Pic {
  // The display window is the picture; the data window is where pixels were kept. They overlap, or not.
  let [x0, y0, x1, y1] = p.sw; const [a0, b0, a1, b1] = p.dw; if (!(x1 >= x0 && y1 >= y0) || x1 < a0 || x0 > a1 || y1 < b0 || y0 > b1 || (x1 - x0 + 1) * (y1 - y0 + 1) > Math.max(2 ** 24, p.w * p.h * 16)) [x0, y0, x1, y1] = p.dw;
  const w = x1 - x0 + 1, h = y1 - y0 + 1; roomFor(w, h); const q = l.ch.map(n => pl.get(n)), get = q.map((c, i) => reader(c, i === 3 ? 1 : 0)), dx = x0 - a0, dy = y0 - b0, from = Math.max(0, -dx), to = Math.min(w, a1 - x0 + 1);
  const row: Row = (y, o) => { o.fill(0); if (y + dy < 0 || y + dy >= p.h) { if (!q[3]) for (let i = 3; i < o.length; i += 4) o[i] = 1; return; } if (!q[3]) for (let i = 3; i < o.length; i += 4) o[i] = 1; for (let k = 0; k < 4; k++) { const c = q[k]; if (!c) continue; const g = get[k], base = Math.min(c.h - 1, Math.floor((y + dy) / c.ys)) * c.w; if (c.xs === 1) for (let x = from; x < to; x++) o[x * 4 + k] = g(base + x + dx); else for (let x = from; x < to; x++) o[x * 4 + k] = g(base + Math.min(c.w - 1, Math.floor((x + dx) / c.xs))); } };
  const chroma = p.attr.chromaticities as number[] | undefined, space = String(p.attr.colorInteropID ?? p.attr['oiio:ColorSpace'] ?? p.attr.colorSpace ?? ''), prim = chroma ?? (/ap1|acescg/i.test(space) ? [.713, .293, .165, .83, .128, .044, .32168, .33767] : /ap0|aces2065|aces_interchange/i.test(space) ? [.7347, .2653, 0, 1, .0001, -.077, .32168, .33767] : undefined), m = primaries(prim); let pic: Pic;
  if (l.look === 'colour') pic = { w, h, ...develop(w, h, paint(row, m), { alpha: !!q[3] }) };
  else if (l.look === 'yc') {
    let yw = [.2126, .7152, .0722]; try { yw = toXyz(prim ?? R709).slice(3, 6); } catch { /* keep the usual weights */ }
    const tap = (k: number) => { const c = q[k]!, g = get[k]; return (x: number, y: number) => { const fx = Math.max(0, x / c.xs), fy = Math.max(0, y / c.ys), i = Math.min(c.w - 1, fx | 0), j = Math.min(c.h - 1, fy | 0), i1 = Math.min(c.w - 1, i + 1), j1 = Math.min(c.h - 1, j + 1), u = Math.min(1, fx - i), v = Math.min(1, fy - j); return (g(j * c.w + i) * (1 - u) + g(j * c.w + i1) * u) * (1 - v) + (g(j1 * c.w + i) * (1 - u) + g(j1 * c.w + i1) * u) * v; }; }, ry = tap(1), by = tap(2);
    const yc: Row = (y, o) => { row(y, o); if (y + dy < 0 || y + dy >= p.h) return; for (let x = from; x < to; x++) { const i = x * 4, Y = o[i], R = (ry(x + dx, y + dy) + 1) * Y, B = (by(x + dx, y + dy) + 1) * Y; o[i] = R; o[i + 1] = (Y - R * yw[0] - B * yw[2]) / yw[1]; o[i + 2] = B; } };
    pic = { w, h, ...develop(w, h, paint(yc, m), { alpha: !!q[3] }) };
  } else if (l.look === 'vector') {
    const o = new Float32Array(w * 4), rgba = new Uint8ClampedArray(w * h * 4); let lo = 0, hi = 0; for (let y = 0; y < h; y += Math.max(1, h >> 7)) { row(y, o); for (let i = 0; i < o.length; i++) if (i % 4 < 3 && Math.abs(o[i]) < 1e10) { lo = Math.min(lo, o[i]); hi = Math.max(hi, o[i]); } } const s = lo < 0 ? .5 / Math.max(1e-6, -lo, hi) : 1 / Math.max(1, hi), z = lo < 0 ? .5 : 0;
    for (let y = 0; y < h; y++) { row(y, o); for (let i = 0, k = y * w * 4; i < o.length; i += 4) for (let c = 0; c < 4; c++) rgba[k + i + c] = c === 3 ? 255 : (o[i + c] * s + z) * 255; } pic = { w, h, rgba };
  } else if (l.look === 'ids') {
    const all = l.ch.map(n => pl.get(n)), rgba = new Uint8ClampedArray(w * h * 4), f = new Float32Array(1), u = new Uint32Array(f.buffer);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; rgba[k + 3] = 255; const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= p.w || Y >= p.h) continue; const c = [0, 0, 0]; for (let r = 0; r + 1 < all.length; r += 2) { const id = all[r]?.d[Y * p.w + X] ?? 0, cov = reader(all[r + 1])(Y * p.w + X); if (!id || !(cov > 0)) continue; f[0] = id; let n = Math.imul(u[0] ^ u[0] >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); n ^= n >>> 15; const H = (n >>> 0) % 360, L = .52 + (n >>> 20 & 7) * .03; for (let i = 0; i < 3; i++) { const t = (i * 4 * 30 * -1 + H + 720) / 60 % 6, a = Math.max(0, Math.min(1, Math.abs(t - 3) - 1)); c[i] += (L + (a - .5) * .5) * Math.min(1, cov); } } for (let i = 0; i < 3; i++) rgba[k + i] = c[i] * 255; }
    pic = { w, h, rgba };
  } else { const o = new Float32Array(w * 4), one = new Float32Array(w * h); for (let y = 0; y < h; y++) { row(y, o); for (let x = 0; x < w; x++) one[y * w + x] = o[x * 4]; } if (l.look === 'depth') for (let i = 0; i < one.length; i++) if (!one[i]) one[i] = Infinity; let lo = 0, hi = 0; for (const v of one) { if (v < lo) lo = v; if (v > hi) hi = v; } pic = l.look === 'grey' && lo >= 0 && hi <= 1e4 && q[0]!.type !== 0 ? { w, h, ...develop(w, h, (y, o) => { row(y, o); for (let i = 0; i < o.length; i += 4) { o[i + 1] = o[i + 2] = o[i]; o[i + 3] = 1; } }) } : { w, h, rgba: stretch(w, h, i => one[i], l.look === 'depth').rgba }; }
  return { ...pic, ...square(pic, Number(p.attr.pixelAspectRatio ?? 1)) };
}

/** A smaller copy, for the other layers of a heavy file. */
function shrink(p: Pic, k: number): Pic { if (k < 2) return p; const w = Math.max(1, Math.floor(p.w / k)), h = Math.max(1, Math.floor(p.h / k)), out = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { let s = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += p.rgba[((y * k + j) * p.w + x * k + i) * 4 + c]; out[(y * w + x) * 4 + c] = s / (k * k); } return { w, h, rgba: out }; }

export function openExr(b: Bytes): Opened {
  const { parts, multi } = parse(b), all = layers(parts), show = (l: Layer, pl: Map<string, Plane>) => draw(l, parts[l.part], pl); let first: Pic | undefined, main = all[0], why: unknown;
  const load = (part: number, ls: Layer[]) => planes(b, parts[part], part, multi, new Set(ls.flatMap(l => l.ch).filter(Boolean)));
  for (const l of all.slice(0, 4)) { try { first = show(l, load(l.part, [l])); main = l; break; } catch (e) { why ??= e; } } if (!first) throw why ?? new Error('no picture inside');
  const rest = all.filter(l => l !== main).slice(0, 40), also: { name: string; view: View }[] = [], names = new Set<string>(), P = parts[main.part]; let sum = 0; for (const l of rest) sum += parts[l.part].w * parts[l.part].h; const k = Math.min(8, Math.ceil(Math.sqrt(sum / 24e6)));
  if (b.length < 4e8) for (const [part, ls] of group(rest, l => l.part)) { const p = parts[part], step = Math.max(1, Math.floor(6e7 / (p.w * p.h))); for (let i = 0; i < ls.length; i += step) { const some = ls.slice(i, i + step); try { const pl = load(part, some); for (const l of some) { try { let n = l.name || 'Layer'; while (names.has(n)) n += ' 2'; names.add(n); const s = shrink(show(l, pl), k); also.push({ name: n, view: { kind: 'image', w: s.w, h: s.h, rgba: s.rgba } }); } catch { /* one odd layer does not cost the others */ } } } catch { break; } } }
  const bits = P.ch.find(c => c.name === main.ch[0])?.type, a = P.attr, stereo = all.some(l => /right/i.test(l.name));
  return { view: { kind: 'image', w: first.w, h: first.h, rgba: first.rgba }, also: also.length ? also : undefined, facts: { Dimensions: `${first.w} × ${first.h}`, Precision: bits === 1 ? '16 bit float' : bits === 2 ? '32 bit float' : '32 bit whole numbers', Exposure: first.stops ? `${first.stops > 0 ? '+' : ''}${first.stops} stops to fit the screen` : undefined, Layers: all.length > 1 ? all.length : undefined, Kind: [P.deep && 'Deep', stereo && 'Stereo', a.envmap !== undefined && 'Panorama'].filter(Boolean).join(', '), Compression: NAMES[P.how], Camera: a.cameraModel as string, Owner: a.owner as string, Note: typeof a.comments === 'string' && a.comments.length < 200 ? a.comments : undefined } };
}
