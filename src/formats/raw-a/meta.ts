import type { Meta } from '../../core/types.ts';
// Most raw photos are TIFF inside: the maker's name in the first directory tells them apart.
const tiff = (b: Uint8Array) => {
  const le = b[0] === 0x49 && b[1] === 0x49, be = b[0] === 0x4d && b[1] === 0x4d; if ((!le && !be) || b.length < 16) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (v.getUint16(2, le) !== 42) return null;
  const at = v.getUint32(4, le), t = { far: at + 2 > b.length, make: '', model: '', sub: false, dng: false }; if (t.far) return t;
  const text = (n: number, p: number) => { let s = ''; for (let i = 0; i < n && p + i < b.length && b[p + i]; i++) s += String.fromCharCode(b[p + i]); return s.trim(); };
  for (let i = 0, n = Math.min(v.getUint16(at, le), 200); i < n; i++) {
    const p = at + 2 + i * 12; if (p + 12 > b.length) break; const tag = v.getUint16(p, le), len = Math.min(v.getUint32(p + 4, le), 64), val = len > 4 ? v.getUint32(p + 8, le) : p + 8;
    if (tag === 271) t.make = text(len, val); else if (tag === 272) t.model = text(len, val); else if (tag === 330) t.sub = true; else if (tag === 50706) t.dng = true;
  }
  return t;
};
const is = (ext: RegExp, ok: (t: NonNullable<ReturnType<typeof tiff>>) => boolean) => (b: Uint8Array, name: string) => { const t = tiff(b); return !!t && (t.far ? ext.test(name) : ok(t)); };
const nikon = (t: { make: string; sub: boolean; dng: boolean }) => /^nikon/i.test(t.make) && t.sub && !t.dng, sony = (t: { make: string; sub: boolean; dng: boolean }) => /^sony/i.test(t.make) && !t.dng;
const coolpix = (m: string) => /^coolpix (?!a$)/i.test(m);
export default [
  { id: 'cr2', name: 'Canon raw photo', ext: ['cr2'], group: 'raw', magic: [{ is: '49 49 2A 00 ?? ?? ?? ?? 43 52 02' }] },
  { id: 'cr3', name: 'Canon raw photo (CR3)', ext: ['cr3'], group: 'raw', magic: [{ at: 4, is: "'ftypcrx " }] },
  { id: 'crw', name: 'Canon raw photo (CRW)', ext: ['crw'], group: 'raw', magic: [{ at: 6, is: "'HEAPCCDR" }] },
  { id: 'nef', name: 'Nikon raw photo', ext: ['nef'], group: 'raw', sniff: is(/\.nef$/i, t => nikon(t) && !coolpix(t.model)) },
  { id: 'nrw', name: 'Nikon Coolpix raw photo', ext: ['nrw'], group: 'raw', sniff: is(/\.nrw$/i, t => nikon(t) && coolpix(t.model)) },
  { id: 'arw', name: 'Sony raw photo', ext: ['arw', 'arq'], group: 'raw', sniff: is(/\.ar[wq]$/i, t => sony(t) && t.sub && !/^DSC-(R1|F828|V3)$/.test(t.model)) },
  { id: 'sr2', name: 'Sony raw photo (SR2)', ext: ['sr2'], group: 'raw', sniff: is(/\.sr2$/i, t => sony(t) && t.model === 'DSC-R1') },
  { id: 'srf', name: 'Sony raw photo (SRF)', ext: ['srf'], group: 'raw', sniff: is(/\.srf$/i, t => sony(t) && /^DSC-(F828|V3)$/.test(t.model)) },
  { id: 'raf', name: 'Fujifilm raw photo', ext: ['raf'], group: 'raw', magic: [{ is: "'FUJIFILMCCD-RAW" }] },
  { id: 'dng', name: 'Digital negative', ext: ['dng'], group: 'raw', sniff: is(/\.dng$/i, t => t.dng) },
] satisfies Meta[];
