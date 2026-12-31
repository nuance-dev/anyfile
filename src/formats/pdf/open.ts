import type { Open, Opened } from '../../core/types.ts';
import type { Pdf } from './pdfium.ts';

const mm = (w: number, h: number) => { const [a, b] = [w, h].map(v => Math.round(v * 25.4 / 72)); return `${a} × ${b} mm`; };

/** A file cut short or with a broken index: the other engine looks for whatever pages are still in there. */
async function rescue(bytes: Uint8Array, why: unknown): Promise<Opened> {
  if (bytes.length > 60e6) throw why; const { vectorDoc, vectorPage } = await import('./vector.ts'), doc = await vectorDoc(bytes, false).catch(() => { throw why; }); if (!doc.numPages) throw why;
  const page = async (i: number) => { const v = await vectorPage(doc, i); return { w: v.w, h: v.h, svg: v.svg }; }, first = await page(0).catch(() => { throw why; }); return { view: { kind: 'pages', count: doc.numPages, size: [first.w, first.h] }, facts: { Pages: doc.numPages, State: 'Damaged, some parts may be missing' }, page: i => i ? page(i) : first };
}

const open: Open = async (id, { bytes, name }) => {
  if (id === 'fdf' || id === 'xfdf') return (await import('./forms.ts')).openForm(id, bytes);
  if (id === 'xps' || id === 'oxps') return (await import('./xps.ts')).openXps(bytes);
  const { Pdf: Reader, Locked } = await import('./pdfium.ts'), { pager } = await import('./pages.ts'); let pdf: Pdf;
  try { pdf = await Reader.open(bytes); } catch (e) { if (e instanceof Locked) return { view: { kind: 'cards', cards: [{ title: 'Locked', lines: [['', 'This file opens with a password']] }] } }; return rescue(bytes, e); }
  const seen = new Set<string>(), files = pdf.files().map(f => { let n = f.name.replace(/^<\d+>/, '').replace(/^.*[\\/]/, '') || 'File'; for (let i = 2; seen.has(n); i++) n = n.replace(/( \d+)?(\.[^.]*)?$/, (_, _n, e) => ` ${i}${e ?? ''}`); seen.add(n); return { ...f, name: n }; });
  if (!pdf.count && !files.length) throw new Error('no pages');
  const page = pager(pdf, bytes), size = pdf.count ? pdf.size(0) : [612, 792] as [number, number], pages: Opened['view'] = { kind: 'pages', count: pdf.count, size };
  const facts = { Title: pdf.meta('Title'), Author: pdf.meta('Author'), Pages: pdf.count > 1 ? pdf.count : undefined, 'Page size': pdf.count ? mm(...size) : undefined, 'Made with': pdf.meta('Creator') || pdf.meta('Producer'), 'Files inside': files.length || undefined }; if (facts.Title === name) facts.Title = '';
  const read = (p: string) => { const f = files.find(f => f.name === p); if (!f) throw new Error(`no ${p}`); return f.read(); };
  if (files.length && (id === 'pdf-portfolio' || !pdf.count || await page.portfolio())) return { view: { kind: 'files', entries: files.map(f => ({ path: f.name, size: f.size })) }, facts, read, page, also: pdf.count ? [{ name: 'Cover', view: pages }] : undefined };
  return { view: pages, facts, page, ...(files.length ? { read, also: [{ name: 'Files', view: { kind: 'files', entries: files.map(f => ({ path: f.name, size: f.size })) } }] } : {}) };
};
export default open;
