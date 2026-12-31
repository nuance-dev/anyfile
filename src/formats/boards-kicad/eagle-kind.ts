import type { Bytes } from '../../core/types.ts';
/** What a file of this kind holds, or nothing if it is something else. */
export function old(h: Bytes): 'board' | 'schematic' | 'library' | null {
  if (h[0] !== 0x10 || h[1] & 0x7f || h[8] < 3 || h[8] > 5 || h[24] !== 0x11 && h[24] !== 0x12) return null;
  const at = 24 * (1 + (h[2] | h[3] << 8)); return at + 24 > h.length ? null : ({ 0x1b: 'board', 0x14: 'schematic', 0x15: 'library' } as const)[h[at] as 0x1b] ?? null;
}
