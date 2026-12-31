// JPEG-LS through CharLS.
import type { Bytes, Opened } from '../../core/types.ts';
import { lift, show, spread } from './colour.ts';
import { fn, image, load, once, room } from './kit.ts';

interface Dec { getEncodedBuffer(n: number): Uint8Array; getDecodedBuffer(): Uint8Array; decode(): void; getFrameInfo(): { width: number; height: number; bitsPerSample: number; componentCount: number }; getInterleaveMode(): number; delete(): void }
const lib = once(async () => fn<(o: object) => Promise<{ JpegLSDecoder: new () => Dec }>>(await import('@cornerstonejs/codec-charls/decodewasmjs'))({ wasmBinary: await load(new URL('../../../node_modules/@cornerstonejs/codec-charls/dist/charlswasm_decode.wasm', import.meta.url)), print() {}, printErr() {} }));

export async function jls(b: Bytes): Promise<Opened> {
  for (let p = 2; p + 9 < b.length && b[p] === 255;) { if (b[p + 1] === 0xf7) { room(b[p + 7] << 8 | b[p + 8], b[p + 5] << 8 | b[p + 6]); break; } p += 2 + (b[p + 2] << 8 | b[p + 3]); }
  const m = await lib(), d = new m.JpegLSDecoder(); try {
    d.getEncodedBuffer(b.length).set(b); try { d.decode(); } catch { throw new Error('the picture is damaged'); } const { width: w, height: h, bitsPerSample: bits, componentCount: c } = d.getFrameInfo(), n = w * h; room(w, h); const raw = d.getDecodedBuffer().slice(), s = bits > 8 ? new Uint16Array(raw.buffer, 0, n * c) : raw, flat = c > 1 && d.getInterleaveMode() === 0; if (s.length < n * c) throw new Error('short file'); let px = s;
    if (flat) { px = bits > 8 ? new Uint16Array(n * c) : new Uint8Array(n * c); for (let k = 0; k < c; k++) for (let i = 0; i < n; i++) px[i * c + k] = s[k * n + i]; } const max = 2 ** bits - 1, lifted = c === 1 && lift(px, max); return image({ w, h, rgba: show(spread(px, Math.min(c, 4), n, max), max, null) }, { ...(bits > 8 ? { 'Colour depth': `${bits} bit` } : {}), Brightness: lifted ? 'raised to be visible' : undefined });
  } finally { d.delete(); }
}
