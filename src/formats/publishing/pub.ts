// Publisher 2002 and later: pages and shapes sit in "Contents" and "Escher", words in "Quill".
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { esc, hex, image, n2, page, type Pic } from './draw.ts';
import { face, wide, type Face } from './fonts.ts';
import { streams } from './ole.ts';
import { blip, preset, route } from './shapes.ts';
import { compose, whole, type Cell, type Frame, type Look, type Para } from './type.ts';

export const EMU = 12700, WIDTH: Record<number, number> = { 0x78: 0, 5: 0, 8: 0, 0xa: 0, 7: 2, 0x10: 2, 0x12: 2, 0x18: 2, 0x1a: 2, 0x20: 4, 0x22: 4, 0x58: 4, 0x68: 4, 0x70: 4, 0xb8: 4, 0x28: 8, 0x38: 16, 0x48: 24 };
interface Block { id: number; t: number; n: number; a: number; e: number }
/** Records of id, type and value; larger types carry their own length and hold more records. */
function* blocks(u: Bytes, a: number, e: number): Generator<Block> {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength); e = Math.min(e, u.length); let p = a;
  while (p + 2 <= e) { const id = u[p], t = u[p + 1]; p += 2; if (t >= 0x80 && t !== 0xb8) { if (p + 4 > e) return; const l = v.getUint32(p, true); if (l < 4) return; yield { id, t, n: 0, a: p + 4, e: Math.min(e, p + l) }; p += l; } else { const w = WIDTH[t]; if (w === undefined || p + w > e) return; yield { id, t, n: w === 2 ? v.getUint16(p, true) : w === 4 ? v.getUint32(p, true) : 0, a: p, e: p }; p += w; } }
}
export const u32 = (u: Bytes, p: number) => p + 4 <= u.length ? (u[p] | u[p + 1] << 8 | u[p + 2] << 16 | u[p + 3] << 24) >>> 0 : 0;
export const u16 = (u: Bytes, p: number) => p + 2 <= u.length ? u[p] | u[p + 1] << 8 : 0;
const own = (u: Bytes, at: number) => [...blocks(u, at + 4, at + u32(u, at))];
const wchars = (u: Bytes, a: number, e: number) => new TextDecoder('utf-16le').decode(u.subarray(a, e)).replace(/\0+$/, '');

export interface Char { bold?: boolean; italic?: boolean; under?: boolean; size?: number; color?: number; font?: number; sup?: number; small?: boolean; caps?: boolean; outline?: boolean; sx?: number }
export interface Style { align?: number; char?: number; line?: number; before?: number; after?: number; first?: number; left?: number; right?: number; tabs?: number[]; drop?: number; letters?: number; bullet?: string; num?: boolean; restart?: number }
export interface Story { paras: { style: Style; runs: { t: string; s: Char }[]; at: number; end: number }[]; at: number; cells?: number[]; page?: boolean }
export interface Shape { seq: number; push?: number[]; text?: number; order: number; valign: number; table?: { cols: number[]; rows: number[]; cells: number } }
export type Box = [number, number, number, number];
export interface Sp { type: number; flags: number; seq: number; box: Box; f: Map<number, number>; x: Map<number, Bytes>; kids?: Sp[]; }

export async function open(input: Input): Promise<Opened> {
  if (input.bytes[0] === 0xe7) { const none = new Uint8Array(), doc = new (await import('./pub-old.ts')).Old(input.bytes, none, none, none), pages = await doc.pages(); return { view: { kind: 'pages', pages }, facts: { Pages: pages.length, 'Shapes left out': doc.lost || undefined } }; }
  const s = streams(input.bytes), C = s.get('Contents'), Q = s.get('Quill/QuillSub/CONTENTS'), E = s.get('Escher/EscherStm'); if (!C || C.length < 32) throw new Error('not a Publisher file');
  if (u16(C, 0) !== 0xace8) throw new Error('not a Publisher file'); const old = !Q || !E || u16(C, 2) < 0x2c, none = new Uint8Array();
  const doc = old ? new (await import('./pub-old.ts')).Old(C, Q ?? none, none, none) : new Doc(C, Q, E, s.get('Escher/EscherDelayStm') ?? none), pages = await doc.pages();
  return { view: { kind: 'pages', pages }, facts: { Pages: pages.length, 'Shapes left out': doc.lost || undefined } };
}

export type Plan = Map<number, { bg?: number; master?: number; isMaster: boolean; n: number }>;
export class Doc {
  C: Bytes; E: Bytes; D: Bytes; lost = 0; w = 612; h = 792;
  chunks = new Map<number, { type: number; at: number; parent: number }>(); palette: string[] = []; shapes = new Map<number, Shape>(); order: number[] = [];
  inks: number[] = []; fonts: string[] = []; looks: Char[] = []; styles: Style[] = []; stories = new Map<number, Story>(); sps: Sp[] = []; blips: { at: number; nth: number }[] = []; delay: number[] = []; pics = new Map<number, Promise<Pic | null>>(); uid = 0;

  constructor(C: Bytes, Q: Bytes, E: Bytes, D: Bytes) { this.C = C; this.E = E; this.D = D; this.contents(); this.quill(Q); this.escher(); }

  contents() {
    const C = this.C, t = u32(C, 0x1a); let seq = -1; if (!t || t >= C.length) throw new Error('the file is cut short');
    for (const p of blocks(C, t + 4, t + u32(C, t))) if (p.t === 0x90) for (const c of blocks(C, p.a, p.e)) { seq++; if (c.t !== 0x88) continue; const f: Record<number, number> = {}; for (const x of blocks(C, c.a, c.e)) f[x.id] = x.n; if (f[4] !== undefined) this.chunks.set(seq, { type: f[2] ?? 0, at: f[4], parent: f[5] ?? 0 }); }
    for (const [seq, c] of this.chunks) {
      if (c.type === 0x5c) for (const b of own(C, c.at)) { if (b.t === 0xa0) for (const e of blocks(C, b.a, b.e)) { let v = 0; if (e.t === 0x88) for (const k of blocks(C, e.a, e.e)) if (k.id === 1) v = k.n; this.palette.push(hex(v & 255, v >> 8 & 255, v >> 16 & 255)); } }
      if (c.type === 0x44) for (const b of own(C, c.at)) { if (b.id === 0x12 && b.t === 0x88) for (const k of blocks(C, b.a, b.e)) { if (k.id === 1) this.w = k.n / EMU; if (k.id === 2) this.h = k.n / EMU; } else if (b.id === 2 && b.t === 0xa0) for (const k of blocks(C, b.a, b.e)) if (k.id === 0) this.order.push(k.n); }
      if ([1, 0x10, 0x20, 0x30, 0x31].includes(c.type)) {
        const o: Shape = { seq, order: 0, valign: 0 }, n: Record<number, number> = {}, cols: number[] = [], rows: number[] = []; let nc = 0, nr = 0;
        for (const b of own(C, c.at)) { n[b.id] = b.n; if (b.id === 0x66) nr = b.n; if (b.id === 0x67) nc = b.n; if (b.id === 0x6d && b.a !== b.e) for (const k of blocks(C, b.a, b.e)) { for (const z of blocks(C, k.a, k.e)) if (z.id === 2) (cols.length < nc ? cols : rows).push(z.n / EMU); if (rows.length > 4000) break; } if (b.id === 0x47 && b.a !== b.e) o.push = [...blocks(C, b.a, b.e)].map(k => k.n); }
        o.text = n[0x27]; o.order = n[0x28] ?? 0; o.valign = n[0x35] ?? 0; if (c.type === 0x10 && n[0x6b] && cols.length === nc && rows.length >= nr) o.table = { cols, rows: rows.slice(0, nr), cells: n[0x6b] }; this.shapes.set(seq, o);
      }
    }
    if (!(this.w > 1 && this.h > 1 && this.w < 20000 && this.h < 20000)) throw new Error('the page size is damaged');
  }

  char(Q: Bytes, at: number): Char {
    const o: Char = {}; for (const b of own(Q, at)) switch (b.id) {
      case 2: o.bold = b.t !== 5; break; case 3: o.italic = b.t !== 5; break; case 0x1e: o.under = b.n !== 0; break; case 0xc: o.size = b.n / EMU; break; case 0x2e: o.color = b.n; break; case 0xf: o.sup = b.n; break; case 4: o.outline = b.t !== 5; break; case 0x13: o.small = b.t !== 5; break; case 0x14: o.caps = b.t !== 5; break; case 0x20: if (b.n > 100 && b.n < 6000) o.sx = b.n / 1000; break;
      case 0x44: for (const k of blocks(Q, b.a, b.e)) if (k.id === 0) { o.color = k.n; break; } break;
      case 0x24: for (const k of blocks(Q, b.a, b.e)) if (k.t === 0x88) { for (const z of blocks(Q, k.a, k.e)) { o.font = z.n; break; } break; } break;
    } return o;
  }
  para(Q: Bytes, at: number): Style {
    const o: Style = {}, i = (n: number) => (n | 0) / EMU; for (const b of own(Q, at)) switch (b.id) {
      case 4: o.align = b.n & 255; break; case 0x19: o.char = b.n; break; case 0x34: o.line = b.n; break; case 0x12: o.before = i(b.n); break; case 0x13: o.after = i(b.n); break; case 0xc: o.first = i(b.n); break; case 0xd: o.left = i(b.n); break; case 0xe: o.right = i(b.n); break; case 8: o.drop = b.n; break; case 0x2d: o.letters = b.n; break; case 0x15: o.restart = b.n; break;
      case 0x32: o.tabs = []; for (const k of blocks(Q, b.a, b.e)) if (k.id === 0x28) for (const z of blocks(Q, k.a, k.e)) for (const y of blocks(Q, z.a, z.e)) if (y.id === 0) o.tabs.push(i(y.n)); break;
      case 0x57: { let c = 0, n = 255; for (const k of blocks(Q, b.a, b.e)) { if (k.id === 1) c = k.n; if (k.id === 0) n = k.n; } if (c === 0xb7) c = 0xf0b7; if (c) o.bullet = c >= 0xf000 && c < 0xf100 ? c === 0xf0b7 || c === 0xf06c ? '\u2022' : c === 0xf0a7 || c === 0xf06e ? '\u25aa' : c === 0xf0fc ? '\u2713' : c === 0xf0d8 ? '\u27a2' : c === 0xf076 ? '\u2756' : '\u2022' : String.fromCharCode(c); else if (n === 0) o.num = true; break; }
    } return o;
  }
  quill(Q: Bytes) {
    const parts: { name: string; id: number; a: number; n: number }[] = []; for (let o = 0x18, k = 0; o !== 0xffffffff && o < Q.length && k < 1000; k++) { const n = u16(Q, o + 2), next = u32(Q, o + 4); for (let i = 0, p = o + 8; i < n && p + 24 <= Q.length; i++, p += 24) parts.push({ name: String.fromCharCode(...Q.subarray(p + 2, p + 6)).trim(), id: u16(Q, p + 6), a: u32(Q, p + 16), n: u32(Q, p + 20) }); o = next; }
    const get = (n: string) => parts.filter(p => p.name === n), text = get('TEXT')[0]; if (!text) return;
    const runs = <T>(name: string, read: (at: number) => T) => { const o: { end: number; s: T }[] = []; for (const p of get(name)) { const n = u16(Q, p.a); for (let i = 0; i < n && p.a + 8 + i * 4 < Q.length; i++) o.push({ end: u32(Q, p.a + 8 + 4 * i), s: read(p.a + u16(Q, p.a + 8 + 4 * n + 2 * i)) }); } return o.sort((a, b) => a.end - b.end); };
    const chars = runs('FDPC', a => this.char(Q, a)), paras = runs('FDPP', a => this.para(Q, a));
    const st = get('STSH')[1]; if (st) { const n = Math.min(u32(Q, st.a + 4), 4096); for (let i = 0; i < n; i++) { const at = st.a + 20 + u32(Q, st.a + 20 + 4 * i) + 2; if (at + 4 > Q.length) break; if (i & 1) this.styles.push(this.para(Q, at)); else this.looks.push(this.char(Q, at)); } }
    const fo = get('FONT')[0]; if (fo) { const n = Math.min(u32(Q, fo.a + 4), 4096); let p = fo.a + 20 + 4 * n; for (let i = 0; i < n && p < Q.length; i++) { const l = u16(Q, p) * 2; this.fonts.push(wchars(Q, p + 2, p + 2 + l)); p += l + 6; } }
    const pl = get('PL')[0]; if (pl) { let p = pl.a + 12; for (let i = 0, n = u32(Q, pl.a); i < n && p < Q.length; i++) { for (const b of own(Q, p)) if (b.id === 1) this.inks.push(b.n); const l = u32(Q, p); if (l < 4) break; p += l; } }
    const strs = get('STRS')[0], syid = get('SYID')[0]; if (!strs || !syid) return; const n = Math.min(u32(Q, strs.a), 65536), at0 = strs.a + 4 + u32(Q, strs.a + 4); let at = text.a, ci = 0, pi = 0; const last = text.a + text.n;
    for (let j = 0; j < n && at < last; j++) {
      const to = Math.min(last, at + u32(Q, at0 + 4 * j) * 2), story: Story = { paras: [], at }; let p = at;
      while (p < to) {
        while (pi < paras.length && paras[pi].end <= p) pi++; const pe = Math.min(to, paras[pi]?.end ?? to), q: Story['paras'][0] = { style: paras[pi]?.s ?? {}, runs: [], at: p, end: pe };
        while (p < pe) { while (ci < chars.length && chars[ci].end <= p) ci++; const ce = Math.min(pe, chars[ci]?.end ?? pe); q.runs.push({ t: new TextDecoder('utf-16le').decode(Q.subarray(p, ce)), s: chars[ci]?.s ?? {} }); p = ce; }
        story.paras.push(q);
      }
      const tc = get('TCD').find(t => t.id === j); if (tc) { const m = Math.min(u32(Q, tc.a) + 1, 65536); story.cells = []; for (let i = 0; i < m; i++) story.cells.push(story.at + (u32(Q, tc.a + 12 + 4 * i) + 1) * 2); }
      const tk = get('TOKN').find(t => t.id === j); if (tk) { const m = Math.min(u32(Q, tk.a), 4096); let q = tk.a + 16 + 4 * m; const marks = new Set<number>(); let paged = false; for (let i = 0; i < m && q < tk.a + tk.n; i++) { marks.add(story.at + u32(Q, tk.a + 16 + 4 * i) * 2); const l = u32(Q, q); if (l < 4) break; for (const b of blocks(Q, q + 4, q + l)) if (b.id === 2 && b.n === 0xfffffffb) paged = true; q += l; }
        if (paged) for (const y of story.paras) { let p = y.at; for (const r of y.runs) { const t = r.t; for (const k of marks) if (k >= p && k < p + t.length * 2 && t[(k - p) / 2] === '#') { r.t = t.slice(0, (k - p) / 2) + '\uf8e0' + t.slice((k - p) / 2 + 1); story.page = true; } p += t.length * 2; } } }
      this.stories.set(u32(Q, syid.a + 8 + 4 * j), story); at = to;
    }
  }

  escher() {
    const E = this.E, D = this.D; for (let p = 0; p + 8 <= D.length;) { this.delay.push(p); p += 8 + u32(D, p + 4); if (this.delay.length > 1e5) break; } let nth = 0;
    const put = (m: Map<number, number>, x: Map<number, Bytes>, inst: number, a: number, e: number) => { let q = a + inst * 6; for (let i = 0; i < inst && a + 6 * i + 6 <= e; i++) { const id = u16(E, a + 6 * i), v = u32(E, a + 6 * i + 2); if (id & 0x8000) { let l = v; if (v && [0x145, 0x146, 0x151, 0x155, 0x156, 0x157, 0x197, 0x383, 0x1cf].includes(id & 0x3fff)) { const s = u16(E, q + 4); l = u16(E, q) * (s === 0xfff0 ? 4 : s) + 6; } x.set(id & 0x3fff, E.subarray(q, Math.min(e, q + l))); q += l; } m.set(id & 0x3fff, v); } };
    const pairs = (a: number, e: number) => { const o: Record<number, number> = {}; for (let p = a + 4; p + 6 <= e; p += 6) o[u16(E, p)] = u32(E, p + 2) | 0; return o; };
    const shape = (a: number, e: number): Sp & { sys?: Box; child?: boolean } => {
      const o: Sp & { sys?: Box; child?: boolean } = { type: 1, flags: 0, seq: -1, box: [0, 0, 0, 0], f: new Map(), x: new Map() }; const third: [number, number, number][] = [];
      for (const r of this.records(a, e)) switch (r.t) {
        case 0xf009: o.sys = [0, 4, 8, 12].map(k => u32(E, r.a + k) | 0) as Box; break; case 0xf00a: o.type = r.i; o.flags = u32(E, r.a + 4); break;
        case 0xf00b: put(o.f, o.x, r.i, r.a, r.e); break; case 0xf122: third.push([r.i, r.a, r.e]); break; case 0xf011: { const d = pairs(r.a, r.e); if (d[0x6801] !== undefined) o.seq = d[0x6801]; break; }
        case 0xf010: { const d = pairs(r.a, r.e); o.box = [d[0x2001] ?? 0, d[0x2002] ?? 0, d[0x2003] ?? 0, d[0x2004] ?? 0]; break; } case 0xf00f: o.child = true; o.box = [0, 4, 8, 12].map(k => u32(E, r.a + k) | 0) as Box; break;
      }
      for (const [i, a, e] of third) { const m = new Map<number, number>(); put(m, new Map(), i, a, e); for (const [k, v] of m) if (k >= 0x540 && k < 0x680 || !o.f.has(k)) o.f.set(k === 0x1ff ? 0x11ff : k, v); } return o;
    };
    const group = (a: number, e: number, sys: Box | null, abs: Box | null, depth: number): Sp[] => {
      const out: Sp[] = []; let head: Sp | null = null; if (depth > 40) return out;
      for (const r of this.records(a, e)) {
        if (r.t === 0xf003) { const g = group(r.a, r.e, sys, abs, depth + 1), h = g.shift(); if (h) { h.kids = g; out.push(h); } }
        else if (r.t === 0xf004) { const o = shape(r.a, r.e); if (o.child && sys && abs) { const kx = (abs[2] - abs[0]) / (sys[2] - sys[0] || 1), ky = (abs[3] - abs[1]) / (sys[3] - sys[1] || 1); o.box = [abs[0] + (o.box[0] - sys[0]) * kx, abs[1] + (o.box[1] - sys[1]) * ky, abs[0] + (o.box[2] - sys[0]) * kx, abs[1] + (o.box[3] - sys[1]) * ky]; } if (!head) { head = o; if (o.sys) { sys = o.sys; abs = o.box; } } out.push(o); }
      } return out;
    };
    for (const r of this.records(0, E.length)) {
      if (r.t === 0xf000) for (const k of this.records(r.a, r.e)) { if (k.t === 0xf001) for (const b of this.records(k.a, k.e)) { const used = u32(E, b.a + 2) || u32(E, b.a + 6) || u32(E, b.a + 10); this.blips.push({ at: used ? u32(E, b.a + 28) : -1, nth: used ? nth++ : -1 }); } }
      if (r.t === 0xf002) for (const k of this.records(r.a, r.e)) if (k.t === 0xf003) { const g = group(k.a, k.e, null, null, 0); this.sps.push(...g.slice(1)); } else if (k.t === 0xf004) { const o = shape(k.a, k.e); if (o.seq >= 0) this.sps.push(o); }
    }
  }
  *records(a: number, e: number): Generator<{ t: number; i: number; a: number; e: number }> { const E = this.E; e = Math.min(e, E.length); for (let p = a; p + 8 <= e;) { const v = u16(E, p), t = u16(E, p + 2), l = u32(E, p + 4); if (t < 0xf000) return; yield { t, i: v >> 4, a: p + 8, e: Math.min(e, p + 8 + l) }; p += 8 + l + (t === 0xf000 || t === 0xf002 ? 4 : 0); } }

  color(c: number | undefined, base = c, or = '#000000'): string {
    if (c === undefined || c === 0xffffffff) return or; const k = c >>> 24; if (k === 8) return this.palette[c & 0xffffff] ?? or;
    if (k === 0x10) { const [r, g, b] = [1, 3, 5].map(i => parseInt(this.color(base! >>> 24 === 0x10 ? 0 : base).slice(i, i + 2), 16)), t = (c >> 16 & 255) / 255, how = c >> 8 & 255; return how === 1 ? hex(r * t, g * t, b * t) : how === 2 ? hex(255 - (255 - r) * t, 255 - (255 - g) * t, 255 - (255 - b) * t) : or; }
    return hex(c & 255, c >> 8 & 255, c >> 16 & 255);
  }
  look(s: Char, d: Char): Look {
    const m = { ...d, ...s }, size = m.size ?? 10, ink = m.color === undefined ? undefined : this.inks[m.color], f: Face = face(this.fonts[m.font ?? 0] || 'Times New Roman', '', !!m.bold, !!m.italic), color = this.color(ink), sup = m.sup === 1 ? 1 : m.sup === 2 ? -1 : 0;
    return { face: f, size: sup ? size * .62 : size, lead: 0, color: m.outline ? 'none' : color, under: m.under, caps: m.caps ? 'all' : m.small ? 'small' : undefined, sx: m.sx, rise: sup > 0 ? size * .34 : sup < 0 ? -size * .14 : undefined, ...(m.outline ? { stroke: color, strokeW: size / 50 } : {}) };
  }
  words(story: Story, from = story.at, to = Infinity): Para[] {
    const out: Para[] = []; let count = 0;
    for (const p of story.paras) {
      if (p.end <= from || p.at >= to) continue; const id = p.style.char ?? 0, d = this.looks[id] ?? this.looks[0] ?? {}, y: Style = { ...this.styles[id], ...p.style }, line = y.line, pieces: Para['pieces'] = [];
      let lead = 0, auto = 1.19; if (line !== undefined) { if (line & 1) lead = (line - 1) / 8 / EMU; else if (line & 2) auto = 1.19 * (line - 2) / EMU / 96; } let at = p.at;
      for (const r of p.runs) { const a = Math.max(0, (from - at) / 2), b = (to - at) / 2; const t = r.t.slice(a, b === Infinity ? undefined : Math.max(0, b)).replace(/[\r\x07]/g, '').replace(/\x0b/g, '\n').replace(/[\x00-\x08\x0c-\x1f]/g, ''); at += r.t.length * 2; const l = this.look(r.s, d); l.lead = lead; pieces.push({ t, s: l }); }
      const l0 = 't' in pieces[0] ? pieces[0].s : this.look({}, d); let mark = y.bullet; if (y.num) { count = y.restart ?? count + 1; mark = `${count}.`; } else count = 0; if (mark && pieces.some(q => 't' in q && q.t.trim())) pieces.unshift({ t: mark + '\t', s: { ...l0, under: false } });
      out.push({ pieces, align: y.align === 1 ? 'right' : y.align === 2 ? 'center' : y.align === 6 ? 'justify' : 'left', first: y.first ?? 0, left: y.left ?? 0, right: y.right ?? 0, before: y.before ?? 0, after: y.after ?? 0, auto, tabs: y.tabs?.map(v => ({ at: v, align: 'left' as const })), drop: y.drop && y.drop > 1 ? { lines: y.drop, chars: y.letters || 1 } : undefined });
    } return out;
  }

  async pic(n: number): Promise<Pic | null> { const b = this.blips[n - 1]; if (!b || b.nth < 0) return null; if (!this.pics.has(n)) this.pics.set(n, blip(this.D, this.delay.includes(b.at) ? b.at : this.delay[b.nth] ?? -1)); return this.pics.get(n)!; }

  /** What lies on each page, and which pages come from it. */
  plan() {
    const C = this.C, home = new Map<number, number>(), info: Plan = new Map();
    for (const [seq, c] of this.chunks) if (c.type === 0x43) { const o = { isMaster: false, n: 0 } as { bg?: number; master?: number; isMaster: boolean; n: number }; for (const b of own(C, c.at)) { if (b.id === 0xa) o.bg = b.n; else if (b.id === 2 && b.a !== b.e) for (const k of blocks(C, b.a, b.e)) { if (k.t === 0x70) { home.set(k.n, seq); o.n++; } } else if (b.id === 0xe && b.t === 0xc0) o.isMaster = wchars(C, b.a, b.e) !== ''; else if (b.id === 0xd) o.master = b.n; } info.set(seq, o); }
    const where = (s: number) => { for (let k = 0; k < 50; k++) { if (home.has(s)) return home.get(s)!; const c = this.chunks.get(s); if (!c?.parent) return -1; if (this.chunks.get(c.parent)?.type === 0x43) return c.parent; s = c.parent; } return -1; };
    const list = (this.order.length ? this.order.filter(p => info.has(p)) : [...info.keys()]).filter(p => !info.get(p)!.isMaster && !(p > 0x10a && p < 0x120 && !info.get(p)!.n)); return { where, info, list };
  }

  async pages(): Promise<Page[]> {
    const { where, info, list } = this.plan();
    // Frames that share a story are filled in turn.
    const chains = new Map<number, { sp: Sp; sh: Shape }[]>(), all: Sp[] = [], walk = (l: Sp[]) => { for (const p of l) { all.push(p); if (p.kids) walk(p.kids); } }; walk(this.sps);
    for (const sp of all) { const sh = this.shapes.get(sp.seq); if (sh?.text !== undefined && !sh.table && this.stories.has(sh.text)) { const l = chains.get(sh.text) ?? []; l.push({ sp, sh }); chains.set(sh.text, l); } }
    const set = new Map<Sp, string>(); for (const [id, l] of chains) { l.sort((a, b) => a.sh.order - b.sh.order); const r = whole(this.words(this.stories.get(id)!), l.map(({ sp, sh }) => { const f = this.frame(sp, sh), b = this.block(sp, (sh.push ?? []).map(q => all.findIndex(z => z.seq === q)).filter(q => q > all.indexOf(sp)).map(q => all[q])); if (b) f.blocked = b; return f; }), .75); l.forEach(({ sp }, i) => set.set(sp, r.svg[i])); }
    const by = new Map<number, Sp[]>(); for (const sp of this.sps) { const p = where(sp.seq); by.has(p) ? by.get(p)!.push(sp) : by.set(p, [sp]); }
    const out: Page[] = [];
    for (const p of list) {
      const me = info.get(p)!, m = me.master !== undefined && info.get(me.master)?.isMaster ? me.master : undefined; let svg = '';
      for (const q of m === undefined ? [p] : [m, p]) { const bg = info.get(q)?.bg; if (bg !== undefined) { const sp = all.find(s => s.seq === bg); if (sp) { sp.box = [-this.w / 2 * EMU, -this.h / 2 * EMU, this.w / 2 * EMU, this.h / 2 * EMU]; svg += await this.draw(sp, set, true); } } for (const sp of by.get(q) ?? []) if (sp.seq !== bg) svg += await this.draw(sp, set); }
      out.push({ w: this.w, h: this.h, svg: page(this.w, this.h, (`<rect width="${n2(this.w)}" height="${n2(this.h)}" fill="#fff"/>${svg}`).replaceAll('\uf8e0', String(out.length + 1))) });
    }
    if (!out.length) throw new Error('no pages'); return out;
  }

  place(sp: Sp) { let [x0, y0, x1, y1] = sp.box.map((v, i) => v / EMU + (i & 1 ? this.h : this.w) / 2); if (x1 < x0) [x0, x1] = [x1, x0]; if (y1 < y0) [y0, y1] = [y1, y0]; const rot = ((sp.f.get(4) ?? 0) | 0) / 65536 % 360, turned = (Math.abs(rot) % 180) >= 45 && (Math.abs(rot) % 180) < 135; let w = x1 - x0, h = y1 - y0; if (turned) { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;[w, h] = [h, w]; x0 = cx - w / 2; y0 = cy - h / 2; } return { x: x0, y: y0, w, h, rot }; }
  frame(sp: Sp, sh: Shape): Frame {
    const { w, h } = this.place(sp), i = (k: number) => (sp.f.get(k) ?? 36576) / EMU, l = i(0x81), t = i(0x82), r = i(0x83), b = i(0x84), n = Math.max(1, Math.min(20, sp.f.get(0x8c) ?? 1)), g = n > 1 ? (sp.f.get(0x8d) ?? 0) / EMU * 2 : 0, cw = Math.max(1, (w - l - r - g * (n - 1)) / n), [ix, iy] = sp.type === 3 ? [w * .146, h * .146] : [0, 0];
    return { cols: Array.from({ length: n }, (_, k) => ({ x: l + ix + k * (cw + g), w: Math.max(1, cw - 2 * ix) })), top: t + iy, bottom: h - b - iy, valign: sh.valign === 1 ? 'center' : sh.valign === 2 ? 'bottom' : 'top', first: 'line', hang: true };
  }

  /** Things laid over a frame that its words run around. */
  block(sp: Sp, over: Sp[]): Frame['blocked'] {
    if (!over.length || sp.f.get(4)) return; const me = this.place(sp), list = over.map(o => { const p = this.place(o), d = (k: number) => (o.f.get(k) ?? 36576) / EMU, t = Math.abs(p.rot) * Math.PI / 180, W = p.w * Math.abs(Math.cos(t)) + p.h * Math.abs(Math.sin(t)), H = p.h * Math.abs(Math.cos(t)) + p.w * Math.abs(Math.sin(t)), x = p.x + (p.w - W) / 2 - me.x, y = p.y + (p.h - H) / 2 - me.y; return [x - d(0x384), y - d(0x385), x + W + d(0x386), y + H + d(0x387)]; }).filter(b => !(b[0] <= 2 && b[1] <= 4 && b[2] >= me.w - 2 && b[3] >= me.h - 4)); if (!list.length) return;
    return (y0, y1) => list.filter(b => b[1] < y1 && b[3] > y0).map(b => [b[0], b[2]] as [number, number]);
  }

  async draw(sp: Sp, set: Map<Sp, string>, ground = false): Promise<string> {
    const { x, y, w, h, rot } = this.place(sp), f = sp.f, flipH = !!(sp.flags & 0x40), flipV = !!(sp.flags & 0x80), turn = rot ? ` rotate(${n2(rot)} ${n2(w / 2)} ${n2(h / 2)})` : ''; let o = '';
    if (sp.kids) { let k = ''; for (const c of sp.kids) k += await this.draw(c, set); return rot ? `<g transform="rotate(${n2(rot)} ${n2(x + w / 2)} ${n2(y + h / 2)})">${k}</g>` : k; }
    if (w <= 0 && h <= 0 || w > 1e5 || h > 1e5) return '';
    const on = (v: number | undefined, bit: number, or: boolean) => v === undefined || !(v & bit << 16) ? or : !!(v & bit), sh = this.shapes.get(sp.seq), adj = [0x147, 0x148, 0x149, 0x14a].map(k => f.has(k) ? f.get(k)! | 0 : undefined);
    const words = f.has(0xc0) && sp.type >= 136 && sp.type <= 175 ? wchars(sp.x.get(0xc0)!, 0, Infinity) : '', pib = f.get(0x104), verts = sp.x.get(0x145);
    const path = words ? null : verts?.length ? route(verts, sp.x.get(0x146), (f.get(0x140) ?? 0) | 0, (f.get(0x141) ?? 0) | 0, (f.get(0x142) ?? 21600) | 0, (f.get(0x143) ?? 21600) | 0, w, h) : preset(sp.type, w, h, adj); if (path === null && !words) this.lost++;
    const line = f.get(0x1ff), hasLine = line !== undefined && on(line, 8, true) && f.has(0x1c0), lw = (f.get(0x1cb) ?? 9525) / EMU, lc = this.color(f.get(0x1c0), f.get(0x1c0)), fillOn = f.has(0x181) && on(f.get(0x1bf), 0x10, true) || ground;
    let paint = 'none', defs = '', op = '', skin = ''; const kind = f.get(0x180) ?? 0, base = f.get(0x181);
    if (fillOn && !(sp.flags & 0x100 && sp.type === 20)) {
      const a = (f.get(0x182) ?? 65536) / 65536; if (a < .995) op = ` fill-opacity="${n2(a)}"`; const c1 = this.color(base, base, '#ffffff'), c2 = this.color(f.get(0x183), base, '#ffffff');
      if (kind === 0) paint = base === undefined ? 'none' : c1;
      else if (kind >= 4 && kind <= 8) { const id = `g${++this.uid}`, st = this.stops(sp, c1, c2); if (kind === 5 || kind === 6) { const [l, t, r, b] = [0x18d, 0x18e, 0x18f, 0x190].map(k => ((f.get(k) ?? 0) | 0) / 65536), cx = (l + r) / 2 || 0, cy = (t + b) / 2 || 0; defs += `<radialGradient id="${id}" cx="${n2(cx)}" cy="${n2(cy)}" r="${n2(Math.max(cx, 1 - cx, cy, 1 - cy) * 1.05)}">${st.map(([p, c]) => `<stop offset="${n2(1 - p)}" stop-color="${c}"/>`).reverse().join('')}</radialGradient>`; } else { const t = -((f.get(0x18b) ?? 0) | 0) / 65536 * Math.PI / 180, dx = Math.sin(t), dy = Math.cos(t), k = 1 / Math.max(Math.abs(dx), Math.abs(dy)) / 2; defs += `<linearGradient id="${id}" x1="${n2(.5 - dx * k)}" y1="${n2(.5 - dy * k)}" x2="${n2(.5 + dx * k)}" y2="${n2(.5 + dy * k)}">${st.map(([p, c]) => `<stop offset="${n2(p)}" stop-color="${c}"/>`).join('')}</linearGradient>`; } paint = `url(#${id})`; }
      else if (kind >= 1 && kind <= 3) { const p = await this.pic(f.get(0x186) ?? 0); if (kind === 1) paint = f.get(0x183) !== undefined ? c2 : c1; else if (p) { const id = `p${++this.uid}`; if (kind === 3) { defs += `<clipPath id="${id}"><path d="${path ?? preset(1, w, h, [])}"/></clipPath>`; skin = `<g clip-path="url(#${id})">${image(p, 0, 0, w, h)}</g>`; } else { const pw = p.w * .75, ph = p.h * .75; defs += `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${n2(pw)}" height="${n2(ph)}">${image(p, 0, 0, pw, ph)}</pattern>`; paint = `url(#${id})`; } } }
    }
    const dash = f.get(0x1ce), D = [0, [3, 1], [1, 1], [3, 1, 1, 1], [3, 1, 1, 1, 1, 1], [1, 3], [4, 3], [8, 3], [4, 3, 1, 3], [8, 3, 1, 3], [8, 3, 1, 3, 1, 3]][dash ?? 0], pen = hasLine ? ` stroke="${lc}" stroke-width="${n2(Math.max(lw, .24))}"${D ? ` stroke-dasharray="${(D as number[]).map(v => n2(v * lw)).join(' ')}"` : ''}` : '';
    const flip = flipH || flipV ? ` transform="matrix(${flipH ? -1 : 1} 0 0 ${flipV ? -1 : 1} ${flipH ? n2(w) : 0} ${flipV ? n2(h) : 0})"` : '';
    if (on(f.get(0x23f), 2, false) && path) { const dx = ((f.get(0x205) ?? 25400) | 0) / EMU, dy = ((f.get(0x206) ?? 25400) | 0) / EMU, c = this.color(f.get(0x201), undefined, '#808080'), a = (f.get(0x204) ?? 65536) / 65536; o += `<g transform="translate(${n2(dx)} ${n2(dy)})" opacity="${n2(a)}"><path d="${path}"${flip} fill="${paint === 'none' && !skin ? 'none' : c}"${hasLine ? ` stroke="${c}" stroke-width="${n2(lw)}"` : ''}/></g>`; }
    if (path) { o += skin; const open = sp.type === 20 || sp.type >= 32 && sp.type <= 40, caps = hasLine ? this.tips(sp, w, h, lw, lc, open) : ''; if (paint !== 'none' || pen) o += `<path d="${path}"${flip} fill="${open ? 'none' : paint}"${op}${pen} fill-rule="evenodd"/>`; if (caps) o += flip ? `<g${flip}>${caps}</g>` : caps; }
    if (pib && !ground) { const p = await this.pic(pib); if (p) { const [t, b, l, r] = [0x100, 0x101, 0x102, 0x103].map(k => ((f.get(k) ?? 0) | 0) / 65536), iw = w / Math.max(.01, 1 - l - r), ih = h / Math.max(.01, 1 - t - b), id = `c${++this.uid}`, cut = Math.abs(t) + Math.abs(b) + Math.abs(l) + Math.abs(r) > .001 || path && sp.type !== 75 && sp.type !== 1; if (cut) defs += `<clipPath id="${id}"><path d="${path ?? preset(1, w, h, [])}"/></clipPath>`; o += `<g${flip}><g${cut ? ` clip-path="url(#${id})"` : ''}>${image(p, -l * iw, -t * ih, iw, ih)}</g></g>`; } else this.lost++; }
    if (words) o += this.art(sp, words, w, h, paint === 'none' && !hasLine ? '#000000' : paint, pen);
    if (!hasLine && path) for (const [k, d] of [[0x540, `M0 0V${n2(h)}`], [0x580, `M0 0H${n2(w)}`], [0x5c0, `M${n2(w)} 0V${n2(h)}`], [0x600, `M0 ${n2(h)}H${n2(w)}`]] as [number, string][]) { const fl = f.get(k + 0x3f); if (fl !== undefined && on(fl, 8, false) && fl & 0x80000) o += `<path d="${d}" stroke="${this.color(f.get(k))}" stroke-width="${n2((f.get(k + 11) ?? 9525) / EMU)}" fill="none"/>`; }
    if (sh?.table && sh.text !== undefined) o += this.table(sh, f); o += set.get(sp) ?? ''; if (!o) return '';
    return `${defs ? `<defs>${defs}</defs>` : ''}<g transform="translate(${n2(x)} ${n2(y)})${turn}">${o}</g>`;
  }
  /** Colours along the way, first to last. */
  stops(sp: Sp, a: string, b: string): [number, string][] {
    const x = sp.x.get(0x197), focus = ((sp.f.get(0x18c) ?? 0) << 16 >> 16) / 100; let s: [number, string][] = [[0, a], [1, b]];
    if (x && x.length > 13) { s = []; for (let i = 0, n = Math.min(u16(x, 0), 64); i < n && 14 + i * 8 <= x.length; i++) { const c = u32(x, 6 + i * 8); s.push([(u32(x, 10 + i * 8) | 0) / 65536, this.color(c, c)]); } s.sort((p, q) => p[0] - q[0]); }
    const back = () => s.map(([p, c]) => [1 - p, c] as [number, string]).reverse(); if (!focus) return s; if (Math.abs(focus) >= 1) return back(); const to = Math.abs(focus), one = focus > 0 ? back() : s, two = focus > 0 ? s : back(); return [...one.map(([p, c]) => [p * to, c] as [number, string]), ...two.map(([p, c]) => [to + p * (1 - to), c] as [number, string])];
  }
  tips(sp: Sp, w: number, h: number, lw: number, c: string, open: boolean) {
    if (!open || sp.type > 32) return ''; let o = ''; const L = Math.hypot(w, h) || 1; for (const [k, x, y, sx] of [[0x1d0, 0, 0, -1], [0x1d1, w, h, 1]] as const) { const t = sp.f.get(k); if (!t) continue; const at = sp.f.get(k === 0x1d0 ? 0x1d2 : 0x1d4) ?? 1, al = sp.f.get(k === 0x1d0 ? 0x1d3 : 0x1d5) ?? 1, m = Math.max(lw, 2), W = m * [2, 3, 5][at] / 2, H = m * [2, 3, 5][al], tr = `transform="matrix(${n2(w / L * sx)} ${n2(h / L * sx)} ${n2(-h / L * sx)} ${n2(w / L * sx)} ${n2(x)} ${n2(y)})"`; o += t === 5 ? `<path ${tr} d="M${n2(-H)} ${n2(-W)}L0 0L${n2(-H)} ${n2(W)}" fill="none" stroke="${c}" stroke-width="${n2(lw)}"/>` : t === 4 ? `<ellipse ${tr} rx="${n2(H / 2)}" ry="${n2(W)}" fill="${c}"/>` : `<path ${tr} fill="${c}" d="${t === 3 ? `M${n2(-H / 2)} 0L0 ${n2(-W)}L${n2(H / 2)} 0L0 ${n2(W)}Z` : t === 2 ? `M0 0L${n2(-H)} ${n2(-W)}L${n2(-H * .7)} 0L${n2(-H)} ${n2(W)}Z` : `M0 0L${n2(-H)} ${n2(-W)}L${n2(-H)} ${n2(W)}Z`}"/>`; } return o;
  }
  /** Decorative words, stretched to their box. */
  art(sp: Sp, t: string, w: number, h: number, paint: string, pen: string) {
    const name = sp.x.get(0xc5) ? wchars(sp.x.get(0xc5)!, 0, Infinity) : 'Arial', b = sp.f.get(0xff) ?? 0, F = face(name, '', !!(b & 0x20), !!(b & 0x10)), rows = t.split(/\r\n?|\n|\x0b/), lh = h / rows.length;
    return rows.map((r, i) => { const n = wide(r, F); return n ? `<text transform="matrix(${n2(w / n / 100)} 0 0 ${n2(lh / 95)} 0 ${n2(lh * i + lh * .78)})" font-family="${esc(F.css)}" font-weight="${F.weight}"${F.italic ? ' font-style="italic"' : ''} font-size="100" fill="${paint}"${pen.replace(/stroke-width="([^"]+)"/, (_, v) => `stroke-width="${n2(+v * 100 / lh)}"`)}>${esc(r)}</text>` : ''; }).join('');
  }
  table(sh: Shape, f: Map<number, number>) {
    const { cols, rows, cells } = sh.table!, at = this.chunks.get(cells)?.at, story = this.stories.get(sh.text!); if (at === undefined || !story) return ''; const list: Record<number, number>[] = [];
    for (const b of own(this.C, at)) if (b.id === 2 && b.a !== b.e) for (const k of blocks(this.C, b.a, b.e)) { const o: Record<number, number> = {}; for (const z of blocks(this.C, k.a, k.e)) o[z.id] = z.n; list.push(o); if (list.length > 20000) break; }
    const T: { h: number; cells: Cell[] }[] = rows.map(h => ({ h, cells: [] })), i = (v?: number) => (v ?? 36576) / EMU, ends = story.cells ?? []; let from = story.at;
    list.forEach((c, n) => { const r = c[1] ?? 0, k = c[3] ?? 0, to = ends[n] ?? Infinity; const paras = from < to ? this.words(story, from, to) : []; from = Number.isFinite(to) ? to : from; T[r]?.cells.push({ col: k, span: (c[4] ?? k) - k + 1, rows: (c[2] ?? r) - r + 1, paras, inset: [i(c[0xa]), i(c[0xb]), i(c[0xc]), i(c[0xd])], edges: [null, null, null, null] }); });
    void f; return compose([{ pieces: [], align: 'left', first: 0, left: 0, right: 0, before: 0, after: 0, table: { cols, rows: T } }], [{ cols: [{ x: 0, w: cols.reduce((a, b) => a + b, 0) + 1 }], top: 0, bottom: rows.reduce((a, b) => a + b, 0) + 500 }]).svg[0];
  }
}
