// What every player here shares: band-limited steps, resampling, and turning a player into a finished recording.
export const RATE = 44100;

/** What one channel is doing right now. f in Hz, v 0..1. */
export interface Voice { f: number; v: number; noise?: boolean }
export interface Player {
  /** Adds n samples to l and r. */
  run(l: Float32Array, r: Float32Array, n: number): void;
  over?(): boolean;
  voices?(): Voice[];
}
export interface Tune {
  title?: string; artist?: string; facts?: Record<string, string | number | undefined>;
  songs?: number; first?: number; names?: (string | undefined)[];
  /** Seconds, when the file says so. fade: seconds after that. */
  length?(song: number): number | undefined; fade?: number;
  play(song: number): Player; parts?: string[];
}

const TAPS = 16, PHASES = 128, STEP = (() => {
  const k = new Float32Array((PHASES + 1) * TAPS), cut = .92;
  for (let p = 0; p <= PHASES; p++) { let s = 0; for (let i = 0; i < TAPS; i++) { const x = i - TAPS / 2 + 1 - p / PHASES, w = .42 + .5 * Math.cos(Math.PI * x / (TAPS / 2)) + .08 * Math.cos(2 * Math.PI * x / (TAPS / 2)), v = Math.abs(x) >= TAPS / 2 ? 0 : (x === 0 ? cut : Math.sin(Math.PI * x * cut) / (Math.PI * x)) * w; k[p * TAPS + i] = v; s += v; } for (let i = 0; i < TAPS; i++) k[p * TAPS + i] /= s; }
  return k;
})();

/** Steps at exact moments, without the aliasing of plain sampling. Times are clocks of the chip. */
export class Blip {
  private b = new Float32Array(8192 + TAPS); private sum = 0; private at = 0; private k: number;
  constructor(clock: number) { this.k = RATE / clock; }
  add(t: number, d: number) {
    if (!d) return; let x = t * this.k - this.at; if (x < 0) x = 0; if (x > 8191) x = 8191; const i = Math.floor(x), p = Math.floor((x - i) * PHASES) * TAPS, b = this.b;
    for (let j = 0; j < TAPS; j++) b[i + j] += d * STEP[p + j];
  }
  read(o: Float32Array, n: number, g = 1, o2?: Float32Array, g2 = g) { const b = this.b; let s = this.sum; for (let i = 0; i < n; i++) { s += b[i]; o[i] += s * g; if (o2) o2[i] += s * g2; } this.sum = s; b.copyWithin(0, n); b.fill(0, b.length - n); this.at += n; }
}

/** A stereo stream at any rate, made to fit ours. */
export class Stream {
  private l: Float32Array; private r: Float32Array; private n = 24; private x = 0; private k: Float32Array; private t: number; private step: number; readonly rate: number;
  constructor(rate: number) {
    this.rate = rate; this.step = rate / RATE; const c = Math.min(1, 1 / this.step) * .94, t = this.t = Math.min(96, 2 * Math.ceil(8 / Math.min(1, 1 / this.step))), P = 64; this.k = new Float32Array((P + 1) * t); this.l = new Float32Array(Math.ceil(4096 * Math.max(1, this.step)) + 256); this.r = new Float32Array(this.l.length); this.n = t;
    for (let p = 0; p <= P; p++) { let s = 0; for (let i = 0; i < t; i++) { const x = i - t / 2 + 1 - p / P, w = Math.abs(x) >= t / 2 ? 0 : .5 + .5 * Math.cos(2 * Math.PI * x / t), v = (x === 0 ? c : Math.sin(Math.PI * x * c) / (Math.PI * x)) * w; this.k[p * t + i] = v; s += v; } for (let i = 0; i < t; i++) this.k[p * t + i] /= s; }
  }
  push(l: number, r: number) { if (this.n < this.l.length) { this.l[this.n] = l; this.r[this.n++] = r; } }
  /** How many more pushes read(n) wants. */
  want(n: number) { return Math.max(0, Math.ceil(this.x + n * this.step) + this.t + 1 - this.n); }
  read(L: Float32Array, R: Float32Array, n: number, g = 1) {
    const { l, r, k, t } = this; let x = this.x;
    for (let i = 0; i < n; i++) { const j = Math.floor(x), p = Math.round((x - j) * 64) * t; let a = 0, b = 0; for (let q = 0; q < t; q++) { const w = k[p + q]; a += l[j + q] * w; b += r[j + q] * w; } L[i] += a * g; R[i] += b * g; x += this.step; }
    const d = Math.min(Math.floor(x), this.n); l.copyWithin(0, d, this.n); r.copyWithin(0, d, this.n); this.n -= d; this.x = x - d;
  }
}

export const note = (f: number) => f > 8 ? 69 + 12 * Math.log2(f / 440) : -1;
export interface Notes { t: number; d: number; n: number; v: number }
export interface Song { channels: Float32Array[]; seconds: number; loop?: number; notes: { name?: string; notes: Notes[]; drum?: boolean }[] }

const FRAME = 735, LONG = 150;
/** Plays the whole thing at once. Stops where the tune has been heard once, or at silence. */
export function record(p: Player, o: { length?: number; fade?: number; parts?: string[]; budget?: number } = {}): Song {
  const known = o.length !== undefined && o.length > 0, max = Math.min(known ? o.length! + (o.fade ?? 0) : LONG, 1200), frames = Math.max(1, Math.round(max * RATE / FRAME)), t0 = performance.now(), budget = o.budget ?? 9000;
  let L = new Float32Array(Math.min(frames, 9000) * FRAME), R = new Float32Array(L.length), f = 0, quiet = 0, heard = false, pl = 0, pr = 0, same = true, past = 0; const see: Voice[][] = [];
  for (; f < frames; f++) {
    if ((f + 1) * FRAME > L.length) { const g = (a: Float32Array) => { const b = new Float32Array(Math.min(frames * FRAME, a.length * 2)); b.set(a); return b; }; L = g(L); R = g(R); }
    const l = L.subarray(f * FRAME, (f + 1) * FRAME), r = R.subarray(f * FRAME, (f + 1) * FRAME); p.run(l, r, FRAME); if (p.voices) { const now = p.voices().map(v => ({ ...v })), k = now.length; if (see.length && see[0].length < k) for (const s of see) while (s.length < k) s.push({ f: 0, v: 0 }); see.push(now); }
    let lo = Infinity, hi = -Infinity; for (let i = 0; i < FRAME; i++) { const a = l[i], b = r[i]; if (a !== b) same = false; if (a < lo) lo = a; if (a > hi) hi = a; if (b < lo) lo = b; if (b > hi) hi = b; } if (!(hi - lo < 1e9)) throw new Error('This tune cannot be played');
    if (hi - lo > 2e-3) { heard = true; quiet = 0; } else quiet++;
    if (!known && p.over?.() && ++past > 150) { f++; break; }
    if (p.over?.() && (quiet > 20 || !known)) { if (quiet > 20 || quiet === 0 && f > frames - 2) { f++; break; } if (quiet > 5) { f++; break; } }
    if (!known && quiet > (heard ? 240 : 900)) { f++; break; }
    if (!known && f > 3000 && f % 1500 === 0 && f < frames - 900 && once(see)) { f++; break; }
    if ((f & 3) === 0 && performance.now() - t0 > (f > 1200 ? budget : budget * 1.3)) { f++; break; }
  }
  if (!heard) throw new Error('This tune makes no sound'); if (!known || quiet > 300) f -= Math.max(0, quiet - 30);
  let n = f * FRAME, fade = known ? (o.fade ?? 0) * RATE : quiet > 20 ? 0 : 5 * RATE, loop: number | undefined;
  if (!known && quiet <= 20) { const e = once(see); if (e) { loop = e[1] / 60; n = Math.min(n, (e[0] + 240) * FRAME); fade = 4 * RATE; } }
  // Direct current out, then as loud as it goes without clipping.
  let top = 1e-6; const cut = Math.exp(-2 * Math.PI * 7 / RATE), chans = same ? [L] : [L, R]; pl = L[0]; pr = R[0];
  for (const c of chans) { let x = c === L ? pl : pr, y = 0; for (let i = 0; i < n; i++) { const v = c[i]; y = cut * (y + v - x); x = v; const left = n - i; const z = fade && left < fade ? y * left / fade : y; c[i] = z; const m = Math.abs(z); if (m > top) top = m; } }
  const g = .86 / top; for (const c of chans) for (let i = 0; i < n; i++) c[i] *= g;
  return { channels: chans.map(c => c.slice(0, n)), seconds: n / RATE, loop, notes: roll(see.slice(0, Math.ceil(n / FRAME)), o.parts) };
}

/** Where a tune starts to repeat: [end of the first hearing, length of the loop], in frames. */
function once(see: Voice[][]): [number, number] | null {
  const n = see.length, k = see[n - 1]?.length ?? 0; if (!k || n < 1500) return null;
  const g = see.map(s => Int16Array.from(s, v => v.v > .02 ? v.noise ? 200 : Math.round(note(v.f)) : -1)), W = Math.min(1500, n >> 1); let kinds = 0; for (let i = n - W + 1; i < n; i++) for (let c = 0; c < k; c++) if (g[i][c] !== g[i - 1][c]) kinds++; if (kinds < 16) return null;
  const off = (i: number, L: number) => { let m = 0; const a = g[i], b = g[i - L], b0 = g[i - L - 1] ?? b, b1 = g[i - L + 1] ?? b; for (let c = 0; c < k; c++) if (a[c] !== b[c] && a[c] !== b0[c] && a[c] !== b1[c]) m++; return m; };
  for (let L = 240; L < n - W; L++) {
    let m = 0; const lim = W * k * .02; for (let i = n - 1; i > n - W && m <= lim; i -= 7) m += off(i, L) * 7; if (m > lim) continue;
    m = 0; for (let i = n - 1; i > n - W; i--) m += off(i, L); if (m > lim) continue;
    let e = n - W, run = 0; while (e > L) { run = off(e, L) ? run + 1 : Math.max(0, run - .2); if (run > 12) { e += 12; break; } e--; } const heard = n - e; if (heard < Math.min(L * 2, 3600) || heard < L) continue; return [Math.max(e, L), L];
  }
  return null;
}

/** Notes as a listener would write them down. */
function roll(see: Voice[][], parts?: string[]) {
  const k = see[0]?.length ?? 0, out: Song['notes'] = [];
  for (let c = 0; c < k; c++) {
    const notes: Notes[] = [], hits: Notes[] = []; let cur: Notes | null = null, last = 0;
    for (let i = 0; i <= see.length; i++) {
      const v = see[i]?.[c], on = !!v && v.v > .02 && (v.noise || v.f > 16 && v.f < 14000), m = on ? v.noise ? 38 : Math.round(note(v.f)) : -1, to = v?.noise ? hits : notes, t = i / 60;
      if (cur && (!on || m !== cur.n || v!.v > last + .16)) { cur.d = t - cur.t; cur = null; }
      if (on && !cur) { cur = { t, d: 0, n: Math.max(0, Math.min(127, m)), v: Math.max(.25, Math.min(1, v!.v)) }; to.push(cur); } last = on ? v!.v : 0;
    }
    if (notes.length) out.push({ name: parts?.[c], notes }); if (hits.length) out.push({ name: `${parts?.[c] ?? 'Noise'}`, notes: hits, drum: true });
  }
  return out;
}

/** A 16-bit WAV, for songs taken out one by one. */
export function wav(ch: Float32Array[]): Uint8Array {
  const n = ch[0].length, k = ch.length, b = new Uint8Array(44 + n * k * 2), v = new DataView(b.buffer), s = (p: number, t: string) => { for (let i = 0; i < t.length; i++) b[p + i] = t.charCodeAt(i); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n * k * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, k, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * k * 2, true); v.setUint16(32, k * 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * k * 2, true);
  let p = 44; for (let i = 0; i < n; i++) for (let c = 0; c < k; c++, p += 2) v.setInt16(p, Math.max(-1, Math.min(1, ch[c][i])) * 32767, true); return b;
}
