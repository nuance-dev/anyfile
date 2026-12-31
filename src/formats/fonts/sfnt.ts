import { cmap } from '../../core/cmap.ts';
import { concat } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened, View } from '../../core/types.ts';
import { type Cff, readCff, readTtf, type2 } from '../postscript/outline.ts';
import { bad, byName, clean, type Dots, dOf, type Drawn, type FontView, inflate, many, pixels, Reader, shapes, sids, std } from './kit.ts';

export { cmap };
export type Tables = Map<string, Bytes>;
const W2 = 'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill'.match(/.{4}( |$)/g)!.map(s => s.slice(0, 4));

/** The tables of one font. at: where its list begins, inside a collection. */
export function tables(b: Bytes, at = 0): Tables {
  const r = new Reader(b, false, at), sig = r.u32(); if (![0x10000, 0x4f54544f, 0x74727565, 0x74797031, 0x20000].includes(sig)) bad('This is not a font.'); const n = r.u16(), t: Tables = new Map(); if (!n || n > 512) bad('This is not a font.'); r.skip(6);
  for (let i = 0; i < n; i++) { const tag = r.str(4); r.skip(4); const o = r.u32(), l = r.u32(); if (o < b.length) t.set(tag, b.subarray(o, o + l)); } return t;
}
async function woff(b: Bytes): Promise<Tables> {
  const r = new Reader(b, false, 12), n = r.u16(), t: Tables = new Map(); if (n > 512) bad('This is not a font.'); r.seek(44); let room = 1 << 28;
  for (let i = 0; i < n; i++) { const tag = r.str(4), o = r.u32(), c = r.u32(), l = r.u32(); r.skip(4); if (o + c > b.length) bad('The end of this font is missing.'); if ((room -= l) < 0) bad('This font is too big.'); const d = b.subarray(o, o + c); t.set(tag, c < l ? await inflate(d, 'deflate', l + 64) : d); } return t;
}
async function woff2(b: Bytes): Promise<Tables> {
  const r = new Reader(b, false, 12), n = r.u16(), packed = r.seek(20).u32(), t: Tables = new Map(), at: [string, number, number][] = []; if (r.seek(4).u32() === 0x74746366) return t; if (n > 512) bad('This is not a font.'); r.seek(48);
  const num = () => { let v = 0; for (let i = 0; i < 5; i++) { const c = r.u8(); v = v * 128 + (c & 127); if (!(c & 128)) break; } return v; }; let p = 0;
  for (let i = 0; i < n; i++) { const f = r.u8(), tag = (f & 63) === 63 ? r.str(4) : W2[f & 63], v = f >> 6, size = num(), turned = tag === 'glyf' || tag === 'loca' ? v !== 3 : v !== 0, l = turned ? num() : size; if (!turned) at.push([tag, p, l]); p += l; }
  if (p > 1 << 28) bad('This font is too big.'); const all: Uint8Array | null = (await import('brotli/decompress.js')).decompress(r.bytes(packed) as Uint8Array<ArrayBuffer>, p); if (!all || all.length < p) bad('This font is damaged.'); for (const [tag, o, l] of at) t.set(tag, all!.subarray(o, o + l)); return t;
}
/** Puts tables back into a file a browser takes. */
export function pack(t: Tables): Uint8Array {
  const tags = [...t.keys()].sort(), n = tags.length, head = new Uint8Array(12 + n * 16), v = new DataView(head.buffer), parts: Bytes[] = [head], p2 = 2 ** Math.floor(Math.log2(n)); let at = head.length;
  v.setUint32(0, t.has('CFF ') || t.has('CFF2') ? 0x4f54544f : 0x10000); v.setUint16(4, n); v.setUint16(6, p2 * 16); v.setUint16(8, Math.log2(p2)); v.setUint16(10, n * 16 - p2 * 16);
  tags.forEach((tag, i) => { const d = t.get(tag)!, q = 12 + i * 16; let s = 0; for (let k = 0; k < d.length; k += 4) s = s + ((d[k] << 24 | (d[k + 1] ?? 0) << 16 | (d[k + 2] ?? 0) << 8 | (d[k + 3] ?? 0)) >>> 0) >>> 0; for (let k = 0; k < 4; k++) head[q + k] = tag.charCodeAt(k); v.setUint32(q + 4, s); v.setUint32(q + 8, at); v.setUint32(q + 12, d.length); const pad = -d.length & 3; parts.push(d); if (pad) parts.push(new Uint8Array(pad)); at += d.length + pad; });
  return concat(parts);
}

function names(b?: Bytes): Map<number, string> {
  const out = new Map<number, string>(), rank = new Map<number, number>(); if (!b || b.length < 6) return out; const r = new Reader(b, false, 2), n = r.u16(), at = r.u16();
  try { for (let i = 0; i < n; i++) { const p = r.u16(), e = r.u16(), l = r.u16(), id = r.u16(), len = r.u16(), o = r.u16(), k = p === 3 ? l === 0x409 ? 4 : (l & 255) === 9 ? 3 : 1 : p === 1 ? e === 0 && l === 0 ? 2 : 0 : p === 0 ? 2 : 0; if (k <= (rank.get(id) ?? -1)) continue; const d = b.subarray(at + o, at + o + len), s = clean(new TextDecoder(p === 1 ? 'macintosh' : 'utf-16be').decode(d)); if (s) { out.set(id, s); rank.set(id, k); } } } catch { /* a cut list of names */ } return out;
}
// Keep the same small set of aliases for a fallback outline and for a bitmap.
function characters(t: Tables) {
  const back = new Map<number, number[]>();
  for (const [c, g] of cmap(t.get('cmap'), t.get('maxp'))) {
    const codes = back.get(g);
    if (!codes) back.set(g, [c]);
    else if (codes.length < 4) codes.push(c);
  }
  return back;
}

/** Bitmap letters kept inside a font (EBDT, or bdat on a Mac): the biggest size, and the others. */
function strikes(t: Tables, name: string): { name: string; view: FontView; ppem: number }[] {
  const loc = t.get('EBLC') ?? t.get('bloc'), dat = t.get('EBDT') ?? t.get('bdat'); if (!loc || !dat) return []; const r = new Reader(loc, false, 4), n = Math.min(r.u32(), 64), out: { name: string; view: FontView; ppem: number }[] = [], back = characters(t);
  const maxp = t.get('maxp'), total = maxp && maxp.length >= 6 ? maxp[4] << 8 | maxp[5] : 65536;
  // Budget decoded ink and the padded cells together, across all sizes. Different
  // index tables can point back to the same bytes, even for empty letters.
  let room = 1 << 26, runs = 1 << 17, records = 1 << 19;
  for (let i = 0; i < n; i++) {
    r.seek(8 + i * 48); const arr = r.u32(), size = r.u32(), subs = r.u32(); r.skip(4); const asc = r.i8(), desc = r.i8(); r.skip(26); const ppem = r.u8(); r.skip(1); const depth = r.u8(), list: Dots[] = [];
    if (![1, 2, 4, 8].includes(depth) || arr + size > loc.length || subs > 65535 || subs * 8 > size) continue;
    const index = new Reader(loc.subarray(arr, arr + size), false);
    const metrics = (d: Reader) => ({ h: d.u8(), w: d.u8(), x: d.i8(), y: d.i8(), adv: d.u8() });
    const seen = new Set<number>();
    const draw = (g: number, o: number, end: number, fmt: number, met?: ReturnType<typeof metrics>) => {
      if (!g || g >= total || seen.has(g) || o < 4 || end <= o || end > dat.length) return;
      const d = new Reader(dat.subarray(o, end), false);
      if (![1, 2, 5, 6, 7].includes(fmt) || d.left < (fmt === 5 ? 0 : fmt >= 6 ? 8 : 5)) return;
      const m = fmt === 5 ? met : metrics(d);
      if (!m) return;
      if (fmt >= 6) d.skip(3);
      const { w, h } = m, tight = fmt === 2 || fmt === 5 || fmt === 7, row = w * depth + 7 >> 3;
      const need = tight ? w * h * depth + 7 >> 3 : row * h;
      if (need > d.left) return;
      if ((room -= w * h) < 0) return;
      const ink = new Uint8Array(w * h), max = (1 << depth) - 1, src = d.bytes(need);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const q = tight ? (y * w + x) * depth : y * row * 8 + x * depth;
        ink[y * w + x] = (src[q >> 3] >> 8 - depth - (q & 7) & max) * 255 / max;
      }
      seen.add(g);
      for (const code of back.get(g) ?? [undefined]) {
        list.push({ code, w, h, x: m.x, top: -m.y, adv: m.adv, ink });
      }
    };
    for (let s = 0; s < subs; s++) {
      if (--runs < 0) bad('This font is too big.');
      try {
        index.seek(s * 8);
        const first = index.u16(), last = index.u16(), at = index.u32();
        if (at < subs * 8) continue;
        index.seek(at);
        const f = index.u16(), fmt = index.u16(), base = index.u32();
        if (last < first || last >= total) continue;
        const count = last - first + 1;
        if ((records -= count) < 0) break;
        if (f === 1 || f === 3) {
          const offset = () => f === 1 ? index.u32() : index.u16();
          let a = offset();
          for (let g = first; g <= last; g++) {
            const z = offset(); draw(g, base + a, base + z, fmt); a = z;
          }
        } else if (f === 2 || f === 5) {
          const size = index.u32(), m = metrics(index); index.skip(3);
          const n = f === 2 ? count : index.u32();
          if (!size || n > count) continue;
          for (let k = 0; k < n; k++) {
            const g = f === 2 ? first + k : index.u16();
            if (g >= first && g <= last) draw(g, base + k * size, base + (k + 1) * size, fmt, m);
          }
        } else if (f === 4) {
          const n = index.u32();
          if (n > count) continue;
          let g = index.u16(), a = index.u16();
          for (let k = 0; k < n; k++) {
            const next = index.u16(), z = index.u16();
            if (g >= first && g <= last) draw(g, base + a, base + z, fmt);
            g = next; a = z;
          }
        }
      } catch { /* one damaged run of letters */ }
    }
    if (room < 0 || records < 0 || list.length > 40000) bad('This font is too big.');
    if (!list.length) continue;
    let up = Math.max(0, asc), down = Math.max(0, -desc), width = 0;
    for (const g of list) {
      if (g.h) { up = Math.max(up, -g.top!); down = Math.max(down, g.top! + g.h); }
      width += Math.max(1, g.adv!, g.x! + g.w) - Math.min(0, g.x!);
    }
    const height = Math.max(1, up + down);
    if ((room -= width * height) < 0) bad('This font is too big.');
    for (const g of list) g.top! += up;
    out.push({ name: `${ppem} px`, ppem, view: pixels(name, list, height) });
  }
  return out.sort((a, z) => z.ppem - a.ppem);
}

const LICENCE: [RegExp, string][] = [[/Open Font License|\bOFL\b/i, 'Open Font License'], [/Apache/i, 'Apache'], [/CC0|public domain/i, 'Public domain']];
export async function face(b: Bytes, t: Tables, fallback: string, whole = b): Promise<{ name: string; view: FontView; facts: NonNullable<Opened['facts']>; also: { name: string; view: View }[] }> {
  const nm = names(t.get('name')), family = nm.get(16) ?? nm.get(1), said = nm.get(17) ?? nm.get(2) ?? '', style = t.has('fvar') ? /italic|oblique/i.exec(said)?.[0] ?? '' : said, title = family ? /^(regular|normal|book|roman)$/i.test(style) || !style ? family : `${family} ${style}` : nm.get(4) ?? fallback.replace(/\.[^.]+$/, ''), maxp = t.get('maxp'), total = maxp && maxp.length > 5 ? maxp[4] << 8 | maxp[5] : 0;
  const law = `${nm.get(13) ?? ''} ${nm.get(14) ?? ''} ${nm.get(0) ?? ''}`, axes = t.get('fvar') && t.get('fvar')!.length > 9 ? t.get('fvar')![9] : 0;
  const facts = { Style: style || undefined, Glyphs: total || undefined, Axes: axes || undefined, Colour: ['COLR', 'CBDT', 'sbix', 'SVG '].some(x => t.has(x)) ? 'yes' : undefined, Designer: nm.get(9)?.slice(0, 80), Maker: nm.get(8)?.slice(0, 80), Version: nm.get(5)?.replace(/^Version\s*/i, '').slice(0, 40), Licence: LICENCE.find(l => l[0].test(law))?.[1] };
  const glyf = t.get('glyf'), hasShapes = !!(glyf?.length && glyf.length > 4) || t.has('CFF ') || t.has('CFF2') || t.has('sbix') || t.has('CBDT') || t.has('SVG ');
  if (!hasShapes) { const s = strikes(t, title); if (!s.length) bad('There are no letters in this font.'); return { name: title, view: s[0].view, facts: { ...facts, Sizes: s.map(x => x.name).join(', ') }, also: s.slice(1, 4) }; }
  const view: FontView = { kind: 'font', name: title, blob: { type: 'font/sfnt', data: whole } };
  // Drawn letters stand in when the browser will not have the font, and show those no character leads to.
  if (total && total < 5000 && !facts.Colour && !t.has('CFF2')) try { const l = outlines(t); if (l.glyphs.some(g => g.d)) { view.glyphs = l.glyphs; view.em = l.em; } } catch { /* the font itself is enough */ }
  return { name: title, view, facts, also: [] };
}
/** Every letter drawn, with the character that leads to it. */
export function outlines(t: Tables): { glyphs: Drawn[]; em: number } {
  const back = characters(t);
  const cf = t.get('CFF '), hm = t.get('hmtx'), hh = t.get('hhea'), nh = hh && hh.length > 35 ? hh[34] << 8 | hh[35] : 0; let n: number, em: number, draw: (g: number) => { d: ArrayLike<number>; w: number };
  if (cf) { const c = readCff(cf, sids, std); n = c.glyphs.length; const head = t.get('head'); em = head && head.length > 19 ? head[18] << 8 | head[19] : 1000; draw = g => { const o = cffGlyph(c, g), p = Math.min(g, nh - 1) * 4; return { d: o.d, w: nh && hm && p + 1 < hm.length ? hm[p] << 8 | hm[p + 1] : o.w }; }; }
  else { const need = new Map([...t].filter(([k]) => ['head', 'loca', 'glyf', 'hmtx', 'hhea', 'maxp'].includes(k))), f = readTtf(pack(need)); n = f.count; em = f.upem; draw = g => f.glyph(g); }
  const glyphs: Drawn[] = []; for (let g = 0; g < n; g++) { let o; try { o = draw(g); } catch { continue; } const d = dOf(o.d), codes = back.get(g); if (codes) for (const code of codes) glyphs.push({ d, w: o.w, code }); else if (g && d) glyphs.push({ d, w: o.w }); } return { glyphs, em };
}
function cffGlyph(c: Cff, g: number) { const o = type2(c.glyphs[g], c, g); if (o.acc) { const at = (k: number) => c.names.indexOf(std[k]), b = at(o.acc.b), a = at(o.acc.a); if (b > 0 && a > 0) { const B = type2(c.glyphs[b], c, b).d, A = type2(c.glyphs[a], c, a).d.slice(); for (let i = 0; i < A.length;) { const n = [1, 1, 3, 0][A[i++]]; for (let j = 0; j < n; j++, i += 2) { A[i] += o.acc.x; A[i + 1] += o.acc.y; } } o.d = [...B, ...A]; } } return o; }

export function bare(b: Bytes, name: string): Opened {
  const c = readCff(b, sids, std), em = Math.round(1 / (c.matrix[0] || .001)), own = new Map<string, number>(); c.encoding.forEach((n, i) => { if (n !== '.notdef' && !own.has(n)) own.set(n, i); }); const glyphs: Drawn[] = []; if (c.glyphs.length > 65535) bad('This font is damaged.');
  for (let g = 0; g < c.glyphs.length; g++) try { const o = cffGlyph(c, g), n = c.names[g] ?? '', d = dOf(o.d), code = byName(n) ?? (own.get(n)! > 32 && own.get(n)! < 127 ? own.get(n) : undefined); if (g && (d || code !== undefined)) glyphs.push({ d, w: o.w, code }); } catch { /* one damaged letter */ }
  return { view: shapes(c.name || name, glyphs, em), facts: { Glyphs: c.glyphs.length } };
}

export async function sfnt({ bytes: b, name }: Input): Promise<Opened> {
  const sig = new Reader(b, false).u32(); if (sig === 0x774f4646) { const f = await face(b, await woff(b), name); return { view: f.view, facts: f.facts, also: f.also }; }
  if (sig === 0x774f4632) { const t = await woff2(b), f = t.size ? await face(b, new Map([...t, ['glyf', new Uint8Array(8)]]), name) : null; if (f) { delete f.view.glyphs; return { view: f.view, facts: f.facts }; } return { view: { kind: 'font', name: name.replace(/\.[^.]+$/, ''), blob: { type: 'font/woff2', data: b } } }; }
  const t = tables(b), f = await face(b, t, name); return { view: f.view, facts: f.facts, also: f.also };
}
export async function collection({ bytes: b, name }: Input): Promise<Opened> {
  const r = new Reader(b, false, 8), n = r.u32(); if (!n || n > 256) bad('This is not a font collection.'); const at = Array.from({ length: n }, () => r.u32()), fonts: { name: string; view: View }[] = []; let facts: Opened['facts'] = {};
  for (const [i, o] of at.entries()) { if (i && b.length > 3e7 && i > 1) break; try { const t = tables(b, o), f = await face(b, t, name, i < 4 ? pack(t) : new Uint8Array()); if (!fonts.length) facts = f.facts; fonts.push(f); } catch { /* one damaged font */ } }
  return many(fonts, { ...facts, Style: undefined, Fonts: n });
}

/** The old web font of Internet Explorer: a header, then the font, sometimes scrambled or packed. */
export async function eot(b: Bytes, name: string): Promise<Opened> {
  const r = new Reader(b, true), size = r.u32(), len = r.u32(), ver = r.u32(), flags = r.u32(); if (r.seek(34).u16() !== 0x504c || ![0x10000, 0x20001, 0x20002].includes(ver)) bad('This is not a web font.');
  if (len > size || size > b.length + 3) bad('The end of this font is missing.'); let d = b.subarray(size - len, size); if (flags & 0x10000000) d = d.map(x => x ^ 0x50);
  if (flags & 4) d = (await import('./mtx.ts')).unpack(d); const f = await face(d, tables(d), name); return { view: f.view, facts: f.facts, also: f.also };
}

/** A TrueType font wrapped for a printer: the tables as hex, and names for the letters. */
export function type42(s: string, name: string): Opened {
  const a = s.indexOf('/sfnts'), z = s.indexOf(']', a); if (a < 0) bad('This is not a printer font.'); const parts: Bytes[] = [];
  for (const m of s.slice(a, z < 0 ? undefined : z).matchAll(/<([\da-fA-F\s]*)>/g)) { const h = m[1].replace(/\s+/g, ''), o = new Uint8Array(h.length >> 1); for (let i = 0; i < o.length; i++) o[i] = parseInt(h.substr(i * 2, 2), 16); parts.push(o.length & 1 ? o.subarray(0, -1) : o); }
  const t = tables(concat(parts)), f = readTtf(pack(t)), glyphs: Drawn[] = [], cs = s.indexOf('/CharStrings', z); if (cs < 0) bad('This printer font names no letters.');
  for (const m of s.slice(cs).matchAll(/\/([^\s/{}[\]()<>]+)\s+(\d+)\s+def/g)) try { const o = f.glyph(+m[2]); if (m[1] !== '.notdef') glyphs.push({ d: dOf(o.d), w: o.w, code: byName(m[1]) }); } catch { /* one damaged letter */ }
  const full = /\/FullName\s*\(([^)]*)\)/.exec(s)?.[1] ?? /\/FontName\s*\/(\S+)/.exec(s)?.[1] ?? name; return { view: shapes(full, glyphs, f.upem), facts: { Glyphs: f.count } };
}

/** fontTools' readable copy of a font. */
export function ttx(s: string, name: string): Opened {
  const at = (t: string, k: string) => new RegExp(`\\b${k}="([^"]*)"`).exec(t)?.[1] ?? '', part = (t: string) => { const a = s.search(new RegExp(`<${t}[ >]`)); if (a < 0) return ''; const z = s.indexOf(`</${t}>`, a); return s.slice(a, z < 0 ? undefined : z); }, num = (t: string, k: string) => parseFloat(at(t, k)) || 0;
  const em = +(/<unitsPerEm value="(\d+)"/.exec(s)?.[1] ?? 1000), widths = new Map<string, number>(); for (const m of part('hmtx').matchAll(/<mtx [^>]*>/g)) widths.set(at(m[0], 'name'), num(m[0], 'width'));
  const codes = new Map<string, number[]>(), cm = part('cmap'), uni = /<cmap_format_(?:4|12)\b[^>]*platformID="(?:3|0)"[^]*?<\/cmap_format_\d+>/.exec(cm)?.[0] ?? cm; for (const m of uni.matchAll(/<map [^>]*>/g)) { const n = at(m[0], 'name'), c = parseInt(at(m[0], 'code'), 16); codes.set(n, [...codes.get(n) ?? [], c]); }
  const src = new Map<string, string>(), gl = part('glyf'); for (const m of gl.matchAll(/<TTGlyph ([^>]*?)(\/>|>)/g)) { const e = m[2] === '/>' ? m.index : gl.indexOf('</TTGlyph>', m.index); src.set(at(m[0], 'name'), gl.slice(m.index, e < 0 ? undefined : e)); }
  const draw = (n: string, m: number[], depth: number): string => {
    const g = src.get(n); if (!g || depth > 6) return ''; let d = ''; const f = (x: number, y: number) => `${+(m[0] * x + m[2] * y + m[4]).toFixed(2)} ${+(m[1] * x + m[3] * y + m[5]).toFixed(2)}`;
    for (const c of g.split('<contour>').slice(1)) { const p = [...c.split('</contour>')[0].matchAll(/<pt [^>]*>/g)].map(q => [num(q[0], 'x'), num(q[0], 'y'), +at(q[0], 'on')]); d += quads(p, f); }
    for (const c of g.matchAll(/<component [^>]*>/g)) { const t = c[0], a = at(t, 'scalex') ? num(t, 'scalex') : at(t, 'scale') ? num(t, 'scale') : 1, e = at(t, 'scaley') ? num(t, 'scaley') : at(t, 'scale') ? num(t, 'scale') : 1, q = num(t, 'scale01'), w = num(t, 'scale10'), x = num(t, 'x'), y = num(t, 'y'); d += draw(at(t, 'glyphName'), [m[0] * a + m[2] * q, m[1] * a + m[3] * q, m[0] * w + m[2] * e, m[1] * w + m[3] * e, m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], depth + 1); } return d;
  };
  const out: Drawn[] = [], put = (n: string, d: string, w: number) => { const c = codes.get(n); if (c) for (const code of c) out.push({ d, w, code }); else if (d && n !== '.notdef') out.push({ d, w }); };
  for (const n of src.keys()) put(n, draw(n, [1, 0, 0, 1, 0, 0], 0), widths.get(n) ?? em / 2);
  if (!src.size) { const cf = part('CFF'), subs = (t: string) => { const a = t.indexOf('<Subrs>'); return a < 0 ? [] : [...t.slice(a, t.indexOf('</Subrs>', a)).matchAll(/<CharString [^>]*>([^<]*)</g)].map(m => assemble(m[1])); }, gs = part('GlobalSubrs'), c: Cff = { gsubrs: [...gs.matchAll(/<CharString [^>]*>([^<]*)</g)].map(m => assemble(m[1])), subrs: [subs(cf)], dw: [+(/<defaultWidthX value="(-?\d+)"/.exec(cf)?.[1] ?? 0)], nw: [+(/<nominalWidthX value="(-?\d+)"/.exec(cf)?.[1] ?? 0)], matrix: [], glyphs: [], names: [], encoding: [], name: '' }; const cs = cf.slice(Math.max(0, cf.indexOf('<CharStrings>'))); for (const m of cs.matchAll(/<CharString name="([^"]*)"[^>]*>([^<]*)</g)) try { const g = type2(assemble(m[2]), c, 0); put(m[1], dOf(g.d), widths.get(m[1]) ?? g.w); } catch { /* one damaged letter */ } }
  const nm = part('name'), id = (n: number) => clean(new RegExp(`<namerecord nameID="${n}"[^>]*>([^<]*)<`).exec(nm)?.[1] ?? ''), fam = id(16) || id(1), st = id(17) || id(2); if (!out.length) { const rows: Cell[][] = [['Table']]; for (const m of s.matchAll(/\n {2}<([A-Za-z_][\w]*)>/g)) rows.push([m[1]]); bad(rows.length > 1 ? 'This copy of a font leaves out its letters.' : 'There are no letters in this font.'); }
  return { view: shapes(fam ? /^regular$/i.test(st) || !st ? fam : `${fam} ${st}` : name.replace(/\.[^.]+$/, ''), out, em), facts: { Glyphs: src.size || out.length } };
}
const OPS: Record<string, number> = { hstem: 1, vstem: 3, vmoveto: 4, rlineto: 5, hlineto: 6, vlineto: 7, rrcurveto: 8, callsubr: 10, return: 11, endchar: 14, hstemhm: 18, hintmask: 19, cntrmask: 20, rmoveto: 21, hmoveto: 22, vstemhm: 23, rcurveline: 24, rlinecurve: 25, vvcurveto: 26, hhcurveto: 27, callgsubr: 29, vhcurveto: 30, hvcurveto: 31, hflex: 290, flex: 291, hflex1: 292, flex1: 293 };
function assemble(s: string): Uint8Array { const o: number[] = []; for (const w of s.trim().split(/\s+/)) { if (/^-?[\d.]+$/.test(w) && !/^[01]{8}$/.test(w)) { const v = Math.round(parseFloat(w) * 65536); o.push(255, v >> 24 & 255, v >> 16 & 255, v >> 8 & 255, v & 255); } else if (/^[01]{8}$/.test(w)) o.push(parseInt(w, 2)); else { const c = OPS[w]; if (c === undefined) continue; if (c > 255) o.push(12, c - 256); else o.push(c); } } return Uint8Array.from(o); }
/** A closed outline of TrueType points: on the curve or not, with the ones in between left out. */
export function quads(p: number[][], f: (x: number, y: number) => string): string {
  const n = p.length; if (n < 2) return ''; let s = p.findIndex(q => q[2]), d: string; if (s < 0) { s = 0; d = 'M' + f((p[0][0] + p[n - 1][0]) / 2, (p[0][1] + p[n - 1][1]) / 2); s = -1; } else d = 'M' + f(p[s][0], p[s][1]);
  const first = s < 0 ? [(p[0][0] + p[n - 1][0]) / 2, (p[0][1] + p[n - 1][1]) / 2] : p[s]; for (let i = 1; i <= n; i++) { const k = (s + i + n) % n, q = p[k]; if (s >= 0 && i === n) break; if (q[2]) { d += 'L' + f(q[0], q[1]); continue; } const last = i === (s < 0 ? n : n - 1), z = p[(k + 1) % n]; d += 'Q' + f(q[0], q[1]) + ' ' + (last ? f(first[0], first[1]) : z[2] ? (i++, f(z[0], z[1])) : f((q[0] + z[0]) / 2, (q[1] + z[1]) / 2)); } return d + 'Z';
}
