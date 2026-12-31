import { el } from '../core/host.ts';

const CAP = 8e6;
/** Scrolling for things taller than a browser can hold. `top` is the true place; the scrollbar is a shorter stand-in for it. Draw into `layer`, which stays still. */
export class Scroller {
  top = 0; vw = 0; vh = 0; readonly box: HTMLElement; readonly layer: HTMLElement;
  private inner: HTMLElement; private s = 0; private H = 0; private input = 0; private idle = 0; private raf = 0; private ro: ResizeObserver;
  private readonly total: () => number; private readonly draw: () => void;
  constructor(host: HTMLElement, total: () => number, draw: () => void, sized: () => void) {
    this.total = total; this.draw = draw; const b = this.box = el('div', 'scroll', host); b.tabIndex = 0; b.style.outline = 'none'; this.inner = el('div', '', b); this.layer = el('div', '', this.inner); this.layer.style.cssText = 'position:sticky;top:0;left:0;overflow:hidden';
    b.addEventListener('scroll', this.scrolled, { passive: true }); for (const t of ['wheel', 'touchmove', 'keydown'] as const) b.addEventListener(t, this.touched, { passive: true });
    const size = () => { this.vw = b.clientWidth; this.vh = b.clientHeight; this.layer.style.height = this.vh + 'px'; }; size();
    this.ro = new ResizeObserver(() => { if (b.clientWidth === this.vw && b.clientHeight === this.vh || !b.clientHeight) return; size(); sized(); }); this.ro.observe(b);
  }
  get reach() { return Math.max(0, this.total() - this.vh); }
  private get bar() { return Math.max(1, this.H - this.vh); }
  private touched = () => { this.input = performance.now(); };
  private scrolled = () => {
    const x = this.box.scrollTop, d = x - this.s, r = this.reach, long = r > this.bar + 1; this.s = x; if (!d) return;
    this.top = Math.max(0, Math.min(r, !long ? x : performance.now() - this.input < 1200 && Math.abs(d) < this.vh * 3 ? this.top + d : x / this.bar * r)); this.redraw();
    if (long) { clearTimeout(this.idle); this.idle = window.setTimeout(this.settle, x <= 0 || x >= this.bar - 1 ? 0 : 160); }
  };
  private settle = () => { const r = this.reach; this.box.scrollTop = r > this.bar + 1 ? this.top / r * this.bar : this.top; this.s = this.box.scrollTop; };
  redraw() { cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(this.draw); }
  /** Call when the total changed. Keeps the place and draws at once. */
  fit() { const h = Math.max(this.vh, Math.min(CAP, this.total())); if (h !== this.H) { this.H = h; this.inner.style.height = h + 'px'; } this.go(this.top); }
  go(y: number) { this.top = Math.max(0, Math.min(this.reach, Math.round(y))); this.settle(); cancelAnimationFrame(this.raf); this.draw(); }
  /** Bring y..y+h into sight: a nudge when it is just past an edge, otherwise resting a little above the middle. */
  show(y: number, h: number, head = 40, foot = 64) { const up = this.top + head - y, down = y + h + foot - this.top - this.vh; if (up > 0) this.go(up < h * 4 ? y - head : y - this.vh * .4); else if (down > 0) this.go(down < h * 4 ? this.top + down : y - this.vh * .4); else this.draw(); }
  dispose() { this.ro.disconnect(); clearTimeout(this.idle); cancelAnimationFrame(this.raf); }
}

export async function copyText(t: string) { try { await navigator.clipboard.writeText(t); } catch { const said = document.createElement('textarea'); said.value = t; said.style.cssText = 'position:fixed;opacity:0'; document.body.append(said); said.select(); document.execCommand('copy'); said.remove(); } }
export default () => ({});
