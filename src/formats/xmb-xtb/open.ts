import { decodeText, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

type Form = [variant: string, text: string];

// Angular emits a separate message for an ICU choice. Walk its branches, never
// evaluate an expression or invent a count. Keep unsupported patterns verbatim.
function forms(text: string): Form[] | undefined {
  const header = /\s*\{\s*([\w.-]{1,80})\s*,\s*(plural|selectordinal|select)\s*,\s*/y;
  const branch = /(=\d{1,20}|[\w.-]{1,80})\s*\{/y;
  const result: Form[] = [];
  function choice(start: number, end: number, path: string[]): boolean {
    header.lastIndex = start;
    const match = header.exec(text);
    if (!match || path.length >= 8) return false;
    let i = header.lastIndex;
    const seen = new Set<string>();
    while (i < end) {
      while (i < end && /\s/.test(text[i])) i++;
      if (text[i] === '}') return seen.size > 0 && !text.slice(i + 1, end).trim();
      branch.lastIndex = i;
      const key = branch.exec(text)?.[1];
      if (!key || seen.has(key) || seen.size >= 64) return false;
      seen.add(key);
      const from = branch.lastIndex;
      let depth = 1;
      for (i = from; i < end; i++) {
        if (text[i] === "'" && /[{}#]/.test(text[i + 1])) return false;
        if (text[i] === '{') depth++;
        if (text[i] === '}' && --depth === 0) break;
      }
      if (i >= end || result.length >= 128) return false;
      const label = [...path, match[1] + ' ' + key];
      header.lastIndex = from;
      if (header.test(text)) {
        if (!choice(from, i, label)) return false;
      } else result.push([label.join(' / '), text.slice(from, i)]);
      i++;
    }
    return false;
  }
  return choice(0, text.length, []) ? result : undefined;
}

// Source references and placeholder examples describe a message. Keep them out of its text.
function message(node: Xml, source: boolean) {
  const parts: string[] = [], refs: string[] = [];
  const examples: string[][] = [];
  for (const child of node.kids) {
    if (typeof child === 'string') parts.push(child);
    else if (source && child.tag === 'source' && !child.nodes.length) refs.push(child.text);
    else if (child.tag === 'ph' && /^[\w.:-]{1,160}$/.test(child.attr.name ?? '')) {
      if (child.nodes.some(x => !source || x.tag !== 'ex' || x.nodes.length)) return;
      parts.push('⟨' + child.attr.name + '⟩');
      if (source) {
        const example = child.one('ex')?.text ?? child.text;
        if (example) examples.push([child.attr.name, example]);
      } else if (child.text.trim()) return;
    } else return;
  }
  return { text: parts.join(''), refs: refs.join(', '), examples };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Message bundle too large');
  const xml = decodeText(bytes);
  if (/<!ENTITY\s/.test(xml)) throw new Error('Custom XML entities are unsupported');
  let tags = 0, attributes = 0;
  for (let i = xml.indexOf('<'); i >= 0; i = xml.indexOf('<', i + 1)) {
    if (++tags > 160_000) throw new Error('Too many XML tags');
  }
  for (let i = xml.indexOf('='); i >= 0; i = xml.indexOf('=', i + 1)) {
    if (++attributes > 300_000) throw new Error('Too many XML attributes');
  }
  const source = id === 'xmb', tag = source ? 'messagebundle' : 'translationbundle';
  const doc = Xml.parse(xml), root = doc.nodes[0];
  if (doc.nodes.length !== 1 || root.tag !== tag || !new RegExp('</' + tag + '\\s*>').test(xml) ||
      doc.kids.some(x => typeof x === 'string' && x.trim())) throw new Error('Expected ' + tag);
  const lang = root.attr.lang;
  const title = source ? 'Message' : 'Translation' + (/^[\w-]{1,36}$/.test(lang ?? '') ? ' (' + lang + ')' : '');
  const rows = [[title, 'Variant', 'ID', ...(source ? ['Description', 'Meaning', 'Source'] : [])]];
  const examples = [['Placeholder', 'Example', 'ID']];
  let messages = 0, skipped = 0, variants = 0, unsplit = 0, size = 0;
  for (const node of root.nodes) {
    const key = node.attr.id ?? (source ? node.attr.name : '');
    const item = node.tag === (source ? 'msg' : 'translation') && message(node, source);
    if (!key || !item) { skipped++; continue; }
    const context = source ? [node.attr.desc ?? '', node.attr.meaning ?? '', item.refs] : [];
    const choices = forms(item.text);
    if (choices) variants += choices.length;
    else if (/,\s*(plural|selectordinal|select)\s*,/.test(item.text)) unsplit++;
    // Bound repeated IDs, descriptions and branch labels as well as the input.
    const extra = context.reduce((n, s) => n + s.length, key.length);
    for (const [variant, value] of choices ?? [['', item.text]]) {
      size += extra + variant.length + value.length;
      if (size > 16_000_000 || rows.length > 100_000) throw new Error('Too many message variants');
      rows.push([value, variant, key, ...context]);
    }
    for (const [name, value] of item.examples) {
      size += name.length + value.length + key.length;
      if (size > 16_000_000) throw new Error('Too many placeholder examples');
      examples.push([name, value, key]);
    }
    messages++;
  }
  if (!messages) throw new Error('No readable messages');
  const sheets = [{ name: source ? 'Messages' : 'Translations', header: true, rows }];
  if (examples.length > 1) sheets.push({ name: 'Placeholders', header: true, rows: examples });
  return {
    view: { kind: 'table', sheets },
    facts: { Messages: messages, Language: lang, Variants: variants || undefined,
      'Skipped entries': skipped || undefined, 'Unsplit patterns': unsplit || undefined },
    also: [{ name: 'Source XML', view: { kind: 'text', text: xml, lang: 'xml' } }],
  };
};
export default open;
