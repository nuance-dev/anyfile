import { decodeText } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { parseBib, parseCslJson, parseEndnote, parseTags, openRefs } from './refs.ts';

const read: Open = async (id, input) => {
  const text = decodeText(input.bytes).replace(/^\ufeff/, ''), source = (lang?: string) => ({ kind: 'text' as const, text, lang });
  switch (id) {
    case 'latex': case 'beamer': case 'bbl': case 'dtx': return (await import('./paper.ts')).openPaper(id, text, input);
    case 'latex-package': case 'latex-class': return { view: source('latex'), facts: { Name: /\\Provides(?:Package|Class)\s*\{([^}]*)\}/.exec(text)?.[1], Version: /\\Provides(?:Package|Class)\s*\{[^}]*\}\s*\[\s*([\d/-]+\s+v?[\d.]+)/.exec(text)?.[1] } };
    case 'bibtex': return openRefs(parseBib(text).refs, source('bibtex'));
    case 'ris': case 'enw': case 'nbib': case 'ciw': return openRefs(parseTags(text, id), source());
    case 'endnote-xml': return openRefs(parseEndnote(text), source('xml'));
    case 'csl-json': return openRefs(parseCslJson(JSON.parse(text)), source('json'));
    case 'bst': return (await import('./bst.ts')).openBst(text);
    case 'csl': return (await import('./csl.ts')).openCsl(text);
    case 'typst': return (await import('./typst.ts')).openTypst(text, input);
    case 'lyx': return (await import('./lyx.ts')).openLyx(text, input);
    case 'texmacs': return (await import('./texmacs.ts')).openTexmacs(text, input);
  }
  throw new Error('unknown');
};
/** What cannot be set can still be read as typed. */
const open: Open = async (id, input) => {
  if (!input.bytes.length) throw new Error('This file is empty.');
  if (id === 'dvi') { const { openDvi } = await import('./dvi.ts'); try { return await openDvi(input.bytes); } catch { throw new Error('This file is damaged, and none of its pages can be read.'); } }
  try { return await read(id, input); } catch { const text = decodeText(input.bytes); return { view: { kind: 'text', text }, facts: { Shown: 'As typed: it is cut off or damaged' } }; }
};
export default open;
