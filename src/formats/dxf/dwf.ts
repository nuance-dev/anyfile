// DWF: a plotted drawing for looking at. Since version 6 a ZIP of sheets; inside each, or alone in older files, a WHIP stream of small drawing orders.
import { concat, inflate, Reader, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { ACI } from './aci.ts';
import { arc, canvas, DARK, type Drawn, PAPER, type Path, poly, rgb, rgbOf, Sheet, turn, mul, move } from './draw.ts';
import { CAP, em, glyph, width } from './letters.ts';
import { bmp, href } from './picture.ts';
import { face } from './text.ts';

interface Whip { sheet: Sheet; paper?: string; view?: [number, number, number, number]; title?: string; maker?: string; source?: string; layers: Set<string>; packed: boolean }
const LATIN = new TextDecoder('windows-1252'), WIDE = new TextDecoder('utf-16le');

/** Reads "(Name arg arg (Name ...))" into a tree of words. */
type Tree = (string | Tree)[];
class Whip2d {
  r: Reader; b: Bytes; x = 0; y = 0; color = '#000000'; map: string[] = ACI.map((n, i) => i === 0 || i === 7 || i === 255 ? '#000000' : rgbOf(n)); solid = false; seen = true; w = 0; cap = 1; font = { name: 'Arial', style: 0, h: 100, rot: 0, wide: 1, lean: 0 }; mark = 4; dim = 1;
  out: Whip = { sheet: new Sheet(), layers: new Set(), packed: false }; orders = 0;
  constructor(b: Bytes) { this.b = b; this.r = new Reader(b, true, 12); }
  tree(): Tree { const r = this.r, o: Tree = []; let w = ''; const end = () => { if (w) o.push(w); w = ''; }; for (let guard = 0; !r.end && guard < 5e6; guard++) { const c = r.u8(); if (c === 0x28) { end(); if (this.deep++ > 60) throw new Error('damaged'); o.push(this.tree()); this.deep--; } else if (c === 0x29) { end(); return o; } else if (c === 0x27) { end(); r.pos--; o.push(this.str()); } else if (c === 0x22) { end(); let s = ''; for (;;) { const d = r.u8(); if (d === 0x22) break; s += String.fromCharCode(d); } o.push(s); } else if (c === 0x7b && !w) { const n = r.u32(); if (n) r.skip(n); } else if (c <= 32) end(); else w += String.fromCharCode(c); } end(); return o; } deep = 0;
  str(): string { const r = this.r, c = r.u8(); if (c === 0x27) { const s: number[] = []; for (;;) { let d = r.u8(); if (d === 0x27) break; if (d === 0x5c) d = r.u8(); s.push(d); } return LATIN.decode(new Uint8Array(s)); } if (c === 0x7b) { const n = r.u32(), s = WIDE.decode(r.bytes(Math.max(0, n - 1))); r.skip(1); return s.replace(/\0+$/, ''); } if (c === 0x22) { let s = ''; for (;;) { const d = r.u8(); if (d === 0x22) break; s += String.fromCharCode(d); } return s; } throw new Error('damaged'); }
  many() { const c = this.r.u8(); return c || 256 + this.r.u16(); }
  near(big: boolean): [number, number] { const r = this.r; this.x += big ? r.i32() : r.i16(); this.y += big ? r.i32() : r.i16(); return [this.x, this.y]; }
  run(n: number, big: boolean) { const o: number[] = []; if (n * (big ? 8 : 4) > this.r.left) throw new RangeError('cut'); for (let i = 0; i < n; i++) o.push(...this.near(big)); return o; }
  num() { const r = this.r; let c = r.u8(), s = ''; while (c <= 32 || c === 0x2c) c = r.u8(); while (c === 0x2d || c === 0x2b || c === 0x2e || (c >= 48 && c <= 57)) { s += String.fromCharCode(c); if (r.end) return +s; c = r.u8(); } r.pos--; if (!s) throw new Error('damaged'); return +s; }
  nums(n: number) { const o: number[] = []; if (n > this.r.left) throw new RangeError('cut'); for (let i = 0; i < n; i++) o.push(this.num()); return o; }
  line(p: Path) { if (this.seen) this.out.sheet.line(p, this.color, this.w, this.cap); } fill(p: Path, even = true) { if (this.seen) this.out.sheet.fill(p, this.color, even, this.dim); }
  poly(p: number[]) { if (this.solid) this.fill(poly(p, true)); else this.line(poly(p)); }
  round(x: number, y: number, a: number, b: number, from: number, to: number, tilt: number) { const k = 2 * Math.PI / 65536; let s = to - from; if (s <= 0) s += 65536; const p = arc(x, y, a, b, tilt * k, from * k, s * k); if (this.solid) { if (s < 65535) p.push(1, x, y, 3); this.fill(p); } else this.line(p); }
  strip(p: number[]) { const o: Path = []; for (let i = 0; i + 5 < p.length; i += 2) { const q = p.slice(i, i + 6), a = (q[2] - q[0]) * (q[5] - q[1]) - (q[4] - q[0]) * (q[3] - q[1]); poly(a < 0 ? [q[0], q[1], q[4], q[5], q[2], q[3]] : q, true, o); } this.fill(o, false); }
  marks(p: number[]) { for (let i = 0; i < p.length; i += 2) this.fill(arc(p[i], p[i + 1], this.mark / 2, this.mark / 2, 0, 0, 2 * Math.PI)); }
  contours(n: number, big: boolean) { const c: number[] = [], o: Path = []; if (n > this.r.left) throw new RangeError('cut'); for (let i = 0; i < n; i++) c.push(this.many()); for (const k of c) poly(this.run(k, big), true, o); this.fill(o); }
  text(s: string, x: number, y: number) { if (!this.seen || !s.trim()) return; const f = this.font, F = face(`${f.name}.ttf`, !!(f.style & 1), !!(f.style & 2)), h = f.h, font = F.font; this.out.sheet.words({ s, m: mul(mul(move(x, y), turn(f.rot)), [h * f.wide, 0, Math.tan(f.lean) * h, h, 0, 0]), font: font ?? undefined, bold: F.bold, italic: F.italic, color: this.color }, em(s, F.mono)); }
  setFont() { const r = this.r, m = r.u16(), f = this.font = { ...this.font }, k = 2 * Math.PI / 65536; if (m & 1) f.name = this.str(); if (m & 2) r.skip(1); if (m & 4) r.skip(1); if (m & 8) r.skip(1); if (m & 16) f.style = r.u8(); if (m & 32) f.h = Math.abs(r.i32()) || f.h; if (m & 64) f.rot = r.u16() * k; if (m & 128) f.wide = r.u16() / 1024 || 1; if (m & 256) r.skip(2); if (m & 512) f.lean = r.u16() * k; if (m & 1024) r.skip(4); }

  async all(): Promise<Whip> {
    const r = this.r; try { while (!r.end) { if (++this.orders > 5e6) break; const o = r.u8(); if (o <= 32 && (o === 32 || o === 9 || o === 10 || o === 13)) continue; if (await this.one(o)) break; } } catch (e) { if (this.out.packed || this.out.sheet.empty || (e instanceof Error && /too big/.test(e.message))) throw e; } return this.out;
  }
  async one(o: number): Promise<boolean> {
    const r = this.r;
    switch (o) {
      case 0x28: return this.word(this.tree()); case 0x7b: return this.binary();
      case 0x02: case 0x62: { const n = this.many(), big = o === 0x62, p: Path = [0, ...this.near(big)]; if (n * 12 > r.left) throw new RangeError('cut'); for (let i = 0; i < n; i++) p.push(2, ...this.near(big), ...this.near(big), ...this.near(big)); this.line(p); return false; }
      case 0x03: { const a = r.bytes(4); this.color = rgb(a[0], a[1], a[2]); return false; } case 0x63: this.color = this.map[r.u8()]; return false; case 0x43: this.color = this.map[this.num() & 255] ?? '#000000'; return false;
      case 0x06: this.setFont(); return false; case 0x46: this.solid = true; return false; case 0x66: this.solid = false; return false; case 0x56: this.seen = true; return false; case 0x76: this.seen = false; return false;
      case 0x07: case 0x67: { const n = this.many(), p: number[] = [], big = o === 0x67; let c = this.color; if (n * 8 > r.left) throw new RangeError('cut'); for (let i = 0; i < n; i++) { p.push(...this.near(big)); const a = r.bytes(4); c = rgb(a[0], a[1], a[2]); if (i > 1) { const was = this.color; this.color = c; this.fill(poly(p.slice(-6), true)); this.color = was; } } return false; }
      case 0x11: case 0x71: { const n = this.many(), p: number[] = [], big = o === 0x71; if (n * 8 > r.left) throw new RangeError('cut'); for (let i = 0; i < n; i++) { p.push(...this.near(big)); const a = r.bytes(4), was = this.color; this.color = rgb(a[0], a[1], a[2]); if (i) this.line(poly(p.slice(-4))); this.color = was; } return false; }
      case 0x0b: case 0x6b: this.contours(this.many(), o === 0x6b); return false;
      case 0x0c: case 0x6c: this.line(poly(this.run(2, o === 0x6c))); return false;
      case 0x10: case 0x70: this.poly(this.run(this.many(), o === 0x70)); return false; case 0x14: case 0x74: this.strip(this.run(this.many(), o === 0x74)); return false; case 0x8d: case 0x6d: this.marks(this.run(this.many(), o === 0x6d)); return false;
      case 0x12: { const [x, y] = this.near(false), q = r.u16(); this.round(x, y, q, q, 0, 65536, 0); return false; } case 0x72: { const [x, y] = this.near(true), q = r.u32(); this.round(x, y, q, q, 0, 65536, 0); return false; } case 0x92: { const [x, y] = this.near(true), q = r.u32(); this.round(x, y, q, q, r.u16(), r.u16(), 0); return false; }
      case 0x65: { const [x, y] = this.near(true), a = r.u32(), b = r.u32(); this.round(x, y, a, b, r.u16(), r.u16(), r.u16()); return false; }
      case 0x0e: case 0x73: { const n = r.u32(); if (o === 0x73) this.mark = n; return false; } case 0x17: this.w = r.u32(); return false; case 0x4f: this.x = r.i32(); this.y = r.i32(); return false; case 0x87: case 0xcc: r.skip(1); return false; case 0xac: this.many(); return false; case 0xce: r.skip(2); return false; case 0x6e: return false;
      case 0x78: { const [x, y] = this.near(true); this.text(this.str(), x, y); return false; } case 0x18: { const [x, y] = this.near(true), s = this.str(); for (let i = 0; i < 2; i++) { const n = this.many() - 1; for (let j = 0; j < n; j++) this.many(); } const q: number[] = []; for (let i = 0; i < 8; i++) q.push(r.i32()); const n = this.many() - 1; for (let j = 0; j < n; j++) this.many(); const l = Math.hypot(q[2], q[3]), h = Math.hypot(q[4], q[5]);
        // The box around the words says best how they lie: its first side runs along the line, its second up.
        if (l > 0 && h > 0 && this.seen && s.trim()) { const F = face(`${this.font.name}.ttf`, !!(this.font.style & 1), !!(this.font.style & 2)); this.out.sheet.words({ s, m: [q[2] / l * h, q[3] / l * h, q[4], q[5], x, y], font: F.font ?? undefined, bold: F.bold, italic: F.italic, length: l / h, color: this.color }, l / h); } else this.text(s, x, y); this.x += q[0] + q[2] + q[4] + q[6]; this.y += q[1] + q[3] + q[5] + q[7]; return false; }
      case 0x4c: this.line(poly(this.nums(4))); return false; case 0x50: this.poly(this.nums(this.num() * 2)); return false; case 0x54: this.strip(this.nums(this.num() * 2)); return false; case 0x4d: this.marks(this.nums(this.num() * 2)); return false; case 0x53: this.mark = this.num(); return false; case 0x47: this.num(); return false;
      case 0x42: { const n = this.num(), p: Path = [0, ...this.nums(2)]; for (let i = 0; i < n; i++) p.push(2, ...this.nums(6)); this.line(p); return false; }
      case 0x52: { const [x, y, q] = this.nums(3), [a, b] = this.nums(2); this.round(x, y, q, q, a, b, 0); return false; } case 0x45: { const [x, y, a, b, s, e, t] = this.nums(7); this.round(x, y, a, b, s, e, t); return false; }
      case 0x4b: { const n = this.num(), c = this.nums(n), p: Path = []; for (const k of c) poly(this.nums(k * 2), true, p); this.fill(p); return false; } case 0x4e: this.num(); return false;
    } throw new Error(`order ${o}`);
  }
  word(t: Tree): boolean {
    const k = String(t[0] ?? ''), a = t.slice(1), n = () => a.filter((x): x is string => typeof x === 'string').join(' ').split(/[\s,]+/).map(Number), s = () => a.filter(x => typeof x === 'string').join(' ');
    switch (k) {
      case 'EndOfDWF': return true; case 'DrawingInfo': for (const x of a) if (Array.isArray(x)) this.word(x); return false;
      case 'Color': { const v = n(); this.color = v.length > 2 ? rgb(v[0], v[1], v[2]) : this.map[v[0]] ?? this.color; return false; } case 'Background': { const v = n(); if (v.length > 2) { if (v[3] !== 0) this.out.paper = rgb(v[0], v[1], v[2]); } else if (this.map[v[0]]) this.out.paper = v[0] === 0 ? '#000000' : this.map[v[0]]; return false; }
      case 'ColorMap': { const v = n(); for (let i = 0; i < Math.min(256, v[0]); i++) if (Number.isFinite(v[i * 4 + 3])) this.map[i] = rgb(v[i * 4 + 1], v[i * 4 + 2], v[i * 4 + 3]); return false; }
      case 'LineWeight': this.w = Math.max(0, n()[0] || 0); return false; case 'LineCap': case 'LineStartCap': case 'LineEndCap': this.cap = /round/i.test(s()) ? 1 : 0; return false; case 'LineStyle': for (const x of a) if (Array.isArray(x)) this.word(x); return false;
      case 'View': { const v = n(); if (v.length >= 4 && v.slice(0, 4).every(Number.isFinite)) this.out.view = [v[0], v[1], v[2], v[3]]; return false; } case 'Layer': { const v = a[1]; if (typeof v === 'string') this.out.layers.add(v); return false; }
      case 'Title': this.out.title = s(); return false; case 'Creator': this.out.maker = s(); return false; case 'SourceFilename': this.out.source = s(); return false; case 'FillPattern': this.dim = !a[0] || /solid/i.test(String(a[0])) ? 1 : .4; return false;
      case 'ContourSet': { const v = n(), c = v.slice(1, 1 + v[0]), p: Path = []; let i = 1 + v[0]; for (const q of c) { poly(v.slice(i, i + q * 2), true, p); i += q * 2; } this.fill(p); return false; }
      case 'Bezier': { const v = n(), p: Path = [0, v[1], v[2]]; for (let i = 3; i + 5 < v.length; i += 6) p.push(2, ...v.slice(i, i + 6)); this.line(p); return false; } case 'Circle': { const v = n(); if (v.length > 2) this.round(v[0], v[1], v[2], v[2], v[3] ?? 0, v[4] ?? 65536, 0); return false; }
      case 'Font': { const f = this.font = { ...this.font }; for (const x of a) if (Array.isArray(x)) { const v = String(x[1] ?? ''); if (x[0] === 'Name') f.name = v; else if (x[0] === 'Height') f.h = +v || f.h; else if (x[0] === 'Rotation') f.rot = +v * 2 * Math.PI / 65536; else if (x[0] === 'WidthScale') f.wide = +v / 1024 || 1; else if (x[0] === 'Oblique') f.lean = +v * 2 * Math.PI / 65536; else if (x[0] === 'Style') f.style = (/bold/i.test(x.join(' ')) ? 1 : 0) | (/ital/i.test(x.join(' ')) ? 2 : 0); } return false; }
      case 'Text': { const v = String(a[0]).split(',').map(Number), w = a.slice(1).find(x => typeof x === 'string'); if (v.length === 2 && w) this.text(String(w), v[0], v[1]); return false; }
    } return false;
  }
  async binary(): Promise<boolean> {
    const r = this.r, at = r.pos, n = r.u32(), op = r.u16();
    if (op === 0x10 || op === 0x11) { const rest = this.b.subarray(r.pos); let raw: Bytes | null = null; if (op === 0x11 && !(rest[1] & 0x20)) try { raw = await inflate(rest, 'deflate', 3e8); } catch { /* below */ } if (!raw?.length) { this.out.packed = true; throw new Error('This drawing is packed in a way that cannot be opened yet.'); } this.b = raw; this.r = new Reader(raw); return false; }
    if (!n || at + 4 + n > this.b.length + 1) throw new RangeError('cut'); const end = at + 4 + n;
    if (op === 1) { const c = r.u8() || 256; for (let i = 0; i < c && r.pos + 4 <= end; i++) { const a = r.bytes(4); this.map[i] = rgb(a[0], a[1], a[2]); } }
    else if (op >= 2 && op <= 0x0f) { const w = r.u16(), h = r.u16(), x1 = r.i32(), y1 = r.i32(), x2 = r.i32(), y2 = r.i32(); r.skip(4); const pic = this.image(op, w, h, end); if (pic && this.seen) this.out.sheet.image(pic, [x2 - x1, 0, 0, y2 - y1, x1, y1]); }
    r.seek(end); return false;
  }
  image(op: number, w: number, h: number, end: number): string | null {
    const r = this.r, pal: Uint8Array[] = [], body = this.b.subarray(r.pos, end); for (let i = 0; i < Math.min(body.length - 8, 1100); i++) if ((body[i] === 0x89 && body[i + 1] === 0x50 && body[i + 2] === 0x4e) || (body[i] === 0xff && body[i + 1] === 0xd8 && body[i + 2] === 0xff)) return href(body.subarray(i, body.length - 1)); if (!(w * h > 0) || w * h > 6e7) return null;
    if (op === 2 || op === 5) { const c = r.u8() || 256; for (let i = 0; i < c; i++) pal.push(r.bytes(4)); } const len = r.u32(), d = r.bytes(Math.min(len, end - r.pos)), o = new Uint8Array(w * h * 4).fill(255), line = (w + 7) >> 3;
    if (op === 2) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = pal[d[y * line + (x >> 3)] >> (7 - (x & 7)) & 1]; if (p) o.set(p, (y * w + x) * 4); } } else if (op === 4 || op === 5) { for (let i = 0; i < w * h; i++) { const p = op === 5 ? pal[d[i]] : undefined; if (p) o.set(p, i * 4); else if (op === 4) { const c = parseInt(this.map[d[i]].slice(1), 16); o[i * 4] = c >> 16; o[i * 4 + 1] = c >> 8 & 255; o[i * 4 + 2] = c & 255; } } }
    else if (op === 6) { for (let i = 0; i < w * h; i++) { o[i * 4] = d[i * 3]; o[i * 4 + 1] = d[i * 3 + 1]; o[i * 4 + 2] = d[i * 3 + 2]; } } else if (op === 7) o.set(d.subarray(0, o.length)); else return null; return bmp(w, h, o);
  }
}
const names = (s: string | undefined) => s?.trim() || undefined;

/** Reads one stream; colours are inverted by nobody: a sheet is white unless it says otherwise. */
async function sheet(b: Bytes, name?: string, box?: (w: Whip) => { box: [number, number, number, number]; paper: string } | null): Promise<{ page: Drawn; w: Whip }> {
  const w = await new Whip2d(b).all(); if (w.sheet.empty) throw new Error('This drawing is empty.'); const p = box?.(w), paper = p?.paper ?? w.paper ?? PAPER, v = w.view, s = w.sheet.box, fits = v && v[2] > v[0] && v[3] > v[1] && s.x > v[0] - (v[2] - v[0]) && s.r < v[2] + (v[2] - v[0]);
  return { w, page: w.sheet.page({ name: name ?? w.title, paper, under: paper, box: p?.box ?? (fits ? v : undefined), margin: p ? 0 : .02 }) };
}
export async function dwf(b: Bytes): Promise<Opened> {
  let zipped = false; for (let i = 0; i < 64 && !zipped; i++) zipped = b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 3 && b[i + 3] === 4; if (!zipped) { const { page, w } = await sheet(b); delete (page as Partial<Drawn>).name; return { view: canvas([page]), facts: facts(w, 1) }; }
  let z: Zip; try { z = new Zip(b.subarray(12)); if (!z.entries.size) throw 0; await z.read(z.list()[0].path); } catch { z = new Zip(b); }
  const pages: Drawn[] = [], order: { n: number; page: Drawn }[] = []; let first: Whip | undefined, preview: string | null = null, solid = false;
  for (const e of z.list().filter(e => /descriptor\.xml$/i.test(e.path)).slice(0, 500)) {
    const x = Xml.parse(await z.text(e.path)), root = x.nodes.find(n => n.is('Page') || n.is('Section') || n.is('Space')) ?? x, paper = x.find('Paper'), n = +(root.attr.plotOrder ?? 0) || order.length, name = root.attr.title || root.attr.name || undefined, dir = e.path.replace(/[^/]*$/, ''); let got: Drawn | null = null;
    const find = (h: string) => { h = h.replace(/\\/g, '/'); return z.has(h) ? h : z.list().find(q => q.path.toLowerCase() === h.toLowerCase())?.path ?? (z.has(dir + h) ? dir + h : ''); };
    for (const g of x.all('GraphicResource').concat(x.all('Resource'))) { if (!/x-w2d/.test(g.attr.mime ?? '') || /markup/i.test(g.attr.role ?? '') || got) continue; const p = find(g.attr.href ?? ''); if (!p) continue; const m = (g.attr.transform ?? '').split(/\s+/).map(Number);
      const r = await sheet(await z.read(p), name, () => { const W = +(paper?.attr.width ?? 0), H = +(paper?.attr.height ?? 0), c = (paper?.attr.color ?? '255 255 255').split(/\s+/).map(Number); if (!(W > 0) || !(H > 0) || !(m[0] > 0) || !(m[5] > 0) || m[1] || m[4]) return null; return { box: [-m[12] / m[0], -m[13] / m[5], (W - m[12]) / m[0], (H - m[13]) / m[5]], paper: rgb(c[0], c[1], c[2]) }; }); first ??= r.w; got = r.page; }
    if (got) order.push({ n, page: got }); else { solid ||= x.all('GraphicResource').concat(x.all('Resource')).some(g => /w3d/.test(g.attr.mime ?? g.attr.href ?? '')); const t = x.all('ImageResource').concat(x.all('Resource')).filter(g => /thumbnail|preview/i.test(g.attr.role ?? '')); for (const g of t) { const p = find(g.attr.href ?? ''); if (p) preview ??= p; } }
  }
  if (!order.length) for (const e of z.list()) if (/\.w2d$/i.test(e.path)) try { const r = await sheet(await z.read(e.path)); first ??= r.w; order.push({ n: order.length, page: r.page }); } catch { /* the next */ }
  order.sort((a, b) => a.n - b.n); order.forEach((o, i) => { o.page.name ||= `Sheet ${i + 1}`; pages.push(o.page); }); const twice = new Map<string, number>(); for (const p of pages) { const k = twice.get(p.name!) ?? 0; twice.set(p.name!, k + 1); if (k) p.name = `${p.name} ${k + 1}`; }
  if (pages.length) return { view: canvas(pages), facts: facts(first!, pages.length) };
  if (preview) { const d = await z.read(preview); return { view: { kind: 'image', w: 0, h: 0, blob: { type: d[0] === 0xff ? 'image/jpeg' : 'image/png', data: d } }, facts: { Shown: 'the picture saved with the model' } }; } throw new Error(solid ? 'This file holds a 3D model that cannot be shown yet.' : 'This drawing is empty.');
}
const facts = (w: Whip, n: number) => ({ Drawing: names(w.source?.split(/[\\/]/).pop()), 'Made with': names(w.maker), Sheets: n > 1 ? n : undefined, Layers: w.layers.size > 1 ? w.layers.size : undefined });
/** Sheets are drawn in units of a millionth of a pixel, too fine for a browser to scale down: every length is made shorter and the scale larger. */
async function coarse(b: Bytes): Promise<Bytes> {
  // Some writers embed fonts with nothing in them; those words are lettered with strokes instead.
  const z = new Zip(b), blank = new Set<string>(); for (const e of z.list()) if (/\.ttf$/i.test(e.path) && e.size < 4e6) { const f = await z.read(e.path), r = new Reader(f, false); if (f.length > 300) for (let i = 0, n = r.seek(4).u16(); i < n && i < 40; i++) if (r.seek(12 + 16 * i).str(4) === 'glyf' && r.skip(8).u32() < 600) blank.add(e.path.split('/').pop()!.toLowerCase()); }
  const ink = (t: string) => t.replace(/<Glyphs\b[^>]*?FontUri="([^"]*)"[^>]*?\/>/g, (all, uri: string) => {
    if (!blank.has(uri.split('/').pop()!.toLowerCase())) return all; const g = Xml.parse(all).nodes[0].attr, h = +g.FontRenderingEmSize * CAP, line = g.UnicodeString ?? ''; let x = +g.OriginX, d = ''; const y = +g.OriginY; if (!(h > 0) || !line.trim() || /^\{/.test(g.Fill ?? '')) return '';
    const k = Math.min(1, em(line) / CAP / (width(line, { font: null }) || 1)); for (const c of line) { const l = glyph(c); for (const r of l?.runs ?? []) for (let i = 0; i < r.length; i += 2) d += `${i ? 'L' : 'M'}${(x + r[i] * h * k).toFixed(3)},${(y - r[i + 1] * h).toFixed(3)}`; x += (l?.w ?? em(c) / CAP) * h * k; }
    return d ? `<Path Data="${d}" Stroke="${g.Fill ?? '#000000'}" StrokeThickness="${(h * .09).toFixed(3)}" StrokeStartLineCap="Round" StrokeLineJoin="Round"${g.RenderTransform ? ` RenderTransform="${g.RenderTransform}"` : ''}${g.Clip ? ` Clip="${g.Clip}"` : ''}/>` : '';
  });
  const done = new Map<string, Uint8Array>(), re = /<Canvas\b[^>]*?\sRenderTransform="([^"]*)"/;
  for (const e of z.list()) if (/\.fpage$/i.test(e.path) && e.size < 9e7) {
    const s = await z.text(e.path), m = re.exec(s); if (!m) continue; const v = m[1].split(/[\s,]+/).map(Number), top = Math.max(...v.slice(0, 4).map(Math.abs)); if (v.length < 6 || !(top > 0 && top < .01)) continue;
    const tag = /<Canvas(?=[\s>/])[^>]*?(\/?)>|<\/Canvas\s*>/g; tag.lastIndex = m.index; let deep = 0, end = 0; for (let t; (t = tag.exec(s));) { if (t[0][1] === '/') deep--; else if (!t[1]) deep++; if (deep <= 0) { end = tag.lastIndex; break; } } if (!end) continue;
    const k = 10 ** Math.round(Math.log10(.1 / top)), cut = (x: string) => String(+(+x / k).toFixed(3)), num = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi, shift = (t: string) => { const q = t.split(/[\s,]+/); return q.length < 6 ? t : [...q.slice(0, 4), cut(q[4]), cut(q[5])].join(); };
    const path = (t: string) => t.replace(/([a-z])([^a-z]*(?:e[-+]?\d[^a-z]*)*)/gi, (all, c: string, r: string) => /f/i.test(c) ? all : c + (/a/i.test(c) ? r.replace(/([-+.\de]+)[\s,]+([-+.\de]+)([\s,]+[-+.\de]+[\s,]+[01][\s,]+[01][\s,]+)([-+.\de]+)[\s,]+([-+.\de]+)/gi, (_, x, y, mid, u, w) => `${cut(x)},${cut(y)}${mid}${cut(u)},${cut(w)}`) : r.replace(num, x => cut(x) + ' ')));
    const body = s.slice(m.index + m[0].length, end).replace(/\s(Data|Clip|Figures|StrokeThickness|OriginX|OriginY|FontRenderingEmSize|RenderTransform|Matrix|Transform|Viewport|StartPoint|EndPoint|Center|GradientOrigin|RadiusX|RadiusY|Points?|Size)="([^"{]*)"/g, (_, key: string, t: string) => ` ${key}="${/^(Data|Clip|Figures)$/.test(key) ? path(t) : /Transform|Matrix/.test(key) ? shift(t) : t.replace(num, cut)}"`);
    done.set(e.path, new TextEncoder().encode(s.slice(0, m.index) + m[0].replace(m[1], [...v.slice(0, 4).map(x => x * k), v[4], v[5]].join()) + ink(body) + s.slice(end)));
  }
  if (!done.size) return b; const parts: Uint8Array[] = [b], index: Uint8Array[] = []; let at = b.length, n = 0;
  for (const e of z.list()) {
    const name = new TextEncoder().encode(e.path), own = done.get(e.path), h = new DataView(new ArrayBuffer(46)), size = own?.length ?? e.size; h.setUint32(0, 0x02014b50, true); h.setUint16(8, 0x800, true); h.setUint16(10, own ? 0 : e.method, true);
    h.setUint32(20, own?.length ?? e.packed, true); h.setUint32(24, size, true); h.setUint16(28, name.length, true); h.setUint32(42, own ? at : e.at, true); index.push(new Uint8Array(h.buffer), name); n++;
    if (own) { const l = new Uint8Array(30); l.set([0x50, 0x4b, 3, 4]); parts.push(l, own); at += 30 + own.length; }
  }
  const dir = concat(index), end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, n, true); end.setUint16(10, n, true); end.setUint32(12, dir.length, true); end.setUint32(16, at, true);
  return concat([...parts, dir, new Uint8Array(end.buffer)]);
}

export async function dwfx(b: Bytes): Promise<Opened> {
  const xps = await import('../pdf/xps.ts'); let o: Opened | null = null; try { o = await xps.openXps(await coarse(b)); } catch { /* a model has no pages */ }
  if (o?.page && o.view.kind === 'pages' && 'count' in o.view) {
    // The first page of most of these files only tells other programs what they cannot show.
    const ask = o.page.bind(o), one = await ask(0), from = /designreview|Additional Content/i.test((one.svg ?? '') + (one.html ?? '')) ? 1 : 0, n = o.view.count - from;
    if (n > 0) {
      const z = new Zip(b), first = from ? await ask(1) : one, sheets: { name: string; w: number; h: number }[] = [], book = z.list().find(e => /\.fdoc$/i.test(e.path)); if (book) try { for (const p of Xml.parse(await z.text(book.path)).all('PageContent').slice(from)) {
        const at = (p.attr.Source ?? '').replace(/^\//, ''), head = z.has(at) ? /<FixedPage\b[^>]*>/.exec((await z.text(at)).slice(0, 4000))?.[0] ?? '' : '', about = at.replace(/[^/]*$/, 'descriptor.xml'), name = z.has(about) ? /\sname="([^"]*)"/.exec(await z.text(about))?.[1] ?? '' : '';
        sheets.push({ name: Xml.parse(`<a b="${name}"/>`).nodes[0]?.attr.b ?? '', w: parseFloat(/\sWidth="([\d.]+)/.exec(head)?.[1] ?? '0'), h: parseFloat(/\sHeight="([\d.]+)/.exec(head)?.[1] ?? '0') }); } } catch { /* numbers will do */ }
      const boards = Array.from({ length: n }, (_, i) => { const s = sheets[i], name = s?.name.replace(/^Sheet: +/, '') || `Sheet ${i + 1}`; return { x: 0, y: 0, w: s?.w || first.w, h: s?.h || first.h, name, ...(n > 1 ? { page: name } : {}), ...(i ? {} : { svg: first.svg }) }; });
      return { view: { kind: 'boards', background: DARK, boards }, facts: { ...o.facts, Pages: undefined, Sheets: n > 1 ? n : undefined }, page: i => i ? ask(i + from) : first };
    }
  }
  const z = new Zip(b); for (const e of z.list().filter(e => /descriptor\.xml$/i.test(e.path))) { const t = Xml.parse(await z.text(e.path)).all('ImageResource').find(g => /thumbnail|preview/i.test(g.attr.role ?? '')), p = t && z.list().find(q => q.path.toLowerCase().endsWith((t.attr.href ?? '?').replace(/\\/g, '/').split('/').pop()!.toLowerCase())); if (p) { const d = await z.read(p.path); return { view: { kind: 'image', w: 0, h: 0, blob: { type: d[0] === 0xff ? 'image/jpeg' : 'image/png', data: d } }, facts: { Shown: 'the picture saved with the 3D model' } }; } }
  throw new Error(z.list().some(e => /\.w3d$/i.test(e.path)) ? 'This file holds a 3D model that cannot be shown yet.' : 'This file is damaged.');
}
