import type { Bytes } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';
import { MOST, named, planes, tags, type Sound } from './pcm.ts';

/** One bit, millions of times a second, brought down to what speakers and eyes can use. Eight bits are looked up at a time. */
function lower(lanes: Bytes[], from: number, low: boolean): Sound {
  const k = Math.max(1, Math.round(from / 44100 / 8)), taps = k * 8 * 12, parts = taps / 8, f = new Float64Array(taps); let sum = 0; for (let i = 0; i < taps; i++) { const x = i - (taps - 1) / 2, w = 2 * Math.PI * (i + .5) / taps, c = 21500 / from, h = Math.sin(2 * Math.PI * c * x) / (Math.PI * x) || 2 * c; sum += f[i] = h * (.42 - .5 * Math.cos(w) + .08 * Math.cos(2 * w)); }
  const T = new Float32Array(parts * 256); for (let p = 0; p < parts; p++) for (let v = 0; v < 256; v++) { let s = 0; for (let j = 0; j < 8; j++) s += (v >> (low ? j : 7 - j) & 1 ? 1 : -1) * f[p * 8 + j]; T[p << 8 | v] = s / sum; }
  const n = Math.min(Math.floor(lanes[0].length / k), Math.floor(MOST / 4 / lanes.length)), out = planes(lanes.length, n); lanes.forEach((d, c) => { const o = out[c], half = parts >> 1; for (let i = 0; i < n; i++) { let s = 0, q = i * k - half; for (let p = 0; p < parts; p++, q++) s += T[p << 8 | (q >= 0 && q < d.length ? d[q] : 0x69)]; o[i] = s; } });
  return { rate: from / 8 / k, ch: out, facts: { Recording: `DSD, ${+(from / 1e6).toFixed(1)} MHz, one bit` }, frames: n * k < lanes[0].length ? Math.floor(lanes[0].length / k) : undefined };
}
export function dsf(b: Bytes): Sound {
  const r = new Reader(b, true, 20), meta = r.u64(); if (r.str(4) !== 'fmt ') throw new Error('This sound is damaged'); const fl = r.u64(); r.skip(4); const kind = r.u32(); r.skip(4); const ch = r.u32(), rate = r.u32(), bits = r.u32(), n = r.u64(), block = r.u32(); if (kind || !(ch > 0 && ch <= 8) || !(block > 0 && block <= 1 << 20) || rate < 1e6 || rate > 1e8) throw new Error('This sound uses a packing that cannot be read yet');
  const at = 28 + fl + 12, len = Math.min(Math.ceil(n / 8), Math.floor((b.length - at) / ch)), lanes = Array.from({ length: ch }, () => new Uint8Array(len)); for (let p = at, o = 0; o < len; o += block) for (let c = 0; c < ch; c++, p += block) lanes[c].set(b.subarray(p, p + Math.min(block, len - o)), o); return { ...lower(lanes, rate, bits === 1), ...(meta > 0 && meta < b.length ? named(tags(b.subarray(meta))) : {}) };
}
export function dff(b: Bytes): Sound {
  const r = new Reader(b, false, 16); let rate = 0, ch = 0, how = '', d: Bytes | null = null, title = '', artist = ''; while (r.left >= 12) { const id = r.str(4), n = r.u64(), at = r.pos, e = Math.min(b.length, at + n);
    if (id === 'PROP') { r.skip(4); while (r.pos + 12 <= e) { const k = r.str(4), m = r.u64(), q = r.pos; if (k === 'FS  ') rate = r.u32(); if (k === 'CHNL') ch = r.u16(); if (k === 'CMPR') how = r.str(4); r.seek(q + m + (m & 1)); } } else if (id === 'DIIN') while (r.pos + 12 <= e) { const k = r.str(4), m = r.u64(), q = r.pos; if ((k === 'DITI' || k === 'DIAR') && m > 4) { const s = r.str(Math.min(r.u32(), m - 4)); if (k === 'DITI') title = s; else artist = s; } r.seek(q + m + (m & 1)); } else if (id === 'DSD ' || id === 'DST ') { d = b.subarray(at, e); if (id === 'DST ') how = 'DST '; } r.seek(at + n + (n & 1)); }
  if (how === 'DST ') throw new Error('This recording is packed the way Super Audio CDs are, which cannot be read yet'); if (!d || !(ch > 0 && ch <= 8) || rate < 1e6 || rate > 1e8) throw new Error('This sound is damaged'); const n = Math.floor(d.length / ch), D = d, lanes = Array.from({ length: ch }, (_, c) => { const o = new Uint8Array(n); for (let i = 0, p = c; i < n; i++, p += ch) o[i] = D[p]; return o; }); return { ...lower(lanes, rate, false), title, artist };
}
