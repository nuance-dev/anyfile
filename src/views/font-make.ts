// Turns drawn letters or pixels into a real font in memory, so old and odd fonts can be typed with like any other.
import type { Bitmap } from '../core/types.ts';

type Pt = [x: number, y: number, on: 0 | 1];
interface Glyph { w: number; code: number; contours: Pt[][]; layers?: [contours: Pt[][], color: number][] }
export interface Made { bytes: Uint8Array<ArrayBuffer>; codes: number[]; /** Nothing says which character these are. */ nameless: Set<number>; /** Pixels in one em, for bitmap fonts. */ px?: number }

/** Glyphs without a character live here, in the order they came. */
export const LOOSE = 0xf0000;
const r1 = Math.round, clamp = (v: number) => Math.max(-16000, Math.min(16000, r1(v) || 0));

class Out {
  a = new Uint8Array(4096); n = 0;
  private room(k: number) { if (this.n + k > this.a.length) { const b = new Uint8Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  u8(v: number) { this.room(1); this.a[this.n++] = v; return this; }
  u16(...v: number[]) { this.room(v.length * 2); for (const x of v) { this.a[this.n++] = x >> 8; this.a[this.n++] = x; } return this; }
  u32(...v: number[]) { for (const x of v) this.u16(x >>> 16, x & 0xffff); return this; }
  put(b: Uint8Array) { this.room(b.length); this.a.set(b, this.n); this.n += b.length; return this; }
  str(s: string) { for (const c of s) this.u8(c.charCodeAt(0)); return this; }
  pad() { while (this.n & 3) this.u8(0); return this; }
  get done() { return this.a.subarray(0, this.n); }
}

function outline(contours: Pt[][], g: Out): number {
  const cs = contours.filter(c => c.length > 2); if (!cs.length) return 0; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, n = 0; const ends: number[] = [];
  for (const c of cs) { for (const p of c) { p[0] = clamp(p[0]); p[1] = clamp(p[1]); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } n += c.length; if (n > 65000) throw new Error('glyph too big'); ends.push(n - 1); }
  g.u16(cs.length, x0, y0, x1, y1, ...ends, 0); let first = 0x40; for (const c of cs) for (const p of c) { g.u8(p[2] | first); first = 0; }
  for (const k of [0, 1] as const) { let was = 0; for (const c of cs) for (const p of c) { g.u16(p[k] - was); was = p[k]; } } g.pad(); return x0;
}

function build(glyphs: Glyph[], em: number, asc: number, desc: number, palette: number[][] = [], everything = false): Uint8Array<ArrayBuffer> {
  const glyf = new Out(), loca = new Out(), hmtx = new Out(), all: { w: number; contours: Pt[][] }[] = [{ w: em / 2, contours: [] }, ...glyphs], base = new Out(), layers = new Out(); let nl = 0, nb = 0;
  glyphs.forEach((g, i) => { if (!g.layers?.length) return; base.u16(i + 1, nl, g.layers.length); nb++; for (const [contours, c] of g.layers) { layers.u16(all.length, c); nl++; all.push({ w: g.w, contours }); } });
  if (all.length > 65535 || nl > 65535) throw new Error('too many glyphs');
  for (const g of all) { loca.u32(glyf.n); const lsb = outline(g.contours, glyf); hmtx.u16(Math.max(0, Math.min(65535, r1(g.w))), lsb); } loca.u32(glyf.n); if (!glyf.n) glyf.u32(0);
  const map = glyphs.map((g, i) => [g.code, i + 1]).sort((a, b) => a[0] - b[0]).filter((m, i, l) => !i || l[i - 1][0] !== m[0]), groups: number[][] = []; for (const [c, g] of map) { const l = groups.at(-1); if (l && c === l[1] + 1 && g === l[2] + c - l[0]) l[1] = c; else groups.push([c, c, g]); }
  if (everything) groups.splice(0, groups.length, [0x21, 0x10ffff, 1]);
  const T: Record<string, Out> = {
    'OS/2': new Out().u16(4, r1(em / 2), 400, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0).put(new Uint8Array(10)).u32(1, 0, 0, 0).str('NONE').u16(0x40, 0x20, 0xffff, asc, -desc, 0, asc, desc).u32(1, 0).u16(0, 0, 0, 0x20, 1),
    cmap: new Out().u16(0, 1, 3, 10).u32(12).u16(everything ? 13 : 12, 0).u32(16 + groups.length * 12, 0, groups.length).u32(...groups.slice(0, 1).flat()), glyf,
    head: new Out().u16(1, 0, 1, 0).u32(0, 0x5f0f3cf5).u16(0b1001, em).u32(0, 0, 0, 0).u16(-em, -em, em * 2, em * 2, 0, 6, 2, 1, 0),
    hhea: new Out().u16(1, 0, asc, -desc, 0, em * 2, 0, 0, em * 2, 1, 0, 0, 0, 0, 0, 0, 0, all.length), hmtx, loca,
    maxp: new Out().u16(1, 0, all.length, 65000, 4000, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0), name: new Out(), post: new Out().u16(3, 0).u32(0).u16(0, 0).u32(0, 0, 0, 0, 0),
  };
  for (const g of groups.slice(1)) T.cmap.u32(...g);
  const nm = [[1, 'Anyfile'], [2, 'Regular'], [4, 'Anyfile'], [6, 'Anyfile']] as const, text = new Out(); T.name.u16(0, nm.length, 6 + nm.length * 12); for (const [id, s] of nm) { T.name.u16(3, 1, 0x409, id, s.length * 2, text.n); for (const c of s) text.u16(c.charCodeAt(0)); } T.name.put(text.done);
  if (nb) { T.COLR = new Out().u16(0, nb).u32(14, 14 + base.n).u16(nl).put(base.done).put(layers.done); T.CPAL = new Out().u16(0, palette.length, 1, palette.length).u32(14).u16(0); for (const [r, g, b, a] of palette) T.CPAL.u8(b).u8(g).u8(r).u8(a); }
  const tags = Object.keys(T).sort(), out = new Out(), p2 = 2 ** Math.floor(Math.log2(tags.length)), sum = (b: Uint8Array) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = s + ((b[i] << 24 | (b[i + 1] ?? 0) << 16 | (b[i + 2] ?? 0) << 8 | (b[i + 3] ?? 0)) >>> 0) >>> 0; return s; };
  out.u32(0x10000).u16(tags.length, p2 * 16, Math.log2(p2), tags.length * 16 - p2 * 16); let at = 12 + tags.length * 16; for (const t of tags) { out.str(t.padEnd(4)).u32(sum(T[t].done), at, T[t].n); at += T[t].n + 3 & ~3; } for (const t of tags) out.put(T[t].done).pad();
  const all2 = out.done.slice(), fix = 0xb1b0afba - sum(all2) >>> 0, h = tags.indexOf('head'), o = new DataView(all2.buffer); o.setUint32(o.getUint32(12 + h * 16 + 8) + 8, fix); return all2;
}

/** A font that answers every character with an empty box. It stands behind the real one, so nothing is ever borrowed from the system. */
export const nothing = () => { const b = (x: number, y: number, w: number, h: number): Pt[] => [[x, y, 1], [x, y + h, 1], [x + w, y + h, 1], [x + w, y, 1]]; return build([{ w: 1777, code: 0x21, contours: [b(220, 0, 1337, 1400), b(300, 80, 1177, 1240).reverse()] }], 2000, 1600, 400, [], true); };
/** The width of its box, in ems. No real glyph is likely to share it. */
export const NOTHING = 1777 / 2000;

/* Paths */
interface Line { p: Pt[]; closed: boolean }
function path(d: string, k: number): Line[] {
  const t = d.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [], out: Line[] = []; let i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, was = '', cur: Line | null = null; const num = () => { const v = +t[i++]; if (!Number.isFinite(v)) throw new Error('bad path'); return v; };
  const go = (nx: number, ny: number) => { if (!cur) out.push(cur = { p: [[x, y, 1]], closed: false }); cur.p.push([nx, ny, 1]); x = nx; y = ny; }, quad = (ax: number, ay: number, nx: number, ny: number) => { if (!cur) out.push(cur = { p: [[x, y, 1]], closed: false }); cur.p.push([ax, ay, 0], [nx, ny, 1]); x = nx; y = ny; };
  const cubic = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => { const X = x, Y = y, off = Math.hypot(nx - 3 * bx + 3 * ax - X, ny - 3 * by + 3 * ay - Y) * .048 * k, n = Math.max(1, Math.min(8, Math.ceil(Math.cbrt(off / 1.5)))), at = (a: number, b: number, c: number, e: number, u: number) => ((e - 3 * c + 3 * b - a) * u + 3 * (c - 2 * b + a)) * u * u + 3 * (b - a) * u + a, dt = (a: number, b: number, c: number, e: number, u: number) => 3 * ((e - 3 * c + 3 * b - a) * u * u + 2 * (c - 2 * b + a) * u + b - a); for (let j = 0; j < n; j++) { const u = j / n, v = (j + 1) / n, h = 1 / n / 4, q = (a: number, b: number, c: number, e: number) => (at(a, b, c, e, u) + at(a, b, c, e, v)) / 2 + (dt(a, b, c, e, u) - dt(a, b, c, e, v)) * h; quad(q(X, ax, bx, nx), q(Y, ay, by, ny), j === n - 1 ? nx : at(X, ax, bx, nx, v), j === n - 1 ? ny : at(Y, ay, by, ny, v)); } };
  const arc = (rx: number, ry: number, rot: number, big: number, sweep: number, nx: number, ny: number) => {
    rx = Math.abs(rx); ry = Math.abs(ry); if (!rx || !ry || (nx === x && ny === y)) return go(nx, ny); const f = rot * Math.PI / 180, C = Math.cos(f), S = Math.sin(f), dx = (x - nx) / 2, dy = (y - ny) / 2, X = C * dx + S * dy, Y = C * dy - S * dx, l = X * X / rx / rx + Y * Y / ry / ry; if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
    const q = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * Y * Y - ry * ry * X * X) / (rx * rx * Y * Y + ry * ry * X * X))) * (big === sweep ? -1 : 1), ox = q * rx * Y / ry, oy = -q * ry * X / rx, mx = C * ox - S * oy + (x + nx) / 2, my = S * ox + C * oy + (y + ny) / 2, a0 = Math.atan2((Y - oy) / ry, (X - ox) / rx); let da = Math.atan2((-Y - oy) / ry, (-X - ox) / rx) - a0; if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI;
    const n = Math.ceil(Math.abs(da) / .8), s = da / n, m = 1 / Math.cos(s / 2), pt = (a: number, g = 1): [number, number] => [mx + g * (C * rx * Math.cos(a) - S * ry * Math.sin(a)), my + g * (S * rx * Math.cos(a) + C * ry * Math.sin(a))]; for (let j = 0; j < n; j++) quad(...pt(a0 + s * (j + .5), m), ...(j === n - 1 ? [nx, ny] as [number, number] : pt(a0 + s * (j + 1))));
  };
  while (i < t.length) {
    if (/[a-z]/i.test(t[i])) c = t[i++]; else if (!c || /z/i.test(c)) throw new Error('bad path'); const rel = c === c.toLowerCase(), u = c.toUpperCase(), X = rel ? x : 0, Y = rel ? y : 0;
    if (u === 'M') { x = sx = X + num(); y = sy = Y + num(); cur = null; c = rel ? 'l' : 'L'; } else if (u === 'L') go(X + num(), Y + num()); else if (u === 'H') go(X + num(), y); else if (u === 'V') go(x, Y + num());
    else if (u === 'C') { const a = X + num(), b = Y + num(); cx = X + num(); cy = Y + num(); cubic(a, b, cx, cy, X + num(), Y + num()); } else if (u === 'S') { const a = /[CS]/.test(was) ? 2 * x - cx : x, b = /[CS]/.test(was) ? 2 * y - cy : y; cx = X + num(); cy = Y + num(); cubic(a, b, cx, cy, X + num(), Y + num()); }
    else if (u === 'Q') { cx = X + num(); cy = Y + num(); quad(cx, cy, X + num(), Y + num()); } else if (u === 'T') { cx = /[QT]/.test(was) ? 2 * x - cx : x; cy = /[QT]/.test(was) ? 2 * y - cy : y; quad(cx, cy, X + num(), Y + num()); }
    else if (u === 'A') arc(num(), num(), num(), num(), num(), X + num(), Y + num()); else if (u === 'Z') { if (cur) (cur as Line).closed = true; cur = null; x = sx; y = sy; } else throw new Error('bad path'); was = u;
  }
  return out;
}
const flat = (l: Line): [number, number][] => { const o: [number, number][] = []; l.p.forEach((p, i) => { if (p[2]) return void o.push([p[0], p[1]]); const a = l.p[i - 1], b = l.p[i + 1]; for (let j = 1; j < 6; j++) { const u = j / 6, v = 1 - u; o.push([v * v * a[0] + 2 * u * v * p[0] + u * u * b[0], v * v * a[1] + 2 * u * v * p[1] + u * u * b[1]]); } }); if (l.closed) o.push(o[0]); return o; };
/** One pen stroke: every straight piece becomes a bar with round ends. */
const pen = (l: Line, r: number): Pt[][] => { const p = flat(l), out: Pt[][] = []; for (let i = 1; i < p.length || i === 1; i++) { const a = p[i - 1], b = p[i] ?? a, f = Math.atan2(b[1] - a[1], b[0] - a[0]), c: Pt[] = []; if (i > 1 && b[0] === a[0] && b[1] === a[1]) continue; for (let j = 0; j < 12; j++) { const q = f + Math.PI / 2 + (j < 6 ? j : j - 1) * Math.PI / 5, e = j < 6 ? a : b; c.push([e[0] + Math.cos(q) * r, e[1] + Math.sin(q) * r, 1]); } out.push(c.reverse()); } return out; };

export function fromPaths(src: { d: string; w: number; code?: number }[], em = 1000, up = false): Made {
  const lines = src.slice(0, 65000).map(g => { try { return path(g.d ?? '', 2000 / em); } catch { return []; } }), all = lines.flat(), ring = (c: Line) => c.closed || c.p.length > 3 && c.p[0][0] === c.p.at(-1)![0] && c.p[0][1] === c.p.at(-1)![1], open = !all.some(c => c.closed) && all.filter(ring).length < all.length * .9, box = (i: number) => { let lo = 1e9, hi = -1e9; for (const l of lines[i] ?? []) for (const p of l.p) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); } return [lo, hi]; }, of = (c: string) => box(src.findIndex(g => g.code === c.codePointAt(0)));
  // Nobody says which way is up. A capital and a letter that hangs below the line do.
  const cap = ['H', 'E', 'I', 'A', '1', 'M'].map(of).find(b => b[1] > b[0]), low = ['p', 'q', 'g', 'y', 'j', ',', 'Q'].map(of).find(b => b[1] > b[0]); let down = false, base = 0;
  if (cap) { const h = cap[1] - cap[0]; down = cap[1] <= h * .1 || !!low && low[1] > cap[1] + h * .04 && low[0] > cap[0] - h * .1; base = down ? cap[1] : cap[0]; if (Math.abs(base) < h * .06) base = 0; }
  else { let lo = 0, hi = 0; lines.forEach((_, i) => { const b = box(i); if (b[1] > b[0]) { lo += b[0]; hi += b[1]; } }); down = hi + lo < 0; } if (up) down = false;
  const k = Math.min(em > 8000 ? 8000 / em : Math.max(1, Math.floor(8000 / em)), 8000), E = Math.max(16, r1(em * k)), rad = E / 44, bad = new Set<number>(); let asc = E * .8, desc = E * .2;
  const glyphs = src.slice(0, 65000).map((g, i): Glyph => { const ls = lines[i]; for (const l of ls) for (const p of l.p) { p[0] *= k; p[1] = (down ? base - p[1] : p[1] - base) * k; asc = Math.max(asc, Math.min(p[1], E * 1.6)); desc = Math.max(desc, Math.min(-p[1], E)); } const code = g.code !== undefined && g.code > 0 && g.code <= 0x10ffff ? g.code : LOOSE + i; if (code >= LOOSE && g.code === undefined) bad.add(code); return { w: g.w * k, code, contours: open ? ls.flatMap(l => pen(l, rad)) : ls.map(l => l.p.length > 1 && l.p[0][0] === l.p.at(-1)![0] && l.p[0][1] === l.p.at(-1)![1] ? l.p.slice(0, -1) : l.p) }; });
  return { bytes: build(glyphs, E, r1(Math.min(asc, 16000)), r1(Math.min(desc, 16000))), codes: [...new Set(glyphs.map(g => g.code))].sort((a, b) => a - b), nameless: bad };
}

/* Pixels */
function rects(on: Uint8Array, w: number, h: number, u: number): Pt[][] {
  const out: Pt[][] = []; let open = new Map<number, number>();   // run (start, end) to the row it began on: equal runs below each other become one box
  for (let y = 0; y <= h; y++) {
    const next = new Map<number, number>(); if (y < h) for (let x = 0; x < w; x++) if (on[y * w + x]) { const s = x; while (x < w && on[y * w + x]) x++; const key = s * 65536 + x; next.set(key, open.get(key) ?? y); }
    for (const [key, top] of open) if (next.get(key) !== top) { const a = Math.floor(key / 65536) * u, b = key % 65536 * u, t = (h - top) * u, e = (h - y) * u; out.push([[a, e, 1], [a, t, 1], [b, t, 1], [b, e, 1]]); } open = next;
  }
  return out;
}
const lum = (r: number, g: number, b: number) => (r * 2 + g * 5 + b) / 8;

/** Pixel letters. Each picture is a whole cell, so all of them share a height and sit on one line. ink: the colour text has now. */
export function fromPixels(src: Bitmap[], codes: (number | undefined)[] | null, ink: [number, number, number]): Made {
  const list = src.slice(0, 60000), H = Math.min(512, Math.max(1, ...list.map(b => b.h))), u = Math.max(8, Math.floor(4096 / H)), px = (b: Bitmap, i: number) => b.rgba!.subarray(i * 4, i * 4 + 4);
  // Ink is what differs from the paper. Paper is transparent, or else the colour most corners have.
  let clear = false, colours = new Map<number, number>(); const corner = new Map<number, number>(), step = Math.max(1, Math.floor(list.length / 600));
  for (let i = 0; i < list.length; i += step) { const b = list[i]; if (!b.rgba || !b.w || !b.h) continue; for (const c of [0, b.w - 1, b.w * (b.h - 1), b.w * b.h - 1]) { const p = px(b, c), k = p[0] << 16 | p[1] << 8 | p[2]; if (p[3] < 128) clear = true; else corner.set(k, (corner.get(k) ?? 0) + 1); } for (let j = 0; j < b.w * b.h; j++) { const p = px(b, j); if (p[3] < 8) { clear = true; continue; } const k = (p[0] >> 3 << 15 | p[1] >> 3 << 10 | p[2] >> 3 << 5 | p[3] >> 3) >>> 0; if (colours.size < 4096) colours.set(k, (colours.get(k) ?? 0) + 1); } }
  const paper = clear ? null : [...corner].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, pr = (paper ?? 0) >> 16, pg = (paper ?? 0) >> 8 & 255, pb = (paper ?? 0) & 255, far = Math.max(1, Math.abs(lum(pr, pg, pb) - (lum(pr, pg, pb) > 127 ? 0 : 255)));
  const hues = [...colours.keys()].map(k => [k >>> 15 & 31, k >>> 10 & 31, k >>> 5 & 31]), grey = hues.every(([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) < 3), one = clear && new Set(hues.map(h => h.join())).size <= 1, mono = grey && !clear || one;
  // Each pixel becomes a shade 0 to 15 of the ink, or one of a few colours.
  const palette: number[][] = [], seen = new Map<number, number>(), shade = (p: ArrayLike<number>): number => { if (mono) { const a = clear ? p[3] / 255 : Math.min(1, Math.abs(lum(p[0], p[1], p[2]) - lum(pr, pg, pb)) / far); return Math.round(a * 15); } if (p[3] < 24 || paper !== null && p[0] === pr && p[1] === pg && p[2] === pb) return 0; const q = colours.size > 200 ? 5 : 3, k = (p[0] >> q << 18 | p[1] >> q << 12 | p[2] >> q << 6 | p[3] >> 5) >>> 0; let s = seen.get(k); if (s === undefined) { if (palette.length > 900) return 1; palette.push([p[0], p[1], p[2], p[3]]); seen.set(k, s = palette.length); } return s; };
  if (mono) for (let i = 1; i <= 15; i++) palette.push([...ink, r1(i * 17)]);
  const cells = list.map(b => { const w = Math.min(b.w, 1024), h = Math.min(b.h, H), o = new Uint16Array(w * H); if (b.rgba) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[(H - h + y) * w + x] = shade(px(b, y * b.w + x)); return { w, o }; });
  const soft = mono && cells.some(c => c.o.some(v => v > 0 && v < 15)), rich = soft || !mono, nameless = new Set<number>();
  if (!codes && [96, 128, 224, 256, 512].includes(list.length)) { const from = list.length % 128 ? 32 : 0, empty = (c: number) => !cells[c - from]?.o.some(v => v); if (empty(32) && !empty(65) && !empty(97) && !empty(48)) codes = list.map((_, i) => i + from < 127 && i + from > 31 ? i + from : undefined); }
  const make = (layered: boolean) => build(cells.map(({ w, o }, i): Glyph => {
    const code = codes?.[i] !== undefined && codes[i]! > 0 && codes[i]! <= 0x10ffff ? codes[i]! : LOOSE + i; if (codes?.[i] === undefined) nameless.add(code); const all = rects(Uint8Array.from(o, v => +(layered ? v > 0 : mono ? v > 7 : v > 0)), w, H, u), g: Glyph = { w: w * u, code, contours: all }; if (layered) { const used = [...new Set(o)].filter(v => v); if (used.length) g.layers = used.map(v => [rects(Uint8Array.from(o, x => +(x === v)), w, H, u), v - 1]); } return g;
  }), H * u, H * u, 0, palette);
  let bytes; try { bytes = make(rich); } catch { bytes = make(false); }
  return { bytes, codes: cells.map((_, i) => codes?.[i] !== undefined && codes[i]! > 0 && codes[i]! <= 0x10ffff ? codes[i]! : LOOSE + i).sort((a, b) => a - b), nameless, px: H };
}
