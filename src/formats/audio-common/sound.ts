// What every reader here ends with: a file the browser plays, or samples for the ones it does not know.
import type { Bitmap, Bytes, View } from '../../core/types.ts';

export type Sound = { blob: { type: string; data: Bytes } } | { rate: number; channels: Float32Array[] };
export interface Tags { title?: string; artist?: string; album?: string; year?: string; track?: string; genre?: string; composer?: string; note?: string; words?: string; tool?: string; art?: Bitmap; chapters?: { t: number; name: string }[] }
export interface Song { sound: Sound; tags?: Tags; rate?: number; ch?: number; bits?: number; kbps?: number; facts?: Record<string, string | undefined> }

export const picture = (data: Bytes): Bitmap | undefined => { const t = data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg' : data[0] === 0x89 && data[1] === 0x50 ? 'image/png' : data[0] === 0x47 && data[1] === 0x49 ? 'image/gif' : data[0] === 0x42 && data[1] === 0x4d ? 'image/bmp' : data[0] === 0x52 && data[8] === 0x57 ? 'image/webp' : ''; return t && data.length > 60 ? { w: 0, h: 0, blob: { type: t, data: data.slice() } } : undefined; };

const text = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
/** A plain WAV around samples that are already in WAV order. tag 1: whole numbers, 3: fractions. */
export function wav(data: Uint8Array[], rate: number, ch: number, bits: number, tag = 1): Sound {
  const n = data.reduce((a, d) => a + d.length, 0), out = new Uint8Array(44 + n + (n & 1)), v = new DataView(out.buffer), step = ch * bits / 8;
  text(out, 0, 'RIFF'); v.setUint32(4, out.length - 8, true); text(out, 8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, tag, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * step, true); v.setUint16(32, step, true); v.setUint16(34, bits, true); text(out, 36, 'data'); v.setUint32(40, n, true);
  let o = 44; for (const d of data) { out.set(d, o); o += d.length; } return { blob: { type: 'audio/wav', data: out } };
}

const EXACT = 48e6, MOST = 1.2e9, PATIENCE = 20000;
/** Collects decoded blocks. Short sounds stay exact; long ones become 16 bit stereo, because an hour of fractions is gigabytes. */
export class Sink {
  n = 0; rate: number; ch = 0; cut = false; private f: Float32Array[] = []; private cap = 0; private s: Int16Array[] = []; private last = new Int16Array(0); private at = 0; private long = false; private start = Date.now();
  constructor(rate = 0) { this.rate = rate; }
  /** False when there is enough: stop decoding. */
  push(b: Float32Array[], len = b[0]?.length ?? 0): boolean {
    if (!len) return !this.cut; if (!this.ch) { this.ch = b.length; this.f = b.map(() => new Float32Array(0)); }
    if (!this.long && (this.n + len) * this.ch > EXACT) { const f = this.f.map(c => c.subarray(0, this.n)); this.f = []; this.long = true; this.short(f, this.n); }
    if (this.long) this.short(b, len);
    else { if (this.n + len > this.cap) { this.cap = Math.min(Math.floor(EXACT / this.ch), Math.max((this.n + len) * 2, Math.ceil(65536 / this.ch))); this.f = this.f.map(c => { const d = new Float32Array(this.cap); d.set(c.subarray(0, this.n)); return d; }); } for (let c = 0; c < this.ch; c++) { const x = b[c] ?? b[0]; this.f[c].set(x.length === len ? x : x.subarray(0, len), this.n); } }
    this.n += len; if (this.n * 4 > MOST || Date.now() - this.start > PATIENCE) this.cut = true; return !this.cut;
  }
  private short(b: Float32Array[], len: number) {
    const [l, r] = stereo(b, len); for (let i = 0; i < len; i++) { if (this.at >= this.last.length) { this.last = new Int16Array(1 << 22); this.s.push(this.last); this.at = 0; } this.last[this.at++] = Math.max(-1, Math.min(1, l[i])) * 32767; this.last[this.at++] = Math.max(-1, Math.min(1, r[i])) * 32767; }
  }
  get seconds() { return this.n / this.rate; }
  sound(skip = 0, keep = this.n): Sound {
    if (!this.n || !this.rate) throw new Error('No sound could be read from this file');
    if (this.long) { this.s[this.s.length - 1] = this.last.subarray(0, this.at); return wav(this.s.map(x => new Uint8Array(x.buffer, 0, x.byteLength)), this.rate, 2, 16); }
    return fit(this.f.map(c => c.slice(Math.min(skip, this.n - 1), Math.max(skip + 1, Math.min(this.n, skip + keep)))), this.rate);
  }
}
/** Any number of channels heard on two: left, right, centre, bass, left behind, right behind, as WAV orders them. */
function stereo(b: Float32Array[], len: number): [Float32Array, Float32Array] {
  if (b.length === 1) return [b[0], b[0]]; if (b.length === 2) return [b[0], b[1]]; const l = new Float32Array(len), r = new Float32Array(len), even = b.length > 5 || b.length === 4;
  b.forEach((c, k) => { const mid = k === 2 && b.length !== 4, bass = b.length > 5 && k === 3, g = mid ? .5 : bass ? 0 : k < 2 ? .7 : .5; if (!g) return; for (let i = 0; i < len; i++) { if (mid || k % 2 === (even || k < 2 ? 0 : 1)) l[i] += c[i] * g; if (mid || k % 2 === (even || k < 2 ? 1 : 0)) r[i] += c[i] * g; } }); return [l, r];
}
/** Rates and channel counts no player takes are brought into range. */
export function fit(f: Float32Array[], rate: number): Sound {
  if (f.length > 8) { const l = new Float32Array(f[0].length), g = 1 / Math.sqrt(f.length); for (const c of f) for (let i = 0; i < l.length; i++) l[i] += c[i] * g; f = [l]; }
  if (rate > 192000) {
    const k = Math.ceil(rate / 192000);
    f = f.map(c => Float32Array.from({ length: Math.ceil(c.length / k) }, (_, i) => {
      const start = i * k, end = Math.min(start + k, c.length);
      let s = 0; for (let j = start; j < end; j++) s += c[j]; return s / (end - start);
    }));
    rate /= k;
  }
  if (rate < 8000 && rate > 0) { const k = Math.ceil(8000 / rate); if (k > 1 && k * f.length * (f[0]?.length ?? 0) > 1e8) throw new Error('Damaged sound'); f = f.map(c => Float32Array.from({ length: c.length * k }, (_, i) => { const a = Math.floor(i / k), t = i / k - a; return c[a] * (1 - t) + (c[a + 1] ?? c[a]) * t; })); rate *= k; }
  return { rate: Math.round(rate), channels: f };
}

const clock = (t: number) => { const s = Math.max(0, Math.floor(t)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = (n: number) => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`; };
const PLACES: Record<number, string> = { 1: 'Mono', 2: 'Stereo', 4: '4 channels', 6: '5.1 surround', 8: '7.1 surround' };
export function finish(s: Song) {
  const t = s.tags ?? {}, own = 'channels' in s.sound ? s.sound : null, ch = s.ch ?? own?.channels.length, rate = s.rate ?? own?.rate, clean = (x?: string) => x?.replace(/\0/g, '').trim() || undefined, title = clean(t.title), artist = clean(t.artist);
  const view: View = { kind: 'audio', ...(own ? { rate: own.rate, channels: own.channels } : { blob: (s.sound as { blob: { type: string; data: Bytes } }).blob }), art: t.art, title, artist };
  const also: { name: string; view: View }[] = [];
  if (t.chapters && t.chapters.length > 1) also.push({ name: 'Chapters', view: { kind: 'table', sheets: [{ name: 'Chapters', header: true, rows: [['Start', 'Chapter'], ...t.chapters.map((c, i) => [clock(c.t), clean(c.name) ?? `Chapter ${i + 1}`])] }] } });
  if (clean(t.words)) also.push({ name: 'Lyrics', view: { kind: 'text', text: clean(t.words)!.replace(/\r\n?/g, '\n'), wrap: true } });
  const how = [ch && (PLACES[ch] ?? `${ch} channels`), rate && `${+(rate / 1000).toFixed(3)} kHz`, s.bits && `${s.bits} bit`].filter(Boolean).join(', ');
  return { view, also: also.length ? also : undefined, facts: { Album: clean(t.album), Year: clean(t.year)?.slice(0, 4), Track: clean(t.track)?.replace(/^0+(?=\d)|^0+$/, '') || undefined, Genre: clean(t.genre), Composer: clean(t.composer), Sound: how || undefined, Quality: s.kbps && s.kbps >= 4 && isFinite(s.kbps) ? `${Math.round(s.kbps)} kbps` : undefined, Chapters: t.chapters && t.chapters.length > 1 ? t.chapters.length : undefined, Note: clean(t.note)?.slice(0, 200), 'Made with': /^(lav|lib|ref|xiph|lame|mk|goog|aotuv|\d)|https?:/i.test(clean(t.tool) ?? '') ? undefined : clean(t.tool)?.slice(0, 60), ...s.facts } };
}
