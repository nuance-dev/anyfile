// Finding words on a canvas of pictures. Only the text of a board is laid out, unseen, to learn where each word stands.
import DOMPurify from 'dompurify';
import { el } from '../core/host.ts';
import { rooted, fromHtml, type Arts } from './boards-art.ts';
import type { Box } from './boards-camera.ts';
import { matches, pattern, words } from './pages-ink.ts';

export interface Hit { board: number; nth: number }   // nth -1: the board's name
const SVG = 'http://www.w3.org/2000/svg', KEEP = /^(id|class|style|transform|x|y|dx|dy|rotate|width|height|viewBox|preserveAspectRatio|font.*|text.*|letter-spacing|word-spacing|dominant-baseline|baseline-shift|writing-mode|xml:space|lengthAdjust)$/i;
const copy = (e: Element, deep: boolean) => { const n = e.cloneNode(deep) as Element; if (!deep) for (const a of [...n.attributes]) if (!KEEP.test(a.name)) n.removeAttribute(a.name); return n; };

export class Words {
  private texts = new Map<number, string>(); private bones = new Map<number, Element | null>(); private readonly arts: Arts;
  constructor(arts: Arts) { this.arts = arts; }
  /** The drawing with everything but its words taken out. */
  private async bone(i: number): Promise<Element | null> {
    if (this.bones.has(i)) return this.bones.get(i)!; const b = this.arts.boards[i], p = await this.arts.page(i), src = p.html !== undefined ? fromHtml(p.html, b) : p.svg; let out: Element | null = null;
    if (src && /<(text|foreignObject)[\s>]/i.test(src)) {
      const doc = new DOMParser().parseFromString(rooted(src, b, b.w, b.h), 'text/html'), from = doc.querySelector('svg'), made = new Map<Element, Element>();
      if (from) { const root = copy(from, false); made.set(from, root); from.querySelectorAll('style').forEach(s => { const t = document.createElementNS(SVG, 'style'); t.textContent = s.textContent!.replace(/@import[^;]*;|url\((?!\s*["']?data:)[^)]*\)/gi, ''); root.append(t); });
        const put = (e: Element): Element => { let n = made.get(e); if (!n) { n = copy(e, false); made.set(e, n); put(e.parentElement!).append(n); } return n; };
        from.querySelectorAll('text,foreignObject').forEach(t => { if (!t.closest('defs,symbol,clipPath,mask,pattern') && !t.parentElement!.closest('text,foreignObject')) put(t.parentElement!).append(copy(t, true)); });
        out = DOMPurify.sanitize(root.outerHTML, { RETURN_DOM_FRAGMENT: true, FORCE_BODY: true, ADD_TAGS: ['foreignObject'], HTML_INTEGRATION_POINTS: { foreignobject: true } })!.firstElementChild; }
    }
    this.bones.set(i, out); return out;
  }
  async count(i: number, re: RegExp): Promise<number> { let t = this.texts.get(i); if (t === undefined) { const b = await this.bone(i); this.texts.set(i, t = b ? words(b) : ''); } let n = 0; for (const _ of t.matchAll(re)) { void _; n++; } return n; }
  /** Boxes of one match, in the canvas's own units. A match over two lines has two. */
  async where(h: Hit, re: RegExp, host: HTMLElement): Promise<Box[]> {
    const b = this.arts.boards[h.board], e = await this.bone(h.board); if (!e || h.nth < 0) return []; const k = 2000 / Math.max(b.w, b.h), box = el('div', '', host), in_ = el('div', '', box); box.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden'; in_.style.cssText = `width:${b.w * k}px;height:${b.h * k}px`;
    const sh = in_.attachShadow({ mode: 'open' }), s = e.cloneNode(true) as SVGElement; s.style.cssText += ';display:block;width:100%;height:100%'; sh.append(s);
    try { return (matches(s, re, in_)[h.nth] ?? []).map(r => ({ x: b.x + r.x * b.w, y: b.y + r.y * b.h, w: r.w * b.w, h: r.h * b.h })); } finally { box.remove(); }
  }
}
export { pattern };
