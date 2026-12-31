// HEVC pictures through libde265 (inside libheif's build), with its in-loop filters on, and planes to RGB at full depth.
import type { Bytes } from '../../core/types.ts';
import { fn, load, once, room } from './kit.ts';

type Plane = { d: Uint8Array | Uint16Array; st: number };
export interface Planes { w: number; h: number; bits: number; p: Plane[]; sx: number; sy: number; prim: number; trc: number; mat: number; full: boolean }
interface Lib { HEAPU8: Uint8Array; _malloc(n: number): number; _free(p: number): void; [k: `_de265_${string}`]: (...a: number[]) => number }
/** The shipped build has a 64 KB stack, too small for moving pictures: they overwrite the heap. Its stack pointer (the first global) is given a name here so it can be moved to a larger place. */
export function named(w: Uint8Array): Uint8Array {
  const leb = (p: number) => { let v = 0, s = 0, c; do { c = w[p++]; v |= (c & 127) << s; s += 7; } while (c & 128); return [v, p]; }, put = (v: number) => { const o: number[] = []; do { o.push(v & 127 | (v > 127 ? 128 : 0)); v >>>= 7; } while (v); return o; };
  let p = 8; while (p < w.length) { const id = w[p], [n, at] = leb(p + 1); if (id === 7) { const [count, from] = leb(at), body = [...put(count + 1), ...w.subarray(from, at + n), 2, 115, 112, 3, 0], head = [7, ...put(body.length), ...body], o = new Uint8Array(p + head.length + w.length - at - n); o.set(w.subarray(0, p)); o.set(head, p); o.set(w.subarray(at + n), p + head.length); return o; } p = at + n; } throw new Error('decoder missing');
}
const lib = once(async () => {
  const code = named(await load(new URL('../../../node_modules/libheif-js/libheif-wasm/libheif.wasm', import.meta.url))); let sp: { value: number } | undefined;
  // Its glue expects everything to be ready at once, so no waiting inside.
  const m = fn<(o: object) => Lib>(await import('libheif-js/libheif-wasm/libheif.js'))({ print() {}, printErr() {}, instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => unknown) { const i = new WebAssembly.Instance(new WebAssembly.Module(code as BufferSource), imports); sp = i.exports.sp as unknown as { value: number }; done(i); return i.exports; } });
  const size = 4 << 20, at = m._malloc(size); if (sp && at) sp.value = at + size - 64 & ~15; m._de265_init(); return m;
});

export class Hevc {
  private readonly m: Lib; private readonly d: number; private readonly t: number;
  private constructor(m: Lib) { this.m = m; this.d = m._de265_new_decoder(); this.t = m._malloc(16); }
  static async open() { return new Hevc(await lib()); }
  push(nal: Bytes) { if (!nal.length) return; const p = this.m._malloc(nal.length); if (!p) throw new Error('too large'); this.m.HEAPU8.set(nal, p); this.m._de265_push_NAL(this.d, p, nal.length, 0, 0, 0); this.m._free(p); }
  /** Every picture that is ready. With end, also those held back for reordering. */
  take(end = false, most = 1e9): Planes[] {
    const m = this.m, out: Planes[] = []; if (end) m._de265_flush_data(this.d); let img = 0;
    for (let guard = 0; guard < 1e5; guard++) { const e = m._de265_decode(this.d, this.t), more = m.HEAPU8[this.t], had = out.length; while (out.length < most && (img = m._de265_get_next_picture(this.d))) out.push(this.copy(img)); if (out.length >= most || (e && e < 1000) || (!more && out.length === had)) break; }
    return out;
  }
  private copy(img: number): Planes {
    const m = this.m, w = m._de265_get_image_width(img, 0), h = m._de265_get_image_height(img, 0), bits = m._de265_get_bits_per_pixel(img, 0), f = m._de265_get_chroma_format(img), p: Plane[] = []; room(w, h);
    for (let c = 0; c < (f ? 3 : 1); c++) { const W = m._de265_get_image_width(img, c), H = m._de265_get_image_height(img, c), deep = m._de265_get_bits_per_pixel(img, c) > 8, at = m._de265_get_image_plane(img, c, this.t), st = new DataView(m.HEAPU8.buffer).getInt32(this.t, true), row = W * (deep ? 2 : 1), o = new Uint8Array(row * H); for (let y = 0; y < H; y++) o.set(m.HEAPU8.subarray(at + y * st, at + y * st + row), y * row); p.push({ d: deep ? new Uint16Array(o.buffer) : o, st: W }); }
    return { w, h, bits, p, sx: f === 1 || f === 2 ? 1 : 0, sy: f === 1 ? 1 : 0, prim: m._de265_get_image_colour_primaries(img), trc: m._de265_get_image_transfer_characteristics(img), mat: m._de265_get_image_matrix_coefficients(img), full: !!m._de265_get_image_full_range_flag(img) };
  }
  close() { this.m._de265_free_decoder(this.d); this.m._free(this.t); }
}

/** hvcC: parameter sets, and how long the length before each unit is. */
export function config(b: Bytes) { const sets: Bytes[] = []; let p = 23; for (let i = 0; i < (b[22] ?? 0) && p + 3 <= b.length; i++) { let n = b[p + 1] << 8 | b[p + 2]; p += 3; while (n-- > 0 && p + 2 <= b.length) { const l = b[p] << 8 | b[p + 1]; sets.push(b.subarray(p + 2, p + 2 + l)); p += 2 + l; } } return { sets, len: (b[21] & 3) + 1 }; }
export function* units(b: Bytes, len: number) { let p = 0; while (p + len <= b.length) { let n = 0; for (let i = 0; i < len; i++) n = n * 256 + b[p + i]; p += len; if (!n || p + n > b.length) return; yield b.subarray(p, p + n); p += n; } }

/** RGBA at the picture's own depth. left: colour samples sit on the left pixel (video) rather than between two (JPEG). */
export function rgba({ w, h, bits, p, sx, sy }: Planes, full: boolean, mat: number, left = true): Uint8Array | Uint16Array {
  const max = 2 ** bits - 1, o = bits > 8 ? new Uint16Array(w * h * 4) : new Uint8Array(w * h * 4), Y = p[0], [U, V] = [p[1], p[2]], half = 2 ** (bits - 1), q = 2 ** (bits - 8), a = full ? 1 : max / (219 * q), z = full ? 0 : 16 * q, c = full ? 1 : max / (224 * q), clip = (v: number) => v < 0 ? 0 : v > max ? max : v + .5;
  const [kr, kb] = mat === 1 ? [.2126, .0722] : mat === 9 ? [.2627, .0593] : [.299, .114], kg = 1 - kr - kb, rv = 2 * (1 - kr), bu = 2 * (1 - kb), gu = kb * bu / kg, gv = kr * rv / kg, cw = sx ? (w + 1) >> 1 : w, ch = sy ? (h + 1) >> 1 : h, u = new Float32Array(w), v = new Float32Array(w), lu = new Float32Array(cw + 1), lv = new Float32Array(cw + 1);
  for (let y = 0; y < h; y++) {
    if (U) {
      const y0 = sy ? y >> 1 : y, y1 = sy ? Math.min(ch - 1, Math.max(0, y0 + (y & 1 ? 1 : -1))) : y0, k = sy ? .75 : 1; let i0 = y0 * U.st, i1 = y1 * U.st; for (let x = 0; x < cw; x++, i0++, i1++) { lu[x] = U.d[i0] * k + U.d[i1] * (1 - k); lv[x] = V.d[i0] * k + V.d[i1] * (1 - k); }
      if (!sx) { u.set(lu.subarray(0, w)); v.set(lv.subarray(0, w)); } else for (let x = 0; x < w; x++) { const i = x >> 1, n = left ? x & 1 ? Math.min(cw - 1, i + 1) : i : Math.min(cw - 1, Math.max(0, i + (x & 1 ? 1 : -1))), f = left ? .5 : .75; u[x] = lu[i] * f + lu[n] * (1 - f); v[x] = lv[i] * f + lv[n] * (1 - f); }
    }
    let i = y * Y.st, j = y * w * 4;
    for (let x = 0; x < w; x++, i++, j += 4) {
      const l = (Y.d[i] - z) * a; if (!U) { o[j] = o[j + 1] = o[j + 2] = clip(l); o[j + 3] = max; continue; }
      if (mat === 0) { o[j] = clip((v[x] - z) * a); o[j + 1] = clip(l); o[j + 2] = clip((u[x] - z) * a); }
      else if (mat === 8) { const g = u[x] - half, d = v[x] - half, L = Y.d[i], t = L - g; o[j] = clip((t + d - z) * a); o[j + 1] = clip((L + g - z) * a); o[j + 2] = clip((t - d - z) * a); }
      else { const b = (u[x] - half) * c, r = (v[x] - half) * c; o[j] = clip(l + rv * r); o[j + 1] = clip(l - gu * b - gv * r); o[j + 2] = clip(l + bu * b); }
      o[j + 3] = max;
    }
  }
  return o;
}
