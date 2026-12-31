import { inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

/** glyph() answers with the place of the rows in bits: one byte a row, two when wide. -1 when there is no such character. */
export interface Face { h: number; bits: Bytes; glyph(c: number): number; wide?(c: number): boolean }
export const unpack = (s: string) => { const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return inflate(b, 'deflate-raw'); };
export const table = (bits: Bytes, h: number, n = 256): Face => ({ h, bits, glyph: c => c < n ? c * h : -1 });

let screens: Promise<Uint8Array> | null = null;
/** The character sets of PC screens. */
export async function screen(name: 'vga' | 'vga8' | 'latin' | '866' | '850' = 'vga'): Promise<Face> {
  const all = await (screens ??= import('./data-screen.ts').then(m => unpack(m.default))), at = { vga: 0, vga8: 4096, latin: 6144, 866: 10240, 850: 14336 }[name]!;
  return name === 'vga8' ? table(all.subarray(at, at + 2048), 8) : table(all.subarray(at, at + 4096), 16);
}

const kept = new Map<string, Promise<Face>>();
export function unicode(kind: 'tall' | 'square' = 'tall'): Promise<Face> {
  let f = kept.get(kind); if (!f) kept.set(kind, f = import('./data-unicode.ts').then(async m => {
    const b = await unpack(m[kind]), v = new DataView(b.buffer, b.byteOffset, b.length), n = v.getUint32(0, true), h = kind === 'tall' ? 16 : 8, at = new Map<number, number>(), wide = new Set<number>(); let p = 4 + n * 4;
    for (let i = 0; i < n; i++) { const c = v.getUint32(4 + i * 4, true), w = c >>> 24, k = c & 0xffffff; at.set(k, p); if (w > 1) wide.add(k); p += h * w; }
    for (let i = 0; i < 256; i++) { if (h !== 16) break; const q = 0x2800 + i; if (!at.has(q)) break; }
    return { h, bits: b, glyph: c => at.get(c) ?? -1, wide: c => wide.has(c) };
  })); return f;
}

/** What the 256 characters of the PC mean. */
export const CP437 = ' ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼' + Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('') + '⌂ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
export const cp437 = (b: Bytes) => { let s = ''; for (let i = 0; i < b.length; i++) { const c = b[i]; s += c === 10 || c === 13 || c === 9 ? String.fromCharCode(c) : c === 26 ? '' : CP437[c]; } return s.replace(/\r\n?/g, '\n'); };
