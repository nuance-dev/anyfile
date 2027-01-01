import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

// CollateX TEI parallel segmentation. Text outside an app is common to every
// witness. A witness can be named for the first time well after its first omission.
const CX = 'http://interedition.eu/collatex/ns/1.0', tei = 'http://www.tei-c.org/ns/1.0';   // often left out
function namespace(node: Xml, parent?: Xml, root?: Xml) {
  const key = node.tag.includes(':') ? 'xmlns:' + node.tag.split(':')[0] : 'xmlns';
  return node.attr[key] ?? parent?.attr[key] ?? root?.attr[key];
}

const open: Open = (_, { bytes }) => {
  const limit = new Error('This collation is too large to display');
  const invalid = new Error('Invalid or unsupported CollateX apparatus');
  if (bytes.length > 2_000_000) throw limit;
  const source = decodeText(bytes);
  if (!source.includes(CX) || /<!DOCTYPE|<!ENTITY/i.test(source)) throw invalid;
  let tags = 0;
  for (let i = 0; i < source.length; i++) if (source[i] === '<' && ++tags > 50_000) throw limit;

  const doc = Xml.parse(source), roots = doc.nodes, root = roots[0];
  if (roots.length !== 1 || !root.is('apparatus') || namespace(root) !== CX ||
      doc.kids.some(k => typeof k === 'string' && k.trim()) ||
      !source.includes('</' + root.tag + '>')) throw invalid;

  const witnesses = new Set<string>(), parts: (string | Map<string, string>)[] = [];
  let variants = 0, assignments = 0;
  for (const app of root.kids) {
    if (typeof app === 'string') { parts.push(esc(app)); continue; }
    if (!app.is('app') || (namespace(app, root) ?? tei) !== tei) throw invalid;
    const readings = new Map<string, string>();
    // A group only says which readings count as the same.
    for (const rdg of app.kids.flatMap(k => typeof k !== 'string' && k.is('rdgGrp') ? k.kids : [k])) {
      if (typeof rdg === 'string') { if (rdg.trim()) throw invalid; continue; }
      if (!rdg.is('rdg') || (namespace(rdg, app, root) ?? tei) !== tei || rdg.nodes.length || !rdg.attr.wit) throw invalid;
      if (rdg.attr.wit.length > 8192) throw limit;
      const text = esc(rdg.text);
      for (const token of rdg.attr.wit.trim().split(/\s+/)) {
        const id = token.replace(/^#/, '');
        if (!id || readings.has(id)) throw invalid;
        witnesses.add(id);
        if (id.length > 128 || witnesses.size > 64 || ++assignments > 40_000) throw limit;
        readings.set(id, text);
      }
    }
    if (!readings.size) throw invalid;
    parts.push(readings);
    variants++;
  }
  let budget = 4_000_000;
  if (!variants) {
    const text = parts.join('').trim();
    if (text.length > budget) throw limit;
    if (!text) throw invalid;
    return { view: { kind: 'doc', html: '<p>' + text + '</p>' }, facts: { Variants: 0 } };
  }

  // Bound both the number of comparisons and repeated long passages before joining.
  if (parts.length * witnesses.size > 40_000) throw limit;
  const put = (s: string) => { budget -= s.length; if (budget < 0) throw limit; return s; };
  const ids = [...witnesses], html: string[] = [];
  for (const id of ids) {
    html.push('<h3>' + esc(id) + '</h3><p>');
    let n = 0;
    for (const part of parts) {
      if (typeof part === 'string') { html.push(put(part)); continue; }
      const text = part.get(id);
      if (text?.trim()) html.push('<mark>', put(text), '</mark>');
      n++;
      html.push(put(`<sup><a href="#v${n}">${n}</a></sup>`));
    }
    html.push('</p>');
  }
  // Each target is one document note, including the names of the witnesses
  // that agree. This also keeps the comparison readable on narrow screens.
  html.push('<h2>Variants</h2><table><thead><tr><th>#</th><th>Readings by witness</th></tr></thead><tbody>');
  let n = 0;
  for (const part of parts) {
    if (typeof part === 'string') continue;
    const groups = new Map<string, string[]>();
    for (const id of ids) {
      const text = part.get(id)?.trim() ?? '';
      if (!groups.has(text)) groups.set(text, []);
      groups.get(text)!.push(put(esc(id)));
    }
    n++;
    html.push(`<tr><th>${n}</th><td id="v${n}">`);
    const readings = [...groups].map(([text, names]) =>
      '<b>' + names.join(', ') + '</b> ' + put(text || '<i>omitted</i>'));
    html.push(readings.join(' · '), '</td></tr>');
  }
  html.push('</tbody></table>');
  return { view: { kind: 'doc', html: html.join('') }, facts: { Witnesses: ids.length, Variants: variants } };
};
export default open;
