import { ascii, Reader } from '../../core/bytes.ts';
import { cap, Dev, guid, nul, u16s, type Item, type Vol } from './dev.ts';
import { iso, udf } from './fs-disc.ts';
import { exfat, fat, fatShape, ntfs } from './fs-dos.ts';
import { ext, xfs } from './fs-ext.ts';
import { apfs, hfs } from './fs-mac.ts';
import { cram, erofs, jffs2, rom, squash, ubi, ubifs } from './fs-rom.ts';

export interface Part { name: string; at: number; size: number; kind: string; id?: string }
/** Which file system begins here, by its own mark. */
export function known(d: Dev): string | null {
  const h = d.some(0, 512), a = (p: number, n: number) => ascii(d.some(p, n)); if (h.length < 64) return null; const s = ascii(h, 0, 8);
  if (s === '-rom1fs-') return 'romfs'; if (/^(hsqs|sqsh|shsq|qshs)/.test(s)) return 'squashfs'; if (s.startsWith('XFSB')) return 'xfs'; if (s.startsWith('UBI#')) return 'ubi'; if (s.startsWith('\x31\x18\x10\x06')) return 'ubifs'; if (s.startsWith('\x45\x3d\xcd\x28') || s.startsWith('\x28\xcd\x3d\x45')) return 'cramfs';
  if (ascii(h, 32, 4) === 'NXSB') return 'apfs'; if (ascii(h, 3, 8) === 'NTFS    ') return 'ntfs'; if (ascii(h, 3, 8) === 'EXFAT   ') return 'exfat'; if (ascii(h, 3, 8) === '-FVE-FS-') return 'bitlocker'; if (s.startsWith('LUKS\xba\xbe')) return 'luks';
  if (a(32769, 5) === 'CD001') return 'iso'; if (/^(BEA01|NSR0[23])$/.test(a(32769, 5))) return 'udf'; const x = d.some(1024, 128); if (x.length > 64) { if (x[56] === 0x53 && x[57] === 0xef) return 'ext'; const t = ascii(x, 0, 2); if ((t === 'H+' || t === 'HX') && x[2] === 0 && x[3] < 8) return 'hfsplus'; if (t === 'BD' && x[20] === 0) return 'hfs'; if (x[0] === 0xe2 && x[1] === 0xe1 && x[2] === 0xf5 && x[3] === 0xe0) return 'erofs'; }
  if ((h[0] === 0x85 && h[1] === 0x19 && (h[2] & 0xf0) <= 0x10 && h[3] === 0xe0 || h[0] === 0x85 && h[1] === 0x19 && h[3] === 0x20) || (h[0] === 0x19 && h[1] === 0x85 && (h[2] === 0xe0 || h[2] === 0x20))) return 'jffs2';
  if (fatShape(d.some(0, 4096), d.size)) return 'fat'; if (a(65600, 8) === '_BHRfS_M') return 'btrfs'; if (/^(SWAPSPACE2|SWAP-SPACE)$/.test(a(4086, 10))) return 'swap'; if (a(536, 8) === 'LVM2 001') return 'lvm'; if (a(257, 5) === 'NSR02') return 'udf'; return null;
}
export const LOCK: Record<string, string> = { bitlocker: 'BitLocker', luks: 'LUKS' };
export function mount(d: Dev, k: string): Vol {
  switch (k) {
    case 'iso': { const v = iso(d); if (/^NSR0/m.test([1, 2, 3, 4, 5, 6, 7, 8].map(i => ascii(d.some(32769 + i * 2048, 5))).join('\n'))) try { const u = udf(d); if (u.items.length > v.items.length) return u; } catch { /* the CD side is enough */ } if (!v.items.length) try { return hfs(d); } catch { /* an empty disc */ } return v; }
    case 'udf': return udf(d); case 'fat': return fat(d); case 'exfat': return exfat(d); case 'ntfs': return ntfs(d); case 'ext': return ext(d); case 'xfs': return xfs(d); case 'hfs': case 'hfsplus': return hfs(d); case 'apfs': return apfs(d);
    case 'squashfs': return squash(d); case 'cramfs': return cram(d); case 'romfs': return rom(d); case 'erofs': return erofs(d); case 'jffs2': return jffs2(d); case 'ubifs': return ubifs(d);
    case 'ubi': { const l = ubi(d), items: Item[] = []; if (l.length === 1 && known(l[0].dev)) return { ...mount(l[0].dev, known(l[0].dev)!), type: 'UBI' }; for (const v of l) { const t = known(v.dev); if (t) try { const x = mount(v.dev, t); items.push({ path: v.name, dir: true }, ...x.items.map(i => ({ ...i, path: `${v.name}/${i.path}` }))); continue; } catch { /* shown whole */ } items.push({ path: v.name, dir: false, size: v.dev.size, get: () => v.dev.get(0, cap(v.dev.size)) }); } if (!items.length) throw new Error('This flash image is empty.'); return { type: 'UBI', items }; }
    case 'bitlocker': case 'luks': throw new Error('This disk is locked with a password.');
  } throw new Error('This kind of disk cannot be opened yet.');
}

const GPT: Record<string, string> = { 'c12a7328': 'EFI system', 'e3c9e316': 'Microsoft reserved', 'ebd0a0a2': 'Windows data', 'de94bba4': 'Windows recovery', '0fc63daf': 'Linux', '0657fd6d': 'Linux swap', 'e6d6d379': 'Linux LVM', '48465300': 'Mac OS Extended', '7c3457ef': 'APFS', '426f6f74': 'Mac recovery', '21686148': 'BIOS boot', '4f68bce3': 'Linux', '44479540': 'Linux', '933ac7e1': 'Linux home', 'fe3a2a5d': 'ChromeOS kernel', '3cb8e202': 'ChromeOS root', '516e7cb6': 'FreeBSD', '516e7cba': 'FreeBSD ZFS', '6a898cc3': 'ZFS' };
const MBR: Record<number, string> = { 1: 'FAT12', 4: 'FAT16', 6: 'FAT16', 7: 'Windows', 11: 'FAT32', 12: 'FAT32', 14: 'FAT16', 0x27: 'Windows recovery', 0x82: 'Linux swap', 0x83: 'Linux', 0x8e: 'Linux LVM', 0xa5: 'FreeBSD', 0xa6: 'OpenBSD', 0xa8: 'Mac OS X', 0xaf: 'Mac OS Extended', 0xef: 'EFI system', 0xfd: 'Linux RAID', 0xeb: 'BeOS' };
/** The table of partitions, of whichever of the three kinds. */
export function table(d: Dev): { type: string; parts: Part[] } | null {
  for (const ss of [512, 4096]) for (const at of [ss, d.size - ss]) { if (at < ss || at + 92 > d.size) continue; const r = d.r(at, 92); if (r.str(8) !== 'EFI PART') continue; const e = r.seek(72).u64() * ss, n = Math.min(r.u32(), 1024), w = r.u32(), parts: Part[] = []; if (w < 128 || w > 4096) continue; for (let i = 0; i < n; i++) { let p: Reader; try { p = d.r((at === ss ? e : e) + i * w, 128); } catch { break; } const g = guid(p); if (/^[0-]+$/.test(g)) continue; p.skip(16); const a = p.u64(), z = p.u64(), kind = GPT[g.slice(0, 8)] ?? 'Unknown'; if (z < a) continue; parts.push({ name: nul(u16s(p.b.subarray(56, 128))), at: a * ss, size: (z - a + 1) * ss, kind }); } return { type: 'GPT', parts }; }
  const b = d.some(0, 512); if (b.length < 512) return null; const two = d.some(512, 512);
  for (const s of [512, 2048]) { const q = s === 512 ? two : d.some(s, 512); if (q.length > 100 && q[0] === 0x50 && q[1] === 0x4d && q[2] === 0) { const n = Math.min(new Reader(q, false, 4).u32(), 256), parts: Part[] = []; for (let i = 0; i < n; i++) { let r: Reader; try { r = d.r((i + 1) * s, 512, false); } catch { break; } if (r.str(2) !== 'PM') break; const a = r.seek(8).u32(), l = r.u32(), name = nul(r.str(32)), kind = nul(r.str(32)); if (/^Apple_(partition_map|Free|Void|Scratch|Driver)/i.test(kind)) continue; parts.push({ name, at: a * s, size: l * s, kind: kind.replace(/^Apple_/, 'Mac ').replace('Mac HFS', 'Mac OS') }); } return { type: 'Apple partitions', parts }; } }
  if (b[510] !== 0x55 || b[511] !== 0xaa) return null; const parts: Part[] = [], read = (base: number, ext: number, deep: number) => { const r = d.r(base * 512, 512); if (r.seek(510).u16() !== 0xaa55) return; for (let i = 0; i < 4; i++) { r.seek(446 + i * 16); const st = r.u8(); r.skip(3); const t = r.u8(); r.skip(3); const a = r.u32(), n = r.u32(); if (!t || !n || st & 127) continue; if (t === 5 || t === 15 || t === 0x85) { if (deep < 64 && parts.length < 64) try { read((ext || 0) + a, ext || a, deep + 1); } catch { /* the chain is broken */ } continue; } if (t === 0xee) continue; parts.push({ name: '', at: ((deep ? base : 0) + a) * 512, size: n * 512, kind: MBR[t] ?? 'Unknown' }); } };
  read(0, 0, 0); const ok = parts.filter(p => p.at < d.size); return ok.length ? { type: 'MBR', parts: ok } : null;
}

/** Linux LVM: volumes laid over the disk by a text that says where. Only those that sit on this one disk. */
export function lvm(d: Dev): { name: string; runs: { at: number; n: number }[] }[] {
  let lab: Reader | null = null; for (let i = 0; i < 4; i++) { const r = d.r(i * 512, 512); if (r.str(8) === 'LABELONE') { lab = r; break; } } if (!lab) return []; lab.seek(20); const h = lab.u32(); lab.seek(h + 40); let start = 0; while (lab.left >= 16) { const o = lab.u64(), n = lab.u64(); if (!o && !n) break; start ||= o; } const m = lab.u64(); if (!m) return []; const hd = d.r(m, 512); hd.seek(24); const ms = (hd.u64(), hd.u64()); hd.seek(40); const to = hd.u64(), tn = hd.u64(); if (!tn || tn > 2 ** 24) return []; void ms; const t = to + tn > ms ? ascii(d.get(m + to, ms - to)) + ascii(d.get(m + 512, tn - (ms - to))) : ascii(d.get(m + to, tn));
  const es = +(/extent_size\s*=\s*(\d+)/.exec(t)?.[1] ?? 0) * 512, pe = +(/pe_start\s*=\s*(\d+)/.exec(t)?.[1] ?? 0) * 512, lv = t.indexOf('logical_volumes'); if (!es || lv < 0) return []; const out: { name: string; runs: { at: number; n: number }[] }[] = [];
  for (const x of t.slice(lv).matchAll(/\n\s*([\w.+-]+)\s*\{\s*\n\s*id\s*=[\s\S]*?(?=\n\s*[\w.+-]+\s*\{\s*\n\s*id\s*=|$)/g)) { const runs: { at: number; n: number; s: number }[] = []; let ok = true; for (const s of x[0].matchAll(/segment\d+\s*\{([\s\S]*?)\n\s*\}/g)) { const f = +(/start_extent\s*=\s*(\d+)/.exec(s[1])?.[1] ?? 0), n = +(/extent_count\s*=\s*(\d+)/.exec(s[1])?.[1] ?? 0), one = /stripes\s*=\s*\[\s*"pv0",\s*(\d+)\s*\]/.exec(s[1]); if (!one || !/type\s*=\s*"striped"/.test(s[1])) { ok = false; break; } runs.push({ s: f, at: pe + +one[1] * es, n: n * es }); } if (ok && runs.length) out.push({ name: x[1], runs: runs.sort((a, b) => a.s - b.s) }); } return out;
}
