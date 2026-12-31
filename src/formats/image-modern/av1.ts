// AVIF that moves. 8 bit goes through dav1d (from ogv.js); deeper ones need the browser's own decoder.
import { boxes, get, items, read, kids, tracks, type Track } from './boxes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { coded, show, type Space } from './colour.ts';
import { cap, dims, exif, film, fn, load, once, room, type Pic } from './kit.ts';

interface Plane { bytes: Uint8Array; stride: number }
interface Frame { format: { width: number; height: number; chromaWidth: number; chromaHeight: number; cropWidth: number; cropHeight: number }; y: Plane; u: Plane; v: Plane }
interface Dec { init(f: () => void): void; processFrame(b: ArrayBuffer, f: (ok: number) => void): void; frameBuffer: Frame | null; close(): void }
const code = once(() => load(new URL('../../../node_modules/ogv/dist/ogv-decoder-video-av1-simd-wasm.wasm', import.meta.url)));
async function decoder() { const m = await fn<(o: object) => Promise<Dec>>(await import('ogv/dist/ogv-decoder-video-av1-simd-wasm.js'))({ wasmBinary: await code(), videoFormat: {}, print() {}, printErr() {} }); await new Promise<void>(r => m.init(r)); return m; }

/** Luma and chroma to RGB. Matrix 0 means the planes are green, blue, red. */
export function rgb(f: Frame, full: boolean, matrix: number): Pic {
  const w = f.format.cropWidth, h = f.format.cropHeight, sx = f.format.chromaWidth * 2 <= f.format.width + 1 ? 1 : 0, sy = f.format.chromaHeight * 2 <= f.format.height + 1 ? 1 : 0, o = new Uint8ClampedArray(w * h * 4); room(w, h);
  const [kr, kb] = matrix === 1 ? [.2126, .0722] : matrix === 9 ? [.2627, .0593] : [.299, .114], kg = 1 - kr - kb, a = full ? 1 : 255 / 219, z = full ? 0 : 16, c = full ? 1 : 255 / 224;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const Y = f.y.bytes[y * f.y.stride + x], j = (y >> sy) * f.u.stride + (x >> sx), U = f.u.bytes[j], V = f.v.bytes[(y >> sy) * f.v.stride + (x >> sx)], k = (y * w + x) * 4; if (matrix === 0) { o[k] = V; o[k + 1] = Y; o[k + 2] = U; } else { const l = (Y - z) * a, u = (U - 128) * c, v = (V - 128) * c; o[k] = l + 2 * (1 - kr) * v; o[k + 1] = l - (2 * kb * (1 - kb) * u + 2 * kr * (1 - kr) * v) / kg; o[k + 2] = l + 2 * (1 - kb) * u; } o[k + 3] = 255; }
  return { w, h, rgba: o };
}
const colr = (t: Track) => { const c = get(kids(t.entry, 78), 'colr'); if (!c) return null; const r = read(c); if (r.str(4) !== 'nclx') return null; return { p: r.u16(), t: r.u16(), m: r.u16(), full: r.u8() > 127 }; };

/** When neither decoder takes it, the picture element still plays it; only stepping through frames is lost. */
export async function avis(b: Bytes): Promise<Opened> {
  const t = tracks(b).find(t => !t.aux && t.codec === 'av01' && t.frames.length > 0); if (!t) throw new Error('no moving pictures inside'); room(t.w, t.h);
  try { return await frames(b); } catch (e) { if (t.frames.some(f => !f.data.length)) throw e; return { view: { kind: 'image', w: t.w, h: t.h, blob: { type: 'image/avif', data: b } }, facts: { Dimensions: dims(t.w, t.h), Frames: t.frames.length, ...exif(items(b)?.exif()) } }; }
}
async function frames(b: Bytes): Promise<Opened> {
  const all = tracks(b), t = all.find(t => !t.aux && t.codec === 'av01' && t.frames.length > 0); if (!t) throw new Error('no moving pictures inside'); const a = all.find(x => x.aux && x.codec === 'av01' && x.frames.length === t.frames.length), av1C = get(kids(t.entry, 78), 'av1C'), deep = !!av1C && !!(b[av1C.at + 2] & 80), nclx = colr(t), it = items(b);
  room(t.w, t.h); const n = Math.min(t.frames.length, cap(t.w, t.h)), facts = exif(it?.exif()), out: { rgba: Pic['rgba']; ms: number }[] = []; let w = 0, h = 0;
  // Clear parts come as a second film in grey, which this dav1d build cannot take, so the browser reads that one.
  const aC = a && get(kids(a.entry, 78), 'av1C'), clear = aC ? await native(a!, n, aC.b.subarray(aC.at, aC.end)).catch(() => null) : null, mask = (rgba: Pic['rgba'], i: number) => { const m = clear?.frames[i]?.rgba; if (m && m.length === rgba.length) for (let k = 0; k < m.length; k += 4) rgba[k + 3] = m[k]; return rgba; };
  if (deep) { const f = await native(t, n, av1C!.b.subarray(av1C!.at, av1C!.end)); return film(f.w, f.h, f.frames.map((x, i) => ({ rgba: mask(x.rgba, i), ms: x.ms })), facts); }
  const sp: Space | null = nclx ? coded(nclx.p, nclx.t) : null, D = await decoder(), step = (d: Dec, x: Bytes) => new Promise<Frame | null>(r => d.processFrame(x.slice().buffer as ArrayBuffer, ok => r(ok ? d.frameBuffer : null)));
  for (let i = 0; i < n; i++) {
    const f = await step(D, t.frames[i].data); if (!f) { if (out.length) break; throw new Error('the first frame is damaged'); } const p = rgb(f, nclx?.full ?? false, nclx?.m ?? 6); if (!w) { w = p.w; h = p.h; } if (p.w !== w || p.h !== h) break;
    out.push({ rgba: mask(show(new Uint8Array(p.rgba.buffer), 255, sp), i), ms: t.frames[i].ms });
  }
  return film(w, h, out, facts);
}
async function native(t: Track, n: number, conf: Bytes) {
  if (typeof VideoDecoder === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('this animation needs a newer system'); const prof = conf[1] >> 5, level = conf[1] & 31, tier = conf[2] & 128 ? 'H' : 'M', bits = conf[2] & 64 ? conf[2] & 32 ? '12' : '10' : '08', out: { rgba: Pic['rgba']; ms: number }[] = []; let w = 0, h = 0, bad: unknown, g: OffscreenCanvasRenderingContext2D | null = null;
  const d = new VideoDecoder({ error: e => { bad = e; }, output: f => { if (!g) { w = f.displayWidth; h = f.displayHeight; g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); } g!.drawImage(f, 0, 0); f.close(); out.push({ rgba: g!.getImageData(0, 0, w, h).data, ms: t.frames[out.length]?.ms ?? 100 }); } });
  d.configure({ codec: `av01.${prof}.${String(level).padStart(2, '0')}${tier}.${bits}`, codedWidth: t.w, codedHeight: t.h }); let ts = 0; for (let i = 0; i < n; i++) { d.decode(new EncodedVideoChunk({ type: i ? 'delta' : 'key', timestamp: ts, data: t.frames[i].data as BufferSource })); ts += t.frames[i].ms * 1000; } await d.flush().catch(e => { bad = e; }); if (!out.length) throw bad ?? new Error('no frames'); d.close(); return { w, h, frames: out };
}
export const moving = (b: Bytes) => !!get(boxes(b), 'moov');
