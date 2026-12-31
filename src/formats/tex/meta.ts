import type { Meta } from '../../core/types.ts';
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Uint8Array, ...a: A) => string) => { let last: Uint8Array | null = null, said: Record<string, string> = {}; return (h: Uint8Array, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const text = memo((b: Uint8Array) => new TextDecoder('latin1').decode(b.subarray(0, 65536))), start = (b: Uint8Array) => text(b.subarray(0, 4096)).replace(/^(\xef\xbb\xbf)?\s+/, '');
const DOC = /^[^%\n]*\\document(?:class|style)\s*(?:\[[^\]]*\])?\s*\{\s*([\w-]+)/m, PKG = /\.(sty|cls|dtx|ins|def|ltx|bst|bbl)$/i;
const cls = (h: Uint8Array) => DOC.exec(text(h))?.[1];
export default [
  { id: 'latex', name: 'LaTeX document', ext: ['tex', 'latex', 'ltx'], group: 'document', sniff: (h, n) => { const c = cls(h); return !!c && c !== 'beamer' && !PKG.test(n); } },
  { id: 'beamer', name: 'LaTeX slides', ext: ['tex'], group: 'document', sniff: (h, n) => cls(h) === 'beamer' && !PKG.test(n) },
  { id: 'latex-package', name: 'LaTeX package', ext: ['sty'], group: 'code', sniff: (h, n) => !/\.(cls|dtx|tex)$/i.test(n) && /^[ \t]*\\ProvidesPackage\b/m.test(text(h)) },
  { id: 'latex-class', name: 'LaTeX class', ext: ['cls'], group: 'code', sniff: (h, n) => !/\.dtx$/i.test(n) && /^[ \t]*\\ProvidesClass\b/m.test(text(h)) },
  { id: 'dtx', name: 'Documented LaTeX source', ext: ['dtx'], group: 'code', sniff: (h, n) => /\.dtx$/i.test(n) && /^%/m.test(text(h)) },
  { id: 'bbl', name: 'LaTeX bibliography', ext: ['bbl'], group: 'document', sniff: h => /^(%[^\n]*\n|\s)*\\(begin\{thebibliography\}|providecommand|newcommand|makeatletter|refsection|datalist|begingroup)/.test(start(h)) && /\\(bibitem|entry\{|begin\{thebibliography\})/.test(text(h)) && !cls(h) },
  { id: 'bibtex', name: 'BibTeX references', ext: ['bib', 'bibtex'], group: 'document', sniff: h => /^[ \t]*@\s*(article|book|booklet|inbook|incollection|inproceedings|conference|manual|mastersthesis|phdthesis|thesis|misc|proceedings|techreport|report|unpublished|online|string|preamble|comment|software|dataset|electronic|patent)\s*[{(]/im.test(text(h)) && !/^\s*(\\|<)/.test(start(h)) },
  { id: 'bst', name: 'BibTeX style', ext: ['bst'], group: 'document', sniff: h => { const t = text(h); return /^[ \t]*ENTRY\s*\{/m.test(t) && /^[ \t]*(FUNCTION|INTEGERS|STRINGS)\s*\{/m.test(t); } },
  { id: 'typst', name: 'Typst document', ext: ['typ', 'typst'], group: 'document', sniff: h => /^#(set (page|text|document|par|heading|math)|import "@preview\/|show(: | heading|\.))/m.test(text(h)) },
  { id: 'dvi', name: 'TeX DVI document', ext: ['dvi'], group: 'document', magic: [{ is: 'F7 02 01 83 92 C0 1C 3B 00 00' }, { is: 'F7 02' }, { is: 'F7 03' }] },
  { id: 'lyx', name: 'LyX document', ext: ['lyx'], group: 'document', magic: [{ is: "'#LyX" }] },
  { id: 'texmacs', name: 'TeXmacs document', ext: ['tm'], group: 'document', magic: [{ is: "'<TeXmacs|" }, { is: "'(document (TeXmacs" }] },
  { id: 'ris', name: 'RIS references', ext: ['ris'], group: 'document', sniff: h => /^TY {1,2}- ?[A-Z]+/m.test(text(h).slice(0, 4000)) },
  { id: 'enw', name: 'EndNote references', ext: ['enw', 'refer'], group: 'document', sniff: h => /^%0 [A-Z][a-z]+/.test(start(h)) && /^%[TADJ] /m.test(text(h)) },
  { id: 'nbib', name: 'PubMed references', ext: ['nbib', 'medline'], group: 'document', sniff: h => /^PMID ?- ?\d+/.test(start(h)) },
  { id: 'ciw', name: 'Web of Science references', ext: ['ciw', 'isi'], group: 'document', sniff: h => /^(\xef\xbb\xbf)?FN (Clarivate|Thomson|ISI)/.test(start(h)) },
  { id: 'endnote-xml', name: 'EndNote library (XML)', ext: ['xml'], group: 'document', sniff: h => { const t = text(h); return /<records>\s*<record>/.test(t) && /<ref-type|name="EndNote"/.test(t); } },
  { id: 'csl-json', name: 'Zotero references (JSON)', ext: ['json', 'csljson'], group: 'document', sniff: h => { const t = text(h); return /^[[{]/.test(start(h)) && /"type"\s*:\s*"(article(-journal|-magazine|-newspaper)?|paper-conference|chapter|book|thesis|webpage|report)"/.test(t) && /"(container-title|issued|DOI|publisher-place)"\s*:/.test(t); } },
  { id: 'csl', name: 'Citation style', ext: ['csl'], group: 'document', sniff: h => /<style[^>]+xmlns="http:\/\/purl\.org\/net\/xbiblio\/csl"/.test(text(h)) },
] satisfies Meta[];
