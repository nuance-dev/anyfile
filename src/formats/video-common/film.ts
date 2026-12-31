// The page's side of engine/film.c: feeds it the file, keeps what it writes, and encodes pictures with the browser's own encoder when there is one.
import { inflate } from '../../core/bytes.ts';
import type { Bytes, Far, Reel } from '../../core/types.ts';

export interface Track { i: number; type: 'v' | 'a' | 's' | 'c' | 'd'; codec: string; tag: number; lang: string; can: number; main: number; profile: number; level: number; w: number; h: number; sar: number; turn: number; fps: number; bits: number; chroma: number; rate: number; channels: number; extra: number; seconds: number }
export interface About { format: string; seconds: number; start: number; title: string; tracks: Track[] }
export type Job = { v: Track | null; a: Track | null; keepV: boolean; keepA: boolean; kind: 'mp4' | 'webm'; w: number; h: number };
export interface Made { bytes: Uint8Array; seconds: number; whole: boolean; pictures: number; sounds: number }
interface C {
  memory: WebAssembly.Memory; _initialize(): void; alloc(n: number): number; release(p: number): void; film_open(size: number, fmt: number, opts: number, probe: number): number; film_start(v: number, vm: number, a: number, am: number, kind: number, w: number, h: number, bits: number, speed: number): number;
  film_live(v: number, t: number): number; film_step(): number; film_put(p: number, n: number, us: number, key: number): number; film_flush(): void; film_end(): number; film_reached(): number; film_pictures(): number; film_sounds(): number;
}
const COPY = 1, MAKE = 2, HAND = 3, ROOM = 1.6e9;

async function code() {
  const u = new URL('./engine/film.bin', import.meta.url); let b: Bytes;
  if (u.protocol === 'file:') b = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(u: URL): Uint8Array } } }).process.getBuiltinModule('node:fs').readFileSync(u);
  else { const r = await fetch(u); if (!r.ok) throw new Error('the film decoder is missing'); b = new Uint8Array(await r.arrayBuffer()); }
  return WebAssembly.compile(await (b[0] === 0x1f ? inflate(b, 'gzip') : b) as BufferSource);
}
let compiled: Promise<WebAssembly.Module> | undefined;

export class Film {
  private c!: C; private out = new Uint8Array(1 << 20); private end = 0; /** Written and already handed out. */ private gone = 0; private until = Infinity; private hand: ((f: VideoFrame) => void) | null = null; private readonly b: Far;
  about!: About;
  private constructor(b: Far) { this.b = b; }
  /** Null when no reader knows the bytes. format and options are for films that do not describe themselves. */
  static async open(b: Far, format = '', options = '', probe = 8e6): Promise<Film | null> {
    const f = new Film(b), mod = await (compiled ??= code().catch(e => { compiled = undefined; throw e; })), clock = () => performance.now(), wasi: Record<string, (...a: number[]) => number> = {};
    for (const i of WebAssembly.Module.imports(mod)) if (i.module !== 'env') wasi[i.name] = i.name === 'clock_time_get' ? (_, __, p) => { new DataView(f.c.memory.buffer).setBigUint64(p, BigInt(Math.round(clock() * 1e6)), true); return 0; } : i.name === 'environ_sizes_get' ? (n, s) => { const v = new DataView(f.c.memory.buffer); v.setUint32(n, 0, true); v.setUint32(s, 0, true); return 0; } : i.name === 'proc_exit' ? () => { throw new Error('the film stopped the decoder'); } : () => i.name.startsWith('environ') ? 0 : 8;
    const env = {
      io_read: (at: number, to: number, n: number) => { if (clock() > f.until) throw new Error('this film takes too long to read'); const s = b.get(at, n); new Uint8Array(f.c.memory.buffer, to, s.length).set(s); return s.length; },
      io_write: (at: number, from: number, n: number) => { at -= f.gone; const e = at + n; if (e > ROOM) throw new Error('this film is too large'); if (e > f.out.length) { const g = new Uint8Array(Math.max(e, Math.min(f.out.length * 2, ROOM))); g.set(f.out.subarray(0, f.end)); f.out = g; } f.out.set(new Uint8Array(f.c.memory.buffer, from, n), at); f.end = Math.max(f.end, e); },
      io_frame: (y: number, u: number, v: number, sy: number, suv: number, w: number, h: number, us: number) => { const m = new Uint8Array(f.c.memory.buffer), cw = w + 1 >> 1, ch = h + 1 >> 1, d = new Uint8Array(w * h + 2 * cw * ch); let o = 0; for (let r = 0; r < h; r++, o += w) d.set(m.subarray(y + r * sy, y + r * sy + w), o); for (const p of [u, v]) for (let r = 0; r < ch; r++, o += cw) d.set(m.subarray(p + r * suv, p + r * suv + cw), o); f.hand?.(new VideoFrame(d, { format: 'I420', codedWidth: w, codedHeight: h, timestamp: Math.round(us) })); },
    };
    f.c = (await WebAssembly.instantiate(mod, { env, wasi_snapshot_preview1: wasi })).exports as unknown as C; f.c._initialize(); f.until = clock() + 15000;
    const s = f.str(format), o = f.str(options), p = f.c.film_open(b.size, s, o, probe); f.c.release(s); f.c.release(o); if (!p) return null; const m = new Uint8Array(f.c.memory.buffer), z = m.indexOf(0, p); f.about = JSON.parse(new TextDecoder().decode(m.slice(p, z))); return f;
  }
  private str(s: string) { const b = new TextEncoder().encode(s), p = this.c.alloc(b.length + 1), m = new Uint8Array(this.c.memory.buffer); m.set(b, p); m[p + b.length] = 0; return p; }

  /** Copies the pictures piece by piece from a moment on, for a film that is watched meanwhile. Sound that cannot be copied is made anew. */
  live(j: Job, from: number): () => Reel {
    const c = this.c, kind = this.str(j.kind), v = j.v!, end = () => { const data = this.out.slice(0, this.end); this.end = 0; this.gone += data.length; return data; }; this.until = Infinity; this.end = 0; this.gone = 0;
    if (c.film_live(v.i, from) < 0 && from > 0) throw new Error('this film has no way to jump'); const r = c.film_start(v.i, COPY, j.a?.i ?? -1, j.keepA ? COPY : MAKE, kind, j.w, j.h, 0, 9); if (r) throw new Error(`the film cannot be streamed (${r})`); let over = false;
    return () => { const t = performance.now(); while (!over && this.end < 3e6 && !(this.end && performance.now() - t > 250)) { const s = c.film_step(); if (s < 0) throw new Error('copy'); if (!s) { over = true; c.film_flush(); c.film_end(); } } return { data: end(), to: c.film_reached(), end: over }; };
  }
  /** Writes a new file. Stops by itself when patience (ms) is over and says how far it came. */
  async make(j: Job, patience: number): Promise<Made> {
    const c = this.c, t0 = performance.now(), fps = Math.min(j.v?.fps || 25, 60), bits = Math.round(Math.min(12e6, Math.max(4e5, j.w * j.h * fps * .13))), native = j.v && !j.keepV ? await quick(j.w, j.h, bits, fps) : null, kind = this.str(j.kind); this.until = t0 + patience + 8000;
    const wait: { b: Uint8Array; us: number; key: boolean }[] = []; let bad: Error | null = null, n = 0, enc: VideoEncoder | null = null, more = true, whole = false;
    if (native) { enc = new VideoEncoder({ error: e => { bad = e as unknown as Error; }, output: k => { const b = new Uint8Array(k.byteLength); k.copyTo(b); wait.push({ b, us: k.timestamp, key: k.type === 'key' }); } }); enc.configure(native); this.hand = f => { if (enc!.state === 'configured') enc!.encode(f, { keyFrame: n++ % 48 === 0 }); f.close(); }; }
    const put = () => { for (const k of wait) { const p = c.alloc(k.b.length); new Uint8Array(c.memory.buffer).set(k.b, p); const r = c.film_put(p, k.b.length, k.us, +k.key); c.release(p); if (r < 0) throw new Error('the pictures do not fit together'); } wait.length = 0; };
    try {
      const r = c.film_start(j.v?.i ?? -1, j.keepV ? COPY : enc ? HAND : MAKE, j.a?.i ?? -1, j.keepA ? COPY : MAKE, kind, j.w, j.h, bits, j.w * j.h > 500000 ? 14 : 9); if (r) throw new Error(r === -3 ? 'the pictures use a codec nobody here can read' : r === -5 ? 'sound' : `the film cannot be rewritten (${r})`);
      while (more) {
        for (let i = 0; i < 64 && more; i++) { const s = c.film_step(); if (s < 0) throw new Error('copy'); more = s > 0; if (!more) whole = true; if (enc && enc.encodeQueueSize > 12) break; if (!(i & 7) && performance.now() - t0 > patience) more = false; }
        if (enc) { if (bad) throw bad; while (enc.encodeQueueSize > 12 && !bad) await new Promise(r => setTimeout(r, 1)); put(); if (more) await new Promise<void>(r => { const m = new MessageChannel(); m.port1.onmessage = () => { m.port1.close(); r(); }; m.port2.postMessage(0); }); }
      }
      c.film_flush(); if (enc) { await enc.flush(); put(); if (bad) throw bad; }
      const e = c.film_end(); if (e < 0) throw new Error('copy'); return { bytes: this.out.slice(0, this.end), seconds: c.film_reached(), whole, pictures: c.film_pictures(), sounds: c.film_sounds() };
    } finally { this.hand = null; if (enc && enc.state !== 'closed') enc.close(); this.out = new Uint8Array(0); }
  }
}
async function quick(width: number, height: number, bitrate: number, framerate: number): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null; const c: VideoEncoderConfig = { codec: 'vp8', width, height, bitrate, framerate, latencyMode: 'realtime' }; try { return (await VideoEncoder.isConfigSupported(c)).supported ? c : null; } catch { return null; }
}
