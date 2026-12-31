// The bytes themselves: numbers on the left, letters on the right, the whole file as a thin strip to scrub.
import type { Bytes } from '../core/types.ts';
import { el } from '../core/host.ts';
import { size as human } from '../core/bytes.ts';
import { kindOf, type Find } from './hex-scan.ts';
import { Scroller } from './tree-scroll.ts';

const H = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0')), clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export type Colours = { kinds: [number, number, number][]; dark: boolean };

export class ByteView {
  a = -1; z = -1; side: 'hex' | 'text' = 'hex'; hits: number[] = []; long = 0; cur = -1; finds: Find[] = [];
  readonly sc: Scroller; private b: Bytes; private look: Colours; private cv: HTMLCanvasElement; private strip: HTMLCanvasElement; private thumb: HTMLElement; private hover = -1; private cols = 16; private cw = 7.5; private LH = 22; private x0 = 0; private off = 8; private size = 12.5; private rowsH = 0; private down = -1; private font: string; private changed: () => void; private dead = false;
  constructor(host: HTMLElement, b: Bytes, look: Colours, changed: () => void) {
    this.b = b; this.look = look; this.changed = changed; this.font = getComputedStyle(document.documentElement).getPropertyValue('--mono'); this.off = Math.max(6, (b.length - 1).toString(16).length);
    this.sc = new Scroller(host, () => this.height, () => this.draw(), () => this.fit()); this.sc.box.style.scrollbarWidth = 'none'; this.cv = el('canvas', '', this.sc.layer); this.cv.style.cssText = 'display:block;width:100%;height:100%;cursor:text';
    this.strip = el('canvas', '', host); this.strip.style.cssText = 'position:absolute;right:16px;top:40px;width:8px;height:calc(100% - 80px);border-radius:4px;touch-action:none'; this.thumb = el('div', '', host); this.thumb.style.cssText = 'position:absolute;right:12px;width:16px;border-radius:6px;box-shadow:0 0 0 1.5px var(--ink),0 0 0 3px var(--bg);pointer-events:none';
    const scrub = (e: PointerEvent) => { const r = this.strip.getBoundingClientRect(); this.sc.go(clamp((e.clientY - r.top) / r.height, 0, 1) * this.height - this.sc.vh / 2); }; this.strip.onpointerdown = e => { this.strip.setPointerCapture(e.pointerId); scrub(e); }; this.strip.onpointermove = e => { if (e.buttons) scrub(e); };
    const box = this.sc.box; box.onpointermove = e => { const h = this.at(e, this.down >= 0); if (this.down >= 0 && h >= 0) this.pick(this.down, h); else if (h !== this.hover) { this.hover = h; this.sc.redraw(); } }; box.onpointerleave = () => { this.hover = -1; this.sc.redraw(); };
    box.onpointerdown = e => { if (e.button || e.pointerType === 'touch') return; const h = this.at(e); if (h < 0) { this.a = this.z = -1; this.changed(); return this.draw(); } this.down = e.shiftKey && this.a >= 0 ? this.a : h; this.pick(this.down, h); box.setPointerCapture(e.pointerId); }; box.onpointerup = () => { this.down = -1; }; box.onclick = e => { if (this.a < 0) { const h = this.at(e); if (h >= 0) this.pick(h, h); } };
  }
  private get height() { return 40 + Math.ceil(this.b.length / this.cols) * this.LH + 72; }
  private wideAt(c: number) { return this.off + 3 + c * 3 + Math.ceil(c / 8) + 1 + c; }
  private xHex(i: number) { return this.x0 + (this.off + 3 + i * 3 + (i >> 3)) * this.cw; } private xText(i: number) { return this.x0 + (this.off + 3 + this.cols * 3 + Math.ceil(this.cols / 8) + 1 + i) * this.cw; }
  get step() { return this.cols; }
  get range(): [number, number] { return [Math.min(this.a, this.z), Math.max(this.a, this.z) + 1]; }
  pick(a: number, z: number) { this.a = a; this.z = z; this.changed(); this.sc.redraw(); }
  zoom(k: number) { const p = this.top; this.size = k ? clamp(this.size * k, 8, 30) : 12.5; this.fit(); this.go(p, 0); }
  /** First byte in sight. */
  get top() { return Math.max(0, Math.floor((this.sc.top - 40) / this.LH)) * this.cols; }
  go(p: number, rest = .35) { this.sc.go(40 + Math.floor(p / this.cols) * this.LH - this.sc.vh * rest); }
  see(p: number) { this.sc.show(40 + Math.floor(p / this.cols) * this.LH, this.LH, 40, 80); }
  fit() {
    const { vw, vh } = this.sc; if (!vw || !vh) return; const d = devicePixelRatio || 1, g = this.cv.getContext('2d')!; this.cv.width = Math.round(vw * d); this.cv.height = Math.round(vh * d); g.font = `${this.size}px ${this.font}`; this.cw = g.measureText('0'.repeat(50)).width / 50; this.LH = Math.round(this.size * 1.76);
    const p = this.top; this.cols = [32, 16, 8].find(c => this.wideAt(c) * this.cw <= vw - 100) ?? 4; this.x0 = Math.max(16, (vw - 28 - this.wideAt(this.cols) * this.cw) / 2); this.map(); if (p) this.sc.top = 40 + Math.floor(p / this.cols) * this.LH; this.sc.fit();
  }
  private map() { const h = Math.round(this.strip.clientHeight); if (h < 8 || h === this.rowsH) return; this.rowsH = h; this.strip.width = 1; this.strip.height = h; const g = this.strip.getContext('2d')!, m = g.createImageData(1, h), per = this.b.length / h; for (let i = 0; i < h; i++) { const mid = (i + .5) * per, [r, gr, bl] = this.look.kinds[kindOf(this.b, Math.max(0, Math.floor(mid - Math.max(48, per / 2))), Math.min(this.b.length, Math.ceil(mid + Math.max(48, Math.min(per / 2, 4096)))))]; m.data.set([r, gr, bl, 255], i * 4); } g.putImageData(m, 0, 0); }
  private at(e: { clientX: number; clientY: number }, near = false) {
    const r = this.sc.box.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top + this.sc.top - 40, row = Math.floor(y / this.LH), t0 = this.xText(0), h1 = this.xHex(this.cols - 1) + 2 * this.cw; if ((y < 0 || row * this.cols >= this.b.length) && !near) return -1; let c: number;
    const text = this.down >= 0 ? this.side === 'text' : x >= t0 - this.cw * 1.5; if (text) c = Math.floor((x - t0) / this.cw); else { c = 0; while (c < this.cols - 1 && x > this.xHex(c + 1) - this.cw / 2) c++; if (x < this.xHex(0) - this.cw || x > h1 + this.cw) c = near ? c : -1; }
    if (near) c = clamp(c, 0, this.cols - 1); if (c < 0 || c >= this.cols) return -1; if (this.down < 0) this.side = text ? 'text' : 'hex'; const p = row * this.cols + c; return p < this.b.length && p >= 0 ? p : near ? clamp(p, 0, this.b.length - 1) : -1;
  }
  draw() {
    if (this.dead || !this.sc.vh || !this.cv.width) return; const g = this.cv.getContext('2d')!, d = devicePixelRatio || 1, { vw, vh, top } = this.sc, b = this.b, n = this.cols, { cw, LH } = this, css = getComputedStyle(this.sc.box), v = (k: string) => css.getPropertyValue(k), dark = this.look.dark; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, vw, vh); g.font = `${this.size}px ${this.font}`; g.textBaseline = 'middle';
    const faint = v('--faint'), ink = v('--ink'), soft = v('--soft'), accent = v('--accent'), low = dark ? '#74c7d6' : '#0c7285', high = dark ? '#efae7c' : '#b3500b', r0 = Math.max(0, Math.floor((top - 40) / LH)), r1 = Math.min(Math.ceil(b.length / n), Math.ceil((top + vh - 40) / LH)), from = r0 * n, to = Math.min(b.length, r1 * n);
    /** A stretch of bytes as one soft shape per row, on both sides. */
    const mark = (a: number, z: number, fill: string, alpha: number, r = 4) => { a = Math.max(a, from); z = Math.min(z, to); if (a >= z) return; g.fillStyle = fill; g.globalAlpha = alpha; for (let q = Math.floor(a / n); q * n < z; q++) { const c0 = Math.max(0, a - q * n), c1 = Math.min(n, z - q * n) - 1, y = 40 + q * LH - top, f = c0 === 0 && q * n > a, l = c1 === n - 1 && (q + 1) * n < z, k = [f ? 0 : r, q * n + n < z && !l ? r : l ? 0 : r]; g.beginPath(); const rr = [f && c0 === 0 ? 0 : r, a > (q - 1) * n + c1 ? r : 0, l || k[1] === 0 ? 0 : r, l ? 0 : r]; g.roundRect(this.xHex(c0) - cw / 2, y, this.xHex(c1) - this.xHex(c0) + cw * 3, LH, rr); g.roundRect(this.xText(c0) - 1, y, (c1 - c0 + 1) * cw + 2, LH, rr); g.fill(); } g.globalAlpha = 1; };
    let lo = 0, hi = this.finds.length; while (lo < hi) { const m = (lo + hi) >> 1; if (this.finds[m].at < to) lo = m + 1; else hi = m; } for (let i = lo - 1, k = 0; i >= 0 && k < 60; i--, k++) { const f = this.finds[i]; if (f.end <= from || f.bytes) continue; mark(f.at, f.end, accent, dark ? .1 : .055); const y = Math.max(40 + Math.floor(f.at / n) * LH - top, 8) + LH / 2, x = this.xText(n) + cw * 2, t = `${f.kind}, ${human(f.end - f.at)}`; g.font = `12px ${css.fontFamily}`; if (x + g.measureText(t).width < vw - 40) { g.fillStyle = accent; g.fillText(t, x, y); } g.font = `${this.size}px ${this.font}`; }
    if (this.hits.length) { let l = 0, h = this.hits.length; while (l < h) { const m = (l + h) >> 1; if (this.hits[m] < from - this.long) l = m + 1; else h = m; } for (; l < this.hits.length && this.hits[l] < to; l++) mark(this.hits[l], this.hits[l] + this.long, dark ? '#ffd65c' : '#ffcd28', l === this.cur ? (dark ? .5 : .9) : dark ? .22 : .38); }
    if (this.a >= 0) { const [a, z] = this.range; mark(a, z, accent, dark ? .36 : .2); } if (this.hover >= 0 && this.down < 0) mark(this.hover, this.hover + 1, ink, .09);
    for (let q = r0; q < r1; q++) {
      const y = 40 + q * LH - top + LH / 2 + .5, p = q * n; g.fillStyle = faint; g.globalAlpha = .8; g.fillText(p.toString(16).padStart(this.off, '0'), this.x0, y); g.globalAlpha = 1;
      for (let c = 0; c < n && p + c < b.length; c++) { const x = b[p + c], say = x > 31 && x < 127; g.fillStyle = x === 0 ? faint : say ? ink : x === 255 ? soft : x < 128 ? low : high; if (x === 0) g.globalAlpha = .55; g.fillText(H[x], this.xHex(c), y); if (x === 32) { /* a space is a space */ } else if (say) g.fillText(String.fromCharCode(x), this.xText(c), y); else { g.globalAlpha = x ? .45 : .3; g.fillText('·', this.xText(c), y); } g.globalAlpha = 1; }
    }
    const sh = this.strip.clientHeight, total = this.height, th = Math.max(14, vh / total * sh); this.thumb.style.height = th + 'px'; this.thumb.style.top = 40 + (sh - th) * (top / Math.max(1, total - vh)) + 'px'; const all = total > vh + 1; this.strip.hidden = !all; this.thumb.hidden = !all;
  }
  /** What was picked, as people paste it. */
  copied() { const [a, z] = this.range, s = this.b.subarray(a, Math.min(z, a + 4e6)); return this.side === 'text' ? new TextDecoder('latin1').decode(s).replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '.') : Array.from(s, x => H[x]).join(' '); }
  dispose() { this.dead = true; this.sc.dispose(); }
}
export default () => ({});
