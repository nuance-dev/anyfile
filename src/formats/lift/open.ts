import type { Open } from '../../core/types.ts';
import { esc, Xml } from '../../core/bytes.ts';

const css = `
article + article { margin-top: 1.6em; border-top: 1px solid #8885; padding-top: 1.2em }
article h2 { margin: 0 0 .35em; font: bold 1.65em Georgia, serif }
article small { font: 500 .72rem system-ui; opacity: .65; letter-spacing: .04em }
article p { margin: .25em 0 }
article ol { margin: .5em 0; padding-inline-start: 1.45em }
article ol ol { list-style-type: lower-alpha }
article li + li { margin-top: .85em }
article li::marker { font-weight: bold }
.example { border-inline-start: 2px solid #8886; padding-inline-start: .9em; margin: .6em 0; font-size: .94em }
`;

// LIFT 0.13. A gloss is itself a form. Definitions, examples and translations
// contain forms, each with a writing system and possibly nested text spans.
function form(node: Xml): string {
  const text = node.one('text')?.text.trim();
  if (!text) return '';
  const lang = node.attr.lang;
  if (text.length > 65_536 || lang?.length > 128) throw new Error('LIFT form is too long');
  return `<bdi dir="auto"${lang ? ` lang="${esc(lang)}"` : ''}>${esc(text)}</bdi>${lang ? ` <small>${esc(lang)}</small>` : ''}`;
}
function forms(node?: Xml, separator = ' · ') {
  return node?.of('form').map(form).filter(Boolean).join(separator) ?? '';
}

// Bound recursion before using Xml.text or descending through subsenses.
function check(node: Xml, depth = 0) {
  if (depth > 40) throw new Error('LIFT nesting is too deep');
  for (const child of node.nodes) check(child, depth + 1);
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 12 * 1024 * 1024) throw new Error('LIFT file is too large');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE/i.test(source) || !/<\/lift\s*>/.test(source)) throw new Error('Expected a complete LIFT lexicon');
  let tags = 0;
  for (const c of source) if (c === '<' && ++tags > 250_000) throw new Error('Too many LIFT elements');
  const roots = Xml.parse(source).nodes, root = roots[0];
  if (roots.length !== 1 || root.tag !== 'lift' || !/^0\.\d+$/.test(root.attr.version)) throw new Error('Expected LIFT');
  check(root);

  let entries = 0, senses = 0, skipped = 0;
  function meanings(nodes: Xml[]): string {
    let items = '';
    for (const sense of nodes) {
      const grammar = sense.one('grammatical-info')?.attr.value;
      const gloss = sense.of('gloss').map(form).filter(Boolean).join(' · ');
      const definition = forms(sense.one('definition'), '<br>');
      let body = [grammar && `<i>${esc(grammar)}</i>`, gloss && `<strong>${gloss}</strong>`].filter(Boolean).join(' · ');
      if (definition) body += `<p>${definition}</p>`;
      for (const example of sense.of('example')) {
        const original = forms(example, '<br>');
        const translations = example.of('translation').map(t => forms(t, '<br>')).filter(Boolean);
        if (original) body += `<div class="example"><em>${original}</em>${translations.map(t => `<br>${t}`).join('')}</div>`;
      }
      body += meanings(sense.of('subsense'));
      if (!body) { skipped++; continue; }
      if (++senses > 20_000) throw new Error('Too many LIFT senses');
      items += `<li>${body}</li>`;
    }
    return items ? `<ol>${items}</ol>` : '';
  }

  let html = '';
  for (const entry of root.of('entry')) {
    if (entry.attr.dateDeleted) continue;
    const citation = forms(entry.one('citation')), lexeme = forms(entry.one('lexical-unit'));
    if (!citation && !lexeme) { skipped++; continue; }
    if (++entries > 5000) throw new Error('Too many LIFT entries');
    html += `<article><h2>${citation || lexeme}</h2>`;
    if (citation && lexeme && citation !== lexeme) html += `<p>Lexeme · ${lexeme}</p>`;
    html += meanings(entry.of('sense')) + '</article>';
  }
  if (!entries) throw new Error('No readable LIFT entries');
  return {
    view: { kind: 'doc', html, css },
    facts: { LIFT: root.attr.version, Entries: entries, Senses: senses, 'Skipped entries or senses': skipped || undefined,
      Preview: 'Headwords, senses and examples only' },
  };
};
export default open;
