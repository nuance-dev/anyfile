// Animated files the browser can decode: frame by frame where it lets us, so they can be paused and scrubbed.
import type { Blobby, Bytes } from '../core/types.ts';
interface Decoded { image: CanvasImageSource & { duration: number | null; close(): void } }
interface Decoder { completed: Promise<void>; tracks: { ready: Promise<void>; selectedTrack: { frameCount: number; repetitionCount: number } | null }; decode(o: { frameIndex: number }): Promise<Decoded>; close(): void }
type Maker = new (o: { type: string; data: Bytes; preferAnimation?: boolean }) => Decoder;
const at = (b: Bytes, i: number, s: string) => { for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) return false; return true; };

export function moves({ data: b }: Blobby) {
  if (at(b, 0, 'GIF8')) return true;
  if (at(b, 8, 'WEBPVP8X')) return !!(b[20] & 2);
  if (at(b, 4, 'ftypavis')) return true;
  if (at(b, 1, 'PNG')) { const v = new DataView(b.buffer, b.byteOffset, b.length); for (let p = 8, n = 0; p + 8 < b.length && n < 200; n++) { if (at(b, p + 4, 'acTL')) return true; if (at(b, p + 4, 'IDAT')) return false; p += v.getUint32(p) + 12; } }
  return false;
}
export async function frames(b: Blobby) {
  const D = (globalThis as { ImageDecoder?: Maker }).ImageDecoder; if (!D) return null;
  try { const d = new D({ type: b.type, data: b.data, preferAnimation: true }); await d.tracks.ready; await d.completed; const track = d.tracks.selectedTrack, n = track?.frameCount ?? 0; if (n < 1) { d.close(); return null; } return { count: n, repetitions: track?.repetitionCount, at: async (i: number) => (await d.decode({ frameIndex: i })).image, close: () => d.close() }; } catch { return null; }
}
