import { decodeText, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

// The shared XML reader recovers from mismatched tags. A broken Item boundary
// could give one position the next one's quantity, so check nesting first.
function parse(source: string) {
  const stack: string[] = [];
  const element = /<(\/?)([\w.:-]+)/y;
  const attribute = /[ \t\r\n]+[\w.:-]+[ \t\r\n]*=[ \t\r\n]*(?:"[^"<]*"|'[^'<]*')/y;
  const finish = /[ \t\r\n]*(\/?)>/y;
  let tags = 0, fields = 0;
  for (let i = source.indexOf('<'); i >= 0; i = source.indexOf('<', i + 1)) {
    if (++tags > 200000) throw new Error('Oversized GAEB XML');
    const end = source.startsWith('<!--', i) ? '-->' : source.startsWith('<![CDATA[', i) ? ']]>' :
      source.startsWith('<?', i) ? '?>' : '';
    if (end) {
      const j = source.indexOf(end, i + 2);
      if (j < 0) throw new Error('Incomplete GAEB XML');
      i = j + end.length - 1;
      continue;
    }
    element.lastIndex = i;
    const tag = element.exec(source);
    if (!tag) throw new Error('Invalid GAEB XML');
    let cursor = element.lastIndex;
    if (!tag[1]) {
      attribute.lastIndex = cursor;
      while (attribute.test(source)) {
        if (++fields > 150000) throw new Error('Too many GAEB attributes');
        cursor = attribute.lastIndex;
      }
    }
    finish.lastIndex = cursor;
    const close = finish.exec(source);
    if (!close) throw new Error('Invalid GAEB XML');
    if (tag[1]) {
      if (close[1] || stack.pop() !== tag[2]) throw new Error('Mismatched GAEB tags');
    } else if (!close[1]) {
      if (stack.length >= 48) throw new Error('GAEB XML nested too deeply');
      stack.push(tag[2]);
    }
    i = finish.lastIndex - 1;
  }
  if (stack.length) throw new Error('Incomplete GAEB XML');
  const doc = Xml.parse(source), root = doc.one('GAEB');
  if (!root || doc.nodes.length !== 1) throw new Error('Expected a GAEB document');
  const prefix = root.tag.slice(0, root.tag.indexOf(':') + 1);
  const ns = prefix ? 'xmlns:' + prefix.slice(0, -1) : 'xmlns', namespace = root.attr[ns];
  function check(x: Xml) {
    if (x.tag.slice(0, x.tag.lastIndexOf(':') + 1) !== prefix || (x.attr[ns] !== undefined && x.attr[ns] !== namespace))
      throw new Error('Mixed GAEB namespaces');
    for (const node of x.nodes) check(node);
  }
  check(root);
  // Before 3.2 the address held a date, the same for every kind of GAEB file.
  const address = /^http:\/\/www\.gaeb\.de\/GAEB_DA_XML\/(?:DA83\/(3\.\d)|20\d{4})$/.exec(namespace ?? '');
  if (!address) throw new Error('Expected GAEB DA XML X83');
  const version = root.one('GAEBInfo')?.one('Version')?.text.trim() || address[1] || '3.1';
  return { root, version };
}

// Flatten GAEB rich text into inert cells. Keep inline spans together but
// separate paragraphs, breaks and table cells. Never read embedded image data.
function prose(node?: Xml): string {
  const parts: string[] = [];
  function visit(x: Xml) {
    if (x.is('Image') || x.is('attachment') || x.is('Style') || x.is('CtlgAssign')) return;
    const block = ['p', 'div', 'br', 'li', 'td', 'tr', 'page', 'Text', 'TextOutlTxt', 'TextComplement'].some(t => x.is(t));
    if (block) parts.push(' ');
    for (const child of x.kids) typeof child === 'string' ? parts.push(child) : visit(child);
    if (block) parts.push(' ');
  }
  if (node) visit(node);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

function description(item: Xml) {
  const d = item.one('Description'), full = d?.one('CompleteText');
  const outline = prose((full ?? d)?.one('OutlineText')?.one('OutlTxt') ?? d?.one('OutlineText'));
  const detail = prose(full?.one('DetailTxt') ?? (full?.one('OutlineText') ? undefined : full));
  return [outline || detail, outline && detail !== outline ? detail : ''];
}

const value = (x: Xml, tag: string) => x.one(tag)?.text.trim() ?? '';
function decimal(x: Xml, tag: string) {
  const nodes = x.of(tag);
  if (!nodes.length) return '';
  const number = nodes[0].text.trim();
  if (nodes.length !== 1 || nodes[0].nodes.length || number.length > 32 ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(number)) throw new Error('Invalid GAEB quantity');
  return number;
}

function quantity(x: Xml) {
  const qty = decimal(x, 'Qty');
  if (!x.one('QtyTBD')) return qty;
  if (value(x, 'QtyTBD') !== 'Yes' || qty) throw new Error('Invalid GAEB quantity');
  return 'TBD';
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('GAEB file too large');
  const { root, version } = parse(decodeText(bytes));
  const award = root.one('Award'), boq = award?.one('BoQ') ?? root, body = boq.one('BoQBody');
  if ((award && value(award, 'DP') !== '83') || !body) throw new Error('Expected an X83 bill of quantities');

  const items = [['Position', 'Work', 'Quantity', 'Unit', 'Section', 'Specification', 'Provisional', 'Item ID']];
  const splits = [['Position', 'Split', 'Quantity', 'Unit', 'Share (%)', 'Catalogue assignments']];
  const parts = [['Position', 'Part', 'Work', 'Quantity', 'Unit', 'Specification']];
  let remaining = 6000000, omitted = 0;
  function add(rows: string[][], row: string[]) {
    for (const cell of row) remaining -= cell.length;
    if (remaining < 0 || rows.length > 30000) throw new Error('GAEB table too large');
    rows.push(row);
  }
  function position(x: Xml, parent: string) {
    const part = x.attr.RNoPart?.trim(), index = x.attr.RNoIndex?.trim() ?? '';
    if (!/^\w{1,14}$/.test(part || '') || !/^\w?$/.test(index)) throw new Error('Invalid GAEB position');
    return [parent, part, index].filter(Boolean).join('.');
  }
  function walk(container: Xml, parent: string, section: string) {
    for (const x of container.nodes) {
      if (x.is('BoQCtgy') && container.is('BoQBody')) {
        const next = x.one('BoQBody'), label = prose(x.one('LblTx'));
        if (label.length > 1024) throw new Error('GAEB section label too large');
        if (next) walk(next, position(x, parent), [section, label].filter(Boolean).join(' › '));
      } else if (x.is('Itemlist') && container.is('BoQBody')) {
        walk(x, parent, section);
      } else if (x.is('Item') && container.is('Itemlist')) {
        const pos = position(x, parent), [work, detail] = description(x), unit = value(x, 'QU');
        const qty = quantity(x);
        if (!work && (!qty || qty === 'TBD')) { omitted++; continue; }
        const provisional = value(x, 'Provis').replace(/^(With|Without)Total$/, '$1 total');
        add(items, [pos, work, qty, unit, section, detail, provisional, x.attr.ID ?? '']);
        for (const [i, split] of x.of('QtySplit').entries()) {
          const amount = decimal(split, 'Qty'), pct = decimal(split, 'QtyPcnt');
          if (!!amount === !!pct) throw new Error('Invalid GAEB split');
          const codes = split.of('CtlgAssign').map(a => [value(a, 'CtlgID'), value(a, 'CtlgCode')].join(' / '));
          add(splits, [pos, String(i + 1), amount, amount ? unit : '', pct, codes.join(' · ')]);
        }
        for (const part of x.of('SubDescr')) {
          const [title, spec] = description(part);
          add(parts, [pos, value(part, 'SubDNo'), title, quantity(part), value(part, 'QU'), spec]);
        }
      } else omitted++;
    }
  }
  walk(body, '', '');
  if (items.length === 1) throw new Error('No readable GAEB items');
  const sheets = [{ name: 'Items', rows: items, header: true }];
  if (splits.length > 1) sheets.push({ name: 'Quantity splits', rows: splits, header: true });
  if (parts.length > 1) sheets.push({ name: 'Subitems', rows: parts, header: true });
  const project = root.one('PrjInfo'), info = boq.one('BoQInfo');
  return { view: { kind: 'table', sheets }, facts: {
    'GAEB DA XML': version, Project: project && (value(project, 'LblPrj') || value(project, 'NamePrj')),
    Bill: info && [value(info, 'Name'), value(info, 'LblBoQ')].filter(Boolean).join(' · '),
    Items: items.length - 1, 'Omitted entries': omitted || undefined,
    Scope: 'Item text and scheduled quantities only. Excludes calculations, attachments and tender conditions.',
  } };
};
export default open;
