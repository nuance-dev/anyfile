// Old film, new wrapping: the pictures and sound are encoded again by the browser so that they play together, at any length.
import { concat } from '../../core/bytes.ts';
import type { Picture, Sound } from './engine.ts';

interface Chunk { byteLength: number; timestamp: number; type: 'key' | 'delta'; copyTo(b: Uint8Array): void }
interface Coder { configure(c: object): void; encode(f: unknown, o?: { keyFrame?: boolean }): void; flush(): Promise<void>; close(): void; encodeQueueSize: number; state: string; addEventListener(n: string, f: () => void, o?: object): void }
type Meta = { decoderConfig?: { description?: BufferSource; colorSpace?: { matrix?: string; fullRange?: boolean } } } | undefined;
type Maker = { new (o: { output(c: Chunk, m: Meta): void; error(e: Error): void }): Coder; isConfigSupported(c: object): Promise<{ supported?: boolean }> };
const G = globalThis as unknown as { VideoEncoder?: Maker; AudioEncoder?: Maker; VideoFrame?: new (b: Uint8Array, o: object) => { close(): void }; AudioData?: new (o: object) => { close(): void } };
const sound48 = (n: number) => ({ codec: 'opus', sampleRate: 48000, numberOfChannels: n, bitrate: n > 1 ? 160000 : 96000 });

/** Can this browser do it, sound included? */
export const able = async () => { try { return !!(G.VideoEncoder && G.AudioEncoder && G.VideoFrame && G.AudioData) && !!(await G.VideoEncoder.isConfigSupported({ codec: 'vp8', width: 640, height: 480 })).supported && !!(await G.AudioEncoder.isConfigSupported(sound48(2))).supported; } catch { return false; } };

/** Any rate to 48000: a short windowed sinc, so old 11 kHz sound does not gain a hiss. */
function to48(a: Float32Array, rate: number) {
  if (rate === 48000) return a; const step = rate / 48000, cut = Math.min(1, 1 / step), T = 8, P = 256, taps = new Float32Array((P + 1) * T * 2);
  for (let p = 0; p <= P; p++) { let sum = 0; for (let k = 0; k < T * 2; k++) { const x = k - T + 1 - p / P, w = Math.abs(x) >= T ? 0 : .5 + .5 * Math.cos(Math.PI * x / T), v = (x ? Math.sin(Math.PI * x * cut) / (Math.PI * x) : cut) * w; taps[p * T * 2 + k] = v; sum += v; } for (let k = 0; k < T * 2; k++) taps[p * T * 2 + k] /= sum; }
  const n = Math.floor(a.length / step), o = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * step, q = Math.floor(x), t = Math.round((x - q) * P) * T * 2; let s = 0; for (let k = 0; k < T * 2; k++) { const j = q + k - T + 1; if (j >= 0 && j < a.length) s += a[j] * taps[t + k]; } o[i] = s; } return o;
}

/* Matroska: an id, a length, a body */
type Part = Uint8Array | number[]; const u8 = (p: Part) => p instanceof Uint8Array ? p : Uint8Array.from(p);
const id = (n: number) => { const o: number[] = []; for (let v = n; v; v = Math.floor(v / 256)) o.unshift(v % 256); return o; };
// Short lengths take one byte: Safari refuses the head otherwise.
const el = (n: number, ...body: Part[]) => { const b = concat(body.map(u8)); if (b.length < 127) return concat([u8(id(n)), [0x80 | b.length], b].map(u8)); const l = new Uint8Array(8); new DataView(l.buffer).setBigUint64(0, BigInt(b.length)); l[0] = 1; return concat([u8(id(n)), l, b]); };
const uint = (n: number, v: number) => el(n, v ? id(Math.round(v)) : [0]), text = (n: number, s: string) => el(n, new TextEncoder().encode(s)), f64 = (n: number, v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return el(n, b); };

export class Webm {
  private v: Coder; private out: { ms: number; key: boolean; data: Uint8Array; track: number }[] = []; private bad: Error | null = null; private keyAt = -1e9; private w: number; private h: number; private k: number; private aspect: number; private space: { matrix?: string; fullRange?: boolean } = {}; private buf: Uint8Array; private each: number;
  constructor(w: number, h: number, aspect: number, crisp: boolean, fps: number) {
    this.k = crisp && Math.max(w, h) <= 400 ? 2 : 1; this.w = w * this.k + (w * this.k & 1); this.h = h * this.k + (h * this.k & 1); this.aspect = aspect; this.each = 1e9 / (fps > 0 ? fps : 25); this.buf = new Uint8Array(this.w * this.h * 4);   // small drawn films are doubled first, which keeps their pixels and colours crisp
    this.v = new G.VideoEncoder!({ output: (c, m) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); this.space = m?.decoderConfig?.colorSpace ?? this.space; this.out.push({ ms: c.timestamp / 1000, key: c.type === 'key', data, track: 1 }); }, error: e => { this.bad = e; } });
    this.v.configure({ codec: 'vp8', width: this.w, height: this.h, bitrate: Math.min(12e6, Math.max(2e6, this.w * this.h * 20)), framerate: fps > 1 && fps <= 60 ? fps : 15, latencyMode: 'realtime' });
  }
  async add(p: Picture, ms: number) {
    const { k, w, h, buf } = this; if (this.bad) throw this.bad; const s = new Uint32Array(p.rgba.buffer, p.rgba.byteOffset, p.w * p.h), d = new Uint32Array(buf.buffer);
    for (let y = 0; y < h; y++) { const from = Math.min(p.h - 1, Math.floor(y / k)) * p.w; for (let x = 0, o = y * w; x < w; x++, o++) d[o] = s[from + Math.min(p.w - 1, k === 2 ? x >> 1 : x)]; }
    const key = ms - this.keyAt >= 2000; if (key) this.keyAt = ms; const f = new G.VideoFrame!(buf, { format: 'RGBX', codedWidth: w, codedHeight: h, timestamp: Math.round(ms * 1000) }); this.v.encode(f, { keyFrame: key }); f.close();
    while (this.v.encodeQueueSize > 12 && !this.bad) await new Promise<void>(r => { const t = setTimeout(r, 200); this.v.addEventListener('dequeue', () => { clearTimeout(t); r(); }, { once: true }); });
  }
  async finish(length: number, snd: Sound | null): Promise<Uint8Array> {
    await this.v.flush(); if (this.bad) throw this.bad; this.v.close(); const n = snd?.channels.length ?? 0; let head: Uint8Array | null = null;
    if (snd) {
      const ch = snd.channels.map(c => to48(c, snd.rate)), all = ch[0].length; length = Math.max(length, all / 48);
      const a = new G.AudioEncoder!({ output: (c, m) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); const q = m?.decoderConfig?.description; if (q) head = q instanceof ArrayBuffer ? new Uint8Array(q) : new Uint8Array(q.buffer, q.byteOffset, q.byteLength).slice(); this.out.push({ ms: Math.max(0, c.timestamp / 1000), key: true, data, track: 2 }); }, error: e => { this.bad = e; } }); a.configure(sound48(n));
      for (let i = 0; i < all; i += 48000) { const m = Math.min(48000, all - i), d = new Float32Array(m * n); ch.forEach((c, j) => d.set(c.subarray(i, i + m), j * m)); const x = new G.AudioData!({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: m, numberOfChannels: n, timestamp: Math.round(i / .048), data: d }); a.encode(x); x.close(); }
      await a.flush(); if (this.bad) throw this.bad; a.close();
      head ??= Uint8Array.from([...new TextEncoder().encode('OpusHead'), 1, n, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0]);
    }
    const o = this.out.sort((a, b) => a.ms - b.ms || a.track - b.track), dw = Math.round(this.w * (this.aspect || 1)), skip = head ? (head as Uint8Array)[10] | (head as Uint8Array)[11] << 8 : 0;
    const colour = el(0x55b0, uint(0x55b1, this.space.matrix === 'bt709' ? 1 : 6), uint(0x55b9, this.space.fullRange ? 2 : 1), uint(0x55ba, this.space.matrix === 'bt709' ? 1 : 6), uint(0x55bb, this.space.matrix === 'bt709' ? 1 : 6));
    const info = el(0x1549a966, uint(0x2ad7b1, 1e6), f64(0x4489, length), text(0x4d80, 'Anyfile'), text(0x5741, 'Anyfile'));
    const tracks = el(0x1654ae6b, el(0xae, uint(0xd7, 1), uint(0x73c5, 1), uint(0x9c, 0), uint(0x83, 1), uint(0x23e383, this.each), text(0x86, 'V_VP8'), el(0xe0, uint(0xb0, this.w), uint(0xba, this.h), uint(0x54b0, dw), uint(0x54ba, this.h), colour)),
      ...(head ? [el(0xae, uint(0xd7, 2), uint(0x73c5, 2), uint(0x9c, 0), uint(0x83, 2), text(0x86, 'A_OPUS'), uint(0x56aa, skip / 48 * 1e6), uint(0x56bb, 80e6), el(0x63a2, head), el(0xe1, f64(0xb5, 48000), uint(0x9f, n)))] : []));
    const clusters: Uint8Array[] = [], cues: Uint8Array[] = []; let at = info.length + tracks.length, i = 0;
    while (i < o.length) {
      const t0 = Math.round(o[i].ms), from = i, blocks: Uint8Array[] = [uint(0xe7, t0)]; if (o[i].track === 1 && o[i].key) cues.push(el(0xbb, uint(0xb3, t0), el(0xb7, uint(0xf7, 1), uint(0xf1, at))));
      while (i < o.length && (i === from || !(o[i].track === 1 && o[i].key)) && o[i].ms - t0 < 30000) { const b = o[i++], r = Math.round(b.ms) - t0; blocks.push(el(0xa3, [0x80 | b.track, r >> 8 & 255, r & 255, b.key ? 0x80 : 0], b.data)); }
      const c = el(0x1f43b675, ...blocks); clusters.push(c); at += c.length;
    }
    return concat([el(0x1a45dfa3, uint(0x4286, 1), uint(0x42f7, 1), uint(0x42f2, 4), uint(0x42f3, 8), text(0x4282, 'webm'), uint(0x4287, 4), uint(0x4285, 2)), el(0x18538067, info, tracks, ...clusters, el(0x1c53bb6b, ...cues))]);
  }
}
