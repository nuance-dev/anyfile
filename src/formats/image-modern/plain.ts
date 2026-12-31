// Small lossless formats: QOI, QOIR, farbfeld, NIE and NIA.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { coded, icc, show } from './colour.ts';
import { cap, film, image, room, type Pic } from './kit.ts';

export function qoi(b: Bytes): Opened {
  const r = new Reader(b, false, 4), w = r.u32(), h = r.u32(), ch = r.u8(); room(w, h); if (w * h > b.length * 62) throw new Error('short file'); const o = new Uint8Array(w * h * 4), seen = new Uint8Array(256), end = b.length; let R = 0, G = 0, B = 0, A = 255, run = 0, p = 14;
  for (let i = 0; i < o.length; i += 4) {
    if (run) run--; else if (p < end) {
      const c = b[p++]; if (c === 254) { R = b[p]; G = b[p + 1]; B = b[p + 2]; p += 3; } else if (c === 255) { R = b[p]; G = b[p + 1]; B = b[p + 2]; A = b[p + 3]; p += 4; }
      else if (c < 64) { const k = c * 4; R = seen[k]; G = seen[k + 1]; B = seen[k + 2]; A = seen[k + 3]; } else if (c < 128) { R = R + (c >> 4 & 3) - 2 & 255; G = G + (c >> 2 & 3) - 2 & 255; B = B + (c & 3) - 2 & 255; } else if (c < 192) { const d = b[p++], g = (c & 63) - 32; R = R + g - 8 + (d >> 4) & 255; G = G + g & 255; B = B + g - 8 + (d & 15) & 255; } else run = c & 63;
      const k = (R * 3 + G * 5 + B * 7 + A * 11) % 64 * 4; seen[k] = R; seen[k + 1] = G; seen[k + 2] = B; seen[k + 3] = A;
    } o[i] = R; o[i + 1] = G; o[i + 2] = B; o[i + 3] = ch === 3 ? 255 : A;
  } return image({ w, h, rgba: o });
}

export function farbfeld(b: Bytes): Opened { const r = new Reader(b, false, 8), w = r.u32(), h = r.u32(); room(w, h); if (r.left < w * h * 8) throw new Error('short file'); const o = new Uint8Array(w * h * 4); for (let i = 0, p = 16; i < o.length; i++, p += 2) o[i] = Math.round((b[p] << 8 | b[p + 1]) / 257); return image({ w, h, rgba: o }, { 'Colour depth': '16 bit' }); }

/** Blue first, 4 or 8 bytes a pixel, colours maybe already multiplied by alpha. */
function nieAt(b: Bytes, at: number): Pic & { end: number } {
  const r = new Reader(b, true, at); if (r.u32() !== 0x45afc36e || r.u8() !== 0xff) throw new Error('not a NIE picture'); const kind = r.str(3), w = r.u32(), h = r.u32(), wide = kind[2] === '8', pre = kind[1] === 'p'; if (kind[0] !== 'b' || !'np'.includes(kind[1]) || !'48'.includes(kind[2])) throw new Error('unknown NIE layout'); room(w, h);
  const n = w * h * (wide ? 8 : 4), d = r.bytes(n), o = new Uint8Array(w * h * 4), v = wide ? (i: number) => (d[i * 2] | d[i * 2 + 1] << 8) / 257 : (i: number) => d[i]; for (let i = 0; i < o.length; i += 4) { const a = v(i + 3), k = pre && a ? 255 / a : 1; o[i] = Math.min(255, v(i + 2) * k + .5); o[i + 1] = Math.min(255, v(i + 1) * k + .5); o[i + 2] = Math.min(255, v(i) * k + .5); o[i + 3] = a + .5; } return { w, h, rgba: o, end: r.pos };
}
export const nie = (b: Bytes) => { const p = nieAt(b, 0); return image({ w: p.w, h: p.h, rgba: p.rgba }); };
export function nia(b: Bytes): Opened {
  const r = new Reader(b, true, 8), w = r.u32(), h = r.u32(), wide = b[7] === 56; room(w, h); const frames: { rgba: Uint8Array; ms: number }[] = [], most = cap(w, h); let last = 0;
  while (r.left >= 8 && frames.length < most) { if (r.v.getUint32(r.pos + 4, true) === 0x80000000) break; const t = r.i64() / 705600; if (r.left < 16) break; const p = nieAt(b, r.pos); if (p.w !== w || p.h !== h) throw new Error('frames differ in size'); r.seek(p.end); if (!wide && w * h & 1) r.skip(4); frames.push({ rgba: p.rgba as Uint8Array, ms: Math.max(0, t - last) }); last = t; } return film(w, h, frames);   // the time stamp says when a frame ends
}

function lz4(s: Bytes, max: number): Uint8Array {
  const o = new Uint8Array(max); let p = 0, q = 0; const more = () => { let n = 0, c; do { c = s[p++]; n += c; } while (c === 255 && p < s.length); return n; };
  while (p < s.length) { const t = s[p++]; let n = t >> 4; if (n === 15) n += more(); if (p + n > s.length || q + n > max) throw new Error('damaged'); o.set(s.subarray(p, p + n), q); p += n; q += n; if (p >= s.length) break; const d = s[p] | s[p + 1] << 8; p += 2; let m = (t & 15) + 4; if (m === 19) m += more(); if (!d || d > q || q + m > max) throw new Error('damaged'); while (m--) { o[q] = o[q - d]; q++; } } return o.subarray(0, q);
}
export function qoir(b: Bytes): Opened {
  const r = new Reader(b); let w = 0, h = 0, fmt = 1, loss = 0, sp: ReturnType<typeof coded> = null, o: Uint8Array | null = null;
  while (r.left >= 12) {
    const type = r.str(4), n = r.u64(), at = r.pos; if (n > r.left) throw new Error('short file'); if (type === 'QEND') break;
    if (type === 'QOIR') { const a = r.u32(), c = r.u32(); w = a & 0xffffff; fmt = a >>> 24 & 15; h = c & 0xffffff; loss = c >>> 24 & 7; room(w, h); if (w * h > b.length * 1100 + 1e6) throw new Error('short file'); } else if (type === 'ICCP') sp = icc(r.bytes(n)); else if (type === 'CICP') sp = coded(r.u8(), r.u8());
    else if (type === 'QPIX') {
      if (!w) throw new Error('no size'); o = new Uint8Array(w * h * 4);
      for (let y0 = 0; y0 < h; y0 += 64) for (let x0 = 0; x0 < w; x0 += 64) { const tw = Math.min(64, w - x0), th = Math.min(64, h - y0), l = r.u24(), way = r.u8(), raw = r.bytes(l), d = way & 2 ? lz4(raw, 65536) : raw; if (way > 3) throw new Error('unknown tile'); const t = way & 1 ? ops(d, tw * th) : d; if (t.length < tw * th * 4) throw new Error('short tile'); for (let y = 0; y < th; y++) o.set(t.subarray(y * tw * 4, (y + 1) * tw * 4), ((y0 + y) * w + x0) * 4); }
    } r.seek(at + n);
  }
  if (!o) throw new Error('no picture inside'); const lut = Uint8Array.from({ length: 256 }, (_, k) => { let x = k << loss & 255, v = 0; if (!loss) return k; for (; x > 0; x >>= 8 - loss) v |= x; return v; });
  for (let i = 0; i < o.length; i += 4) { const B = lut[o[i]], G = lut[o[i + 1]], R = lut[o[i + 2]], A = fmt === 1 ? 255 : lut[o[i + 3]], k = fmt === 3 && A ? 255 / A : 1; o[i] = Math.min(255, R * k + .5); o[i + 1] = Math.min(255, G * k + .5); o[i + 2] = Math.min(255, B * k + .5); o[i + 3] = A; }
  return image({ w, h, rgba: show(o, 255, sp) });
}
function ops(d: Bytes, n: number): Uint8Array {
  const o = new Uint8Array(n * 4), seen = new Uint8Array(256); for (let i = 3; i < 256; i += 4) seen[i] = 255; let p = 0, q = 0, next = 0, B = 0, G = 0, R = 0, A = 255;
  while (q < o.length && p < d.length) {
    const c = d[p++]; let run = 1, keep = true;
    if ((c & 3) === 0) { const k = c & 252; B = seen[k]; G = seen[k + 1]; R = seen[k + 2]; A = seen[k + 3]; keep = false; }
    else if ((c & 3) === 1) { B += (c >> 2 & 3) - 2; G += (c >> 4 & 3) - 2; R += (c >> 6) - 2; } else if ((c & 3) === 2) { const g = (c >> 2) - 32, e = d[p++]; B += g - 8 + (e & 15); G += g; R += g - 8 + (e >> 4); }
    else if ((c & 7) === 3) { const v = c | d[p] << 8 | d[p + 1] << 16; p += 2; B += (v >> 3 & 127) - 64; G += (v >> 10 & 127) - 64; R += (v >> 17 & 127) - 64; }
    else if (c === 0xd7) { run = d[p++] + 1; keep = false; } else if (c === 0xdf) { const e = d[p++]; B += (e & 3) - 2; G += (e >> 2 & 3) - 2; R += (e >> 4 & 3) - 2; A += (e >> 6) - 2; } else if (c === 0xe7) { const e = d[p++], f = d[p++]; B += (e & 15) - 8; G += (e >> 4) - 8; R += (f & 15) - 8; A += (f >> 4) - 8; }
    else if (c === 0xef) { B += d[p]; G += d[p + 1]; R += d[p + 2]; A += d[p + 3]; p += 4; } else if (c === 0xf7) { B += d[p]; G += d[p + 1]; R += d[p + 2]; p += 3; } else if (c === 0xff) A += d[p++]; else { run = (c >> 3) + 1; keep = false; }
    B &= 255; G &= 255; R &= 255; A &= 255; if (keep) { seen[next] = B; seen[next + 1] = G; seen[next + 2] = R; seen[next + 3] = A; next = next + 4 & 255; } while (run-- && q < o.length) { o[q] = B; o[q + 1] = G; o[q + 2] = R; o[q + 3] = A; q += 4; }
  } if (q < o.length) throw new Error('short tile'); return o;
}
