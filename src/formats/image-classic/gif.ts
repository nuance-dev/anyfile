import { ascii, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, room, type Pic } from './pix.ts';

function lzw(d: Bytes, bits: number, n: number) {
  const out = new Uint8Array(n), pre = new Int16Array(4096), suf = new Uint8Array(4096), st = new Uint8Array(4097), clear = 1 << bits, end = clear + 1; let next = end + 1, w = bits + 1, prev = -1, first = 0, acc = 0, have = 0, p = 0, q = 0; if (bits > 11) bad(); for (let i = 0; i < clear; i++) suf[i] = i;
  while (q < n) {
    while (have < w) { if (p >= d.length) return out; acc |= d[p++] << have; have += 8; } const c = acc & (1 << w) - 1; acc >>>= w; have -= w;
    if (c === clear) { next = end + 1; w = bits + 1; prev = -1; continue; } if (c === end) break; let k = c, s = 0; if (prev < 0) { if (c > end) break; out[q++] = first = c; prev = c; continue; }
    if (c >= next) { if (c > next) break; st[s++] = first; k = prev; } while (k > end) { st[s++] = suf[k]; k = pre[k]; } first = suf[k]; st[s++] = first; while (s && q < n) out[q++] = st[--s];
    if (next < 4096) { pre[next] = prev; suf[next++] = first; if (next === 1 << w && w < 12) w++; } prev = c;
  }
  return out;
}
export function gif(b: Bytes): Pic {
  const r = new Reader(b); if (!/^GIF8[79]a$/.test(r.str(6))) bad(); let w = r.u16(), h = r.u16(); const f = r.u8(); r.skip(2); const table = (n: number) => r.bytes(3 << n), glob = f & 128 ? table((f & 7) + 1) : null;
  const frames: { rgba: Uint8Array; ms: number }[] = []; let gce = { ms: 0, clear: -1, dispose: 0 }, canvas: Uint8Array | null = null, note = '', loops: number | undefined, more = 0, waits = false;
  const blocks = () => { const parts: Bytes[] = []; let n = 0; while (!r.end) { const l = r.u8(); if (!l) break; const c = r.bytes(Math.min(l, r.left)); parts.push(c); n += c.length; } const o = new Uint8Array(n); n = 0; for (const c of parts) { o.set(c, n); n += c.length; } return o; };
  try {
    while (!r.end) {
      const t = r.u8(); if (t === 0x3b) break; if (t === 0) continue;
      if (t === 0x21) { const k = r.u8(), d = blocks(); if (k === 0xf9 && d.length >= 4) gce = { ms: (d[1] | d[2] << 8) * 10, clear: d[0] & 1 ? d[3] : -1, dispose: d[0] >> 2 & 7 }; else if (k === 0xfe && !note) note = ascii(d).replace(/[^\x20-\x7e]+/g, ' ').trim(); else if (k === 0xff && d.length >= 14 && d[11] === 1 && ascii(d, 0, 11) === 'NETSCAPE2.0') loops = d[12] | d[13] << 8; if (k === 1) waits = true; continue; }
      if (t !== 0x2c) { if (frames.length) break; bad(); }
      const x0 = r.u16(), y0 = r.u16(), fw = r.u16(), fh = r.u16(), g = r.u8(), loc = g & 128 ? table((g & 7) + 1) : glob, bits = r.u8(), data = blocks();
      if (!canvas) { if (!w || !h) { w = x0 + fw; h = y0 + fh; } if (fw > w && !x0) w = fw; if (fh > h && !y0) h = fh; canvas = room(w, h); }
      if (!fw || !fh || fw * fh > 1.3e8) continue; if ((frames.length + 1) * canvas.length > 6e8 || frames.length > 5000) { more++; continue; }
      const px = lzw(data, bits, fw * fh), P = loc ?? new Uint8Array(768), before: Uint8Array | null = gce.dispose === 3 ? canvas.slice() : null; let k = 0;
      const line = (y: number) => { const Y = y + y0; for (let x = 0; x < fw; x++, k++) { const c = px[k], X = x + x0; if (c === gce.clear || X >= w || Y >= h) continue; const q = (Y * w + X) * 4; canvas![q] = P[c * 3]; canvas![q + 1] = P[c * 3 + 1]; canvas![q + 2] = P[c * 3 + 2]; canvas![q + 3] = 255; } };
      if (g & 64) for (const [a, s] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = a; y < fh; y += s) line(y); else for (let y = 0; y < fh; y++) line(y);
      frames.push({ rgba: canvas.slice(), ms: gce.ms < 20 ? 100 : gce.ms });
      if (before) canvas = before; else if (gce.dispose === 2) for (let y = y0; y < Math.min(h, y0 + fh); y++) canvas.fill(0, (y * w + Math.min(x0, w)) * 4, (y * w + Math.min(x0 + fw, w)) * 4);
      gce = { ms: 0, clear: -1, dispose: 0 };
    }
  } catch (e) { if (!frames.length) throw e; }
  if (!frames.length) bad('empty'); const secs = frames.reduce((a, x) => a + x.ms, 0) / 1000;
  const repetitions = loops === 0 ? Infinity : loops ?? 0;
  return { w, h, rgba: frames[0].rgba, repetitions, frames: frames.length > 1 ? frames : undefined, pixelated: Math.max(w, h) <= 64, facts: { Frames: frames.length > 1 ? frames.length : undefined, Length: frames.length > 1 ? `${secs.toFixed(1)} s` : undefined, Plays: frames.length > 1 ? loops === undefined ? 'Once' : loops ? `${loops + 1} times` : 'Forever' : undefined, Comment: note.slice(0, 200) || undefined, 'Left out': more ? `The last ${more} frames` : undefined } };
}
