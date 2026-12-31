import { decodeText, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

const fields = [
  ['worktype', 'Type'], ['agent', 'Agent'], ['date', 'Date'], ['description', 'Description'],
  ['material', 'Material'], ['technique', 'Technique'], ['measurements', 'Measurements'],
  ['inscription', 'Inscription'], ['subject', 'Subject'], ['culturalContext', 'Culture'],
  ['stylePeriod', 'Style or period'], ['stateEdition', 'State or edition'], ['location', 'Location'],
  ['relation', 'Relation'], ['rights', 'Rights'], ['source', 'Source'], ['textref', 'Reference'],
];

const text = (x?: Xml) => x?.text.trim() ?? '';
const yes = (v: string) => v === 'true' || v === '1';
const join = (...values: (string | undefined)[]) => values.filter(Boolean).join(' · ');
const typed = (type: string, value: string) => type && value ? type + ' — ' + value : value || type;

function dates(x: Xml) {
  const date = (d?: Xml) => d && text(d) ? (yes(d.attr.circa) ? 'c. ' : '') + text(d) : '';
  const start = date(x.one('earliestDate')), end = date(x.one('latestDate'));
  if (start && end) return start === end ? start : start + '–' + end;
  return start ? 'From ' + start : end ? 'Until ' + end : '';
}

function value(x: Xml) {
  const { type, unit, num, count, extent, relids } = x.attr;
  const parts = (name: string) => x.of(name).map(text).filter(Boolean).join(', ');
  const ids = () => x.of('refid').map(id => typed(id.attr.type, text(id))).join(', ');
  let v: string;
  switch (x.tag) {
    case 'agent': {
      const span = x.one('dates');
      v = join(parts('attribution'), parts('name'), parts('role'), parts('culture'), span && typed(span.attr.type, dates(span)));
      break;
    }
    case 'date': v = dates(x); break;
    case 'measurements': v = [text(x), unit].filter(Boolean).join(' '); break;
    case 'location': case 'source': case 'textref': v = join(parts('name'), ids()); break;
    case 'relation': v = join(text(x), relids); break;
    case 'inscription': v = join(parts('text'), parts('position'), parts('author')); break;
    case 'subject': v = parts('term'); break;
    case 'rights': v = join(parts('rightsHolder'), parts('text')); break;
    case 'stateEdition': v = join(parts('name'), num && count ? num + ' of ' + count : num, parts('description')); break;
    default: v = text(x);
  }
  return join(typed(type, v), extent);
}

// Resolve qualified names in their own scope before using direct-child selectors.
// A collection's fields must never be picked up from its nested works or images.
function qualify(x: Xml, path: Xml[] = []) {
  if (path.length > 12) throw new Error('VRA Core nesting is too deep.');
  path.push(x);
  const i = x.tag.indexOf(':'), ns = i < 0 ? 'xmlns' : 'xmlns:' + x.tag.slice(0, i);
  if (path.findLast(p => Object.hasOwn(p.attr, ns))?.attr[ns] !== 'http://www.vraweb.org/vracore4.htm')
    throw new Error('Unexpected VRA Core namespace.');
  x.tag = x.tag.slice(i + 1);
  for (const child of x.nodes) qualify(child, path);
  path.pop();
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > (4 << 20)) throw new Error('VRA Core catalogue is too large.');
  const src = decodeText(bytes);
  let tags = 0;
  for (const c of src) if (c === '<' && ++tags > 80000) throw new Error('Too many VRA Core tags.');
  const roots = Xml.parse(src).nodes;
  if (roots.length !== 1) throw new Error('Expected one VRA Core root.');
  const root = roots[0];
  qualify(root);

  const cards: { title: string; lines: [string, string][] }[] = [];
  let shortened = false;
  function clip(s: string, limit = 2048) {
    if (s.length <= limit) return s;
    shortened = true;
    return s.slice(0, limit) + '…';
  }
  function record(x: Xml, parent?: string) {
    if (cards.length >= 5000) throw new Error('Too many VRA Core records.');
    const titles = x.one('titleSet'), choices = titles?.of('title').filter(t => text(t)) ?? [];
    const main = choices.find(t => yes(t.attr.pref)) ?? choices[0];
    const title = text(titles?.one('display')) || text(main);
    const lines: [string, string][] = [];
    const add = (label: string, s?: string) => { if (s) lines.push([label, clip(s)]); };
    const kind = x.tag[0].toUpperCase() + x.tag.slice(1);
    add('Record', join(kind, x.attr.id, x.attr.refid));
    add('Part of', parent);
    add('Other titles', choices.filter(t => text(t) !== title).map(value).join('\n'));
    add('Title notes', text(titles?.one('notes')));
    for (const [name, label] of fields) {
      const set = x.one(name + 'Set');
      if (!set) continue;
      // The cataloguer's display phrase takes precedence over the indexing terms.
      add(label, text(set.one('display')) || set.of(name).map(value).filter(Boolean).join('\n'));
      add(label + ' notes', text(set.one('notes')));
    }
    const heading = clip(title || x.attr.id || kind, 256);
    cards.push({ title: heading, lines });
    for (const child of x.nodes) {
      if ((child.is('image') && !x.is('image')) || (child.is('work') && x.is('collection'))) record(child, heading);
    }
  }
  for (const x of root.is('vra') ? root.nodes : [root]) {
    if (['work', 'collection', 'image'].includes(x.tag)) record(x);
  }
  if (!cards.length) throw new Error('No VRA Core records.');
  return {
    view: { kind: 'cards', cards },
    facts: { Records: cards.length, 'Shortened fields': shortened ? 'See XML for full text' : undefined },
    also: [{ name: 'XML', view: { kind: 'text', lang: 'xml', text: src } }],
  };
};
export default open;
