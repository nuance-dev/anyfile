// Visio before 2013: a tree of packed streams, each a list of records.
import { Reader, ascii, concat } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
import { decode } from './letters.ts';
import { ole } from './ole.ts';
import { hex } from './pen.ts';
import { paint, shape, type Cells, type Doc, type Geo, type Shape, type Sheet } from './visio.ts';
interface Ptr { t: number; f: number; at: number; n: number }
interface Rec { t: number; id: number; lv: number; d: Bytes; ids?: number[] }

function unpack(b: Bytes): Uint8Array {
  const w = new Uint8Array(4096); let out = new Uint8Array(Math.max(256, b.length * 4)), n = 0, i = 0; const put = (c: number) => { if (n === out.length) { if (n > 1 << 27) throw new Error('stream too large'); const o = new Uint8Array(n * 2); o.set(out); out = o; } out[n] = w[n & 4095] = c; n++; };
  while (i < b.length) { const f = b[i++]; for (let k = 0; k < 8 && i < b.length; k++) if (f >> k & 1) put(b[i++]); else { if (i + 1 >= b.length) return out.subarray(0, n); const a = b[i++], c = b[i++], o = a | (c & 0xf0) << 4, l = (c & 15) + 3, p = o <= 4078 ? o + 18 : o - 4078; for (let q = 0; q < l; q++) put(w[p + q & 4095]); } }
  return out.subarray(0, n);
}
const GEO: Record<number, string> = { 0x8a: 'MoveTo', 0x8b: 'LineTo', 0x8c: 'ArcTo', 0x8d: 'InfiniteLine', 0x8f: 'Ellipse', 0x90: 'EllipticalArcTo', 0xa5: 'SplineStart', 0xa6: 'SplineKnot', 0xc1: 'PolylineTo', 0xc3: 'NURBSTo' };

class Vsd {
  s: Bytes; ver: number; old: boolean; d: Doc = { colors: [], fonts: new Map(), styles: new Map(), masters: new Map(), pages: [] }; names = new Map<number, string>();
  constructor(s: Bytes) { this.s = s; if (ascii(s, 0, 5) !== 'Visio') throw new Error('not a Visio drawing'); this.ver = s[0x1a]; this.old = this.ver < 6; if (this.ver < 1 || this.ver > 11) throw new Error('unknown version'); }
  ptr(r: Reader): Ptr { if (this.old) { const t = r.u16(), f = r.u16(); r.u32(); return { t, f, at: r.u32(), n: r.u32() }; } const t = r.u32(); r.u32(); const at = r.u32(), n = r.u32(); return { t, f: r.u16(), at, n }; }
  get(p: Ptr): Bytes { const b = this.s.subarray(p.at, p.at + p.n); return p.f & 2 ? unpack(b) : b; }
  kids(p: Ptr, b: Bytes): Ptr[] {
    const sh = p.f & 2 ? 4 : 0, r = new Reader(b), out: Ptr[] = []; if (b.length < 16) return out;
    if (!this.old) { const at = r.seek(sh).u32() + sh - 4; if (at < 0 || at + 12 > b.length) return out; r.seek(at + 4); const n = r.i32(); r.u32(); for (let i = 0; i < n && r.left >= 18; i++) out.push(this.ptr(r)); return out; }
    // The old lists have no fixed place: the longest run that points inside the file is the list.
    let best = 0, from = 0, size = 0; for (let at = sh; at + 18 <= b.length && at < 600; at += 2) { const n = r.seek(at).u16(); if (!n || n > 4000 || at + 2 + 16 * n > b.length) continue; let ok = 0, real = 0; for (let i = 0; i < n; i++) { const q = this.ptr(r); if (!q.t) ok++; else if (q.t > 9 && q.t < 256 && q.f < 256 && q.at >= 36 && q.at + q.n <= this.s.length) { ok++; real++; } } if (real > best && ok >= n * .7) { best = real; from = at + 2; size = n; } }
    r.seek(from); if (best) for (let i = 0; i < size; i++) out.push(this.ptr(r)); return out;
  }
  recs(b: Bytes): Rec[] {
    const out: Rec[] = [], r = new Reader(b); 
    if (this.old) { while (r.left >= 12) { const t = r.u16(), id = r.u16(), lv = r.u8(); r.skip(3); const n = r.u32(); if (t > 0x3ff || n > r.left) break; const d = r.bytes(n); out.push({ t, id, lv, d }); if (lv && t >= 0x64 && t <= 0x76 && n >= 8) { const v = new Reader(d), c = v.seek(n - 4).u16(), end = v.u16(); const parts: [number, number][] = []; for (let i = c - 1; i >= 0; i--) { const at = n - 4 - 4 * (i + 1); if (at < 0) break; const k = v.seek(at).u16(), o = v.u16(); parts.push([k, o + 3 & ~3]); } parts.sort((x, y) => x[1] - y[1]); parts.forEach(([k, o], i) => { if (o < n) out.push({ t: k, id: i, lv: lv + 1, d: d.subarray(o, parts[i + 1]?.[1] ?? Math.max(o, end)) }); }); } } return out; }
    const fits = (at: number) => { if (at === b.length) return true; if (at + 19 > b.length) return b.subarray(at).every(v => !v); const v = new Reader(b, true, at), t = v.u32(); v.skip(8); const n = v.u32(), l = v.u16(); return t > 0 && t < 0x400 && n <= v.left && l < 20; };
    while (r.left >= 19) {
      const t = r.u32(), id = r.u32(), list = r.u32(), n = r.u32(), lv = r.u16(), un = r.u8(); if (t > 0x3ff || n > r.left) break; const q: Rec = { t, id, lv, d: r.bytes(n) }; out.push(q);
      // The order of a list's rows runs on past the end of its record.
      if (list && n >= 32 && t >= 0x64 && t <= 0x76) { const v = new Reader(b, true, r.pos - n + 20), k = v.u32(); q.ids = []; v.skip(8); for (let i = 0; i < k && i < 1e5 && v.left >= 4; i++) q.ids.push(v.u32()); }
      let tail = 0; if (list || [0x71, 0x70, 0x6b, 0x6a, 0x69, 0x66, 0x65, 0x2c].includes(t)) tail += 8; if (this.ver === 11 && (list || (lv === 2 && un === 0x55) || (lv === 2 && un === 0x54 && t === 0xaa) || (lv === 3 && un !== 0x50 && un !== 0x54))) tail += 4; if ([0x1f, 0xc9, 0x2d, 0xd1].includes(t)) tail = 0;
      if (!fits(r.pos + tail)) tail = [0, 4, 8, 12, 16].find(k => fits(r.pos + k)) ?? tail; r.pos += tail;
    } return out;
  }
  str(b: Bytes) { let e = b.length; if (this.ver === 11) { e &= ~1; let s = ''; for (let i = 0; i < e; i += 2) { const c = b[i] | b[i + 1] << 8; if (!c) break; s += String.fromCharCode(c); } return s; } const z = b.indexOf(0); if (z >= 0) e = z; return decode(b.subarray(0, e)); }

  run() {
    const r = new Reader(this.s, true, 0x24), top = this.ptr(r); for (const p of this.kids(top, this.get(top))) {
      try {
        const b = this.get(p); if (p.t === 0x16) { const o = p.f & 2 ? 6 : 2; for (let i = 0; i < b[o] && o + 6 + i * 4 <= b.length; i++) this.d.colors[i] = hex(b[o + 2 + i * 4], b[o + 3 + i * 4], b[o + 4 + i * 4]); }
        else if (p.t === 0x18) this.recs(b).forEach(q => { if (q.t === 0x19) this.d.fonts.set(String(q.id), this.str(q.d.subarray(4))); }); else if (p.t === 0xd8) this.kids(p, b).forEach((q, i) => { if (q.t === 0xd7) this.d.fonts.set(String(i), this.str(this.get(q).subarray(q.f & 2 ? 8 : 4))); });
        else if (p.t === 0x1a) for (const s of this.shapes(this.recs(b), 0x4a)) this.d.styles.set(s.id, s);
        else if (p.t === 0x32 && !this.old) this.kids(p, b).forEach((q, i) => { if (q.t === 0x33) this.names.set(i, this.str(this.get(q).subarray(q.f & 2 ? 8 : 4))); });
        else if (p.t === 0x1d) this.kids(p, b).forEach((q, i) => { if (q.t === 0x1e) try { this.d.masters.set(i, this.master(q, i)); } catch { /* left out */ } });
        else if (p.t === 0x27) { const names = new Map<number, number>(), l = this.kids(p, b); for (const q of l) if (q.t === 0xc9 && !this.old) { const v = new Reader(this.get(q), true, q.f & 2 ? 4 : 0), n = v.u32(); for (let i = 0; i < n && v.left >= 13; i++) { const a = v.u32(); v.u32(); names.set(v.u32(), a); v.u8(); } } l.forEach((q, i) => { if (q.t === 0x15) { const s = this.sheet(this.recs(this.get(q)), i); s.name = names.has(i) ? String(names.get(i)) : undefined; this.d.pages.push(s); } }); }
      } catch { /* one damaged part leaves the rest */ }
    }
    for (const p of this.d.pages) { if (p.name !== undefined) p.name = this.names.get(+p.name); const q = this.d.pages.find(o => o.id === p.back); if (q) q.isBack = true; } return this.d;
  }
  master(p: Ptr, id: number): Sheet { const b = this.get(p), all: Rec[] = []; this.kids(p, b).forEach((q, i) => { if (q.t < 0x46 || q.t > 0x4e) return; const l = this.recs(this.get(q)); if (l.length) all.push({ ...l[0], id: i, lv: 1 }, ...l.slice(1).map(x => ({ ...x, lv: x.lv + 1 }))); }); return this.sheet(all, id); }
  sheet(l: Rec[], id: number): Sheet {
    const out: Sheet = { id, c: {}, layers: new Map(), shapes: [] }, all = this.shapes(l), page = all.find(s => s.type === 'Page'), by = new Map(all.filter(s => s !== page).map(s => [s.id, s])), up = new Set<Shape>(); const h = l.find(r => r.t === 0x15); if (h) { const v = new Reader(h.d), b = this.old ? v.u16() : v.seek(8).u32(); if (b < 0xffff) out.back = b; }
    let n = 0; for (const r of l) if (r.t === 0xa8) { const v = r.d[this.old ? 6 : 14]; out.layers.set(n++, { Visible: v ? '1' : '0' }); }
    const put = (s: Shape, to: Shape[]) => { if (up.has(s)) return; up.add(s); to.push(s); }; if (page) { out.c = page.c; for (const i of this.order.get(page) ?? []) { const s = by.get(i); if (s) put(s, out.shapes); } }
    for (const s of by.values()) { for (const i of this.order.get(s) ?? []) { const k = by.get(i); if (k && k !== s) put(k, s.kids); } } for (const s of by.values()) if (!up.has(s)) { const p = by.get(this.above.get(s) ?? 0); let q = p, d = 0; while (q && q !== s && d++ < 50) q = by.get(this.above.get(q) ?? 0); put(s, p && p !== s && q !== s ? p.kids : out.shapes); }
    return out;
  }
  private order = new Map<Shape, number[]>(); private above = new Map<Shape, number>();
  shapes(l: Rec[], only = 0): Shape[] {
    const out: Shape[] = []; let s: Shape | null = null, g: Geo | null = null, gi = -1, sort: number[] = [], cp = 0, pp = 0; let runs: [number, number, 'cp' | 'pp', number][] = [], text: string | null = null, names = new Map<number, string>(), fields: number[] = [], data: [number, number[]][] = [];
    const done = () => {
      if (!s) return; if (text !== null) { let f = 0; const t = text; const cuts: [number, 'cp' | 'pp', number][] = []; for (const kind of ['cp', 'pp'] as const) { let at = 0; for (const [i, n, k] of runs.sort((a, b) => a[3] - b[3])) if (k === kind) { cuts.push([at, k, i]); if (!n) break; at += n; } } cuts.sort((a, b) => a[0] - b[0]); const fill = (x: string) => x.replace(/\ufffc/g, () => names.get(fields[f++]) ?? ''); s.text = []; let at = 0; for (const [n, k, i] of cuts) { if (n > t.length) break; if (n > at) s.text.push(fill(t.slice(at, n))); at = Math.max(at, n); s.text.push({ [k]: i }); } s.text.push(fill(t.slice(at))); }
      for (const [, q] of s.geos) for (const [, r] of q.rows) if (r.c.E?.startsWith('#')) { const d = data.find(x => x[0] === +r.c.E.slice(1)); r.c.E = r.c.A2 = d ? `(${d[1].join(',')})` : ''; if (r.t === 'PolylineTo') r.c.A = r.c.E; } out.push(s);
    };
    for (const { t, id, d, ids } of l) {
      if (t === 0x46 || t === 0x47 || t === 0x48 || t === 0x4a || t === 0x4d || t === 0x4e || t === 0x4f) {
        done(); s = null; g = null; runs = []; text = null; names = new Map(); fields = []; data = []; cp = pp = 0; gi = -1; if (only && t !== only) continue; s = shape(id); s.type = t === 0x46 ? 'Page' : t === 0x47 ? 'Group' : t === 0x4d ? 'Guide' : t === 0x4e ? 'Foreign' : 'Shape'; const v = new Reader(d), u = (at: number) => { if (at + 4 > d.length) return undefined; const n = this.old ? v.seek(at).u16() : v.seek(at).u32(); return n >= (this.old ? 0xffff : 0xfffffff0) ? undefined : n; };
        const [a, m, i, x, y, z] = this.old ? [2, 6, 8, 10, 12, 14] : [10, 18, 26, 34, 42, 50]; this.above.set(s, u(a) ?? 0); s.master = u(m); s.inner = s.master === undefined ? undefined : u(i); s.ls = u(x); s.fs = u(y); s.ts = u(z); continue;
      }
      if (!s) continue; const v = new Reader(d), c = s.c, B = () => String(v.u8()), F = () => { v.u8(); return String(v.f64()); }, col = () => { if (this.old) return String(v.u8()); v.u8(); const h = hex(v.u8(), v.u8(), v.u8()); tr = v.u8() / 255; return h; }; let tr = 0;
      try {
        if (t >= 0x64 && t <= 0x76) { sort = ids ?? []; if (t === 0x6c) { gi++; g = { whole: true, c: {}, rows: new Map() }; s.geos.set(gi, g); } continue; }
        const ix = sort.includes(id) ? sort.indexOf(id) : id + sort.length;
        if (t === 0x9b) { for (const k of ['PinX', 'PinY', 'Width', 'Height', 'LocPinX', 'LocPinY', 'Angle']) c[k] = F(); c.FlipX = B(); c.FlipY = B(); }
        else if (t === 0x9c) for (const k of ['TxtPinX', 'TxtPinY', 'TxtWidth', 'TxtHeight', 'TxtLocPinX', 'TxtLocPinY', 'TxtAngle']) c[k] = F();
        else if (t === 0x85) { c.LineWeight = F(); c.LineColor = col(); c.LineColorTrans = String(tr); c.LinePattern = B(); c.Rounding = F(); c.EndArrowSize = B(); c.BeginArrow = B(); c.EndArrow = B(); c.LineCap = B(); c.BeginArrowSize = B(); }
        else if (t === 0x86) { c.FillForegnd = col(); c.FillForegndTrans = String(tr); c.FillBkgnd = col(); c.FillBkgndTrans = String(tr); c.FillPattern = B(); c.ShdwForegnd = col(); c.ShdwForegndTrans = String(tr); col(); c.ShdwPattern = B(); }
        else if (t === 0x87) { c.LeftMargin = F(); c.RightMargin = F(); c.TopMargin = F(); c.BottomMargin = F(); c.VerticalAlign = B(); if (this.old) c.TextBkgnd = B(); else { const n = d[v.pos], h = col(); c.TextBkgnd = n ? h : '0'; c.TextBkgndTrans = String(tr); } F(); c.TextDirection = B(); }
        else if (t === 0x92) { for (const k of ['PageWidth', 'PageHeight', 'ShdwOffsetX', 'ShdwOffsetY', 'PageScale', 'DrawingScale']) c[k] = F(); }
        else if (t === 0xa4) c.HideText = d[0] & 32 ? '1' : '0'; else if (t === 0xbe) c.DisplayMode = String(d[1]);
        else if (t === 0xa7) { const at = d.indexOf(0x60, 6); if (at > 0) c.LayerMember = this.ver === 11 ? this.str(d.subarray(at + 2)) : this.str(d.subarray(at + 2, at + 2 + d[at + 1])); }
        else if (t === 0x94) { const n = this.old ? v.u16() : v.u32(), q: Cells = { Font: String(v.u16()) }; q.Color = col(); q.ColorTrans = String(tr); q.Style = B(); q.Case = B(); q.Pos = B(); v.skip(3); q.Size = F(); s.chars.set(cp, q); runs.push([cp++, n, 'cp', ix]); }
        else if (t === 0x95) { const n = this.old ? v.u16() : v.u32(), q: Cells = {}; for (const k of ['IndFirst', 'IndLeft', 'IndRight', 'SpLine', 'SpBefore', 'SpAfter']) q[k] = F(); q.HorzAlign = B(); if (!this.old) q.Bullet = B(); s.paras.set(pp, q); runs.push([pp++, n, 'pp', ix]); }
        else if (t === 0x83) { const n = this.old ? v.u16() : v.u32(), o = this.order.get(s) ?? []; o[ix] = n; this.order.set(s, o); }
        else if (t === 0x0e) text = this.str(d.subarray(8)); else if (t === 0x2d) names.set(id, this.str(d)); else if (t === 0xa1) fields.push(d[7] === 0xe8 ? v.seek(8).i32() : -1);
        else if (t === 0x98) { c.ImgOffsetX = F(); c.ImgOffsetY = F(); c.ImgWidth = F(); c.ImgHeight = F(); } else if (t === 0x0c) { if (d.length > 16) s.pic = { kind: '', data: d.slice() }; } else if (t === 0x1f) { const b = s.pic?.kind === 'ole' ? concat([s.pic.data, d]) : d.slice(); s.pic = { kind: 'ole', data: b }; }
        else if (t === 0x89 && g) { g.c.NoFill = String(d[0] & 1); g.c.NoLine = String(d[0] >> 1 & 1); g.c.NoShow = String(d[0] >> 2 & 1); }
        else if (GEO[t] && g) {
          const q: Cells = {}; if (t !== 0xc1 || d.length > 17) { q.X = F(); q.Y = F(); } const more = { 0x8c: 'A', 0x8d: 'AB', 0x8f: 'ABCD', 0x90: 'ABCD' }[t] ?? ''; for (const k of more) q[k] = F();
          if (t === 0xa5) { q.A = String(v.f64()); q.B = String(v.f64()); q.C = String(v.f64()); q.D = B(); } if (t === 0xa6) q.A = String(v.f64()); if (t === 0xc3) { q.A = String(v.f64()); q.B = String(v.f64()); q.C = String(v.f64()); q.D = String(v.f64()); } if (t === 0xc3 || t === 0xc1) { q.E = numbers(d.subarray(v.pos), t === 0xc3) ?? (d[v.pos] === 0x8a ? `#${new Reader(d, true, v.pos + 4).u32()}` : ''); if (t === 0xc1 && q.E[0] === '(') q.A = q.E; }
          g.rows.set(ix, { t: GEO[t], c: q });
        } else if (t === 0xd1 && (d[0] === 0x80 || d[0] === 0x82)) { v.skip(16); const o = d[0] === 0x82 ? [v.f64(), v.u16()] : []; o.push(v.u8(), v.u8()); const n = v.u32(), w = d[0] === 0x82 ? 4 : 2; for (let i = 0; i < n * w && v.left >= 8; i++) o.push(v.f64()); data.push([id, o]); }
      } catch { /* a short record keeps what it had */ }
    } done(); return out;
  }
}
/** The numbers of a NURBS or POLYLINE formula, kept in the row itself. */
function numbers(b: Bytes, nurbs: boolean): string | null {
  const v = new Reader(b); for (let at = 0; at + 24 < b.length && at < 40; at++) { try { v.seek(at); const o: number[] = []; if (nurbs) { const k = v.f64(), d = v.u16(); if (!(k > 0 && k < 1e6 && d > 0 && d < 10)) continue; o.push(k, d); } const x = v.u8(), y = v.u8(), n = v.u32(), w = nurbs ? 4 : 2; if (x > 1 || y > 1 || n < 1 || n * w * 8 > v.left) continue; o.push(x, y); for (let i = 0; i < n * w; i++) o.push(v.f64()); if (o.every(q => Number.isFinite(q) && Math.abs(q) < 1e6)) return `(${o.join(',')})`; } catch { /* try the next place */ } } return null;
}
export async function vsd(b: Bytes, stencil: boolean): Promise<Page[]> {
  let s = b; if (b[0] === 0xd0 && b[1] === 0xcf) { const f = ole(b).get('VisioDocument'); if (!f) throw new Error('no drawing inside'); s = f(); } const d = new Vsd(s).run();
  const pic = (l: Shape[]) => { for (const x of l) { if (x.pic?.kind === 'ole') { try { const f = ole(x.pic.data), e = [...f].find(([n]) => /^.Ole.*Pres/i.test(n))?.[1](); x.pic = undefined; if (e) { const at = ascii(e, 0, Math.min(e.length, 400)).search(/\x01\x00\x09\x00\x00/); const em = ascii(e, 0, Math.min(e.length, 400)).indexOf(' EMF'); if (em >= 40) x.pic = { kind: '', data: e.slice(em - 40) }; else if (at >= 0) x.pic = { kind: '', data: e.slice(at) }; } } catch { x.pic = undefined; } } pic(x.kids); } }; for (const p of [...d.pages, ...d.masters.values()]) pic(p.shapes);
  return paint(d, stencil);
}
