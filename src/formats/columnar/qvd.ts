import { Xml } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { date, rowsFor, stamp, time, type Grid, type Val } from './grid.ts';

/** Qlik keeps every different value once, and each row as a run of bits that point at them. */
export function readQvd(b: Bytes): { grid: Grid; made: string } {
  const z = b.indexOf(0); if (z < 0) throw new Error('This file ends too early.'); const x = Xml.parse(new TextDecoder().decode(b.subarray(0, z))), h = x.find('QvdTableHeader'); if (!h) throw new Error('This file has no table in it.');
  const base = z + 1, n = (e: Xml, t: string) => { const v = Number(e.one(t)?.text.trim()); if (!Number.isFinite(v)) throw new Error('The index of this table is damaged.'); return v; }, v = new DataView(b.buffer, b.byteOffset, b.byteLength), dec = new TextDecoder();
  const fields = (h.one('Fields')?.of('QvdFieldHeader') ?? []).map(f => {
    let p = base + n(f, 'Offset'); const end = p + n(f, 'Length'), many = n(f, 'NoOfSymbols'), kind = f.one('NumberFormat')?.one('Type')?.text.trim() ?? '', vals: Val[] = []; if (end > b.length) throw new RangeError('This file ends too early.');
    const say = (x: number): Val => kind === 'DATE' && x > 0 ? date(Math.floor(x) - 25569) : kind === 'TIMESTAMP' && x > 0 ? stamp(Math.round((x - 25569) * 86400), 's') : kind === 'TIME' && x >= 0 ? time(Math.round(x % 1 * 86400), 's') : x, word = () => { let e = b.indexOf(0, p); if (e < 0 || e > end) e = end; const s = dec.decode(b.subarray(p, e)); p = e + 1; return s; };
    while (p < end && vals.length < many) { const t = b[p++]; if (t === 1) { vals.push(say(v.getInt32(p, true))); p += 4; } else if (t === 2) { vals.push(say(v.getFloat64(p, true))); p += 8; } else if (t === 4) vals.push(word()); else if (t === 5 || t === 6) { const num = t === 5 ? v.getInt32(p, true) : v.getFloat64(p, true); p += t === 5 ? 4 : 8; const s = word(); vals.push(s === '' || s === String(num) ? num : s); } else throw new Error('A value in this table is damaged.'); }
    return { name: f.one('FieldName')?.text ?? '', at: n(f, 'BitOffset'), w: n(f, 'BitWidth'), bias: n(f, 'Bias'), vals };
  });
  const size = n(h, 'RecordByteSize'), total = n(h, 'NoOfRecords'), from = base + n(h, 'Offset'), rows = Math.min(total, rowsFor(fields.length)); if (size * total > b.length - from) throw new Error('This file ends too early.'); if (fields.some(f => f.at < 0 || f.w < 0 || f.w > 32 || f.at + f.w > size * 8)) throw new Error('The index of this table is damaged.');
  const at = (r: number, c: number): Val => { const f = fields[c], s = from + r * size; let i = 0; for (let k = 0, q = f.at; k < f.w;) { const o = q & 7, l = Math.min(8 - o, f.w - k); i += (b[s + (q >> 3)] >> o & (1 << l) - 1) * 2 ** k; k += l; q += l; } i += f.bias; return i < 0 ? null : f.vals[i] ?? null; };
  return { grid: { name: h.one('TableName')?.text || 'Table', names: fields.map(f => f.name), rows, total, at }, made: h.one('CreateUtcTime')?.text.trim() ?? '' };
}
