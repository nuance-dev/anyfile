// What the browser will not tell about a font: which characters it has, and which way it can be stretched.
import { Reader, inflate } from '../core/bytes.ts';
import { cmap } from '../core/cmap.ts';
import type { Bytes } from '../core/types.ts';

export interface Axis { tag: string; name: string; min: number; def: number; max: number }
export interface Known { codes?: number[]; axes: Axis[]; em: number; x?: number; cap?: number }

const W2 = 'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill'.match(/.{4}( |$)/g)!.map(s => s.slice(0, 4));
const AXES: Record<string, string> = { wght: 'Weight', wdth: 'Width', opsz: 'Optical size', slnt: 'Slant', ital: 'Italic', GRAD: 'Grade' };

async function unbrotli(b: Bytes, size: number): Promise<Uint8Array> {
  try { return await inflate(b, 'brotli' as 'deflate', 1 << 28); } catch { /* not every browser has it */ }
  return (await import('brotli/decompress.js')).decompress(b as Uint8Array<ArrayBuffer>, size);
}

type Get = (tag: string) => Promise<Bytes | null>;
async function tables(b: Bytes): Promise<Get | null> {
  const r = new Reader(b, false), sig = r.u32();
  if (sig === 0x774f4632) {   // wOF2
    r.skip(4); const flavor = r.seek(4).u32(), n = r.seek(12).u16(), packed = r.seek(20).u32(); if (flavor === 0x74746366 || n > 512) return null; r.seek(48);
    const base128 = () => { let v = 0; for (let i = 0; i < 5; i++) { const c = r.u8(); v = v * 128 + (c & 127); if (!(c & 128)) break; } return v; }, at = new Map<string, [number, number]>(); let p = 0;
    for (let i = 0; i < n; i++) { const f = r.u8(), tag = (f & 63) === 63 ? r.str(4) : W2[f & 63], v = f >> 6, size = base128(), turned = tag === 'glyf' || tag === 'loca' ? v !== 3 : v !== 0, l = turned ? base128() : size; if (!turned) at.set(tag, [p, l]); p += l; }
    if (p > 1 << 28) return null; const all = await unbrotli(r.bytes(packed), p); return async t => { const e = at.get(t); return e && all.length >= e[0] + e[1] ? all.subarray(e[0], e[0] + e[1]) : null; };
  }
  const woff = sig === 0x774f4646; if (sig === 0x74746366) { r.seek(12); r.seek(r.u32()); r.skip(4); } const n = woff ? r.seek(12).u16() : r.u16(); if (n > 512) return null;
  const dir = new Map<string, number[]>(); r.skip(woff ? 30 : 6); for (let i = 0; i < n; i++) { const t = r.str(4); if (woff) { const e = [r.u32(), r.u32(), r.u32()]; r.skip(4); dir.set(t, e); } else { r.skip(4); const o = r.u32(), l = r.u32(); dir.set(t, [o, l, l]); } }
  return async t => { const e = dir.get(t); if (!e) return null; const d = b.subarray(e[0], e[0] + e[1]); return e[1] < e[2] ? inflate(d, 'deflate', 1 << 28) : d; };
}

function names(b: Bytes | null, id: number): string {
  if (!b) return ''; const r = new Reader(b, false, 2), n = r.u16(), at = r.u16(); let out = '';
  for (let i = 0; i < n; i++) { const p = r.u16(), e = r.u16(), l = r.u16(), k = r.u16(), len = r.u16(), o = r.u16(); if (k !== id) continue; const d = b.subarray(at + o, at + o + len); if (p === 1 ? !e : true) out = new TextDecoder(p === 1 ? 'macintosh' : 'utf-16be').decode(d); if (p === 3 && l === 0x409) break; }
  return out;
}

export async function look(b: Bytes): Promise<Known | null> {
  const get = await tables(b).catch(() => null); if (!get) return null; const out: Known = { axes: [], em: 1000 }, part = async (t: string, f: (r: Reader) => unknown) => { try { const d = await get(t); if (d) await f(new Reader(d, false)); } catch { /* one bad table spoils only itself */ } };
  await part('head', r => { out.em = r.seek(18).u16() || 1000; });
  await part('OS/2', r => { if (r.u16() >= 2) { r.seek(86); out.x = r.i16() || undefined; out.cap = r.i16() || undefined; } });
  await part('cmap', async r => {
    const map = cmap(r.b, await get('maxp') ?? undefined);
    out.codes = [...map.keys()].sort((a, b) => a - b);
  });
  await part('fvar', async r => {
    const at = r.seek(4).u16(), n = Math.min(r.seek(8).u16(), 64), each = r.u16(), nm = await get('name');
    for (let i = 0; i < n; i++) { r.seek(at + i * each); const tag = r.str(4), fx = () => r.i32() / 65536, min = fx(), def = fx(), max = fx(), hidden = r.u16() & 1, id = r.u16(); if (!hidden && max > min && /^[\x20-\x7e]{4}$/.test(tag) && !/["\\]/.test(tag)) out.axes.push({ tag, min, def, max, name: AXES[tag] ?? (names(nm, id) || tag) }); }
  });
  return out;
}
