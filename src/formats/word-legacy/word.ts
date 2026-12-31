// Word for Windows, 2 to 2003. The text sits in pieces; formatting hangs on places in the file, in pages of 512 bytes.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { streams } from '../publishing/ole.ts';
import { drawings, inlinePicture, type Art } from './escher.ts';
import { Fields } from './fields.ts';
import { count, flat, ICO, Flow, isPara, type Block, type Cell, type Chp, type Doc, type Item, type Note, type Pap, type Para, type Row, type Side } from './model.ts';
import { Album } from './pictures.ts';
import { render } from './render.ts';
import { charProps, paraProps, rowProps, split, tapOf, type Ctx, type Extra, type PState, type Sprm, type Tap } from './sprm.ts';
import { dec, LANG, ofCharset } from './text.ts';
import { unsign } from './faces.ts';

interface Piece { cp: number; end: number; fc: number; wide: boolean; prm: number }
interface Style { name: string; base: number; kind: number; papx?: Uint8Array; chpx?: Uint8Array; p?: Pap; s?: PState; c?: Chp }
interface Lvl { start: number; how: number; follow: number; papx: Uint8Array; chpx: Uint8Array; text: string; legal: boolean }
interface List { id: number; lvls: Lvl[]; seen: number[]; used: boolean[] }
const fresh = (istd: number): PState => ({ ilvl: 0, ilfo: 0, istd, inTable: false, ttp: false, itap: 0, innerCell: false, innerTtp: false });

/** Word 2 stores the first bytes of a finished record instead of a list of changes. Its switches turn the style's around. */
function charsOf2(c: Chp, x: Extra, b: Uint8Array, a: number, z: number, k: Ctx) {
  const g = (i: number) => a + i < z ? b[a + i] : 0, f = g(0) | g(1) << 8, on = (bit: number, was: unknown) => !!(f & bit) !== !!was, has = g(2);
  c.b = on(1, c.b); c.i = on(2, c.i); c.del = !!(f & 4); c.outline = on(8, c.outline); c.small = on(0x20, c.small); c.caps = on(0x40, c.caps); c.hide = on(0x80, c.hide); c.ins = !!(f & 0x100); c.strike = on(0x400, c.strike); if (f & 0x200) x.special = true;
  if (has & 2) c.font = k.font(g(4) | g(5) << 8) || c.font; if (has & 4 && g(6)) c.size = g(6) / 2; if (has & 1) c.color = ICO[g(9) & 31] || undefined; if (has & 8) c.u = [undefined, 'single', 'words', 'double', 'dot'][g(9) >> 5]; if (has & 16) c.rise = (g(10) << 24 >> 24) / 2 || undefined; if (has & 32) c.gap = (g(7) | (g(8) & 3) << 8) / 4 || undefined; if (z - a > 14) x.pic = (g(12) | g(13) << 8 | g(14) << 16 | g(15) << 24) >>> 0;
}

export async function word(bytes: Bytes): Promise<Opened> {
  let main: Bytes = bytes, files: Map<string, Uint8Array> | null = null;
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) { files = streams(bytes); const m = files.get('WordDocument'); if (!m) throw new Error('There is no text document inside this file.'); main = m; }
  const r = new Reader(main), id = r.u16(), nFib = r.u16(); const w2 = id === 0xa5db; if (id !== 0xa5ec && id !== 0xa5dc && !w2) throw new Error(id === 0xa59b || id === 0xa59c ? 'This document is from the first Word for Windows, which cannot be read yet.' : 'This is not a document Word made.');
  const v8 = nFib >= 0xc1 || id === 0xa5ec && nFib > 105, lid = r.seek(6).u16(), flags = r.seek(10).u16(); if (flags & 0x100) throw new Error('This document is locked with a password.');
  const table: Bytes = v8 ? files?.get(flags & 0x200 ? '1Table' : '0Table') ?? files?.get('1Table') ?? files?.get('0Table') ?? new Uint8Array() : main, data = files?.get('Data') ?? new Uint8Array(), T = new Reader(table), lc = (i: number): Uint8Array => { const p = v8 ? 0x9a + i * 8 : 0x58 + i * (w2 ? 6 : 8); if (p + 8 > main.length) return new Uint8Array(); const at = r.seek(p).u32(), n = w2 ? r.u16() : r.u32(); return at + n <= table.length ? table.subarray(at, at + n) as Uint8Array : new Uint8Array(); };
  const fcMin = r.seek(0x18).u32(), cc = v8 ? 0x4c : 0x34, lens = Array.from({ length: 8 }, (_, i) => Math.max(0, r.seek(cc + i * 4).i32())), starts = lens.map((_, i) => lens.slice(0, i).reduce((a, b) => a + b, 0)), total = lens.reduce((a, b) => a + b, 0); if (total > main.length + 16) throw new Error('This document is damaged.');
  const [TXT, FTN, HDD, , ATN, EDN, TXB] = [0, 1, 2, 3, 4, 5, 6];
  const nums = (b: Uint8Array, each: number, cps = true) => { const n = Math.floor((b.length - 4) / (4 + each)); const q = new Reader(b); return { n: Math.max(0, n), cp: (i: number) => q.seek(i * 4).i32(), at: (i: number) => (n + 1) * 4 + i * each, b, q, cps }; };

  /* Typefaces */
  const fonts: { name: string; cs: number }[] = [];
  { const f = lc(15), q = new Reader(f); if (f.length > 4) { if (v8) q.skip(4); else q.skip(2); while (q.left > 5 && fonts.length < 5000) { const p = q.pos, n = q.u8(); if (!n || p + 1 + n > f.length) break; const cs = f[p + (w2 ? 2 : 4)], b = f.subarray(p + (v8 ? 40 : w2 ? 3 : 6), p + 1 + n); let name = ''; if (v8) { for (let i = 0; i + 1 < b.length; i += 2) { const c = b[i] | b[i + 1] << 8; if (!c) break; name += String.fromCharCode(c); } } else { const z = b.indexOf(0); name = dec(ofCharset(cs)).decode(z < 0 ? b : b.subarray(0, z)); } fonts.push({ name, cs }); q.seek(p + 1 + n); } } }
  const font = (i: number) => fonts[i]?.name ?? '', csOf = new Map(fonts.map(f => [f.name, f.cs]));

  /* Styles */
  const styles: (Style | null)[] = [], sts = lc(1); let stdFont = 0;
  if (w2 && sts.length > 8) {
    const q = new Reader(sts), std = q.u16(), part = () => { const at = q.pos, n = q.u16(), o: (Uint8Array | null)[] = []; while (q.pos < at + n && q.left && o.length < 256) { const k = q.u8(); o.push(k === 255 ? null : q.bytes(Math.min(k, q.left)) as Uint8Array); } q.seek(at + n); return o; };
    const names = part(), cs = part(), ps = part(), m = q.left > 2 ? q.u16() : 0, base: number[] = []; for (let i = 0; i < m && q.left > 1; i++) { q.u8(); base.push(q.u8()); } const only = names.length === 1;
    for (let i = 0; i < names.length; i++) { const stc = only ? 0 : i - std & 255, h = stc >= 247 && stc <= 255 ? 256 - stc : 0; if (!cs[i] && !ps[i] && !names[i]) continue; styles[stc] = { name: h ? `heading ${h}` : dec('windows-1252').decode(names[i] ?? new Uint8Array()), kind: 1, base: base[i] === 222 || base[i] === stc || base[i] === undefined ? 0xfff : base[i], papx: ps[i]?.subarray(7), chpx: cs[i] ?? undefined }; }
  } else if (sts.length > 20) { const q = new Reader(sts), n = q.u16(), cstd = q.u16(), size = q.u16(); if (n >= 14) stdFont = new Reader(sts).seek(2 + 12).u16(); q.seek(2 + n); for (let i = 0; i < cstd && q.left >= 2; i++) { const l = q.u16(), at = q.pos; if (!l) { styles.push(null); continue; } if (at + l > sts.length) break; const w1 = q.seek(at + 2).u16(), w2 = q.u16(); let p = at + size, name = ''; if (v8) { const k = sts[p] | sts[p + 1] << 8; p += 2; name = dec('utf-16le').decode(sts.subarray(p, p + k * 2)); p += k * 2 + 2; } else { const k = sts[p++]; name = dec('windows-1252').decode(sts.subarray(p, p + k)); p += k + 1; }
    const s: Style = { name, kind: w1 & 15, base: w1 >> 4 }, ups: Uint8Array[] = []; for (let u = 0; u < (w2 & 15) && p + 2 <= at + l; u++) { if ((p - at) & 1) p++; const k = sts[p] | sts[p + 1] << 8; p += 2; ups.push(sts.subarray(p, Math.min(at + l, p + k))); p += k; } if (s.kind === 1) { s.papx = ups[0]?.subarray(2); s.chpx = ups[1]; } else if (s.kind === 2) s.chpx = ups[0]; styles.push(s); q.seek(at + l); } }
  const old = !v8, cut = (b: Uint8Array, a: number, z: number) => split(b, a, z, old, w2), run = (c: Chp, x: Extra, b: Uint8Array, a: number, z: number, k: Ctx, base: Chp) => w2 ? charsOf2(c, x, b, a, z, k) : charProps(c, x, b, cut(b, a, z), k, base), stdChp = (): Chp => ({ font: font(stdFont) || 'Times New Roman', size: 10 }), x0: Extra = {};
  const ctx: Ctx = { font, charStyle: (c, istd) => { const go = (i: number, d: number) => { const s = styles[i]; if (!s || s.kind !== 2 || d > 12) return; if (s.base < styles.length) go(s.base, d + 1); if (s.chpx) charProps(c, {}, s.chpx, split(s.chpx, 0, s.chpx.length, old).filter(q => q.op !== 0x4a30), ctx, { ...c }); }; go(istd, 0); } };

  /* Lists */
  const lists = new Map<number, List>(), lfos: { list?: List; over: Map<number, { start?: number; lvl?: Lvl }>; begun: Set<number> }[] = [];
  const readLvl = (q: Reader): Lvl => { const start = q.i32(), how = q.u8(), fl = q.u8(); q.skip(9); const follow = q.u8(); q.skip(8); const nc = q.u8(), np = q.u8(); q.skip(2); const papx = q.bytes(np) as Uint8Array, chpx = q.bytes(nc) as Uint8Array, n = q.u16(); return { start, how, follow, papx, chpx, text: dec('utf-16le').decode(q.bytes(n * 2)), legal: !!(fl & 4) }; };
  if (v8) try {
    const fl = r.seek(0x9a + 73 * 8).u32(), ln = r.u32(); if (ln > 2 && fl < table.length) { T.seek(fl); const n = T.u16(), heads: { id: number; simple: boolean }[] = []; for (let i = 0; i < n; i++) { const id = T.i32(); T.skip(22); heads.push({ id, simple: !!(T.u8() & 1) }); T.skip(1); } for (const h of heads) { const l: List = { id: h.id, lvls: [], seen: Array(9).fill(0), used: Array(9).fill(false) }; for (let k = 0; k < (h.simple ? 1 : 9); k++) l.lvls.push(readLvl(T)); lists.set(h.id, l); } }
    const fo = r.seek(0x9a + 74 * 8).u32(), on = r.u32(); if (on > 4 && fo < table.length) { T.seek(fo); const n = Math.min(T.u32(), 20000), k: number[] = []; for (let i = 0; i < n; i++) { const id = T.i32(); T.skip(8); k.push(T.u8()); T.skip(3); lfos.push({ list: lists.get(id), over: new Map(), begun: new Set() }); } for (let i = 0; i < n; i++) { T.skip(4); for (let j = 0; j < k[i]; j++) { const s = T.i32(), f = T.u32(), o: { start?: number; lvl?: Lvl } = {}; if (f & 16) o.start = s; if (f & 32) { o.lvl = readLvl(T); if (f & 16) o.start = o.lvl.start; } lfos[i].over.set(f & 15, o); } } }
  } catch { /* numbers that could be read stay */ }
  const lvlOf = (s: PState) => { const f = lfos[s.ilfo - 1]; return f && (f.over.get(s.ilvl)?.lvl ?? f.list?.lvls[s.ilvl]); };
  const listProps = (p: Pap, s: PState) => { const l = lvlOf(s); if (l) paraProps(p, s, l.papx, split(l.papx, 0, l.papx.length, false).filter(q => q.op !== 0x460b && q.op !== 0x260a), () => {}); };
  const styleOf = (i: number, d = 0): { p: Pap; s: PState; c: Chp } => {
    const s = styles[i]; if (!s || d > 20 || s.kind !== 1) return { p: flat(), s: fresh(i), c: stdChp() }; if (s.p && s.c && s.s) return { p: s.p, s: s.s, c: s.c };
    const b = s.base < 0xfff && s.base !== i ? styleOf(s.base, d + 1) : { p: flat(), s: fresh(i), c: stdChp() }, p = { ...b.p, box: b.p.box && { ...b.p.box } }, st = { ...b.s, istd: i }, c = { ...b.c };
    if (s.papx) paraProps(p, st, s.papx, cut(s.papx, 0, s.papx.length), listProps); if (s.chpx) run(c, {}, s.chpx, 0, s.chpx.length, ctx, { ...c }); if (!w2 && i >= 1 && i <= 9) p.level ??= i; const h = /^(?:heading|überschrift|titre|título|titolo|kop|rubrik) (\d)$/i.exec(s.name); if (h) p.level = +h[1]; if (/^title$/i.test(s.name)) p.level = 1; s.p = p; s.s = st; s.c = c; return { p, s: st, c };
  };

  /* Pieces of text */
  const pieces: Piece[] = [], grp: Uint8Array[] = [], clx = lc(33);
  if (clx.length) { let p = 0; while (p < clx.length) { const k = clx[p++]; if (k === 1) { const n = clx[p] | clx[p + 1] << 8; grp.push(clx.subarray(p + 2, p + 2 + n)); p += 2 + n; } else if (k === 2) { const n = new Reader(clx).seek(p).u32(), t = nums(clx.subarray(p + 4, p + 4 + n), 8); for (let i = 0; i < t.n; i++) { const a = t.at(i), fc = t.q.seek(a + 2).u32(), prm = t.q.u16(), cp = t.cp(i), end = t.cp(i + 1); if (end <= cp) continue; const thin = v8 && !!(fc & 0x40000000); pieces.push({ cp, end, fc: thin ? (fc & 0x3fffffff) >>> 1 : fc, wide: v8 && !thin, prm }); } break; } else break; } }
  if (!pieces.length) pieces.push({ cp: 0, end: total, fc: fcMin, wide: v8 && !!(flags & 0x1000), prm: 0 });

  /* Formatting pages */
  const pages = (b: Uint8Array, first: number, many: number) => { const w = v8 ? 4 : 2, t = nums(b, w), l: { fc: number; pn: number }[] = []; for (let i = 0; i < t.n; i++) l.push({ fc: t.cp(i), pn: v8 ? t.q.seek(t.at(i)).u32() & 0x3fffff : t.q.seek(t.at(i)).u16() }); if (!v8 && l.length < many && l.length) for (let k = l.length; k < Math.min(many, 5000); k++) l.push({ fc: 0, pn: first + k }); return l; };
  interface Fk { a: number; z: number; at: number; n: number; istd: number }
  const fkps = (l: { pn: number }[], para: boolean): Fk[] => { const o: Fk[] = [], done = new Set<number>(); for (const { pn } of l) { const P = pn * 512; if (done.has(pn) || P + 512 > main.length) continue; done.add(pn); const n = main[P + 511], bx = para && !w2 ? v8 ? 13 : 7 : 1; if (4 * (n + 1) + n * bx > 511) continue; for (let i = 0; i < n; i++) { const a = r.seek(P + i * 4).u32(), z = r.u32(), off = main[P + (n + 1) * 4 + i * bx] * 2; if (z <= a) continue; let at = P + off, len = 0, istd = 0; if (off) { if (!para) { len = main[at++]; } else { let c = main[at++]; if (v8) len = c ? c * 2 - 1 : (main[at++] ?? 0) * 2; else len = c * 2; istd = w2 ? main[at] : main[at] | main[at + 1] << 8; at += w2 ? 7 : 2; len -= w2 ? 7 : 2; } } o.push({ a, z, at, n: Math.max(0, Math.min(len, P + 511 - at)), istd }); } } return o.sort((x, y) => x.a - y.a); };
  const pn = (p: number) => r.seek(p).u16(), pf = w2 ? 0x13e : 0x18a, chpx = fkps(pages(lc(12), v8 ? 0 : pn(pf), v8 ? 0 : pn(pf + 4)), false), papx = fkps(pages(lc(13), v8 ? 0 : pn(pf + 2), v8 ? 0 : pn(pf + 6)), true);
  const find = (l: Fk[], fc: number) => { let a = 0, b = l.length; while (a < b) { const m = a + b >> 1; l[m].z <= fc ? a = m + 1 : b = m; } return l[a] && l[a].a <= fc ? l[a] : null; };
  const pieceAt = (cp: number) => { let a = 0, b = pieces.length; while (a < b) { const m = a + b >> 1; pieces[m].end <= cp ? a = m + 1 : b = m; } return pieces[a] && pieces[a].cp <= cp ? pieces[a] : null; };
  const place = (cp: number) => { const p = pieceAt(cp); return p ? p.fc + (cp - p.cp) * (p.wide ? 2 : 1) : -1; };
  const PRM: Record<number, number> = { 5: 0x2403, 7: 0x2405, 9: 0x2407, 24: 0x2416, 25: 0x2417, 65: 0x0800, 66: 0x0801, 67: 0x0802, 85: 0x0835, 86: 0x0836, 87: 0x0837, 88: 0x0838, 89: 0x0839, 90: 0x083a, 91: 0x083b, 92: 0x083c, 94: 0x2a3e, 98: 0x2a42, 104: 0x2a48 };
  const extra = (prm: number): { b: Uint8Array; l: Sprm[] } | null => { if (!prm) return null; if (prm & 1) { const g = grp[prm >> 1]; return g ? { b: g, l: cut(g, 0, g.length) } : null; } const op = PRM[prm >> 1 & 0x7f]; return op ? { b: new Uint8Array([prm >> 8]), l: [{ op, at: 0, n: 1 }] } : null; };
  const base8 = LANG[lid & 0x3ff] ?? 'windows-1252', album = new Album(), art: Art = v8 ? drawings(main, lc(50), lc(40), album, lc(41)) : { shape: async () => null, texts: new Map(), lost: 0 };

  /** Paragraph ends, in order. */
  const letters = (a: number, z: number) => { let s = ''; for (const p of pieces) { const x = Math.max(a, p.cp), y = Math.min(z, p.end); if (y <= x) continue; const at = p.fc + (x - p.cp) * (p.wide ? 2 : 1), n = (y - x) * (p.wide ? 2 : 1); const b = main.subarray(at, Math.min(main.length, at + n)); if (p.wide) for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] | b[i + 1] << 8); else for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); s = s.padEnd(y - a, ' '); } return s; };
  const refs = new Map<number, number>(), notes: Note[] = [], later: { n: number; a: number; z: number }[] = [];
  const noteRefs = (ref: number, txt: number, each: number, sub: number, kind: Note['kind']) => { const R = nums(lc(ref), each), X = nums(lc(txt), 0); let k = 0; for (let i = 0; i < R.n && i < 5000; i++) { const cp = R.cp(i), a = X.cp(i), z = X.cp(i + 1); if (z <= a) continue; const auto = kind === 'comment' || each < 2 || R.q.seek(R.at(i)).u16() !== 0, label = kind === 'end' ? count(++k, 2) : auto ? String(++k) : ''; refs.set(cp, notes.length); later.push({ n: notes.length, a: starts[sub] + a, z: starts[sub] + z }); notes.push({ kind, label, blocks: [] }); } };
  noteRefs(2, 3, 2, FTN, 'foot'); noteRefs(46, 47, 2, EDN, 'end'); noteRefs(4, 5, v8 ? 30 : 20, ATN, 'comment');
  const marks = new Map<number, string[]>(); { const n = lc(21), q = new Reader(n), names: string[] = []; try { if (v8) { q.skip(2); const c = q.u16(); q.skip(2); for (let i = 0; i < c && i < 20000; i++) names.push(dec('utf-16le').decode(q.bytes(q.u16() * 2))); } else { q.skip(2); while (q.left > 1 && names.length < 20000) names.push(q.str(q.u8())); } } catch { /* what was read */ } const b = nums(lc(22), v8 ? 4 : 2); for (let i = 0; i < b.n && i < names.length; i++) { const cp = b.cp(i); marks.set(cp, [...marks.get(cp) ?? [], names[i]]); } }

  let sectionW = 0, first = false; const secs = nums(lc(6), w2 ? 6 : 12); let ihdt = 0;
  for (let i = 0; i < Math.min(secs.n, 1); i++) { const fc = secs.q.seek(secs.at(i) + 2).u32(); let W = 12240, L = 1800, R = 1800; if (fc < main.length - 2) { const n = r.seek(fc).u16() & (w2 ? 255 : 0xffff), z = fc + (w2 ? 1 : 2); for (const { op, at } of cut(main as Uint8Array, z, z + n)) { const u = r.seek(at).left > 1 ? r.u16() : 0; if (op === 0xb01f) W = u; else if (op === 0xb021) L = u; else if (op === 0xb022) R = u; else if (op === 0x300a) first = !!main[at]; else if (op === 0x13153) ihdt = main[at]; } } sectionW = (W - L - R) / 20; }
  const dop = lc(31), tabEvery = dop.length > 12 ? (new Reader(dop).seek(10).u16() || 720) / 20 : 36;

  const story = async (from: number, to: number, depth = 0): Promise<Block[]> => {
    const flow = new Flow(), S = letters(from, to), fields = new Fields(); let cp = from, items: Item[] = [], broke = false, tell = false;
    const stop = new RegExp('[\\r\\u0007\\f]', 'g');
    while (cp < to) {
      stop.lastIndex = cp - from; const m = stop.exec(S), end = m ? from + m.index : to - 1; let ch = m?.[0] ?? '\r';
      const pfc = place(end), k = pfc < 0 ? null : find(papx, pfc), istd = k?.istd ?? 0, st = styleOf(istd), p: Pap = { ...st.p, box: st.p.box && { ...st.p.box } }, s: PState = { ...st.s }; let row: { b: Uint8Array; l: Sprm[] } | null = null;
      if (k?.n) { let b = main as Uint8Array, l = cut(b, k.at, k.at + k.n); const huge = l.find(q => q.op === 0x6646 || q.op === 0x6645); if (huge) { const at = r.seek(huge.at).u32(); if (at + 2 <= data.length) { const n = data[at] | data[at + 1] << 8; paraProps(p, s, b, l, listProps); b = data; l = split(b, at + 2, at + 2 + n, old); } } paraProps(p, s, b, l, listProps); row = { b, l }; }
      const more = extra(pieceAt(end)?.prm ?? 0); if (more) paraProps(p, s, more.b, more.l, listProps); if (s.snug) p.snug = String(istd);
      if (s.pos && !s.inTable) { const { x, w, wrap } = s.pos; if (p.drop) { /* set by its own rule */ } else if (w > 200 && wrap !== 1 && wrap !== 3) p.frame = { w: w / 20, side: x === -8 || x === -16 || x > sectionW * 10 ? 'right' : x === -4 ? 'none' : 'left' }; }
      const page = ch === '\f'; if (broke) { p.newPage = true; broke = false; }

      /* Runs */
      let q = cp; const own = st.c; let endC: Chp = own;
      const chpAt = (at: number): { c: Chp; x: Extra; z: number } => { const pc = pieceAt(at), fc = place(at), f = fc < 0 ? null : find(chpx, fc); let c: Chp = { ...own }, x: Extra = x0; let z = end + 1; if (pc) z = Math.min(z, pc.end); if (f && pc) { z = Math.min(z, at + Math.max(1, Math.ceil((f.z - fc) / (pc.wide ? 2 : 1)))); if (f.n) { x = {}; run(c, x, main as Uint8Array, f.at, f.at + f.n, ctx, own); } } const e = extra(pc?.prm ?? 0); if (e) { if (x === x0) x = {}; charProps(c, x, e.b, e.l, ctx, own); } return { c, x, z }; };
      const num = label(s, own, end); if (num) items.push(...num);
      while (q <= end) {
        const { c, x, z } = chpAt(q); let t = S.slice(q - from, z - from); if (z > end) { endC = c; t = t.slice(0, t.length - 1); }
        if (marks.size) for (let i = q; i < z; i++) { const g = marks.get(i); if (g && depth === 0) for (const n of g) items.push({ mark: n }); }
        const put = (t: string, c1 = c) => { if (!t) return; const link = fields.link; if (fields.hidden) { fields.code(t); return; } items.push({ t, c: c1, ...(link ? { link } : {}), ...(fields.kind === 'PAGE' ? { page: true } : {}) }); };
        const pc = pieceAt(q), cs = csOf.get(c.font) ?? 0, narrow = (t: string) => pc?.wide ? t : /[\x80-\xff]/.test(t) && !(cs === 2) ? dec(v8 ? 'windows-1252' : cs > 1 ? ofCharset(cs) : base8).decode(Uint8Array.from(t, h => h.charCodeAt(0))) : t;
        if (x.sym && t) { if (!fields.hidden) for (const h of t) if (h === '(' || x.special) { const g = String.fromCharCode(x.sym.c); put(unsign(x.sym.font, x.sym.wide || x.sym.c < 128 ? g : /symbol|ding/i.test(x.sym.font) ? g : dec(ofCharset(csOf.get(x.sym.font) ?? 0)).decode(new Uint8Array([x.sym.c]))), { ...c, font: x.sym.font }); } q = z; continue; }
        let buf = ''; const flush = () => { if (buf) { put(narrow(buf)); buf = ''; } };
        for (let i = 0; i < t.length; i++) {
          const h = t.charCodeAt(i); if (h >= 32 || h === 9) { if (h === 0x28 && x.special && x.pic === undefined && !pc?.wide && x.sym) continue; buf += t[i]; continue; } flush();
          if (h === 0x13) fields.begin(); else if (h === 0x14) { const g = fields.split(); if (g) put(g); } else if (h === 0x15) { const g = fields.end(); if (g) put(g); }
          else if (h === 0x0b) put('\n'); else if (h === 0x1e) put('\u2011'); else if (h === 0x1f) put('\u00ad'); else if (h === 0x0e) put('\n');
          else if (fields.hidden || c.hide) continue;
          else if (h === 1 && x.special) { if (x.pic !== undefined && !x.obj && !(x.data && fields.kind)) { const g = await inlinePicture(v8 ? data : main as Uint8Array, x.pic, album, v8); if (g) items.push({ pic: g, link: fields.link }); } }
          else if (h === 8 && depth < 3) { const g = await art.shape(q + i - (from >= starts[HDD] && from < starts[HDD] + lens[HDD] ? 1e9 : 0)); if (g?.pic) items.push({ pic: g.pic }); const tx = g && textOf.get(g.id); if (tx) { const side = await story(starts[TXB] + tx[0], starts[TXB] + tx[1], depth + 2); if (side.some(b => !isPara(b) || b.items.length)) items.push({ side, w: g.w, float: g.float, bg: g.bg, line: g.line }); } }
          else if ((h === 2 || h === 5) && x.special) { const n = refs.get(q + i); if (n !== undefined && depth === 0) items.push({ note: n }); }
          else if (h === 0 && x.special) { items.push({ t: '', c, page: true }); }
        } flush();
        for (let i = 0; i < t.length && refs.size && depth === 0; i++) if (t.charCodeAt(i) >= 32) { const n = refs.get(q + i); if (n !== undefined) { notes[n].label ||= t[i]; const last = items[items.length - 1]; if (last && 't' in last && last.t === t) { items.pop(); items.push({ note: n }); } } }
        q = z;
      }
      const level = s.itap || (s.inTable || ch === '\x07' ? 1 : 0), b: Para = { p, items, end: endC }; cp = end + 1; if (page && !level) { if (items.length || !tell) flow.add(b, 0); broke = true; tell = true; items = []; continue; } tell = false; items = [];
      if (!level) { flow.add(b, 0); continue; }
      if (level === 1 && ch === '\x07' ? s.ttp : s.innerTtp) { flow.row(level, cells => rowOf(cells, row)); continue; }
      flow.add(b, level); if (level === 1 ? ch === '\x07' : s.innerCell) flow.cell(level);
    }
    return flow.done();
  };

  const rowOf = (cells: Block[][], px: { b: Uint8Array; l: Sprm[] } | null): Row | null => {
    const t: Tap = tapOf(); if (px) rowProps(t, px.b, px.l); if (!cells.length) return null; const [T0, L0, B0, R0, H0, V0] = t.all, out: Cell[] = [];
    cells.forEach((blocks, i) => { const d = t.cells[i]; if (!d) { out.push({ w: 0, blocks }); return; } if (d.f & 2 && out.length && !(d.f & 1)) { out[out.length - 1].w += d.w; return; } const own = Object.keys(d.box).length > 0 || !t.all.some(Boolean), pick = (k: Side, all: typeof T0, inner: typeof T0, edge: boolean) => own && d.box[k] !== undefined ? d.box[k] : edge ? all : inner; out.push({ w: d.w, blocks, bg: d.bg ?? t.bg, v: d.v, pad: d.pad, down: d.f & 0x40 ? 'start' : d.f & 0x20 ? 'more' : undefined, box: { t: pick('t', T0 ?? H0, T0 ?? H0, true), l: pick('l', L0, V0, i === 0), b: pick('b', B0 ?? H0, B0 ?? H0, true), r: pick('r', R0, V0, i === cells.length - 1) } }); });
    return { left: t.left, h: Math.abs(t.h), cells: out, head: t.head, align: t.align, pad: t.pad ?? Math.max(0, t.gap) };
  };

  /* Numbers in front of paragraphs */
  const older: number[] = Array(10).fill(0); let olderHow = -1;
  const label = (s: PState, own: Chp, end: number): Item[] | null => {
    if (!v8 || s.anld && !s.ilfo) {
      const a = s.anld; if (!a || a.length < 16 || !s.lvlAnm && a[0] > 5) { if (!s.anld) olderHow = -1; return null; } const how = a[0], nb = a[1], na = a[2], text = (o: number, n: number) => dec(base8).decode(a.subarray(20 + o, 20 + o + n)), f = font(a[8] | a[9] << 8), c: Chp = { ...own, font: a[5] & 0x20 || how >= 5 && f ? f || own.font : own.font }; if (a[5] & 1) c.b = !!(a[4] & 1); const lvl = s.lvlAnm ?? 11; if (lvl === 12 || !lvl) return null;
      const w16 = a.length >= 84 ? 2 : 1, tx = (o: number, n: number) => w16 === 2 ? dec('utf-16le').decode(a.subarray(20 + o * 2, 20 + (o + n) * 2)) : text(o, n); if (lvl === 11 || how === 5 && lvl > 9) return [{ t: unsign(c.font, tx(0, nb || 1)) + '\t', c }];
      const i = lvl === 10 ? 0 : lvl - 1; if (lvl === 10 && olderHow !== 10) older[0] = 0; olderHow = lvl; older[i] = (older[i] || (a[10] | a[11] << 8) - 1) + 1; for (let k = i + 1; k < 9; k++) older[k] = 0; return [{ t: tx(0, nb) + count(older[i], how) + tx(nb, na) + '\t', c }];
    }
    if (!s.ilfo || s.ilfo > lfos.length) return null; const f = lfos[s.ilfo - 1], l = lvlOf(s), g = f.list; if (!l || !g) return null; const i = Math.min(8, s.ilvl);
    const o = f.over.get(i); if (o?.start !== undefined && !f.begun.has(i)) { g.seen[i] = o.start; f.begun.add(i); } else g.seen[i] = g.used[i] ? g.seen[i] + 1 : l.start; g.used[i] = true; for (let k = i + 1; k < 9; k++) g.used[k] = false; for (let k = 0; k < i; k++) if (!g.used[k]) { g.seen[k] = g.lvls[k]?.start ?? 1; g.used[k] = true; }
    const c: Chp = { ...own, u: undefined }, fc = place(end), k = fc < 0 ? null : find(chpx, fc); if (k?.n) charProps(c, {}, main as Uint8Array, split(main as Uint8Array, k.at, k.at + k.n, old).filter(q => q.op !== 0x2a3e && q.op !== 0x6a09), ctx, own); charProps(c, {}, l.chpx, split(l.chpx, 0, l.chpx.length, false), ctx, own); c.del = c.ins = undefined; if (c.hide && !own.hide) return null;
    const t = [...l.text].map(h => { const n = h.charCodeAt(0); return n < 9 ? count(g.seen[n], l.legal && n !== i ? 0 : (f.over.get(n)?.lvl ?? g.lvls[n])?.how ?? 0) : h; }).join(''); if (!t) return null; return [{ t: unsign(c.font, t) + (l.follow === 0 ? '\t' : l.follow === 1 ? ' ' : ''), c }];
  };

  const textOf = new Map<number, [number, number]>(); { const t = nums(lc(56), 22); for (let i = 0; i < t.n; i++) { const o = t.at(i), a = t.cp(i), z = t.cp(i + 1) - 1; if (z > a) textOf.set(t.q.seek(o + 14).i32(), [a, z]); } }
  const body = await story(starts[TXT], starts[TXT] + lens[TXT]); for (const { n, a, z } of later) notes[n].blocks = strip(await story(a, z, 1));
  let head: Block[] | undefined, foot: Block[] | undefined;
  { const h = nums(lc(11), 0), part = async (i: number) => { const a = h.cp(i), z = h.cp(i + 1); return i < h.n && z > a + 1 && z <= lens[HDD] ? story(starts[HDD] + a, starts[HDD] + z - 1, 1) : undefined; }; try { if (v8) { head = first ? await part(10) : undefined; foot = first ? await part(11) : undefined; if (!first) { head = await part(7); foot = await part(9); } } else { const seps = dop.length > 1 ? [4, 5, 6].filter(b => dop[0] >> b & 1).length : 0, bits = [1, 2, 4, 8, 16, 32], at = (bit: number) => ihdt & bit ? part(seps + bits.filter(b => b < bit && ihdt & b).length) : undefined; head = await at(first ? 16 : 2); foot = await at(first ? 32 : 8); } } catch { /* the text matters more */ } }
  const doc: Doc = { behind: art.behind, blocks: body, notes, head, foot, width: sectionW > 72 ? sectionW : 432, tab: tabEvery, base: styleOf(0).c, lost: [...album.gaps, ...art.lost ? [art.lost === 1 ? 'one drawing' : `${art.lost} drawings`] : []] };
  return render(doc, album.images, {});
}
/** The reference mark a note begins with is drawn beside it already. */
const strip = (l: Block[]) => { const f = l[0]; if (f && isPara(f)) { const i = f.items.find(i => 't' in i) as { t: string } | undefined; if (i) i.t = i.t.replace(/^[ \t]+/, ''); } return l; };
