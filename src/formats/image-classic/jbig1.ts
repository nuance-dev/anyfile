import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, room, type Pic } from './pix.ts';

// ITU-T T.82. Tables 19 to 22 of the standard, two bits an entry: which pixels the smaller picture already decides.
const DP = 'KqqqqqqqqqoqqqqqqqqqqiqqqqqqqqqqCqqqqqqqqqoqqqqqCqqqqiIqqqoiqqqqCqqqqqqqqqkiCqqqqqqqqqqqqqqqqqAAKqqqqgqqpVWqqqqqqqqVVSqqpVWqqqWpKqqqqiqqqqoKqqqgiqqqqiqqpVWqqqqSWqqqpqoKqqaKqqqqCiqqqoAqqqoACqqpiqqqqlqqqqmqqqqpqlqqqYIKqqqgCqqqiIKqqooCqqqgCqqqCgqqqZmiqqqqAqqqqqpqqqqqqqoqqmqqKqpaqqqqqqoqqmqqKqpaqqpaqqoIqlVVCCpVVQqqlqpKqqVqKqpaqgqqmqqqqqioqgqlqoqqmqqCCqqqgCqqqKAKqqaKKqlVoiqlmqAKppqgqqqqggqqoKAKqqaoiqqqiKKqpqiKqqAAiqqmqqKqqaCoqakqqqVaKqpaqqmaqgCmmqiAAACqqiqqoACgqqqqoJaqqoqqmlqKqqZqoAqlmiqqqaqKqqqKAqqVaiAKqqCgpqqqoiqlWqqKqqCqiqqmqqKqqaAKqqoIaqqooqKqqqCgqqqoqqqqqqKqqaqqqqmoqKqqqqqqqqCiqqmIqKqqoKiqqqqqVVWqqlVVKqqVVaqqqqqqqlVVKqqqqiqqmqqqqqqCCqpVVaqiqllqqqqmoKKqVSqqmqqqqqhiqiqkaqAKqqmKqqWVUiqpVaiCqqoIqqqmogqqpaAKqqaqiqqmqqKqpqCKqWWqpqqpmpKqqaqqqpmmWqqqpVqqKqqgqqmgAqqpAABVVSqqmqqKqqZVqiqmWgqqqqqqqpZqgiqlVaoKqZqKCqVVogqqWaAKqpqqCqqlgiqlVaCqqVpWqqqVqqKqpKgKqqqmiqqmqqKqpaqgqqmqiqqqpmqqqqAAqqWgAKqlqqKqpaqoqqmqqKqpqqqqqqqgqqmqqKqpqqqqqqqoqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqKqpqqqqqqqqqqqKqpqqoqqmqqqqqqqKqpqqqVZoAiqWqoKqqqqqoAAlVWAAJVVoAqlWoKqlqqqaqoqqCqpaqCqpaqAAJVVoAqlWqiKqZqIiJmZqZWogACKVZqqpqqioqqmqiqqaqqqqqqqoiCmZallqCAAAFVVAABVVaAApVWgqKWpqqqqqoqqmqqqaqoqIhpmSoAAlVUqqmqqIBBlRaCopamqqqqqqpWqgKqKqpqqoqqmoAClVQiAWZWioKaloKSloaimqaKqpqqiqqqqqqioqamqqKqpoKKlpoiomamgqKWpqqqqqqqqqqoqqmqqKqpqqqqqqqoqqmqqKqpqqqpWqgKqqqqqqqKqpqVZoAilqqCqKqpqqqWmoKKpmqiKoRqkSooqmmqmqqKqqZWogAgKWVqlWqAKoAqlWqqKqpqqqqqqooqmmqoKqlqqpqqiqiqqaqiqqaqqqqqqqqKqpqVWoAKqqqqqKqpqqoqqmqqqqqqqAABVVaqqqqqKqpqqoiqmaoqqmqqlpqCioSqkaqpaqgqaqoqqoqqmqqhqqSqqqKqpqVWoAKiKqZqqqqqqqqKqpqqAqpWqoqqmpVqgCqBapQqqqqqqqqqqqqqqqqqqqqqqqqKqpqqqqqqqqqqqqqiqqSqqaqqqqqqqqqqqqoqqmqqqqqqqqqqqqoqqmqqqVqoCogCmVaaVooCmqqKqISpkaoqqmqqqqqqqohqmSqWqoKqqqqqqqaWooKqGqpKqpqqipZWggKiKqZqqqqqqqqqqqqiqqaqqoqqmqqqqqqqIqpmqqqqqqqKqpqqoqqmqqqqqpVqgCoqqmqqlqqCqoiqmaqqqqqqaqoqqqgCqVaqAqpWqWqoKoiqmaqqqqqqlWqAKoCClZahqqSqqqqqqqqCqpaiKqZqqqqqqqqKqpqqoqqmqoKqlqlKqBqqoqqmqqqqqqqKqpqqoqqmqqKqpqqqqqqqoqqmqqKqpqqqqqqqqqqoAAFVVAABVVYAAlVUqqmqqAABVVaqqqqqaqoqqqiqqaqAApVWqCKpZIQBkVaoIqlmKqpqqoiqmaqaKopqqqKqpoAClVQiAWZWqqKqpqgKqVqigqaWqoqqmqqKqpqqqqqqqIKplqgSqUYqImpmqCKpZpVqgCqWKoJqqqqqqqqiqqaqqqqqaqoqqogCmVaaKopqgAKVVkiqGaqiAqZWgqqWqoKClpaigqaWqqqqqqqCqpaiAqZWqCqpaAABVVaqqqqqqoKqlpaKgpqqoqqmqqqqqqqCqpaZmoiKqqqqqqqqqqqqoqqmqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
const unpack = (b: Bytes) => { const o = new Uint8Array(6912); for (let i = 0; i < 6912; i++) o[i] = b[i >> 2] >> 6 - (i & 3) * 2 & 3; return o; };
// Table 24, the adaptive coder: size of the rare interval, next state after a rare and a common symbol, swap.
const T = '5a1d,1,1,1 2586,14,2 1114,16,3 080b,18,4 03d8,20,5 01da,23,6 00e5,25,7 006f,28,8 0036,30,9 001a,33,10 000d,35,11 0006,9,12 0003,10,13 0001,12,13 5a7f,15,15,1 3f25,36,16 2cf2,38,17 207c,39,18 17b9,40,19 1182,42,20 0cef,43,21 09a1,45,22 072f,46,23 055c,48,24 0406,49,25 0303,51,26 0240,52,27 01b1,54,28 0144,56,29 00f5,57,30 00b7,59,31 008a,60,32 0068,62,33 004e,63,34 003b,32,35 002c,33,9 5ae1,37,37,1 484c,64,38 3a0d,65,39 2ef1,67,40 261f,68,41 1f33,69,42 19a8,70,43 1518,72,44 1177,73,45 0e74,74,46 0bfb,75,47 09f8,77,48 0861,78,49 0706,79,50 05cd,48,51 04de,50,52 040f,50,53 0363,51,54 02d4,52,55 025c,53,56 01f8,54,57 01a4,55,58 0160,56,59 0125,57,60 00f6,58,61 00cb,59,62 00ab,61,63 008f,61,32 5b12,65,65,1 4d04,80,66 412c,81,67 37d8,82,68 2fe8,83,69 293c,84,70 2379,86,71 1edf,87,72 1aa9,87,73 174e,72,74 1424,72,75 119c,74,76 0f6b,74,77 0d51,75,78 0bb6,77,79 0a40,77,48 5832,80,81,1 4d1c,88,82 438e,89,83 3bdd,90,84 34ee,91,85 2eae,92,86 299a,93,87 2516,86,71 5570,88,89,1 4ca9,95,90 44d9,96,91 3e22,97,92 3824,99,93 32b4,99,94 2e17,93,86 56a8,95,96,1 4f46,101,97 47e5,102,98 41cf,103,99 3c3d,104,100 375e,99,93 5231,105,102 4c0f,106,103 4639,107,104 415e,103,99 5627,105,106,1 50e7,108,107 4b85,109,103 5597,110,109 504f,111,107 5a10,110,111,1 5522,112,109 59eb,112,111,1'.split(' ').map(s => s.split(','));
const Q = Uint16Array.from(T, t => parseInt(t[0], 16)), NL = Uint8Array.from(T, t => +t[1]), NM = Uint8Array.from(T, t => +t[2]), SW = Uint8Array.from(T, t => +(t[3] ?? 0));
class QM {
  c = 0; a = 0x10000; ct = 0; p: number; b: Bytes; e: number;
  constructor(b: Bytes, p: number, e: number) { this.b = b; this.p = p; this.e = e; this.byte(); this.c *= 256; this.byte(); this.c *= 256; this.byte(); }
  byte() { let v = 0; if (this.p < this.e) { v = this.b[this.p++]; if (v === 255) this.p++; } this.c = this.c + v * 256; this.ct = 8; }
  bit(cx: Uint8Array, i: number) {
    let s = cx[i] >> 1, m = cx[i] & 1, d: number; const q = Q[s]; this.a -= q; const hi = Math.floor(this.c / 65536);
    if (hi < this.a) { if (this.a >= 0x8000) return m; if (this.a < q) { d = m ^ 1; m ^= SW[s]; s = NL[s]; } else { d = m; s = NM[s]; } }
    else { this.c -= this.a * 65536; if (this.a < q) { d = m; s = NM[s]; } else { d = m ^ 1; m ^= SW[s]; s = NL[s]; } this.a = q; }
    do { if (!this.ct) this.byte(); this.a *= 2; this.c *= 2; this.ct--; } while (this.a < 0x8000); cx[i] = s << 1 | m; return d;
  }
}
interface Part { s: number; d: number; p: number; at: number; end: number; reset: boolean; moves: [number, number, number][] }
interface Layer { w: number; h: number; px: Uint8Array; S: number; cx: Uint8Array; tx: number; ty: number; lntp: number }
export function jbig(b: Bytes): Pic {
  const r = new Reader(b, false), DL = r.u8(), D = r.u8(), P = r.u8(); r.skip(1); const W = r.u32(); let H = r.u32(); const L0 = r.u32(); r.skip(2); const order = r.u8(), opt = r.u8(); if (DL > D || D > 20 || !P || P > 64 || !W || !L0 || W > 1e6 || order > 15) bad();
  if (DL) bad('only the finer half of a picture'); let dp = unpack(Uint8Array.from(atob(DP), c => c.charCodeAt(0))); if ((opt & 6) === 6 && !(opt & 1)) dp = unpack(r.bytes(1728));
  if (opt & 32 || H === 0xffffffff) for (let i = r.pos; i + 5 < b.length; i++) if (b[i] === 255) { if (b[i + 1] === 5) { H = Math.min(H, r.v.getUint32(i + 2)); break; } i++; }
  if (!H || W * H > 1.3e8 || W * H > b.length * 60000 + 65536) bad(`impossible size ${W} x ${H}`); const low = 2 ** D, S = Math.ceil(Math.ceil(H / low) / L0), parts: Part[] = [], next = { x: 0 };
  const loops = ({ 0: 'pds', 2: 'dps', 3: 'dsp', 4: 'spd', 5: 'psd', 6: 'sdp' } as Record<number, string>)[order & 7] ?? bad('order'), size = { s: S, d: D + 1, p: P } as Record<string, number>; if (S * (D + 1) * P > 1e6) bad(); let p = r.pos;
  for (let i = 0; i < size[loops[0]]; i++) for (let j = 0; j < size[loops[1]]; j++) for (let k = 0; k < size[loops[2]]; k++) {
    const v = { [loops[0]]: i, [loops[1]]: j, [loops[2]]: k }, q: Part = { s: v.s, d: order & 8 ? D - v.d : v.d, p: v.p, at: 0, end: 0, reset: false, moves: [] }; if (p >= b.length) continue;
    for (;;) { if (b[p] !== 255) break; const m = b[p + 1]; if (m === 6) { q.moves.push([r.v.getUint32(p + 2), r.v.getInt8(p + 6), b[p + 7]]); p += 8; } else if (m === 7) p += 6 + r.v.getUint32(p + 2); else if (m === 5) p += 6; else break; }
    q.at = p; while (p + 1 < b.length && !(b[p] === 255 && b[p + 1])) p += b[p] === 255 ? 2 : 1; q.end = p; q.reset = b[p + 1] === 3; p += 2; parts.push(q);
  }
  void next; const planes: Layer[] = [];
  for (let pl = 0; pl < P; pl++) { let under: Layer | null = null;
    for (let d = 0; d <= D; d++) {
      const f = 2 ** (D - d), w = Math.ceil(W / f), h = Math.ceil(H / f), up = 260, X = 130, Sd = w + 260, l: Layer = { w, h, S: Sd, px: new Uint8Array(Sd * (h + up + 1)), cx: new Uint8Array(4096), tx: 0, ty: 0, lntp: 1 }, a = l.px, L = L0 * 2 ** d;
      for (const q of parts) if (q.p === pl && q.d === d) {
        const y0 = q.s * L, y1 = Math.min(h, y0 + L), z = new QM(b, q.at, q.end); let tp = false;
        for (let y = y0; y < y1; y++) {
          for (const m of q.moves) if (m[0] === y - y0) { l.tx = m[1]; l.ty = m[2]; } const o = (y + up) * Sd + X, A = l.tx || l.ty ? -l.ty * Sd - l.tx : d ? -Sd - 1 : -Sd + 2; if (l.ty === 0 && l.tx <= 0 && (l.tx || l.ty)) bad();
          if (!under) { const two = opt & 64;
            if (opt & 8) { const same = z.bit(l.cx, two ? 0x195 : 0xe5); l.lntp = same ? l.lntp : l.lntp ^ 1; if (!l.lntp) { a.copyWithin(o, o - Sd, o - Sd + w); continue; } }
            for (let x = 0, i = o; x < w; x++, i++) { const u = i - Sd, c = two ? a[u - 3] << 9 | a[u - 2] << 8 | a[u - 1] << 7 | a[u] << 6 | a[u + 1] << 5 | a[i + A] << 4 | a[i - 4] << 3 | a[i - 3] << 2 | a[i - 2] << 1 | a[i - 1] : a[u - Sd - 1] << 9 | a[u - Sd] << 8 | a[u - Sd + 1] << 7 | a[u - 2] << 6 | a[u - 1] << 5 | a[u] << 4 | a[u + 1] << 3 | a[i + A] << 2 | a[i - 2] << 1 | a[i - 1]; a[i] = z.bit(l.cx, c); }
          } else {
            const g: Uint8Array = under.px, G: number = under.S, Y = y >> 1, last = Math.min(under.h, (q.s + 1) * L / 2) - 1, o1 = (Y + up) * G + X, o0 = o1 - G, o2 = Y >= last ? o1 : o1 + G, odd = y & 1; if (!odd) tp = !!(opt & 16) && !z.bit(l.cx, 3 << 10 | 0x3f);
            for (let x = 0, i = o; x < w; x++, i++) { const k = x >> 1, u = i - Sd, m = o1 + k, n = o0 + k, s = o2 + k, c = g[m];
              if (tp && g[m - 1] === c && g[m + 1] === c && g[n - 1] === c && g[n] === c && g[n + 1] === c && g[s - 1] === c && g[s] === c && g[s + 1] === c) { a[i] = c; continue; }
              const ph = odd << 1 | x & 1;
              if (opt & 4) { const e = g[n - 1] | g[n] << 1 | g[m - 1] << 2 | c << 3, h0 = i - (x & 1) - odd * Sd, t = h0 - Sd; let j = e | a[t - 1] << 4 | a[t] << 5 | a[t + 1] << 6 | a[h0 - 1] << 7; if (ph) j |= a[h0] << 8; if (ph > 1) j |= a[h0 + 1] << 9 | a[h0 + Sd - 1] << 10; if (ph > 2) j |= a[h0 + Sd] << 11; const v = dp[(ph === 0 ? 0 : ph === 1 ? 256 : ph === 2 ? 768 : 2816) + j]; if (v < 2) { a[i] = v; continue; } }
              const z0 = x & 1 ? 0 : -1; a[i] = z.bit(l.cx, ph << 10 | g[m + z0] << 9 | g[m + z0 + 1] << 8 | g[s + z0] << 7 | g[s + z0 + 1] << 6 | a[u - Sd] << 5 | a[i + A] << 4 | a[u] << 3 | a[u + 1] << 2 | a[i - 2] << 1 | a[i - 1]); }
          }
        }
        if (q.reset) { l.cx.fill(0); l.tx = l.ty = 0; l.lntp = 1; }
      }
      under = l;
    }
    planes.push(under!); }
  const o = room(W, H), max = 2 ** Math.min(P, 24) - 1; for (let y = 0, q = 0; y < H; y++) for (let x = 0; x < W; x++, q += 4) { let v = 0, g = 0; for (let k = 0; k < Math.min(P, 24); k++) { g ^= planes[k].px[(y + 260) * planes[k].S + 130 + x]; v = v * 2 + g; } const c = P === 1 ? v ? 0 : 255 : Math.round(v / max * 255); o[q] = o[q + 1] = o[q + 2] = c; o[q + 3] = 255; }
  return { w: W, h: H, rgba: o, facts: { Colours: P === 1 ? 'Black and white' : `${2 ** Math.min(P, 24)} greys` } };
}
