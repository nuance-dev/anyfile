import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { blob, CAP, clock, exact, guess, tables, when } from './kit.ts';
import { codepage, type Decode } from './codepage.ts';
import { cards, held, picture } from './pictures.ts';

const DAY0 = -62135596800000; // the first of January of year 1
/** Numbers are stored so that their bytes sort: the sign bit is turned over, and all bits of a negative fraction. */
function number(x: Bytes, float: boolean): number | null {
  if (x.every(c => !c)) return null; const y = x.slice(); if (float && !(y[0] & 0x80)) for (let i = 0; i < y.length; i++) y[i] ^= 255; else y[0] ^= 0x80;
  const r = new Reader(y, false); return float ? r.f64() : y.length === 2 ? r.i16() : r.i32();
}
/** A long value: the first bytes stand in the record, all of it in the .mb file. */
function long(x: Bytes, mb: Bytes | null, text: boolean): Bytes | null {
  const n = x.length - 10, r = new Reader(x, true, n), at = r.u32(), len = r.u32(), mod = r.u16(); void mod; if (!len) return null; if (text && len <= n) return x.subarray(0, len); const block = at & ~0xff, index = at & 0xff; if (!mb || block + 16 > mb.length) return null;
  const type = mb[block]; if (type === 2) return mb.subarray(block + 9, Math.min(mb.length, block + 9 + len)); if (type !== 3) return null; const e = block + 12 + index * 5, from = block + mb[e] * 16; return mb.subarray(from, Math.min(mb.length, from + len));
}
export async function paradox(input: Input): Promise<Opened> {
  const b = input.bytes, r = new Reader(b), size = r.u16(), head = r.u16(), kind = r.u8(), block = r.u8() * 1024, count = r.i32(), used = r.seek(0xa).u16(), blocks = r.u16(), first = r.u16(), n = b[0x21], keys = r.seek(0x23).u16(), lock = r.u32(), v = b[0x39];
  if (!n || !size || !block || head < 0x58 || head > b.length || block > 32768 || n > 255) throw new Error('This table is damaged.');
  const locked = v >= 5 ? r.seek(0x5c).u32() && lock === 0xff00ff00 : lock; if (locked) throw new Error('This table is locked with a password.');
  const isTable = kind === 0 || kind === 2, cp = v > 4 ? r.seek(0x6a).u16() : 437, dec: Decode = codepage(cp || 1252), fields: { type: number; len: number; at: number; name: string }[] = []; let at = 0; r.seek(v > 4 ? 0x78 : 0x58);
  for (let i = 0; i < n; i++) { const type = r.u8(), len = r.u8(), real = type === 0x17 ? 17 : len; fields.push({ type, len: real, at, name: '' }); at += real; } if (at > size) throw new Error('This table is damaged.');
  if (isTable) r.skip(4 + 4 * n); else r.skip(4); const title = r.b.subarray(r.pos, r.pos + 79), z = title.indexOf(0); r.skip(v >= 12 ? 261 : 79);
  for (const f of fields) { const s = r.pos; let e = s; while (e < head && b[e]) e++; f.name = dec(b.subarray(s, e)); r.seek(e + 1); }
  let mb: Bytes | null = null; if (fields.some(f => f.type >= 12 && f.type <= 16)) { const stem = input.name.replace(/\.[^.]*$/, ''); for (const x of ['.mb', '.MB', '.Mb']) mb ??= await input.sibling(stem + x).catch(() => null); }
  const read = (f: typeof fields[number], p: number): Cell | Bytes => {
    const x = b.subarray(p + f.at, p + f.at + f.len);
    switch (f.type) {
      case 1: { const e = x.indexOf(0); return dec(e < 0 ? x : x.subarray(0, e)).trimEnd() || null; }
      case 2: { const d = number(x, false); return d === null ? null : when(DAY0 + (d - 1) * 864e5); } case 3: case 4: case 0x16: return number(x, false);
      case 5: { const m = number(x, true); return m === null ? null : Math.round(m * 1e4) / 1e4; } case 6: return number(x, true); case 9: return x[0] ? !!(x[0] & 127) : null;
      case 0x14: { const t = number(x, false); return t === null ? null : clock(t); } case 0x15: { const t = number(x, true); return t === null ? null : when(DAY0 - 864e5 + t, true); }
      case 0x17: { if (!x[0]) return null; const neg = !(x[0] & 0x80); let s = ''; for (let i = 1; i < 17; i++) for (const d of [x[i] >> 4, x[i] & 15]) s += neg ? 15 - d : d; const k = x[0] & 63, t = `${s.slice(0, 32 - k)}.${s.slice(32 - k)}`.replace(/^0+(?=\d)/, '').replace(/\.?0+$/, ''); return exact((neg ? '-' : '') + t); }
      case 12: case 14: { const m = long(x, mb, true); if (!m) return new Reader(x, true, f.len - 6).u32() ? '…' : null; const s = f.type === 14 ? m : m; return dec(s).replace(/\r\n?/g, '\n').replace(/[\s\0]+$/, '') || null; }
      case 13: case 15: case 16: return long(x, mb, false) ?? (new Reader(x, true, f.len - 6).u32() ? '…' : null); default: return x.every(c => !c) ? null : blob(x);
    }
  };
  const raw: (Cell | Bytes)[][] = [], seen = new Set<number>(); let next = first, all = 0;
  while (next && next <= Math.max(used, blocks) && !seen.has(next) && all < Math.max(0, count)) { seen.add(next); const p = head + (next - 1) * block; if (p + 6 > b.length) break; r.seek(p); next = r.u16(); r.skip(2); const last = r.i16(); for (let o = 0; o <= last && p + 6 + o + size <= b.length && o + size <= block - 6; o += size) { all++; if (raw.length < CAP) raw.push(fields.map(f => read(f, p + 6 + o))); } }
  const names = fields.map((f, i) => f.name || `Field ${i + 1}`), name = input.name.replace(/\.[^.]*$/, '') || dec(title.subarray(0, z < 0 ? 0 : z));
  return tables([{ name, header: true, rows: [names, ...raw.map(l => l.map(x => x instanceof Uint8Array ? held(x) : x))], total: all + 1 }], { Kind: `Paradox ${v < 4 ? '3' : v < 5 ? '3.5' : v < 10 ? '4' : v < 12 ? '5' : '7'}`, 'Key fields': keys && isTable && kind === 0 ? names.slice(0, keys).join(', ') : undefined, Notes: !mb && raw.some(l => l.includes('…')) ? 'The long texts are in a .mb file that is not here' : undefined, Damage: all < count ? 'Some rows could not be read' : undefined }, cards([{ names, rows: raw }]));
}
/** The .mb file on its own: a chain of blocks, each with one long value or up to 64 short ones. */
export function parts({ bytes: b, name }: Input): Opened {
  const all: Bytes[] = [], stem = name.replace(/\.[^.]*$/, ''); for (let p = 4096; p + 12 < b.length && all.length < CAP;) {
    const type = b[p], size = Math.max(1, b[p + 1] | b[p + 2] << 8) * 4096, r = new Reader(b); if (type === 2) { const n = r.seek(p + 3).u32(); if (n) all.push(b.subarray(p + 9, Math.min(b.length, p + 9 + n))); }
    else if (type === 3) for (let i = 0; i < 64 && p + 17 + i * 5 <= b.length; i++) { const e = p + 12 + i * 5, len = b[e + 1] * 16 - (b[e + 4] ? 16 - b[e + 4] : 0); if (b[e] && len > 0) all.push(b.subarray(p + b[e] * 16, Math.min(b.length, p + b[e] * 16 + len))); }
    p += size;
  }
  if (!all.length) throw new Error('This file holds no long values.'); const pics = all.slice(0, 200).flatMap(x => { const image = x.length > 60 && picture(x); return image ? [{ lines: [['Size', `${image.w} × ${image.h}`]] as [string, string][], image }] : []; }), facts = { 'Belongs to': `${stem}.db`, Values: all.length };
  const list = { kind: 'table' as const, sheets: [{ name: stem, header: true, rows: [['Value', 'Bytes'], ...all.map((x): Cell[] => { const h = held(x); return [h.startsWith('Picture') ? h : guess(x), x.length]; })] }] }; return pics.length * 2 >= all.length ? { view: { kind: 'cards', cards: pics }, facts, also: [{ name: 'Values', view: list }] } : { view: list, facts, also: pics.length ? [{ name: 'Pictures', view: { kind: 'cards', cards: pics } }] : undefined };
}
