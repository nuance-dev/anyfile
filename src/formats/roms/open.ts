import { Reader } from '../../core/bytes.ts';
import type { Bytes, Open, Opened } from '../../core/types.ts';
import { Atari2600 } from './atari.ts';
import * as carts from './carts.ts';
import { Chip8, look } from './chip8.ts';
import { Gb } from './gb.ts';
import { Gba } from './gba.ts';
import { Genesis, straight } from './genesis.ts';
import { art, is, kb, ramp, show, tidy, TILE, u16, u32, watch, type Image, type Machine } from './lib.ts';
import { N64, order } from './n64.ts';
import { BOARDS, Nes } from './nes.ts';
import * as nin from './nintendo.ts';
import * as patch from './patches.ts';
import { Pce } from './pce.ts';
import { listing, pictures, Psx } from './psx.ts';
import { Sega8 } from './sega8.ts';
import { header, Snes } from './snes.ts';
import * as sony from './sony.ts';
type Facts = NonNullable<Opened['facts']>; const { latin, region } = nin;

/** Runs the game; what it left in memory, or else what lies in the file, is the second view. A game that will not start still shows its drawings. */
function play(make: () => Machine, still: () => Image | null, facts: Facts, seconds?: number): Opened {
  let screen: Image | null = null, tiles: Image | null = null; try { const m = make(); screen = watch(m, seconds); if (screen) tiles = m.art?.() ?? null; } catch { screen = null; } try { tiles ??= still(); } catch { tiles = null; }
  return screen || tiles ? show(screen, tiles, facts) : carts.shown(null, facts);
}
const GREEN = ramp(0xe0f8d0, 0x88c070, 0x346856, 0x081820), COLOUR = carts.SIXTEEN, SAND = ramp(0x181428, 0xb03a48, 0xf0a860, 0xfff4d8);

function gb(b: Bytes): Opened { if (b.length < 0x8000 || u32(b, 0x104) !== 0x6666edce) throw new Error('This is not a Game Boy game'); const c = b[0x143], t = b[0x147], ram = [0, 2, 8, 32, 128, 64][b[0x149]]; return play(() => new Gb(b), () => art(b, TILE.gb, GREEN), { Title: latin(b, 0x134, c & 128 ? 11 : 16) || undefined, Plays: c === 0xc0 ? 'Game Boy Color only' : c & 128 ? 'Game Boy and Game Boy Color' : b[0x146] === 3 ? 'Game Boy and Super Game Boy' : 'Game Boy', Saves: ram && [3, 6, 9, 13, 16, 19, 27, 30, 34, 255].includes(t) ? kb(ram * 1024) : undefined, Size: kb(b.length) }); }
function nes(b: Bytes): Opened {
  const two = (b[7] & 12) === 8, junk = !two && b.subarray(12, 16).some(x => x), board = b[6] >> 4 | (junk ? 0 : b[7] & 0xf0) | (two ? (b[8] & 15) << 8 : 0), at = 16 + (b[6] & 4 ? 512 : 0), prg = Math.min((b[4] | (two ? (b[9] & 15) << 8 : 0)) * 16384, b.length - at), n = (b[5] | (two ? b[9] >> 4 << 8 : 0)) * 8192; if (prg <= 0) throw new Error('This game is cut short'); const P = b.subarray(at, at + prg), C = b.subarray(at + prg, at + prg + n);
  return play(() => new Nes(P, C, board, b[6]), () => art(C.length ? C : P, TILE.nes, SAND), { Cartridge: BOARDS[board] ?? `Board ${board}`, Saves: b[6] & 2 ? 'On the cartridge' : undefined, Program: kb(prg), Graphics: n ? kb(n) : 'Drawn by the program' });
}
function unif(b: Bytes): Opened {
  const r = new Reader(b, true, 32), P: Bytes[] = [], C: Bytes[] = []; let name = '', board = '', by = '', flags = 0; while (r.left >= 8) { const id = r.text(4), n = r.u32(); if (n > r.left) break; const d = r.bytes(n); if (/^PRG[0-9A-F]$/.test(id)) P[parseInt(id[3], 16)] = d; else if (/^CHR[0-9A-F]$/.test(id)) C[parseInt(id[3], 16)] = d; else if (id === 'NAME') name = latin(d, 0, n); else if (id === 'MAPR') board = latin(d, 0, n); else if (id === 'DINF') by = latin(d, 0, 100); else if (id === 'MIRR') flags = d[0] === 1 ? 1 : d[0] === 4 ? 8 : 0; else if (id === 'BATR') flags |= 2; }
  const join = (a: Bytes[]) => { const o = new Uint8Array(a.reduce((s, c) => s + (c?.length ?? 0), 0)); let p = 0; for (const c of a) if (c) { o.set(c, p); p += c.length; } return o; }, prg = join(P), chr = join(C), k = board.replace(/^(NES|UNL|HVC|BTL|BMC)-/, ''), mapper = ([[/^NROM/, 0], [/^S[A-Z]ROM/, 1], [/^U[NO]ROM/, 2], [/^CNROM/, 3], [/^(T[A-Z]*ROM|MMC3)/, 4], [/^A[A-Z]ROM/, 7], [/^PNROM/, 9], [/^GNROM|^MHROM/, 66], [/^BNROM/, 34], [/^UNROM-512|^UNROM512/, 30]] as [RegExp, number][]).find(x => x[0].test(k))?.[1]; if (!prg.length) throw new Error('This game is cut short');
  return play(() => { if (mapper === undefined) throw new Error(); return new Nes(prg, chr, mapper, flags); }, () => art(chr.length ? chr : prg, TILE.nes, SAND), { Title: name || undefined, 'Copied by': by || undefined, Cartridge: board || undefined, Program: kb(prg.length), Graphics: chr.length ? kb(chr.length) : undefined });
}
function snes(b: Bytes): Opened { const d = b.length % 1024 === 512 ? b.subarray(512) : b, h = header(d); if (!h) throw new Error('This is not a Super Nintendo game'); const p = h.at, R = ['Japan', 'North America', 'Europe', 'Sweden', 'Finland', 'Denmark', 'France', 'Netherlands', 'Spain', 'Germany', 'Italy', 'China', '', 'Korea', '', 'Canada', 'Brazil', 'Australia'][d[p + 0x19]], ram = d[p + 0x18], chip = d[p + 0x16]; return play(() => new Snes(d, h.kind, d[p + 0x19]), () => art(d, TILE.snes, COLOUR), { Title: tidy(new TextDecoder('shift-jis').decode(d.subarray(p, p + 21))) || undefined, Region: R || undefined, Saves: ram && ram < 9 && (chip & 15) > 1 ? kb(1024 << ram) : undefined, Size: kb(d.length) }); }
/** Homebrew of the Master System often signs itself in full. */
function sega(b: Bytes, id: 'sms' | 'gg' | 'sg'): Opened {
  const d = b.length % 1024 === 512 ? b.subarray(512) : b; if (d.length < 1024 || d.length > 1 << 22) throw new Error('This is not a Sega game'); const at = [0x7ff0, 0x3ff0, 0x1ff0].find(p => is(d, p, 'TMR SEGA')), s = is(d, 0x7fe0, 'SDSC') ? 0x7fe0 : -1, str = (p: number) => { if (s < 0) return; const o = u16(d, p); if (!o || o === 0xffff || o >= d.length) return; const z = d.indexOf(0, o); return latin(d, o, Math.min(200, (z < 0 ? d.length : z) - o)) || undefined; }, reg = at === undefined ? 0 : d[at + 15] >> 4, two = (x: number) => (x >> 4) * 10 + (x & 15);
  if (at === undefined && s < 0 && d[0] !== 0xf3 && d[0] !== 0xc3 && d[0] !== 0x18 && d[0] !== 0x31 && d[0] !== 0xed && d[0] !== 0x3e && d[0] !== 0xdb && d[0] !== 0x21 && d[0] !== 0xaf && d[0] !== 0) throw new Error('This is not a Sega game');
  return play(() => new Sega8(d, id), () => id === 'sg' ? art(d, TILE.one, ramp(0x000000, 0xffffff)) : art(d, TILE.sms, COLOUR), { Title: str(s + 12), Maker: str(s + 10), About: str(s + 14), Year: s < 0 ? undefined : two(d[s + 9]) * 100 + two(d[s + 8]) || undefined, Region: ({ 3: 'Japan', 4: 'Worldwide', 5: 'Japan', 6: 'Worldwide', 7: 'Worldwide' } as Record<number, string>)[reg], Size: kb(d.length) });
}
function mega(b: Bytes): Opened { const d = is(b, 0x100, 'SEGA') || is(b, 0x101, 'SEGA') ? b : straight(b); if (!is(d, 0x100, 'SEGA') && !is(d, 0x101, 'SEGA')) throw new Error('This is not a Mega Drive game'); const r = latin(d, 0x1f0, 4).toUpperCase(), when = latin(d, 0x110, 16), facts: Facts = { Title: latin(d, 0x150, 48) || latin(d, 0x120, 48) || undefined, Region: [/J|1/.test(r) && 'Japan', /U|4/.test(r) && 'America', /E|8/.test(r) && 'Europe'].filter(Boolean).join(', ') || undefined, Released: /\b(19|20)\d\d\.\w{3}/.exec(when)?.[0].replace('.', ' ') ?? undefined, Code: latin(d, 0x183, 8) || undefined, Size: kb(d.length) }; return is(d, 0x100, 'SEGA 32X') ? carts.thirtyTwo(d, facts) : play(() => new Genesis(d), () => art(d, TILE.four, COLOUR), facts); }
function pce(b: Bytes): Opened { const d = b.length % 8192 === 512 ? b.subarray(512) : b; if (d.length < 8192 || d.length & 8191 || (u16(d, 0x1ffe) & 0xe000) !== 0xe000) throw new Error('This is not a PC Engine game'); return play(() => new Pce(d), () => art(d, TILE.snes, COLOUR), { Size: kb(d.length) }); }
function gba(b: Bytes): Opened { if (b.length < 192 || b[3] !== 0xea) throw new Error('This is not a Game Boy Advance game'); const code = latin(b, 0xac, 4); return play(() => new Gba(b), () => art(b, TILE.fourLow, COLOUR), { Title: latin(b, 0xa0, 12) || undefined, Code: code || undefined, Region: code.length === 4 ? region(code[3]) || undefined : undefined, Size: kb(b.length) }); }
function n64(b: Bytes): Opened { const d = order(b); if (d.length < 0x1010) throw new Error('This game is cut short'); const code = latin(d, 0x3b, 4), title = tidy(new TextDecoder('shift-jis').decode(d.subarray(0x20, 0x34))); return play(() => new N64(d), () => null, { Title: title || undefined, Code: /^\w{4}$/.test(code) ? code : undefined, Region: region(code[3] ?? '') || undefined, Size: kb(d.length) }); }
function psx(b: Bytes): Opened { let screen: Image | null = null; try { screen = watch(new Psx(b)); } catch { screen = null; } const pics = pictures(b), text = listing(b), area = /for (\w[\w ]+) area/.exec(latin(b, 0x4c, 60))?.[1], facts: Facts = { Region: area, 'Starts at': u32(b, 0x10).toString(16).toUpperCase(), Size: kb(b.length) }, view = screen ?? pics ?? text; return { view, facts, also: [...(screen && pics ? [{ name: 'Pictures', view: pics }] : []), ...(view !== text ? [{ name: 'Program', view: text }] : [])] }; }
function vcs(b: Bytes): Opened { if (![2048, 4096, 8192, 12288, 16384, 32768, 65536].includes(b.length) || (u16(b, b.length - 4) & 0x1000) === 0) throw new Error('This is not an Atari 2600 game'); return play(() => new Atari2600(b), () => null, { Size: kb(b.length) }); }
function chip(b: Bytes): Opened { const l = look(b); if (!l.good) throw new Error('This is not a CHIP-8 program'); return play(() => new Chip8(b, l.kind), () => null, { Plays: { chip8: 'CHIP-8', schip: 'Super-CHIP', xochip: 'XO-CHIP' }[l.kind], Size: kb(b.length) }); }

const READ: Record<string, (b: Bytes) => Opened | Promise<Opened>> = {
  'game-boy': gb, 'game-boy-color': gb, nes, unif, 'famicom-disk': carts.fds, snes, 'master-system': b => sega(b, 'sms'), 'game-gear': b => sega(b, 'gg'), 'sg-1000': b => sega(b, 'sg'), 'mega-drive': mega, 'sega-32x': mega, 'pc-engine': pce, 'game-boy-advance': gba, 'nintendo-64': n64, 'psx-exe': psx, 'atari-2600': vcs, 'chip-8': chip,
  'neo-geo-pocket': carts.pocket, wonderswan: carts.wonder, 'virtual-boy': carts.virtual, 'atari-5200': carts.a5200, 'atari-7800': carts.a7800, 'atari-lynx': carts.lynx, colecovision: carts.coleco, intellivision: carts.intel, vectrex: carts.vectrex, 'msx-rom': carts.msx, 'pokemon-mini': carts.mini, uzebox: carts.uzebox,
  'nintendo-ds': nin.nds, 'nintendo-3ds': nin.n3ds, cia: nin.cia, gamecube: nin.gamecube, gcz: b => nin.gamecube(nin.gcz(b)), ciso: b => nin.gamecube(nin.ciso(b)), 'wii-disc': b => nin.wii(b, b.length), wbfs: nin.wbfs, rvz: nin.rvz, 'wii-wad': nin.wad, nsp: b => nin.nsp(b, false), xci: b => nin.nsp(b, true), xiso: sony.xiso, pbp: sony.pbp, 'vita-vpk': sony.vpk, cso: sony.cso, 'playstation-sfo': sony.sfoCard,
  ips: patch.ips, bps: patch.bps, ups: patch.ups, ppf: patch.ppf, 'aps-n64': patch.aps, vcdiff: patch.vcdiff, 'retroarch-cheats': patch.cheats,
};
const open: Open = async (id, { bytes }) => { const f = READ[id]; if (!f) throw new Error('This kind of game is not known'); try { return await f(bytes); } catch (e) { throw e instanceof Error && /^(This|There) [a-z]/.test(e.message) ? e : new Error('This file is cut short or damaged'); } };
export default open;
