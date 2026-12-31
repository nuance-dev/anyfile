import type { Bytes, Opened } from '../../core/types.ts';
import { clean, fail, first, join, latin, rings, says, show, u32, w32, type Disk, type F } from './lib.ts';

const bstr = (b: Bytes, a: number, max: number) => latin(b, a + 1, Math.min(b[a], max));
/** One AmigaDOS volume, floppy or partition. */
export function volume(b: Bytes, bs = 512, reserved = 2): Disk {
  const kind = b[3], n = b.length / bs | 0, blk = (i: number) => i > 0 && i < n ? b.subarray(i * bs, (i + 1) * bs) : undefined, ok = (x?: Bytes) => x && w32(x, 0) === 2 && w32(x, bs - 4) === 1; if (n < 100) fail();
  let r = blk((n - 1 + reserved) >> 1); if (!ok(r)) r = blk(n >> 1); if (!ok(r) || !(says(b, 'DOS') || r)) return fail('This Amiga disk has no list of files'); const files: F[] = [], seen = new Set<number>(), ffs = kind & 1, slots = bs / 4 - 56;
  const when = (x: Bytes) => { const d = w32(x, bs - 92), m = w32(x, bs - 88), t = w32(x, bs - 84); return d && d < 40000 ? Date.UTC(1978, 0, 1 + d) + m * 60000 + t * 20 : undefined; };
  const walk = (x: Bytes, path: string, deep: number) => { for (let i = 0; i < slots; i++) { let k = w32(x, 24 + i * 4); while (k && !seen.has(k)) { seen.add(k); const h = blk(k); if (!h || w32(h, 0) !== 2) break; const t = w32(h, bs - 4) | 0, name = path + clean(bstr(h, bs - 80, 30));
        if (t === 2) { files.push({ path: name, dir: true, size: 0, date: when(h), read: () => h }); if (deep < 40) walk(h, name + '/', deep + 1); }
        else if (t === -3) { const size = w32(h, bs - 188); files.push({ path: name, size, date: when(h), read: () => data(h, size) }); } k = w32(h, bs - 16); } } };
  const data = (h: Bytes, size: number) => { const out: Bytes[] = [], been = new Set<Bytes>(); let left = Math.min(size, b.length); for (let x: Bytes | undefined = h; x && left > 0 && !been.has(x); x = blk(w32(x, bs - 8))) { been.add(x); const c = Math.min(slots, w32(x, 8)); for (let i = 0; i < c && left > 0; i++) { const d = blk(w32(x, bs - 204 - i * 4)); const p = d ? ffs ? d : d.subarray(24, 24 + Math.min(bs - 24, w32(d, 12))) : new Uint8Array(ffs ? bs : bs - 24); out.push(p.subarray(0, left)); left -= p.length; } if (been.size > 20000) break; } return join(out); };
  walk(r!, '', 0); let free = 0; for (let i = 0; i < 25; i++) { const m = blk(w32(r!, bs - 196 + i * 4)); if (!m) break; for (let j = 4; j < bs; j += 4) { let v = w32(m, j); while (v) { free++; v &= v - 1; } } }
  return { files, label: bstr(r!, bs - 80, 30), free: Math.min(free, n) * bs };
}
export const adf = (b: Bytes): Opened => {
  if (b.length < 163840 || b.length > 4e6) fail(); const hd = b.length > 1.5e6, d = first(b, volume), face = rings(b, Math.round(b.length / (hd ? 22528 : 11264)), 2), facts = { Disk: hd ? 'Amiga, high density' : 'Amiga' };
  if (d) return show(d, facts, [{ name: 'Surface', view: face }]); if (!says(b, 'DOS') && !says(b, 'KICK') && !says(b, 'PFS')) fail('This is not an Amiga disk'); return { view: face, facts: { ...facts, Files: 'None listed' } };
};
export function hdf(b: Bytes): Opened {
  let r = -1; for (let i = 0; i < 16; i++) if (says(b, 'RDSK', i * 512)) { r = i * 512; break; } if (r < 0) return show(volume(b), { Disk: 'Amiga hard disk' });
  const files: F[] = [], bs = w32(b, r + 16) || 512; let p = w32(b, r + 28), parts = 0, odd = 0;
  for (let k = 0; k < 32 && p && p !== 0xffffffff; k++) { const a = p * bs; if (!says(b, 'PART', a)) break; const name = clean(bstr(b, a + 36, 31)), e = a + 128, size = w32(b, e + 4) * 4 * Math.max(1, w32(b, e + 16)), cyl = w32(b, e + 12) * w32(b, e + 20) * w32(b, e + 4) * 4, from = w32(b, e + 36) * cyl, to = (w32(b, e + 40) + 1) * cyl; parts++; files.push({ path: name, dir: true, size: 0, read: () => b });
    try { if (size < 512 || size > 32768 || !cyl) throw 0; const v = volume(b.subarray(from, Math.min(to, b.length)), size, w32(b, e + 24) || 2); for (const f of v.files) files.push({ ...f, path: `${name}/${f.path}`, read: f.read }); } catch { odd++; } p = w32(b, a + 16); }
  if (!parts || odd === parts) fail('The way files are kept on this hard disk is not known'); return show({ files }, { Disk: 'Amiga hard disk', Partitions: parts, ...(odd ? { Unreadable: odd } : {}) });
}
