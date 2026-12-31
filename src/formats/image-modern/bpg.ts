// BPG is HEVC with its headers squeezed. The parameter sets are written back out, then the usual decoder does the rest.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { icc, show } from './colour.ts';
import { Hevc, rgba } from './hevc.ts';
import { cap, exif, film, room, type Px } from './kit.ts';

class Bits { b: Bytes; p = 0; constructor(b: Bytes) { this.b = b; } u(n: number) { let v = 0; while (n--) { v = v * 2 + ((this.b[this.p >> 3] ?? 0) >> (7 - (this.p & 7)) & 1); this.p++; } return v; } ue() { let z = 0; while (!this.u(1)) if (++z > 31) throw new Error('damaged'); return 2 ** z - 1 + this.u(z); } }
class Out { s = ''; u(v: number, n: number) { this.s += v.toString(2).padStart(n, '0').slice(-n); return this; } ue(v: number) { const t = (v + 1).toString(2); this.s += '0'.repeat(t.length - 1) + t; return this; }
  nal(type: number): Uint8Array { let s = this.s + '1'; while (s.length % 8) s += '0'; const o = [type << 1, 1]; let z = 0; for (let i = 0; i < s.length; i += 8) { const v = parseInt(s.slice(i, i + 8), 2); if (z >= 2 && v <= 3) { o.push(3); z = 0; } o.push(v); z = v ? 0 : z + 1; } return new Uint8Array(o); } }
/** Main 4:4:4 16, high tier, level 8.5: wide enough for every BPG. */
const level = (o: Out) => o.u(0, 2).u(0, 1).u(4, 5).u(0x08000000 >>> 0, 32).u(0, 4).u(0, 32).u(0, 12).u(255, 8);

function sets(b: Bits, chroma: number, bits: number, w: number, h: number): Uint8Array[] {
  const minCb = b.ue(), diffCb = b.ue(), minTb = b.ue(), diffTb = b.ue(), deep = b.ue(), sao = b.u(1), pcm = b.u(1), P = pcm ? [b.u(4), b.u(4), b.ue(), b.ue(), b.u(1)] : null, smooth = b.u(1), ext = b.u(1), range = ext ? b.u(1) : 0; if (ext) b.u(7); const flags = range ? Array.from({ length: 9 }, () => b.u(1)) : null; if (minCb > 3 || diffCb > 3 || minTb > 3 || diffTb > 3) throw new Error('damaged');
  const cb = 8 << minCb, W = Math.ceil(w / cb) * cb, H = Math.ceil(h / cb) * cb, vps = new Out().u(0, 4).u(3, 2).u(0, 6).u(0, 3).u(1, 1).u(0xffff, 16); level(vps).u(1, 1).ue(1).ue(0).ue(0).u(0, 6).ue(0).u(0, 1).u(0, 1);
  const s = new Out().u(0, 4).u(0, 3).u(1, 1); level(s).ue(0).ue(chroma); if (chroma === 3) s.u(0, 1); const sx = chroma === 1 || chroma === 2 ? 2 : 1, sy = chroma === 1 ? 2 : 1, cx = Math.floor((W - w) / sx), cy = Math.floor((H - h) / sy); s.ue(W).ue(H).u(cx || cy ? 1 : 0, 1); if (cx || cy) s.ue(0).ue(cx).ue(0).ue(cy);
  s.ue(bits - 8).ue(bits - 8).ue(4).u(1, 1).ue(1).ue(0).ue(0).ue(minCb).ue(diffCb).ue(minTb).ue(diffTb).ue(deep).ue(deep).u(0, 1).u(1, 1).u(sao, 1).u(pcm, 1); if (P) s.u(P[0], 4).u(P[1], 4).ue(P[2]).ue(P[3]).u(P[4], 1); s.ue(0).u(0, 1).u(1, 1).u(smooth, 1).u(0, 1).u(range, 1); if (flags) { s.u(1, 1).u(0, 7); for (const f of flags) s.u(f, 1); } return [vps.nal(32), s.nal(33)];
}

/** The decoder can only crop by whole colour samples; the odd last column goes here. */
const cut = (o: Uint8Array, from: number, w: number, h: number) => { if (from === w) return o; if (from < w) throw new Error('damaged'); const q = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) q.set(o.subarray(y * from * 4, (y * from + w) * 4), y * w * 4); return q; };

export async function bpg(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false, 4), a = r.u8(), c = r.u8(), fmt = a >> 5, a1 = a >> 4 & 1, bits = (a & 15) + 8, cs = c >> 4, a2 = c >> 2 & 1, full = !(c >> 1 & 1), anim = c & 1, num = () => { let v = 0, x; do { x = r.u8(); v = v * 128 + (x & 127); } while (x & 128 && v < 2 ** 40); return v; };
  if (fmt > 5 || bits > 14) throw new Error('unknown kind of BPG'); const w = num(), h = num(), len = num(); room(w, h); let period = 100, space = null as ReturnType<typeof icc>, notes: Bytes | null = null;
  if (c >> 3 & 1) { const n = num(), e = r.pos + n; while (r.pos < e) { const tag = num(), l = num(), at = r.pos; if (tag === 1) notes = r.bytes(l); else if (tag === 2) space = icc(r.bytes(l)); else if (tag === 5) { num(); const x = num(), y = num(); if (x && y) period = x * 1000 / y; } r.seek(at + l); } r.seek(e); }
  const chroma = [0, 1, 2, 3, 1, 2][fmt], end = len ? Math.min(b.length, r.pos + len) : b.length, head = (ch: number) => { const n = num(); return sets(new Bits(r.bytes(n)), ch, bits, w, h); }, alphaSets = a1 || a2 ? head(0) : null, main = await Hevc.open(), side = alphaSets ? await Hevc.open() : null;
  try {
    for (const s of head(chroma)) main.push(s); alphaSets?.forEach(s => side!.push(s)); const frames: { rgba: Px; ms: number }[] = [], alphas: Uint8Array[] = [], ms: number[] = [], most = anim ? cap(w, h) : 1; let hold = 1, p = r.pos;
    const gather = (last = false) => { for (const f of main.take(last)) if (frames.length < most) { const mat = [6, 0, 8, 1, 9][cs] ?? 6, px = cut(show(rgba(f, full, mat, fmt > 3), 2 ** bits - 1, space), f.w, w, h); frames.push({ rgba: px, ms: 0 }); } if (side) for (const f of side.take(last)) if (alphas.length < most) { const o = new Uint8Array(w * h); for (let i = 0; i < o.length; i++) o[i] = f.p[0].d[(i / w | 0) * f.p[0].st + i % w] >> bits - 8; alphas.push(o); } };
    const next = (q: number) => { for (; q + 3 < end; q++) if (b[q] === 0 && b[q + 1] === 0 && b[q + 2] === 1) return q; return end; };
    // The first unit has no start code; every later one does.
    while (p < end && frames.length < most) { const q = next(p); let e = q; while (e > p && b[e - 1] === 0) e--; const u = b.slice(p, e); p = q + 3; if (u.length < 3) continue; const type = u[0] >> 1 & 63, layer = (u[0] & 1) << 5 | u[1] >> 3; if (type === 39 && u[2] === 255 && u[3] === 2) { hold = u[5] << 8 | u[6]; continue; } u[1] &= 7; u[0] &= 254; if (type < 32 && !layer && u[2] & 128) { ms.push(period * hold); hold = 1; } (layer && side ? side : main).push(u); if (anim && type < 32) gather(); }
    gather(true); if (!frames.length) throw new Error('the picture is damaged'); frames.forEach((f, i) => { f.ms = ms[i] || period; const m = alphas[i]; if (!m) return; const o = f.rgba; if (!a1) for (let k = 0; k < m.length; k++) { const v = m[k] / 255; o[k * 4] *= v; o[k * 4 + 1] *= v; o[k * 4 + 2] *= v; } else for (let k = 0; k < m.length; k++) { const v = m[k]; o[k * 4 + 3] = v; if (a2 && v) for (let j = 0; j < 3; j++) o[k * 4 + j] = Math.min(255, o[k * 4 + j] * 255 / v); } });
    return film(w, h, frames, { ...exif(notes), ...(bits > 8 ? { 'Colour depth': `${bits} bit` } : {}) });
  } finally { main.close(); side?.close(); }
}
