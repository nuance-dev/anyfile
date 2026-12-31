import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { blob, CAP, clock, day, exact, decimal, tables, when, words, type Sheet } from './kit.ts';
import { codepage, likely, type Decode } from './codepage.ts';

interface Field { name: string; type: string; at: number; len: number; dec: number; flags: number }
const LANG: Record<number, number> = { 1: 437, 2: 850, 3: 1252, 4: 10000, 8: 865, 9: 437, 10: 850, 11: 437, 13: 437, 14: 850, 15: 437, 16: 850, 17: 437, 18: 850, 19: 932, 20: 850, 21: 437, 22: 850, 24: 437, 25: 437, 26: 850, 27: 437, 28: 863, 29: 850, 31: 852, 34: 852, 35: 852, 37: 850, 38: 866, 55: 850, 64: 852, 77: 936, 78: 949, 79: 950, 80: 874, 87: 1252, 88: 1252, 89: 1252, 100: 852, 101: 866, 120: 950, 121: 949, 122: 936, 123: 932, 124: 874, 125: 1255, 126: 1256, 200: 1250, 201: 1251, 202: 1254, 203: 1253, 204: 1257 };
const NAME: Record<number, string> = { 0x02: 'FoxBASE or dBASE II', 0x03: 'dBASE III', 0x04: 'dBASE 7', 0x8c: 'dBASE 7', 0x83: 'dBASE III', 0x8b: 'dBASE IV', 0x43: 'dBASE IV', 0x63: 'dBASE IV', 0xcb: 'dBASE IV', 0x7b: 'dBASE IV', 0x30: 'Visual FoxPro', 0x31: 'Visual FoxPro', 0x32: 'Visual FoxPro', 0xf5: 'FoxPro 2', 0xfb: 'FoxBASE' };
const zero = (b: Bytes) => { const z = b.indexOf(0); return z < 0 ? b : b.subarray(0, z); };
const julian = (jd: number) => (jd - 2440588) * 864e5;

/** Long texts kept beside the table: .dbt of dBASE III and IV, .fpt of FoxPro. */
function memo(b: Bytes, fox: boolean, four: boolean): (n: number) => Bytes | null {
  const r = new Reader(b); let size = fox ? r.seek(6).u16(false) || 512 : four ? r.seek(20).u16() || 512 : 512; if (!fox && size < 64) size = 512;
  return n => {
    const at = n * size; if (n < 1 || at + 8 > b.length) return null; r.seek(at);
    if (fox) { r.skip(4); const len = r.u32(false); return b.subarray(at + 8, Math.min(b.length, at + 8 + len)); }
    if (four && r.u32() === 0x0008ffff) { const len = r.u32(); return b.subarray(at + 8, Math.min(b.length, at + Math.max(8, len))); }
    let e = at; while (e < b.length && b[e] !== 0x1a) e++; return b.subarray(at, e);
  };
}
async function beside(i: Input, exts: string[]): Promise<Bytes | null> { const stem = i.name.replace(/\.[^.]*$/, ''); for (const e of exts) for (const x of [e, e.toUpperCase()]) { const b = await i.sibling(`${stem}.${x}`).catch(() => null); if (b && b.length > 24) return b; } return null; }

export async function dbf(input: Input): Promise<Opened> {
  const b = input.bytes, r = new Reader(b), v = b[0], fields: Field[] = []; let count: number, start: number, size: number, at = 1, lang = 0;
  const add = (name: string, type: string, len: number, dec: number, flags = 0) => { fields.push({ name, type, at, len, dec, flags }); at += len; };
  const raw = (p: number, n: number) => String.fromCharCode(...zero(b.subarray(p, p + n)));
  if (v === 2) { count = r.seek(1).u16(); size = r.seek(6).u16(); start = 521; for (let p = 8; p + 16 <= 520 && b[p] !== 0x0d && b[p]; p += 16) add(raw(p, 11), String.fromCharCode(b[p + 11]), b[p + 12], b[p + 15]); }
  else {
    count = r.seek(4).u32(); start = r.u16(); size = r.u16(); lang = b[29]; const seven = (v & 7) === 4 && start >= 68 && b[0x30 + 20] !== undefined && v !== 0xf4;
    if (seven) for (let p = 68; p + 48 <= start && b[p] !== 0x0d; p += 48) add(raw(p, 32), String.fromCharCode(b[p + 32]), b[p + 33], b[p + 34]);
    else for (let p = 32; p + 32 <= Math.max(start, 64) && b[p] !== 0x0d && b[p]; p += 32) { const type = String.fromCharCode(b[p + 11]); add(raw(p, 11), type, type === 'C' && v !== 0x30 && v !== 0x31 && v !== 0x32 ? b[p + 16] | b[p + 17] << 8 : b[p + 16], b[p + 17], b[p + 18]); }
    if (at > size + 1) { at = 1; for (const f of fields) { if (f.type === 'C' && f.len > 255) { f.len &= 255; } f.at = at; at += f.len; } }
  }
  if (!fields.length || size < 2 || start > b.length) throw new Error('This table is damaged.');
  const vfp = v === 0x30 || v === 0x31 || v === 0x32, fox = vfp || v === 0xf5 || v === 0xfb, hasMemo = fields.some(f => 'MGPBW'.includes(f.type) && !(vfp && f.type === 'B')), mb = hasMemo ? await beside(input, fox ? ['fpt', 'dct', 'dbt'] : ['dbt', 'fpt']) : null, text = mb && memo(mb, fox && !(mb[0x10] === 0x03), v === 0x8b || v === 0x8c || v === 0xcb || v === 0x7b || (v & 7) === 4);
  const dec: Decode = LANG[lang] ? codepage(LANG[lang]) : likely(b.subarray(start, start + 262144)), show = (x: Bytes) => dec(zero(x)).replace(/\s+$/, ''), have = Math.min(count, Math.floor((b.length - start + 1) / size)), nulls = fields.find(f => f.type === '0'), vis = fields.filter(f => f.type !== '0' && !(f.flags & 1)), bits = new Map<Field, [number, number]>();
  { let bit = 0; if (nulls) for (const f of fields) { const vary = f.type === 'V' || f.type === 'Q' ? bit++ : -1, nil = f.flags & 2 ? bit++ : -1; bits.set(f, [vary, nil]); } }
  const value = (f: Field, p: number): Cell => {
    let x = b.subarray(p + f.at, p + f.at + f.len); if (x.length < f.len) return null; const q = new Reader(x), on = (i: number) => i >= 0 && nulls ? b[p + nulls.at + (i >> 3)] >> (i & 7) & 1 : 0, [vary, nil] = bits.get(f) ?? [-1, -1]; if (on(nil)) return null;
    switch (f.type) {
      case 'C': return f.flags & 4 ? blob(x) : show(x) || null;
      case 'V': case 'Q': if (on(vary)) x = x.subarray(0, x[x.length - 1]); return f.type === 'V' ? dec(x) : blob(x);
      case 'N': case 'F': { const s = show(x).trim(); if (!s || /^[*.]+$/.test(s)) return null; return /^[-+]?\d*\.?\d*(e[-+]?\d+)?$/i.test(s) ? exact(/\.\d*0$/.test(s) ? s.replace(/\.?0+$/, '') : s) : s; }
      case 'D': { if (v === 2 || f.len < 8) return show(x) || null; const s = show(x).trim(); return /^\d{8}$/.test(s) ? s === '00000000' ? null : `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s || null; }
      case 'L': { const c = String.fromCharCode(x[0]); return 'TtYy'.includes(c) ? true : 'FfNn'.includes(c) ? false : null; }
      case 'T': case '@': { const be = f.type === '@', jd = q.i32(!be), ms = q.i32(!be); return jd ? be ? when((jd - 1721426) * 864e5 - 62135596800000 + ms) : jd === 2415019 ? clock(Math.round(ms / 1000) * 1000) : when(julian(jd) + Math.round(ms / 1000) * 1000) : null; }
      case 'I': return fox ? q.i32() : (q.u32(false) ^ 0x80000000) | 0; case '+': return (q.u32(false) ^ 0x80000000) | 0;
      case 'Y': return exact(decimal(q.v.getBigInt64(0, true), 4));
      case 'O': { const y = x.slice(); if (y[0] & 0x80) y[0] ^= 0x80; else if (y.every(c => !c)) return 0; else for (let i = 0; i < 8; i++) y[i] ^= 255; return new Reader(y, false).f64(); }
      case 'B': if (vfp) return q.f64(); // falls through
      case 'M': case 'G': case 'P': case 'W': { const n = f.len === 4 ? q.u32() : parseInt(show(x), 10); if (!n || !Number.isFinite(n)) return null; const m = text?.(n); if (!m) return text ? null : '…'; if (f.type !== 'M') return blob(m); const u = lang ? null : words(m); return (u ?? (m.includes(0) && !words(m) ? blob(m) : dec(m))).replace(/\r\n?|\x8d\n/g, '\n').replace(/[\s\x1a]+$/, '') || null; }
      default: return /^[\s/-]*$/.test(show(x)) ? null : show(x);
    }
  };
  const rows: Cell[][] = []; let gone = 0, more = 0; for (let i = 0; i < have; i++) { const p = start + i * size; if (b[p] === 0x2a) { gone++; continue; } if (b[p] === 0x1a && p + size > b.length) break; if (rows.length >= CAP) more++; else rows.push(vis.map(f => value(f, p))); }
  const upd = v === 2 ? null : [b[1] + (b[1] < 70 ? 2000 : 1900), b[2], b[3]], sheet: Sheet = { name: input.name.replace(/\.[^.]*$/, ''), header: true, rows: [vis.map(f => dec(Uint8Array.from(f.name, c => c.charCodeAt(0)))), ...rows], total: rows.length + more + 1 };
  return tables([sheet], { Kind: NAME[v], Changed: upd && upd[1] >= 1 && upd[1] <= 12 && upd[2] >= 1 && upd[2] <= 31 ? day(upd[0], upd[1], upd[2]) : undefined, Deleted: gone || undefined, Notes: hasMemo && !text ? `The long texts are in a ${fox ? '.fpt' : '.dbt'} file that is not here` : undefined, Damage: have < count ? 'The end of the table is missing' : undefined });
}
/** A memo file on its own: its texts in the order they lie. */
export async function memos(id: string, input: Input): Promise<Opened> {
  const { bytes: b, name } = input, table = await beside(input, ['dbf']);
  const r = new Reader(b), rows: Cell[][] = [['Block', 'Text']], fox = id === 'fpt', size = fox ? r.seek(6).u16(false) || 512 : r.seek(20).u16() >= 512 && b[16] !== 3 ? r.seek(20).u16() : 512; let dec: Decode | null = table && LANG[table[29]] ? codepage(LANG[table[29]]) : null;
  const put = (n: number, x: Bytes, plain = true) => { if (!x.length) return; dec ??= likely(b.subarray(512)); rows.push([n, plain && !x.includes(0) ? dec(x).replace(/\r\n?|\x8d\n/g, '\n').trimEnd() : blob(x)]); };
  for (let p = Math.max(512, fox ? Math.ceil(512 / size) * size : size); p + 8 < b.length && rows.length < CAP;) {
    let used = size; r.seek(p);
    if (fox) { const type = r.u32(false), len = r.u32(false); if (type > 2 || len > b.length - p) { p += size; continue; } put(p / size, r.bytes(Math.min(len, r.left)), type === 1); used = len + 8; }
    else if (r.u32() === 0x0008ffff) { const len = r.u32(); if (len > 8 && len <= b.length - p) { put(p / size, b.subarray(p + 8, p + len)); used = len; } }
    else { let e = p; while (e < b.length && b[e] !== 0x1a) e++; if (e >= b.length && !words(b.subarray(p, e))) break; put(p / size, b.subarray(p, e)); used = e - p + 2; }
    p += Math.max(1, Math.ceil(used / size)) * size;
  }
  return tables([{ name: name.replace(/\.[^.]*$/, ''), header: true, rows, widths: undefined }], { 'Belongs to': name.replace(/\.[^.]*$/, '.dbf') });
}
