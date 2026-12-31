// The DICOM file itself: a long list of numbered fields, some of which hold lists of their own.
import { ascii, inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';
import { FIELDS } from './fields.ts';

export interface El { vr: string; at: number; n: number; items?: Fields[]; parts?: Bytes[] }
let dict: Map<number, [string, string]> | undefined;
export const field = (t: number) => { if (!dict) { dict = new Map(); for (const g in FIELDS) for (const f of FIELDS[g].split('|')) dict.set(parseInt(g, 16) * 65536 + parseInt(f.slice(0, 4), 16), [f.slice(4, 6), f.slice(6)]); } return dict.get(t); };
const CHARS: Record<string, string> = { 'ISO_IR 100': 'windows-1252', 'ISO_IR 101': 'iso-8859-2', 'ISO_IR 109': 'iso-8859-3', 'ISO_IR 110': 'iso-8859-4', 'ISO_IR 144': 'iso-8859-5', 'ISO_IR 127': 'iso-8859-6', 'ISO_IR 126': 'iso-8859-7', 'ISO_IR 138': 'iso-8859-8', 'ISO_IR 148': 'windows-1254', 'ISO_IR 13': 'shift_jis', 'ISO_IR 166': 'windows-874', 'ISO_IR 192': 'utf-8', GB18030: 'gb18030', GBK: 'gbk', 'ISO 2022 IR 87': 'iso-2022-jp', 'ISO 2022 IR 159': 'iso-2022-jp', 'ISO 2022 IR 149': 'euc-kr', 'ISO 2022 IR 58': 'gb18030' };
const LONG = new Set(['OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'SV', 'UC', 'UN', 'UR', 'UT', 'UV']), VR = /^(AE|AS|AT|CS|DA|DS|DT|FD|FL|IS|LO|LT|OB|OD|OF|OL|OV|OW|PN|SH|SL|SQ|SS|ST|SV|TM|UC|UI|UL|UN|UR|US|UT|UV)$/;

/** One list of fields. Tags are plain numbers: 0x00280010. */
export class Fields {
  readonly m = new Map<number, El>(); readonly f: Dicom; readonly at: number; constructor(f: Dicom, at = 0) { this.f = f; this.at = at; }
  has(t: number) { return this.m.has(t); }
  raw(t: number): Bytes | undefined { const e = this.m.get(t); return e && !e.items && !e.parts ? this.f.b.subarray(e.at, e.at + e.n) : undefined; }
  str(t: number): string | undefined { const b = this.raw(t); if (!b) return; const vr = this.m.get(t)!.vr, s = (/^(LO|LT|PN|SH|ST|UC|UT)$/.test(vr) ? this.f.dec : latin).decode(b).replace(/\0[\s\S]*$/, '').trim(); return s || undefined; }
  strs(t: number) { return this.str(t)?.split('\\').map(s => s.trim()) ?? []; }
  nums(t: number): number[] {
    const e = this.m.get(t), b = this.raw(t); if (!e || !b) return []; const s = ({ US: 2, SS: 2, OW: 2, AT: 2, UL: 4, SL: 4, FL: 4, OF: 4, OL: 4, FD: 8, OD: 8, SV: 8, UV: 8 } as Record<string, number>)[e.vr]; if (!s) return /^(DS|IS|LO|SH|UN|CS)$/.test(e.vr) ? this.strs(t).map(Number).filter(Number.isFinite) : [];
    const v = new DataView(b.buffer, b.byteOffset, b.length), le = this.f.le, o: number[] = []; for (let i = 0; i + s <= b.length && o.length < 1e6; i += s) o.push(e.vr === 'SS' ? v.getInt16(i, le) : s === 2 ? v.getUint16(i, le) : e.vr === 'SL' ? v.getInt32(i, le) : /^(UL|OL)$/.test(e.vr) ? v.getUint32(i, le) : s === 4 ? v.getFloat32(i, le) : /^(SV|UV)$/.test(e.vr) ? Number(v.getBigInt64(i, le)) : v.getFloat64(i, le)); return o;
  }
  num(t: number): number | undefined { return this.nums(t)[0]; }
  items(t: number): Fields[] { return this.m.get(t)?.items ?? []; }
  /** The first item of a list, then a field of it, and so on. */
  in(...path: number[]): Fields | undefined { let s: Fields | undefined = this; for (const t of path) s = s?.items(t)[0]; return s; }
}
const latin = new TextDecoder('windows-1252');

export class Dicom {
  b: Bytes; le = true; dec = latin; syntax = '1.2.840.10008.1.2'; top: Fields; cut = false; private many = 0;
  private constructor(b: Bytes) { this.b = b; this.top = new Fields(this); }
  static async read(b: Bytes): Promise<Dicom> {
    const f = new Dicom(b); let p = 0; if (ascii(b, 128, 4) === 'DICM') p = 132; const r = new Reader(b, true, p); let known = false;
    if (b[p] === 2 && b[p + 1] === 0) { const meta = new Fields(f); while (r.left >= 8 && r.v.getUint16(r.pos, true) === 2) { if (!f.one(r, meta, true, 0)) break; } p = r.pos; const s = meta.str(0x00020010); if (s) { f.syntax = s; known = true; } f.top.m.clear(); meta.m.forEach((v, k) => f.top.m.set(k, v)); }
    let ex = f.syntax !== '1.2.840.10008.1.2'; if (f.syntax === '1.2.840.10008.1.2.1.99') { const d = await inflate(b.subarray(p), 'deflate-raw', 2e9); f.top.m.clear(); f.b = d; p = 0; } const rb = f.b;
    // Trust the first field over what the file claims about itself
    const vr = ascii(rb, p + 4, 2), g = new DataView(rb.buffer, rb.byteOffset, rb.length); if (rb.length < p + 8) throw new Error('nothing in it'); ex = VR.test(vr); f.le = f.syntax !== '1.2.840.10008.1.2.2'; if (!known) { const a = g.getUint16(p, true), z = g.getUint16(p, false); f.le = a <= z; if (ex) f.syntax = f.le ? '1.2.840.10008.1.2.1' : '1.2.840.10008.1.2.2'; }
    const q = new Reader(rb, f.le, p); try { while (q.left >= 8) if (!f.one(q, f.top, ex, 0)) break; } catch (e) { if (!(e instanceof RangeError)) throw e; f.cut = true; } if (f.top.m.size < 2) throw new Error('no fields inside'); return f;
  }
  /** Reads one field into s. False at the end of a list. */
  private one(r: Reader, s: Fields, ex: boolean, depth: number): boolean {
    const g = r.u16(), e = r.u16(), t = g * 65536 + e; if (t === 0xfffee00d || t === 0xfffee0dd) { r.skip(4); return false; } if (++this.many > 3e6) throw new Error('damaged'); let vr: string, n: number;
    if (ex) { vr = r.str(2); if (LONG.has(vr)) { r.skip(2); n = r.u32(); } else if (VR.test(vr)) n = r.u16(); else { r.skip(-2); vr = field(t)?.[0] ?? 'UN'; n = r.u32(); } } else { vr = e === 0 ? 'UL' : field(t)?.[0] ?? (g & 1 && e < 256 ? 'LO' : 'UN'); if (vr === 'ox') vr = 'OW'; n = r.u32(); }
    if (vr === 'UN' && field(t)?.[0] === 'SQ') vr = 'SQ'; if (n === 0xffffffff && (t === 0x7fe00010 || vr === 'OB' || vr === 'OW')) { const parts: Bytes[] = []; s.m.set(t, { vr, at: r.pos, n: 0, parts }); while (r.left >= 8) { const a = r.u16(), b = r.u16(), l = r.u32(); if (a !== 0xfffe || b !== 0xe000) break; if (l > r.left) { parts.push(r.bytes(r.left)); this.cut = true; break; } parts.push(r.bytes(l)); } return true; }
    if (vr === 'SQ' || n === 0xffffffff) { const items: Fields[] = []; s.m.set(t, { vr: 'SQ', at: r.pos, n, items }); if (depth > 24) throw new Error('damaged'); const end = n === 0xffffffff ? r.b.length : Math.min(r.b.length, r.pos + n), un = ex && vr === 'UN'; while (r.pos + 8 <= end) { const at = r.pos, a = r.u16(), b = r.u16(), l = r.u32(); if (a !== 0xfffe || b !== 0xe000) { if (b !== 0xe0dd) r.seek(at); break; } const it = new Fields(this, at), stop = l === 0xffffffff ? end : Math.min(end, r.pos + l); items.push(it); const inner = ex && !un && (r.pos + 6 > r.b.length || VR.test(ascii(r.b, r.pos + 4, 2)) || r.b[r.pos] === 0xfe || r.b[r.pos + 1] === 0xfe); while (r.pos + 8 <= stop) if (!this.one(r, it, inner, depth + 1)) break; if (l !== 0xffffffff) r.seek(stop); } if (n !== 0xffffffff) r.seek(end); return true; }
    if (n > r.left) { s.m.set(t, { vr, at: r.pos, n: r.left }); this.cut = true; r.seek(r.b.length); return true; } if (vr === 'xs' || vr === 'US or SS') vr = 'US'; s.m.set(t, { vr, at: r.pos, n }); if (t === 0x00080005) { const c = ascii(r.b, r.pos, n).split('\\').map(x => x.replace(/\0/g, '').trim()).filter(Boolean).pop(); try { if (c && CHARS[c.replace('ISO 2022 IR 100', 'ISO_IR 100')]) this.dec = new TextDecoder(CHARS[c.replace('ISO 2022 IR 100', 'ISO_IR 100')]) as typeof latin; } catch { /* keeps the plain one */ } } r.skip(n); return true;
  }
}

const hex = (t: number) => { const s = t.toString(16).padStart(8, '0').toUpperCase(); return `${s.slice(0, 4)},${s.slice(4)}`; };
/** Every field by name, for those who want to look. */
export function tags(s: Fields, depth = 0): Json {
  const o: { [k: string]: Json } = {}; for (const [t, e] of s.m) { if ((t & 0xffff) === 0) continue; const name = field(t)?.[1] ?? hex(t), key = name in o ? `${name} (${hex(t)})` : name; if (e.items) { o[key] = depth > 12 ? '…' : e.items.slice(0, 200).map(i => tags(i, depth + 1)); continue; } if (e.parts) { o[key] = `${e.parts.reduce((a, p) => a + p.length, 0)} bytes`; continue; }
    if (/^(OB|OW|OF|OD|OL|OV|UN|ox)$/.test(e.vr)) { const x = e.vr === 'UN' && e.n < 200 ? s.str(t) : undefined; o[key] = x && /^[\x20-\x7e]*$/.test(x) ? x : `${e.n} bytes`; continue; } if (/^(US|SS|UL|SL|FL|FD|SV|UV)$/.test(e.vr)) { const v = s.nums(t); o[key] = v.length === 1 ? v[0] : v.slice(0, 64).join(', '); } else o[key] = (s.str(t) ?? '').slice(0, 4000); } return o;
}
export const person = (s: string | undefined) => { if (!s) return; const [l, f, m, p, x] = s.split('=')[0].split('^').map(v => v.trim()); return [p, f, m, l, x].filter(Boolean).join(' ') || undefined; };
export const day = (s: string | undefined) => { const m = /^(\d{4})\.?(\d\d)\.?(\d\d)/.exec(s ?? ''); return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined; };
