// The shape of a sound: loudest, quietest and average level per slice of time, at every zoom.
const B = 128, K = 8;
interface Level { lo: Float32Array; hi: Float32Array; sq: Float32Array; n: number }
const level = (n: number): Level => ({ lo: new Float32Array(n), hi: new Float32Array(n), sq: new Float32Array(n), n: 0 });
const room = (l: Level, n: number) => { if (n <= l.lo.length) return; const m = Math.max(n, l.lo.length * 2); for (const k of ['lo', 'hi', 'sq'] as const) { const b = new Float32Array(m); b.set(l[k]); l[k] = b; } };

export class Peaks {
  rate = 0; samples = 0; top = 0; raw: Float32Array[] | null = null; /** Stretches measured time to the true length once everything is read. */ scale = 1; private lv: Level[] = [level(1024)];
  get seconds() { return this.rate ? this.samples / this.rate * this.scale : 0; }
  /** Adds sound at the end. Everything pushed must share one rate. */
  push(ch: Float32Array[], rate: number, keep = false) {
    this.rate = rate; const N = Math.max(...ch.map(c => c.length)), l = this.lv[0], add = Math.ceil(N / B); room(l, l.n + add); if (keep) this.raw = ch;
    for (let i = 0; i < add; i++) { let lo = Infinity, hi = -Infinity, sq = 0, n = 0; for (const c of ch) { const e = Math.min(c.length, (i + 1) * B); for (let j = i * B; j < e; j++) { const v = c[j]; if (v < lo) lo = v; if (v > hi) hi = v; sq += v * v; n++; } } if (!n || !(lo > -Infinity) || Number.isNaN(sq)) lo = hi = sq = 0; const p = l.n++; l.lo[p] = lo; l.hi[p] = hi; l.sq[p] = n ? sq / n : 0; const m = Math.max(hi, -lo); if (m > this.top) this.top = m; }
    this.samples += add * B; if (keep) this.samples = N;
    for (let d = 1; this.lv[d - 1].n > K; d++) { const s = this.lv[d - 1], t = this.lv[d] ??= level(256), n = Math.ceil(s.n / K); room(t, n); for (let i = Math.max(0, t.n - 1); i < n; i++) { let lo = Infinity, hi = -Infinity, sq = 0, c = 0; for (let j = i * K; j < Math.min(s.n, i * K + K); j++, c++) { if (s.lo[j] < lo) lo = s.lo[j]; if (s.hi[j] > hi) hi = s.hi[j]; sq += s.sq[j]; } t.lo[i] = lo; t.hi[i] = hi; t.sq[i] = sq / c; } t.n = n; }
  }
  /** [lowest, highest, average level] between two moments, or null where nothing has been read. */
  range(t0: number, t1: number): [number, number, number] | null {
    const s0 = Math.max(0, t0 / this.scale * this.rate), s1 = t1 / this.scale * this.rate; if (!(s1 > 0) || s0 >= this.samples) return null; let lo = Infinity, hi = -Infinity, sq = 0, n = 0;
    if (this.raw && s1 - s0 < B * 3) { const a = Math.floor(s0), b = Math.max(a + 1, Math.ceil(s1)); for (const c of this.raw) for (let i = a; i < Math.min(b, c.length); i++) { const v = c[i]; if (v < lo) lo = v; if (v > hi) hi = v; sq += v * v; n++; } }
    else { let d = 0, z = B; while (d + 1 < this.lv.length && z * K * 2 <= s1 - s0) { d++; z *= K; } const l = this.lv[d], a = Math.floor(s0 / z), b = Math.min(l.n, Math.max(a + 1, Math.round(s1 / z))); for (let i = a; i < b; i++) { if (l.lo[i] < lo) lo = l.lo[i]; if (l.hi[i] > hi) hi = l.hi[i]; sq += l.sq[i]; n++; } }
    return n ? [lo, hi, Math.sqrt(sq / n)] : null;
  }
}

/** Plain WAV from samples, so everything is played the same way. */
export function wav(ch: Float32Array[], rate: number): Uint8Array {
  if (ch.length > 2) { const N = Math.max(...ch.map(c => c.length)), out = [new Float32Array(N), new Float32Array(N)], g = 1 / Math.sqrt(Math.ceil(ch.length / 2)); ch.forEach((c, k) => { const o = out[k & 1]; for (let i = 0; i < c.length; i++) o[i] += c[i] * g; }); ch = out; }
  const up = Math.max(1, Math.ceil(8000 / rate)), N = Math.max(...ch.map(c => c.length)), C = ch.length, b = new Uint8Array(44 + N * up * C * 2), v = new DataView(b.buffer), s = (o: number, t: string) => { for (let i = 0; i < 4; i++) b[o + i] = t.charCodeAt(i); }; rate = Math.round(rate) * up;
  s(0, 'RIFF'); v.setUint32(4, b.length - 8, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, C, true); v.setUint32(24, rate, true); v.setUint32(28, rate * C * 2, true); v.setUint16(32, C * 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, b.length - 44, true);
  const o = new Int16Array(b.buffer, 44); for (let c = 0; c < C; c++) { const x = ch[c]; for (let i = 0; i < x.length; i++) { const q = Math.max(-1, Math.min(1, x[i])) * 32767; for (let u = 0; u < up; u++) o[(i * up + u) * C + c] = q; } } return b;
}
