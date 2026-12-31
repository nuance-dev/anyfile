// Very large pictures: a small whole at once, then sharp tiles for what is in the window, made when needed and forgotten when not.
export const T = 512; const KEEP = 320, WHOLE = 2048;
type Px = Uint8Array | Uint8ClampedArray;
export interface Tile { k: number; x: number; y: number; bmp: ImageBitmap | null; born: number; used: number }

/** Box average of a w*h part of the picture, at most 4 x 4 samples per pixel. Alpha weights colour, so edges do not go dark. */
function shrink(px: Px, W: number, sx: number, sy: number, sw: number, sh: number, w: number, h: number): ImageData {
  const out = new ImageData(w, h), o = out.data, fx = sw / w, fy = sh / h, nx = Math.max(1, Math.min(4, Math.round(fx))), ny = Math.max(1, Math.min(4, Math.round(fy)));
  if (nx === 1 && ny === 1 && sw === w && sh === h) { for (let y = 0; y < h; y++) { const a = ((sy + y) * W + sx) * 4; o.set(px.subarray(a, a + w * 4), y * w * 4); } return out; }
  const cols = new Int32Array(w * nx); for (let i = 0; i < cols.length; i++) cols[i] = (sx + Math.min(sw - 1, Math.floor((i + .5) * fx / nx))) * 4;
  for (let y = 0, q = 0; y < h; y++) {
    const rows: number[] = []; for (let j = 0; j < ny; j++) rows.push((sy + Math.min(sh - 1, Math.floor((y * ny + j + .5) * fy / ny))) * W * 4);
    for (let x = 0; x < w; x++, q += 4) {
      let r = 0, g = 0, b = 0, a = 0; for (let j = 0; j < ny; j++) for (let i = x * nx, e = i + nx; i < e; i++) { const p = rows[j] + cols[i], A = px[p + 3]; r += px[p] * A; g += px[p + 1] * A; b += px[p + 2] * A; a += A; }
      if (a) { o[q] = r / a; o[q + 1] = g / a; o[q + 2] = b / a; o[q + 3] = a / (nx * ny); }
    }
  }
  return out;
}

export class Tiles {
  whole!: ImageBitmap; private map = new Map<string, Tile>(); private busy = 0; private off = false; private raf = 0; private want: Tile[] = []; private going = new Set<string>();
  readonly w: number; readonly h: number; private px: Px | null; readonly src: ImageBitmap | null; private changed: () => void;
  constructor(w: number, h: number, px: Px | null, src: ImageBitmap | null, changed: () => void) { this.w = w; this.h = h; this.px = px; this.src = src; this.changed = changed; }
  private cut(sx: number, sy: number, sw: number, sh: number, w: number, h: number) { return this.px ? createImageBitmap(shrink(this.px, this.w, sx, sy, sw, sh, w, h)) : createImageBitmap(this.src!, sx, sy, sw, sh, w === sw && h === sh ? {} : { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }); }
  async start() { const f = Math.min(1, WHOLE / Math.max(this.w, this.h)); this.whole = await this.cut(0, 0, this.w, this.h, Math.max(1, Math.round(this.w * f)), Math.max(1, Math.round(this.h * f))); return this; }
  /** Tiles to draw for a window, coarse first. scale is device pixels per picture pixel; the rest is in picture pixels. */
  see(scale: number, x0: number, y0: number, x1: number, y1: number, now: number): Tile[] {
    this.want = []; if (scale <= this.whole.width / this.w * 1.05) return [];
    const k = Math.max(0, Math.floor(Math.log2(1 / scale) + .02)), z = T * 2 ** k, cx = (x0 + x1) / 2 / z - .5, cy = (y0 + y1) / 2 / z - .5; let full = true;
    for (let y = Math.max(0, Math.floor(y0 / z)); y * z < Math.min(y1, this.h); y++) for (let x = Math.max(0, Math.floor(x0 / z)); x * z < Math.min(x1, this.w); x++) { const id = `${k}/${x}/${y}`, t = this.map.get(id); if (t) { t.used = now; if (now - t.born < 200) full = false; } else { full = false; this.want.push({ k, x, y, bmp: null, born: 0, used: now }); } }
    this.want.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)); if (this.want.length) this.pump();
    const hit = (t: Tile) => { const q = T * 2 ** t.k; return t.x * q < x1 && (t.x + 1) * q > x0 && t.y * q < y1 && (t.y + 1) * q > y0; };
    return [...this.map.values()].filter(t => (full ? t.k === k : t.k >= k) && hit(t)).sort((a, b) => b.k - a.k);
  }
  private pump() {
    if (this.raf) return; this.raf = requestAnimationFrame(() => {
      this.raf = 0; const t0 = performance.now();
      while (!this.off && this.want.length && this.busy < 6 && performance.now() - t0 < 8) {
        const t = this.want.shift()!, id = `${t.k}/${t.x}/${t.y}`, z = T * 2 ** t.k, sx = t.x * z, sy = t.y * z, sw = Math.min(z, this.w - sx), sh = Math.min(z, this.h - sy); if (this.map.has(id) || this.going.has(id)) continue; this.busy++; this.going.add(id);
        this.cut(sx, sy, sw, sh, Math.max(1, Math.ceil(sw / 2 ** t.k)), Math.max(1, Math.ceil(sh / 2 ** t.k))).then(b => { this.busy--; this.going.delete(id); if (this.off || this.map.has(id)) return b.close(); t.bmp = b; t.born = t.used = performance.now(); this.map.set(id, t); this.trim(); this.changed(); }, () => { this.busy--; });
      }
      if (this.want.length && !this.off && this.busy < 6) this.pump();
    });
  }
  private trim() { if (this.map.size <= KEEP) return; for (const [id, t] of [...this.map].sort((a, b) => a[1].used - b[1].used).slice(0, this.map.size - KEEP)) { t.bmp?.close(); this.map.delete(id); } }
  dispose() { this.off = true; cancelAnimationFrame(this.raf); this.whole?.close(); this.src?.close(); this.map.forEach(t => t.bmp?.close()); this.map.clear(); }
}
