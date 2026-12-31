import type { Bytes, Input, Open } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

// https://brat.nlplab.org/standoff.html
type Span = [number, number];
type Mention = { id: string; label: string; spans: Span[]; text: string };
type Link = { id: string; label: string; args: [string, string][]; value?: string };
const utf8 = new TextDecoder('utf-8', { fatal: true });
const invalid = () => new Error('Invalid brat annotation.');

function parse(bytes: Bytes) {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('This annotation file exceeds 2 MiB.');
  const input = utf8.decode(bytes);
  if (input.includes('\0')) throw invalid();
  const mentions: Mention[] = [], links: Link[] = [], ids = new Map<string, Mention | Link>();
  let parts = 0;
  for (const match of input.matchAll(/[^\r\n]+/g)) {
    const line = match[0];
    if (line.length > 8192 || mentions.length + links.length >= 5000) throw new Error('The brat annotation limit was exceeded.');
    const [id, body, ...rest] = line.split('\t');
    if (!/^(?:[TERAMN#]\d{1,12}|\*)$/.test(id) || !body || ids.has(id)) throw invalid();
    const text = rest.join('\t');
    if (id[0] === 'T') {
      const split = body.indexOf(' '), label = body.slice(0, split);
      if (split <= 0 || !text) throw invalid();
      const spans: Span[] = [];
      for (const pair of body.slice(split + 1).split(';')) {
        if (!/^\d+ \d+$/.test(pair)) throw invalid();
        const [a, b] = pair.split(' ').map(Number);
        if (a < (spans.at(-1)?.[1] ?? 0) || a >= b || !Number.isSafeInteger(b)) throw invalid();
        spans.push([a, b]);
      }
      const mention = { id, label, spans, text };
      mentions.push(mention);
      ids.set(id, mention);
      parts += spans.length;
    } else {
      const [label, ...fields] = body.split(' ');
      const link: Link = { id, label, args: [] };
      if (!label || fields.includes('') || (rest.length && !'#N'.includes(id[0]))) throw invalid();
      switch (id[0]) {
        case 'E':
        case 'R': {
          const event = id[0] === 'E';
          if (event) fields.unshift(label);
          else if (fields.length !== 2) throw invalid();
          for (const field of fields) {
            const [role, target, extra] = field.split(':');
            if (!role || !target || extra !== undefined) throw invalid();
            if (event && !link.args.length) {
              if (!target.startsWith('T')) throw invalid();
              link.label = role;
              link.args.push(['Trigger', target]);
            } else link.args.push([role, target]);
          }
          break;
        }
        case '*':
          if (label !== 'Equiv' || fields.length < 2) throw invalid();
          for (const target of fields) link.args.push(['', target]);
          break;
        case 'A':
        case 'M':
          if (fields.length < 1 || fields.length > 2) throw invalid();
          link.args.push(['', fields[0]]);
          link.value = fields[1] ?? 'true';
          break;
        case 'N':
          if (label !== 'Reference' || fields.length !== 2 || !/^[^:]+:.+$/.test(fields[1]) || !text) throw invalid();
          link.args.push(['', fields[0]]);
          link.value = fields[1] + ' · ' + text;
          break;
        case '#':
          if (fields.length > 1 || !text) throw invalid();
          if (fields.length) link.args.push(['', fields[0]]);
          link.value = text;
      }
      if (link.args.some(([, target]) => !/^[TERAMN#]\d{1,12}$/.test(target))) throw invalid();
      links.push(link);
      if (id !== '*') ids.set(id, link);
      parts += link.args.length;
    }
    if (parts > 12000) throw new Error('Too many spans or references.');
  }
  if (!mentions.length) throw invalid();
  mentions.sort((a, b) => a.spans[0][0] - b.spans[0][0]);
  return { mentions, links, ids };
}

// Offsets count Unicode characters. Check the reference text before showing any
// context, including the spaces inserted between discontinuous fragments.
async function context({ name, sibling }: Input, mentions: Mention[]) {
  if (!/^[^/\\:\0]+\.ann$/i.test(name)) return { status: 'No matching text file' };
  let bytes;
  try { bytes = await sibling(name.slice(0, -4) + '.txt'); }
  catch { return { status: 'Could not read the text file' }; }
  if (!bytes) return { status: 'No matching text file' };
  if (bytes.length > 256 * 1024) return { status: 'Text exceeds 256 KiB' };
  let chars;
  try { chars = Array.from(utf8.decode(bytes)); }
  catch { return { status: 'Text is not UTF-8' }; }
  const spans: Span[] = [];
  for (const m of mentions) {
    // A short annotation cannot cause repeated large copies of the source.
    const size = m.spans.reduce((n, [a, b]) => n + (b - a), m.spans.length - 1);
    if (size > m.text.length || m.spans.at(-1)![1] > chars.length ||
        m.spans.map(([a, b]) => chars.slice(a, b).join('')).join(' ') !== m.text)
      return { status: 'Text does not match ' + m.id };
    spans.push(...m.spans);
  }
  // Highlight overlapping ranges only once, even when they cross.
  let end = 0, html = '';
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    if (end >= b) continue;
    if (a > end) html += esc(chars.slice(end, a).join(''));
    html += '<mark>' + esc(chars.slice(Math.max(a, end), b).join('')) + '</mark>';
    end = b;
  }
  return { status: 'Matched', html: html + esc(chars.slice(end).join('')) };
}

const open: Open = async (_, input) => {
  const { mentions, links, ids } = parse(input.bytes);
  const source = await context(input, mentions);
  const missing = new Set<string>();
  function ref([role, id]: [string, string]) {
    const item = ids.get(id);
    const prefix = role ? esc(role) + ' ' : '';
    if (!item) {
      missing.add(id);
      return prefix + '<code>' + id + '</code> (missing)';
    }
    // Resolve one hop only. A file can contain cyclic or highly shared references.
    const name = 'text' in item ? item.text : item.label;
    const short = name.length > 80 ? name.slice(0, 80).replace(/[\uD800-\uDBFF]$/, '') + '…' : name;
    return prefix + `<a href="#ann-${id}">${esc(short)} <small>${id}</small></a>`;
  }
  const rows = mentions.map(m => {
    const ranges = m.spans.map(([a, b]) => a + '–' + b).join(', ');
    return `<tr id="ann-${m.id}"><td><code>${m.id}</code></td><td style="white-space:pre-wrap">${esc(m.text)}</td><td>${esc(m.label)}</td><td>${ranges}</td></tr>`;
  });
  const details = links.map(l => {
    const title = l.id === '*' ? '' : `<code>${l.id}</code> `;
    const parts = l.args.map(ref);
    if (l.value) parts.push(esc(l.value));
    return `<p${l.id === '*' ? '' : ` id="ann-${l.id}"`}>${title}<strong>${esc(l.label)}</strong><br>${parts.join(' · ')}</p>`;
  });
  const html = (source.html ? `<p style="white-space:pre-wrap">${source.html}</p>` : '') +
    '<h2>Text spans</h2><table><thead><tr><th>ID</th><th>Text</th><th>Label</th><th>Start–end</th></tr></thead><tbody>' +
    rows.join('') + '</tbody></table>' + (links.length ? '<h2>Linked annotations</h2>' + details.join('') : '');
  return {
    view: { kind: 'doc', html },
    facts: { 'Text annotations': mentions.length, 'Other annotations': links.length, 'Source text': source.status,
      Offsets: 'Zero-based, end excluded', 'Missing references': missing.size || undefined },
  };
};
export default open;
