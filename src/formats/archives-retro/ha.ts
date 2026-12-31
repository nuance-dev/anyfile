import type { Bytes } from '../../core/types.ts';
import { bad, Msb, Out } from './kit.ts';

/** The 16-bit arithmetic coder of HA. */
class Coder {
  h = 0xffff; l = 0; c: number; r: Msb;
  constructor(b: Bytes) { this.r = new Msb(b); this.c = this.r.bits(16); }
  at(tot: number) { return Math.floor(((this.c - this.l + 1) * tot - 1) / (this.h - this.l + 1)) & 0xffff; }
  take(lo: number, hi: number, tot: number) {
    const w = this.h - this.l + 1, l = this.l; this.h = l + Math.floor(w * hi / tot) - 1 & 0xffff; this.l = l + Math.floor(w * lo / tot) & 0xffff;
    for (;;) { if (!((this.h ^ this.l) & 0x8000)) { this.l = this.l << 1 & 0xffff; this.h = (this.h << 1 | 1) & 0xffff; this.c = (this.c << 1 | this.r.bit()) & 0xffff; } else if (this.l & 0x4000 && !(this.h & 0x4000)) { this.l = this.l << 1 & 0x7fff; this.h = (this.h << 1 | 0x8001) & 0xffff; this.c = (this.c << 1 ^ 0x8000 | this.r.bit()) & 0xffff; } else break; }
  }
}
/** Frequencies as a tree of sums. */
class Sums {
  t: Uint16Array; n: number;
  constructor(n: number, v: number) { this.n = n; this.t = new Uint16Array(n * 2).fill(v, n); this.sum(); }
  sum() { for (let i = this.n - 1; i > 0; i--) this.t[i] = this.t[i * 2] + this.t[i * 2 + 1]; }
  find(v: number): [number, number] { let i = 2, c = 0; for (;;) { if (c + this.t[i] <= v) c += this.t[i++]; if (i >= this.n) return [Math.min(i - this.n, this.n - 1), c]; i <<= 1; } }
  add(s: number, k: number, max: number) { for (let i = s + this.n; i; i >>= 1) this.t[i] += k; if (this.t[1] >= max) { for (let i = this.n; i < 2 * this.n; i++) if (this.t[i] > 1) this.t[i] >>= 1; this.sum(); } }
  drop(s: number) { const v = this.t[s + this.n]; for (let i = s + this.n; i; i >>= 1) this.t[i] -= v; }
}
export function asc(b: Bytes, size: number) {
  const a = new Coder(b), o = new Out(size), W = 31200, type = Array.from({ length: 4 }, () => [40, 40]), pos = new Sums(16, 0); let ctx = 0, np = 1, top = 1, seen = 0; pos.add(0, 24, 6000);
  const set = (n: number, esc: number) => ({ main: new Sums(n, 0), more: new Sums(n, 1), esc }), chars = set(256, 1), lens = set(64, 8);
  const read = (s: { main: Sums; more: Sums; esc: number }, step: number, near: number, max: number) => {
    const m = s.main.t[1], tot = m + s.esc, v = a.at(tot); let c, lo;
    if (v >= m) { a.take(m, tot, tot); const t = s.more.t[1]; [c, lo] = s.more.find(a.at(t)); a.take(lo, lo + s.more.t[c + s.more.n], t); s.more.drop(c); s.esc = s.more.t[1] ? s.esc + step : 0; for (let i = Math.max(0, c - near); i < Math.min(c + near, s.more.n - 1); i++) if (s.more.t[i + s.more.n]) s.more.add(i, 1, max); }
    else { [c, lo] = s.main.find(v); a.take(lo, lo + s.main.t[c + s.main.n], tot); }
    s.main.add(c, step, max); if (s.main.t[c + s.main.n] === 3 * step) s.esc = step < s.esc ? s.esc - step : Math.max(1, s.esc - 1); return c;
  };
  const kind = (k: number) => { const t = type[ctx], sum = t[0] + t[1]; t[k] += 40; if (sum >= 6000) { t[0] = Math.max(1, t[0] >> 1); t[1] = Math.max(1, t[1] >> 1); } ctx = (ctx << 1 | k) & 3; };
  for (;;) {
    const [x, y] = type[ctx], tot = x + y + 1, v = a.at(tot); if (v < x) { a.take(0, x, tot); kind(0); o.put(read(chars, 1, 8, 1000)); if (seen < W) seen++; continue; }
    if (v >= x + y) break; a.take(x, x + y, tot); kind(1); while (seen > top) { pos.add(np++, 24, 6000); top <<= 1; }
    const t = pos.t[1], [c, lo] = pos.find(a.at(t)); a.take(lo, lo + pos.t[c + 16], t); pos.add(c, 24, 6000); let p = c; if (c > 1) { const base = 1 << c - 1, w = base === top >> 1 ? seen - (top >> 1) : base, e = a.at(w); a.take(e, e + 1, w); p = e + base; }
    const s = read(lens, 8, 4, 6000); let n = s; if (s === 15) n = 783; else if (s > 15) { const e = a.at(16); a.take(e, e + 1, 16); n = (s - 16 << 4) + e + 15; } n += 3; o.copy(p + 1, n); seen = Math.min(W, seen + n); if (o.n >= size && !size) break;
  }
  return o.done(size);
}
/** HA's context model of up to four letters. */
export function hsc(b: Bytes, size: number) {
  const C = 10000, F = 32760, H = 16384, NIL = 0xffff, a = new Coder(b), o = new Out(size), heads = new Uint16Array(H).fill(NIL), chain = new Uint16Array(C), rnd = new Uint16Array(H), bytes = new Uint8Array(C * 4), order = new Uint8Array(C).fill(255), more = new Uint8Array(C), total = new Uint16Array(C), rare = new Uint8Array(C), patience = new Uint8Array(C), prev = new Uint16Array(C), next = new Uint16Array(C), fv = new Uint16Array(F), fc = new Uint8Array(F), fn = new Uint16Array(F).fill(NIL), out = new Uint8Array(256), win = new Uint8Array(4), hashes = new Uint16Array(5), esc = [16, 15, 15, 15, 15], ub: number[] = [], uc: number[] = [];
  let front = 0, back = C - 1, free = C, cursor = 0, masked = 0, sure = 0, search = 0, tired = C / 4, deepest = 4, seed = 10;
  for (let i = 0; i < C; i++) { next[i] = i + 1; prev[i] = i - 1; } for (let i = C; i < F - 1; i++) fn[i] = i + 1; for (let i = 0; i < H; i++) { seed = seed * 16807 % 2147483647; rnd[i] = seed & H - 1; }
  const hash = (p: Uint8Array, at: number, n: number) => { let h = 0; for (let i = 0; i < n; i++) h = rnd[p[at + i] + h & H - 1]; return h; };
  const lookup = () => { while (search > 0) { const n = --search; for (let c = heads[hashes[n]], k = 0; c !== NIL; c = chain[c]) { if (k++ > C) bad(); if (order[c] !== n) continue; let i = 0; while (i < n && bytes[c * 4 + i] === win[i]) i++; if (i === n) return c; } } return NIL; };
  const chance = (low: number, c: number) => { const t = total[c], n = more[c]; if (t === 1) return esc[order[c]] >= 16 ? 2 : 1; if (n === 255) return 1; let e = low; if (n && n + 1 << 1 >= t) { e = Math.floor(e * (n + 1 << 1) / t) & 0xffff; if (n + 1 === t) e += n + 1 >> 1; } return Math.max(1, e); };
  const from = (c: number) => {
    let tot = 0, low = 0, k = 0; const plain = !masked; if (plain) { tot = total[c]; low = rare[c]; } else for (let f = c; f !== NIL; f = fn[f]) if (!out[fc[f]]) { tot += fv[f]; if (fv[f] < 3) low++; }
    const e = chance(low, c); if (plain && sure >= 5) k = tot <= 4 && sure === 10 ? 2 : 1; tot <<= k; const v = a.at(tot + e) >> k; let f = c, cum = 0; for (; f !== NIL; f = fn[f]) { if (!plain && out[fc[f]]) continue; if (cum + fv[f] > v) break; cum += fv[f]; } cum <<= k;
    if (f !== NIL) { a.take(cum, cum + (fv[f] << k), tot + e); if (total[c] === 1 && esc[order[c]] > 0) esc[order[c]]--; ub.push(f); uc.push(c); if (!plain || sure < 10) sure = sure + 1 & 255; return fc[f]; }
    a.take(tot, tot + e, tot + e); if (total[c] === 1 && esc[order[c]] < 32) esc[order[c]]++; let last = 0; for (f = c; f !== NIL; f = fn[f]) { if (!out[fc[f]]) { out[fc[f]] = 1; masked++; } last = f; } uc.push(0x8000 | c); ub.push(last); if (plain) sure = 0; return 256;
  };
  const reclaim = () => {
    for (let k = 0; ; k++) { if (k > 3 * C) bad(); do { cursor = cursor + 1 >= C ? 0 : cursor + 1; if (k++ > 3 * C) bad(); } while (fn[cursor] === NIL); if (!uc.some((c, i) => i <= depth && (c & 0x7fff) === cursor)) break; }
    const c = cursor; let m = fv[c]; for (let f = fn[c]; f !== NIL; f = fn[f]) m = Math.min(m, fv[f]); m++;
    if (fv[c] < m) { let f = fn[c]; while (fv[f] < m && fn[f] !== NIL) f = fn[f]; fv[c] = fv[f]; fc[c] = fc[f]; const n = fn[f]; fn[f] = free; free = fn[c]; fn[c] = n; if (n === NIL) { more[c] = 0; total[c] = fv[c]; rare[c] = total[c] < 3 ? 1 : 0; return; } }
    fv[c] = Math.floor(fv[c] / m); total[c] = fv[c]; rare[c] = total[c] < 3 ? 1 : 0; more[c] = 0; let p = c; for (let f = fn[p]; f !== NIL; f = fn[p]) if (fv[f] < m) { fn[p] = fn[f]; fn[f] = free; free = f; } else { more[c]++; fv[f] = Math.floor(fv[f] / m); total[c] += fv[f]; if (fv[f] < 3) rare[c]++; p = f; }
  };
  const create = (n: number, ch: number) => {
    const c = back; back = prev[c]; prev[front] = c; next[c] = front; front = c;
    if (order[c] !== 255) { if (order[c] === 4 && !--tired) deepest = 3; const h = hash(bytes, c * 4, order[c]); if (heads[h] === c) heads[h] = chain[c]; else { let p = heads[h], k = 0; while (chain[p] !== c) { p = chain[p]; if (p === undefined || k++ > C) bad(); } chain[p] = chain[c]; } if (fn[c] !== NIL) { let l = fn[c]; while (fn[l] !== NIL) l = fn[l]; fn[l] = free; free = fn[c]; } }
    fn[c] = NIL; rare[c] = total[c] = fv[c] = 1; fc[c] = ch; patience[c] = 4; more[c] = 0; order[c] = n; bytes.set(win, c * 4); const h = hash(win, 0, n); chain[c] = heads[h]; heads[h] = c;
  };
  const touch = (c: number, f: number) => {
    total[c]++; if (fv[f] << 1 < Math.floor(total[c] / (more[c] + 1))) patience[c] = Math.max(0, patience[c] - 1); else if (patience[c] < 4) patience[c]++;
    if (!patience[c] || total[c] >= 8000) { patience[c]++; rare[c] = 0; total[c] = 0; for (let x = c; x !== NIL; x = fn[x]) if (fv[x] > 1) { fv[x] >>= 1; total[c] += fv[x]; if (fv[x] < 3) rare[c]++; } else { total[c]++; rare[c]++; } }
  };
  let depth = 0;
  for (;;) {
    hashes[1] = rnd[win[0]]; for (let i = 2; i < 5; i++) hashes[i] = rnd[win[i - 1] + hashes[i - 1] & H - 1]; ub.length = uc.length = 0; if (masked) { out.fill(0); masked = 0; } search = 5; let c = lookup(), v = 0; const low = c === NIL ? 0 : order[c] + 1; let hi = deepest + 1;
    for (;;) {
      if (c === NIL) { const n = 257 - masked, t = a.at(n); let cum = 0; for (v = 0; v < 256; v++) { if (out[v]) continue; if (cum + 1 > t) break; cum++; } a.take(cum, cum + 1, n); break; }
      v = from(c); if (v !== 256) { if (c !== front) { if (c === back) back = prev[c]; else { prev[next[c]] = prev[c]; next[prev[c]] = next[c]; } prev[front] = c; next[c] = front; front = c; } break; } c = lookup();
    }
    if (v === 256) break; depth = ub.length;
    while (depth) { depth--; const f = ub[depth], x = uc[depth], k = x & 0x7fff; if (x & 0x8000) { if (free === NIL) reclaim(); const n = free; fn[f] = n; free = fn[n]; fn[n] = NIL; fv[n] = 1; fc[n] = v; more[k]++; rare[k]++; touch(k, n); } else { if (++fv[f] === 3) rare[k] = Math.max(0, rare[k] - 1); touch(k, f); } }
    while (hi > low) create(--hi, v); o.put(v); win.copyWithin(1, 0, 3); win[0] = v;
  }
  return o.done(size);
}
