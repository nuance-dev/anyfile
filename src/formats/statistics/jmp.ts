import { Reader, inflate } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened } from '../../core/types.ts';
import { clock, decoder, framed, room, stamp, type Var } from './frame.ts';

const E1904 = Date.UTC(1904, 0, 1), DATE = new Set([0x65, 0x66, 0x67, 0x6e, 0x6f, 0x70, 0x71, 0x72, 0x75, 0x76, 0x7a, 0x7f, 0x88, 0x8b]), MOMENT = new Set([0x69, 0x6a, 0x73, 0x74, 0x77, 0x78, 0x79, 0x7b, 0x7c, 0x7d, 0x7e, 0x80, 0x81, 0x82, 0x86, 0x87, 0x89, 0x8a]), SPAN = new Set([0x6c, 0x6d, 0x83, 0x84, 0x85]);
const MARKS = '•+X□◊△YZ◯▭▯*⚫▬▮■⧫▽◁▷▲▼◀▶∧∨<>∣─/\\';
const find = (b: Bytes, s: number[], from: number, to = b.length) => { outer: for (let i = b.indexOf(s[0], from); i >= 0 && i <= to - s.length; i = b.indexOf(s[0], i + 1)) { for (let k = 1; k < s.length; k++) if (b[i + k] !== s[k]) continue outer; return i; } return -1; };

/** JMP data tables. Columns are stored one after another, each with its own packing. */
export async function jmp(b: Bytes): Promise<Opened> {
  const bad = () => new Error('This JMP file is damaged.'), r = new Reader(b), text = decoder('utf-8'); let at = find(b, [7, 0, 8, 0, 0, 0], 0); if (at < 32) throw bad(); at += 6 - 38;
  const n = r.seek(at).i64(), k = r.i32(); r.skip(10); r.skip(r.i32()); r.skip(6); const saved = r.f64(); r.skip(2); const made = r.str(Math.min(400, r.u32())).replace(/\0/g, ''); if (n < 0 || k <= 0 || k > 1e6 || k > b.length || n > 1e9) throw bad();
  let shown = -1; for (let p = 2; p < b.length - 40;) { p = find(b, [255, 255], p); if (p < 0) break; while (b[p] === 255) p++; if (p + 26 > b.length) break; const v = r.seek(p + 10).u32(), h = r.u32(); if (v + h === k) { shown = v; r.skip(8); break; } } if (shown < 0) throw bad();
  const order = Array.from({ length: shown }, () => r.u32()); r.skip(4 * (k - shown) + 2 * k + 28); for (let i = 0; i < 1000; i++) { const x = r.u16(); if (x < 0xfffc) { r.pos -= 2; break; } r.skip(r.i64()); } if (r.i32() !== k) throw bad(); const offs = Array.from({ length: k }, () => r.i64()), max = room(n, k); let lost = 0;
  const column = async (i: number): Promise<Var> => {
    const p = offs[i]; r.seek(p); const name = text(r.bytes(r.u16())), [d1, d2, d3, d4, d5, d6] = r.bytes(6), body = r.pos; const later = offs.filter(o => o > p); const end = later.length ? Math.min(...later) : b.length; let a: Bytes = b.subarray(p, end); const values: Cell[] = [], zipped = d1 === 9 || d1 === 10;
    if (zipped) { const g = find(b, [0xef, 0xbe, 0xfe, 0xca], body, end); if (g < 0) throw bad(); const zl = r.seek(g + 4).i64(), ul = r.i64(); if (ul > 2e9 || r.pos + zl > b.length) throw bad(); a = await inflate(r.bytes(zl), 'gzip', ul + 1); }
    const v = new DataView(a.buffer, a.byteOffset, a.byteLength), num = (w: number) => { const s = a.length - w * n; if (s < 0 || ![1, 2, 4, 8].includes(w)) throw bad(); for (let j = 0; j < max; j++) { const q = s + j * w, x = w === 8 ? v.getFloat64(q, true) : w === 4 ? v.getInt32(q, true) : w === 2 ? v.getInt16(q, true) : v.getInt8(q); values.push(x !== x || w < 8 && x === -(2 ** (8 * w - 1)) + 1 ? null : x); } };
    if (d1 === 1 || d1 === 10) { num(d6); const as = (f: (x: number) => Cell) => values.forEach((x, j) => { if (typeof x === 'number') values[j] = f(x); }), wide = d5 === 0x5e || d5 === 0x63 || d4 === 0x5f; if (!wide) { if (DATE.has(d4)) as(x => stamp(E1904 + x * 1000, 'yyyy-MM-dd') ?? x); else if (MOMENT.has(d4)) as(x => stamp(E1904 + x * 1000, 'yyyy-MM-dd HH:mm:ss') ?? x); else if (SPAN.has(d4)) as(x => clock(x)); } return { name, type: DATE.has(d4) && !wide || MOMENT.has(d4) && !wide ? 'Date' : 'Numeric', values }; }
    if (d1 === 0xff || d1 === 0xfe || d1 === 0xfc) { num(d5); return { name, type: 'Numeric', values }; }
    if (d1 === 9 && d2 === 3) { for (let j = 0; j < max; j++) { const m = a[j * d5 + 6] << 8 | a[j * d5 + 5]; values.push(m < 32 ? [...MARKS][m] : String.fromCharCode(m)); } return { name, type: 'Row state', values }; }
    if ((d1 === 2 || d1 === 9) && (d2 === 1 || d2 === 2)) {
      const put = (x: Bytes) => { const z = x.indexOf(0), s = text(z < 0 ? x : x.subarray(0, z)); values.push(s === '' ? null : s); }, type = 'Character';
      if (d4 === 0 && d5 > 0 && d3 <= 7) { const s = a.length - n * d5; if (s < 0) throw bad(); for (let j = 0; j < max; j++) put(a.subarray(s + j * d5, s + (j + 1) * d5)); return { name, type, values }; }
      if (!d3 && !d4 && !d5) {
        const q = new Reader(a); let w: number, s: number;
        if (zipped) {
          if (q.i64() === a.length) { q.skip(17); const iw = q.u8(); if (iw !== 1 && iw !== 2 && iw !== 4) throw bad(); const idx = Array.from({ length: n }, () => iw === 1 ? q.u8() : iw === 2 ? q.u16() : q.u32()), top = idx.reduce((m, x) => Math.max(m, x), 0), lw = q.u8(), pool: Cell[] = [null]; if (top > a.length) throw bad(); for (let j = 0; j < top; j++) { const x = q.bytes(lw === 1 ? q.u8() : lw === 2 ? q.u16() : q.u32()); pool.push(text(x) || null); } for (let j = 0; j < max; j++) values.push(pool[idx[j]]); return { name, type, values }; }
          w = a[8]; s = 13;
        } else { const u = new Reader(b, true, body + 6); u.skip(u.i64()); u.skip(2); u.skip(u.u32() + 8); w = u.u8(); s = u.pos + 4 - p; }
        if (w !== 1 && w !== 2 && w !== 4) throw bad(); let sum = 0; const len = Array.from({ length: n }, (_, j) => { const x = w === 1 ? v.getUint8(s + j) : w === 2 ? v.getUint16(s + 2 * j, true) : v.getUint32(s + 4 * j, true); sum += x; return x; }); let c = zipped ? s + w * n : a.length - sum; if (c < 0 || c + sum > a.length) throw bad(); for (let j = 0; j < max; j++) { put(a.subarray(c, c + len[j])); c += len[j]; } return { name, type, values };
      }
    }
    lost++; return { name, type: 'Cannot be read', values: new Array(max).fill(null) };
  };
  const seq = order.every(i => i < k) && new Set(order).size === order.length ? order : offs.map((_, i) => i), vars: Var[] = []; for (const i of seq) vars.push(await column(i));
  return framed([{ name: 'Data', vars, n, read: max }], { Saved: stamp(E1904 + saved * 1000, 'yyyy-MM-dd') ?? undefined, 'Made with': /Version ([\d.]+)/.exec(made) ? `JMP ${/Version ([\d.]+)/.exec(made)![1]}` : undefined, Note: lost ? `${lost} column${lost > 1 ? 's' : ''} could not be read` : undefined });
}
