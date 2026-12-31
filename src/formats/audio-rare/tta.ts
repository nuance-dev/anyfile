import type { Bytes } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';
import { fits, named, planes, tags, type Sound } from './pcm.ts';

class Track {
  q = new Int32Array(8); x = new Int32Array(8); l = new Int32Array(8); err = 0; last = 0; k0 = 10; k1 = 10; s0 = 16384; s1 = 16384;
  filter(v: number, sh: number) {
    const { q, x, l } = this; let s = 1 << sh - 1; const e = this.err; if (e < 0) for (let i = 0; i < 8; i++) { q[i] -= x[i]; s = s + Math.imul(l[i], q[i]) | 0; } else if (e > 0) for (let i = 0; i < 8; i++) { q[i] += x[i]; s = s + Math.imul(l[i], q[i]) | 0; } else for (let i = 0; i < 8; i++) s = s + Math.imul(l[i], q[i]) | 0;
    for (let i = 0; i < 4; i++) { x[i] = x[i + 1]; l[i] = l[i + 1]; } x[4] = l[4] >> 30 | 1; x[5] = (l[5] >> 30 | 2) & ~1; x[6] = (l[6] >> 30 | 2) & ~1; x[7] = (l[7] >> 30 | 4) & ~3; this.err = v; v = v + (s >> sh) | 0; l[4] = -l[5]; l[5] = -l[6]; l[6] = v - l[7]; l[7] = v; l[5] += l[6]; l[4] += l[5]; return v;
  }
}
/** True Audio, version 1. */
export function tta(b: Bytes): Sound {
  const t = tags(b), r = new Reader(b, true, t.start); if (r.str(4) !== 'TTA1') throw new Error('This is not a True Audio recording'); const f = r.u16(), ch = r.u16(), bits = r.u16(), rate = r.u32(), all = r.u32(); r.skip(4); if (f === 2) throw new Error('This recording is locked with a password'); if (!(ch > 0 && ch <= 16) || !(bits >= 8 && bits <= 24) || !rate || rate > 1e6) throw new Error('This recording uses a packing that cannot be read yet');
  const per = Math.floor(256 * rate / 245), frames = Math.ceil(all / per), n = fits(all, ch), w = bits + 7 >> 3, sh = w === 2 ? 9 : 10, ps = w === 1 ? 4 : 5, div = 2 ** (bits - 1), out = planes(ch, Math.min(n, b.length * 200)); if (frames * 4 > b.length) throw new Error('This recording is damaged');
  let at = r.pos + frames * 4 + 4, done = 0; const row = new Int32Array(ch);
  try {
    for (let k = 0; k < frames && done < out[0].length; k++) {
      const len = r.u32(), m = Math.min(per, out[0].length - done), T = Array.from({ length: ch }, () => new Track()); let p = at, acc = 0, have = 0; const end = Math.min(b.length, at + len); if (p >= end) break;
      const get = (c: number) => { let v = 0, g = 0; while (g < c) { if (!have) { if (p > end + 8) throw new RangeError('past the end'); acc = b[p++] ?? 0; have = 8; } const z = Math.min(have, c - g); v += (acc & (1 << z) - 1) * 2 ** g; acc >>= z; have -= z; g += z; } return v; };
      for (let i = 0; i < m; i++) {
        for (let c = 0; c < ch; c++) {
          const s = T[c]; let u = 0; for (;;) { if (!have) { if (p > end + 8) throw new RangeError('past the end'); acc = b[p++] ?? 0; have = 8; if (acc === 255) { u += 8; have = 0; continue; } } const bit = acc & 1; acc >>= 1; have--; if (!bit) break; u++; }
          const deep = u > 0, kk = deep ? s.k1 : s.k0; let v = (deep ? u - 1 : 0) * 2 ** kk + (kk ? get(kk) : 0);
          if (deep) { s.s1 += v - Math.floor(s.s1 / 16); if (s.k1 > 0 && s.s1 < 2 ** (s.k1 + 4)) s.k1--; else if (s.s1 > 2 ** (s.k1 + 5)) s.k1++; v += 2 ** s.k0; } s.s0 += v - Math.floor(s.s0 / 16); if (s.k0 > 0 && s.s0 < 2 ** (s.k0 + 4)) s.k0--; else if (s.s0 > 2 ** (s.k0 + 5)) s.k0++;
          let x = s.filter(v % 2 ? (v + 1) / 2 : -v / 2, sh); x = x + Math.floor(s.last * (2 ** ps - 1) / 2 ** ps) | 0; s.last = x; row[c] = x;
        }
        if (ch > 1) { row[ch - 1] += Math.trunc(row[ch - 2] / 2); for (let c = ch - 2; c >= 0; c--) row[c] = row[c + 1] - row[c]; } for (let c = 0; c < ch; c++) out[c][done] = row[c] / div; done++;
      }
      at += len;
    }
  } catch (e) { if (!done) throw e; }
  return { rate, ch: done < out[0].length ? out.map(o => o.slice(0, done)) : out, ...named(t), frames: n < all ? all : undefined };
}
