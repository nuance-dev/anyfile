// Many notebooks are handwriting on top of a PDF. The PDF reader draws the paper; when it cannot, only the ink is shown.
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { base64 } from './ink.ts';
const open = new WeakMap<Bytes, Promise<Opened | null>>();
const load = async (b: Bytes): Promise<Opened | null> => { try { const m = await import('../pdf/open.ts'); return await m.default('pdf', { name: 'paper.pdf', ext: 'pdf', bytes: b.slice(), sibling: async () => null }); } catch { return null; } };
export async function pdfPage(b: Bytes, i: number): Promise<Page | null> {
  let o = open.get(b); if (!o) open.set(b, o = load(b)); const d = await o; if (!d || d.view.kind !== 'pages') return null;
  try { return ('pages' in d.view ? d.view.pages[i] : i < d.view.count ? await d.page?.(i) : null) ?? null; } catch { return null; }
}
/** ink(w, h) draws in the page's own units, top left origin. */
export async function onPdf(b: Bytes, i: number, ink: (w: number, h: number) => string, bare: () => Page | Promise<Page>): Promise<Page> {
  const p = await pdfPage(b, i); if (!p) return bare(); const over = ink(p.w, p.h), wrap = (s: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${p.w} ${p.h}">${s}${over}</svg>`;
  if (p.svg) return { w: p.w, h: p.h, svg: wrap(p.svg.replace(/^[\s\S]*?(<svg[^>]*>)/i, (_, t: string) => `${t.replace(/\s(?:x|y|width|height)="[^"]*"/g, '').slice(0, 4)} width="${p.w}" height="${p.h}"${/\sviewBox=/.test(t) ? '' : ` viewBox="0 0 ${p.w} ${p.h}"`}${t.replace(/\s(?:x|y|width|height)="[^"]*"/g, '').slice(4)}`)) };
  if (p.image?.blob) return { w: p.w, h: p.h, svg: wrap(`<image width="${p.w}" height="${p.h}" href="data:${p.image.blob.type};base64,${base64(p.image.blob.data)}"/>`) };
  // A drawn page and an SVG lie on each other in the same leaf.
  return { w: p.w, h: p.h, image: p.image, html: p.html, svg: wrap('') };
}
