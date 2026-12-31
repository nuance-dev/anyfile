import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { guid, ole, type Entry } from '../image-legacy/ole.ts';
import { lid, type Item, type Props, type Value } from './mapi.ts';
import { decode, filetime, page } from './text.ts';

/** Old text says nothing of its alphabet. The letter names one for its body, often UTF-8, and Outlook then still writes the subject in that of the computer: "utf-8,windows-1252" tries the first and falls back. */
const spell = (b: Bytes, cp: string) => { const [first, then] = cp.split(','); if (then) try { return new TextDecoder(first, { fatal: true }).decode(b); } catch { return decode(b, then); } return decode(b, first); };
const LANG: Record<number, number> = { 2: 1251, 0x19: 1251, 0x22: 1251, 0x23: 1251, 5: 1250, 0xe: 1250, 0x15: 1250, 0x18: 1250, 0x1a: 1250, 0x1b: 1250, 0x24: 1250, 8: 1253, 0x1f: 1254, 0xd: 1255, 1: 1256, 0x25: 1257, 0x26: 1257, 0x27: 1257, 0x2a: 1258, 0x1e: 874, 0x11: 932, 0x12: 949, 4: 936 };
const alphabet = (p: Props) => { const own = page(p.get(0x3ffd) as number), body = page(p.get(0x3fde) as number), at = p.get(0x3ff1), l = typeof at === 'number' ? at : 0, here = page([0x404, 0xc04, 0x1404].includes(l) ? 950 : LANG[l & 0x3ff] ?? 1252); return own || (body === 'utf-8' ? `utf-8,${here}` : l ? here : body); };
/** The bytes of one property, by its type number. */
export function value(type: number, b: Bytes, cp: string): Value {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); switch (type) {
    case 2: return b.length > 1 ? v.getInt16(0, true) : undefined; case 3: return b.length > 3 ? v.getInt32(0, true) : undefined; case 4: return v.getFloat32(0, true); case 5: return v.getFloat64(0, true); case 0xb: return b[0] !== 0;
    case 7: return new Date((v.getFloat64(0, true) - 25569) * 864e5); case 0x14: return Number(v.getBigInt64(0, true)); case 0x40: return new Date(filetime(v.getUint32(0, true), v.getUint32(4, true))); case 0x1f: return new TextDecoder('utf-16le').decode(b).replace(/\0+$/, ''); case 0x1e: return spell(b, cp).replace(/\0+$/, ''); case 0x102: case 0xd: return b;
  }
}
/** Which number each named property was given in this file. */
export function named(entries: Bytes, guids: Bytes): Map<number, number> { const m = new Map<number, number>(), r = new Reader(entries); while (r.left >= 8) { const id = r.u32(), x = r.u16(), n = r.u16(), g = x >> 1; if (x & 1 || g < 3 || (g - 3) * 16 + 16 > guids.length) continue; const l = lid(guid(guids, (g - 3) * 16), id); if (l) m.set(0x8000 + n, l); } return m; }

export function msg(b: Bytes): Item {
  const root = ole(b), ids = root.kids.find(k => k.name === '__nameid_version1.0'), get = (e: Entry | undefined, n: string) => e?.kids.find(k => k.name.toLowerCase() === n)?.read() ?? new Uint8Array(), names = named(get(ids, '__substg1.0_00030102'), get(ids, '__substg1.0_00020102')); if (!root.kids.some(k => k.name === '__properties_version1.0')) throw new Error('not an Outlook message');
  return item(root, 32, names, '', 0);
}
function props(e: Entry, skip: number, names: Map<number, number>, cp: string): Props {
  const p: Props = new Map(), put = (id: number, v: Value) => { if (v !== undefined && v !== '') { p.set(id, v); const n = names.get(id); if (n) p.set(n, v); } }, f = e.kids.find(k => k.name === '__properties_version1.0')?.read();
  if (f) { const r = new Reader(f, true, skip); while (r.left >= 16) { const t = r.u16(), id = r.u16(); r.skip(4); const v = r.bytes(8); if ([2, 3, 4, 5, 7, 0xb, 0x14, 0x40].includes(t)) put(id, value(t, v, '')); } } cp ||= alphabet(p) || 'windows-1252';
  for (const k of e.kids) { const m = /^__substg1\.0_([\da-f]{4})([\da-f]{4})$/i.exec(k.name); if (!m || k.dir) continue; const t = parseInt(m[2], 16); if (t === 0x1e || t === 0x1f || t === 0x102) put(parseInt(m[1], 16), value(t, k.read(), cp)); } return p;
}
function item(e: Entry, skip: number, names: Map<number, number>, cp: string, d: number): Item {
  const p = props(e, skip, names, cp), c = alphabet(p) || cp, order = (a: Entry, b: Entry) => a.name < b.name ? -1 : 1;
  return { p, people: e.kids.filter(k => k.name.startsWith('__recip_version1.0_')).sort(order).slice(0, 5000).map(k => props(k, 8, names, c)), files: e.kids.filter(k => k.name.startsWith('__attach_version1.0_')).sort(order).map(k => { const sub = k.kids.find(x => x.dir && /^__substg1\.0_3701000d$/i.test(x.name)); return { p: props(k, 8, names, c), inner: sub?.kids.some(x => x.name === '__properties_version1.0') && d < 8 ? () => item(sub, 24, names, c, d + 1) : undefined }; }) };
}
