import type { Meta } from '../../core/types.ts';
type B = Uint8Array<ArrayBufferLike>;
const u16 = (h: B, p: number) => h[p] | h[p + 1] << 8, u32 = (h: B, p: number) => (h[p] | h[p + 1] << 8 | h[p + 2] << 16 | h[p + 3] << 24) >>> 0, b32 = (h: B, p: number) => (h[p] << 24 | h[p + 1] << 16 | h[p + 2] << 8 | h[p + 3]) >>> 0;
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: B, ...a: A) => string) => { let last: B | null = null, said: Record<string, string> = {}; return (h: B, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const text = memo((h: B, n: number) => String.fromCharCode(...h.subarray(0, Math.min(n, h.length))));
const has = (h: B, s: string, from = 0, to = h.length) => { const c = s.charCodeAt(0); to = Math.min(to, h.length - s.length + 1); outer: for (let i = h.indexOf(c, from); i >= 0 && i < to; i = h.indexOf(c, i + 1)) { for (let k = 1; k < s.length; k++) if (h[i + k] !== s.charCodeAt(k)) continue outer; return true; } return false; };
/** A line that opens a uuencode or xxencode block, and which of the two follows. */
const begin = (h: B) => {
  if (!has(h, 'begin')) return ''; const t = text(h, 65536), m = /(?:^|\n)begin(-base64)? [0-7]{3,4} [^\r\n]{1,200}\r?\n([^\r\n]*)\r?\n/.exec(t); if (!m) return ''; const l = m[2]; if (m[1]) return /^[A-Za-z0-9+/=]+$/.test(l) ? 'uu' : '';
  const n = l.charCodeAt(0) - 32 & 63, x = '+-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'.indexOf(l[0]), fits = (k: number) => k > 0 && l.length > Math.floor(k * 4 / 3) - 3 && l.length <= Math.ceil(k / 3) * 4 + 3; if (/^[ -`]+$/.test(l) && fits(n)) return 'uu'; return /^[-+0-9A-Za-z]+$/.test(l) && fits(x) ? 'xx' : '';
};
const arcName = (h: B, at: number) => { let n = 0; while (n < 13 && h[at + n]) { const c = h[at + n]; if (c < 33 || c === 127) return false; n++; } return n > 0 && n < 13; };
const crcHigh = (h: B, n: number) => { let c = 0; for (let i = 0; i < n; i++) { c ^= h[i] << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? (c << 1 ^ 0x1021) & 0xffff : c << 1; } return c; };
const macBinary = (h: B) => { if (h.length < 128 || h[0] || h[74] || h[82] || !h[1] || h[1] > 63) return false; for (let i = 2; i < 2 + h[1]; i++) if (h[i] < 32) return false; const d = b32(h, 83), r = b32(h, 87); if (!d && !r || d > 0x7fffff || r > 0xffffff) return false; const c = crcHigh(h, 124); if (c && c === (h[124] << 8 | h[125])) return true; for (let i = 99; i < 128; i++) if (h[i]) return false; for (let i = 65; i < 73; i++) if (h[i] < 32) return false; return true; };
const mz = (h: B) => h[0] === 77 && h[1] === 90 || h[0] === 90 && h[1] === 77;
/** A packed archive inside a program, near enough to its start to be sure of it. */
const packed = (h: B) => {
  if (!mz(h)) return false; const to = h.length - 40;
  for (let i = 32; i < to; i++) switch (h[i]) {
    case 0x2d: if (h[i + 1] === 0x6c && (h[i + 2] === 0x68 || h[i + 2] === 0x7a) && h[i + 4] === 0x2d && h[i + 18] < 2) { const n = h[i - 2]; if (n > 20 && i + n < to) { let s = 0; for (let k = 0; k < n; k++) s += h[i + k]; if ((s & 255) === h[i - 1]) return true; } } else if (h[i + 1] === 0x6c && h[i + 2] === 0x68 && h[i + 4] === 0x2d && h[i + 18] === 2 && h[i + 17] === 0x20) return true; break;
    case 0x60: if (h[i + 1] === 0xea) { const n = u16(h, i + 2); if (n >= 30 && n <= 2600 && h[i + 4] >= 30 && h[i + 4] < 60 && h[i + 5] < 13 && h[i + 6] < 13 && h[i + 7] < 12 && h[i + 10] === 2) return true; } break;
    case 0x50: if (h[i + 1] === 0x4b && h[i + 2] === 3 && h[i + 3] === 4) { const n = u16(h, i + 26), m = u16(h, i + 8); if (h[i + 4] < 64 && !h[i + 5] && n && n < 512 && (m < 13 || m > 90 && m < 100) && h[i + 30] > 31) return true; } break;
    case 0x52: if (h[i + 1] === 0x61 && h[i + 2] === 0x72 && h[i + 3] === 0x21 && h[i + 4] === 0x1a && h[i + 5] === 7 && h[i + 6] < 2) return true; break;
    case 0x4d: if (h[i + 1] === 0x53 && h[i + 2] === 0x43 && h[i + 3] === 0x46 && !u32(h, i + 4) && h[i + 24] === 3 && h[i + 25] === 1) return true; break;
    case 0xdc: if (h[i + 1] === 0xa7 && h[i + 2] === 0xc4 && h[i + 3] === 0xfd && u32(h, i + 4) < 1000) return true; break;
    case 0x2a: if (h[i + 1] === 0x2a && h[i + 2] === 0x41 && h[i + 3] === 0x43 && h[i + 4] === 0x45 && h[i + 5] === 0x2a && h[i + 6] === 0x2a) return true;
  } return false;
};
export default [
  { id: 'arj', name: 'ARJ archive', ext: ['arj'], group: 'archive', sniff: h => h[0] === 0x60 && h[1] === 0xea && u16(h, 2) >= 30 && u16(h, 2) <= 2600 && h[4] >= 30 && h[10] === 2 },
  { id: 'lha', name: 'LHA archive', ext: ['lzh', 'lha', 'lzs', 'pma'], group: 'archive', sniff: h => h[2] === 0x2d && h[6] === 0x2d && (h[3] === 0x6c && (h[4] === 0x68 || h[4] === 0x7a) || h[3] === 0x70 && h[4] === 0x6d) && h[20] < 4 },
  { id: 'zoo', name: 'Zoo archive', ext: ['zoo'], group: 'archive', magic: [{ at: 20, is: 'DC A7 C4 FD' }] },
  { id: 'arc', name: 'ARC archive', ext: ['arc', 'ark', 'pak', 'sue'], group: 'archive', sniff: h => h[0] === 0x1a && ((h[1] & 127) > 0 && (h[1] & 127) < 12) && arcName(h, 2) && u32(h, 15) < 0x10000000 },
  { id: 'arcfs', name: 'ArcFS archive', ext: ['arc', 'arcfs'], group: 'archive', magic: [{ is: '41 72 63 68 69 76 65 00' }] },
  { id: 'ace', name: 'ACE archive', ext: ['ace'], group: 'archive', magic: [{ at: 7, is: "'**ACE**" }] },
  { id: 'ha', name: 'HA archive', ext: ['ha'], group: 'archive', sniff: h => h[0] === 72 && h[1] === 65 && h[3] < 16 && u16(h, 2) > 0 && (h[4] < 48 && [0, 1, 2, 14, 15].includes(h[4] & 15)) },
  { id: 'hyper', name: 'Hyper archive', ext: ['hyp'], group: 'archive', sniff: h => h[0] === 0x1a && (h[1] === 72 && h[2] === 80 || h[1] === 83 && h[2] === 84) && h[3] >= 0x20 && h[3] < 0x30 },
  { id: 'sqz', name: 'SQZ archive', ext: ['sqz'], group: 'archive', magic: [{ is: "'HLSQZ" }] },
  { id: 'uc2', name: 'UltraCompressor archive', ext: ['uc2'], group: 'archive', magic: [{ is: '55 43 32 1A' }] },
  { id: 'lbr', name: 'CP/M library', ext: ['lbr'], group: 'archive', sniff: h => !h[0] && h.length > 127 && has(h, ' '.repeat(11), 1, 2) && !h[12] && !h[13] && u16(h, 14) > 0 && u16(h, 14) < 512 },
  { id: 'squeeze', name: 'Squeezed file', ext: ['qqq', 'sqz', 'aqm', 'bqs', 'cqm', 'dqc', 'tqt'], group: 'archive', magic: [{ is: '76 FF' }, { is: 'FA FF' }], sniff: (h, n) => (h[0] === 0x76 || h[0] === 0xfa) && h[1] === 0xff && /\.\wq\w$/i.test(n) },
  { id: 'lha-ice', name: 'ICE packed file', ext: ['ice'], group: 'archive' },
  { id: 'cab', name: 'Cabinet archive', ext: ['cab', 'msu', 'mzz'], group: 'archive', magic: [{ is: '4D 53 43 46 00 00 00 00' }] },
  { id: 'szdd', name: 'Compressed setup file', ext: ['ex_', 'dl_', 'sy_', 'hl_', 'tx_', 'in_', 'ic_', 'wr_', 'da_', 'ba_', 'bm_', 'tt_', 'fo_', 'co_', 'kwj'], group: 'archive', magic: [{ is: '53 5A 44 44 88 F0 27 33' }, { is: '53 5A 20 88 F0 27 33 D1' }, { is: '4B 57 41 4A 88 F0 27 D1' }] },
  { id: 'installshield-z', name: 'InstallShield archive', ext: ['z', 'lib', 'ex_'], group: 'archive', magic: [{ is: '13 5D 65 8C' }] },
  { id: 'installshield-cab', name: 'InstallShield cabinet', ext: ['cab', 'hdr'], group: 'archive', magic: [{ is: "'ISc(" }] },
  { id: 'nsis', name: 'NSIS installer', ext: ['exe'], group: 'archive', magic: [{ is: "'MZ" }], sniff: h => mz(h) && (has(h, '.ndata\0\0', 256, 2048) || has(h, '\xef\xbe\xad\xdeNullsoftInst')) },
  { id: 'sfx', name: 'Self-extracting archive', ext: ['exe', 'com', 'sfx'], group: 'archive', magic: [{ is: "'MZ" }], sniff: h => packed(h) && !has(h, '\xef\xbe\xad\xdeNullsoftInst') },
  { id: 'amiga-lzx', name: 'Amiga LZX archive', ext: ['lzx'], group: 'archive', sniff: h => h[0] === 76 && h[1] === 90 && h[2] === 88 && h.length > 40 && [0, 2].includes(h[21]) },
  { id: 'dms', name: 'Amiga disk archive', ext: ['dms', 'fms'], group: 'archive', magic: [{ is: "'DMS!" }] },
  { id: 'powerpacker', name: 'PowerPacker file', ext: ['pp'], group: 'archive', magic: [{ is: "'PP20" }, { is: "'PX20" }] },
  { id: 'xpk', name: 'XPK packed file', ext: ['xpk', 'xpkf'], group: 'archive', magic: [{ is: "'XPKF" }] },
  { id: 'rob-northen', name: 'RNC packed file', ext: ['rnc1', 'rnc2'], group: 'archive', sniff: h => h[0] === 82 && h[1] === 78 && h[2] === 67 && (h[3] === 1 || h[3] === 2) && b32(h, 4) > 0 && b32(h, 4) < 0x8000000 },
  { id: 'imploder', name: 'Imploder file', ext: ['imp'], group: 'archive', sniff: h => ['IMP!', 'ATN!', 'BDPI', 'CHFI'].includes(text(h, 4)) && b32(h, 4) > 0 && b32(h, 4) < 0x4000000 && !(h[11] & 1) },
  { id: 'crunch-mania', name: 'Crunch-Mania file', ext: ['crm', 'crm2'], group: 'archive', sniff: h => /^Cr[Mm][!2]$/.test(text(h, 4)) && b32(h, 6) > 0 && b32(h, 6) < 0x4000000 },
  { id: 'stuffit', name: 'StuffIt archive', ext: ['sit', 'sea'], group: 'archive', magic: [{ is: "'StuffIt (c)" }], sniff: h => text(h.subarray(10), 4) === 'rLau' && /^(SIT!|ST\w\w)$/.test(text(h, 4)) },
  { id: 'compact-pro', name: 'Compact Pro archive', ext: ['cpt', 'sea'], group: 'archive', sniff: (h, n) => h[0] === 1 && h[1] === 1 && /\.(cpt|sea)$/i.test(n) && b32(h, 4) > 8 },
  { id: 'packit', name: 'PackIt archive', ext: ['pit'], group: 'archive', magic: [{ is: "'PMag" }, { is: "'PMa4" }] },
  { id: 'binhex', name: 'BinHex file', ext: ['hqx', 'hcx', 'hex'], group: 'archive', sniff: h => has(h, '(This file must be converted with BinHex', 0, 16384) },
  { id: 'macbinary', name: 'MacBinary file', ext: ['macbin', 'bin'], group: 'archive', sniff: macBinary },
  { id: 'applesingle', name: 'AppleSingle file', ext: ['as', 'applesingle'], group: 'archive', magic: [{ is: '00 05 16 00 00 01 00 00' }, { is: '00 05 16 00 00 02 00 00' }, { is: '00 05 16 07 00 01 00 00' }, { is: '00 05 16 07 00 02 00 00' }] },
  { id: 'shrinkit', name: 'ShrinkIt archive', ext: ['shk', 'sdk', 'bxy', 'bse', 'sea'], group: 'archive', magic: [{ is: '4E F5 46 E9 6C E5' }], sniff: (h, n) => h[0] === 10 && h[1] === 71 && h[2] === 76 && h[18] === 2 && h[128] === 0x4e && h[129] === 0xf5 && h[130] === 0x46 || /\.(sea|bse)$/i.test(n) && has(h, 'N\xf5F\xe9l\xe5') },
  { id: 'binary2', name: 'Binary II archive', ext: ['bny', 'bqy'], group: 'archive', sniff: h => h[0] === 10 && h[1] === 71 && h[2] === 76 && h[18] === 2 && !(h[128] === 0x4e && h[129] === 0xf5) },
  { id: 'alz', name: 'ALZip archive', ext: ['alz'], group: 'archive', magic: [{ is: '41 4C 5A 01' }] },
  { id: 'alzip-egg', name: 'EGG archive', ext: ['egg'], group: 'archive', magic: [{ is: "'EGGA" }] },
  { id: 'cpio', name: 'CPIO archive', ext: ['cpio'], group: 'archive', magic: [{ is: "'070701" }, { is: "'070702" }, { is: "'070707" }], sniff: h => (h[0] === 0xc7 && h[1] === 0x71 && h[21] === 0 && h[20] > 0) || (h[0] === 0x71 && h[1] === 0xc7 && h[20] === 0 && h[21] > 0) },
  { id: 'ar', name: 'Unix library archive', ext: ['a', 'ar', 'lib'], group: 'archive', magic: [{ is: "'!<arch>" }, { is: "'!<thin>" }] },
  { id: 'shar', name: 'Shell archive', ext: ['shar', 'sh'], group: 'archive', sniff: h => { if (!has(h, '<<')) return false; const t = text(h, 8192); return /shell archive|^#!? ?\/bin\/shar/im.test(t) && /^(#|:|echo|cat|sed|if|mkdir)/m.test(t); } },
  { id: 'uuencode', name: 'Uuencoded file', ext: ['uu', 'uue', 'uud'], group: 'archive', sniff: h => begin(h) === 'uu' && !/shell archive/i.test(text(h, 8192)) },
  { id: 'xxencode', name: 'Xxencoded file', ext: ['xxe', 'xx'], group: 'archive', sniff: h => begin(h) === 'xx' },
  { id: 'yenc', name: 'yEnc file', ext: ['ync', 'yenc'], group: 'archive', sniff: h => has(h, '=ybegin ') && (/(?:^|\n)=ybegin [^\n]{0,60}size=\d+ name=/.test(text(h, 16384)) || /(?:^|\n)=ybegin part=\d+ [^\n]{0,80}name=/.test(text(h, 16384))) }
] satisfies Meta[] as Meta[];
