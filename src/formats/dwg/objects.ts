import type { Bytes } from '../../core/types.ts';
import { Bits, type Colour, type P2, type P3 } from './bits.ts';
import { type Class, classes, container, type Container, objectMap, strings } from './file.ts';

const TYPES: Record<number, string> = { 1: 'TEXT', 2: 'ATTRIB', 3: 'ATTDEF', 4: 'BLOCK', 5: 'ENDBLK', 6: 'SEQEND', 7: 'INSERT', 8: 'MINSERT', 10: 'VERTEX', 11: 'VERTEX3', 12: 'VERTEX3', 13: 'VERTEX3', 14: 'FACE', 15: 'POLYLINE', 16: 'POLYLINE3', 17: 'ARC', 18: 'CIRCLE', 19: 'LINE', 20: 'DIM0', 21: 'DIM1', 22: 'DIM2', 23: 'DIM3', 24: 'DIM4', 25: 'DIM5', 26: 'DIM6', 27: 'POINT', 28: '3DFACE', 29: 'PFACE', 30: 'MESH', 31: 'SOLID', 32: 'SOLID', 33: 'SHAPE', 34: 'VIEWPORT', 35: 'ELLIPSE', 36: 'SPLINE', 37: 'REGION', 38: 'REGION', 39: 'REGION', 40: 'RAY', 41: 'XLINE', 42: 'DICTIONARY', 43: 'OLEFRAME', 44: 'MTEXT', 45: 'LEADER', 46: 'TOLERANCE', 47: 'MLINE', 48: 'BLOCKS', 49: 'BLOCK_RECORD', 50: 'LAYERS', 51: 'LAYER', 53: 'STYLE', 57: 'LTYPE', 65: 'VPORT', 69: 'DIMSTYLE', 73: 'MLINESTYLE', 74: 'OLE2FRAME', 77: 'LWPOLYLINE', 78: 'HATCH', 82: 'LAYOUT', 0x1f2: 'PROXY' };
const NAMES: Record<string, string> = { ACAD_TABLE: 'TABLE', MULTILEADER: 'MLEADER', ARC_DIMENSION: 'DIM7', LARGE_RADIAL_DIMENSION: 'DIM8', ACAD_PROXY_ENTITY: 'PROXY', MESH: 'SUBDMESH' };

/** What every drawn thing has. The rest of its fields sit beside these, by the name of its type. */
export interface Ent { t: string; h: number; mode: number; owner: number; xdic: number; color: Colour; lscale: number; lt: number; ltype: number; layer: number; hidden: boolean; alpha?: number; next: number; graphic?: Bytes; [k: string]: any }
export interface Rec { t: string; h: number; name?: string; [k: string]: any }
export interface Path { flags: number; closed?: boolean; pts?: [number, number, number][]; segs?: any[] }

export class Drawing {
  readonly c: Container; readonly map: Map<number, number>; readonly classes: Class[]; readonly v: number;
  private recs = new Map<number, Rec | null>(); private ents = new Map<number, Ent | null>(); private kids: Map<number, number[]> | null = null; private kinds = new Map<number, string>();
  /** Things that could not be read, by type. */
  bad = new Map<string, number>(); vars: Record<string, number> = {};
  constructor(b: Bytes) { this.c = container(b); this.v = this.c.v; this.map = objectMap(this.c.handles); if (!this.map.size) throw new Error('no objects'); this.classes = classes(this.c); try { header(this.c, this.vars); } catch { /* what was read is kept */ } }

  /** The start of an object: its type, its handle, and where its parts are. */
  private start(h: number): { r: Bits; t: string; size: number; eed: string[]; port?: number[] } | null {
    const at = this.map.get(h), o = this.c.objects, v = this.v; if (at === undefined || at < 0 || at + 4 > o.length) return null;
    let p = at, size = o[p] | o[p + 1] << 8; p += 2; if (size & 0x8000) { size = (size & 0x7fff) + (o[p] | o[p + 1] << 8) * 0x8000; p += 2; } let hb = 0; if (v >= 2010) { let k = 1, c; do { c = o[p++]; hb += (c & 127) * k; k *= 128; } while (c & 128); } if (size < 2 || p + size > o.length || hb > size * 8) return null;
    const b = o.subarray(p, p + size), r = new Bits(b, v, this.c.text); let n; if (v >= 2010) { const k = r.BB(); n = k === 0 ? r.RC() : k === 1 ? r.RC() + 0x1f0 : r.RS(); } else n = r.BS();
    let end = -1; if (v >= 2010) end = size * 8 - hb; else if (v >= 2000) end = r.RL(); if (end >= 0) this.split(r, end);
    const cls = n >= 500 ? this.classes[n - 500] : undefined, t = TYPES[n] ?? (cls ? NAMES[cls.name] ?? cls.name : `#${n}`), own = r.H(), eed: string[] = []; let port: number[] | undefined; if (own !== h && own) r.ref = own; r.ref = h; if (r.h !== r) r.h.ref = h;
    for (let guard = 0; guard < 1000; guard++) { const k = r.BS(); if (!k) break; r.H(); const from = r.p; if (t === 'STYLE' && r.RC() === 0) { let s = ''; if (v >= 2007) { const m = r.RS(); for (let i = 0; i < m && i < k / 2; i++) s += String.fromCharCode(r.RS()); } else { const m = r.RC(); r.RS(); for (let i = 0; i < m && i < k; i++) s += String.fromCharCode(r.RC()); } eed.push(s); } if (t === 'VIEWPORT' && v < 2000 && k > 100) { r.p = from; port = numbers(r, from + k * 8); } r.p = from; r.skip(k * 8); }
    return { r, t, size, eed, port };
  }
  private split(r: Bits, end: number) { if (end > r.b.length * 8) throw new RangeError('past the end'); r.h = new Bits(r.b, r.v, r.text, end); r.h.ref = r.ref; if (this.v >= 2007) strings(r, end); else r.end = end; }
  kind(h: number) { let k = this.kinds.get(h); if (k === undefined) { k = ''; try { const s = this.start(h); if (s) { k = s.t; if (/^#/.test(k) && s.r.v) k = ''; } } catch { /* unreadable */ } this.kinds.set(h, k); } return k; }
  private isEnt(t: string) { return ENT.has(t) || this.classes.some(c => c?.entity && (NAMES[c.name] ?? c.name) === t); }

  /** A thing that can be drawn, or null. */
  ent(h: number): Ent | null {
    let e = this.ents.get(h); if (e !== undefined) return e; e = null; let t = '';
    try { const s = this.start(h); if (s) { t = s.t; if (this.isEnt(t)) { e = this.entity(h, s.r, t, s.size); const q = s.port; if (q && q.length > 10) { e.target = q.slice(1, 4); e.dir = q.slice(4, 7); e.twist = q[7]; e.view = q[8]; e.centre = [q[9], q[10]]; e.flags = 0; e.frozen = []; } } } } catch { if (t) this.bad.set(t, (this.bad.get(t) ?? 0) + 1); }
    this.ents.set(h, e); return e;
  }
  private entity(h: number, r: Bits, t: string, size: number): Ent {
    const v = this.v, e = { t, h, xdic: 0, owner: 0, next: 0 } as unknown as Ent; if (r.B()) { const n = v >= 2010 ? r.BLL() : r.RL(); if (n > size) throw new RangeError('bad graphic'); const g = new Uint8Array(n); for (let i = 0; i < n; i++) g[i] = r.RC(); e.graphic = g; }
    if (v < 2000) this.split(r, r.RL()); e.mode = r.BB(); const reactors = r.BL(); const nodic = v >= 2004 ? r.B() : 0; if (v >= 2013) e.ds = !!r.B(); let lt = 0; if (v < 2000) lt = r.B() ? 0 : 3; const nolinks = v < 2004 ? r.B() : 1, c = r.ENC(); e.color = c; e.alpha = c.alpha; e.lscale = r.BD(); let plot = 0, mat = 0, vs = 0;
    if (v >= 2000) { lt = r.BB(); plot = r.BB(); } if (v >= 2007) { mat = r.BB(); r.RC(); } if (v >= 2010) vs = r.B() + r.B() + r.B(); e.hidden = !!(r.BS() & 1); if (v >= 2000) r.RC(); e.lt = lt;
    const hs = r.h; if (e.mode === 0) e.owner = hs.H(); if (reactors < 0 || reactors > size) throw new RangeError('bad count'); for (let i = 0; i < reactors; i++) hs.H(); if (!nodic) e.xdic = hs.H();
    if (v < 2000) { e.layer = hs.H(); e.ltype = lt === 3 ? hs.H() : 0; if (!nolinks) { hs.H(); e.next = hs.H(); } else e.next = h + 1; }
    else { if (v < 2004) { if (!nolinks) { hs.H(); e.next = hs.H(); } else e.next = h + 1; } if (c.book) e.book = hs.H(); e.layer = hs.H(); e.ltype = lt === 3 ? hs.H() : 0; if (mat === 3) hs.H(); if (plot === 3) hs.H(); for (let i = 0; i < vs; i++) hs.H(); }
    try { body(e, r, v); } catch (x) { if (!e.graphic) throw x; e.t = 'PROXY'; } return e;
  }

  /** A row of a table or another thing that is not drawn itself. */
  rec(h: number): Rec | null {
    let o = this.recs.get(h); if (o !== undefined) return o; o = null; this.recs.set(h, null);
    try { const s = this.start(h); if (s && !this.isEnt(s.t)) { const { r } = s, v = this.v; if (v < 2000) this.split(r, r.RL()); const n = r.BL(), nodic = v >= 2004 ? r.B() : 0; if (v >= 2013) r.B(); o = { t: s.t, h }; const hs = r.h; o.owner = hs.H(); if (n < 0 || n > s.size) throw new RangeError('bad count'); for (let i = 0; i < n; i++) hs.H(); o.xdic = nodic ? 0 : hs.H(); if (s.eed.length) o.eed = s.eed; record(o, r, v); } } catch { /* what was read is kept */ }
    this.recs.set(h, o); return o;
  }
  all(t: string): Rec[] { const out = []; for (const h of this.map.keys()) if (this.kind(h) === t) { const o = this.rec(h); if (o) out.push(o); } return out; }

  /** What stands inside a block, an insert or a polyline, in drawing order. */
  inside(h: number): number[] {
    if (!this.kids) { this.kids = new Map(); const model = this.space('*MODEL_SPACE'), paper = this.paper(); for (const k of this.map.keys()) { if (!this.isEnt(this.kind(k))) continue; const e = this.ent(k); if (!e) continue; const o = e.mode === 2 ? model : e.mode === 1 ? paper : e.owner; const l = this.kids.get(o); if (l) l.push(k); else this.kids.set(o, [k]); } }
    return this.kids.get(h) ?? [];
  }
  /** The same, by the order the owner states, when that order is whole. */
  ordered(h: number, owned?: number[], first?: number): number[] {
    const all = this.inside(h); if (all.length < 2) return all; let list = owned; if (!list?.length && first) { list = []; const seen = new Set<number>(); let k = first; while (k && !seen.has(k) && list.length <= all.length) { seen.add(k); list.push(k); k = this.ent(k)?.next ?? 0; } }
    if (!list?.length) return all; const has = new Set(all), out = list.filter(k => has.delete(k)); return [...out, ...has];
  }
  /** The paper that was open when the file was saved: several share one name, and its things say only that they lie on it. */
  private paper() { const all = this.all('BLOCK_RECORD').filter(b => /^\*paper_space$/i.test(b.name ?? '')); return (all.find(b => { const k = b.owned?.[0] || b.first; return k && this.ent(k)?.mode === 1; }) ?? all[0])?.h ?? -1; }
  private spaces: Map<string, number> | null = null;
  space(name: string) { if (!this.spaces) { this.spaces = new Map(); for (const b of this.all('BLOCK_RECORD')) if (b.name && !this.spaces.has(b.name.toUpperCase())) this.spaces.set(b.name.toUpperCase(), b.h); } return this.spaces.get(name) ?? -1; }
}
/** The numbers in the extra data of an old viewport, which hold its view. */
function numbers(r: Bits, end: number): number[] {
  const o: number[] = []; while (r.p < end) { const c = r.RC(); if (c === 0) { const n = r.RC(); r.RS(); r.skip(n * 8); } else if (c === 2) r.RC(); else if (c === 3 || c === 5) r.skip(64); else if (c === 4) r.skip(r.RC() * 8); else if (c >= 10 && c < 16) o.push(r.RD(), r.RD(), r.RD()); else if (c >= 40 && c < 43) o.push(r.RD()); else if (c === 70) o.push(r.RS()); else if (c === 71) o.push(r.RL()); else break; } return o;
}
const ENT = new Set('TEXT ATTRIB ATTDEF BLOCK ENDBLK SEQEND INSERT MINSERT VERTEX VERTEX3 FACE POLYLINE POLYLINE3 ARC CIRCLE LINE DIM0 DIM1 DIM2 DIM3 DIM4 DIM5 DIM6 DIM7 DIM8 POINT 3DFACE PFACE MESH SOLID SHAPE VIEWPORT ELLIPSE SPLINE REGION RAY XLINE OLEFRAME MTEXT LEADER TOLERANCE MLINE OLE2FRAME LWPOLYLINE HATCH PROXY TABLE MLEADER IMAGE WIPEOUT'.split(' '));

/* Tables */
function named(o: Rec, r: Bits) { o.name = r.T(); if (r.v >= 2007) r.BS(); else { r.B(); r.BS(); r.B(); } }
function record(o: Rec, r: Bits, v: number) {
  const hs = r.h;
  switch (o.t) {
    case 'LAYER': { named(o, r); if (v < 2000) { o.frozen = r.B(); o.off = !!r.B(); r.B(); r.B(); } else { const f = r.BS(); o.frozen = f & 1; o.off = !!(f & 2); } o.color = r.CMC(); if (v < 2000 && o.color.aci < 0) { o.off = true; o.color.aci = -o.color.aci; } hs.H(); if (v >= 2000) hs.H(); if (v >= 2007) hs.H(); o.ltype = hs.H(); break; }
    case 'STYLE': named(o, r); o.vertical = r.B(); o.shape = r.B(); o.height = r.BD(); o.width = r.BD(); o.oblique = r.BD(); r.RC(); r.BD(); o.font = r.T(); o.big = r.T(); break;
    case 'LTYPE': { named(o, r); r.T(); o.length = r.BD(); r.RC(); const n = r.RC(); o.dashes = []; for (let i = 0; i < n; i++) { const d = r.BD(), code = r.BS(), x = r.RD(), y = r.RD(), scale = r.BD(), turn = r.BD(), flag = r.BS(); o.dashes.push({ d, code, x, y, scale, turn, flag }); } const words = n && (v < 2007 || o.dashes.some((d: any) => d.flag & 2)) ? v < 2007 ? 256 : 512 : 0; if (words) { const b = new Uint8Array(words); for (let i = 0; i < words; i++) b[i] = r.RC(); for (const d of o.dashes) if (d.flag & 2 && v >= 2007 || d.flag & 4) { let s = ''; if (v >= 2007) for (let i = d.code * 2; i + 1 < words && (b[i] || b[i + 1]); i += 2) s += String.fromCharCode(b[i] | b[i + 1] << 8); else for (let i = d.code; i < words && b[i]; i++) s += String.fromCharCode(b[i]); d.text = s; } } hs.H(); for (const d of o.dashes) d.style = hs.H(); break; }
    case 'BLOCK_RECORD': { named(o, r); r.B(); r.B(); o.xref = r.B(); o.overlay = r.B(); if (v >= 2000) r.B(); const n = v >= 2004 ? r.BL() : 0; o.base = r.P3(); o.path = r.T(); let ins = 0; if (v >= 2000) { while (r.RC()) ins++; r.T(); const k = r.BL(); r.skip(k * 8); } if (v >= 2007) { r.BS(); r.B(); r.RC(); } hs.H(); hs.H(); if (v < 2004) { if (!o.xref && !o.overlay) { o.first = hs.H(); hs.H(); } } else { o.owned = []; for (let i = 0; i < n && hs.p < hs.end; i++) o.owned.push(hs.H()); } hs.H(); if (v >= 2000) { for (let i = 0; i < ins; i++) hs.H(); o.layout = hs.H(); } break; }
    case 'DIMSTYLE': named(o, r); if (v < 2000) { r.skip(11); r.RC(); r.RC(); r.B(); r.B(); r.RC(); r.RC(); r.RC(); r.B(); r.RC(); r.RC(); r.RC(); r.RC(); for (let i = 0; i < 6; i++) r.BS(); } else { r.T(); r.T(); } o.scale = r.BD(); o.arrow = r.BD(); for (let i = 0; i < 7; i++) r.BD(); if (v >= 2007) { r.BD(); r.BD(); r.BS(); r.CMC(); } if (v >= 2000) { r.skip(6); r.BS(); r.BS(); r.BS(); } if (v >= 2007) r.BS(); o.text = r.BD(); break;
    case 'MLINESTYLE': { o.name = r.T(); r.T(); o.flags = r.BS(); o.fill = r.CMC(); r.BD(); r.BD(); const n = r.RC(); o.lines = []; for (let i = 0; i < n; i++) { const at = r.BD(), color = r.CMC(); let lt = 0; if (v >= 2018) lt = hs.H(); else r.BS(); o.lines.push({ at, color, ltype: lt }); } break; }
    case 'DICTIONARY': case 'ACDBDICTIONARYWDFLT': { const n = r.count(); if (v === 14) r.RC(); if (v >= 2000) { r.BS(); r.RC(); } o.items = {}; const keys = []; for (let i = 0; i < n; i++) keys.push(r.T()); for (const k of keys) o.items[k] = hs.H(); break; }
    case 'SPATIAL_FILTER': { const n = r.BS(); o.pts = []; for (let i = 0; i < n; i++) o.pts.push(r.P2()); o.normal = r.P3(); o.origin = r.P3(); r.BS(); if (r.BS()) r.BD(); if (r.BS()) r.BD(); o.inverse = []; for (let i = 0; i < 12; i++) o.inverse.push(r.BD()); o.clip = []; for (let i = 0; i < 12; i++) o.clip.push(r.BD()); break; }
    case 'SORTENTSTABLE': { const n = r.count(8); const s = []; for (let i = 0; i < n; i++) s.push(r.H()); o.block = hs.H(); o.order = new Map(s.map(k => [hs.H(), k])); break; }
    case 'DBCOLOR': o.color = r.CMC(); break;
    case 'IMAGEDEF': r.BL(); o.size = r.P2(); o.path = r.T(); break;
    case 'VPORT': { named(o, r); o.height = r.BD(); o.width = r.BD(); o.centre = r.P2(); o.target = r.P3(); o.dir = r.P3(); o.twist = r.BD(); break; }
    case 'LAYOUT': {
      r.T(); r.T(); o.flags = r.BS(); o.margin = [r.BD(), r.BD(), r.BD(), r.BD()]; o.paper = [r.BD(), r.BD()]; r.T(); o.origin = [r.BD(), r.BD()]; o.units = r.BS(); o.turn = r.BS(); o.plot = r.BS(); o.window = [...r.D2(), ...r.D2()]; if (v < 2004) r.T(); o.real = r.BD(); o.drawn = r.BD(); r.T(); o.fit = r.BS() === 0 && !!(o.flags & 16); r.BD(); r.D2(); if (v >= 2004) { r.BS(); r.BS(); r.BS(); }
      o.name = r.T(); o.tab = r.BL(); r.BS(); r.P3(); o.min = r.P2(); o.max = r.P2(); r.P3(); r.P3(); r.P3(); r.BD(); r.BS(); o.lo = r.P3(); o.hi = r.P3(); if (v >= 2004) { try { r.RL(); } catch { /* early 2004 files end before the count */ } hs.H(); } if (v >= 2007) hs.H(); o.block = hs.H(); break;
    }
  }
}

/* Drawn things */
const bits3 = (r: Bits): P3 => r.P3();
function text(e: Ent, r: Bits, v: number) {
  if (v < 2000) { e.z = r.BD(); e.p = r.P2(); e.q = r.P2(); e.n = r.P3(); r.BD(); e.oblique = r.BD(); e.turn = r.BD(); e.height = r.BD(); e.wide = r.BD(); e.s = r.T(); e.gen = r.BS(); e.ha = r.BS(); e.va = r.BS(); return; }
  const f = r.RC(); e.z = f & 1 ? 0 : r.RD(); e.p = r.P2(); e.q = f & 2 ? e.p : [r.DD(e.p[0]), r.DD(e.p[1])]; e.n = r.BE(); r.BT(); e.oblique = f & 4 ? 0 : r.RD(); e.turn = f & 8 ? 0 : r.RD(); e.height = r.RD(); e.wide = f & 16 ? 1 : r.RD(); e.s = r.T(); e.gen = f & 32 ? 0 : r.BS(); e.ha = f & 64 ? 0 : r.BS(); e.va = f & 128 ? 0 : r.BS();
}
function mtext(e: Ent, r: Bits, v: number) {
  e.p = r.P3(); e.n = r.P3(); e.x = r.P3(); e.width = r.BD(); if (v >= 2007) r.BD(); e.height = r.BD(); e.attach = r.BS(); e.flow = r.BS(); e.eh = r.BD(); e.ew = r.BD(); e.s = r.T(); e.style = r.ref_();
  if (v >= 2000) { e.gapKind = r.BS(); e.gap = r.BD(); r.B(); } if (v >= 2004) { const f = r.BL(); if (f & 1 || v >= 2018 && f & 16) { e.maskScale = r.BD(); e.mask = r.CMC(); r.BL(); e.back = f; } }
  if (v >= 2018 && !r.B()) { r.BS(); r.B(); r.ref_(); r.BL(); r.P3(); r.P3(); r.BD(); r.BD(); r.BD(); r.BD(); const k = r.BS(); if (k) { const n = r.BL(); e.column = r.BD(); e.gutter = r.BD(); const auto = r.B(); r.B(); e.columns = []; if (!auto && k === 2) for (let i = 0; i < n && i < 1000; i++) e.columns.push(r.BD()); else e.columnCount = n; } }
}
function insert(e: Ent, r: Bits, v: number, many: boolean) {
  e.p = r.P3(); if (v < 2000) e.scale = r.P3(); else { const f = r.BB(); if (f === 3) e.scale = [1, 1, 1]; else if (f === 1) e.scale = [1, r.DD(1), r.DD(1)]; else { const x = r.RD(); e.scale = f === 2 ? [x, x, x] : [x, r.DD(x), r.DD(x)]; } } e.turn = r.BD(); e.n = r.P3(); e.attribs = r.B(); const n = v >= 2004 && e.attribs ? r.BL() : 0; if (many) { e.cols = r.BS(); e.rows = r.BS(); e.dx = r.BD(); e.dy = r.BD(); }
  e.block = r.ref_(); if (e.attribs) { if (v < 2004) { e.first = r.ref_(); r.ref_(); } else { e.owned = []; for (let i = 0; i < n && r.h.p < r.h.end; i++) e.owned.push(r.ref_()); } }
}
function owned(e: Ent, r: Bits, v: number) { const n = v >= 2004 ? r.BL() : 0; if (v < 2004) { e.first = r.ref_(); r.ref_(); } else { e.owned = []; for (let i = 0; i < n && r.h.p < r.h.end; i++) e.owned.push(r.ref_()); } }
function image(e: Ent, r: Bits, v: number) { r.BL(); e.p = r.P3(); e.u = r.P3(); e.w = r.P3(); e.size = r.P2(); e.show = r.BS(); e.clip = r.B(); r.RC(); r.RC(); r.RC(); if (v >= 2010) r.B(); e.pts = []; if (r.BS() === 1) e.pts.push(r.P2(), r.P2()); else { const n = r.count(128); for (let i = 0; i < n; i++) e.pts.push(r.P2()); } e.def = r.ref_(); }

function body(e: Ent, r: Bits, v: number) {
  switch (e.t) {
    case 'TEXT': text(e, r, v); e.style = r.ref_(); return;
    case 'ATTRIB': case 'ATTDEF': text(e, r, v); if (v >= 2010) r.RC(); e.flags = 0; if (v >= 2018) { const k = r.RC(); if (k > 1) { e.style = r.ref_(); e.multi = many(e, r, v); return; } } e.tag = r.T(); r.BS(); e.flags = r.RC(); if (v >= 2007) r.B(); if (e.t === 'ATTDEF') { if (v >= 2010) r.RC(); r.T(); } e.style = r.ref_(); return;
    case 'INSERT': insert(e, r, v, false); return; case 'MINSERT': insert(e, r, v, true); return;
    case 'VERTEX': e.flags = r.RC(); e.p = r.P3(); { const w = r.BD(); e.w0 = Math.abs(w); e.w1 = w < 0 ? -w : r.BD(); } e.bulge = r.BD(); return;
    case 'VERTEX3': e.flags = r.RC(); e.p = r.P3(); return; case 'FACE': e.v = [r.BS(), r.BS(), r.BS(), r.BS()]; return;
    case 'POLYLINE': e.flags = r.BS(); e.curve = r.BS(); e.w0 = r.BD(); e.w1 = r.BD(); r.BT(); e.z = r.BD(); e.n = r.BE(); owned(e, r, v); return;
    case 'POLYLINE3': e.curve = r.RC(); e.flags = r.RC(); owned(e, r, v); return;
    case 'PFACE': e.count = r.BS(); r.BS(); owned(e, r, v); return; case 'MESH': e.flags = r.BS(); e.curve = r.BS(); e.m = r.BS(); e.k = r.BS(); e.dm = r.BS(); e.dk = r.BS(); owned(e, r, v); return;
    case 'ARC': e.p = r.P3(); e.r = r.BD(); r.BT(); e.n = r.BE(); e.a0 = r.BD(); e.a1 = r.BD(); return; case 'CIRCLE': e.p = r.P3(); e.r = r.BD(); r.BT(); e.n = r.BE(); return;
    case 'LINE': if (v < 2000) { e.p = r.P3(); e.q = r.P3(); } else { const flat = r.B(), x = r.RD(), X = r.DD(x), y = r.RD(), Y = r.DD(y), z = flat ? 0 : r.RD(), Z = flat ? 0 : r.DD(z); e.p = [x, y, z]; e.q = [X, Y, Z]; } return;
    case 'POINT': e.p = r.P3(); return; case 'RAY': case 'XLINE': e.p = r.P3(); e.d = r.P3(); return;
    case '3DFACE': if (v < 2000) { e.pts = [r.P3(), r.P3(), r.P3(), r.P3()]; e.edges = r.BS(); } else { const none = r.B(), flat = r.B(); let a: P3 = [r.RD(), r.RD(), flat ? 0 : r.RD()]; e.pts = [a]; for (let i = 0; i < 3; i++) { a = [r.DD(a[0]), r.DD(a[1]), r.DD(a[2])]; e.pts.push(a); } e.edges = none ? 0 : r.BS(); } return;
    case 'SOLID': r.BT(); e.z = r.BD(); e.pts = [r.P2(), r.P2(), r.P2(), r.P2()]; e.n = r.BE(); return;
    case 'ELLIPSE': e.p = r.P3(); e.d = r.P3(); e.n = r.P3(); e.ratio = r.BD(); e.a0 = r.BD(); e.a1 = r.BD(); return;
    case 'SPLINE': spline(e, r, v); return; case 'LWPOLYLINE': lwpolyline(e, r, v); return; case 'HATCH': hatch(e, r, v); return; case 'MTEXT': mtext(e, r, v); return;
    case 'LEADER': { r.B(); r.BS(); e.curve = r.BS(); const n = r.count(6); e.pts = []; for (let i = 0; i < n; i++) e.pts.push(r.P3()); r.P3(); e.n = r.P3(); r.P3(); r.P3(); if (v >= 14) r.P3(); if (v < 2000) r.BD(); r.BD(); r.BD(); r.B(); e.arrow = r.B(); r.ref_(); e.style = r.ref_(); return; }
    case 'TOLERANCE': if (v < 2000) { r.BS(); e.height = r.BD(); r.BD(); } e.p = r.P3(); e.x = r.P3(); e.n = r.P3(); e.s = r.T(); e.style = r.ref_(); return;
    case 'MLINE': { e.scale = r.BD(); e.just = r.RC(); r.P3(); e.n = r.P3(); e.open = r.BS(); const k = r.RC(), n = r.BS(); e.pts = []; for (let i = 0; i < n; i++) { const p = r.P3(), d = r.P3(), m = r.P3(), at: number[][] = []; for (let j = 0; j < k; j++) { const a = r.BS(), s = []; for (let q = 0; q < a; q++) s.push(r.BD()); at.push(s); const f = r.BS(); for (let q = 0; q < f; q++) r.BD(); } e.pts.push({ p, d, m, at }); } e.style = r.ref_(); return; }
    case 'VIEWPORT': { e.p = r.P3(); e.w = r.BD(); e.hgt = r.BD(); if (v < 2000) return; e.target = r.P3(); e.dir = r.P3(); e.twist = r.BD(); e.view = r.BD(); r.BD(); r.BD(); r.BD(); r.BD(); e.centre = r.P2(); r.P2(); r.P2(); r.P2(); r.BS(); if (v >= 2007) r.BS(); const n = r.BL(); e.flags = r.BL(); e.frozen = []; for (let i = 0; i < n && r.h.p < r.h.end; i++) e.frozen.push(r.ref_()); e.clip = r.ref_(); return; }
    case 'IMAGE': case 'WIPEOUT': image(e, r, v); return; case 'REGION': solid(e, r); return; case 'MLEADER': mleader(e, r, v); return;
    case 'TABLE': if (v < 2010) { insert(e, r, v, false); } else { r.RC(); r.ref_(); } return;
  }
  if (/^DIM\d$/.test(e.t)) dimension(e, r, v);
}
/** An attribute of several lines carries a whole MTEXT, common part included. */
function many(e: Ent, r: Bits, v: number): Ent | undefined {
  const m = { t: 'MTEXT', h: e.h } as unknown as Ent; try { r.BB(); const n = r.BL(), nodic = r.B(); r.B(); r.B(); const c = r.ENC(); r.BD(); const lt = r.BB(), plot = r.BB(), mat = r.BB(); r.RC(); const vs = r.B() + r.B() + r.B(); r.BS(); r.RC(); r.ref_(); for (let i = 0; i < n && i < 99; i++) r.ref_(); if (!nodic) r.ref_(); if (c.book) r.ref_(); r.ref_(); for (let i = 0; i < +(lt === 3) + +(plot === 3) + +(mat === 3) + vs; i++) r.ref_(); mtext(m, r, v); return m; } catch { return undefined; }
}
function dimension(e: Ent, r: Bits, v: number) {
  if (v >= 2010) r.RC(); e.n = r.P3(); e.mid = r.P2(); e.z = r.BD(); r.RC(); e.s = r.T(); r.BD(); r.BD(); e.scale = r.P3(); e.turn = r.BD(); if (v >= 2000) { r.BS(); r.BS(); r.BD(); e.value = r.BD(); } if (v >= 2007) { r.B(); r.B(); r.B(); } r.P2();
  e.style = r.ref_(); e.block = r.ref_();
}
function spline(e: Ent, r: Bits, v: number) {
  let k = r.BL(); if (v >= 2013) { const f = r.BL(), knot = r.BL(); if (f & 4) e.closed = 1; k = f & 1 && knot !== 15 ? 2 : 1; } e.degree = r.BL(); if (e.degree < 1 || e.degree > 25) throw new Error('bad curve'); let nf = 0, nk = 0, nc = 0, w = 0;
  if (k === 2) { r.BD(); e.t0 = r.P3(); e.t1 = r.P3(); nf = r.count(6); } else { r.B(); e.closed = r.B(); r.B(); r.BD(); r.BD(); nk = r.count(2); nc = r.count(6); w = r.B(); }
  e.knots = []; for (let i = 0; i < nk; i++) e.knots.push(r.BD()); e.ctrl = []; e.weights = w ? [] : undefined; for (let i = 0; i < nc; i++) { e.ctrl.push(r.P3()); if (w) e.weights.push(r.BD()); } e.fit = []; for (let i = 0; i < nf; i++) e.fit.push(r.P3());
}
function lwpolyline(e: Ent, r: Bits, v: number) {
  const f = r.BS(); e.closed = f & 512; e.width = f & 4 ? r.BD() : 0; e.z = f & 8 ? r.BD() : 0; if (f & 2) r.BD(); e.n = f & 1 ? r.P3() : [0, 0, 1]; const n = r.count(4), nb = f & 16 ? r.count(2) : 0, ni = v >= 2010 && f & 1024 ? r.count(2) : 0, nw = f & 32 ? r.count(4) : 0; const p: P2[] = [];
  for (let i = 0; i < n; i++) p.push(!i || v < 2000 ? r.P2() : [r.DD(p[i - 1][0]), r.DD(p[i - 1][1])]); e.pts = p; e.bulges = []; for (let i = 0; i < nb; i++) e.bulges.push(r.BD()); for (let i = 0; i < ni; i++) r.BL(); if (nw) { e.widths = []; for (let i = 0; i < nw; i++) e.widths.push([r.BD(), r.BD()]); }
}
function hatch(e: Ent, r: Bits, v: number) {
  if (v >= 2004) { const g = r.BL(); r.BL(); const angle = r.BD(), shift = r.BD(), one = r.BL(), tint = r.BD(), n = r.count(4), colors: { at: number; c: number }[] = []; for (let i = 0; i < n; i++) { const at = r.BD(); r.BS(); const c = r.BL(); r.RC(); colors.push({ at, c: c & 0xffffff }); } const name = r.T(); if (g) e.gradient = { angle, shift, one, tint, colors, name }; }
  e.z = r.BD(); e.n = r.P3(); e.name = r.T(); e.solid = r.B(); r.B(); const n = r.count(3), paths: Path[] = []; let pixel = false;
  for (let i = 0; i < n; i++) {
    const flags = r.BL(), p: Path = { flags }; if (flags & 4) pixel = true;
    if (flags & 2) { const b = r.B(); p.closed = !!r.B(); const k = r.count(128); p.pts = []; for (let j = 0; j < k; j++) { const [x, y] = r.P2(); p.pts.push([x, y, b ? r.BD() : 0]); } }
    else { const k = r.count(8); p.segs = []; for (let j = 0; j < k; j++) { const t = r.RC(); if (t === 1) p.segs.push({ t, a: r.P2(), b: r.P2() }); else if (t === 2) p.segs.push({ t, p: r.P2(), r: r.BD(), a0: r.BD(), a1: r.BD(), ccw: r.B() }); else if (t === 3) p.segs.push({ t, p: r.P2(), d: r.P2(), ratio: r.BD(), a0: r.BD(), a1: r.BD(), ccw: r.B() }); else if (t === 4) { const s: any = { t, degree: r.BL() }, w = r.B(); r.B(); const nk = r.count(2), nc = r.count(128); s.knots = []; for (let q = 0; q < nk; q++) s.knots.push(r.BD()); s.ctrl = []; if (w) s.weights = []; for (let q = 0; q < nc; q++) { s.ctrl.push(r.P2()); if (w) s.weights.push(r.BD()); } if (v >= 2010) { const nf = r.BL(); if (nf < 0 || nf > 1e6) throw new RangeError('bad count'); for (let q = 0; q < nf; q++) r.P2(); if (nf) { r.P2(); r.P2(); } } p.segs.push(s); } else throw new Error('bad edge'); } }
    r.BL(); paths.push(p);
  }
  e.paths = paths; e.style = r.BS(); r.BS(); e.lines = []; if (!e.solid) { r.BD(); r.BD(); r.B(); const k = r.BS(); for (let i = 0; i < k; i++) { const l: any = { a: r.BD(), p: [r.BD(), r.BD()], d: [r.BD(), r.BD()], dashes: [] }, m = r.BS(); for (let j = 0; j < m; j++) l.dashes.push(r.BD()); e.lines.push(l); } } if (pixel) r.BD();
}
/** Solids keep their surfaces in a modeller's own data; the edges to show are stored beside it. */
function solid(e: Ent, r: Bits) {
  e.wires = []; if (!e.ds && !r.B()) { r.B(); const k = r.BS(); if (k !== 1) { const b = r.b, end = [69, 110, 100, 14, 2, 111, 102, 14]; const from = r.p, lim = r.end - end.length * 8; let hit = -1; const sh = from & 7; for (let i = from; i <= lim; i += 8) { const q = i >>> 3; if (((b[q] << 8 | b[q + 1]) >> (8 - sh) & 255) !== 69) continue; r.p = i; let ok = true; for (const c of end) if (r.RC() !== c) { ok = false; break; } if (ok) { r.skip((r.RC() + 6) * 8); hit = r.p; break; } } if (hit < 0) return; r.p = hit; } else for (;;) { const n = r.BL(); if (!n) break; r.skip(n * 8); } }
  if (!r.B()) return; if (r.B()) r.P3(); r.BL(); if (!r.B()) return; const n = r.count(20); try { for (let i = 0; i < n; i++) e.wires.push(wire(r)); } catch { /* the wires read so far are shown */ }
}
function wire(r: Bits) { const kind = r.RC(); r.BL(); const color = r.BS(); r.BL(); const n = r.count(6), pts: P3[] = []; for (let i = 0; i < n; i++) pts.push(bits3(r)); let m: P3[] | undefined, scale = 1; if (r.B()) { m = [r.P3(), r.P3(), r.P3(), r.P3()]; scale = r.BD(); r.B(); r.B(); r.B(); } return { kind, color, pts, m, scale }; }

function mleader(e: Ent, r: Bits, v: number) {
  if (v >= 2010) { r.BS(); r.BS(); r.B(); r.B(); } e.leaders = []; const n = r.count(8); if (n > 1000) throw new RangeError('bad count');
  for (let i = 0; i < n; i++) {
    r.B(); r.B(); const end = r.P3(), dir = r.P3(), nb = r.count(12); for (let j = 0; j < nb; j++) { r.P3(); r.P3(); } r.BL(); const land = r.BD(), nl = r.count(6), lines: any[] = [];
    for (let j = 0; j < nl; j++) { const np = r.count(6), pts: P3[] = []; for (let q = 0; q < np; q++) pts.push(r.P3()); const br = r.BL(); if (br) { r.BL(); const nq = r.count(12); for (let q = 0; q < nq; q++) { r.P3(); r.P3(); } } r.BL(); const l: any = { pts }; if (v >= 2010) { l.kind = r.BS(); l.color = r.CMC(); r.ref_(); r.BL(); l.arrow = r.BD(); l.head = r.ref_(); l.over = r.BL(); } lines.push(l); }
    if (v >= 2010) r.BS(); e.leaders.push({ end, dir, land, lines });
  }
  e.scale = r.BD(); r.P3(); const th = r.BD(); e.arrow = r.BD(); r.BD(); r.BS(); r.BS(); r.BS(); r.BS();
  if (r.B()) { const m = { t: 'MTEXT', h: e.h } as unknown as Ent; m.s = r.T(); m.n = r.P3(); m.style = r.ref_(); m.p = r.P3(); m.x = r.P3(); r.BD(); m.width = r.BD(); r.BD(); m.gap = r.BD(); m.gapKind = r.BS(); m.color = r.CMC(); const al = r.BS(); m.attach = al === 2 ? 2 : al === 3 ? 3 : 1; r.BS(); m.mask = r.CMC(); m.maskScale = r.BD(); r.BL(); if (r.B()) m.back = 1; r.B(); r.BS(); r.B(); r.BD(); r.BD(); r.B(); const k = r.count(2); for (let i = 0; i < k; i++) r.BD(); r.B(); r.B(); m.height = th; m.eh = m.ew = 0; e.text = m; }
  else if (r.B()) { e.block = r.ref_(); e.bn = r.P3(); e.bp = r.P3(); e.bs = r.P3(); e.bturn = r.BD(); e.bcolor = r.CMC(); e.matrix = []; for (let i = 0; i < 16; i++) e.matrix.push(r.BD()); }
  r.P3(); r.P3(); r.P3(); r.B(); if (v >= 2010) { r.BS(); r.BS(); }
  try { r.ref_(); r.BL(); e.kind = r.BS(); e.lineColor = r.CMC(); r.ref_(); r.BL(); r.B(); e.dogleg = r.B(); r.BD(); e.head = r.ref_(); r.BD(); r.BS(); r.ref_(); r.BS(); r.BS(); r.BS(); r.BS(); r.CMC(); e.frame = r.B(); r.ref_(); r.CMC(); r.P3(); r.BD(); r.BS(); r.B(); if (v < 2010) { const n = r.BL(); for (let i = 0; i < n && i < 99; i++) { r.B(); e.head = r.ref_(); } } const k = r.count(4); e.labels = []; for (let i = 0; i < k; i++) { const def = r.ref_(), s = r.T(); r.BS(); r.BD(); e.labels.push({ def, s }); } } catch { e.kind ??= 1; }
}

/** The few settings that change how a drawing looks. */
function header(c: Container, o: Record<string, number>) {
  if (!c.header) return; const { v } = c; let at = 20; if (v >= 2010 && (c.maint > 3 || v >= 2018)) at += 4; const r = new Bits(c.header.subarray(at), v, c.text); if (v >= 2007) r.RL(); if (v >= 2007) r.s = new Bits(new Uint8Array(0), v, c.text); if (v >= 2007) r.h = new Bits(new Uint8Array(0), v, c.text);
  const B = (n: number) => { for (let i = 0; i < n; i++) r.B(); }, S = (n: number) => { for (let i = 0; i < n; i++) r.BS(); }, L = (n: number) => { for (let i = 0; i < n; i++) r.BL(); }, D = (n: number) => { for (let i = 0; i < n; i++) r.BD(); }, old = v < 2000;
  if (v >= 2013) r.BLL(); D(4); if (v < 2007) for (let i = 0; i < 4; i++) r.T(); L(2); if (old) r.BS(); if (v < 2004) r.ref_(); B(2); if (old) B(1); B(3); o.fill = r.B(); B(1); o.psltscale = r.B(); B(1); if (old) B(1); if (v >= 2004) B(1); B(4); if (old) B(2); B(2); if (old) B(1); o.tilemode = r.B(); B(2); if (old) B(1); B(2); r.BS(); if (old) S(1); r.BS(); o.lunits = r.BS(); S(3); if (old) S(1); o.attmode = r.BS(); if (old) S(1); const pd = r.BS(); if (old) S(1); if (v >= 2004) L(3); S(18); S(1); const ls = r.BD(); D(6); const ps = r.BD();
  if (ls > 0 && ls < 1e9) o.ltscale = ls; if (pd >= 0 && pd < 100) { o.pdmode = pd; if (Math.abs(ps) < 1e12) o.pdsize = ps; }
}
