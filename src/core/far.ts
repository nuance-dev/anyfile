// A file too big to hold is read in pieces, where it lies. Readers ask for a place and get what is there at once, as they would from bytes in memory.
import type { Bytes, Far } from './types.ts';

/** From here on a file is left on the disk when its reader can work that way. */
export const FAR = 2 ** 29, HEAD = 2 ** 20;
/** Bytes that are already here, dressed the same. */
export const near = (b: Bytes): Far => ({ size: b.length, get: (at, n) => b.subarray(Math.max(0, at), Math.max(0, at + n)) });
export const source = (i: { bytes: Bytes; far?: Far }): Far => i.far ?? near(i.bytes);

const STEP = 2 ** 20, KEEP = 48;
/** Small reads come out of whole blocks, the last few dozen of which are kept. Large ones go straight to the disk. */
export function far(size: number, pull: (at: number, n: number) => Bytes, direct = false): Far {
  const kept = new Map<number, Bytes>();
  const block = (i: number) => { let b = kept.get(i); if (b) kept.delete(i); else { b = pull(i * STEP, Math.min(STEP, size - i * STEP)); if (kept.size >= KEEP) kept.delete(kept.keys().next().value!); } kept.set(i, b); return b; };
  return { size, direct, get(at, n) {
    if (at < 0 || !(n > 0) || at >= size) return new Uint8Array(); n = Math.min(n, size - at); if (n > 2 ** 31 - 1) throw new Error('This part is too big to read at once.');
    if (n > STEP * 4) return pull(at, n); const i = Math.floor(at / STEP), o = at - i * STEP; if (o + n <= STEP) return block(i).subarray(o, o + n);
    const out = new Uint8Array(n); for (let k = 0, j = i, p = o; k < n; j++, p = 0) { const b = block(j).subarray(p, p + n - k); if (!b.length) throw new Error('This file changed while it was open.'); out.set(b, k); k += b.length; } return out;
  } };
}
/** The part of a file that a table or a text shows when it cannot show all of it, cut at the end of a line. */
export function lines(f: Far, most: number): { bytes: Bytes; all: boolean } { if (f.size <= most) return { bytes: f.get(0, f.size), all: true }; const b = f.get(0, most), e = b.lastIndexOf(10); return { bytes: e > most / 2 ? b.subarray(0, e + 1) : b, all: false }; }
