// Finding words in a page without touching it: matches are painted over, the text stays as it is.
type Registry = { get(k: string): unknown; set(k: string, h: unknown): void; delete(k: string): void };
const reg = () => (CSS as unknown as { highlights?: Registry }).highlights, make = (r: Range[]) => new (window as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight(...r);
export const HITS = `::highlight(any-hit){background:rgb(255 204 0/.38)}::highlight(any-on){background:rgb(255 140 0/.7);color:#000}`;

export class Find {
  private highlight: unknown;
  private q = ''; private at = 0; private hits: Range[] = []; private readonly roots: Node[];
  constructor(...roots: Node[]) { this.roots = roots; }
  go(q: string, next?: boolean, back?: boolean): number | void {
    if (q !== this.q) { this.q = q; this.at = 0; this.hits = q.trim() ? this.roots.flatMap(r => this.scan(r, q.trim().toLowerCase())) : []; }
    else if (next && this.hits.length) this.at = (this.at + (back ? -1 : 1) + this.hits.length) % this.hits.length;
    const h = reg(), on = this.hits[this.at]; if (h) { h.set('any-hit', this.highlight = make(this.hits)); if (on) h.set('any-on', make([on])); else h.delete('any-on'); }
    if (on) { const e = on.startContainer.parentElement; for (let d = e?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true; const b = on.getBoundingClientRect(); if (b.top < 60 || b.bottom > innerHeight - 60 || !b.height) e?.scrollIntoView({ block: 'center' }); }
    return q ? this.hits.length : undefined;
  }
  private scan(root: Node, q: string): Range[] {
    // Inline styling can split a word. Separate fields, paragraphs and line breaks cannot form one.
    if (root instanceof Element && root.hasAttribute('data-skip-find')) return [];
    const nodes: [Text, number][] = [], out: Range[] = [];
    let s = '', block: Element | null = null, boundary = false;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, node => {
      if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
      if (node.matches('style,summary,[hidden],[data-skip-find]')) return NodeFilter.FILTER_REJECT;
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
      if (node.localName === 'br') boundary = true;
      return NodeFilter.FILTER_SKIP;
    });
    while (w.nextNode()) {
      const t = w.currentNode as Text, parent = t.parentElement?.closest('article,section,div,p,h1,h2,h3,h4,h5,h6,li,dt,dd,td,th,blockquote,pre,button,time') ?? null;
      if (s && (boundary || parent !== block)) s += '\0';
      block = parent; boundary = false; nodes.push([t, s.length]);
      const l = t.data.toLowerCase(); s += (l.length === t.data.length ? l : t.data).replace(/\s/g, ' ');
    }
    const spot = (n: number): [Text, number] => { let a = 0, z = nodes.length - 1; while (a < z) { const m = a + z + 1 >> 1; nodes[m][1] <= n ? a = m : z = m - 1; } return [nodes[a][0], n - nodes[a][1]]; };
    for (let i = s.indexOf(q); i >= 0 && out.length < 5000; i = s.indexOf(q, i + q.length)) { const r = document.createRange(), [a, x] = spot(i), [b, y] = spot(i + q.length - 1); r.setStart(a, x); r.setEnd(b, y + 1); out.push(r); }
    return out;
  }
  dispose() {
    // A departing view can outlive the next one's first search.
    const h = reg();
    if (h && this.highlight && h.get('any-hit') === this.highlight) { h.delete('any-hit'); h.delete('any-on'); }
  }
}

/** Plain words with their addresses made into links. Nothing opens by itself. python@3.13, icon@2x.png and git@host:path are not addresses. */
export function linked(text: string): Node[] {
  const out: Node[] = []; let last = 0;
  for (const m of text.matchAll(/\bhttps?:\/\/[^\s<>"]+[^\s<>".,;:!?')\]}]|[\w.+-]+@(?!\dx\.)(?:[\w-]+\.)+[a-z]{2,}(?![\w-]|:\S)/gi)) { if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index))); const a = document.createElement('a'); a.href = /^http/i.test(m[0]) ? m[0] : `mailto:${m[0]}`; a.textContent = m[0]; out.push(a); last = m.index + m[0].length; }
  if (last < text.length) out.push(document.createTextNode(text.slice(last))); return out;
}
/** Links leave only when clicked, and never take the window with them. */
export const leave = (e: Event) => { const a = (e.composedPath()[0] as Element).closest?.('a[href]'); if (!a) return; e.preventDefault(); const h = a.getAttribute('href')!; if (/^(https?|mailto|tel):/i.test(h)) window.open(h, '_blank', 'noopener,noreferrer'); };
