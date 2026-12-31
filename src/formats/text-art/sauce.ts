import type { Bytes } from '../../core/types.ts';
import { CP437 } from './glyphs.ts';

/** The label artists put at the end of a file: 128 bytes that start with SAUCE. */
export interface Sauce { title: string; author: string; group: string; date: string; data: number; file: number; w: number; h: number; ice: boolean; nine: boolean; tall: boolean; font: string; notes: string[] }
const word = (b: Bytes, a: number, n: number) => { let s = ''; for (let i = a; i < a + n; i++) s += b[i] < 32 ? ' ' : CP437[b[i]]; return s.trim(); };
export function sauce(b: Bytes): { body: Bytes; label: Sauce | null } {
  const p = b.length - 128; if (p < 0 || word(b, p, 5) !== 'SAUCE') { let e = b.length; while (e > 0 && b[e - 1] === 26) e--; return { body: b.subarray(0, e), label: null }; }
  const u = (o: number) => b[p + o] | b[p + o + 1] << 8, data = b[p + 94], flags = b[p + 105], n = b[p + 104], notes: string[] = []; let end = p; if (n && p - n * 64 - 5 >= 0 && word(b, p - n * 64 - 5, 5) === 'COMNT') { end = p - n * 64 - 5; for (let i = 0; i < n; i++) notes.push(word(b, end + 5 + i * 64, 64)); }
  if (end > 0 && b[end - 1] === 26) end--; const d = word(b, p + 82, 8); let z = p + 106; while (z < p + 128 && b[z]) z++;
  return { body: b.subarray(0, end), label: { title: word(b, p + 7, 35), author: word(b, p + 42, 20), group: word(b, p + 62, 20), date: /^(19|20)\d{6}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : '', data, file: b[p + 95], w: u(96), h: u(98), ice: data === 1 && !!(flags & 1) || data === 5 && !!(flags & 1), nine: (flags >> 1 & 3) === 2, tall: (flags >> 3 & 3) === 1, font: word(b, p + 106, z - p - 106), notes } };
}
export const facts = (l: Sauce | null, w?: number, h?: number) => ({ Title: l?.title || undefined, Artist: l?.author || undefined, Group: l?.group || undefined, Date: l?.date || undefined, Size: w && h ? `${w} × ${h} characters` : undefined });
