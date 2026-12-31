import { inflate } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { Cells, paint, show } from './cells.ts';
import { unicode } from './glyphs.ts';

const C64 = [0x000000, 0xffffff, 0x9f4e44, 0x6abfc6, 0xa057a3, 0x5cab5e, 0x50459b, 0xc9d487, 0xa1683c, 0x6d5412, 0xcb7e75, 0x626262, 0x898989, 0x9ae29b, 0x887ecb, 0xadadad];
const U = (s: string) => s.split(' ').map(x => parseInt(x, 16));
// Screen codes 40..7F: the drawing characters of the C64.
const DRAW = U('2500 2660 1FB72 1FB78 1FB77 1FB76 1FB7A 1FB71 1FB74 256E 2570 256F 1FB7C 2572 2571 1FB7D 1FB7E 25CF 1FB7B 2665 1FB70 256D 2573 25CB 2663 1FB75 2666 253C 1FB8C 2502 3C0 25E5 A0 258C 2584 2594 2581 258F 2592 2595 1FB8F 25E4 1FB87 251C 2597 2514 2510 2582 250C 2534 252C 2524 258E 258D 1FB88 1FB82 1FB83 2583 1FB7F 2596 259D 2518 2598 259A');
/** One of 128 screen codes as a character, in either of the two sets. */
export function c64(c: number, small: boolean) { c &= 127; if (c === 0) return 64; if (c < 27) return c + (small ? 96 : 64); if (c < 32) return [0x5b, 0xa3, 0x5d, 0x2191, 0x2190][c - 27]; if (c < 64) return c; if (small) { if (c > 64 && c < 91) return c; if (c === 0x5e) return 0x1fb95; if (c === 0x5f) return 0x1fb98; if (c === 0x69) return 0x1fb99; if (c === 0x7a) return 0x2713; } return DRAW[c - 64]; }
const COLOUR: Record<number, number> = { 144: 0, 5: 1, 28: 2, 159: 3, 156: 4, 30: 5, 31: 6, 158: 7, 129: 8, 149: 9, 150: 10, 151: 11, 152: 12, 153: 13, 154: 14, 155: 15 };
/** A key code as a screen code, or -1 when it is a command. */
export const toScreen = (c: number) => c < 32 || c >= 128 && c < 160 ? -1 : c === 255 ? 94 : c < 64 ? c : c < 96 ? c - 64 : c < 128 ? c - 32 : c < 192 ? c - 64 : c - 128;

const swap = (s: Cells, x: number, y: number, code: number, small: boolean, f: number, b: number, rev: boolean) => s.put(x, y, c64(code, small), rev ? b : f, rev ? f : b);
const text = (s: Cells) => [{ name: 'Text', view: { kind: 'text' as const, text: s.text(c => c < 32 || c === 0xa0 ? ' ' : String.fromCodePoint(c)), lang: 'text' } }];

export async function petscii(b: Bytes): Promise<Opened> {
  const s = new Cells(40); s.front = 14; let x = 0, y = 0, f = 14, rev = false, small = false, marks = 0, moved = 0, odd = 0; const bg = 0; const reach = () => { while (x > 39) { x -= 40; y++; } while (x < 0) { x += 40; y--; } if (y < 0) y = x = 0; };
  let p = 0; if (b.length > 2 && b[0] === 1 && b[1] === 8) throw new Error('a program, not a drawing');
  for (; p < b.length && y < s.max; p++) {
    const c = b[p], q = toScreen(c); if (q >= 0) { s.row(y); swap(s, x, y, q, small, f, bg, rev); if (c >= 160 && c < 255) marks++; x++; reach(); continue; }
    if (c in COLOUR) { f = COLOUR[c]; marks++; } else if (c === 13 || c === 141) { x = 0; y++; rev = false; } else if (c === 18) { rev = true; marks++; } else if (c === 146) rev = false; else if (c === 14) small = true; else if (c === 142) small = false; else if (c === 147) { if (y > 0 && s.extent().h > 3) { moved++; } for (let i = 0; i < s.ch.length; i++) s.wipe(i); x = y = 0; } else if (c === 19) x = y = 0; else if (c === 17) y++; else if (c === 145) y = Math.max(0, y - 1); else if (c === 29) { x++; reach(); } else if (c === 157) { x--; reach(); } else if (c === 20) { x--; reach(); s.put(x, y, 32, f, bg); } else if (![0, 7, 8, 9, 10, 3, 131].includes(c)) odd++;
  }
  const e = s.extent(); if (!e.h || marks < 4 || odd > b.length * .03) throw new Error('not Commodore text'); s.used = Math.max(e.h, Math.min(25, s.ch.length)); return { view: show(paint(s, await unicode('square'), C64)), facts: { Size: `40 × ${s.used} characters` }, also: text(s) };
}

export async function atascii(b: Bytes): Promise<Opened> {
  // Atari text: no colours, inverse by the top bit, its own drawing characters below 32.
  const LOW = U('2665 251C 1FB87 2518 2524 2510 2571 2572 25E2 2597 25E3 259D 2598 1FB82 2582 2596 2663 250C 2500 253C 25CF 2584 258E 252C 2534 258C 2514 241B 2191 2193 2190 2192'), s = new Cells(40); s.front = 1; let x = 0, y = 0, ends = 0, marks = 0, raw = false, odd = 0;
  for (const v of b) {
    if (v === 155) { x = 0; y++; ends++; if (y >= s.max) break; continue; } const c = v & 127;
    if (!raw) { if (v === 27) { raw = true; continue; } if (v === 28) { y = Math.max(0, y - 1); continue; } if (v === 29) { y++; continue; } if (v === 30) { x = Math.max(0, x - 1); continue; } if (v === 31) { x = Math.min(39, x + 1); continue; } if (v === 125) { for (let i = 0; i < s.ch.length; i++) s.wipe(i); x = y = 0; continue; } if (v === 127) { x = (x >> 3) + 1 << 3; if (x > 39) { x = 0; y++; } continue; } if (v === 126) { if (x) s.put(--x, y, 32, 1, 0); continue; } if (v === 253 || v === 254 || v === 255 || v === 156 || v === 157) { odd++; continue; } }
    raw = false; if (c < 32 || v > 127) marks++; if (v === 10 || v === 13) odd++; const g = c < 32 ? LOW[c] : c === 96 ? 0x2666 : c === 123 ? 0x2660 : c === 124 ? 0x2502 : c === 125 ? 0x2196 : c === 126 ? 0x25c0 : c === 127 ? 0x25b6 : c; s.put(x, y, g, v > 127 ? 0 : 1, v > 127 ? 1 : 0); if (++x > 39) { x = 0; y++; }
  }
  const e = s.extent(); if (!e.h || !ends || marks < 4 || odd > b.length * .02) throw new Error('not Atari text'); s.used = Math.max(e.h, Math.min(24, s.ch.length)); return { view: show(paint(s, await unicode('square'), [0x0a4a84, 0x7cc0f4])), facts: { Size: `40 × ${s.used} characters` }, also: text(s) };
}

interface Petmate { framebufs: { width: number; height: number; backgroundColor: number; borderColor: number; charset: string; name?: string; framebuf: { code: number; color: number }[][] }[]; screens?: number[] }
export async function petmate(b: Bytes): Promise<Opened> {
  const m = JSON.parse(new TextDecoder().decode(b[0] === 31 ? await inflate(b, 'gzip', 1 << 28) : b)) as Petmate; if (!Array.isArray(m.framebufs) || !m.framebufs.length) throw new Error('not a Petmate file'); const face = await unicode('square');
  const all = (m.screens ?? m.framebufs.map((_, i) => i)).map(i => m.framebufs[i]).filter(Boolean).slice(0, 400), draw = (f: Petmate['framebufs'][0]) => { const w = Math.min(400, f.width), h = Math.min(400, f.height), s = new Cells(w + 4, 32, h + 4); s.back = s.front = f.borderColor & 15; s.row(h + 3); s.used = h + 4; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f.framebuf[y]?.[x] ?? { code: 32, color: 14 }; swap(s, x + 2, y + 2, c.code & 127, f.charset === 'lower', c.color & 15, f.backgroundColor & 15, c.code > 127); } return paint(s, face, C64); };
  const pics = all.map(draw), size = { Size: `${all[0].width} × ${all[0].height} characters`, Screens: all.length > 1 ? all.length : undefined }; if (pics.length === 1) return { view: show(pics[0]), facts: size };
  let x = 0; const boards = pics.map((p, i) => { const o: Page & { x: number; y: number } = { x, y: 0, w: p.w, h: p.h, image: p, name: all[i].name || `${i + 1}` }; x += p.w + 40; return o; }); return { view: { kind: 'boards', boards }, facts: size };
}
