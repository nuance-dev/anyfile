// CorelDRAW 3 to 2020s: RIFF chunks, plain, packed since 7, in a ZIP since X4, spread over several files in it since X6. Layout from the MIT-licensed Kaitai description and from the files.
import type { Bytes, Page } from '../../core/types.ts';
import { Reader, Zip, ascii, inflate } from '../../core/bytes.ts';
import { at, cmyk, hex, hsb, move, mix, mul, Path, Pen, size, turn } from './pen.ts';
import type { M, Pix, Stop, Style } from './pen.ts';
import { decode, isSymbol, letters } from './letters.ts';
import { flow, write } from './words.ts';
import type { Para, Run } from './words.ts';

export interface Node { id: string; kind: string; d: Bytes; kids: Node[] }
export interface Fill { type: number; c1?: string; c2?: string; stops?: Stop[]; angle?: number; edge?: number; cx?: number; cy?: number; shape?: number; pic?: number; w?: number; h?: number; rel?: boolean; ox?: number; oy?: number }
export interface Line { type: number; w: number; color: string; cap: number; join: number; dash: number[]; a?: number; b?: number; stretch: number; angle: number }
interface Look { parent?: number; fill?: number; line?: number; font?: string; set?: number; size?: number; bold?: boolean; italic?: boolean; align?: number; under?: boolean; strike?: boolean; lead?: number; left?: number; first?: number; right?: number }
const SIDE: Record<string, number> = { cyr: 204, ce: 238, greek: 161, tur: 162, baltic: 186 };
const ALIGN = ['start', 'start', 'middle', 'end', 'justify', 'justify'] as const, CAP = ['butt', 'round', 'square'] as const, JOIN = ['miter', 'round', 'bevel'] as const;

async function tree(b: Bytes): Promise<{ v: number; root: Node[] }> {
  let far: Bytes[] | null = null;
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const z = new Zip(b), names = [...z.entries.keys()], list = names.find(n => n.endsWith('dataFileList.dat')), root = names.find(n => n.endsWith('content/root.dat') || n === 'root.dat');
    if (root) { far = []; for (const n of list ? (await z.text(list)).split('\n') : []) if (n.trim()) { const at = names.find(x => x.endsWith('data/' + n.trim())); far.push(at ? await z.read(at) : new Uint8Array()); } b = await z.read(root); }
    else { const n = names.find(n => /riffdata\.cdr$/i.test(n)) ?? names.find(n => /\.(cdr|cdt)$/i.test(n)); if (!n) throw new Error('no drawing inside'); b = await z.read(n); }
  }
  if (ascii(b, 0, 4) !== 'RIFF') throw new Error(ascii(b, 0, 2) === 'WL' ? 'CorelDRAW 1 and 2 are not read' : 'not CorelDRAW'); let n = 0;
  const walk = async (b: Bytes, p: number, sizes: Uint32Array | null, deep: number): Promise<Node[]> => {
    const out: Node[] = [], v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    while (p + 8 <= b.length) {
      const id = ascii(b, p, 4); let len = v.getUint32(p + 4, true); if (sizes) len = sizes[len] ?? 0; if (++n > 3e6) throw new Error('too many parts');
      let d = b.subarray(p + 8, p + 8 + len); p += 8 + len + (len & 1);
      if (far && len === 16 && d.length === 16) { const q = new DataView(d.buffer, d.byteOffset), s = q.getUint32(0, true), l = q.getUint32(4, true); if (s === 0xffffffff) d = d.subarray(8, 8 + Math.min(8, l)); else if (far[s]) d = far[s].subarray(q.getUint32(8, true), q.getUint32(8, true) + l); }
      if ((id === 'RIFF' || id === 'LIST') && deep < 60) {
        const kind = ascii(d, 0, 4);
        if (kind === 'cmpr') { const q = new DataView(d.buffer, d.byteOffset, d.byteLength), c = q.getUint32(4, true), body = await inflate(d.subarray(28, 20 + c)), t = d[20 + c] === 0x43 ? await inflate(d.subarray(28 + c)) : new Uint8Array(), z = new Uint32Array(t.length >> 2), tv = new DataView(t.buffer, t.byteOffset); for (let i = 0; i < z.length; i++) z[i] = tv.getUint32(i * 4, true); out.push(...await walk(body, 0, z, deep + 1)); }
        else out.push({ id, kind, d, kids: await walk(d, 4, sizes, deep + 1).catch(e => { if (/too many/.test(e.message)) throw e; return []; }) });
      } else out.push({ id, kind: '', d, kids: [] });
    }
    return out;
  };
  const root = await walk(b, 0, null, 0), top = root[0], c = top?.kind.charCodeAt(3) || 0; if (!top || !/^cd|^pat/i.test(top.kind)) throw new Error(ascii(b, 0, 2) === 'WL' ? 'CorelDRAW 1 and 2 are not read' : 'not CorelDRAW');
  const vr = top.kids.find(k => k.id === 'vrsn'), v = vr && vr.d.length >= 2 ? vr.d[0] | vr.d[1] << 8 : c === 32 ? 300 : c < 0x3a ? 100 * (c - 0x30) : 100 * (c - 0x37); return { v: v < 300 ? 300 : v, root: top.kids };
}

export class Cdr {
  v: number; root: Node[]; k: number; fills = new Map<number, Fill>(); lines = new Map<number, Line>(); fonts = new Map<number, { name: string; set: number }>(); looks = new Map<number, Look>(); bmps = new Map<number, Node>(); pics = new Map<number, Pix | null>(); arrowData = new Map<number, Node>(); art = new Map<number, Node>(); clips = new Map<number, Node[]>();
  constructor(t: { v: number; root: Node[] }) {
    this.v = t.v; this.root = t.root; this.k = 72 / (this.v < 600 ? 1000 : 254000); const all = (n: Node[]) => { for (const x of n) { try { this.take(x); } catch { /* A broken part is one part less. */ } if (x.kind !== 'page') all(x.kids); } }; all(this.root);
  }
  num(r: Reader) { return this.v < 600 ? r.u16() : r.u32(); }
  int(r: Reader) { return this.v < 600 ? r.i16() : r.i32(); }
  co(r: Reader) { return this.int(r) * this.k; }
  /** Degrees. */
  angle(r: Reader) { return this.v < 600 ? r.i16() / 10 : r.i32() / 1e6; }
  mat(r: Reader): M { const a = r.f64(), c = r.f64(), e = r.f64() * this.k, b = r.f64(), d = r.f64(), f = r.f64() * this.k; return [a, b, c, d, e, f]; }
  color(r: Reader): string {
    if (this.v >= 500) { const m = r.u16(), pal = r.u16(); r.skip(4); return paint(m, [r.u8(), r.u8(), r.u8(), r.u8()], pal); }
    if (this.v >= 400) { const m = r.u16(), c = [r.u16() & 255, r.u16() & 255, r.u16() & 255, r.u16() & 255]; r.skip(2); return paint(m, c); }
    const m = r.u8(); return paint(m, [r.u8(), r.u8(), r.u8(), r.u8()]);
  }
  private take(n: Node) {
    const r = new Reader(n.d), v = this.v;
    switch (n.id) {
      case 'fill': case 'fild': { const id = r.u32(); this.fills.set(id, this.fill(r)); return; }
      case 'outl': {
        const id = r.u32(); if (v >= 1300) for (let i = 0; i < 40; i++) { const t = r.u32(), l = r.u32(); if (t === 1) break; r.skip(l); }
        const type = r.u16(), cap = r.u16(), join = r.u16(); if (v < 1300 && v >= 600) r.skip(2); const w = this.co(r), stretch = r.u16() / 100; if (v >= 600) r.skip(2); const angle = this.angle(r); r.skip(v >= 1300 ? 46 : v >= 600 ? 52 : 0);
        const color = this.color(r); r.skip(v < 600 ? 10 : 16); const c = r.u16(), p = r.pos, dash: number[] = []; for (let i = 0; i < Math.min(c, 11); i++) dash.push(r.u16()); r.seek(p + (v < 600 ? 20 : 22)); let a = 0, b = 0; if (r.pos + 8 <= n.d.length) { a = r.u32(); b = r.u32(); } this.lines.set(id, { type, cap, join, w, stretch, angle, color, dash, a, b }); return;
      }
      case 'font': { const id = r.u16(), set = r.u16(), raw = n.d.subarray(18), z = raw.indexOf(0), name0 = v >= 1200 ? new TextDecoder('utf-16le').decode(raw).split('\0')[0] : decode(z < 0 ? raw : raw.subarray(0, z), set && set !== 1 ? set : 0), side = /\s(cyr|ce|greek|tur|baltic)$/i.exec(name0)?.[1].toLowerCase(), name = side ? name0.replace(/\s\S+$/, '') : name0; if (!this.fonts.has(id) || set === 0) this.fonts.set(id, { name, set: side ? SIDE[side] : v < 600 ? 0 : set }); return; }
      case 'bmp ': this.bmps.set(this.num(r), n); return;
      case 'arrw': this.arrowData.set(r.u32(), n); return;
      case 'bmpf': case 'vpat': this.art.set(r.u32(), n); return;
      case 'styd': this.styd(r); return;
      case 'stlt': if (v >= 700) this.stlt(r); return;
    }
    if (n.kind === 'clpt') for (const g of n.kids) { const s = g.kids.find(k => k.id === 'spnd'); if (s) this.clips.set(this.num(new Reader(s.d)), [g]); }
    if (n.kind === 'stlt' && v >= 700) this.stlt(r.seek(4));
  }
  fill(r: Reader): Fill {
    const v = this.v, from = r.pos; let tag = 0; if (v >= 1300) { r.skip(4); tag = r.u32(); } const type = r.u16(), start = r.pos, end = v >= 1300 ? start + tag - 2 : r.b.length;
    if (type === 1) { if (v >= 1300) r.skip(13); else r.skip(2); return { type, c1: this.color(r) }; }
    if (type === 2) {
      r.skip(v >= 1300 ? 8 : 2); const shape = r.u8(); r.skip(v >= 1300 ? 17 : v >= 600 ? 19 : 11); const edge = v >= 600 && v < 1300 ? r.i32() : r.i16(), angle = this.angle(r), cx = this.int(r), cy = this.int(r); if (v >= 600) r.skip(2); const mode = this.num(r) & 255, mid = r.u8() / 100; r.skip(1); const n = this.num(r) & 0xffff; if (v >= 1300) r.skip(3);
      const stops: Stop[] = []; for (let i = 0; i < Math.min(n, 100) && r.pos + 14 <= end; i++) { const c = this.color(r); r.skip(v >= 1500 ? 26 : v >= 1300 ? 5 : 0); stops.push([(this.num(r) & 0xffff) / 100, c]); if (v >= 1300) r.skip(3); }
      return { type, shape, edge, angle, cx, cy, stops: shade(stops, mid, mode) };
    }
    if (type === 7 || type === 8) {
      r.skip(v >= 1300 ? 8 : 2); const pic = r.u32(), w = this.int(r), h = this.int(r); let ox = 0, oy = 0; if (v < 900) { ox = r.u16() / 100; oy = r.u16() / 100; } else r.skip(4); r.skip(2); const rel = !!(r.u8() & 4) && v < 900; r.skip(v >= 1300 ? 6 : 1);
      const c1 = this.color(r); r.skip(v >= 1600 ? 31 : v >= 1300 ? 10 : 0); return { type: 7, pic, c1, c2: this.color(r), rel, w: rel ? w / 100 : w * this.k, h: rel ? h / 100 : h * this.k, ox, oy };
    }
    if (type >= 9 && type <= 11) {
      if (v >= 1300) for (let i = 0; i < 50; i++) { const t = r.u32(); if (t === 0x640) { r.skip(r.u32()); } else if (t !== 0x514) { r.seek(r.pos - 4); break; } } else r.skip(2);
      const pic = this.num(r), w = this.num(r), h = this.num(r); r.skip(6); const rel = !!(r.u8() & 4) && v < 900; let p2 = pic; if (v >= 600) { r.skip(v >= 1300 ? 17 : 21); if (r.pos + 4 <= end) p2 = r.u32(); } return { type, pic: this.bmps.has(p2) || this.art.has(p2) ? p2 : pic, rel, w: rel ? w / 100 : w * this.k, h: rel ? h / 100 : h * this.k };
    }
    return { type };
  }
  /** Text and graphic styles of 7 and later: tables of looks, then the styles that point into them. */
  private stlt(r: Reader) {
    const v = this.v, n = r.u32(); if (!n) return; const table = (skip: number, tail: number) => { const m = new Map<number, number>(), c = r.u32(); for (let i = 0; i < c; i++) { const id = r.u32(); r.skip(skip); m.set(id, r.u32()); r.skip(tail); } return m; };
    const F = table(4, v >= 1300 ? 48 : 0), L = table(4, 0), T = new Map<number, Look>(); for (let c = r.u32(); c > 0; c--) { const id = r.u32(); r.skip(v < 1000 ? 12 : 20); const f = r.u16(), set = r.u16(); r.skip(8); const size = this.co(r); r.skip(8); const look = this.style(r.u32()); if (v >= 1000) r.skip(8); const F0 = this.fonts.get(f); T.set(id, { font: F0?.name, set: set || F0?.set, size, ...look }); }
    const A = table(4, 0), I = new Map<number, number>(); for (let c = r.u32(); c > 0; c--) { const id = r.u32(); r.skip(20); I.set(id, r.u32() / 1e6); r.skip(24); } r.skip(152 * r.u32()); r.skip(784 * r.u32());
    for (let c = r.u32(); c > 0; c--) { r.skip(40); if (v >= 1300) { if (v >= 1400) r.skip(4); r.skip(r.u32() ? 68 : 12); } else { r.skip(v >= 1000 ? 28 : 20); if (r.u32()) r.skip(8); r.skip(8); } }
    const D = new Map<number, Look>(); for (let c = r.u32(); c > 0; c--) { const id = r.u32(); r.skip(12); const right = this.co(r), first = this.co(r), left = this.co(r); D.set(id, { right, first, left }); } r.skip((v >= 1300 ? 36 : 32) * r.u32()); r.skip(28 * r.u32()); if (v >= 801) r.skip(12 * r.u32());
    for (let i = 0; i < n && r.pos + 24 <= r.b.length; i++) { const num = r.u32(), id = r.u32(), parent = r.u32(); r.skip(8); const l = r.u32(); r.skip(v >= 1200 ? l * 2 : l); const f = r.u32(), o = r.u32(), look: Look = { parent, fill: F.get(f), line: L.get(o) }; if (num > 1) { Object.assign(look, T.get(r.u32())); look.align = A.get(r.u32()); const s = I.get(r.u32()); if (s) look.lead = s; r.skip(v >= 801 ? 8 : 4); } if (num > 2) { r.skip(8); Object.assign(look, D.get(r.u32())); r.skip(8); } this.looks.set(id, look); }
  }
  /** Styles of 4 to 6. Nothing said means: as in the parent. */
  private styd(r: Reader) {
    const id = r.u16(), a = this.args(new Reader(r.b.subarray(2))); if (!a) return; const old = this.v < 600, up = a.kind & 0xffff, look: Look = up < 0xfff0 && up !== id ? { parent: up } : {};
    for (const [t, d] of a.list) { const q = new Reader(d); if (t === 0xcd && d.length >= 4) look.fill = q.u32(); else if (t === 0xd2 && d.length >= 4) look.line = q.u32(); else if (t === 0xe1 && d.length >= 2) look.align = q.u16(); else if (t === 0xdc) { if (!old) q.skip(4); const f = this.num(q); if (!old) q.skip(8); const z = this.co(q), s = this.num(q), n = this.fonts.get(f & 0xffff); if (n && (f || !look.parent)) { look.font = n.name; look.set = n.set; } if (z) look.size = z; if (s) Object.assign(look, this.style(s)); } }
    this.looks.set(id, look);
  }
  style(f: number): Look { return { bold: !!(f & 0x3f400), italic: !!(f & 0x2a8aa), under: !!(f >>> 18 & 7), strike: !!(f >>> 24 & 7) }; }
  /** The object records share one shape: a kind, then arguments whose types are listed backwards. */
  args(r: Reader) {
    this.num(r); const n = this.num(r), a = this.num(r), t = this.num(r), kind = this.num(r); if (n > 200) return null; r.seek(a); const o: number[] = []; for (let i = 0; i < n; i++) o.push(this.num(r)); o.push(r.b.length); r.seek(t); const list: [number, Bytes][] = [], T: number[] = []; for (let i = 0; i < n; i++) T.push(this.num(r));
    const data = r.b; for (let i = 0; i < n; i++) list.push([T[n - 1 - i], data.subarray(o[i], Math.max(o[i], o[i + 1]))]); return { kind, list };
  }
  look(id: number): Look { const out: Look = {}; for (let i = 0; i < 12; i++) { const l = this.looks.get(id); if (!l) break; for (const k in l) if (k !== 'parent' && (out as Record<string, unknown>)[k] === undefined) (out as Record<string, unknown>)[k] = (l as Record<string, unknown>)[k]; if (!l.parent || l.parent === id) break; id = l.parent; } return out; }
  /** Points and one byte each: the two high bits say move, line, curve or handle, bit 3 closes. */
  points(r: Reader, n: number, p: Path) {
    const w = this.v < 600 ? 4 : 8; n = Math.min(n, Math.floor((r.b.length - r.pos) / (w + 1))); const xy: number[] = []; for (let i = 0; i < n; i++) xy.push(this.co(r), this.co(r)); const h: number[] = [];
    for (let i = 0; i < n; i++) { const t = r.u8(), x = xy[i * 2], y = xy[i * 2 + 1]; switch (t >> 6) { case 0: p.to(x, y); h.length = 0; break; case 1: p.line(x, y); break; case 3: h.push(x, y); continue; default: if (h.length >= 4) p.curve(h[h.length - 4], h[h.length - 3], h[h.length - 2], h[h.length - 1], x, y); else p.line(x, y); } h.length = 0; if (t >> 6 && t & 8) p.close(); } return p;
  }
  bitmap(id: number): Pix | null {
    const had = this.pics.get(id); if (had !== undefined) return had; const n = this.bmps.get(id); let p: Pix | null = null; if (n) try { p = this.pixels(n.d); } catch { p = null; } this.pics.set(id, p); return p;
  }
  private pixels(b: Bytes): Pix {
    const r = new Reader(b); this.num(r); r.skip(this.v < 600 ? 14 : this.v < 700 ? 46 : 50); const model = r.u32(); r.skip(4); const w = r.u32(), h = r.u32(); r.skip(4); const bpp = r.u32(); r.skip(4); const len = r.u32(); r.skip(32); if (!(w > 0 && h > 0 && w * h < 6e7) || ![1, 4, 8, 24, 32].includes(bpp)) throw new Error('picture');
    const pal: number[][] = []; if (bpp < 24 && model !== 5 && model !== 6) { r.skip(2); for (let c = r.u16(); c > 0; c--) { const q = [r.u8(), r.u8(), r.u8()]; pal.push([q[2], q[1], q[0]]); } }
    const d = b.subarray(r.pos), row = len && len % h === 0 ? len / h : (w * bpp + 31 >> 5) * 4; if (row < w * bpp / 8 || d.length < row * h / 2) throw new Error('picture data'); const o = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) { const s = (h - 1 - y) * row; for (let x = 0, q = y * w * 4; x < w; x++, q += 4) { let c: number[];
      if (bpp === 24) { const i = s + x * 3; c = [d[i + 2], d[i + 1], d[i]]; if (model === 9 || model === 4) c = [255 - d[i], 255 - d[i + 1], 255 - d[i + 2]]; }
      else if (bpp === 32) { const i = s + x * 4, k = 255 - d[i + 3]; c = [(255 - d[i]) * k / 255, (255 - d[i + 1]) * k / 255, (255 - d[i + 2]) * k / 255]; }
      else { const i = bpp === 8 ? d[s + x] : bpp === 4 ? d[s + (x >> 1)] >> (x & 1 ? 0 : 4) & 15 : d[s + (x >> 3)] >> 7 - (x & 7) & 1; c = pal.length ? pal[i] ?? [0, 0, 0] : bpp === 1 ? i ? [255, 255, 255] : [0, 0, 0] : [i, i, i]; }
      o[q] = c[0]; o[q + 1] = c[1]; o[q + 2] = c[2]; o[q + 3] = 255; } }
    return { w, h, rgba: o };
  }
}
/** Steps between two colours: the middle point pulls the blend to one side; the modes go round the colour wheel. */
function shade(s: Stop[], mid: number, mode: number): Stop[] { if (s.length === 2 && mid > 0 && mid < 1 && Math.abs(mid - .5) > .02) s.splice(1, 0, [mid, mix(s[0][1], s[1][1], .5)]); return s; }
export function paint(m: number, c: number[], pal = 0): string {
  const [a, b, d, e] = c;
  switch (m) {
    case 0: case 25: { const t = d | e << 8, g = 255 * (1 - Math.min(t, 100) / 100); return hex(g, g, g); }
    case 2: return cmyk(a / 100, b / 100, d / 100, e / 100); case 1: case 21: if (m === 21) return hex(d, b, a); return cmyk(a / 100, b / 100, d / 100, e / 100);
    case 3: case 17: return cmyk(a / 255, b / 255, d / 255, e / 255); case 4: return hex(255 - a, 255 - b, 255 - d); case 5: return hex(d, b, a); case 6: return hsb((a | b << 8) % 360, d / 255, e / 255);
    case 7: { const h = (a | b << 8) % 360, l = d / 255, s = e / 255, v = l + s * Math.min(l, 1 - l); return hsb(h, v ? 2 * (1 - l / v) : 0, v); } case 8: return a ? '#ffffff' : '#000000'; case 9: return hex(a, a, a);
    case 11: { const y = a, i = (b - 127) * 1.195, q = (d - 127) * 1.045; return hex(y + .956 * i + .621 * q, y - .272 * i - .647 * q, y - 1.106 * i + 1.703 * q); }
    case 12: return lab(a / 2.55, b << 24 >> 24, d << 24 >> 24); case 18: return lab(a / 2.55, b - 128, d - 128); case 20: return '#000000'; default: return '#808080';
  }
}
export function lab(L: number, a: number, b: number) { const y = (L + 16) / 116, f = (t: number) => t > 6 / 29 ? t ** 3 : (t - 4 / 29) * 108 / 841, X = .9642 * f(y + a / 500), Y = f(y), Z = .8249 * f(y - b / 200), g = (v: number) => 255 * (v <= .0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - .055); return hex(g(3.1339 * X - 1.6169 * Y - .4906 * Z), g(-.9785 * X + 1.9160 * Y + .0333 * Z), g(.0720 * X - .2290 * Y + 1.4057 * Z)); }

export async function cdr(b: Bytes): Promise<Page[]> {
  if (/^RIF[FX]/.test(ascii(b, 0, 4)) && /^(CDRX|CMX1)/.test(ascii(b, 8, 4))) return (await import('./cmx.ts')).cmx(b);
  const doc = new Cdr(await tree(b)), pages: Page[] = []; let w = 612, h = 792; const v = doc.v, find = (n: Node[], id: string): Node | undefined => { for (const x of n) { if (x.id === id) return x; if (x.kind !== 'page') { const y = find(x.kids, id); if (y) return y; } } };
  const mc = find(doc.root, 'mcfg'); if (mc) try { const r = new Reader(mc.d); if (v < 400) { r.skip(2); const x0 = doc.co(r), y0 = doc.co(r); w = Math.abs(doc.co(r) - x0); h = Math.abs(doc.co(r) - y0); } else { r.skip(v >= 1300 ? 12 : v >= 900 ? 4 : v < 700 && v >= 600 ? 28 : 0); w = doc.co(r); h = doc.co(r); } } catch { /* Letter paper then. */ } if (!(w > 1 && h > 1 && w < 1e5 && h < 1e5)) { w = 612; h = 792; }
  const flag = (n: Node) => n.kids.find(k => k.id === 'flgs')?.d ?? new Uint8Array(4), sheets = doc.root.filter(n => n.kind === 'page'), master = sheets.filter(n => v >= 500 && flag(n)[2]); let err: unknown;
  for (const s of sheets) {
    if (master.includes(s) && sheets.length > master.length) continue; let W = w, H = h; for (const l of s.kids.filter(k => k.kind === 'lgob')) for (const a of l.kids) if (a.id === 'loda') { const z = doc.args(new Reader(a.d))?.list.find(x => x[0] === 0x4aba); if (z && z[1].length >= 8) { const r = new Reader(z[1]), p = doc.co(r), q = doc.co(r); if (p > 1 && q > 1) { W = p; H = q; } } }
    const pen = new Pen(), draw = new Draw(doc, pen, [1, 0, 0, -1, W / 2, H / 2]); for (const m of master) if (m !== s) draw.page(m); draw.page(s); if (!pen.any && sheets.length > 1) continue;
    try { pages.push(await pen.page([0, 0, W, H], `Page ${pages.length + 1}`, 1, '#ffffff', true)); } catch (e) { err = e; } if (pages.length >= 200) break;
  }
  if (!pages.length) throw err ?? new Error('nothing drawn'); return pages;
}

class Draw {
  doc: Cdr; pen: Pen; m: M; deep = 0;
  constructor(doc: Cdr, pen: Pen, m: M) { this.doc = doc; this.pen = pen; this.m = m; }
  page(n: Node) { for (const g of n.kids) if (g.kind === 'gobj') { const L = g.kids.filter(k => k.kind === 'layr'); for (const l of L.reverse()) { const f = l.kids.find(k => k.id === 'flgs')?.d; if (this.doc.v >= 400 && f && (f[0] & 15) > 0) continue; this.list(l.kids); } } }
  list(n: Node[], m?: M) { for (let i = n.length - 1; i >= 0; i--) { const x = n[i]; if (x.kind === 'grp ') this.list(x.kids, m); else if (x.kind === 'obj ') this.object(x, m); else if (x.kind === 'lnkg') this.list(x.kids, m); } }
  object(n: Node, outer?: M) { try { this.one(n, outer); } catch (e) { if (/too large/.test((e as Error).message)) throw e; } }
  private one(n: Node, outer?: M) {
    const { doc, pen } = this, v = doc.v, lg = n.kids.find(k => k.kind === 'lgob')?.kids ?? n.kids, lo = lg.find(k => k.id === 'loda' || k.id === 'lobj'); if (!lo) return; const a = doc.args(new Reader(lo.d)); if (!a) return;
    let m: M = [1, 0, 0, 1, 0, 0], F: Fill | undefined, L: Line | undefined, g: Reader | undefined, look: Look = {}, op = 1, poly: Bytes | undefined, inside: Node[] | undefined;
    for (const [t, d] of a.list) { const r = new Reader(d);
      if (t === 0x1e) g = r; else if (t === 0x14) F = v < 400 ? old(doc, r) : d.length >= 4 ? doc.fills.get(r.u32()) : undefined; else if (t === 0x0a) L = v < 400 ? oldLine(doc, r) : d.length >= 4 ? doc.lines.get(r.u32()) : undefined;
      else if ((t === 0xc8 || t === 0xc9) && d.length >= 2) look = doc.look(v < 600 ? r.u16() : r.u32()); else if (t === 0x1f40 && d.length > 15) { if (v >= 1300) op = Math.min(1, r.skip(14).u16() / 1000); else if (d.length >= 74) { const z = r.skip(66).f64(); if (z >= 0 && z <= 100) op = 1 - z / 100; } } else if (t === 0x2af8) poly = d; else if (t === 0x1f45 && d.length >= 4) inside = doc.clips.get(r.u32()); else if (t === 0x64 && v < 400 && d.length >= 24) m = fixed(doc, r.seek(d.length - 24));
    }
    for (const t of lg.find(k => k.kind === 'trfl')?.kids ?? lg.filter(k => k.id === 'trfd')) if (t.id === 'trfd') { const r = new Reader(t.d); doc.num(r); const c = doc.num(r), s = doc.num(r); r.seek(s); const o: number[] = []; for (let i = 0; i < Math.min(c, 50); i++) o.push(doc.num(r)); for (const p of o) { r.seek(p + (v >= 1300 ? 8 : 0)); if (r.u16() !== 8) continue; if (v >= 600) r.skip(6); m = mul(v >= 500 ? doc.mat(r) : fixed(doc, r), m); } }
    if (outer) m = mul(outer, m); m = mul(this.m, m); F ??= look.fill !== undefined ? doc.fills.get(look.fill) : undefined; L ??= look.line !== undefined ? doc.lines.get(look.line) : undefined; if (!g) return;
    const p = pen.path(m); let pic: Pix | null = null, im: M | null = null;
    const kind = a.kind + (v < 400 ? 1 : 0); switch (kind) {
      case 1: this.box(g, p); break; case 2: this.oval(g, p); break; case 3: doc.points(g, g.u32(), p); break; case 0x14: { const n = g.u32(); poly ? this.polygon(g, n, new Reader(poly), p) : doc.points(g, n, p); break; } case 0x25: { g.skip(4); const c = g.u16() + g.u16(); g.skip(16); doc.points(g, c, p); break; } case 0x26: return;
      case 5: { const five = v >= 400 && v < 600; let x1 = doc.co(g), y1 = doc.co(g), x2 = five ? x1 : doc.co(g), y2 = five ? y1 : doc.co(g); if (five) x1 = y1 = 0; g.skip(five ? 8 : 32); const id = v < 400 ? g.u32() : doc.num(g); pic = doc.bitmap(id); g.skip(v < 400 ? 8 : v >= 800 && v < 900 ? 12 : 20); im = mul(m, [x2 - x1, 0, 0, y2 - y1, x1, y1]); try { doc.points(g, g.u32(), p); } catch { p.d = ''; p.empty = true; } break; }
      case 4: case 6: this.text(n, kind, g, m, look, F, L); return; default: return;
    }
    if (pic && im) { const fl: M = mul(im, [1, 0, 0, -1, 0, 1]); pen.image(pic, y2up(im) ? im : fl, op); return; }
    if (!inside || p.empty || this.deep > 8) { this.paint(p, F, L, op, m); return; }
    this.paint(p, F, undefined, op, m); const had = pen.clip; pen.cut(p, 'evenodd', had); this.deep++; try { this.list(inside); } finally { this.deep--; pen.clip = had; } this.paint(p, undefined, L, 1, m);
  }
  paint(p: Path, F: Fill | undefined, L: Line | undefined, op: number, m: M) {
    if (p.empty) return; const { pen } = this, s: Style = L ? stroke(L, m) : {}, l = { ...s }; if (l.stroke && op > 0 && op < 1) l.so = op; const heads = l.stroke && (L!.a || L!.b) ? this.heads(p, L!, l) : '';
    if (l.stroke && L!.type & 0x10) { pen.draw(p, { ...l, fill: null }); l.stroke = null; }
    if (F?.type && op > 0) { if (F.type === 2 && (F.shape === 3 || F.shape === 4) && F.stops!.length > 1) this.steps(F, p, op); else { const f = this.fill(F, p); if (f) { l.fill = f; l.fo = op; l.rule = 'evenodd'; } } }
    pen.draw(p, l); if (heads) pen.put(heads);
  }
  /** Cones and squares have no gradient of their own in SVG: many flat pieces inside the shape. */
  private steps(F: Fill, p: Path, op: number) {
    const { pen } = this, had = pen.clip, st = F.stops!, w = p.x1 - p.x0, h = p.y1 - p.y0, cx = (p.x0 + p.x1) / 2 + w * (F.cx ?? 0) / 100, cy = (p.y0 + p.y1) / 2 - h * (F.cy ?? 0) / 100, e = Math.min(49, Math.max(0, F.edge ?? 0)) / 100, N = 64, R = Math.hypot(w, h) * 1.5; if (!(w > 0 && h > 0)) return;
    const col = (t: number) => { t = Math.max(0, Math.min(1, (t - e) / (1 - 2 * e || 1))); let i = 1; while (i < st.length - 1 && st[i][0] < t) i++; const [a, c] = st[i - 1], [b, d] = st[i]; return mix(c, d, b > a ? Math.max(0, Math.min(1, (t - a) / (b - a))) : 0); }, a0 = -(F.angle ?? 0) * Math.PI / 180;
    pen.cut(p, 'evenodd', had); for (let i = 0; i < N; i++) { const q = pen.path(); if (F.shape === 3) { const a = a0 + i / N * 2 * Math.PI, b = a + 2 * Math.PI / N + .02; q.to(cx, cy).line(cx + Math.cos(a) * R, cy + Math.sin(a) * R).line(cx + Math.cos(b) * R, cy + Math.sin(b) * R).close(); } else { const k = 1 - i / N, z = move(cx, cy), r = mul(z, turn(a0)); for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const o = at(r, u * k * w * .5, v * k * h * .5); q.line(o[0], o[1]); } if (!i) { q.d = `M${p.x0} ${p.y0}H${p.x1}V${p.y1}H${p.x0}Z`; } q.close(); } pen.draw(q, { fill: col(F.shape === 3 ? 1 - Math.abs((i + .5) / N * 2 - 1) : i / (N - 1)), fo: op }, false); } pen.clip = had;
  }
  /** Arrowheads are drawn for a line one inch wide, tip at zero. The line is cut back to where the head says. */
  private heads(p: Path, L: Line, s: Style) {
    const { doc, pen } = this, w = s.w || .22, k = w / 72, out: string[] = []; if (doc.v < 600 || (p.d.match(/M/g)?.length ?? 0) !== 1 || p.d.endsWith('Z')) return '';
    const n = [...p.d.matchAll(/-?\d+(?:\.\d+)?/g)].map(x => +x[0]); if (n.length < 4) return '';
    for (const [id, end] of [[L.a, 0], [L.b, 1]] as const) {
      const d = id ? doc.arrowData.get(id)?.d : undefined; if (!d) continue; const X = end ? n[n.length - 2] : n[0], Y = end ? n[n.length - 1] : n[1]; let dx = 0, dy = 0, far = 0; for (let i = 1; i < n.length / 2; i++) { const j = end ? n.length - 2 - i * 2 : i * 2; dx = X - n[j]; dy = Y - n[j + 1]; far = Math.hypot(dx, dy); if (far > w * .5) break; } if (!far) continue;
      const r = new Reader(d), a = Math.atan2(dy, dx), q = pen.path(mul(move(X, Y), mul(turn(a), [k, 0, 0, -k, 0, 0]))); r.skip(4); const back = doc.co(r) * k, c = r.u16(), o = r.u32(); if (c > 5000) continue; const t = d.subarray(14, 14 + c); r.seek(8 + o); const xy: number[] = []; for (let i = 0; i < c * 2; i++) xy.push(doc.co(r)); const h: number[] = [];
      for (let i = 0; i < c; i++) { const x = xy[i * 2], y = xy[i * 2 + 1]; if (t[i] >> 6 === 0) q.to(x, y); else if (t[i] >> 6 === 1) q.line(x, y); else if (t[i] >> 6 === 3) { h.push(x, y); continue; } else if (h.length >= 4) q.curve(h[0], h[1], h[2], h[3], x, y); h.length = 0; }
      out.push(`<path d="${q.d}" fill="${s.stroke}"/>`); if (back > 0 && back < far) { const x = +(X - dx / far * back).toFixed(2), y = +(Y - dy / far * back).toFixed(2); p.d = end ? p.d.replace(/-?[\d.]+ -?[\d.]+$/, `${x} ${y}`) : p.d.replace(/^M-?[\d.]+ -?[\d.]+/, `M${x} ${y}`); }
    } return out.join('');
  }
  fill(F: Fill, p: Path): string | null {
    if (F.type === 1) return F.c1!; const w = p.x1 - p.x0, h = p.y1 - p.y0, cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2; if (!(w > 0 || h > 0)) return F.c1 ?? F.stops?.[0]?.[1] ?? null;
    if (F.type === 2) {
      const st = F.stops!; if (st.length < 2) return st[0]?.[1] ?? null; const e = Math.min(49, Math.max(0, F.edge ?? 0)) / 100, ox = cx + w * (F.cx ?? 0) / 100, oy = cy - h * (F.cy ?? 0) / 100, a = -(F.angle ?? 0) * Math.PI / 180, S = (s: Stop[]) => s.map(([o, c]) => [e + o * (1 - 2 * e), c] as Stop);
      if (F.shape === 1 || !F.shape) { const C = Math.cos(a), N = Math.sin(a), l = (Math.abs(w * C) + Math.abs(h * N)) / 2; return this.pen.linear(cx - C * l, cy - N * l, cx + C * l, cy + N * l, S(st)); }
      const r = Math.hypot(w, h) / 2; const back = st.map(([o, c]) => [(1 - o) * (1 - e), c] as Stop).reverse(); return this.pen.radial(ox, oy, r, back);
    }
    if (F.type === 7) { const n = this.doc.art.get(F.pic!), c = mix(F.c1!, F.c2!, .5); if (!n) return c; try { const r = new Reader(n.d); r.skip(4); const hd = r.u32(); if (hd !== 40) return c; const W = r.u32(), H = r.u32(); r.skip(2); if (r.u16() !== 1 || !(W > 0 && H > 0 && W * H < 1e6)) return c; const d = n.d.subarray(n.d.length - Math.ceil(W / 32) * 4 * H), row = Math.ceil(W / 32) * 4, rgba = new Uint8Array(W * H * 4), A = rgb(F.c1!), B = rgb(F.c2!); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = d[(H - 1 - y) * row + (x >> 3)] >> 7 - (x & 7) & 1 ? B : A; rgba.set([...q, 255], (y * W + x) * 4); } const tw = F.rel ? w * F.w! : F.w!, th = F.rel ? h * F.h! : F.h!; return this.pen.tile({ w: W, h: H, rgba, hard: true }, tw || W, th || H, move(p.x0, p.y0)); } catch { return c; } }
    const pic = this.doc.bitmap(F.pic!); if (pic) return this.pen.tile(pic, (F.rel ? w * F.w! : F.w!) || pic.w * .24, (F.rel ? h * F.h! : F.h!) || pic.h * .24, move(p.x0, p.y0)); return '#b0b0b0';
  }
  private box(r: Reader, p: Path) {
    const { doc } = this, v = doc.v, D = 72 / 254000; if (v < 1500) { const x = doc.co(r), y = doc.co(r), a = r.pos + 2 <= r.b.length ? Math.abs(doc.co(r)) : 0, b = v < 900 ? a : Math.abs(doc.co(r)), c = v < 900 ? a : Math.abs(doc.co(r)), d = v < 900 ? a : Math.abs(doc.co(r)); round(p, x, y, [a, b, c, d], 0); return; }
    const x = r.f64() * D, y = r.f64() * D, sx = r.f64(), sy = r.f64(), abs = r.u8(); r.skip(7); const a = r.f64(), kind = r.u8(); r.skip(15); const b = r.f64(); r.skip(16); const c = r.f64(); r.skip(16); const d = r.f64(), k = Math.min(Math.abs(x * sx), Math.abs(y * sy)) / 2, f = (t: number) => (abs ? t * 72 : t * k) || 0; round(p, x, y, [f(a), f(b), f(c), f(d)], kind, Math.abs(sx) || 1, Math.abs(sy) || 1);
  }
  private oval(r: Reader, p: Path) { const { doc } = this, x = doc.co(r), y = doc.co(r), a = doc.angle(r) * Math.PI / 180, b = doc.angle(r) * Math.PI / 180, pie = r.pos + 2 <= r.b.length && doc.num(r), cx = x / 2, cy = y / 2, rx = Math.abs(cx), ry = Math.abs(cy); if (Math.abs(a - b) < 1e-6) { p.ellipse(cx, cy, rx, ry); return; } let s = b - a; while (s < 0) s += Math.PI * 2; p.arc(cx, cy, rx, ry, a, s); if (pie) p.line(cx, cy).close(); }
  private polygon(r: Reader, n: number, t: Reader, p: Path) {
    const { doc } = this; if (doc.v < 1300) t.skip(4); const c = t.u32(); let next = t.u32(); if (next <= 1) next = t.u32(); else t.skip(4); if (doc.v >= 1300) t.skip(4); const rx = t.f64(), ry = t.f64(), cx = doc.co(t), cy = doc.co(t); if (!c || c > 2000) return; const one = new Path([1, 0, 0, 1, 0, 0], 4); doc.points(r, n, one); const seg = one.d.match(/[MLC][^MLCZ]*/g) ?? []; const base = p.m; let first = true;
    for (let i = 0; i < c; i++) { const q = mul(move(cx, cy), mul([rx, 0, 0, ry, 0, 0], turn(i * next * 2 * Math.PI / c))); p.m = mul(base, q); for (const s of seg) { const z = s.slice(1).trim().split(/[\s,]+/).map(Number); if (s[0] === 'C') p.curve(z[0], z[1], z[2], z[3], z[4], z[5]); else if (s[0] === 'M' && first) p.to(z[0], z[1]); else p.line(z[0], z[1]); first = false; } } p.m = base; p.close();
  }
  private text(n: Node, kind: number, g: Reader, m: M, look: Look, F?: Fill, L?: Line) {
    const { doc, pen } = this, v3 = doc.v < 400, tx = n.kids.find(k => k.id === 'txsm'); let W = Infinity, H = 0, x = 0, y = 0; if (v3) kind = 4; else if (kind === 6) { g.skip(4); W = Math.abs(doc.co(g)); H = Math.abs(doc.co(g)); const sx = Math.hypot(m[0], m[1]) || 1, sy = Math.hypot(m[2], m[3]) || 1; W *= sx; H *= sy; m = [m[0] / sx, m[1] / sx, m[2] / sy, m[3] / sy, m[4], m[5]]; } else { x = doc.co(g); y = doc.co(g); }
    const paras = v3 ? early(doc, g.b, F) : tx ? words(doc, tx.d, look, F) : []; if (!paras.length) return; const f = flow(paras, W), up: M = mul(m, [1, 0, 0, -1, 0, 0]); if (kind === 6) { write(pen, up, f.lines); return; } void H;
    const l0 = f.lines[0]; if (!l0) return; const top = l0.y; for (const l of f.lines) { l.y -= top; if (l.align !== 'start') l.x = 0; } write(pen, up, f.lines);
  }
}
const y2up = (m: M) => m[3] > 0, rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
function round(p: Path, x: number, y: number, r: number[], kind: number, sx = 1, sy = 1) {
  if (!r.some(v => v > 0)) { p.to(0, 0).line(x, 0).line(x, y).line(0, y).close(); return; } const X = Math.sign(x) || 1, Y = Math.sign(y) || 1, w = Math.abs(x), h = Math.abs(y), q = r.map(v => [Math.min(v / sx, w / 2), Math.min(v / sy, h / 2)]), P = (a: number, b: number): [number, number] => [a * X, b * Y], k = .4477;
  const c = [[0, 0, q[0]], [w, 0, q[1]], [w, h, q[2]], [0, h, q[3]]] as [number, number, number[]][]; c.forEach(([a, b, [rx, ry]], i) => { const dx = a ? -1 : 1, dy = b ? -1 : 1, A: [number, number] = i & 1 ? [a + dx * rx, b] : [a, b + dy * ry], B: [number, number] = i & 1 ? [a, b + dy * ry] : [a + dx * rx, b], S = P(...A); i ? p.line(...S) : p.to(...S); if (!rx || !ry) return; if (kind === 2) p.line(...P(...B)); else { const H1: [number, number] = kind === 1 ? i & 1 ? [a + dx * rx, b + dy * ry * .55] : [a + dx * rx * .55, b + dy * ry] : i & 1 ? [a + dx * rx * k, b] : [a, b + dy * ry * k], H2: [number, number] = kind === 1 ? i & 1 ? [a + dx * rx * .55, b + dy * ry] : [a + dx * rx, b + dy * ry * .55] : i & 1 ? [a, b + dy * ry * k] : [a + dx * rx * k, b]; p.curve(...P(...H1), ...P(...H2), ...P(...B)); } }); p.close();
}
function stroke(L: Line, m: M): Style { if (L.type & 1 || !(L.type & 6)) return {}; let w = L.w * (L.type & 0x20 ? size(m) : 1); if (w < .1) w = 0; else w = Math.max(w, .2); return { stroke: L.color, w, cap: CAP[L.cap] ?? 'butt', join: JOIN[L.join] ?? 'miter', miter: 5, dash: L.type & 4 && L.dash.length ? L.dash.map(d => d * (w || .22)) : undefined }; }
/** Version 3 writes the fill, the line and the matrix into the object. */
function old(doc: Cdr, r: Reader): Fill { const t = r.u8(); if (t === 1) return { type: 1, c1: doc.color(r) }; if (t === 2 || t === 4) { const angle = doc.angle(r), c1 = doc.color(r), c2 = doc.color(r); r.skip(7); return { type: 2, shape: t === 4 ? 2 : 1, angle, edge: r.i16(), cx: r.i16(), cy: r.i16(), stops: [[0, c1], [1, c2]] }; } if (t === 7) { const pic = r.u32(), w = doc.co(r), h = doc.co(r); r.skip(7); return { type: 7, pic, w, h, c1: doc.color(r), c2: doc.color(r) }; } if (t === 10) return { type: 10, pic: r.u16(), w: doc.co(r), h: doc.co(r) }; return { type: 0 }; }
function oldLine(doc: Cdr, r: Reader): Line { const type = r.u8() << 1, w = doc.co(r), stretch = r.u16() / 100, angle = doc.angle(r), color = doc.color(r); r.skip(7); const n = r.u8(), p = r.pos, dash: number[] = []; for (let i = 0; i < Math.min(n, 10); i++) dash.push(r.u8()); r.seek(p + 10); const join = r.u16(), cap = r.u16(), a = r.u32(), b = r.u32(); return { type, w, stretch, angle, color, dash, join, cap, a, b }; }
function fixed(doc: Cdr, r: Reader): M { const f = () => r.i32() / 65536, a = f(), c = f(), e = r.i32() * doc.k, b = f(), d = f(), g = r.i32() * doc.k; return [a, b, c, d, e, g]; }
const WORDS = (s: Look & { color?: string | null; up?: number }, doc: Cdr): Run => ({ t: '', size: s.size || 24, font: s.font, bold: s.bold, italic: s.italic, under: s.under, strike: s.strike, fill: s.color === undefined ? '#000000' : s.color, up: s.up });
/** The text of an object: per paragraph a style, exceptions to it, then one record for each letter that names its exception. */
function words(doc: Cdr, d: Bytes, look: Look, F?: Fill): Para[] {
  const v = doc.v, r = new Reader(d), out: Para[] = [], solid = (f?: Fill) => !f ? undefined : f.type === 0 ? null : f.c1 ?? f.stops?.[0]?.[1] ?? '#808080'; const base = solid(F);
  type S = Look & { color?: string | null; up?: number };
  const add = (id: number, st: S[], idx: number[], text: string[]) => {
    const p: S = { ...look, ...doc.look(id) }; p.color = base !== undefined ? base : p.fill !== undefined ? solid(doc.fills.get(p.fill)) : undefined; if (!text.length) { out.push({ runs: [{ ...WORDS(p, doc), t: '' }], ...para(p) }); return; }
    const runs: Run[] = []; let cur: S | undefined, k = -2; text.forEach((c, i) => { if (idx[i] !== k) { k = idx[i]; cur = { ...p }; for (const [q, w] of Object.entries(st[k] ?? {})) if (w !== undefined) (cur as Record<string, unknown>)[q] = w; runs.push(WORDS(cur, doc)); } runs[runs.length - 1].t += isSymbol(cur!.font) ? letters(c, cur!.font) : c === '\r' || c === '\v' ? '\n' : c; });
    const cut: Para[] = [{ runs: [], ...para(p) }]; for (const q of runs) q.t.split('\n').forEach((t, i) => { if (i) cut.push({ runs: [], ...para(p) }); if (t || !cut[cut.length - 1].runs.length) cut[cut.length - 1].runs.push({ ...q, t }); }); if (cut.length > 1 && cut[cut.length - 1].runs.every(q => !q.t)) cut.pop(); out.push(...cut);
  };
  const para = (p: S): Omit<Para, 'runs'> => ({ align: ALIGN[p.align ?? 0] ?? 'start', left: p.left, right: p.right, first: p.first !== undefined && p.left !== undefined ? p.first - p.left : 0, lead: s => s * 1.2 * (p.lead || 1) });
  /** Two bytes for a letter where the record says so, else one in the letter set of its font. */
  const spell = (raw: Bytes, flag: number[], set: (i: number) => number) => { const t: string[] = []; let p = 0; for (let i = 0; i < flag.length; i++) if (flag[i] & 1 && v >= 1200) { t.push(String.fromCharCode(raw[p] | raw[p + 1] << 8)); p += 2; } else t.push(decode(raw.subarray(p, ++p), set(i))); return t; };
  if (v >= 1600) {
    const frame = r.u32(); r.skip(32); const lay = r.u16(); r.skip(3); for (let n = r.u32(); n > 0; n--) { r.skip(52); if (r.u32()) r.skip(40); r.skip(8); if (!frame) { r.skip(16); const l = r.u32(); r.skip(v >= 1700 ? l : l * 2); } }
    const str = () => { const l = r.u32() * (v < 1700 ? 2 : 1), b = r.bytes(l); return css(doc, new TextDecoder(v < 1700 ? 'utf-16le' : 'utf-8').decode(b)); };
    for (let n = r.u32(); n > 0; n--) {
      const id = r.u32(); r.skip(1); if (frame && r.u8() === 1) r.skip(64); let def = str(); if (r.b[r.pos + 4] === 0x7b && r.b[r.pos + 5] < 0x20 && lay < 1700) def = str(); const st: S[] = []; for (let c = r.u32(); c > 0; c--) { r.u16(); const b = r.u16(), e = r.u16(); if (b === 0x3fff && (e & 0x11) === 0x11) { const l = r.u32(); r.skip(v < 1700 ? l * 2 : l); } if (e & 4) r.skip(r.u32() * 2); st.push(b || e & 4 ? str() : {}); }
      const c = r.u32(), flag: number[] = [], idx: number[] = []; for (let i = 0; i < c; i++) { flag.push(r.u16()); idx.push(r.u8() >> 1); r.skip(5); } const raw = r.bytes(r.u32()); if (r.u8()) r.skip(c * 24); const all = st.map(s => { const q = { ...def }; for (const [k, w] of Object.entries(s)) if (w !== undefined) (q as Record<string, unknown>)[k] = w; return q; }); add(id, all.length ? all : [def], all.length ? idx : idx.map(() => 0), spell(raw, flag, i => (all[idx[i]] ?? def).set ?? 0));
    }
    return out;
  }
  if (v >= 700) {
    const frame = r.u32(); r.skip(32); if (v >= 1500) r.skip(1); if (v < 800 && r.u32()) r.skip(32);
    for (let n = r.u32(); n > 0; n--) { r.skip(52); if (v >= 800) { if (r.u32()) r.skip(32 + (v >= 1300 ? 8 : 0) + (v >= 1500 ? 8 : 0)); else if (v >= 1500) r.skip(8); } if (!frame) r.skip(v >= 1500 ? 40 : v >= 1400 ? 36 : v > 800 ? 34 : v === 800 ? 32 : 36); else if (v >= 1500) r.skip(4); }
    for (let n = r.u32(); n > 0; n--) {
      const id = r.u32(); r.skip(1); if (v >= 1300 && frame) r.skip(1); const st: S[] = [];
      for (let c = r.u32(); c > 0; c--) {
        r.skip(2); const a = r.u8(), b = v >= 800 ? r.u8() : 0, s: S = {}; if (a & 1) { const f = r.u16(); s.set = r.u16() || doc.fonts.get(f)?.set; s.font = doc.fonts.get(f)?.name; } if (a & 2) Object.assign(s, doc.style(r.u32())); if (a & 4) s.size = doc.co(r); if (a & 8) r.skip(4); if (a & 16) r.skip(4); if (a & 32) r.skip(4); if (a & 64) { s.color = solid(doc.fills.get(r.u32())); if (v >= 1300) r.skip(48); } if (a & 128) r.skip(4);
        if (b & 2) r.skip(r.u32() * 2); if (b & 8) { if (v >= 1300) r.skip(r.u32() * 2); else r.skip(4); } if (b & 32 && r.u8()) r.skip(v >= 1500 ? 52 : 4); st.push(s);
      }
      const c = r.u32(), flag: number[] = [], idx: number[] = []; if (c > d.length) break; for (let i = 0; i < c; i++) { flag.push(r.u16()); idx.push(r.u8() >> 1); r.skip(v >= 1200 ? 5 : 1); } const raw = r.bytes(v >= 1200 ? r.u32() : c); if (r.u8()) r.skip(c * 24); const set = doc.look(id).set ?? 0; add(id, st, idx, spell(raw, flag, i => st[idx[i]]?.set ?? set));
    }
    return out;
  }
  if (v >= 500) {
    const old = v < 600, num = () => old ? r.u16() : r.u32(); r.seek(old ? 8 : 88);
    for (let n = num(); n > 0; n--) {
      const id = num(), st: S[] = [], upto: number[] = []; let sum = 0; for (let c = num(); c > 0; c--) { const at = r.pos, a = r.u8(), s: S = {}; if (!old) { r.seek(at + 4); const f = r.u16(); r.skip(2); const w = r.u32(), z = doc.co(r); r.skip(12); const fc = r.u32(); if (a & 1) { s.font = doc.fonts.get(f)?.name; s.set = doc.fonts.get(f)?.set; } if (a & 2) Object.assign(s, doc.style(w)); if (a & 4) s.size = z; if (a & 64) s.color = solid(doc.fills.get(fc)); } r.seek(at + (old ? 36 : 56)); sum += num(); upto.push(sum); st.push(s); }
      const c = num(), set = doc.look(id).set ?? 0, text: string[] = [], idx: number[] = []; for (let i = 0; i < c; i++) { r.skip(old ? 4 : 4); const q = num(); r.skip(old ? 2 : 4); text.push(q > 255 && !old ? String.fromCharCode(q) : decode(new Uint8Array([q]), set)); idx.push(Math.max(0, upto.findIndex(u => i < u))); } add(id, st, idx, text);
    }
  }
  return out;
}
/** Version 3 keeps letters in the object, three bytes each, after a fixed table. */
function early(doc: Cdr, b: Bytes, F?: Fill): Para[] {
  const u = (p: number) => b[p] | b[p + 1] << 8, n = u(11); if (!(n > 0 && 133 + 3 * n <= b.length)) return []; let t = ''; for (let i = 0; i < n; i++) t += decode(b.subarray(133 + 3 * i, 134 + 3 * i));
  return t.replace(/\r\n?/g, '\n').split('\n').map(t => ({ runs: [{ t, size: u(21) * doc.k || 12, font: 'Arial', fill: F?.type ? F.c1 ?? '#000000' : null }] }));
}
/** Styles written as JSON, in thousandths of a millimetre... of 254000 to the inch, like all else. */
function css(doc: Cdr, t: string): Look & { color?: string | null } {
  let j: { character?: Record<string, never>; paragraph?: Record<string, string> }; try { j = JSON.parse(t); } catch { return {}; } const c = (j.character ?? {}) as { latin?: Record<string, string>; fill?: Record<string, string> }, l = c.latin ?? {}, p = j.paragraph ?? {}, o: Look & { color?: string | null } = {}; const w = +l.weight;
  if (l.font) o.font = l.font; if (l.charset !== undefined) o.set = +l.charset; if (l.size) o.size = +l.size * doc.k; if (l.weight) { o.bold = !!(w & 0x3f400); o.italic = !!(w & 0x2a8aa) || l.italic === '1'; } if (l.underline) o.under = l.underline !== '0'; if (l.strikeout) o.strike = l.strikeout !== '0';
  if (c.fill?.type === '0') o.color = null; else if (c.fill?.primaryColor) o.color = named(c.fill.primaryColor); if (p.justify !== undefined) o.align = +p.justify; if (p.interLineSpacing) o.lead = +p.interLineSpacing / 1e6; if (p.leftMargin !== undefined && p.firstLineIndent !== undefined) { o.left = +(p.restOfLinesIndent ?? 0) * doc.k; o.first = +p.firstLineIndent * doc.k; } return o;
}
function named(s: string) { const p = s.split(','), n = p.slice(2).map(Number); switch (p[0]) { case 'CMYK': return cmyk(n[0] / 100, n[1] / 100, n[2] / 100, n[3] / 100); case 'CMYK255': return cmyk(n[0] / 255, n[1] / 255, n[2] / 255, n[3] / 255); case 'RGB255': return hex(n[0], n[1], n[2]); case 'GRAY255': case 'GRAY': return hex(n[0], n[0], n[0]); case 'LAB255': case 'LAB': return lab(n[0] / 2.55, n[1] - 128, n[2] - 128); default: return '#000000'; } }
