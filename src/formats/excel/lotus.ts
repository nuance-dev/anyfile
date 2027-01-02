import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell } from '../../core/types.ts';
import { tidy, type Format, type Grid } from './grid.ts';

// Character sets of DOS. The browser knows none of them.
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
export const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■ ';
const w1252 = new TextDecoder('windows-1252');
export const table = (b: Bytes, t: string) => { let s = ''; for (const c of b) s += c < 128 ? String.fromCharCode(c) : t[c - 128]; return s; };
const GROUP: Record<number, string> = { 2: 'windows-1253', 3: 'windows-1255', 4: 'windows-1256', 5: 'windows-1251', 6: 'windows-1250', 8: 'windows-1254', 11: 'windows-874', 16: 'shift_jis', 17: 'euc-kr', 18: 'big5', 19: 'gbk' };
/** Lotus text since release 3: a small number says which character set the next letter comes from. */
function lmbcs(b: Bytes) {
  let s = ''; for (let i = 0; i < b.length; i++) {
    const c = b[i]; if (c >= 128) s += CP850[c - 128]; else if (c >= 32 || c === 9 || c === 10 || c === 13) s += String.fromCharCode(c);
    else if (c === 1) s += CP850[b[++i] - 128] ?? ''; else if (c === 15) { const k = b[++i] - 32; if (k === 9 || k === 10) s += String.fromCharCode(k); } else if (c === 20) { s += String.fromCharCode(b[i + 1] << 8 | b[i + 2]); i += 2; }
    else if (GROUP[c]) { const n = c >= 16 ? 2 : 1; s += new TextDecoder(GROUP[c]).decode(b.subarray(i + 1, i + 1 + n)); i += n; }
  } return s;
}

const D = (n: number) => n ? '.' + '0'.repeat(n) : '', DATES: Record<number, string> = { 2: 'dd-mmm-yy', 3: 'dd-mmm', 4: 'mmm-yy', 7: 'hh:mm:ss AM/PM', 8: 'hh:mm AM/PM', 9: 'mm/dd/yy', 10: 'mm/dd', 11: 'hh:mm:ss', 12: 'hh:mm' };
/** The format byte that Lotus, Quattro and Symphony share. null means the sheet's own default, '' hides the cell. */
export function code(f: number): string | null {
  const k = f >> 4 & 7, n = f & 15;
  switch (k) { case 0: return '0' + D(n); case 1: return '0' + D(n) + 'E+00'; case 2: return `"$"#,##0${D(n)};("$"#,##0${D(n)})`; case 3: return '0' + D(n) + '%'; case 4: return `#,##0${D(n)};(#,##0${D(n)})`; case 7: return n === 15 ? null : n === 6 ? '' : DATES[n] ?? 'General'; }
  return 'General';
}
/** Quattro Pro for Windows numbers the same formats differently. */
function windows(f: number): string | null {
  const k = f >> 4 & 7, n = f & 15; if (k >= 1 && k <= 5) return code(k - 1 << 4 | n);
  return ({ 5: 'dd-mmm-yy', 6: 'dd-mmm', 7: 'mmm-yy', 8: 'mm/dd/yy', 9: 'mm/dd', 10: 'hh:mm:ss AM/PM', 11: 'hh:mm AM/PM', 12: 'hh:mm:ss', 13: 'hh:mm' } as Record<number, string>)[n] ?? 'General';
}
/** Works lists its formats apart. The low bits say what kind, the high ones how many decimals or which way to write a day. */
const DAY = ['m/d/yyyy', 'mmmm d, yyyy', 'm/yyyy', 'mmmm yyyy', 'm/d', 'd mmmm', 'm/d/yyyy', 'mmmm'], TIME = [, 'BOOL', 'h:mm AM/PM', 'h:mm:ss AM/PM', 'h:mm', 'h:mm:ss'];
export function wrote(f: number): string { const k = f & 7, n = f >> 5; return k === 0 ? '0' + D(n) : k === 1 ? '0' + D(n) + 'E+00' : k === 2 ? `"$"#,##0${D(n)};-"$"#,##0${D(n)}` : k === 3 ? '0' + D(n) + '%' : k === 4 ? '#,##0' + D(n) : k === 5 ? TIME[n] ?? 'General' : k === 6 ? DAY[n] : 'General'; }
const float80 = (r: Reader) => { const lo = r.u32(), hi = r.u32(), e = r.u16(); if (e === 0xffff) return hi === 0xc0000000 ? 'ERR' : hi === 0xd0000000 ? 'NA' : 0; const x = (e & 0x7fff) - 16446; return +((e & 0x8000 ? -1 : 1) * (hi * 2 ** (x + 32) + lo * 2 ** x)).toPrecision(15); };
const SMALL = [5000, 500, 1 / 20, 1 / 200, 1 / 2000, 1 / 20000, 1 / 16, 1 / 64], short = (v: number) => v & 1 ? +((v >> 4) * SMALL[v >> 1 & 7]).toPrecision(12) : v >> 1;

interface Raw { v: number | string; f: number | null }
interface Page { name?: string; cells: Map<number, Map<number, Raw>>; w: Map<number, number>; wide: number; fmt: Map<number, [number, number, number][]>; hide: Set<number> }

/** Every spreadsheet of the Lotus line is a list of records: a number, a length, the content. */
export function lotus(b: Bytes, format: Format): { sheets: Grid[]; locked: boolean; plain?: boolean } {
  const r = new Reader(b), pages: Page[] = [], names: string[] = []; let locked = false, plain = false, base = 0x71, ver = 0, works = false, at = 0, sheetName = ''; const styles: number[] = [], kinds: number[] = [];
  const page = (i: number) => pages[i] ??= { cells: new Map(), w: new Map(), wide: 9, fmt: new Map(), hide: new Set() }; let n = 0;
  const put = (s: number, row: number, col: number, v: number | string, f: number | null) => { if (s > 255 || row > 65535 || col > 255 || n > 4e6) return; const p = page(s); let l = p.cells.get(row); if (!l) p.cells.set(row, l = new Map()); l.set(col, { v, f }); n++; };
  const third = r.v.getUint16(2, true) !== 2, dos = () => ver === 0x5120, win = () => ver >= 0x1000 && ver < 0x1100 && !third;
  const zero = (x: Bytes) => { const z = x.indexOf(0); return z < 0 ? x : x.subarray(0, z); }, words = (x: Bytes) => third ? lmbcs(x) : works || win() ? w1252.decode(x) : table(x, dos() ? CP437 : CP850);
  /** The first character of a label is its alignment, not its text. */
  const label = (x: Bytes) => { const s = words(x), c = s[0]; if (works) return s; return c === '\\' ? '\\' + s.slice(1) : c === "'" || c === '"' || c === '^' || c === '|' ? (s[1] === '\\' ? ' ' : '') + s.slice(1) : s; };
  const num = (v: number) => Number.isFinite(v) ? v : Number.isNaN(v) || v < 0 ? 'ERR' : 'NA';
  for (; r.left >= 4;) {
    const t = r.u16(), len = r.u16(), end = Math.min(b.length, r.pos + len), start = r.pos, rest = () => b.subarray(Math.min(r.pos, end), end);
    try {
      if (t === 0 || t === 0xff && start === 4) { if (!third && len >= 2) ver = r.u16(); if (t) works = true; }
      else if (t === 1 && (third || works || !win() || len === 0)) break;
      else if (!third) {
        if (t === 0x0c || t === 0x0d || t === 0x0e || t === 0x0f || t === 0x10 || t === 0x33) {
          let f: number | null, col: number, row: number, s = 0; if (win()) { col = r.u8(); s = r.u8(); row = r.u16(); f = styles[r.u16() >> 3] ?? null; at = Math.max(at, s); } else if (works) { col = r.u16(); row = r.u16(); f = r.u16(); } else { f = r.u8(); col = r.u16(); row = r.u16(); }
          if (t === 0x0d) put(s, row, col, r.i16(), f); else if (t === 0x0e) put(s, row, col, num(r.f64()), f); else if (t === 0x10) put(s, row, col, num(r.f64()), f);
          else if (t === 0x0f) { if (dos()) { const a = String.fromCharCode(r.u8()), k = r.u8(); put(s, row, col, (a === '\\' ? '\\' : '') + words(r.bytes(Math.min(k, end - r.pos))), f); } else if (win()) { const a = r.u8(); put(s, row, col, (a === 92 ? '\\' : '') + words(zero(rest())), f); } else put(s, row, col, label(zero(rest())), f); }
          else if (t === 0x33) { const x = words(dos() ? r.bytes(Math.min(r.u8(), end - r.pos)) : zero(rest())); put(s, row, col, (!works && /^['"^]/.test(x) ? x.slice(1) : x), f); }
        } else if (t === 7 && len > 8 && !win()) { r.skip(4); base = r.u8(); r.skip(1); const w = r.u16(); if (w > 0 && w < 241) page(0).wide = w; }
        else if (t === 8 && len >= 3) { const c = r.u16(), w = r.u8(); if (c < 256) page(0).w.set(c, w); }
        else if (t === 0x64 && len >= 32) { const m = r.bytes(32); for (let c = 0; c < 256; c++) if (m[c >> 3] >> (c & 7) & 1) page(0).hide.add(c); }
        else if (t === 0xca) { sheetName = ''; } else if (t === 0xcb) { names[at++] ||= sheetName; } else if (t === 0xcc) names[at] = sheetName = words(zero(rest()));
        else if (t === 0xce) styles[styles.length || 1] = r.u8(); else if (t === 0x4b) locked = true; else if (t === 0x545a && works && len) kinds.push(r.u8());
      } else {
        if (t === 0x16 || t === 0x17 || t === 0x18 || t === 0x19 || t === 0x25 || t === 0x27 || t === 0x28) {
          const row = r.u16(), s = r.u8(), col = r.u8(); if (t === 0x16) put(s, row, col, label(zero(rest())), null); else if (t === 0x18) put(s, row, col, short(r.i16()), null); else if (t === 0x25) { const v = r.i32(), k = v & 15, m = (v & 32 ? -1 : 1) * (v >>> 6); put(s, row, col, +(v & 16 ? m / 10 ** k : m * 10 ** k).toPrecision(15), null); } else put(s, row, col, t === 0x17 || t === 0x19 ? float80(r) : num(r.f64()), null);
        } else if (t === 0x1a && len >= 4) { const row = r.u16(), s = r.u8(), col = r.u8(); put(s, row, col, lmbcs(zero(rest())), null); }
        else if (t === 2 && len) locked = true;
        else if (t === 7 && len >= 4) { const s = r.u8(); r.skip(1); const p = page(s), g = r.u8(); r.skip(1); if (g) p.wide = g; while (r.pos + 2 <= end) { const c = r.u8(), w = r.u8(); if (w) p.w.set(c, w); } }
        else if (t === 8 && len >= 33) { const p = page(r.u8()), m = r.bytes(32); for (let c = 0; c < 256; c++) if (m[c >> 3] >> (c & 7) & 1) p.hide.add(c); }
        // One row of formats: format, two bytes of style, and whether a count of further columns follows.
        else if (t === 0x13 && len >= 8 && b[start + 1] === 0) { const s = r.u8(); r.skip(1); const row = r.u16(), list: [number, number, number][] = []; let c = 0; while (r.pos + 4 <= end && c < 256) { const f = r.u8(); r.skip(2); const k = r.u8() & 0x80 && r.pos < end ? r.u8() : 0; list.push([c, c + k, f]); c += k + 1; } page(s).fmt.set(row, list); }
        else if (t === 0x1b && len > 4 && r.u16() === 0x36b0) names[r.u16()] = lmbcs(zero(rest()));
      }
    } catch (e) { if (!(e instanceof RangeError)) throw e; }
    if (end <= start && len) break; r.seek(end);
  }
  if (locked) return { sheets: [], locked };
  const own = code(base) || 'General', sheets: Grid[] = [];
  pages.forEach((p, s) => {
    const rows: Cell[][] = [], width = (c: number) => p.hide.has(c) ? 0 : p.w.get(c) ?? p.wide; let cols = 0;
    for (const [y, l] of p.cells) {
      const line: Cell[] = rows[y] = [], fmts = p.fmt.get(y);
      for (const [x, { v, f }] of l) {
        if (x >= cols) cols = x + 1; if (works && f && kinds[f] === undefined) plain = true;
        const z = works ? wrote(kinds[f!] ?? 5) : win() ? f === null ? 'General' : windows(f) ?? own : code(f ?? fmts?.find(g => x >= g[0] && x <= g[1])?.[2] ?? 0x7f) ?? own;
        line[x] = typeof v === 'number' ? z === '' ? null : z === 'BOOL' ? v ? 'TRUE' : 'FALSE' : tidy(format(z, v)) : v[0] === '\\' && !works ? (v.length > 1 ? v.slice(1).repeat(Math.ceil((width(x) || 9) / (v.length - 1))).slice(0, width(x) || 9) : '') : v.trimEnd();
      }
    }
    if (rows.length) sheets.push({ name: names[s] ?? (pages.length > 1 ? String.fromCharCode(65 + s % 26) : ''), rows, widths: win() && !p.w.size ? undefined : Array.from({ length: cols }, (_, c) => width(c) * 7.5 + (width(c) ? 16 : 0)) });
  });
  return { sheets, locked, plain };
}
