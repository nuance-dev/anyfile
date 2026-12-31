// PowerPoint 95. Records inside records too, but with longer heads and shapes of an older kind; everything is found by walking down from the top.
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { n2, page, via, type Pic } from '../publishing/draw.ts';
import { Paint, type Rect, type Sp } from './paint.ts';
import { Cur, type Cf, type Font, type Pf, type Text } from './words.ts';

interface Rec { t: number; a: number; e: number; kids: boolean }
interface Ruler { left: number[]; first: number[]; tab: number }
interface Sheet { shapes: Sp[]; back?: Sp; scheme?: string[]; own: boolean; up: number; notes: string }
const U = 8, EMU = 12700, hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
const FIELDS = 4065, NOTE = 14;

class Ppt95 {
  d: Bytes; v: DataView; w = 720; h = 540; from = 1; fonts: Font[] = []; rulers: Ruler[] = []; pics: Rec[] = []; slides: Rec[] = []; masters = new Map<number, Rec>(); art = new Map<number, Promise<Pic | null>>(); made = new Map<number, Sheet>();
  constructor(d: Bytes) { this.d = d; this.v = new DataView(d.buffer, d.byteOffset, d.length); const top = this.recs(0, d.length).next().value as Rec | undefined, doc = top && this.kid(top, 1000); if (!doc) throw new Error('This presentation is damaged and cannot be read.'); this.document(doc); }
  *recs(a: number, e: number): Generator<Rec> { e = Math.min(e, this.d.length); for (let p = a; p + 16 <= e;) { const n = this.v.getUint32(p + 8, true); yield { t: this.v.getUint16(p, true), kids: this.v.getUint16(p + 4, true) === 0xffff, a: p + 16, e: Math.min(e, p + 16 + n) }; p += 16 + n; } }
  of(r: Rec) { return r.kids ? this.recs(r.a, r.e) : [][Symbol.iterator]() as unknown as Generator<Rec>; }
  kid(r: Rec, t: number) { for (const k of this.of(r)) if (k.t === t) return k; }
  cur(r: Rec) { return new Cur(this.d, r.a, r.e); }
  i32(r: Rec, o: number) { return r.a + o + 4 <= r.e ? this.v.getInt32(r.a + o, true) : 0; }

  document(doc: Rec) {
    let lists = 0; for (const r of this.of(doc)) {
      if (r.t === 1001) { const w = this.i32(r, 0) / U, h = this.i32(r, 4) / U; if (w > 10 && h > 10 && w < 20000 && h < 20000) { this.w = w; this.h = h; } }
      if (r.t === 1010) for (const k of this.of(r)) {
        if (k.t === 2006) { for (const q of this.of(k)) if (q.t === 4028) this.pics.push(q); }
        if (k.t === 2005) { for (const q of this.of(k)) if (q.t === 4022) { const f = this.kid(q, 4023), b = f ? this.d.subarray(f.a + 28, Math.min(f.e, f.a + 60)) : new Uint8Array(), z = b.indexOf(0); this.fonts.push({ name: text(z < 0 ? b : b.subarray(0, z)), charset: f ? this.d[f.a + 23] : 0 }); } }
        if (k.t === 4016) for (const q of this.of(k)) if (q.t === 4069) { const f = this.kid(q, 4019), o: Ruler = { left: [], first: [], tab: 576 }; if (f) { for (let i = 0; i < 5; i++) { o.left.push(this.i32(f, i * 8)); o.first.push(this.i32(f, i * 8 + 4)); } o.tab = this.i32(f, 44) || 576; } this.rulers.push(o); }
      }
      if (r.t === 2000 && lists < 2) { const l = [...this.of(r)].filter(k => k.t === 1006 || k.t === 1016); if (!lists++) this.slides = l; else for (const k of l) { const a = this.kid(k, 1007); if (a) this.masters.set(this.i32(a, 0) >>> 0, k); } }
    }
  }
  scheme(r: Rec): string[] { const o: string[] = []; for (let i = 0; i < 8; i++) { const v = this.i32(r, 4 + i * 4); o.push(hex(v & 255, v >> 8 & 255, v >> 16 & 255)); } return o; }

  words(r: Rec): Text | undefined {
    const b = [4002, 4068].map(t => this.kid(r, t)).find(Boolean), body = b && this.kid(b, 4064), kind = b && this.kid(b, 4003), rule = b && this.kid(b, 4021); if (!body) return; const t: Text = { type: 99, text: '', paras: [], runs: [] }, ruler = this.rulers[rule ? this.i32(rule, 0) : 0] ?? this.rulers[0], fields: [number, number][] = [];
    (t as Text & { anchor?: number }).anchor = kind ? this.d[kind.a + 8] >> 4 & 3 : 0;
    for (const k of this.of(body)) {
      if (k.t === 2030) t.text = text(this.d.subarray(k.a, k.e));
      if (k.t === 2028) for (const q of this.of(k)) if (q.t === 2030) for (let p = q.a, at = 0; p + 20 <= q.e;) {
        const n = this.v.getUint32(p, true), what = this.v.getUint16(p + 4, true), len = this.v.getUint32(p + 12, true), c = new Cur(this.d, p + 20, Math.min(q.e, p + 20 + len)); p += 20 + len; if (!n) break;
        if (what === 4067 && c.left >= 44) { const o = c.p, level = Math.min(4, this.v.getUint16(o + 24, true)), f = c.u16(), size = this.v.getUint16(o + 12, true), font = this.v.getInt16(o + 8, true), pf: Pf = { bullet: !!(f & 1), mark: text(this.d.subarray(o + 6, o + 7)).charCodeAt(0), markSize: size, markColor: this.color(o + 2), align: this.v.getUint16(o + 28, true), line: this.v.getInt32(o + 32, true) || 100, before: this.v.getInt32(o + 36, true), after: this.v.getInt32(o + 40, true), left: ruler?.left[level], first: ruler?.first[level], tab: ruler?.tab }; if (font >= 0) pf.markFont = font; for (const z of ['line', 'before', 'after'] as const) if (pf[z]! < 0) pf[z]! *= U; t.paras.push({ n, level, pf }); }
        if (what === 4066 && c.left >= 14) { const o = c.p, f = this.v.getUint16(o + 8, true), up = this.v.getInt16(o + 6, true), cf: Cf = { font: this.v.getUint16(o, true), size: this.v.getUint16(o + 4, true), bold: !!(f & 1), italic: !!(f & 2), under: !!(f & 4), shadow: !!(f & 16), color: this.color(o + 10) }; if (up && Math.abs(up) <= 100) cf.up = up; t.runs.push({ n, cf }); }
        if (what === FIELDS) { const v = c.left >= 4 ? c.i32() : -1; if (v > 0) fields.push([at, v]); } at += n;
      }
    }
    if (fields.length) (t as Text & { fields?: [number, number][] }).fields = fields; return t;
  }
  color(p: number): string | undefined { const k = this.d[p + 3]; return k < 8 ? `@${k}` : k === 0xfe ? hex(this.d[p], this.d[p + 1], this.d[p + 2]) : undefined; }
  ink(p: number): number { const d = this.d, k = d[p + 3]; return k < 8 ? (0x08000000 | k) >>> 0 : d[p] | d[p + 1] << 8 | d[p + 2] << 16; }

  shape(r: Rec): Sp | null {
    const d = this.d, o: Sp = { id: 0, type: 1, flags: 0, box: [0, 0, 0, 0], f: new Map([[0x1ff, 0x80000], [0x1bf, 0x100000], [0x23f, 0x20000]]), x: new Map() }, f = o.f; let pts: [number, number][] | null = null, tips = [0, 0];
    const box = (k: Rec, at: number): Rect => { const q = [0, 4, 8, 12].map(i => this.i32(k, at + i)); return [q[0] / U + this.w / 2, q[1] / U + this.h / 2, q[2] / U + this.w / 2, q[3] / U + this.h / 2]; };
    for (const k of this.of(r)) switch (k.t) {
      case 3011: o.place = d[k.a]; break;
      case 3009: { const s = this.i32(k, 0); o.box = box(k, 12); o.type = s === -1 ? 3 : s === -2 ? 2 : s === 1 ? 5 : 1; if (s === 1) f.set(0x147, 10800); break; }
      case 3015: { const [a, b, c, e] = box(k, 0); pts = [[a, b], [c, e]]; break; }
      case 3035: { const n = this.v.getUint16(k.a, true); pts = []; for (let i = 0, p = k.a + 2; i < n && p + 8 <= k.e; i++, p += 8) pts.push([this.v.getInt32(p, true) / U + this.w / 2, this.v.getInt32(p + 4, true) / U + this.h / 2]); break; }
      case 3007: tips = [d[k.a], d[k.a + 1]]; break;
      case 3005: {
        if (k.e - k.a < 44) break; const a = k.a, bit = (id: number, b: number) => f.set(id, (f.get(id) ?? 0) | b); if (d[a] !== 1) bit(0x1ff, 8); if (d[a + 1]) f.set(0x1ce, d[a + 1]); f.set(0x1cb, [.75, 1.5, 3, 4.5, 6, 6, 6, 6][d[a + 3]] * EMU || 9525); f.set(0x1cd, [0, 0, 0, 0, 0, 1, 2, 3][d[a + 3]] ?? 0); f.set(0x1c0, this.ink(a + 4));
        if (d[a + 12] !== 1) bit(0x1bf, 0x10); f.set(0x181, this.ink(a + 20)); const dx = this.i32(k, 34), dy = this.i32(k, 38); if (d[a + 28] === 0 && (dx || dy) && Math.abs(dx) + Math.abs(dy) < 2000) { bit(0x23f, 2); f.set(0x201, this.ink(a + 30)); f.set(0x205, dx / U * EMU >>> 0); f.set(0x206, dy / U * EMU >>> 0); } break;
      }
      case 4001: {
        const l = this.kid(k, 4000), t = this.words(k); if (!t) break; o.text = t; const how = l ? d[l.a + 8] : 4, [px, py] = l ? [this.i32(l, 0), this.i32(l, 4)] : [58, 29], x = Math.abs(px) < 600 ? px / U * EMU : 91440, y = Math.abs(py) < 600 ? py / U * EMU : 45720;
        f.set(0x81, x); f.set(0x82, y); f.set(0x83, x); f.set(0x84, y); f.set(0x85, how & 4 ? 0 : 2); f.set(0x87, (t as Text & { anchor?: number }).anchor ?? 0); break;
      }
      case 4014: { const p = this.kid(k, 4053), i = p && this.kid(p, 4036); if (i) { o.type = 75; f.set(0x104, this.i32(i, 0) + 1); } break; }
    }
    if (pts?.length) { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), l = Math.min(...xs), t = Math.min(...ys), z = pts.at(-1)!, shut = pts.length > 2 && Math.hypot(z[0] - pts[0][0], z[1] - pts[0][1]) < .2; o.box = [l, t, Math.max(...xs), Math.max(...ys)]; o.own = [{ d: `M${pts.map(p => `${n2(p[0] - l)} ${n2(p[1] - t)}`).join('L')}${shut ? 'Z' : ''}`, ...(pts.length < 3 ? { fill: false as const } : {}) }]; if (!shut) { f.set(0x1d0, tips[0] ? 1 : 0); f.set(0x1d1, tips[1] ? 1 : 0); } }
    return o.box.every(v => Number.isFinite(v) && Math.abs(v) < 1e5) ? o : null;
  }
  shapes(r: Rec, depth = 0): Sp[] { const o: Sp[] = []; if (depth < 20) for (const k of this.of(r)) { if (k.t === 3001) { const l = this.kid(k, 2000); if (l) o.push(...this.shapes(l, depth + 1)); } else if ([3008, 3010, 3012, 3013, 3014, 3016].includes(k.t)) { const s = this.shape(k); if (s) o.push(s); } } return o; }

  sheet(r: Rec): Sheet {
    const had = this.made.get(r.a); if (had) return had; const s: Sheet = { shapes: [], own: true, up: 0, notes: '' }; for (const k of this.of(r)) switch (k.t) {
      case 1007: s.up = this.i32(k, 4) >>> 0; break; case 1005: s.own = !this.d[k.a + 16]; break;
      case 1012: { const q = this.kid(k, 2031); if (q) s.scheme = this.scheme(q); break; } case 3008: s.back ??= this.shape(k) ?? undefined; break; case 3000: s.shapes = this.shapes(k); break;
      case 1008: { const l = this.kid(k, 3000); if (l) s.notes = this.shapes(l).filter(q => q.place === NOTE).map(q => q.text?.text.replace(/[\r\x0b]/g, '\n').trim() ?? '').filter(Boolean).join('\n\n'); break; }
    } this.made.set(r.a, s); return s;
  }

  pic(n: number): Promise<Pic | null> {
    let p = this.art.get(n); if (!p) this.art.set(n, p = (async () => {
      const r = this.pics[n - 1], q = r && (this.kid(r, 4037) ?? r), b = q && this.kid(q, 4033); if (!b) return null; const raw = this.d.slice(b.a, b.e); try { const t = raw[0] === 0x42 && raw[1] === 0x4d ? 'bmp' : 'wmf'; if (t === 'bmp') return null; return await via(() => import('../vector-legacy/open.ts'), 'wmf', raw); } catch { return null; }
    })()); return p;
  }
  async slide(i: number): Promise<Page> {
    const s = this.sheet(this.slides[i]), above = this.masters.get(s.up), m = above && this.sheet(above), scheme = s.scheme ?? m?.scheme ?? ['#ffffff', '#000000', '#808080', '#000000', '#bbe0e3', '#333399', '#009999', '#99cc00'], p = new Paint({ scheme, styles: new Map(), fonts: this.fonts, pic: n => this.pic(n) });
    let o = `<rect width="${n2(this.w)}" height="${n2(this.h)}" fill="${scheme[0]}"/>`; const back = s.back ?? m?.back; if (back && (back.f.get(0x1bf)! & 0x10)) o = `<rect width="${n2(this.w)}" height="${n2(this.h)}" fill="${(await p.fill(back, this.w, this.h, true)).css}"/>`;
    const say = (q: Sp): Sp => { const l = (q.text as (Text & { fields?: [number, number][] }) | undefined)?.fields; if (!l) return q; const c = [...q.text!.text], num = String(this.from + i); let t = q.text!; for (const [at, v] of l) if (v === 3 && at < c.length) { c[at] = num; t = { ...t, runs: t.runs.map((z, k) => k ? z : { ...z, n: z.n + num.length - 1 }), paras: t.paras.map((z, k) => k ? z : { ...z, n: z.n + num.length - 1 }) }; } else if (at < c.length) c[at] = ''; return { ...q, text: { ...t, text: c.join('') } }; };
    // The places a master keeps for words only show on the slides that fill them.
    if (m && !s.own) o += await p.all(m.shapes.filter(q => q.place === undefined)); o += await p.all(s.shapes.map(q => ({ ...say(q), place: undefined }))); return { w: this.w, h: this.h, svg: page(this.w, this.h, `${p.defs.length ? `<defs>${p.defs.join('')}</defs>` : ''}${o}`) };
  }
}
const text = (b: Bytes) => new TextDecoder('windows-1252').decode(b);

export function openPpt95(d: Bytes): Opened {
  const p = new Ppt95(d); if (!p.slides.length) throw new Error('This presentation has no slides.'); const notes: string[] = []; try { p.slides.forEach((r, i) => { const t = p.sheet(r).notes; if (t) notes.push(`Slide ${i + 1}\n\n${t}`); }); } catch { /* only the slides then */ }
  return { view: { kind: 'pages', count: p.slides.length, size: [p.w, p.h] }, page: i => p.slide(i), facts: { Slides: p.slides.length }, also: notes.length ? [{ name: 'Notes', view: { kind: 'text', text: notes.join('\n\n\n'), wrap: true } }] : undefined };
}
