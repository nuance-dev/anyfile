// The second drawing language that hides in the comments of an enhanced metafile.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
import { at, hex, ID, mul, Path, Pen, size, turn, type M, type Pix, type Stop, type Style } from './pen.ts';

type Paint = { color?: string; o?: number; ref?: string; tile?: Pix; tm?: M; hatch?: [number, string, string | null] };
type Cap = { kind: number; path?: Path0; w?: number; h?: number; inset?: number; scale?: number; filled?: boolean };
type Path0 = { pts: number[]; types: number[] };
type Thing = { t: 'brush'; make: (m: M) => Paint } | { t: 'pen'; w: number; unit: number; s: Style; brush: (m: M) => Paint; dash?: number[]; from?: Cap; to?: Cap } | ({ t: 'path' } & Path0) | { t: 'region'; root: Node } | { t: 'image'; pix: Pix } | { t: 'font'; em: number; unit: number; style: number; name: string } | { t: 'format'; flags: number; h: number; v: number } | { t: 'cap'; cap: Cap } | { t: 'none' };
type Node = { op: number; a?: Node; b?: Node; rect?: number[]; path?: Path0 };
interface State { world: M; unit: number; scale: number; clip: string }
const argb = (v: number): [string, number] => [hex(v >> 16 & 255, v >> 8 & 255, v & 255), (v >>> 24) / 255];
const HATCH: Record<number, number[]> = { 0: [0], 1: [90], 2: [135], 3: [45], 4: [0, 90], 5: [45, 135] };

export class Plus {
  on = false; dual = false; dc = false; private s: State = { world: ID, unit: 2, scale: 1, clip: '' }; private kept = new Map<number, State>(); private obj: (Thing | undefined)[] = []; private part: { id: number; type: number; b: Bytes[]; want: number; n: number } | null = null; private todo: Promise<void>[] = []; private dpi = 96;
  readonly pen: Pen; readonly base: M; readonly play: (b: Bytes) => Promise<Page>; hair = .25; depth: number;
  constructor(pen: Pen, base: M, play: (b: Bytes) => Promise<Page>, depth: number) { this.pen = pen; this.base = base; this.play = play; this.depth = depth; }
  private ppu(u: number) { return [1, 1, 1, this.dpi / 72, this.dpi, this.dpi / 300, this.dpi / 25.4][u] ?? 1; }
  get m(): M { const k = this.ppu(this.s.unit) * this.s.scale; return mul(mul(this.base, [k, 0, 0, k, 0, 0]), this.s.world); }
  settle() { return Promise.all(this.todo); }

  run(b: Bytes) {
    const r = new Reader(b); this.dc = false;
    while (r.left >= 12) { const p = r.pos, type = r.u16(), flags = r.u16(), n = r.u32(), dn = r.u32(); if (n < 12) break; const q = b.subarray(p + 12, Math.min(b.length, p + 12 + Math.min(dn, n - 12))); try { this.one(type, flags, new Reader(q), q); } catch (e) { if (/too large/.test(String(e))) throw e; } r.seek(p + n); if (r.pos > b.length) break; }
  }
  private pts(r: Reader, n: number, flags: number) {
    const o: number[] = []; if (n > 5e6 || n * 2 > r.left) throw new Error('points'); if (flags & 0x800) { let x = 0, y = 0; const v = () => { const a = r.u8(); if (a & 128) { const w = (a & 127) << 8 | r.u8(); return w & 0x4000 ? w - 0x8000 : w; } return a & 64 ? a - 128 : a; }; for (let i = 0; i < n; i++) o.push(x += v(), y += v()); } else for (let i = 0; i < n * 2; i++) o.push(flags & 0x4000 ? r.i16() : r.f32()); return o;
  }
  private rect(r: Reader, flags: number) { return flags & 0x4000 ? [r.i16(), r.i16(), r.i16(), r.i16()] : [r.f32(), r.f32(), r.f32(), r.f32()]; }
  private mat(r: Reader): M { return [r.f32(), r.f32(), r.f32(), r.f32(), r.f32(), r.f32()]; }
  private trace(p: Path0, m: M) { const o = this.pen.path(m), a = p.pts, t = p.types; for (let i = 0; i < t.length; i++) { const k = t[i] & 15; if (k === 0) o.to(a[i * 2], a[i * 2 + 1]); else if (k === 3 && i + 2 < t.length) { o.curve(a[i * 2], a[i * 2 + 1], a[i * 2 + 2], a[i * 2 + 3], a[i * 2 + 4], a[i * 2 + 5]); i += 2; } else o.line(a[i * 2], a[i * 2 + 1]); if (t[i] & 128) o.close(); } return o; }
  private curve(p: number[], k: number, closed: boolean, from = 0, segs = 1e9) { const n = p.length / 2, o = this.pen.path(this.m), g = (i: number) => closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i)), P = (i: number): [number, number] => [p[g(i) * 2], p[g(i) * 2 + 1]], end = Math.min(closed ? n : n - 1, from + segs); o.to(...P(from)); for (let i = from; i < end; i++) { const a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2), t = k / 3; o.curve(b[0] + (c[0] - a[0]) * t, b[1] + (c[1] - a[1]) * t, c[0] - (d[0] - b[0]) * t, c[1] - (d[1] - b[1]) * t, c[0], c[1]); } return closed ? o.close() : o; }

  private brush(flags: number, v: number): Paint { if (flags & 0x8000) { const [color, o] = argb(v); return { color, o }; } const b = this.obj[v & 255]; return b?.t === 'brush' ? b.make(this.m) : {}; }
  private fill(p: Path, b: Paint, rule: Style['rule'] = 'evenodd') { const pen = this.pen; pen.clip = this.s.clip; if (b.color) pen.draw(p, { fill: b.color, fo: b.o, rule }); else if (b.ref) pen.draw(p, { fill: b.ref, rule }); else if (b.tile) pen.draw(p, { fill: pen.tile(b.tile, b.tile.w, b.tile.h, b.tm), rule }); else if (b.hatch) pen.draw(p, { fill: pen.hatch(b.hatch[1], HATCH[b.hatch[0]] ?? [b.hatch[0] % 2 ? 45 : 135], 6, .75, b.hatch[2]), rule }); }
  private line(p: Path, i: number, ends?: number[]) {
    const o = this.obj[i & 255]; if (o?.t !== 'pen') return; const k = o.unit === 0 ? size(this.m) : size(this.base) * this.ppu(o.unit), w = Math.max(this.hair, o.w * k), b = o.brush(this.m), stroke = b.color ?? b.ref ?? b.hatch?.[1]; if (!stroke) return; this.pen.clip = this.s.clip;
    this.pen.draw(p, { ...o.s, stroke, so: b.o, w, dash: o.dash?.map(v => v * w) }); if (!ends || ends.length < 4) return; const n = ends.length, go = (c: Cap | undefined, x: number, y: number, fx: number, fy: number) => { if (c) this.cap(c, at(this.m, x, y), at(this.m, fx, fy), w, stroke, b.o); };
    go(o.from, ends[0], ends[1], ends[2], ends[3]); go(o.to, ends[n - 2], ends[n - 1], ends[n - 4], ends[n - 3]);
  }
  private cap(c: Cap, p: [number, number], q: [number, number], w: number, color: string, o = 1) {
    const a = Math.atan2(p[1] - q[1], p[0] - q[0]), m = mul([1, 0, 0, 1, p[0], p[1]], mul(turn(a), [w, 0, 0, w, 0, 0])), d = this.pen.path(m), put = () => this.pen.draw(d, { fill: color, fo: o });
    if (c.kind === 0x11) { d.m = mul([1, 0, 0, 1, p[0], p[1]], [w, 0, 0, w, 0, 0]); d.rect(-.7, -.7, 1.4, 1.4); put(); } else if (c.kind === 0x12) { d.ellipse(0, 0, 1); put(); } else if (c.kind === 0x13) { d.poly([-1, 0, 0, -1, 1, 0, 0, 1], true); put(); } else if (c.kind === 0x14) { d.poly([0, 0, -1.73, -1, -1.73, 1], true); put(); }
    else if (c.kind === 0x100) { const h = c.h ?? 2, v = (c.w ?? 2) / 2, k = c.scale ?? 1; d.to(0, 0).line(-h * k, -v * k); if (c.filled) { d.line(-(h - (c.inset ?? 0)) * k, 0).line(-h * k, v * k).close(); put(); } else { d.to(0, 0).line(-h * k, v * k); this.pen.draw(d, { stroke: color, so: o, w }); } }
    else if (c.path) { const k = c.scale ?? 1, e = this.trace(c.path, mul(m, [0, k, -k, 0, 0, 0] as M)); this.pen.draw(e, c.filled ? { fill: color, fo: o } : { stroke: color, so: o, w: w * k }); }
  }
  private ends(p: Path0) { const n = p.types.length; return n && !(p.types[n - 1] & 128) && p.types.slice(1).every(t => t & 15) ? p.pts : undefined; }

  private one(type: number, flags: number, r: Reader, raw: Bytes) {
    const s = this.s, id = flags & 255, pen = this.pen;
    if (this.part && type !== 0x4008) this.part = null;
    switch (type) {
      case 0x4001: this.on = true; this.dual = !!(flags & 1); r.skip(8); this.dpi = r.u32() || 96; break; case 0x4004: this.dc = true; break;
      case 0x4008: { const t = flags >> 8 & 127; if (flags & 0x8000) { const want = r.u32(), b = raw.subarray(4); if (!this.part || this.part.id !== id || this.part.type !== t) this.part = { id, type: t, b: [], want, n: 0 }; this.part.b.push(b); this.part.n += b.length; if (this.part.n >= want) { const all = new Uint8Array(this.part.n); let q = 0; for (const x of this.part.b) { all.set(x, q); q += x.length; } this.part = null; this.obj[id] = this.thing(t, all, id); } } else { if (this.part) { const all = new Uint8Array(this.part.n + raw.length); let q = 0; for (const x of [...this.part.b, raw]) { all.set(x, q); q += x.length; } this.part = null; this.obj[id] = this.thing(t, all, id); } else this.obj[id] = this.thing(t, raw, id); } break; }
      case 0x4009: { const [c, o] = argb(r.u32()); if (o) { pen.clip = s.clip; const p = pen.path(); p.d = 'M-1e5-1e5H1e5V1e5H-1e5Z'; p.empty = false; pen.draw(p, { fill: c, fo: o }, false); } break; }
      case 0x400a: { const b = this.brush(flags, r.u32()), n = r.u32(), p = pen.path(this.m); for (let i = 0; i < n && r.left >= 8; i++) { const [x, y, w, h] = this.rect(r, flags); p.rect(x, y, w, h); } this.fill(p, b, 'nonzero'); break; }
      case 0x400b: { const n = r.u32(), p = pen.path(this.m); for (let i = 0; i < n && r.left >= 8; i++) { const [x, y, w, h] = this.rect(r, flags); p.rect(x, y, w, h); } this.line(p, id); break; }
      case 0x400c: { const b = this.brush(flags, r.u32()), n = r.u32(); this.fill(pen.path(this.m).poly(this.pts(r, n, flags), true), b, flags & 0x2000 ? 'nonzero' : 'evenodd'); break; }
      case 0x400d: { const n = r.u32(), a = this.pts(r, n, flags); this.line(pen.path(this.m).poly(a, !!(flags & 0x2000)), id, flags & 0x2000 ? undefined : a); break; }
      case 0x400e: { const b = this.brush(flags, r.u32()), [x, y, w, h] = this.rect(r, flags); this.fill(pen.path(this.m).ellipse(x + w / 2, y + h / 2, w / 2, h / 2), b); break; } case 0x400f: { const [x, y, w, h] = this.rect(r, flags); this.line(pen.path(this.m).ellipse(x + w / 2, y + h / 2, w / 2, h / 2), id); break; }
      case 0x4010: case 0x4011: case 0x4012: {
        const b = type === 0x4010 ? this.brush(flags, r.u32()) : {}, R = Math.PI / 180, a = r.f32() * R, w0 = r.f32() * R, [x, y, w, h] = this.rect(r, flags), rx = w / 2, ry = h / 2, ex = (t: number) => { const u = Math.atan2(Math.sin(t) * rx, Math.cos(t) * ry); return u + Math.round((t - u) / (2 * Math.PI)) * 2 * Math.PI; }, s0 = ex(a), p = pen.path(this.m).arc(x + rx, y + ry, rx, ry, s0, Math.abs(w0) >= 2 * Math.PI ? w0 : ex(a + w0) - s0);
        if (type !== 0x4012) p.line(x + rx, y + ry).close(); if (type === 0x4010) this.fill(p, b); else this.line(p, id); break;
      }
      case 0x4013: { const b = this.brush(flags, r.u32()), g = this.obj[id]; if (g?.t === 'region') { const was = s.clip; s.clip = this.clipOf(g.root, s.clip); const p = pen.path(); p.d = 'M-1e5-1e5H1e5V1e5H-1e5Z'; p.empty = false; if (b.color) { pen.clip = s.clip; pen.draw(p, { fill: b.color, fo: b.o }, false); } else this.fill(p, b); s.clip = was; } break; }
      case 0x4014: { const b = this.brush(flags, r.u32()), p = this.obj[id]; if (p?.t === 'path') this.fill(this.trace(p, this.m), b); break; }
      case 0x4015: { const p = this.obj[id]; if (p?.t === 'path') this.line(this.trace(p, this.m), r.u32(), this.ends(p)); break; }
      case 0x4016: { const b = this.brush(flags, r.u32()), k = r.f32(), n = r.u32(); this.fill(this.curve(this.pts(r, n, flags), k, true), b, flags & 0x2000 ? 'nonzero' : 'evenodd'); break; } case 0x4017: { const k = r.f32(), n = r.u32(); this.line(this.curve(this.pts(r, n, flags), k, true), id); break; }
      case 0x4018: { const k = r.f32(), a = r.u32(), g = r.u32(), n = r.u32(), q = this.pts(r, n, flags); this.line(this.curve(q, k, false, a, g), id, q); break; }
      case 0x4019: { const n = r.u32(), a = this.pts(r, n, flags), p = pen.path(this.m).to(a[0], a[1]); for (let i = 2; i + 5 < a.length; i += 6) p.curve(a[i], a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5]); this.line(p, id, a); break; }
      case 0x401a: case 0x401b: { const g = this.obj[id]; r.skip(8); const src = [r.f32(), r.f32(), r.f32(), r.f32()]; if (g?.t !== 'image') break; let q: M; if (type === 0x401a) { const [x, y, w, h] = this.rect(r, flags); q = [w, 0, 0, h, x, y]; } else { const n = r.u32(), a = this.pts(r, n, flags); q = [a[2] - a[0], a[3] - a[1], a[4] - a[0], a[5] - a[1], a[0], a[1]]; }
        const P = g.pix, m = this.m, clip = s.clip; pen.clip = clip; const W = P.w || src[2], H = P.h || src[3]; if (src[2] > 0 && src[3] > 0 && W && H && (Math.abs(src[2] - W) > 1.5 || Math.abs(src[3] - H) > 1.5 || Math.abs(src[0]) > 1 || Math.abs(src[1]) > 1) && P.w) { const box = pen.path(mul(m, q)).rect(0, 0, 1, 1); pen.clip = pen.cut(box, 'nonzero', clip); q = mul(q, [W / src[2], 0, 0, H / src[3], -src[0] / src[2], -src[1] / src[3]]); }
        if (!P.w) { P.w = Math.max(1, src[2]); P.h = Math.max(1, src[3]); } pen.image(P, mul(m, q)); pen.clip = clip; break; }
      case 0x401c: { const b = this.brush(flags, r.u32()), fm = this.obj[r.u32() & 255], n = r.u32(), [x, y, w, h] = [r.f32(), r.f32(), r.f32(), r.f32()], t = new TextDecoder('utf-16le').decode(r.bytes(Math.min(r.left, n * 2))), f = this.obj[id]; if (f?.t !== 'font') break; const em = this.em(f), g = fm?.t === 'format' ? fm : { flags: 0, h: 0, v: 0 }, col = b.color ?? '#000000';
        const lines: string[] = []; for (const l of t.replace(/\r\n?/g, '\n').split('\n')) { if (!(w > 0) || g.flags & 0x1000 || l.length * em * .48 < w * 1.1) { lines.push(l); continue; } let c = ''; for (const p of l.split(/(?<= )/)) { if (c && (c + p.trimEnd()).length * em * .48 > w) { lines.push(c.trimEnd()); c = ''; } c += p; } lines.push(c); }
        const lh = em * 1.17, tall = lines.length * lh, y0 = g.v === 1 ? y + (h - tall) / 2 : g.v === 2 ? y + h - tall : y, X = g.h === 1 ? x + w / 2 : g.h === 2 ? x + w - (w ? em / 6 : 0) : x + em / 6; pen.clip = s.clip; const vert = g.flags & 2 ? mul([1, 0, 0, 1, x + w, y], turn(Math.PI / 2)) : ID, m = this.m; lines.forEach((l, i) => pen.text(mul(m, mul(vert, [1, 0, 0, 1, g.flags & 2 ? em / 6 : X, (g.flags & 2 ? i * lh : y0 + i * lh) + em * .905])), l, { size: em, font: f.name, bold: !!(f.style & 1), italic: !!(f.style & 2), under: !!(f.style & 4), strike: !!(f.style & 8), fill: col, fo: b.o, anchor: g.h === 1 ? 'middle' : g.h === 2 ? 'end' : 'start' })); break; }
      case 0x4036: { const b = this.brush(flags, r.u32()), op = r.u32(), hasM = r.u32(), n = r.u32(), f = this.obj[id]; if (f?.t !== 'font' || !(op & 1) || n * 10 > r.left + 8) break; const g: number[] = []; for (let i = 0; i < n; i++) g.push(r.u16()); const q: number[] = []; for (let i = 0; i < (op & 4 ? 1 : n) * 2; i++) q.push(r.f32()); let m = this.m; if (hasM && r.left >= 24) { r.seek(raw.length - 24); m = mul(m, this.mat(r)); } const em = this.em(f), same = q.every((v, i) => !(i & 1) || Math.abs(v - q[1]) < em * .02), st = { size: em, font: f.name, bold: !!(f.style & 1), italic: !!(f.style & 2), under: !!(f.style & 4), strike: !!(f.style & 8), fill: b.color ?? '#000000', fo: b.o }; pen.clip = s.clip;
        if (op & 4 || same) pen.text(mul(m, [1, 0, 0, 1, q[0], q[1]]), String.fromCharCode(...g.slice(0, 5000)), { ...st, xs: op & 4 ? undefined : g.map((_, i) => q[i * 2] - q[0]) }); else g.forEach((c, i) => pen.text(mul(m, [1, 0, 0, 1, q[i * 2], q[i * 2 + 1]]), String.fromCharCode(c), st)); break; }
      case 0x4025: case 0x4028: this.kept.set(r.u32(), { ...s }); break; case 0x4027: { const d = [r.f32(), r.f32(), r.f32(), r.f32()], c = [r.f32(), r.f32(), r.f32(), r.f32()]; this.kept.set(r.u32(), { ...s }); if (c[2] && c[3]) s.world = mul(s.world, [d[2] / c[2], 0, 0, d[3] / c[3], d[0] - c[0] * d[2] / c[2], d[1] - c[1] * d[3] / c[3]]); break; }
      case 0x4026: case 0x4029: { const k = this.kept.get(r.u32()); if (k) this.s = { ...k }; break; }
      case 0x402a: s.world = this.mat(r); break; case 0x402b: s.world = ID; break; case 0x402c: s.world = flags & 0x2000 ? mul(this.mat(r), s.world) : mul(s.world, this.mat(r)); break;
      case 0x402d: case 0x402e: case 0x402f: { const a = r.f32(), q: M = type === 0x402f ? turn(a * Math.PI / 180) : type === 0x402d ? [1, 0, 0, 1, a, r.f32()] : [a, 0, 0, r.f32(), 0, 0]; s.world = flags & 0x2000 ? mul(q, s.world) : mul(s.world, q); break; }
      case 0x4030: s.unit = id; s.scale = r.f32() || 1; break; case 0x4031: s.clip = ''; break;
      case 0x4032: { const [x, y, w, h] = [r.f32(), r.f32(), r.f32(), r.f32()]; this.clip(pen.path(this.m).rect(x, y, w, h), flags >> 8 & 15); break; } case 0x4033: { const p = this.obj[id]; if (p?.t === 'path') this.clip(this.trace(p, this.m), flags >> 8 & 15, 'evenodd'); break; }
      case 0x4034: { const g = this.obj[id], op = flags >> 8 & 15; if (g?.t === 'region') s.clip = this.clipOf(g.root, op === 0 ? '' : s.clip); break; }
    }
  }
  private em(f: { em: number; unit: number }) { return f.unit === 0 || f.unit === 2 ? f.em : f.em * this.ppu(f.unit) / (this.ppu(this.s.unit) * this.s.scale); }
  private clip(p: Path, op: number, rule = 'nonzero') { const s = this.s; if (op === 0) s.clip = this.pen.cut(p, rule); else if (op === 1) s.clip = this.pen.cut(p, rule, s.clip); else if (op === 4 || op === 3) { const q = this.pen.path(); q.rect(-1e5, -1e5, 2e5, 2e5); q.d += p.d; s.clip = this.pen.cut(q, 'evenodd', s.clip); } else if (op === 2) s.clip = ''; }
  /** Regions are trees. And, minus and single shapes are exact; the rest becomes a union of shapes. */
  private clipOf(n: Node, base: string): string {
    if (n.op === 0x10000003) return base; if (n.op === 0x10000002) return this.pen.cut(this.pen.path(), 'nonzero'); if (n.op === 1 && n.a && n.b) return this.clipOf(n.b, this.clipOf(n.a, base));
    if (n.op === 4 && n.a && n.b) { const q = this.pen.path(); q.rect(-1e5, -1e5, 2e5, 2e5); q.d += this.shape(n.b).d; return this.pen.cut(q, 'evenodd', this.clipOf(n.a, base)); } const p = this.shape(n); return this.pen.cut(p, n.op === 3 ? 'evenodd' : 'nonzero', base);
  }
  private shape(n: Node): Path { const p = this.pen.path(this.m); if (n.rect) p.rect(n.rect[0], n.rect[1], n.rect[2], n.rect[3]); else if (n.path) return this.trace(n.path, this.m); else for (const k of [n.a, n.b]) if (k) p.d += this.shape(k).d; p.empty = false; return p; }

  private path0(r: Reader): Path0 { const n = r.u32(), fl = r.u32(), pts = this.pts(r, n, fl), types: number[] = []; if (fl & 0x1000) while (types.length < n) { const c = r.u8() & 63, t = r.u8(); if (!c) break; for (let i = 0; i < c && types.length < n; i++) types.push(t); } else for (let i = 0; i < n; i++) types.push(r.u8()); return { pts, types }; }
  private node(r: Reader, d = 0): Node { const op = r.u32(); if (d > 200) throw new Error('region'); if (op === 0x10000000) return { op, rect: [r.f32(), r.f32(), r.f32(), r.f32()] }; if (op === 0x10000001) { const n = r.i32(), p = r.pos; r.skip(4); const path = this.path0(r); r.seek(p + n); return { op, path }; } if (op >= 1 && op <= 5) { const a = this.node(r, d + 1), b = this.node(r, d + 1); return op === 5 ? { op: 4, a: b, b: a } : { op, a, b }; } return { op }; }
  private thing(type: number, b: Bytes, id: number): Thing {
    const r = new Reader(b); r.skip(4);
    if (type === 1) return { t: 'brush', make: this.paint(r, b) };
    if (type === 2) return this.penOf(r, b); if (type === 3) return { t: 'path', ...this.path0(r) }; if (type === 4) { r.skip(4); return { t: 'region', root: this.node(r) }; } if (type === 5) return { t: 'image', pix: this.picture(r, b) };
    if (type === 6) { const em = r.f32(), unit = r.u32(), style = r.i32(); r.skip(4); const n = r.u32(); return { t: 'font', em, unit, style, name: new TextDecoder('utf-16le').decode(r.bytes(Math.min(n * 2, r.left))) }; }
    if (type === 7) { const flags = r.u32(); r.skip(4); return { t: 'format', flags, h: r.u32(), v: r.u32() }; } if (type === 9) return { t: 'cap', cap: this.capOf(b) }; return { t: 'none' };
  }
  private capOf(b: Bytes): Cap {
    const r = new Reader(b); r.skip(4); if (r.i32() === 1) { const w = r.f32(), h = r.f32(), inset = r.f32(), filled = !!r.u32(); r.skip(4 * 5); return { kind: 0x100, w, h, inset, filled, scale: r.left >= 4 ? r.f32() || 1 : 1 }; }
    const fl = r.u32(); r.skip(4 * 6); const scale = r.f32() || 1; r.skip(16); r.skip(4); r.skip(4); const path = this.path0(r); return { kind: 0x101, path, filled: !!(fl & 1), scale };
  }
  private penOf(r: Reader, b: Bytes): Thing {
    r.skip(4); const fl = r.u32(), unit = r.u32(), w = r.f32(), s: Style = { join: 'miter', miter: 10, cap: 'butt' }; let from: Cap | undefined, to: Cap | undefined, dash: number[] | undefined; if (fl & 1) r.skip(24); const cap = (v: number) => v === 1 ? 'square' : v === 2 ? 'round' : 'butt', anchor = (v: number): Cap | undefined => v >= 0x11 && v <= 0x14 ? { kind: v } : undefined; let a = 0, z = 0;
    if (fl & 2) from = anchor(a = r.i32()); if (fl & 4) to = anchor(z = r.i32()); s.cap = cap(a || z); if (fl & 8) { const j = r.i32(); s.join = j === 1 ? 'bevel' : j === 2 ? 'round' : 'miter'; } if (fl & 16) s.miter = r.f32(); if (fl & 32) dash = ({ 1: [3, 1], 2: [1, 1], 3: [3, 1, 1, 1], 4: [3, 1, 1, 1, 1, 1] } as Record<number, number[]>)[r.i32()]; if (fl & 64) r.skip(4); if (fl & 128) r.skip(4); if (fl & 256) { const n = Math.min(r.u32(), 64); dash = []; for (let i = 0; i < n; i++) dash.push(r.f32()); } if (fl & 512) r.skip(4); if (fl & 1024) r.skip(4 * r.u32());
    for (const k of [2048, 4096]) if (fl & k) { const n = r.u32(), q = r.bytes(n); try { const c = this.capOf(q); if (k === 2048) from = c; else to = c; } catch { /* a plain end */ } } if (dash) s.cap = 'butt';
    const q = b.subarray(r.pos), br = new Reader(q); br.skip(4); return { t: 'pen', w, unit, s, dash, from, to, brush: this.paint(br, q) };
  }
  private paint(r: Reader, b: Bytes): (m: M) => Paint {
    const type = r.u32(), pen = this.pen;
    if (type === 0) { const [color, o] = argb(r.u32()); return () => ({ color, o }); } if (type === 1) { const h = r.u32(), [f] = argb(r.u32()), [c, o] = argb(r.u32()); return () => ({ hatch: [h, f, o ? c : null] }); }
    const fl = r.u32(); if (type === 2) { r.skip(4); const tm = fl & 2 ? this.mat(r) : ID, q = b.subarray(r.pos), ir = new Reader(q); ir.skip(4); const tile = this.picture(ir, q); return m => ({ tile, tm: mul(m, tm) }); }
    const wrap = r.i32(), spread = wrap === 0 ? 'repeat' : wrap === 4 ? '' : 'reflect', stops = (c0: [string, number], c1: [string, number]): Stop[] => { if (fl & 4) { const n = Math.min(r.u32(), 256), p: number[] = []; for (let i = 0; i < n; i++) p.push(r.f32()); return p.map(v => { const [c, o] = argb(r.u32()); return [v, c, o]; }); } if (fl & 24) { const n = Math.min(r.u32(), 256), p: number[] = []; for (let i = 0; i < n; i++) p.push(r.f32()); return p.map(v => { const t = r.f32(), A = parseInt(c0[0].slice(1), 16), B = parseInt(c1[0].slice(1), 16), f = (k: number) => (A >> k & 255) * (1 - t) + (B >> k & 255) * t; return [v, hex(f(16), f(8), f(0)), c0[1] * (1 - t) + c1[1] * t]; }); } return [[0, ...c0], [1, ...c1]]; };
    if (type === 4) { const x = r.f32(), y = r.f32(), w = r.f32(); r.skip(4); const a = argb(r.u32()), z = argb(r.u32()); r.skip(8); const gm = fl & 2 ? this.mat(r) : ID, st = stops(a, z); return m => ({ ref: pen.linear(x, y, x + w, y, st, mul(m, gm), spread) }); }
    if (type === 3) { const c = argb(r.u32()), cx = r.f32(), cy = r.f32(), n = r.u32(); let e = c; for (let i = 0; i < n; i++) { const v = argb(r.u32()); if (!i) e = v; } let pts: number[]; if (fl & 1) { const k = r.i32(), p = r.pos; r.skip(4); pts = this.path0(r).pts; r.seek(p + k); } else pts = this.pts(r, r.u32(), 0); const gm = fl & 2 ? this.mat(r) : ID, st = stops(e, c).map(([a, k, o]): Stop => [1 - a, k, o]).reverse(); let rx = 0, ry = 0; for (let i = 0; i < pts.length; i += 2) { rx = Math.max(rx, Math.abs(pts[i] - cx)); ry = Math.max(ry, Math.abs(pts[i + 1] - cy)); } const round = pts.length > 10 ? 1 : 1.2; return m => ({ ref: pen.radial(0, 0, 1, st, mul(m, mul(gm, [rx * round || 1, 0, 0, ry * round || 1, cx, cy]))) }); }
    return () => ({});
  }
  private picture(r: Reader, b: Bytes): Pix {
    const type = r.u32(); if (type === 2) { r.skip(4); const n = r.u32(), d = b.subarray(r.pos, r.pos + n), pix: Pix = { w: 0, h: 0, blob: { type: 'image/svg+xml', data: new Uint8Array() } }; if (this.depth < 4) this.todo.push(this.play(d).then(p => { pix.blob = { type: 'image/svg+xml', data: new TextEncoder().encode(p.svg!) }; }).catch(() => {})); return pix; }
    const w = r.i32(), h = r.i32(), stride = r.i32(), pf = r.u32(); if (r.u32() === 1) { const d = b.subarray(r.pos), v = new Reader(d, false), mime = d[0] === 0x89 ? 'image/png' : d[0] === 0xff ? 'image/jpeg' : d[0] === 0x47 ? 'image/gif' : d[0] === 0x42 ? 'image/bmp' : ''; let W = w, H = h; if (mime === 'image/png') { v.seek(16); W = v.u32(); H = v.u32(); } else if (mime === 'image/gif') { W = d[6] | d[7] << 8; H = d[8] | d[9] << 8; } else if (mime === 'image/bmp') { W = d[18] | d[19] << 8; H = d[22] | d[23] << 8; } else if (mime === 'image/jpeg') { v.seek(2); while (v.left > 9) { if (v.u8() !== 0xff) continue; const m = v.u8(); if (m >= 0xc0 && m <= 0xc3) { v.skip(3); H = v.u16(); W = v.u16(); break; } if (m && m !== 0xff && (m < 0xd0 || m > 0xd9)) v.skip(v.u16() - 2); } } return { w: W, h: H, blob: { type: mime || 'image/tiff', data: d } }; }
    if (!(w > 0 && h > 0 && w * h <= 6e7) || Math.abs(stride) * (h - 1) > r.left) throw new Error('picture size'); const bpp = pf >> 8 & 255, pal: number[] = []; if (pf & 0x10000) { r.skip(4); const n = Math.min(256, r.u32()); for (let i = 0; i < n; i++) pal.push(r.u32()); } const d = b.subarray(r.pos), o = new Uint8ClampedArray(w * h * 4), alpha = pf === 0x26200a || pf === 0xe200b, pre = pf === 0xe200b;
    for (let y = 0; y < h; y++) for (let x = 0, p = y * stride; x < w; x++) { const q = (y * w + x) * 4; let R = 0, G = 0, B = 0, A = 255; if (bpp === 32) { const i = p + x * 4; B = d[i]; G = d[i + 1]; R = d[i + 2]; if (alpha) A = d[i + 3]; if (pre && A) { R = R * 255 / A; G = G * 255 / A; B = B * 255 / A; } } else if (bpp === 24) { const i = p + x * 3; B = d[i]; G = d[i + 1]; R = d[i + 2]; } else if (bpp === 16) { const v = d[p + x * 2] | d[p + x * 2 + 1] << 8, s = pf === 0x21006; B = (v & 31) * 8.226; G = s ? (v >> 5 & 63) * 4.048 : (v >> 5 & 31) * 8.226; R = (v >> (s ? 11 : 10) & 31) * 8.226; } else { const v = pal[bpp === 8 ? d[p + x] : bpp === 4 ? x & 1 ? d[p + (x >> 1)] & 15 : d[p + (x >> 1)] >> 4 : d[p + (x >> 3)] >> (7 - (x & 7)) & 1] ?? 0; R = v >> 16 & 255; G = v >> 8 & 255; B = v & 255; A = v >>> 24; } o[q] = R; o[q + 1] = G; o[q + 2] = B; o[q + 3] = A; }
    return { w, h, rgba: o };
  }
}
