// PowerPoint 97 to 2003. Records inside records; slides are found through a table of offsets that every save adds to.
import { inflate } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { data, n2, page, png, via, type Pic } from '../publishing/draw.ts';
import { blip } from '../publishing/shapes.ts';
import { over, Paint, type Look, type Rect, type Sp } from './paint.ts';
import { Cur, readRuler, readRuns, readStyles, rgb, type Font, type Pf, type Styles, type Text } from './words.ts';

export interface Rec { t: number; i: number; v: number; a: number; e: number }
const u16 = (b: Bytes, p: number) => p + 2 <= b.length ? b[p] | b[p + 1] << 8 : 0, u32 = (b: Bytes, p: number) => p + 4 <= b.length ? (b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24) >>> 0 : 0, s32 = (b: Bytes, p: number) => u32(b, p) | 0, s16 = (b: Bytes, p: number) => u16(b, p) << 16 >> 16;
const wide = (b: Bytes) => new TextDecoder('utf-16le').decode(b);
interface Sheet { shapes: Sp[]; back?: Sp; scheme?: string[]; flags: number; master: number; styles?: Styles; foot?: Foot; id: number; kind: number }
interface Foot { flags: number; date?: string; head?: string; foot?: string }

export function sniffLocked(cur: Bytes | undefined) { return !!cur && u32(cur, 12) === 0xf3d1c4df; }

export class Ppt {
  d: Bytes; pics: Bytes; w = 720; h = 540; from = 1; plainTitle = false; where = new Map<number, number>(); fonts: Font[] = []; base: Styles = new Map(); outline = new Map<number, Text[]>(); slides: { ref: number; id: number }[] = []; masters = new Map<number, number>(); blips: number[] = []; opts = new Map<number, number>(); bare = new Map<number, number>(); links = new Map<number, string>(); foot?: Foot; sheets = new Map<number, Sheet | null>(); art = new Map<number, Promise<Pic | null>>(); lost = 0; noteRefs = new Map<number, number>(); numbers = new Map<string, Pf[]>(); signs: number[] = []; marks?: Promise<(Pic | null)[]>;

  constructor(d: Bytes, cur: Bytes | undefined, pics: Bytes) { this.d = d; this.pics = pics; this.table(cur); this.document(); }
  *recs(a: number, e: number): Generator<Rec> { const d = this.d; e = Math.min(e, d.length); for (let p = a; p + 8 <= e;) { const h = u16(d, p), n = u32(d, p + 4); yield { t: u16(d, p + 2), i: h >> 4, v: h & 15, a: p + 8, e: Math.min(e, p + 8 + n) }; p += 8 + n; } }
  find(r: Rec, t: number, i?: number): Rec | undefined { for (const k of this.recs(r.a, r.e)) if (k.t === t && (i === undefined || k.i === i)) return k; }
  at(ref: number): Rec | undefined { const p = this.where.get(ref); return p === undefined || p + 8 > this.d.length ? undefined : this.recs(p, this.d.length).next().value as Rec | undefined; }

  /** Newest table first; an older one only fills the gaps. */
  table(cur: Bytes | undefined) {
    const d = this.d; let p = cur ? u32(cur, 16) : 0, doc = 0; const seen = new Set<number>();
    if (!cur || u16(d, p + 2) !== 4085) { p = 0; for (const r of this.recs(0, d.length)) if (r.t === 4085) p = r.a - 8; }
    while (p && !seen.has(p) && u16(d, p + 2) === 4085) {
      seen.add(p); const a = p + 8; doc ||= u32(d, a + 16); const q = u32(d, a + 12); if (u16(d, q + 2) === 6002) { const e = Math.min(d.length, q + 8 + u32(d, q + 4)); for (let k = q + 8; k + 4 <= e;) { const v = u32(d, k), id = v & 0xfffff, n = v >>> 20; k += 4; for (let j = 0; j < n && k + 4 <= e; j++, k += 4) if (!this.where.has(id + j)) this.where.set(id + j, u32(d, k)); } } p = u32(d, a + 8);
    }
    if (doc && this.at(doc)?.t === 1000) this.where.set(-1, this.where.get(doc)!); else for (const r of this.recs(0, d.length)) if (r.t === 1000) this.where.set(-1, r.a - 8); if (!this.where.has(-1)) throw new Error('This presentation is damaged and cannot be read.');
  }
  /** When the table of places is broken, the slides are taken in the order they lie in the file. */
  mend() { const ok = this.slides.some(s => this.at(s.ref)?.t === 1006); if (ok) return; const l: number[] = []; let m = 0; for (const r of this.recs(0, this.d.length)) { if (r.t === 1006) l.push(r.a - 8); else if (r.t === 1016) m = r.a - 8; } this.slides.forEach((s, i) => { if (l[i] !== undefined) this.where.set(s.ref, l[i]); }); if (m) for (const ref of this.masters.values()) if (this.at(ref)?.t !== 1016) this.where.set(ref, m); }

  document() {
    const d = this.d, doc = this.at(-1)!;
    for (const r of this.recs(doc.a, doc.e)) switch (r.t) {
      case 1001: { const w = s32(d, r.a) / 8, h = s32(d, r.a + 4) / 8; if (w > 10 && h > 10 && w < 20000 && h < 20000) { this.w = w; this.h = h; } this.from = u16(d, r.a + 32); this.plainTitle = !!d[r.a + 37]; break; }
      case 1010: for (const k of this.recs(r.a, r.e)) { if (k.t === 2005) for (const f of this.recs(k.a, k.e)) { if (f.t === 4023) this.fonts[f.i] = { name: wide(d.subarray(f.a, Math.min(f.e, f.a + 64))).replace(/\0[\s\S]*$/, ''), charset: d[f.a + 64] }; } if (k.t === 4003) this.base.set(k.i, readStyles(d, k.a, k.e, k.i)); } break;
      case 1033: for (const k of this.recs(r.a, r.e)) if (k.t === 4055) { let id = -1, to = '', at = ''; for (const q of this.recs(k.a, k.e)) if (q.t === 4051) id = u32(d, q.a); else if (q.t === 4026) { const s = wide(d.subarray(q.a, q.e)); if (q.i === 1) to = s; else if (q.i === 3) at = s; } if (/^(https?|mailto):/i.test(to)) this.links.set(id, to + (at && !to.includes('#') && /^http/i.test(to) ? `#${at}` : '')); } break;
      case 1035: for (const k of this.recs(r.a, r.e)) if (k.t === 0xf000) for (const q of this.recs(k.a, k.e)) { if (q.t === 0xf001) for (const b of this.recs(q.a, q.e)) this.blips.push(b.t === 0xf007 ? u32(d, b.a + 28) : -1); if (q.t === 0xf00b) { this.props(q, this.opts, new Map()); for (const z of [...this.opts.keys()]) if (z >= 0x80 && z < 0xc0) this.opts.delete(z); this.bare = new Map([...this.opts].filter(([z]) => z < 0x180 || z > 0x1ff && z < 0x200)); } } break;
      case 4057: if (r.i === 3 || !this.foot) this.foot = this.footer(r); break;
      case 2000: for (const k of this.recs(r.a, r.e)) if (k.t === 5000) this.tags(k, 0); break;
      case 4080: for (const [ref, id, texts] of this.list(r)) { if (r.i === 0) { this.slides.push({ ref, id }); this.outline.set(id, texts); } else if (r.i === 1) this.masters.set(id, ref); else if (r.i === 2) this.noteRefs.set(id, ref); } break;
    }
  }
  /** Pictures that stand before the lines of a list. Many decks keep the same one again and again. */
  loadMarks() { const d = this.d; return this.marks ??= (async () => { const seen = new Map<string, Promise<Pic | null>>(), o: (Pic | null)[] = []; for (const [i, at] of this.signs.entries()) { if (at === undefined || at + 8 > d.length) continue; const n = u32(d, at + 4); if (n > 2e6 || seen.size > 200) continue; const key = `${n}:${d.subarray(at + 8, at + 24).join()}`; let p = seen.get(key); if (!p) seen.set(key, p = blip(d, at).catch(() => null)); o[i] = await p; } return o; })(); }
  /** What a master says about the marks of its lists, kept beside its styles. */
  styleMarks(r: Rec, s: Sheet, depth = 0) {
    const d = this.d; let nine = false; if (depth < 4) for (const k of this.recs(r.a, r.e)) if (k.t === 4026) nine = wide(d.subarray(k.a, k.e)) === '___PPT9'; else if (k.t === 5002) this.styleMarks(k, s, depth + 1); else if (k.t === 5003 && nine) for (const q of this.recs(k.a, k.e)) {
      const st = q.t === 4013 && s.styles?.get(q.i); if (!st) continue; const c = new Cur(d, q.a, q.e); try { const n = c.u16(); for (let i = 0; i < n && i < st.length; i++) { if (q.i >= 5) c.u16(); const m = c.u32(), pic = m & 0x800000 ? c.u16() : 0xffff, has = m & 0x2000000 ? c.u16() : 0, how = m & 0x1000000 ? c.u16() : 3, from = m & 0x1000000 ? c.u16() : 1; if (c.u32() & ~0x100000) break; if (has === 1) { st[i].pf.number = how; st[i].pf.start = from; } else if (pic !== 0xffff) st[i].pf.picture = pic; } } catch (x) { if (!(x instanceof RangeError)) throw x; }
    }
  }
  footer(r: Rec): Foot { const o: Foot = { flags: 0 }; for (const k of this.recs(r.a, r.e)) { if (k.t === 4058) o.flags = u16(this.d, k.a + 2); if (k.t === 4026) { const s = wide(this.d.subarray(k.a, k.e)); if (k.i === 0) o.date = s; else if (k.i === 1) o.head = s; else if (k.i === 2) o.foot = s; } } return o; }
  /** Slides in their order, each with the words of its outline. */
  *list(r: Rec): Generator<[number, number, Text[]]> { let ref = -1, id = 0, rs: Rec[] = []; for (const k of this.recs(r.a, r.e)) if (k.t === 1011) { if (ref >= 0) yield [ref, id, this.texts(rs)]; ref = u32(this.d, k.a); id = u32(this.d, k.a + 12); rs = []; } else rs.push(k); if (ref >= 0) yield [ref, id, this.texts(rs)]; }

  /** Numbered lists came later and are kept apart, where older versions would not trip over them. */
  tags(r: Rec, depth: number, to?: Text) {
    if (depth > 4) return; const d = this.d; let nine = false; for (const k of this.recs(r.a, r.e)) {
      if (k.t === 4026) nine = wide(d.subarray(k.a, k.e)) === '___PPT9'; else if (k.t === 5002) this.tags(k, depth + 1, to); else if (k.t === 5003 && nine) {
        let n = 0, key = ''; for (const q of this.recs(k.a, k.e)) { if (q.t === 4012 && to) to.numbers = this.nine(q); if (q.t === 2040) for (const z of this.recs(q.a, q.e)) if (z.t === 2041 && z.i < 5000) this.signs[z.i] = z.a + 2; if (q.t === 4014) for (const z of this.recs(q.a, q.e)) { if (z.t === 4015) { const slide = `${u32(d, z.a)}`; n = 0; key = `${slide}:${u32(d, z.a + 4)}`; while (this.numbers.has(`${key}:${n}`)) n++; } else if (z.t === 4012) this.numbers.set(`${key}:${n}`, this.nine(z)); } }
      }
    }
  }
  nine(r: Rec): Pf[] { const c = new Cur(this.d, r.a, r.e), o: Pf[] = []; try { while (c.left >= 4 && o.length < 5000) { const p: Pf = {}, m = c.u32(); let has = -1; if (m & 0x800000) { p.picture = c.u16(); if (p.picture === 0xffff) p.picture = undefined; } if (m & 0x2000000) has = c.u16(); if (m & 0x1000000) { const k = c.u16(), s = c.u16(); if (has !== 0) { p.number = k; p.start = s; } } else if (has === 1) p.number = 3; const f = c.u32(); if (f & 0x100000) c.u32(); const s = c.u32(); if (s & 32) c.u32(); if (s & 1) c.u16(); if (s & 2) c.u16(); if (s & 4) c.u16(); if (s & 64) c.u16(); if (s & 512) { const n = c.u32(); if (n > 100) break; for (let i = 0; i < n; i++) c.u32(); } o.push(p); } } catch (x) { if (!(x instanceof RangeError)) throw x; } return o; }

  /** Words come as a run of records: what kind, the letters, their looks, their links. */
  texts(rs: Rec[]): Text[] {
    const d = this.d, out: Text[] = []; let t: Text | null = null, link: string | null = null, marks: [number, string][] = []; const seal = () => { if (t) (t as Text & { marks?: [number, string][] }).marks = marks; marks = []; };
    for (const r of rs) switch (r.t) {
      case 3999: seal(); t = { type: u32(d, r.a), text: '', paras: [], runs: [] }; out.push(t); break;
      case 4000: if (t) t.text = wide(d.subarray(r.a, r.e)); break; case 4008: if (t) t.text = [...d.subarray(r.a, r.e)].map(c => String.fromCharCode(c)).join(''); break;
      case 4001: if (t) readRuns(d, r.a, r.e, t); break; case 4006: if (t) t.ruler = readRuler(d, r.a, r.e); break;
      case 4082: link = null; for (const k of this.recs(r.a, r.e)) if (k.t === 4083) link = this.links.get(u32(d, k.a + 4)) ?? ''; break; case 4063: if (t && link !== null) (t.links ??= []).push({ from: u32(d, r.a), to: u32(d, r.a + 4), href: link }); break;
      case 4056: marks.push([u32(d, r.a), 'n']); break; case 4087: case 4088: case 4117: marks.push([u32(d, r.a), 'd']); break; case 4089: marks.push([u32(d, r.a), 'h']); break; case 4090: marks.push([u32(d, r.a), 'f']); break;
    } seal(); return out;
  }
  props(r: Rec, f: Map<number, number>, x: Map<number, Bytes>) { const d = this.d; let q = r.a + r.i * 6; for (let i = 0; i < r.i && r.a + 6 * i + 6 <= r.e; i++) { const p = r.a + 6 * i, id = u16(d, p), v = u32(d, p + 2), k = id & 0x3fff; if (id & 0x8000) { let l = v; if (v && [0x145, 0x146, 0x151, 0x152, 0x155, 0x156, 0x157, 0x197, 0x383, 0x1cf].includes(k)) { const s = u16(d, q + 4), need = u16(d, q) * (s === 0xfff0 ? 4 : s); if (need === v) l = v + 6; } x.set(k, d.subarray(q, Math.min(r.e, q + l))); q += l; } f.set(k, v); } }

  shape(r: Rec, s: Sheet, sys: Rect | null, abs: Rect | null): Sp & { sys?: Rect } {
    const d = this.d, o: Sp & { sys?: Rect } = { id: 0, type: 0, flags: 0, box: [0, 0, 0, 0], f: new Map(), x: new Map() }; let own = new Map<number, number>(), child: Rect | null = null, words: Rec[] = [], nine: Rec | null = null;
    for (const k of this.recs(r.a, r.e)) switch (k.t) {
      case 0xf009: o.sys = [0, 4, 8, 12].map(q => s32(d, k.a + q)) as Rect; break; case 0xf00a: o.type = k.i; o.id = u32(d, k.a); o.flags = u32(d, k.a + 4); break;
      case 0xf00b: this.props(k, own, o.x); break; case 0xf121: case 0xf122: { const m = new Map<number, number>(); this.props(k, m, o.x); own = over(own, m); break; }
      case 0xf00f: child = [0, 4, 8, 12].map(q => s32(d, k.a + q)) as Rect; break; case 0xf010: o.box = (k.e - k.a >= 16 ? [4, 0, 8, 12].map(q => s32(d, k.a + q)) : [2, 0, 4, 6].map(q => s16(d, k.a + q))).map(v => v / 8) as Rect; break;
      case 0xf011: for (const q of this.recs(k.a, k.e)) { if (q.t === 3011) { o.place = d[q.a + 4]; o.index = s32(d, q.a); } else if (q.t === 5000) nine = q; } break; case 0xf00d: words = [...this.recs(k.a, k.e)]; break;
    }
    if (child) o.box = sys && abs ? [abs[0] + (child[0] - sys[0]) * (abs[2] - abs[0]) / (sys[2] - sys[0] || 1), abs[1] + (child[1] - sys[1]) * (abs[3] - abs[1]) / (sys[3] - sys[1] || 1), abs[0] + (child[2] - sys[0]) * (abs[2] - abs[0]) / (sys[2] - sys[0] || 1), abs[1] + (child[3] - sys[1]) * (abs[3] - abs[1]) / (sys[3] - sys[1] || 1)] : child.map(v => v / 8) as Rect;
    o.f = own; if (words.length) { const ref = words.find(q => q.t === 3998); if (ref) { const i = u32(d, ref.a), l = this.outline.get(s.id), t = l?.[i]; if (t) { const same = l!.slice(0, i).filter(q => q.type === t.type).length; o.text = { ...t, numbers: this.numbers.get(`${s.id}:${t.type}:${same}`) }; } } else o.text = this.texts(words)[0]; if (o.text && nine) this.tags(nine, 0, o.text); } return o;
  }
  group(r: Rec, s: Sheet, sys: Rect | null, abs: Rect | null, depth: number): Sp[] {
    const out: Sp[] = []; let head: (Sp & { sys?: Rect }) | null = null; if (depth > 30) return out;
    for (const k of this.recs(r.a, r.e)) if (k.t === 0xf004) { const o = this.shape(k, s, sys, abs); if (o.flags & 8) continue; if (!head) { head = o; if (depth && o.sys) { sys = o.sys; abs = o.box; } } out.push(o); } else if (k.t === 0xf003) { const g = this.group(k, s, sys, abs, depth + 1), h = g.shift(); if (h) { h.kids = g; out.push(h); } } return out;
  }

  sheet(ref: number, id: number): Sheet | null {
    if (this.sheets.has(ref)) return this.sheets.get(ref)!; this.sheets.set(ref, null); const r = this.at(ref), d = this.d; if (!r || r.t !== 1006 && r.t !== 1016 && r.t !== 1008) return null; const s: Sheet = { shapes: [], flags: 7, master: 0, id, kind: r.t };
    for (const k of this.recs(r.a, r.e)) switch (k.t) {
      case 1007: s.master = u32(d, k.a + 12); s.flags = u16(d, k.a + 20); break; case 2032: if (k.i === 1 || !s.scheme) { const c: string[] = []; for (let p = k.a; p + 4 <= k.e && c.length < 8; p += 4) c.push(rgb(u32(d, p))); s.scheme = c; } break;
      case 4003: (s.styles ??= new Map()).set(k.i, readStyles(d, k.a, k.e, k.i)); break; case 4057: s.foot = this.footer(k); break;
      case 1036: for (const q of this.recs(k.a, k.e)) if (q.t === 0xf002) for (const g of this.recs(q.a, q.e)) { if (g.t === 0xf003) s.shapes.push(...this.group(g, s, null, null, 0).slice(1)); else if (g.t === 0xf004) { const b = this.shape(g, s, null, null); if (b.flags & 0x400) s.back = b; else if (!(b.flags & 4)) s.shapes.push(b); } } break;
    } for (const k of this.recs(r.a, r.e)) if (k.t === 5000 && s.styles) this.styleMarks(k, s); this.sheets.set(ref, s); return s;
  }

  /** clear: the colour that was made see-through. */
  async pic(n: number, clear?: number): Promise<Pic | null> {
    if (clear === undefined || clear >>> 24) return this.whole(n); const key = n + clear * 65536, had = this.art.get(key); if (had) return had;
    const p = (async () => {
      const at = this.blips[n - 1] ?? -1, b = this.pics, t = u16(b, at + 2), a = b.subarray(at + 8 + 17 + (u16(b, at) >> 4 & 1 ? 16 : 0), Math.min(b.length, at + 8 + u32(b, at + 4))); if (at < 0 || t !== 0xf01e && t !== 0xf01f) return this.whole(n);
      try { const i = t === 0xf01e ? await (await import('../pixel-art/png.ts')).png(a) : (await import('../vector-legacy/dib.ts')).dib(a), q = i.rgba; if (!q || i.w * i.h > 2e7) return this.whole(n); const c = [clear & 255, clear >> 8 & 255, clear >> 16 & 255]; for (let k = 0; k < q.length; k += 4) if (q[k] === c[0] && q[k + 1] === c[1] && q[k + 2] === c[2]) q[k + 3] = 0; return { href: data('image/png', await png(i.w, i.h, q)), w: i.w, h: i.h }; } catch { return this.whole(n); }
    })(); this.art.set(key, p); return p;
  }
  whole(n: number): Promise<Pic | null> {
    let p = this.art.get(n); if (!p) this.art.set(n, p = (async () => {
      const at = this.blips[n - 1] ?? -1, b = this.pics; if (at < 0 || at + 8 > b.length) return null; const t = u16(b, at + 2), two = u16(b, at) >> 4 & 1, len = u32(b, at + 4), a = b.subarray(at + 8, Math.min(b.length, at + 8 + len));
      if (t === 0xf01c) { try { const q = 16 + (two ? 16 : 0), raw = a.subarray(q + 34), body = a[q + 32] === 0 ? await inflate(raw, 'deflate', 1 << 26) : raw, o = new Uint8Array(512 + body.length); o.set(body, 512); const r = await via(() => import('../image-legacy/open.ts'), 'pict', o), W = s32(a, q + 20) / 12700, H = s32(a, q + 24) / 12700; return r && { ...r, w: W > 0 ? W : r.w, h: H > 0 ? H : r.h }; } catch { return null; } }
      const o: (Pic & { bits?: number[] }) | null = await blip(b, at); if (o && t === 0xf01f) { const q = a.subarray(17 + (two ? 16 : 0)), hs = u32(q, 0); if (hs >= 40 && s32(q, 4) === 8 && Math.abs(s32(q, 8)) === 8 && u16(q, 14) === 1) { const zero = q[hs] + q[hs + 1] + q[hs + 2] < 384, rows = Array.from({ length: 8 }, (_, i) => q[hs + 8 + i * 4] ^ (zero ? 255 : 0)); o.bits = (s32(q, 8) > 0 ? rows.reverse() : rows).map(v => v ^ 255); } } return o;
    })()); return p;
  }

  /** The master's own shape behind a placeholder lends what the slide does not say. */
  heir(s: Sp, all: Map<number, Sp>, depth = 0): Sp { const kids = s.kids?.map(k => this.heir(k, all)), up = s.f.get(0x301), m = up && s.flags & 0x20 && depth < 4 ? all.get(up) : undefined, h = m && m !== s ? this.heir(m, all, depth + 1) : null, own = h ? over(h.f, s.f) : s.flags & 0x400 ? s.f : over(s.type === 75 ? this.bare : this.opts, s.f), x = h ? new Map([...h.x, ...s.x]) : s.x; 
    // A place for words that lost its master is empty behind them, whatever the drawing's own shapes start with.
    if (!h && s.place && s.text) for (const [k, bit] of [[0x1bf, 0x10], [0x1ff, 8]]) if (!((s.f.get(k) ?? 0) & bit << 16)) own.set(k, ((own.get(k) ?? 0) & ~bit | bit << 16) >>> 0);
    return { ...s, kids, f: own, x, type: s.type || h?.type || 0 }; }

  async slide(i: number): Promise<Page> {
    const { ref, id } = this.slides[i], s = this.sheet(ref, id); if (!s) throw new Error('This slide could not be read.'); const up = (q: Sheet | null) => q && this.masters.has(q.master) ? this.sheet(this.masters.get(q.master)!, q.master) : null, m = up(s), mm = m && m.kind === 1006 ? up(m) : null;
    const scheme = (s.flags & 2 ? m && m.flags & 2 && mm ? mm.scheme : m?.scheme : s.scheme) ?? s.scheme ?? ['#ffffff', '#000000', '#808080', '#000000', '#bbe0e3', '#333399', '#009999', '#99cc00'], styles: Styles = new Map([...(mm?.styles ?? []), ...(m?.styles ?? []), ...this.base]);
    const all = new Map<number, Sp>(), note = (l: Sp[]) => { for (const q of l) { all.set(q.id, q); if (q.kids) note(q.kids); } }; for (const q of [mm, m, s]) if (q) note(q.shapes);
    const look: Look = { scheme, styles, fonts: this.fonts, marks: this.signs.length ? await this.loadMarks() : undefined, pic: (n, c) => this.pic(n, c) }, p = new Paint(look), foot = s.foot ?? this.foot, num = this.from + i; let o = '';
    const back = (s.flags & 4 ? m && m.flags & 4 && mm?.back ? mm.back : m?.back : s.back) ?? s.back; o += `<rect width="${n2(this.w)}" height="${n2(this.h)}" fill="${scheme[0]}"/>`;
    if (back) { const q = this.heir(back, all), f = await p.fill(q, this.w, this.h, true); if (f.skin) o += f.skin; else if (f.css !== 'none') o += `<rect width="${n2(this.w)}" height="${n2(this.h)}" fill="${f.css}"${f.op < 1 ? ` fill-opacity="${n2(f.op)}"` : ''}/>`; }
    // The date, footer and number stand on the master and show only when the slide asks for them.
    const said = (t: Text, f?: Foot): Text => { const marks = (t as Text & { marks?: [number, string][] }).marks; if (!marks?.length) return t; const r = { ...t, paras: t.paras.map(q => ({ ...q })), runs: t.runs.map(q => ({ ...q })) }; for (const [at, k] of [...marks].sort((a, b) => b[0] - a[0])) { if (at >= r.text.length) continue; const v = k === 'n' ? String(num) : k === 'd' ? f?.date ?? '' : k === 'h' ? f?.head ?? '' : f?.foot ?? '', grow = (l: { n: number }[]) => { let n = 0; for (const q of l) { if (at < n + q.n) { q.n += v.length - 1; return; } n += q.n; } }; r.text = r.text.slice(0, at) + v + r.text.slice(at + 1); grow(r.paras); grow(r.runs); } return r; };
    const say = (l: Sp[], f?: Foot): Sp[] => l.map(q => ({ ...this.heir(q, all), text: q.text && said(q.text, f) })), title = m?.kind === 1006, asked = (k: number | undefined) => { const g = foot?.flags ?? 0; return !(title && this.plainTitle) && (k === 7 ? g & 1 && (g & 2 || foot?.date) : k === 8 ? g & 8 : k === 9 ? g & 32 : false); };
    const under = async (q: Sheet | null) => { if (q) o += await p.all(say(q.shapes.filter(z => z.place === undefined || z.place === 0 || asked(z.place)), foot)); }; if (s.flags & 1) { if (m && m.flags & 1 && mm) await under(mm); await under(m); }
    o += await p.all(say(s.shapes, foot)); this.lost += p.lost; return { w: this.w, h: this.h, svg: page(this.w, this.h, `${p.defs.length ? `<defs>${p.defs.join('')}</defs>` : ''}${o}`) };
  }

  /** What the speaker wrote under the slides. */
  notes(): string { const o: string[] = []; for (let i = 0; i < this.slides.length; i++) { const s = this.at(this.slides[i].ref), a = s && this.find(s, 1007), id = a ? u32(this.d, a.a + 16) : 0, ref = this.noteRefs.get(id), n = ref === undefined ? null : this.sheet(ref, id), t: string[] = [], walk = (l: Sp[]) => { for (const q of l) { if (q.text && (q.text.type === 2 || q.place === 12) && q.text.text.trim()) t.push(q.text.text.replace(/[\r\x0b]/g, '\n').trim()); if (q.kids) walk(q.kids); } }; if (n) walk(n.shapes); if (t.length) o.push(`Slide ${this.from + i}\n\n${t.join('\n\n')}`); } return o.join('\n\n\n'); }
}

export function openPpt(get: (n: string) => Bytes | undefined): Opened {
  const cur = get('Current User'); if (sniffLocked(cur)) throw new Error('This presentation is locked with a password.'); const p = new Ppt(get('PowerPoint Document')!, cur, get('Pictures') ?? new Uint8Array()); p.mend(); if (!p.slides.length) throw new Error('This presentation has no slides.'); let notes = ''; try { notes = p.notes(); } catch { /* only the slides then */ }
  return { view: { kind: 'pages', count: p.slides.length, size: [p.w, p.h] }, page: i => p.slide(i), facts: { Slides: p.slides.length }, also: notes ? [{ name: 'Notes', view: { kind: 'text', text: notes, wrap: true } }] : undefined };
}
