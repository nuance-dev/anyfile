import type { Bytes, Page } from '../../core/types.ts';
import { Pdf, png } from './pdfium.ts';
import { vectorDoc, vectorPage, type Doc } from './vector.ts';

/** Pages of a PDF: shapes when the page can be said in shapes, pixels when it cannot. Words lie over both. */
export function pager(pdf: Pdf, b: Bytes) {
  let doc: Promise<Doc | null> | null = null, bad = 0; const vector = (why?: (s: string) => void) => doc ??= b.length < 60e6 ? vectorDoc(b).catch(e => { why?.(String(e)); return null; }) : Promise.resolve(null);
  const page = async (i: number, why?: (s: string) => void): Promise<Page> => {
    if (bad < 12) try {
      const d = await vector(why);
      if (d && d.numPages === pdf.count) { const v = await vectorPage(d, i), t = pdf.page(i, false); if (v.letters < t.letters * .5) throw new Error('letters are missing'); if (Math.abs(v.w / v.h / (t.pw / t.ph) - 1) < .01) { bad = 0; return { w: t.pw, h: t.ph, svg: v.svg, html: t.words || undefined }; } }
    } catch (e) { bad++; why?.(String(e)); }
    const d = pdf.page(i); return { w: d.pw, h: d.ph, image: { w: d.w, h: d.h, blob: { type: 'image/png', data: await png(d.rgba, d.w, d.h) } }, html: d.words || undefined };
  };
  return Object.assign(page, { portfolio: async () => { try { return !!(await (await vector())?.getMetadata())?.info.IsCollectionPresent; } catch { return false; } } });
}
