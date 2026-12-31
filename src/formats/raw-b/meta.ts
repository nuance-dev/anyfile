import type { Meta } from '../../core/types.ts';
// TIFF and its cousins ("IIU", "IIRO"): the maker's name in the first directory tells them apart.
const maker = (b: Uint8Array) => {
  const le = b[0] === 0x49 && b[1] === 0x49; if ((!le && !(b[0] === 0x4d && b[1] === 0x4d)) || b.length < 16) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), at = v.getUint32(4, le), t = { far: at + 2 > b.length, kind: v.getUint16(2, le), make: '', model: '', dng: false }; if (t.far) return t;
  const text = (n: number, p: number) => { let s = ''; for (let i = 0; i < n && b[p + i]; i++) s += String.fromCharCode(b[p + i]); return s.trim(); };
  for (let i = 0, n = Math.min(v.getUint16(at, le), 200); i < n; i++) {
    const p = at + 2 + i * 12; if (p + 12 > b.length) break; const tag = v.getUint16(p, le), len = Math.min(v.getUint32(p + 4, le), 64), val = len > 4 ? v.getUint32(p + 8, le) : p + 8;
    if (tag === 271) t.make = text(len, val); else if (tag === 272) t.model = text(len, val); else if (tag === 50706) t.dng = true;
  }
  return t;
};
/** The maker decides. When the directory lies past the first 64 KB only the name can. */
const by = (make: RegExp, ext: RegExp, ok: (t: NonNullable<ReturnType<typeof maker>>) => boolean = t => t.kind === 42 && !t.dng) => (b: Uint8Array, name: string) => { const t = maker(b); return !!t && (t.far ? ext.test(name) : make.test(t.make) && ok(t)); };
const leaf = by(/^leaf/i, /\.mos$/i), phase = (b: Uint8Array) => b[8] === b[0] && b[9] === b[0] && b[10] === b[0] && b[11] === b[0];   // Leaf sold Phase One files too
export default [
  { id: 'orf', name: 'Olympus raw photo', ext: ['orf', 'ori'], group: 'raw', magic: [{ is: "'IIRO" }, { is: "'IIRS" }, { is: "'MMOR" }] },
  { id: 'rw2', name: 'Panasonic raw photo', ext: ['rw2'], group: 'raw', sniff: by(/^panasonic/i, /\.rw2$/i, t => t.kind === 0x55) },
  { id: 'rwl', name: 'Leica raw photo', ext: ['rwl'], group: 'raw', sniff: by(/^leica/i, /\.rwl$/i, t => t.kind === 0x55) },
  { id: 'pef', name: 'Pentax raw photo', ext: ['pef', 'ptx'], group: 'raw', sniff: by(/^(pentax|ricoh)/i, /\.(pef|ptx)$/i) },
  { id: 'srw', name: 'Samsung raw photo', ext: ['srw'], group: 'raw', sniff: by(/^samsung/i, /\.srw$/i) },
  { id: 'dcr', name: 'Kodak professional raw photo', ext: ['dcr', 'dcs'], group: 'raw', sniff: by(/^kodak$/i, /\.dcr$/i, t => t.kind === 42 && /^(dcs|pro ?back)/i.test(t.model)) },
  { id: 'kdc', name: 'Kodak raw photo', ext: ['kdc'], group: 'raw', sniff: by(/^(eastman )?kodak/i, /\.kdc$/i, t => t.kind === 42 && !/^(dcs|pro ?back)/i.test(t.model)) },
  { id: 'x3f', name: 'Sigma raw photo', ext: ['x3f'], group: 'raw', magic: [{ is: "'FOVb" }] },
  { id: 'gpr', name: 'GoPro raw photo', ext: ['gpr'], group: 'raw', sniff: by(/^gopro/i, /\.gpr$/i, t => t.dng) },
  { id: 'mdc', name: 'Minolta RD-175 raw photo', ext: ['mdc'], group: 'raw' },
  { id: 'mrw', name: 'Minolta raw photo', ext: ['mrw'], group: 'raw', magic: [{ is: '00 4D 52 4D' }] },
  { id: 'erf', name: 'Epson raw photo', ext: ['erf'], group: 'raw', sniff: by(/epson/i, /\.erf$/i, t => t.kind === 42 && !t.dng && /^R-D1/i.test(t.model)) },
  { id: 'mef', name: 'Mamiya raw photo', ext: ['mef'], group: 'raw', sniff: by(/^mamiya/i, /\.mef$/i) },
  { id: '3fr', name: 'Hasselblad raw photo', ext: ['3fr', 'fff'], group: 'raw', sniff: by(/^(hasselblad|imacon)/i, /\.(3fr|fff)$/i) },
  { id: 'iiq', name: 'Phase One raw photo', ext: ['iiq'], group: 'raw', magic: [{ is: '49 49 2A 00 ?? ?? ?? ?? 49 49 49 49' }, { is: '4D 4D 00 2A ?? ?? ?? ?? 4D 4D 4D 4D' }] },
  { id: 'mos', name: 'Leaf raw photo', ext: ['mos'], group: 'raw', sniff: (b, name) => !phase(b) && leaf(b, name) },
] satisfies Meta[];
