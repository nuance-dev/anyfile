// Black and white pages made of letter shapes, as DjVu stores them. After the published DjVu 3 specification, appendix 2.
import type { Bytes } from '../../core/types.ts';
import { ZP } from './zp.ts';

/** Rows run downward, one byte per dot. */
export interface Shape { w: number; h: number; d: Uint8Array }
/** left counts from 0 at the left, bottom from 0 at the foot of the page. */
export interface Blit { shape: Shape; left: number; bottom: number }
export interface Jb2 { w: number; h: number; blits: Blit[]; shapes: Shape[] }

const BIG = 262142, MAX_DOTS = 3e8, damaged = () => new Error('This page is damaged');

/** Whole numbers, each kind with its own growing tree of odds. */
class Numbers {
  private kid = new Int32Array(8192); private k = new Uint8Array(4096); private n = 16; readonly z: ZP;
  constructor(z: ZP) { this.z = z; }
  reset() { this.kid.fill(0); this.k.fill(0); this.n = 16; }
  private down(at: number, d: number) { const i = at * 2 + d; if (!this.kid[i]) { if (this.n >= this.k.length) { if (this.n > 1 << 22) throw damaged(); const a = new Int32Array(this.kid.length * 2), b = new Uint8Array(this.k.length * 2); a.set(this.kid); b.set(this.k); this.kid = a; this.k = b; } this.kid[i] = this.n++; } return this.kid[i]; }
  get(kind: number, lo: number, hi: number): number {
    if (lo > hi) throw damaged(); let at = kind; const ask = (cut: number) => lo >= cut ? 1 : hi >= cut ? this.z.bit(this.k, at) : 0;
    let d = ask(0); const neg = !d; at = this.down(at, d); if (neg) { const t = -lo - 1; lo = -hi - 1; hi = t; }
    let g = 0; for (; g < 18; g++) { d = ask((2 << g) - 1); at = this.down(at, d); if (!d) break; }
    let v = (1 << g) - 1; for (let half = (1 << g) >> 1; half; half >>= 1) { d = ask(v + half); at = this.down(at, d); if (d) v += half; }
    return neg ? -v - 1 : v;
  }
}
const N = { type: 0, size: 1, match: 2, w: 3, h: 4, dw: 5, dh: 6, col: 7, row: 8, sameX: 9, sameY: 10, lineX: 11, lineY: 12, noteLen: 13, note: 14, dict: 15 }

export function jb2(b: Bytes, dict?: Shape[]): Jb2 {
  const z = new ZP(b), num = new Numbers(z), one = new Uint8Array(1024), two = new Uint8Array(2048), flag = new Uint8Array(1), line = new Uint8Array(1); let W = 0, H = 0, started = false, dots = 0;
  const shapes: Shape[] = [], blits: Blit[] = []; let lineLeft = 0, lineBottom = 0, right = 0, base = [0, 0, 0], turn = 0;
  const room = (w: number, h: number) => { if (w < 0 || h < 0 || w > BIG || h > BIG || (dots += w * h + 16) > MAX_DOTS) throw damaged(); };
  const direct = (w: number, h: number): Shape => {
    room(w, h); const s = w + 4, p = new Uint8Array(s * (h + 2)), d = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) { const r = (y + 2) * s + 2, u = r - s, t = u - s; let a = p[t], m = p[u] << 1 | p[u + 1], c = 0; for (let x = 0; x < w; x++) { a = (a << 1 | p[t + x + 1]) & 7; m = (m << 1 | p[u + x + 2]) & 31; const v = z.bit(one, a << 7 | m << 2 | c); p[r + x] = d[y * w + x] = v; c = (c << 1 | v) & 3; } }
    return { w, h, d };
  };
  const refine = (w: number, h: number, f: Shape): Shape => {
    // The two shapes sit on each other by their middles; between two middles the left and the lower one count.
    room(w, h); const s = w + 2, p = new Uint8Array(s * (h + 1)), d = new Uint8Array(w * h), dx = (f.w - 1 >> 1) - (w - 1 >> 1), dy = f.h - 1 - (f.h - 1 >> 1) - (h - 1 - (h - 1 >> 1));
    const g = (x: number, y: number) => x >= 0 && y >= 0 && x < f.w && y < f.h ? f.d[y * f.w + x] : 0;
    for (let y = 0; y < h; y++) { const r = (y + 1) * s + 1, u = r - s, fy = y + dy; for (let x = 0; x < w; x++) { const X = x + dx, c = p[u + x - 1] << 10 | p[u + x] << 9 | p[u + x + 1] << 8 | p[r + x - 1] << 7 | g(X, fy - 1) << 6 | g(X - 1, fy) << 5 | g(X, fy) << 4 | g(X + 1, fy) << 3 | g(X - 1, fy + 1) << 2 | g(X, fy + 1) << 1 | g(X + 1, fy + 1); p[r + x] = d[y * w + x] = z.bit(two, c); } }
    return { w, h, d };
  };
  const trim = (s: Shape): Shape => {
    let l = s.w, r = -1, t = s.h, e = -1; for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.d[y * s.w + x]) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; e = y; }
    if (r < 0) return { w: 0, h: 0, d: new Uint8Array() }; if (!l && !t && r === s.w - 1 && e === s.h - 1) return s; const w = r - l + 1, h = e - t + 1, d = new Uint8Array(w * h); for (let y = 0; y < h; y++) d.set(s.d.subarray((y + t) * s.w + l, (y + t) * s.w + r + 1), y * w); return { w, h, d };
  };
  const place = (shape: Shape) => {
    let left: number, bottom: number;
    if (z.bit(line, 0)) { left = lineLeft + num.get(N.lineX, -BIG - 1, BIG); bottom = lineBottom + num.get(N.lineY, -BIG - 1, BIG) - shape.h + 1; lineLeft = left; lineBottom = bottom; base = [bottom, bottom, bottom]; turn = 0; }
    else { left = right + num.get(N.sameX, -BIG - 1, BIG); const mid = Math.max(Math.min(base[0], base[1]), Math.min(Math.max(base[0], base[1]), base[2])); bottom = mid + num.get(N.sameY, -BIG - 1, BIG); turn = (turn + 1) % 3; base[turn] = bottom; }
    right = left + shape.w - 1; blits.push({ shape, left: left - 1, bottom: bottom - 1 });
  };
  const pick = () => { if (!shapes.length) throw damaged(); return shapes[num.get(N.match, 0, shapes.length - 1)]; };
  try {
    for (let n = 0; n < 4e6; n++) {
      const t = num.get(N.type, 0, 11);
      if (t === 0) { W = num.get(N.size, 0, BIG); H = num.get(N.size, 0, BIG); z.bit(flag, 0); started = true; lineBottom = H; base = [H, H, H]; continue; }
      if (t === 9) { if (started) num.reset(); else { const c = num.get(N.dict, 0, BIG); if (!dict || dict.length < c) throw new Error('This page needs letters kept in another file'); shapes.push(...dict.slice(0, c)); } continue; }
      if (t === 10) { for (let c = num.get(N.noteLen, 0, BIG); c > 0; c--) num.get(N.note, 0, 255); continue; }
      if (t === 11) break; if (!started) throw damaged();
      if (t === 7) { place(pick()); continue; }
      let s: Shape; if (t <= 3 || t === 8) { const w = num.get(N.w, 0, BIG), h = num.get(N.h, 0, BIG); s = direct(w, h); } else { const f = pick(), w = f.w + num.get(N.dw, -BIG - 1, BIG), h = f.h + num.get(N.dh, -BIG - 1, BIG); s = refine(w, h, f); }
      if (t === 8) { const left = num.get(N.col, 1, W), top = num.get(N.row, 1, H); blits.push({ shape: s, left: left - 1, bottom: top - s.h }); continue; }
      if (t === 1 || t === 3 || t === 4 || t === 6) place(s); if (t === 1 || t === 2 || t === 4 || t === 5) shapes.push(trim(s));
    }
  } catch (e) { if (!blits.length) throw e; }   // what was set before the damage stands
  return { w: W, h: H, blits, shapes };
}
