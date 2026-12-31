import type { Bytes } from '../../core/types.ts';
import { bad, Lsb, Out } from './kit.ts';

/** Hyper: a string table sent with an adaptive Huffman code, then only references to it. All offsets count bytes, as in the original, so they are even. */
const L = 8191, MARK = 512;
export function hyp(b: Bytes, size: number, version: number) {
  const r = new Lsb(b), o = new Out(size), str = new Uint16Array(32768), index = new Uint16Array(32768), up = new Uint16Array(32768), kid = new Uint16Array(32768), freq = new Uint16Array(32768), val = new Uint16Array(32768), cnt = new Uint16Array(32768), level = new Uint16Array(4), top = new Uint16Array(4100);
  let total = 255, low = 510, lastPos = MARK, huff = 2, chars = 0, posOff = 0, locOff = 0, local = 0, minDiff = -4;
  const raise = (d: number, inner = false) => {
    for (;;) {
      const f = freq[d >> 1]; if (f >= 8192) return; const s = top[(f >> 1) - 1]; top[(f >> 1) - 1] = s + 2;
      if (d !== s) { const k = kid[d >> 1]; if (k & 1 && !inner) cnt[k - 1 >> 1] = s; else { up[k >> 1] = s; up[k + 2 >> 1] = s; } const q = kid[s >> 1]; kid[s >> 1] = k; if (q & 1) cnt[q - 1 >> 1] = d; else { up[q >> 1] = d; up[q + 2 >> 1] = d; } kid[d >> 1] = q; }
      freq[s >> 1] += 2; d = up[s >> 1]; if (!s) return; }
  };
  const insert = () => {
    const d = huff, p = d - 2 & 0xffff; up[d >> 1] = p; up[d + 2 >> 1] = p; freq[d + 2 >> 1] = 2; kid[d + 2 >> 1] = level[3] + 1; const q = kid[p >> 1]; kid[p >> 1] = d; kid[d >> 1] = q; if (q) cnt[q - 1 >> 1] = d; freq[d >> 1] = freq[p >> 1];
    cnt[level[3] >> 1] = d + 2; level[3] += 2; huff = d + 4; if (huff > 65000) bad(); raise(p, true);
  };
  const bump = (s: number) => { const f = cnt[s >> 1], d = level[f + 2 >> 1], v = val[s >> 1], w = val[d >> 1]; val[d >> 1] = v; val[s >> 1] = w; if (cnt[d >> 1] === 4) { insert(); raise(huff - 2); return; } cnt[d >> 1] = f + 2; level[f + 2 >> 1] = d + 2; };
  const symbol = () => { let s = 0; for (let k = 0; k < 40000; k++) { const c = kid[s >> 1]; if (c & 1) { raise(cnt[c - 1 >> 1]); return c - 1; } s = r.bit() ? c + 2 : c; } return bad(); };
  const pick = (f: number) => { const base = f - posOff; let s = level[base + 2 >> 1]; const d = (level[base >> 1] - s & 0xffff) >> 1; let a = 1, c = 1; for (;;) { if (!r.bit()) a ^= c; c <<= 1; a |= c; if (a <= d) continue; a ^= c; break; } s += a * 2; const v = val[s >> 1]; bump(s); return v; };
  const compact = () => {
    if (total !== L) return; index.fill(0, 0, L + 1); let n = 0; const visit = (d: number, deep = 0) => { const i = d >> 1; if (i > L || index[i]) return; if (deep > 9000) bad(); const s = str[i]; if (s >= MARK) { visit(s - 2, deep + 1); if (s !== d) visit(s, deep + 1); } index[i] = 1; n++; };
    for (let d = 2 * L; d > 0;) { d -= 2; visit(d); if (n >= 1350) break; } low = (n + 255) * 2; let to = 510;
    for (let d = 510; to < low; d += 2) { const i = d >> 1; if (i > L) break; if (!index[i]) continue; index[i] = to; let s = str[i]; if (s >= MARK) s = s >> 1 <= L ? index[s >> 1] : 0; str[to >> 1] = s; to += 2; }
  };
  for (;;) {
    low = 510; compact(); total = r.bits(13); minDiff = version >> 4 === 3 ? -8 : -4; local = version >> 4 === 3 ? 0x96 : (Math.trunc(0x9c * (total - 255) / 0x1f00) & 0xfffe) + 4;
    locOff = 12 - minDiff; posOff = locOff + local + 2; chars = posOff + 6; top.fill(0); for (let i = 0; i < L; i++) { val[(chars >> 1) + i] = i * 2; cnt[(chars >> 1) + i] = 0; }
    level.fill(chars); level[3] = 2; kid[0] = 1; freq[0] = 2; up[0] = 0; huff = 2; cnt[0] = 0; for (let i = (chars >> 1) - 1; i > 0; i--) insert();
    total *= 2; lastPos = MARK; level[0] = chars + 510;
    for (let d = low; d < total; d += 2) {
      if (d > local + 510) level[0] = d + chars - local; const s = symbol(); let v;
      if (!s) { let p = lastPos + 4; str[d >> 1] = p; do { d += 2; p += 4; str[d >> 1] = p; if (d > 2 * L) bad(); } while (r.bit()); lastPos = p; continue; }
      if (s < locOff) { lastPos = str[d >> 1] = lastPos + s - (2 - minDiff); continue; } if (s < posOff) { lastPos = str[d >> 1] = d - (s - locOff); continue; }
      v = s < chars ? pick(s) : val[s >> 1]; if (v >= MARK) lastPos = str[d >> 1] = v; else str[d >> 1] = v >> 1;
    }
    const st: number[] = []; for (let s = low; s < total && o.n < size; s += 2) { let a = str[s >> 1]; for (;;) { if (a < 256) { o.put(a); if (o.n >= size || !st.length) break; a = st.pop()!; } else { let t = str[a >> 1]; if (t === a) t = str[a - 2 >> 1]; st.push(t); if (st.length > 9000) bad(); a = str[a - 2 >> 1]; } } }
    if (total === 510 || o.n >= size || r.pos >= b.length) break; total >>= 1;
  }
  return o.done(size);
}
