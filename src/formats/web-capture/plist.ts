// Property lists, binary and XML, as plain values.
import { Reader, Xml } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
export type Plist = null | boolean | number | string | Date | Bytes | Plist[] | { [k: string]: Plist };
export const dict = (p: Plist | undefined): { [k: string]: Plist } => p && typeof p === 'object' && !Array.isArray(p) && !(p instanceof Date) && !ArrayBuffer.isView(p) ? p as { [k: string]: Plist } : {};
export const list = (p: Plist | undefined): Plist[] => Array.isArray(p) ? p : [];
export const str = (p: Plist | undefined): string => typeof p === 'string' ? p : '';

export function plist(b: Bytes): Plist {
  const t = new TextDecoder('latin1').decode(b.subarray(0, 8)); if (t !== 'bplist00') return xml(new TextDecoder().decode(b));
  const r = new Reader(b, false), n = b.length; r.seek(n - 26); const os = r.u8(), rs = r.u8(), count = r.u64(), top = r.u64(), at = r.u64(); if (!os || os > 8 || !rs || rs > 8 || at > n || count > n) throw new Error('damaged list');
  const int = (w: number) => { let v = 0; for (let i = 0; i < w; i++) v = v * 256 + r.u8(); return v; }; let made = 0;
  const get = (i: number, d: number): Plist => {
    if (d > 60 || i >= count || ++made > 2e6) throw new Error('damaged list'); r.seek(at + i * os); r.seek(int(os)); const m = r.u8(), k = m >> 4; let c = m & 15; if (k === 0) return c === 9 ? true : c === 8 ? false : null; if (k === 1) return c > 3 ? null : c === 3 ? r.i64() : int(1 << c); if (k === 2) return c === 2 ? r.f32() : r.f64(); if (k === 3) return new Date((r.f64() + 978307200) * 1000);
    if (k === 8) return int(c + 1); if (c === 15) c = int(1 << (r.u8() & 3)); if (k === 4) return r.bytes(c); if (k === 5) return r.str(c); if (k === 6) return new TextDecoder('utf-16be').decode(r.bytes(c * 2)); if (c * rs > n) throw new Error('damaged list');
    if (k === 10 || k === 12) { const ids = Array.from({ length: c }, () => int(rs)); return ids.map(x => get(x, d + 1)); } if (k === 13) { const ids = Array.from({ length: c * 2 }, () => int(rs)), o: { [k: string]: Plist } = Object.create(null); for (let j = 0; j < c; j++) o[String(get(ids[j], d + 1))] = get(ids[j + c], d + 1); return o; } return null;
  };
  return get(top, 0);
}
function xml(s: string): Plist {
  const v = (x: Xml, d = 0): Plist => { if (d > 60) return null; switch (x.tag) { case 'dict': { const o: { [k: string]: Plist } = Object.create(null), k = x.nodes; for (let i = 0; i + 1 < k.length; i++) if (k[i].tag === 'key') o[k[i].text] = v(k[++i], d + 1); return o; } case 'array': return x.nodes.map(k => v(k, d + 1)); case 'string': return x.text; case 'integer': case 'real': return +x.text; case 'true': return true; case 'false': return false; case 'date': return new Date(x.text.trim()); case 'data': return Uint8Array.from(atob(x.text.replace(/\s+/g, '')), c => c.charCodeAt(0)); default: return null; } };
  const p = Xml.parse(s).one('plist')?.nodes[0]; if (!p) throw new Error('not a property list'); return v(p);
}
