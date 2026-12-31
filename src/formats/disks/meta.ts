import type { Bytes, Meta } from '../../core/types.ts';
const u16 = (b: Bytes, p: number) => b[p] | b[p + 1] << 8, u32 = (b: Bytes, p: number) => (b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24) >>> 0, is = (b: Bytes, p: number, s: string) => { for (let i = 0; i < s.length; i++) if (b[p + i] !== s.charCodeAt(i)) return false; return true; };
const cd = (b: Bytes) => is(b, 32769, 'CD001');
/** 12, 16 or 32 when the first sector can only be that of a FAT disk. */
const fat = (b: Bytes) => { const ss = u16(b, 11), sc = b[13], res = u16(b, 14), nf = b[16], root = u16(b, 17), tot = u16(b, 19) || u32(b, 32), f = u16(b, 22), fs = f || u32(b, 36); if (!(b[0] === 0xeb || b[0] === 0xe9) || ![512, 1024, 2048, 4096].includes(ss) || !sc || sc & sc - 1 || !res || nf < 1 || nf > 2 || !fs || !tot || b[21] < 0xf0 || (!root && f) || is(b, 3, 'NTFS') || cd(b)) return 0; const n = (tot - res - nf * fs - Math.ceil(root * 32 / ss)) / sc; return n < 1 ? 0 : !f ? 32 : n < 4085 ? 12 : 16; };
const part = (b: Bytes) => { if (b[510] !== 0x55 || b[511] !== 0xaa) return false; let k = 0; for (let i = 446; i < 510; i += 16) { if (b[i] & 127) return false; if (b[i + 4]) { if (!u32(b, i + 12)) return false; k++; } } return k > 0; };
const wraps = (n: string) => /\.(vhd|vpc|hdd)$/i.test(n), extk = (b: Bytes) => b[1080] === 0x53 && b[1081] === 0xef && u32(b, 1048) < 7 && u32(b, 1024) > 0, table = (b: Bytes) => !cd(b) && !fat(b) && !extk(b) && !is(b, 3, 'NTFS    ') && !is(b, 3, 'EXFAT') && !is(b, 0, 'ER\x02\0');
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const text = memo((b: Bytes) => String.fromCharCode(...b.subarray(0, 4096))), kind = (b: Bytes) => extk(b) ? u32(b, 1120) & 0x2c0 ? 4 : u32(b, 1116) & 4 ? 3 : 2 : 0;
const d = (id: string, name: string, ext: string[], x: Partial<Meta>): Meta => ({ id, name, ext, group: 'disk', far: true, ...x });
export default [
  d('iso', 'CD or DVD image', ['iso', 'cdr', 'toast', 'isoimg'], { sniff: cd }),
  d('udf', 'UDF disc image', ['udf', 'iso'], { sniff: b => !cd(b) && (is(b, 32769, 'BEA01') || is(b, 32769, 'NSR0')) }),
  d('cd-cue', 'CD image sheet', ['cue'], { far: false, sniff: b => { const t = text(b); return /^\s*FILE\s.*\sBINARY\s*$/im.test(t) && /^\s*TRACK\s+\d+\s+\w/im.test(t); } }),
  d('cd-bin', 'Raw CD image', ['bin', 'img', 'mdf'], { magic: [{ is: '00 FF FF FF FF FF FF FF FF FF FF 00' }] }),
  d('mds', 'Alcohol 120% disc', ['mds'], { far: false, magic: [{ is: "'MEDIA DESCRIPTOR" }] }),
  d('ccd', 'CloneCD disc', ['ccd'], { far: false, sniff: b => /^\s*\[CloneCD\]/i.test(text(b)) }),
  d('nrg', 'Nero disc image', ['nrg'], { sniff: (_, n) => /\.nrg$/i.test(n) }),
  d('cdi', 'DiscJuggler disc image', ['cdi'], { sniff: (_, n) => /\.cdi$/i.test(n) }),
  d('fat12', 'Floppy disk image', ['ima', 'vfd', 'flp', 'fat'], { sniff: (b, n) => !wraps(n) && fat(b) === 12 }),
  d('fat16', 'FAT16 disk image', ['fat16'], { sniff: (b, n) => !wraps(n) && fat(b) === 16 }),
  d('fat32', 'FAT32 disk image', ['fat32'], { sniff: (b, n) => !wraps(n) && fat(b) === 32 }),
  d('exfat', 'exFAT disk image', ['img', 'dd', 'raw'], { magic: [{ at: 3, is: "'EXFAT   " }] }),
  d('ntfs', 'NTFS disk image', ['img', 'ntfs', 'dd', 'raw'], { magic: [{ at: 3, is: "'NTFS    " }] }),
  d('ext2', 'Linux ext2 disk image', ['ext2'], { sniff: b => kind(b) === 2 }),
  d('ext3', 'Linux ext3 disk image', ['ext3'], { sniff: b => kind(b) === 3 }),
  d('ext4', 'Linux ext4 disk image', ['ext4'], { sniff: b => kind(b) === 4 }),
  d('xfs', 'XFS disk image', ['xfs', 'img', 'raw'], { magic: [{ is: '58 46 53 42 00 00' }] }),
  d('hfs', 'Classic Mac disk image', ['hfs', 'dsk', 'toast'], { sniff: b => is(b, 1024, 'BD') && !is(b, 1148, 'H+') && b[1044] === 0 && u16(b, 1046) % 2 === 0 && !cd(b) }),
  d('hfsplus', 'Mac OS Extended disk image', ['hfs'], { sniff: b => (is(b, 1024, 'H+\0\x04') || is(b, 1024, 'HX\0\x05') || is(b, 1024, 'BD') && is(b, 1148, 'H+')) && !cd(b) }),
  d('apfs', 'APFS disk image', ['apfs', 'img', 'raw'], { magic: [{ at: 32, is: "'NXSB" }] }),
  d('squashfs', 'SquashFS image', ['squashfs', 'sqsh', 'sqfs', 'sfs', 'sqs'], { magic: [{ is: "'hsqs" }, { is: "'sqsh" }] }),
  d('cramfs', 'cramfs image', ['cramfs', 'cramfs.img'], { magic: [{ is: '45 3D CD 28' }, { is: '28 CD 3D 45' }] }),
  d('romfs', 'romfs image', ['romfs', 'rom'], { magic: [{ is: "'-rom1fs-" }] }),
  d('jffs2', 'JFFS2 flash image', ['jffs2'], { far: false, sniff: b => { let p = 0; while (p < 4096 && b[p] === 255) p += 4; const a = b[p] === 0x85 && b[p + 1] === 0x19, l = a ? u32(b, p + 4) : (b[p + 4] << 24 | b[p + 5] << 16 | b[p + 6] << 8 | b[p + 7]) >>> 0, t = a ? u16(b, p + 2) : b[p + 2] << 8 | b[p + 3]; return (a || b[p] === 0x19 && b[p + 1] === 0x85) && l >= 12 && l < 2 ** 24 && [0xe001, 0xe002, 0x2003, 0x2004, 0x2006, 0xe008, 0xe009].includes(t); } }),
  d('ubi', 'UBI flash image', ['ubi'], { magic: [{ is: '55 42 49 23 01' }] }),
  d('ubifs', 'UBIFS flash image', ['ubifs'], { magic: [{ is: '31 18 10 06' }] }),
  d('erofs', 'EROFS image', ['erofs'], { magic: [{ at: 1024, is: 'E2 E1 F5 E0' }] }),
  d('android-sparse', 'Android sparse image', ['simg', 'img'], { magic: [{ is: '3A FF 26 ED' }] }),
  d('gpt', 'Hard disk image', ['gpt'], { sniff: b => (is(b, 512, 'EFI PART') || is(b, 4096, 'EFI PART')) && !cd(b) }),
  d('mbr', 'PC hard disk image', ['ima', 'dsk', '001'], { sniff: (b, n) => !wraps(n) && part(b) && b[450] !== 0xee && table(b) }),
  d('apm', 'Mac hard disk image', ['apm', 'dsk'], { sniff: b => is(b, 0, 'ER') && (is(b, 512, 'PM\0\0') || is(b, 2048, 'PM\0\0')) && !cd(b) }),
  d('lvm', 'Linux volume group', ['lvm'], { sniff: b => [0, 512, 1024, 1536].some(p => is(b, p, 'LABELONE') && is(b, p + 24, 'LVM2 001')) }),
  d('vhd', 'Virtual PC disk', ['vhd', 'vpc'], { magic: [{ is: "'conectix" }], sniff: (_, n) => /\.vhd$/i.test(n) }),
  d('vhdx', 'Hyper-V disk', ['vhdx', 'avhdx'], { magic: [{ is: "'vhdxfile" }] }),
  d('vmdk', 'VMware disk', ['vmdk'], { magic: [{ is: "'KDMV" }, { is: "'COWD" }, { is: "'# Disk DescriptorFile" }] }),
  d('vdi', 'VirtualBox disk', ['vdi'], { magic: [{ at: 64, is: '7F 10 DA BE' }] }),
  d('qcow', 'QEMU disk, first version', ['qcow'], { magic: [{ is: '51 46 49 FB 00 00 00 01' }] }),
  d('qcow2', 'QEMU disk', ['qcow2', 'qcow', 'qcow3'], { magic: [{ is: '51 46 49 FB 00 00 00 02' }, { is: '51 46 49 FB 00 00 00 03' }] }),
  d('parallels', 'Parallels disk', ['hdd', 'hds'], { magic: [{ is: "'WithoutFreeSpace" }, { is: "'WithouFreSpacExt" }] }),
  d('sparseimage', 'Mac sparse disk image', ['sparseimage'], { magic: [{ is: "'sprs" }] }),
  d('wim', 'Windows image', ['wim', 'swm'], { sniff: b => is(b, 0, 'MSWIM\0\0\0') && u32(b, 12) !== 0xe00 }),
  d('esd', 'Windows installer image', ['esd', 'wim'], { sniff: b => is(b, 0, 'MSWIM\0\0\0') && u32(b, 12) === 0xe00 }),
  d('e01', 'EnCase disk image', ['e01', 's01'], { magic: [{ is: '45 56 46 09 0D 0A FF 00' }] }),
  d('aff', 'Forensic disk image', ['aff'], { magic: [{ is: "'AFF10" }] }),
] satisfies Meta[];
