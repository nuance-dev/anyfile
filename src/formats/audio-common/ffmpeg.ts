// WMA, Dolby and DTS go through FFmpeg's own decoders: three separate WebAssembly files in wasm/, LGPL, see wasm/NOTICE.
import type { Bytes } from '../../core/types.ts';
import { DTS, dolby, dtsKind } from './meta.ts';
import { Sink } from './sound.ts';

const load = async (u: URL) => u.protocol === 'file:' ? new Uint8Array(await (await import(/* @vite-ignore */ 'node:' + 'fs/promises')).readFile(u)) : new Uint8Array(await (await fetch(u)).arrayBuffer());
type Fn = (...a: (number | bigint)[]) => number;
/** The one outside thing the decoders need is more memory; the rest of the system calls answer "no". */
async function start(u: URL, grow: string) {
  const code = await load(u); let mem!: WebAssembly.Memory; const no = () => 0, a: Record<string, Fn> = Object.fromEntries('abcdefghijklmnopq'.split('').map(k => [k, no]));
  a.f = () => { throw new Error('decoder stopped'); }; a.d = () => Date.now(); a.g = (_, iov, n, put) => { const v = new DataView(mem.buffer); let t = 0; for (let i = 0; i < Number(n); i++) t += v.getUint32(Number(iov) + i * 8 + 4, true); v.setUint32(Number(put), t, true); return 0; }; a[grow] = n => { const want = Math.ceil((Number(n) >>> 0) / 65536) - mem.buffer.byteLength / 65536; try { mem.grow(Math.max(want, 64)); return 1; } catch { return 0; } };
  const { instance } = await WebAssembly.instantiate(code as BufferSource, { a }), x = instance.exports as Record<string, unknown>; mem = x.r as WebAssembly.Memory; (x.s as () => void)(); const f = x as Record<string, Fn>;
  return { f, put: (at: number, b: Bytes) => new Uint8Array(mem.buffer).set(b, at), floats: (at: number, n: number) => new Float32Array(mem.buffer, at, n).slice(), ints: (at: number, n: number) => new Int32Array(mem.buffer, at, n), shorts: (at: number, n: number) => new Int16Array(mem.buffer, at, n) };
}
const split = (x: Float32Array, ch: number) => Array.from({ length: ch }, (_, c) => { const o = new Float32Array(Math.floor(x.length / ch)); for (let i = 0; i < o.length; i++) o[i] = x[i * ch + c]; return o; });

export interface Wma { tag: number; ch: number; rate: number; bytes: number; block: number; bits: number; extra: Bytes }
export async function wma(blocks: Iterable<Bytes>, w: Wma): Promise<Sink> {
  const { f, put, floats } = await start(new URL('./wasm/wma.wasm', import.meta.url), 'k'), ex = f.u(w.extra.length + 64); put(ex, w.extra); const h = f.t(w.ch, w.rate, w.bytes * 8, w.block, w.tag, w.bits, ex, w.extra.length); if (!h) throw new Error('This kind of Windows Media sound cannot be read');
  const at = f.u(w.block + 64), sink = new Sink(w.rate), take = (p: number, n: number) => { const o = f.w(h, p, n); if (!o) return true; const len = f.x(), ch = f.y() || w.ch; sink.rate = f.z() || sink.rate; return !len || sink.push(split(floats(o, len), ch)); };
  let more = true; for (const b of blocks) { put(at, b.length > w.block ? b.subarray(0, w.block) : b); if (!(more = take(at, Math.min(b.length, w.block)))) break; } if (more) take(0, 0); f.A(h); return sink;
}

/** Dolby Digital and Plus, straight from a run of frames. */
export async function dolbyDecode(b: Bytes): Promise<{ sink: Sink; bytes: number }> {
  const { f, put, floats } = await start(new URL('./wasm/eac3.wasm', import.meta.url), 'k'), h = f.t(), at = f.v(33000), sink = new Sink(); let o = 0, bytes = 0; if (!h || !at) throw new Error('The decoder did not start');
  while (o + 8 < b.length) { const s = dolby(b, o); if (!s || s.size < 8) { o++; continue; } let e = o + s.size; for (let d; (d = dolby(b, e)) && d.plus && b[e + 2] >> 6 === 1 && e + d.size - o < 32768;) e += d.size; if (e > b.length) break; put(at, b.subarray(o, e)); const n = f.x(h, at, e - o); bytes += e - o; o = e; if (n <= 0) continue; const ch = f.A(h), p = f.z(h), rate = f.B(h); if (sink.rate && (rate !== sink.rate)) continue; sink.rate = rate; if (!sink.push(Array.from({ length: ch }, (_, c) => floats(p + c * 6144, n)))) break; }
  f.w(h); return { sink, bytes };
}

/** Cuts a DTS stream into frames; a frame keeps the HD part that follows it. */
function* dtsFrames(b: Bytes): Generator<Bytes> {
  let o = 0; while (o + 16 < b.length && dtsKind(b, o) < 0) o++; const kind = dtsKind(b, o); if (kind < 0) return;
  const s = DTS[kind], hd = (p: number) => { const big = b[p + 5] >> 5 & 1; return (big ? ((b[p + 6] & 1) << 19 | b[p + 7] << 11 | b[p + 8] << 3 | b[p + 9] >> 5) : ((b[p + 6] & 31) << 11 | b[p + 7] << 3 | b[p + 8] >> 5)) + 1; };
  while (o + 16 < b.length) {
    let e: number; if (kind === 0) { e = o + ((b[o + 5] & 3) << 12 | b[o + 6] << 4 | b[o + 7] >> 4) + 1; while (e + 10 < b.length && dtsKind(b, e) === 4) e += hd(e); } else if (kind === 4) e = o + hd(o); else { e = o + 90; while ((e = b.indexOf(s[0], e)) >= 0 && dtsKind(b, e) !== kind) e++; if (e < 0) e = b.length; }
    if (e > b.length) e = b.length; if (e - o > 90 || kind === 4) yield b.subarray(o, e); o = Math.max(e, o + 1); while (o + 16 < b.length && dtsKind(b, o) !== kind) o++;
  }
}
export async function dtsDecode(b: Bytes): Promise<{ sink: Sink; bytes: number }> {
  const { f, put, floats, ints, shorts } = await start(new URL('./wasm/dts.wasm', import.meta.url), 'm'), h = f.t(), sink = new Sink(); let bytes = 0; if (!h) throw new Error('The decoder did not start');
  for (const p of dtsFrames(b)) {
    const at = f.v(h, p.length); if (!at) break; put(at, p); bytes += p.length; if (f.w(h, 0n) < 0) continue; const n = f.B(h), ch = f.z(h), kind = f.x(h), rate = f.A(h); if (!n || !ch || ch > 32 || sink.rate && rate !== sink.rate || sink.ch && ch !== sink.ch) continue; sink.rate = rate;
    const flat = kind < 5, get = (q: number, m: number) => { const k = kind % 5; return kind === 8 || kind === 3 ? floats(q, m) : k === 1 ? Float32Array.from(shorts(q, m), v => v / 32768) : Float32Array.from(ints(q, m), v => v / 2147483648); };
    if (!sink.push(flat ? split(get(f.y(h, 0), n * ch), ch) : Array.from({ length: ch }, (_, c) => get(f.y(h, c), n)))) break;
  }
  f.E(h); return { sink, bytes };
}
