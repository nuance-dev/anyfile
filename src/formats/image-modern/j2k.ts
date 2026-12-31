// JPEG 2000 and High-Throughput JPEG 2000: OpenJPEG for the first, OpenJPH for the second, and the boxes around them.
import { ascii, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { body, boxes, get, kids, read, tracks } from './boxes.ts';
import { icc, lift, show, spread, type Space } from './colour.ts';
import { cap, dims, film, fn, load, once, room, type Pic } from './kit.ts';

interface Info { width: number; height: number; bitsPerSample: number; componentCount: number; isSigned: boolean }
interface Dec { getEncodedBuffer(n: number): Uint8Array; getDecodedBuffer(): Uint8Array; decode(): void; getFrameInfo(): Info; getColorSpace?(): number; getIsUsingColorTransform?(): boolean; delete(): void }
const jpeg = once(async () => (await fn<(o: object) => Promise<{ J2KDecoder: new () => Dec }>>(await import('@cornerstonejs/codec-openjpeg/decodewasmjs'))({ wasmBinary: await load(new URL('../../../node_modules/@cornerstonejs/codec-openjpeg/dist/openjpegwasm_decode.wasm', import.meta.url)), print() {}, printErr() {} })).J2KDecoder);
const jph = once(async () => (await fn<(o: object) => Promise<{ HTJ2KDecoder: new () => Dec }>>(await import('@cornerstonejs/codec-openjph/wasmjs'))({ wasmBinary: await load(new URL('../../../node_modules/@cornerstonejs/codec-openjph/dist/openjphjs.wasm', import.meta.url)), print() {}, printErr() {} })).HTJ2KDecoder);

/** The first build only takes one or three channels. This one, from pdf.js, takes any number, at 8 bits. */
const any = once(async () => {
  const code = await load(new URL('../../../node_modules/pdfjs-dist/wasm/openjpeg.wasm', import.meta.url)); let x: { i: WebAssembly.Memory; j(): void; k(n: number): number; l(p: number): void; m(...a: number[]): number }, out: Uint8Array = new Uint8Array(); const mem = () => new Uint8Array(x.i.buffer);
  const a = { a() {}, b: (_f: number, iov: number, n: number, put: number) => { const v = new DataView(x.i.buffer); let t = 0; for (let i = 0; i < n; i++) t += v.getUint32(iov + i * 8 + 4, true); v.setUint32(put, t, true); return 0; }, c: (want: number) => { try { x.i.grow(Math.max(1, Math.ceil(((want >>> 0) - x.i.buffer.byteLength) / 65536))); return 1; } catch { return 0; } }, d: () => 70, e() {}, f: (p: number, n: number) => { out = mem().slice(p, p + n); }, g: (...v: number[]) => { copy(v); }, h: (n: number) => { out = new Uint8Array(n); } };
  const copy = ([p, k, step, n]: number[]) => { const h = new Int32Array(x.i.buffer, p, n); for (let i = 0; i < n; i++, k += step) out[k] = Math.max(0, Math.min(255, h[i])); };
  x = (await WebAssembly.instantiate(code as BufferSource, { a })).instance.exports as unknown as typeof x; x.j(); return (b: Bytes) => { const p = x.k(b.length); if (!p) throw new Error('too large'); try { mem().set(b, p); out = new Uint8Array(); if (x.m(p, b.length, 0, 0, 0, 0, 0)) throw new Error('damaged'); return out; } finally { x.l(p); } };
});

/** What the codestream header says. ht: the fast block coder of part 15. */
export function siz(b: Bytes) { const r = new Reader(b, false, 4), len = r.u16(), cap = r.u16(), x1 = r.u32(), y1 = r.u32(), x0 = r.u32(), y0 = r.u32(); r.skip(16); const n = r.u16(), parts = Array.from({ length: Math.min(n, 64) }, () => { const s = r.u8(); return { bits: (s & 127) + 1, signed: s > 127, dx: r.u8(), dy: r.u8() }; }); if (len < 41 || !n) throw new Error('damaged'); room(x1 - x0, y1 - y0); return { w: x1 - x0, h: y1 - y0, n, parts, ht: !!(cap & 0x4000) }; }

async function code(whole: Bytes, stream: Bytes, again = whole !== stream): Promise<{ i: Info; d: Uint8Array; cs: number }> {
  const s = siz(stream); if (!s.ht && s.n !== 1 && s.n !== 3) { const d = (await any())(whole), n = Math.floor(d.length / (s.w * s.h)); if (!n) throw new Error('damaged'); return { i: { width: s.w, height: s.h, bitsPerSample: 8, componentCount: n, isSigned: false }, d, cs: 0 }; }
  const D = await (s.ht ? jph() : jpeg()), d = new D(), src = s.ht ? stream : whole;
  try { d.getEncodedBuffer(src.length).set(src); d.decode(); const i = d.getFrameInfo(), o = d.getDecodedBuffer().slice(); if (!i.width || o.length < i.width * i.height * i.componentCount) throw new Error('damaged'); return { i: { ...i }, d: o, cs: d.getColorSpace?.() ?? 0 }; } catch (e) { if (again) return code(stream, stream, false); throw new Error(`the picture is damaged${typeof e === 'object' && (e as Error).message ? `: ${(e as Error).message}` : ''}`); } finally { d.delete(); }
}
interface Head { space: Space | null; ycc: boolean; grey: boolean; alpha: number; cmyk: boolean; xyz: boolean; stream: Bytes; pal?: { n: number; cols: number; v: Uint8Array } }
function head(b: Bytes): Head {
  const o: Head = { space: null, ycc: false, grey: false, alpha: -1, cmyk: false, xyz: false, stream: b }; if (b[0] === 0xff) return o; const top = boxes(b), jp2h = get(top, 'jp2h') ?? (get(top, 'jpch') && get(top, 'jplh')), c = get(top, 'jp2c'); if (!c) throw new Error('no picture inside'); o.stream = body(c); let done = false;
  const look = (list: ReturnType<typeof boxes>) => { for (const x of list) { const r = read(x); if (x.type === 'cgrp') look(kids(x)); if (x.type === 'colr' && !done) { const way = r.u8(); r.skip(2); if (way === 1) { const e = r.u32(); done = true; o.ycc = e === 18; o.grey = e === 17; o.cmyk = e === 12; } else if (way === 2 || way === 3) { o.space = icc(r.bytes(r.left)); done = true; } } if (x.type === 'cdef') { let n = r.u16(); while (n--) { const ch = r.u16(), type = r.u16(); r.skip(2); if (type === 1 || type === 2) o.alpha = ch; } } } }; if (jp2h) look(kids(jp2h)); return o;
}
export async function pixels(b: Bytes): Promise<Pic & { bits: number; space: Space | null; lifted: boolean }> {
  const h = head(b), { i, d } = await code(b, h.stream), n = i.width * i.height, max = 2 ** i.bitsPerSample - 1, wide = i.bitsPerSample > 8; let ch = i.componentCount; const src = wide ? new Uint16Array(d.buffer, d.byteOffset, n * ch) : d.subarray(0, n * ch), s = src.constructor === Uint16Array ? new Uint16Array(n * Math.min(4, ch)) : new Uint8Array(n * Math.min(4, ch)), k = Math.min(4, ch);
  if (i.isSigned) { const half = (max + 1) / 2; const t = wide ? new Int16Array(src.buffer, src.byteOffset, src.length) : new Int8Array(src.buffer, src.byteOffset, src.length); for (let p = 0, q = 0; p < n * ch; p += ch) for (let c = 0; c < k; c++) s[q++] = t[p + c] + half; } else if (k === ch) s.set(src); else for (let p = 0, q = 0; p < n * ch; p += ch) for (let c = 0; c < k; c++) s[q++] = src[p + c]; ch = k; const lifted = ch === 1 && lift(s, max);
  const px = spread(s, ch, n, max); if (ch === 4 && (h.cmyk || h.alpha < 0)) for (let p = 0; p < px.length; p += 4) { if (h.cmyk) { const v = 1 - px[p + 3] / max; for (let c = 0; c < 3; c++) px[p + c] = (max - px[p + c]) * v; } px[p + 3] = max; }
  return { w: i.width, h: i.height, rgba: show(px, max, h.space), bits: i.bitsPerSample, space: h.space, lifted };
}
export async function j2k(b: Bytes): Promise<Opened> { const p = await pixels(b); return { view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba }, facts: { Dimensions: dims(p.w, p.h), Colour: p.space?.name, ...(p.bits > 8 ? { 'Colour depth': `${p.bits} bit` } : {}), Brightness: p.lifted ? 'raised to be visible' : undefined } }; }

/** Motion JPEG 2000: every frame is a whole picture. */
export async function mj2(b: Bytes): Promise<Opened> {
  const t = tracks(b).find(t => /^(mjp2|MJP2)$/.test(t.codec) && t.frames.length); if (!t) throw new Error('no moving picture inside'); const frames: { rgba: Pic['rgba']; ms: number }[] = []; let w = 0, h = 0; const most = Math.min(t.frames.length, 1500);
  for (const f of t.frames.slice(0, most)) { const c = get(boxes(f.data), 'jp2c'), p = await pixels(c ? body(c) : f.data); if (!w) { w = p.w; h = p.h; } if (p.w !== w || p.h !== h || frames.length >= cap(w, h)) break; frames.push({ rgba: p.rgba, ms: f.ms }); } return film(w, h, frames, frames.length < t.frames.length ? { Shown: `the first ${frames.length} frames` } : {});
}
export const brand = (h: Bytes) => ascii(h, 0, 12) === '\0\0\0\x0cjP  \r\n\x87\n' ? ascii(h, 20, 4) : '';
