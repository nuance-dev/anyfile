import type { Meta } from '../../core/types.ts';
type B = Uint8Array<ArrayBufferLike>;
const u16 = (h: B, p: number) => h[p] | h[p + 1] << 8, u32 = (h: B, p: number) => (h[p] | h[p + 1] << 8 | h[p + 2] << 16 | h[p + 3] << 24) >>> 0, be = (h: B, p: number) => (h[p] << 24 | h[p + 1] << 16 | h[p + 2] << 8 | h[p + 3]) >>> 0;
/** Which program follows the DOS part: PE, NE, LE, LX, or nothing. */
const next = (h: B) => { if (!(h[0] === 77 && h[1] === 90 || h[0] === 90 && h[1] === 77)) return ''; const p = u32(h, 60); if (p < 4 || p > 0x10000000) return 'MZ'; if (p + 2 > h.length) return h.length >= 65536 ? 'PE' : 'MZ'; const s = String.fromCharCode(h[p], h[p + 1]); return s === 'PE' && !h[p + 2] ? 'PE' : /^(NE|LE|LX)$/.test(s) && p >= 0x40 ? s : 'MZ'; };
const peKind = (h: B) => { if (next(h) !== 'PE') return ''; const p = u32(h, 60) + 24; if (p + 240 > h.length) return 'pe'; const plus = u16(h, p) === 0x20b, sub = u16(h, p + 68); if (sub >= 10 && sub <= 13) return 'efi'; const d = p + (plus ? 112 : 96); return u32(h, d + 14 * 8) && u32(h, d + 14 * 8 + 4) ? 'net' : 'pe'; };
const elf = (h: B) => h[0] === 0x7f && h[1] === 69 && h[2] === 76 && h[3] === 70, elfM = (h: B) => h[5] === 2 ? h[18] << 8 | h[19] : u16(h, 18);
const COFF = [0x14c, 0x8664, 0xaa64, 0x1c0, 0x1c4, 0x200, 0x5064];
export default [
  { id: 'pe', name: 'Windows program', ext: ['exe', 'dll', 'sys', 'ocx', 'scr', 'cpl', 'drv', 'ax', 'mui', 'pyd', 'node', 'acm', 'tsp', 'winmd'], group: 'system', sniff: h => peKind(h) === 'pe' },
  { id: 'dotnet', name: '.NET program', ext: ['dll', 'exe', 'winmd', 'netmodule'], group: 'system', sniff: h => peKind(h) === 'net' },
  { id: 'efi', name: 'EFI program', ext: ['efi', 'te'], group: 'system', sniff: h => peKind(h) === 'efi' || h[0] === 86 && h[1] === 90 && [0x14c, 0x8664, 0xaa64, 0x1c2].includes(u16(h, 2)) && h[4] > 0 && h[4] < 20 && h[5] >= 10 && h[5] < 14 },
  { id: 'ne', name: '16-bit Windows program', ext: ['exe', 'dll', 'drv', 'vbx', 'fon', 'scr', 'cpl'], group: 'system', sniff: (h, n) => next(h) === 'NE' && !/\.fon$/i.test(n) },
  { id: 'le', name: 'Windows 9x driver', ext: ['vxd', '386', 'exe'], group: 'system', sniff: h => next(h) === 'LE' || h[0] === 76 && h[1] === 69 && !h[2] && !h[3] && !u32(h, 4) },
  { id: 'lx', name: 'OS/2 program', ext: ['exe', 'dll', 'sys'], group: 'system', sniff: h => next(h) === 'LX' || h[0] === 76 && h[1] === 88 && !h[2] && !h[3] && !u32(h, 4) },
  { id: 'dos-exe', name: 'DOS program', ext: ['exe', 'ovl'], group: 'system', sniff: h => next(h) === 'MZ' && u16(h, 4) > 0 && u16(h, 8) >= 2 && u16(h, 8) < 0x1000 && u16(h, 2) < 512 },
  { id: 'dos-com', name: 'DOS command', ext: ['com'], group: 'system' },
  { id: 'win-res', name: 'Compiled Windows resources', ext: ['res'], group: 'system', magic: [{ is: '00 00 00 00 20 00 00 00 FF FF 00 00 FF FF 00 00' }], sniff: (h, n) => /\.res$/i.test(n) && h[0] === 0xff && h[3] === 0xff && h[2] === 0 && h[1] > 0 && h[1] < 25 },
  { id: 'elf', name: 'Linux program', ext: ['elf', 'so', 'o', 'axf', 'ko', 'prx', 'puff', 'out', 'bin', 'cgi'], group: 'system', magic: [{ is: '7F 45 4C 46' }] },
  { id: 'ebpf', name: 'eBPF program', ext: ['o', 'bpf'], group: 'system', sniff: h => elf(h) && elfM(h) === 247 },
  { id: 'macho', name: 'Mac program', ext: ['dylib', 'bundle', 'o', 'macho', 'kext'], group: 'system', magic: [{ is: 'CF FA ED FE' }, { is: 'CE FA ED FE' }, { is: 'FE ED FA CE' }, { is: 'FE ED FA CF' }] },
  { id: 'macho-fat', name: 'Universal Mac program', ext: ['dylib', 'bundle', 'a'], group: 'system', sniff: h => (be(h, 0) === 0xcafebabe || be(h, 0) === 0xcafebabf) && be(h, 4) > 0 && be(h, 4) < 30 },
  { id: 'coff', name: 'Windows object file', ext: ['obj', 'o'], group: 'system', sniff: h => COFF.includes(u16(h, 0)) && u16(h, 2) > 0 && u16(h, 2) < 0x4000 && u16(h, 16) === 0 && !(u16(h, 18) & 0x7e70) && u32(h, 8) >= 20 || !u16(h, 0) && u16(h, 2) === 0xffff && u16(h, 4) < 3 && COFF.includes(u16(h, 6)) },
  { id: 'win-lib', name: 'Windows library', ext: ['lib'], group: 'system', sniff: (h, n) => /\.lib$/i.test(n) && String.fromCharCode(...h.subarray(0, 8)) === '!<arch>\n' },
  { id: 'omf', name: 'DOS object file', ext: ['obj'], group: 'system', sniff: h => h[0] === 0x80 && u16(h, 1) === h[3] + 2 && h[3] > 0 && [0x88, 0x96, 0x98, 0x8c].includes(h[u16(h, 1) + 3]) },
  { id: 'omf-lib', name: 'DOS library', ext: ['lib'], group: 'system', sniff: h => { const p = u16(h, 1) + 3; return h[0] === 0xf0 && p >= 16 && (p & p - 1) === 0 && p < h.length && h[p] === 0x80; } },
  { id: 'aout', name: 'Old Unix program', ext: ['out', 'o', 'aout'], group: 'system', sniff: h => { const l = u32(h, 0), b = be(h, 0), ok = (w: number) => [0o407, 0o410, 0o413, 0o314].includes(w & 0xffff) && [0, 1, 2, 3, 100, 134, 135, 138, 151, 152].includes(w >>> 16 & 0x3ff) && w >>> 26 < 32; const big = ok(b); if (!big && !ok(l)) return false; const g = big ? be : u32; return g(h, 4) > 0 && g(h, 4) < 0x4000000 && g(h, 16) % 12 === 0 && g(h, 24) % 4 === 0 && g(h, 28) % 4 === 0 && g(h, 12) < 0x4000000 && g(h, 24) < 0x1000000; } },
  { id: 'amiga-hunk', name: 'Amiga program', ext: ['amiga', 'o', 'library', 'device'], group: 'system', magic: [{ is: '00 00 03 F3' }, { is: '00 00 03 E7' }] },
  { id: 'wasm', name: 'WebAssembly', ext: ['wasm'], group: 'system', magic: [{ is: '00 61 73 6D' }] },
  { id: 'java-class', name: 'Java class', ext: ['class'], group: 'code', sniff: h => be(h, 0) === 0xcafebabe && be(h, 4) >= 45 && (be(h, 4) & 0xffff) < 120 && (be(h, 4) & 0xffff) >= 45 },
  { id: 'dex', name: 'Android code', ext: ['dex'], group: 'code', magic: [{ is: '64 65 78 0A 30 ?? ?? 00' }] },
  { id: 'pyc', name: 'Compiled Python', ext: ['pyc', 'pyo'], group: 'code', sniff: h => h[2] === 13 && h[3] === 10 && h.length > 20 && (m => m >= 3000 && m < 3700 && m !== 3338 || m >= 62041 && m <= 62211)(u16(h, 0)) },
  { id: 'luac', name: 'Compiled Lua', ext: ['luac', 'lua', 'out', 'luc'], group: 'code', magic: [{ is: '1B 4C 75 61' }] },
  { id: 'luajit', name: 'Compiled LuaJIT', ext: ['luac', 'ljbc', 'lua', 'raw'], group: 'code', magic: [{ is: '1B 4C 4A 01' }, { is: '1B 4C 4A 02' }] },
  { id: 'beam', name: 'Compiled Erlang or Elixir', ext: ['beam'], group: 'code', magic: [{ is: '46 4F 52 31 ?? ?? ?? ?? 42 45 41 4D' }] },
  { id: 'hermes', name: 'React Native code', ext: ['hbc', 'bundle', 'jsbundle'], group: 'code', magic: [{ is: 'C6 1F BC 03 C1 03 19 1F' }] },
  { id: 'switch-nro', name: 'Switch homebrew', ext: ['nro'], group: 'game', magic: [{ at: 16, is: "'NRO0" }] },
  { id: 'switch-nso', name: 'Switch program', ext: ['nso'], group: 'game', magic: [{ is: "'NSO0" }] },
  { id: 'xbe', name: 'Xbox program', ext: ['xbe'], group: 'game', magic: [{ is: "'XBEH" }] },
  { id: 'xex', name: 'Xbox 360 program', ext: ['xex'], group: 'game', magic: [{ is: "'XEX2" }] },
  { id: 'dol', name: 'GameCube or Wii program', ext: ['dol'], group: 'game', sniff: h => be(h, 0) === 0x100 && h.length > 256 && be(h, 0xe0) >= 0x80003000 && be(h, 0xe0) < 0x81800000 && be(h, 0x48) >= 0x80003000 && be(h, 0x48) < 0x81800000 },
  { id: '3dsx', name: '3DS homebrew', ext: ['3dsx'], group: 'game', magic: [{ is: "'3DSX" }] },
  { id: 'option-rom', name: 'Start-up program of a card', ext: ['rom', 'bin', 'vbios'], group: 'system', sniff: h => { if (h[0] !== 0x55 || h[1] !== 0xaa || !h[2] || h.length < 512) return false; const p = u16(h, 0x18); return p > 0x18 && p + 24 < h.length && String.fromCharCode(h[p], h[p + 1], h[p + 2], h[p + 3]) === 'PCIR' || h[3] === 0xe9 || h[3] === 0xeb; } },
  { id: 'uefi-firmware', name: 'PC firmware', ext: ['fd', 'fv', 'rom', 'bin', 'cap', 'bios'], group: 'system', sniff: h => { for (let p = 40; p + 4 < h.length; p += 4096) if (h[p] === 95 && h[p + 1] === 70 && h[p + 2] === 86 && h[p + 3] === 72) return true; return false; } },
] satisfies Meta[];
