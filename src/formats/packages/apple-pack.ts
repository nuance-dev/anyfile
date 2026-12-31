// The packers only Apple uses: LZFSE, LZVN and ADC. Written from the published descriptions of the streams.
import type { Bytes } from '../../core/types.ts';

const bad = () => new Error('The packed data is damaged.');
export function adc(b: Bytes, max: number): Uint8Array {
  const out = new Uint8Array(max); let p = 0, n = 0;
  while (p < b.length && n < max) { const c = b[p++]; if (c & 0x80) { const l = Math.min((c & 0x7f) + 1, max - n); out.set(b.subarray(p, p + l), n); p += l; n += l; continue; } let l: number, d: number; if (c & 0x40) { l = (c & 0x3f) + 4; d = b[p] << 8 | b[p + 1]; p += 2; } else { l = (c >> 2) + 3; d = (c & 3) << 8 | b[p++]; } if (d >= n) throw bad(); for (; l && n < max; l--, n++) out[n] = out[n - d - 1]; }
  return out.subarray(0, n);
}

export function lzvn(b: Bytes, out: Uint8Array, n0 = 0, end = out.length): number {
  let p = 0, n = n0, d = 0; const lit = (l: number) => { if (p + l > b.length) throw bad(); for (; l && n < end; l--) out[n++] = b[p++]; }, copy = (m: number) => { if (!d || d > n) throw bad(); for (; m && n < end; m--, n++) out[n] = out[n - d]; };
  while (p < b.length && n < end) {
    const c = b[p++];
    if (c >= 0xf0) copy(c === 0xf0 ? b[p++] + 16 : c & 15); else if (c >= 0xe0) lit(c === 0xe0 ? b[p++] + 16 : c & 15);
    else if (c >= 0xa0 && c < 0xc0) { const x = b[p] | b[p + 1] << 8; p += 2; lit(c >> 3 & 3); d = x >> 2; copy(((c & 7) << 2 | x & 3) + 3); }
    else if (c === 6) break; else if (c === 0x0e || c === 0x16) continue; else if ((c & 0xf0) === 0x70 || (c & 0xf0) === 0xd0) throw bad();
    else { const l = c >> 6, m = (c >> 3 & 7) + 3, k = c & 7; if (k === 7) { d = b[p] | b[p + 1] << 8; p += 2; } else if (k !== 6) d = k << 8 | b[p++]; else if (l === 0) throw bad(); lit(l); copy(m); }
  }
  return n;
}

const LX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 5, 8], LB = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20, 28, 60], MX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 5, 8, 11], MB = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 24, 56, 312];
const DX = Array.from({ length: 64 }, (_, i) => i >> 2), DB = DX.reduce((a, x) => [...a, a[a.length - 1] + (1 << x)], [0]).slice(0, 64), NB = [2, 3, 2, 5, 2, 3, 2, 8, 2, 3, 2, 5, 2, 3, 2, 14, 2, 3, 2, 5, 2, 3, 2, 8, 2, 3, 2, 5, 2, 3, 2, 14], NV = [0, 2, 1, 4, 0, 3, 1, 0, 0, 2, 1, 5, 0, 3, 1, 0, 0, 2, 1, 6, 0, 3, 1, 0, 0, 2, 1, 7, 0, 3, 1, 0];
interface Table { k: Uint8Array; sym: Uint8Array; delta: Int32Array }
function table(freq: number[], states: number): Table { const t = { k: new Uint8Array(states), sym: new Uint8Array(states), delta: new Int32Array(states) }; let at = 0; freq.forEach((f, i) => { if (!f) return; if (at + f > states) throw bad(); const k = Math.clz32(f) - Math.clz32(states), j0 = (2 * states >> k) - f; for (let j = 0; j < f; j++, at++) { t.sym[at] = i; if (j < j0) { t.k[at] = k; t.delta[at] = (f + j << k) - states; } else { t.k[at] = k - 1; t.delta[at] = j - j0 << k - 1; } } }); return t; }

export function lzfse(b: Bytes, max: number): Uint8Array {
  const out = new Uint8Array(max), v = new DataView(b.buffer, b.byteOffset, b.byteLength); let p = 0, n = 0;
  while (p + 4 <= b.length && n < max) {
    const m = v.getUint32(p, true); if (m === 0x24787662) break; const raw = v.getUint32(p + 4, true); if (n + raw > max) throw bad();
    if (m === 0x2d787662) { out.set(b.subarray(p + 8, p + 8 + raw), n); n += raw; p += 8 + raw; continue; }
    if (m === 0x6e787662) { const k = v.getUint32(p + 8, true); if (lzvn(b.subarray(p + 12, p + 12 + k), out, n, n + raw) !== n + raw) throw bad(); n += raw; p += 12 + k; continue; }
    if (m !== 0x32787662) throw bad();
    const [a, c, e] = [0, 1, 2].map(i => v.getBigUint64(p + 8 + i * 8, true)), f = (x: bigint, at: number, k: number) => Number(x >> BigInt(at) & (1n << BigInt(k)) - 1n), nLit = f(a, 0, 20), litBytes = f(a, 20, 20), nMatch = f(a, 40, 20), litBits = f(a, 60, 3) - 7, st = [0, 10, 20, 30].map(i => f(c, i, 10)), lmdBytes = f(c, 40, 20), lmdBits = f(c, 60, 3) - 7, head = f(e, 0, 32); let ls = f(e, 32, 10), ms = f(e, 42, 10), ds = f(e, 52, 10);
    if (p + head + litBytes + lmdBytes > b.length) throw bad(); const freq: number[] = []; if (head > 32) { let q = p + 32, acc = 0, have = 0; for (let i = 0; i < 360; i++) { while (have < 14 + 8 && q < p + head) { acc |= b[q++] << have; have += 8; } const s = acc & 31, k = NB[s]; freq.push(k === 8 ? 8 + (acc >> 4 & 15) : k === 14 ? 24 + (acc >> 4 & 1023) : NV[s]); acc >>>= k; have -= k; } } else throw bad();
    const L = table(freq.slice(0, 20), 64), M = table(freq.slice(20, 40), 64), D = table(freq.slice(40, 104), 256), T = table(freq.slice(104), 1024); p += head; if (ls > 63 || ms > 63 || ds > 255) throw bad();
    // Both streams are read from the end backwards.
    let at = (p + litBytes) * 8 + litBits; const pull = (k: number) => { at -= k; const i = at >> 3; return ((b[i] | b[i + 1] << 8 | b[i + 2] << 16 | (b[i + 3] ?? 0) << 24) >>> (at & 7)) & (1 << k) - 1; };
    const lits = new Uint8Array(nLit + 4); for (let i = 0; i < nLit; i++) { const j = i & 3, s = st[j]; lits[i] = T.sym[s]; st[j] = T.delta[s] + pull(T.k[s]); } p += litBytes; if (at < 0) throw bad();
    at = (p + lmdBytes) * 8 + lmdBits; let d = 0, li = 0; const stop = n + raw;
    for (let i = 0; i < nMatch; i++) {
      let s = L.sym[ls]; ls = L.delta[ls] + pull(L.k[ls]); const wl = LB[s] + pull(LX[s]); s = M.sym[ms]; ms = M.delta[ms] + pull(M.k[ms]); const wm = MB[s] + pull(MX[s]); s = D.sym[ds]; ds = D.delta[ds] + pull(D.k[ds]); const nd = DB[s] + pull(DX[s]); if (nd) d = nd;
      if (li + wl > nLit || n + wl + wm > stop || wm && (!d || d > n + wl)) throw bad(); for (let j = 0; j < wl; j++) out[n++] = lits[li++]; for (let j = 0; j < wm; j++, n++) out[n] = out[n - d];
    }
    if (n !== stop) throw bad(); p += lmdBytes;
  }
  return out.subarray(0, n);
}
