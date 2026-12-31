// MPEG audio layers 1 and 2, which browsers left out. The shape of the arithmetic follows minimp3 (CC0).
import type { Bytes } from '../../core/types.ts';
import { mpeg } from './meta.ts';
import { Sink } from './sound.ts';

const CODES = [0, 17, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 0, 17, 18, 3, 19, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16, 0, 17, 18, 3, 19, 4, 5, 16, 0, 17, 18, 16, 0, 17, 18, 19, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 17, 18, 3, 19, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const DEQ = [3, 7, 15, 31, 63, 127, 255, 511, 1023, 2047, 4095, 8191, 16383, 32767, 65535, 3, 5, 9].flatMap(x => [9.53674316e-7 / x, 7.56931807e-7 / x, 6.00777173e-7 / x]);
const SEC = [10.19000816, .50060302, .50241929, 3.40760851, .50547093, .52249861, 2.05778098, .51544732, .56694406, 1.4841646, .53104258, .6468218, 1.16943991, .55310392, .7881546, .97256821, .58293498, 1.06067765, .83934963, .62250412, 1.72244716, .74453628, .67480832, 5.10114861];
const WIN = [-1, 26, -31, 208, 218, 401, -519, 2063, 2000, 4788, -5517, 7134, 5959, 35640, -39336, 74992, -1, 24, -35, 202, 222, 347, -581, 2080, 1952, 4425, -5879, 7640, 5288, 33791, -41176, 74856, -1, 21, -38, 196, 225, 294, -645, 2087, 1893, 4063, -6237, 8092, 4561, 31947, -43006, 74630, -1, 19, -41, 190, 227, 244, -711, 2085, 1822, 3705, -6589, 8492, 3776, 30112, -44821, 74313, -1, 17, -45, 183, 228, 197, -779, 2075, 1739, 3351, -6935, 8840, 2935, 28289, -46617, 73908, -1, 16, -49, 176, 228, 153, -848, 2057, 1644, 3004, -7271, 9139, 2037, 26482, -48390, 73415, -2, 14, -53, 169, 227, 111, -919, 2032, 1535, 2663, -7597, 9389, 1082, 24694, -50137, 72835, -2, 13, -58, 161, 224, 72, -991, 2001, 1414, 2330, -7910, 9592, 70, 22929, -51853, 72169, -2, 11, -63, 154, 221, 36, -1064, 1962, 1280, 2006, -8209, 9750, -998, 21189, -53534, 71420, -2, 10, -68, 147, 215, 2, -1137, 1919, 1131, 1692, -8491, 9863, -2122, 19478, -55178, 70590, -3, 9, -73, 139, 208, -29, -1210, 1870, 970, 1388, -8755, 9935, -3300, 17799, -56778, 69679, -3, 8, -79, 132, 200, -57, -1283, 1817, 794, 1095, -8998, 9966, -4533, 16155, -58333, 68692, -4, 7, -85, 125, 189, -83, -1356, 1759, 605, 814, -9219, 9959, -5818, 14548, -59838, 67629, -4, 7, -91, 117, 177, -106, -1428, 1698, 402, 545, -9416, 9916, -7154, 12980, -61289, 66494, -5, 6, -97, 111, 163, -127, -1498, 1634, 185, 288, -9585, 9838, -8540, 11455, -62684, 65290];

function dct(g: Float32Array, at: number, n: number) {
  const t = new Float32Array(32);
  for (let k = 0; k < n; k++) {
    let y = at + k;
    for (let i = 0; i < 8; i++) { const a = g[y + i * 18], b = g[y + (15 - i) * 18], c = g[y + (16 + i) * 18], d = g[y + (31 - i) * 18], t0 = a + d, t1 = b + c, t2 = (b - c) * SEC[3 * i], t3 = (a - d) * SEC[3 * i + 1]; t[i] = t0 + t1; t[i + 8] = (t0 - t1) * SEC[3 * i + 2]; t[i + 16] = t3 + t2; t[i + 24] = (t3 - t2) * SEC[3 * i + 2]; }
    for (let i = 0; i < 32; i += 8) {
      let x0 = t[i], x1 = t[i + 1], x2 = t[i + 2], x3 = t[i + 3], x4 = t[i + 4], x5 = t[i + 5], x6 = t[i + 6], x7 = t[i + 7], xt = x0 - x7; x0 += x7; x7 = x1 - x6; x1 += x6; x6 = x2 - x5; x2 += x5; x5 = x3 - x4; x3 += x4; x4 = x0 - x3; x0 += x3; x3 = x1 - x2; x1 += x2;
      t[i] = x0 + x1; t[i + 4] = (x0 - x1) * .70710677; x5 += x6; x6 = (x6 + x7) * .70710677; x7 += xt; x3 = (x3 + x4) * .70710677; x5 -= x7 * .198912367; x7 += x5 * .382683432; x5 -= x7 * .198912367; x0 = xt - x6; xt += x6;
      t[i + 1] = (xt + x7) * .50979561; t[i + 2] = (x4 + x3) * .54119611; t[i + 3] = (x0 - x5) * .60134488; t[i + 5] = (x0 + x5) * .89997619; t[i + 6] = (x4 - x3) * 1.30656302; t[i + 7] = (xt - x7) * 2.56291556;
    }
    for (let i = 0; i < 7; i++, y += 72) { g[y] = t[i]; g[y + 18] = t[16 + i] + t[24 + i] + t[25 + i]; g[y + 36] = t[8 + i] + t[9 + i]; g[y + 54] = t[17 + i] + t[24 + i] + t[25 + i]; }
    g[y] = t[7]; g[y + 18] = t[23] + t[31]; g[y + 36] = t[15]; g[y + 54] = t[31];
  }
}
const pair = (z: Float32Array, o: number) => (z[o + 896] - z[o]) * 29 + (z[o + 64] + z[o + 832]) * 213 + (z[o + 768] - z[o + 128]) * 459 + (z[o + 192] + z[o + 704]) * 2037 + (z[o + 640] - z[o + 256]) * 5153 + (z[o + 320] + z[o + 576]) * 6574 + (z[o + 512] - z[o + 384]) * 37489 + z[o + 448] * 75038;
const pair2 = (z: Float32Array, o: number) => z[o + 896] * 104 + z[o + 768] * 1567 + z[o + 640] * 9727 + z[o + 512] * 64019 - z[o + 384] * 9975 - z[o + 256] * 45 + z[o + 128] * 146 - z[o] * 5;
/** Two time slots, 64 samples a channel. */
function synth(g: Float32Array, x: number, L: Float32Array, R: Float32Array, p: number, z: Float32Array, lin: number) {
  const S = 1 / 32768, y = x + 576, zl = lin + 960;
  z[zl + 60] = g[x + 288]; z[zl + 61] = g[y + 288]; z[zl + 62] = g[x]; z[zl + 63] = g[y]; z[zl + 124] = g[x + 289]; z[zl + 125] = g[y + 289]; z[zl + 126] = g[x + 1]; z[zl + 127] = g[y + 1];
  const l = lin + 60; R[p] = pair(z, l + 1) * S; R[p + 16] = pair2(z, l + 3) * S; R[p + 32] = pair(z, l + 65) * S; R[p + 48] = pair2(z, l + 67) * S; L[p] = pair(z, l) * S; L[p + 16] = pair2(z, l + 2) * S; L[p + 32] = pair(z, l + 64) * S; L[p + 48] = pair2(z, l + 66) * S;
  const a = [0, 0, 0, 0], b = [0, 0, 0, 0]; let w = 0;
  for (let i = 14; i >= 0; i--) {
    const q = zl + 4 * i; z[q] = g[x + 18 * (31 - i)]; z[q + 1] = g[y + 18 * (31 - i)]; z[q + 2] = g[x + 1 + 18 * (31 - i)]; z[q + 3] = g[y + 1 + 18 * (31 - i)]; z[q + 64] = g[x + 1 + 18 * (1 + i)]; z[q + 65] = g[y + 1 + 18 * (1 + i)]; z[q - 62] = g[x + 18 * (1 + i)]; z[q - 61] = g[y + 18 * (1 + i)];
    a.fill(0); b.fill(0); for (let k = 0; k < 8; k++) { const w0 = WIN[w++], w1 = WIN[w++], v = q - k * 64, u = q - (15 - k) * 64; for (let j = 0; j < 4; j++) { b[j] += z[v + j] * w1 + z[u + j] * w0; a[j] += k & 1 ? z[u + j] * w1 - z[v + j] * w0 : z[v + j] * w0 - z[u + j] * w1; } }
    R[p + 15 - i] = a[1] * S; R[p + 17 + i] = b[1] * S; L[p + 15 - i] = a[0] * S; L[p + 17 + i] = b[0] * S; R[p + 47 - i] = a[3] * S; R[p + 49 + i] = b[3] * S; L[p + 47 - i] = a[2] * S; L[p + 49 + i] = b[2] * S;
  }
}

/** Layers 1 and 2 of a whole file. Damaged frames are stepped over. */
export function layers12(b: Bytes, from = 0): { sink: Sink; kbps: number } {
  const g = new Float32Array(1152), state = new Float32Array(960), lins = new Float32Array(960 + 64 * 14), alloc = new Uint8Array(64), code = new Uint8Array(64), scf = new Float32Array(192); let sink: Sink | null = null, o = from, bytes = 0;
  while (o + 4 < b.length) {
    const h = mpeg(b, o); if (!h || h.layer === 3 || o + h.size > b.length || sink && h.rate !== sink.rate) { o++; continue; } sink ??= new Sink(h.rate);
    let bit = (o + 4 + (b[o + 1] & 1 ? 0 : 2)) * 8; const end = (o + h.size) * 8, get = (n: number) => { if (!n || bit + n > end) { bit += n; return 0; } const p = bit >> 3, v = (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) << (bit & 7) >>> 32 - n; bit += n; return v; };
    const one = h.layer === 1, mode = b[o + 3] >> 6, k0 = h.kbps >> (mode === 3 ? 0 : 1), sr = b[o + 2] >> 2 & 3; let bands = 32, table = [[76, 4, 32]];
    if (!one) { if (h.low) { table = [[60, 4, 4], [44, 3, 7], [44, 2, 19]]; bands = 30; } else if (k0 < 56) { table = [[44, 4, 2], [44, 3, 10]]; bands = sr === 2 ? 12 : 8; } else { table = [[0, 4, 3], [16, 4, 8], [32, 3, 12], [40, 2, 7]]; bands = k0 >= 96 && sr !== 1 ? 30 : 27; } }
    const both = Math.min(bands, mode === 3 ? 0 : mode === 1 ? ((b[o + 3] >> 4 & 3) << 2) + 4 : 32);
    for (let i = 0, k = 0, n = 0, w = 0, tab = 0; i < bands; i++) { if (i === k) { [tab, w] = table[n]; k += table[n++][2]; } let a = CODES[tab + get(w)]; alloc[2 * i] = a; if (i < both) a = CODES[tab + get(w)]; alloc[2 * i + 1] = both ? a : 0; }
    for (let i = 0; i < 2 * bands; i++) code[i] = alloc[i] ? one ? 2 : get(2) : 6;
    for (let i = 0, p = 0; i < 2 * bands; i++) { let s = 0; const a = alloc[i], mask = a ? 4 + (19 >> code[i] & 3) : 0; for (let m = 4; m; m >>= 1) { if (mask & m) { const v = get(6); s = DEQ[a * 3 - 6 + v % 3] * (2097152 >>> Math.floor(v / 3)); } scf[p++] = s; } }
    for (let i = both; i < bands; i++) alloc[2 * i + 1] = 0;
    const L = new Float32Array(h.samples), R = new Float32Array(h.samples), size = one ? 1 : 3; let slot = 0, out = 0;
    for (let igr = 0, i = 0; i < 3; i++) {
      for (let j = 0; j < 4; j++) for (let s = 0; s < 2 * bands; s++) { const a = alloc[s]; if (!a) continue; const d = (s & 1) * 576 + (s >> 1) * 18 + slot + j * size; if (a < 17) { const half = (1 << a - 1) - 1; for (let k = 0; k < size; k++) g[d + k] = get(a) - half; } else { const mod = (2 << a - 17) + 1; let c = get(mod + 2 - (mod >> 3)); for (let k = 0; k < size; k++) { g[d + k] = c % mod - (mod >> 1); c = Math.floor(c / mod); } } }
      slot += size * 4; if (slot < 12) continue; slot = 0;
      for (let s = both; s < bands; s++) for (let k = 0; k < 12; k++) g[576 + s * 18 + k] = g[s * 18 + k];
      for (let s = 0; s < bands; s++) for (let k = 0; k < 12; k++) { g[s * 18 + k] *= scf[s * 6 + igr]; g[576 + s * 18 + k] *= scf[s * 6 + 3 + igr]; }
      dct(g, 0, 12); dct(g, 576, 12); lins.set(state); lins.fill(0, 960); for (let k = 0; k < 12; k += 2) synth(g, k, L, R, out + 32 * k, lins, k * 64); state.set(lins.subarray(768, 1728)); out += 384; g.fill(0); igr++;
    }
    bytes += h.size; o += h.size; if (!sink.push(h.ch === 1 ? [L] : [L, R])) break;
  }
  if (!sink?.n) throw new Error('No sound in this file'); return { sink, kbps: bytes * 8 / sink.seconds / 1000 };
}
