// ZPAQ: every archive carries the program that unpacks it. This is the machine it runs on, after the public domain reference.
import type { Bytes } from '../../core/types.ts';
import { Grow, le32, le64 } from './out.ts';

const NS = Uint8Array.from(atob('AQIAAAMFAQAEBgABBwkCAAgLAQEICwEBCgwAAg0PAwAOEQIBDhECARATAQIQEwECEhQAAxUXBAAWGQMBFhkDARgbAgIYGwICGh0BAxodAQMcHgAEHyEFACAjBAEgIwQBIiUDAiIlAwIkJwIDJCcCAyYpAQQmKQEEKCoABSshBgAsLwUBLC8FAS4xBAIuMQQCMDMDAzAzAwMyNQIEMjUCBDQ3AQU0NwEFKDgABjktBwA6LwYBOi8GATw/BQI8PwUCPkEEAz5BBANAQwMEQEMDBEJFAgVCRQIFNEcBBjRHAQY2SAAHSTsIAEo9BwFKPQcBTD8GAkw/BgJOUQUDTlEFA1BTBARQUwQEUlUDBVJVAwVCVwIGQlcCBkRZAQdEWQEHRloACFs7CQBcTQgBXE0IAV5PBwJeTwcCYFEGA2BRBgNiZQUEYmUFBGRnBAVkZwQFUmkDBlJpAwZUawIHVGsCB1ZtAQhWbQEIRm4ACW87CgBwTQkBcE0JAXJhCAJyYQgCdGMHA3RjBwM+ZQYEPmUGBFBTBQVQUwUFZEMEBmRDBAZmdwMHZncDB2h5AghoeQIIVnsBCVZ7AQlGfAAKfTsLAH5NCgF+TQoBgGEJAoBhCQI8PwgDPD8IA0JFAwhCRQMIaIMCCWiDAglWhQEKVoUBCkaGAAuHOwwAiE0LAYhNCwGKYQoCimEKAmiNAgpojQIKVo8BC1aPAQtGkAAMkTsNAJJNDAGSTQwBlGELApRhCwJolwILaJcCC1aZAQxWmQEMRpoADZs7DgCcTQ0BnE0NAZ5hDAKeYQwCaKECDGihAgxWowENVqMBDUakAA6lOw8Apk0OAaZNDgGoYQ0CqGENAmirAg1oqwINVq0BDlatAQ5GrgAPrzsQALBNDwGwTQ8BsmEOArJhDgJotQIOaLUCDla3AQ9WtwEPRrgAELk7EQC6TRABuk0QAUphDwJKYQ8CaFkCD2hZAg9WuwEQVrsBEEa8ABG9OxIAvk0RAVa/ARFGwAASwTsTAMJNEgFWwwESRsQAE8E7FADFTRMBVsYBE0bEABTHTRQBVsgBFMlNFQFWygEVy00WAVbMARbNTRcBVs4BF89NGAFW0AEY0U0ZAVbSARnTTRoBVtQBGtVNGwFW1gEb100cAVbYARzZTR0BVtoBHdtNHgFW3AEe3U0fAVbeAR/fTSABVuABIOFNIQFW4gEh400iAVbkASLlTSMBVuYBI+dNJAFW6AEk6U0lAVbqASXrTSYBVuwBJu1NJwFW7gEn700oAVbwASjxTSkBVvIBKfNNKgFW9AEq9U0rAVb2ASv3TSwBVvgBLPlNLQFW+gEt+00uAVb8AS79TS8BVv4BL/1NMAFW/gEw'), c => c.charCodeAt(0)), PARTS = [0, 2, 3, 2, 3, 4, 6, 6, 3, 5];
const SQUASH = Int32Array.from({ length: 4096 }, (_, i) => i < 1376 ? 0 : i >= 2720 ? 32767 : Math.floor(32768 / (1 + Math.exp((i - 2048) * (-1 / 64))))), STRETCH = Int32Array.from({ length: 32768 }, (_, i) => Math.trunc(Math.log((i + .5) / (32767.5 - i)) * 64 + .5 + 100000) - 100000);
const DT = Int32Array.from({ length: 1024 }, (_, i) => Math.floor(131072 / (i * 2 + 3)) * 2), DT2 = Int32Array.from({ length: 256 }, (_, i) => i ? Math.floor(2048 / i) : 0), START = (s: number) => { const n0 = NS[s * 4 + 2] ?? 0, n1 = NS[s * 4 + 3] ?? 0; return Math.floor((n1 * 2 + 1) * 2 ** 22 / (n0 + n1 + 1)); };
const squash = (x: number) => SQUASH[x + 2048], clamp = (x: number) => x < -2048 ? -2048 : x > 2047 ? 2047 : x, clamp19 = (x: number) => x < -524288 ? -524288 : x > 524287 ? 524287 : x;
const room = (bits: number) => { if (bits > 28) throw new Error('needs more memory than there is'); return 2 ** bits; };

class Machine {
  h: Uint32Array; m: Uint8Array; private r = new Uint32Array(256); private s = new Uint32Array(5); private f = false; private readonly p: Bytes; out: ((c: number) => void) | null = null; private left = 2e8;   // steps, more of them the more it is given, so that a program that never ends does end
  constructor(code: Bytes, hb: number, mb: number) { this.p = code; this.h = new Uint32Array(room(hb)); this.m = new Uint8Array(room(mb)); }
  run(input: number) {
    const { p, h, m, r } = this, hm = h.length - 1, mm = m.length - 1, end = p.length; let [a, b, c, d] = this.s, f = this.f, pc = 0, n = 0; a = input >>> 0; const most = this.left = Math.min(6e9, this.left + 5000);
    const get = (k: number) => k === 0 ? a : k === 1 ? b : k === 2 ? c : k === 3 ? d : k === 4 ? m[b & mm] : k === 5 ? m[c & mm] : k === 6 ? h[d & hm] : p[pc++];
    const set = (k: number, v: number) => { if (k === 0) a = v >>> 0; else if (k === 1) b = v >>> 0; else if (k === 2) c = v >>> 0; else if (k === 3) d = v >>> 0; else if (k === 4) m[b & mm] = v; else if (k === 5) m[c & mm] = v; else h[d & hm] = v; };
    for (;;) {
      if (pc >= end) throw new Error('damaged'); const op = p[pc++], k = op >> 3, x = op & 7; n++;
      if (op === 56) break; if (n > most) throw new Error('takes too long');
      if (k >= 8 && k < 15) { set(k - 8, get(x)); continue; }
      if (k >= 16 && k < 30) {
        const v = get(x); switch (k) {
          case 16: a = a + v >>> 0; break; case 17: a = a - v >>> 0; break; case 18: a = Math.imul(a, v) >>> 0; break; case 19: a = v ? Math.floor(a / v) : 0; break; case 20: a = v ? a % v : 0; break; case 21: a = (a & v) >>> 0; break; case 22: a = (a & ~v) >>> 0; break; case 23: a = (a | v) >>> 0; break; case 24: a = (a ^ v) >>> 0; break; case 25: a = a << (v & 31) >>> 0; break; case 26: a >>>= v & 31; break; case 27: f = a === v; break; case 28: f = a < v; break; case 29: f = a > v; break;
        } continue;
      }
      if (k < 7 && x < 5 && op) { switch (x) { case 0: { const v = get(k); if (k === 4) { m[b & mm] = a; a = a & 0xffffff00 | v; a >>>= 0; } else if (k === 5) { m[c & mm] = a; a = (a & 0xffffff00 | v) >>> 0; } else { set(k, a); a = v; } break; } case 1: set(k, get(k) + 1); break; case 2: set(k, get(k) - 1); break; case 3: set(k, ~get(k)); break; case 4: set(k, 0); break; } continue; }
      switch (op) {
        case 7: a = r[p[pc++]]; break; case 15: b = r[p[pc++]]; break; case 23: c = r[p[pc++]]; break; case 31: d = r[p[pc++]]; break; case 55: r[p[pc++]] = a; break;
        case 39: if (f) pc += (p[pc] << 24 >> 24) + 1; else pc++; break; case 47: if (!f) pc += (p[pc] << 24 >> 24) + 1; else pc++; break; case 63: pc += (p[pc] << 24 >> 24) + 1; break; case 255: pc = p[pc] + p[pc + 1] * 256; break;
        case 57: this.out?.(a & 255); break; case 59: a = Math.imul(a + m[b & mm] + 512, 773) >>> 0; break; case 60: h[d & hm] = Math.imul(h[d & hm] + a + 512, 773); break; default: throw new Error('damaged');
      }
    }
    this.s[0] = a; this.s[1] = b; this.s[2] = c; this.s[3] = d; this.f = f; this.left -= n;
  }
}

interface Part { t: number; a: Bytes; cm: Uint32Array; wt: Int32Array; ht: Uint8Array; limit: number; cxt: number; x: number; y: number; c: number }
const NONE32 = new Uint32Array(0), NONES = new Int32Array(0), NONE8 = new Uint8Array(0);
/** Guesses the next bit from everything before it. */
class Predictor {
  private c8 = 1; private hm = 1; private p: Int32Array; private h: Uint32Array; private parts: Part[] = []; private z: Machine;
  constructor(comps: Bytes[], z: Machine) {
    this.z = z; const n = comps.length; this.p = new Int32Array(n); this.h = new Uint32Array(n);
    comps.forEach((a, i) => {
      const o: Part = { t: a[0], a, cm: NONE32, wt: NONES, ht: NONE8, limit: 0, cxt: 0, x: 0, y: 0, c: 0 }; this.parts.push(o); const before = (j: number) => { if (j >= i) throw new Error('damaged'); };
      switch (a[0]) {
        case 1: this.p[i] = (a[1] - 128) * 4; break; case 2: o.cm = new Uint32Array(room(a[1])).fill(0x80000000); o.limit = a[2] * 4; break;
        case 3: o.limit = 1023; o.cm = Uint32Array.from({ length: 256 }, (_, j) => START(j)); o.ht = new Uint8Array(64 * room(Math.min(29, a[1] + 4)) / 16); break;
        case 4: o.cm = new Uint32Array(room(a[1])); o.ht = new Uint8Array(room(a[2])); o.ht[0] = 1; break; case 5: before(a[1]); before(a[2]); break;
        case 6: before(a[2]); before(a[3]); o.c = room(a[1]); o.wt = new Int32Array(o.c).fill(32768); break; case 7: if (!a[3]) throw new Error('damaged'); before(a[2] + a[3] - 1); o.c = room(a[1]); if (o.c * a[3] > 2 ** 27) throw new Error('needs more memory than there is'); o.wt = new Int32Array(o.c * a[3]).fill(Math.floor(65536 / a[3])); break;
        case 8: before(a[2]); o.ht = new Uint8Array(64 * room(Math.min(29, a[1] + 4)) / 16); o.wt = new Int32Array(512); for (let j = 0; j < 256; j++) { o.wt[j * 2] = 32768; o.wt[j * 2 + 1] = clamp19(STRETCH[START(j) >> 8] * 1024); } break;
        case 9: before(a[2]); o.cm = new Uint32Array(32 * room(Math.min(29, a[1] + 5)) / 32); for (let j = 0; j < o.cm.length; j++) o.cm[j] = squash((j & 31) * 64 - 992) << 17 | a[3]; o.limit = a[4] * 4; break;
      }
    });
  }
  private find(ht: Uint8Array, bits: number, cxt: number) {
    const chk = cxt >>> bits & 255, h0 = Math.imul(cxt, 16) & ht.length - 16, h1 = h0 ^ 16, h2 = h0 ^ 32; if (ht[h0] === chk) return h0; if (ht[h1] === chk) return h1; if (ht[h2] === chk) return h2;
    const at = ht[h0 + 1] <= ht[h1 + 1] && ht[h0 + 1] <= ht[h2 + 1] ? h0 : ht[h1 + 1] < ht[h2 + 1] ? h1 : h2; ht.fill(0, at, at + 16); ht[at] = chk; return at;
  }
  predict() {
    const { p, h, c8, hm, parts } = this, n = parts.length, fresh = c8 === 1 || (c8 & 0xf0) === 16;
    for (let i = 0; i < n; i++) {
      const o = parts[i], a = o.a; switch (o.t) {
        case 2: o.cxt = (h[i] ^ hm) & o.cm.length - 1; p[i] = STRETCH[o.cm[o.cxt] >>> 17]; break;
        case 3: if (fresh) o.c = this.find(o.ht, a[1] + 2, h[i] + 16 * c8 >>> 0); o.cxt = o.ht[o.c + (hm & 15)]; p[i] = STRETCH[o.cm[o.cxt] >>> 8]; break;
        case 4: if (!o.x) p[i] = 0; else { o.c = o.ht[o.limit - o.y & o.ht.length - 1] >> 7 - o.cxt & 1; p[i] = STRETCH[DT2[o.x] * (o.c * -2 + 1) & 32767]; } break;
        case 5: p[i] = p[a[1]] * a[3] + p[a[2]] * (256 - a[3]) >> 8; break;
        case 6: { o.cxt = h[i] + (c8 & a[5]) & o.c - 1; const w = o.wt[o.cxt]; p[i] = w * p[a[2]] + (65536 - w) * p[a[3]] >> 16; break; }
        case 7: { const m = a[3], j0 = a[2], w = o.wt; o.cxt = (h[i] + (c8 & a[5]) & o.c - 1) * m; let s = 0; for (let j = 0; j < m; j++) s = s + (w[o.cxt + j] >> 8) * p[j0 + j] | 0; p[i] = clamp(s >> 8); break; }
        case 8: if (fresh) o.c = this.find(o.ht, a[1] + 2, h[i] + 16 * c8 >>> 0); o.cxt = o.ht[o.c + (hm & 15)]; p[i] = clamp(o.wt[o.cxt * 2] * p[a[2]] + o.wt[o.cxt * 2 + 1] * 64 >> 16); break;
        case 9: { let q = Math.max(0, Math.min(1983, p[a[2]] + 992)); const w = q & 63, k = o.cm.length - 1; q >>= 6; o.cxt = Math.imul(h[i] + c8, 32) + q & k; p[i] = STRETCH[(o.cm[o.cxt] >>> 10) * (64 - w) + (o.cm[o.cxt + 1 & k] >>> 10) * w >>> 13]; o.cxt = o.cxt + (w >> 5) & k; break; }
      }
    }
    return squash(p[n - 1]);
  }
  update(y: number) {
    const { p, h, parts, hm } = this, n = parts.length;
    for (let i = 0; i < n; i++) {
      const o = parts[i], a = o.a; switch (o.t) {
        case 2: case 9: { const v = o.cm[o.cxt], k = v & 1023; o.cm[o.cxt] = v + (Math.imul(y * 32767 - (v >>> 17), DT[k]) & -1024) + +(k < o.limit); break; }
        case 3: { const j = o.c + (hm & 15); o.ht[j] = NS[o.ht[j] * 4 + y]; const v = o.cm[o.cxt]; o.cm[o.cxt] = v + (y * 32767 - (v >>> 8) >> 2); break; }
        case 4: { const k = o.ht.length - 1; if (o.c !== y) o.x = 0; o.ht[o.limit] = o.ht[o.limit] * 2 + y; if (++o.cxt === 8) { const s = h[i] & o.cm.length - 1; o.cxt = 0; o.limit = o.limit + 1 & k; if (!o.x) { o.y = o.limit - o.cm[s] | 0; if (o.y & k) while (o.x < 255 && o.ht[o.limit - o.x - 1 & k] === o.ht[o.limit - o.x - o.y - 1 & k]) o.x++; } else if (o.x < 255) o.x++; o.cm[s] = o.limit; } break; }
        case 6: { const e = (y * 32767 - squash(p[i])) * a[4] >> 5; o.wt[o.cxt] = Math.max(0, Math.min(65535, o.wt[o.cxt] + (Math.imul(e, p[a[2]] - p[a[3]]) + 4096 >> 13))); break; }
        case 7: { const e = (y * 32767 - squash(p[i])) * a[4] >> 4, w = o.wt; for (let j = 0, m = a[3]; j < m; j++) w[o.cxt + j] = clamp19(w[o.cxt + j] + (Math.imul(e, p[a[2] + j]) + 4096 >> 13)); break; }
        case 8: { const e = y * 32767 - squash(p[i]), w = o.wt, j = o.cxt * 2; w[j] = clamp19(w[j] + (Math.imul(e, p[a[2]]) + 4096 >> 13)); w[j + 1] = clamp19(w[j + 1] + (e + 16 >> 5)); o.ht[o.c + (hm & 15)] = NS[o.cxt * 4 + y]; break; }
      }
    }
    let c = this.c8 = this.c8 * 2 + y; if (c >= 256) { this.z.run(c - 256); this.hm = 1; this.c8 = 1; for (let i = 0; i < n; i++) h[i] = this.z.h[i & this.z.h.length - 1]; } else this.hm = c >= 16 && c < 32 ? (hm & 15) << 5 | y << 4 | 1 : hm & 0x1f0 | (hm & 15) * 2 + y & 15;
  }
}

export interface Segment { name: string; comment: string; /** most: no honest segment is longer. A damaged one can go on for hours. */ data(most?: number): Uint8Array }
/** Blocks are found by a mark; between the mark and the end each says how to unpack itself. */
export function* blocks(b: Bytes): Generator<Segment[]> {
  for (let i = 0; i + 20 < b.length; i++) {
    if (b[i] !== 0x7a || b[i + 1] !== 0x50 || b[i + 2] !== 0x51 || b[i + 3] < 1 || b[i + 3] > 2 || b[i + 4] !== 1) continue;
    const at = i + 5, hs = b[at] | b[at + 1] << 8, n = b[at + 6]; if (at + hs + 2 > b.length) return; const comps: Bytes[] = []; let p = at + 7; for (let k = 0; k < n; k++) { const l = PARTS[b[p]]; if (!l) throw new Error('damaged'); comps.push(b.subarray(p, p + l)); p += l; }
    const code = b.subarray(p + 1, at + hs + 2); p = at + hs + 2; const segs: Segment[] = []; let state: Decoder | null = null, order = 0; const text = () => { const z = b.indexOf(0, p); if (z < 0) throw new Error('cut short'); const s = new TextDecoder().decode(b.subarray(p, z)); p = z + 1; return s; };
    while (b[p] === 1) {
      p++; const name = text(), comment = text(); p++; const from = p, mine = order++;
      if (n) { while (p < b.length && !(b[p] === 0 && b[p + 1] === 0 && b[p + 2] === 0 && b[p + 3] === 0)) p++; while (b[p] === 0) p++; } else { for (;;) { const k = (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0; p += 4; if (!k || p >= b.length) break; p += k; } }
      const end = p; if (b[p] === 253) p += 21; else if (b[p] === 254) p++; else if (p < b.length) throw new Error('damaged');
      let kept: Uint8Array | null = null;
      segs.push({ name, comment, data: most => { if (kept) return kept; if (mine) segs[mine - 1].data(); state ??= new Decoder(b, comps, code, b[at + 2], b[at + 3], b[at + 4], b[at + 5]); return kept = state.segment(from, end, most ?? (/^\d+/.test(comment) ? parseInt(comment) * 1.1 + 1e5 : 1e8)); } });
    }
    yield segs; i = Math.max(i, p - 1);
  }
}

class Decoder {
  private low = 1; private high = 0xffffffff; private cur = 0; private at = 0; private pr: Predictor | null; private b: Bytes; private post: Machine | null = null; private ready = false; private ph: number; private pm: number;
  constructor(b: Bytes, comps: Bytes[], code: Bytes, hh: number, hm: number, ph: number, pm: number) { this.b = b; this.ph = ph; this.pm = pm; this.pr = comps.length ? new Predictor(comps, new Machine(code, hh, hm)) : null; }
  private bit(p: number) { const { low, cur } = this; if (cur < low || cur > this.high) throw new Error('damaged'); const mid = low + Math.floor((this.high - low) * p / 65536); let y; if (cur <= mid) { y = 1; this.high = mid; } else { y = 0; this.low = mid + 1; } while (((this.high ^ this.low) >>> 0) < 0x1000000) { this.high = (this.high << 8 | 255) >>> 0; this.low = this.low << 8 >>> 0 || 1; if (this.at >= this.b.length) throw new Error('cut short'); this.cur = (this.cur << 8 | this.b[this.at++]) >>> 0; } return y; }
  segment(from: number, end: number, most: number): Uint8Array {
    const { b, pr } = this, out = new Grow((end - from) * 3); this.at = from; let left = 0; if (pr) { this.cur = (b[from] << 24 | b[from + 1] << 16 | b[from + 2] << 8 | b[from + 3]) >>> 0; this.at += 4; }
    const next = () => { if (pr) { if (this.bit(0)) return -1; let c = 1; while (c < 256) { const y = this.bit(pr.predict() * 2 + 1); c = c * 2 + y; pr.update(y); } return c - 256; } if (!left) { left = (b[this.at] << 24 | b[this.at + 1] << 16 | b[this.at + 2] << 8 | b[this.at + 3]) >>> 0; this.at += 4; if (!left) return -1; } if (this.at >= b.length) throw new Error('cut short'); left--; return b[this.at++]; };
    if (!this.ready) { const how = next(); if (how === 1) { const n = next() + next() * 256, code = new Uint8Array(n + 1); for (let i = 0; i < n; i++) code[i] = next(); this.post = new Machine(code, this.ph, this.pm); } else if (how) throw new Error('damaged'); this.ready = true; }
    const z = this.post; if (z) { z.out = c => { if (out.n > most) throw new Error('damaged'); out.put(c); }; for (let n = 0; ; n++) { if (n > most * 1.1 + 1e5) throw new Error('damaged'); const c = next(); z.run(c); if (c < 0) break; } } else for (;;) { const c = next(); if (c < 0) break; if (out.n > most) throw new Error('damaged'); out.put(c); } return out.done();
  }
}
export const unzpaq = (b: Bytes): Uint8Array => { const out = new Grow(b.length * 3); return out.keep(() => { for (const s of blocks(b)) for (const x of s) out.add(x.data()); }); };

export interface Listed { path: string; size: number; date?: number; dir?: boolean; read(): Uint8Array }
/** An archive with a history: each update is written after the last. What is shown is the newest state. */
export function zpaq(b: Bytes): { files: Listed[]; updates: number } {
  const files = new Map<string, Listed>(), plain: Listed[] = [], size: number[] = [], home = new Map<number, { seg: Segment; first: number; n: number }>(), starts: number[] = []; let updates = 0; const kept = new Map<number, Uint8Array>();
  for (const segs of blocks(b)) {
    const k = /^jDC(\d{14})([cdhi])(\d{10})$/.exec(segs[0]?.name ?? '');
    if (!k) { for (const s of segs) if (s.name || !plain.length) plain.push({ path: s.name || 'contents', size: /^\d+/.test(s.comment) ? parseInt(s.comment) : -1, read: () => s.data() }); else { const was = plain[plain.length - 1], r = was.read; was.read = () => { const o = new Grow(); o.add(r()); o.add(s.data()); return o.done(); }; } continue; }
    const seg = segs[0], id = +k[3]; if (k[2] === 'c') updates++;
    if (k[2] === 'd') home.set(id, { seg, first: id, n: 0 });
    if (k[2] === 'h') { const d = seg.data(); const at = home.get(id); let n = 0; for (let p = 4; p + 24 <= d.length; p += 24) size[id + n++] = le32(d, p + 20); if (at) at.n = n; starts.push(id); }
    if (k[2] === 'i') {
      const d = seg.data(); let p = 0; while (p + 9 <= d.length) {
        const date = le64(d, p); p += 8; const z = d.indexOf(0, p); if (z < 0) break; const path = new TextDecoder().decode(d.subarray(p, z)); p = z + 1; if (!date) { files.delete(path); continue; }
        p += 4 + le32(d, p); const n = le32(d, p); p += 4; if (p + n * 4 > d.length) throw new Error('damaged'); const ptr = Array.from({ length: n }, (_, i) => le32(d, p + i * 4)); p += n * 4; const t = String(date).padStart(14, '0');
        files.set(path, { path, dir: path.endsWith('/'), size: ptr.reduce((a, i) => a + (size[i] ?? 0), 0), date: Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12), +t.slice(12, 14)), read: () => { const out = new Grow(); for (const i of ptr) out.add(piece(i)); return out.done(); } });
      }
    }
  }
  starts.sort((x, y) => x - y);
  function piece(i: number): Uint8Array {
    let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = lo + hi + 1 >> 1; if (starts[m] <= i) lo = m; else hi = m - 1; } const h = home.get(starts[lo]); if (!h || i >= h.first + h.n) throw new Error('damaged');
    let d = kept.get(h.first); if (!d) { if (kept.size > 7) kept.delete(kept.keys().next().value!); d = h.seg.data(size.slice(h.first, h.first + h.n).reduce((a, n) => a + n, 0) + h.n * 4 + 64); kept.set(h.first, d); } let at = 0; for (let j = h.first; j < i; j++) at += size[j]; if (at + size[i] > d.length) throw new Error('damaged'); return d.subarray(at, at + size[i]);
  }
  return { files: [...files.values(), ...plain], updates };
}
