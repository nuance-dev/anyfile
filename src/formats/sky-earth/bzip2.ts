// bzip2, unpacked. Radar volumes are chains of these.
import type { Bytes } from '../../core/types.ts';
/** Unpacks every stream from p on. */
export function bunzip(b: Bytes, p = 0, max = 4e8): Uint8Array {
  let bits = 0, left = 0, out = new Uint8Array(Math.min(max, Math.max(65536, b.length * 6))), n = 0;
  const bit = (k: number): number => { let r = 0; while (k > 0) { if (!left) { if (p >= b.length) throw new Error('packed part is cut short'); bits = b[p++]; left = 8; } const t = Math.min(k, left); r = r * 2 ** t + (bits >> left - t & (1 << t) - 1); left -= t; k -= t; } return r; };
  const put = (v: number) => { if (n === out.length) { if (n >= max) throw new Error('too large'); const g = new Uint8Array(Math.min(max, n * 2)); g.set(out); out = g; } out[n++] = v; };
  while (p + 4 < b.length && b[p] === 0x42 && b[p + 1] === 0x5a && b[p + 2] === 0x68) {
    const size = (b[p + 3] - 48) * 100000; p += 4; left = 0; if (!(size > 0 && size <= 900000)) throw new Error('packed part is damaged'); const tt = new Uint32Array(size);
    for (;;) {
      const id = bit(48); if (id === 0x177245385090) { bit(32); left = 0; break; } if (id !== 0x314159265359) throw new Error('packed part is damaged'); bit(33); const start = bit(24), used = bit(16), sym: number[] = []; for (let i = 0; i < 16; i++) if (used >> 15 - i & 1) { const u = bit(16); for (let j = 0; j < 16; j++) if (u >> 15 - j & 1) sym.push(i * 16 + j); }
      const nt = bit(3), ns = bit(15), mtf = Array.from({ length: nt }, (_, i) => i), sel = new Uint8Array(ns); if (nt < 2 || nt > 6 || !ns || !sym.length) throw new Error('packed part is damaged'); for (let i = 0; i < ns; i++) { let j = 0; while (bit(1)) if (++j >= nt) throw new Error('packed part is damaged'); const [v] = mtf.splice(j, 1); mtf.unshift(v); sel[i] = v; }
      const al = sym.length + 2, trees = Array.from({ length: nt }, () => { const len = new Uint8Array(al); let l = bit(5); for (let i = 0; i < al; i++) { while (bit(1)) { l += bit(1) ? -1 : 1; } if (l < 1 || l > 20) throw new Error('packed part is damaged'); len[i] = l; } const count = new Uint32Array(22), perm: number[] = []; for (let l = 1; l <= 20; l++) for (let i = 0; i < al; i++) if (len[i] === l) { perm.push(i); count[l]++; } const lim = new Float64Array(22), base = new Float64Array(22); let c = 0, k = 0; for (let l = 1; l <= 20; l++) { base[l] = k - c; c += count[l]; k += count[l]; lim[l] = c; c *= 2; } return { perm, lim, base }; });
      const list = Uint8Array.from(sym), freq = new Uint32Array(257); let g = -1, room = 0, t = trees[0], m = 0, run = 0, w = 1;
      for (;;) { if (!room) { if (++g >= ns) throw new Error('packed part is damaged'); t = trees[sel[g]]; room = 50; } room--; let l = 1, c = bit(1); while (c >= t.lim[l]) { c = c * 2 + bit(1); if (++l > 20) throw new Error('packed part is damaged'); } const s = t.perm[c + t.base[l]];
        if (s < 2) { run += w << s; w <<= 1; if (run > size) throw new Error('packed part is damaged'); continue; } if (run) { const v = list[0]; if (m + run > size) throw new Error('packed part is damaged'); freq[v + 1] += run; tt.fill(v, m, m + run); m += run; run = 0; w = 1; } if (s === al - 1) break; if (m >= size) throw new Error('packed part is damaged'); const v = list[s - 1]; list.copyWithin(1, 0, s - 1); list[0] = v; freq[v + 1]++; tt[m++] = v; }
      if (start >= m) throw new Error('packed part is damaged'); for (let i = 1; i < 257; i++) freq[i] += freq[i - 1]; for (let i = 0; i < m; i++) { const v = tt[i] & 255; tt[freq[v]++] |= i << 8; }
      let q = tt[start] >>> 8, same = 0, last = -1; for (let i = 0; i < m; i++) { const e = tt[q], v = e & 255; q = e >>> 8; if (same === 4) { for (let k = 0; k < v; k++) put(last); same = 0; last = -1; continue; } if (v === last) same++; else { same = 1; last = v; } put(v); }
    }
  }
  if (!n) throw new Error('nothing inside'); return out.subarray(0, n);
}
