import type { Cell, Open, View } from '../../core/types.ts';
import { header } from './meta.ts';

type Target = { id: string; names: string[]; catalog: string[]; date: string; notes: string[] };
const types = new Map([['1', 'Solar system'], ['2', 'Star'], ['4', 'Deep sky']]);

// A Julian day begins at noon. Keep the original JD alongside the Gregorian
// rendering, without applying the viewer's local time zone.
function calendar(jd: string) {
  if (!/^\d{1,7}(?:\.\d+)?$/.test(jd)) throw new Error('Invalid SkySafari Julian date');
  const seconds = Math.round((Number(jd) - 2440587.5) * 86400);
  return new Date(seconds * 1000).toISOString().replace('T', ' ').slice(0, -5);
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('SkySafari list exceeds 8 MiB');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (!text.startsWith(header) || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw new Error('Invalid SkySafari list');
  const cards: Extract<View, { kind: 'cards' }>['cards'] = [];
  const rows: Cell[][] = [['Name', 'Type', 'Catalog', 'Observed', 'Julian date', 'Notes', 'Other names', 'Object ID']];
  let current: Target | undefined, objectSize = 0, count = 0, dated = 0, skipped = 0;

  function add(target: Target) {
    const { id, names, catalog, date, notes } = target;
    const title = names[0] || catalog[0] || (id && 'Object ' + id);
    if (!title || !id) throw new Error('Missing SkySafari object identity');
    const type = types.get(id.split(',')[0].trim());
    const observed = date ? calendar(date) : '';
    if (date) dated++;
    const aliases = names.slice(1).join(' · '), numbers = catalog.join(' · '), comment = notes.join('\n');
    const lines: [string, string][] = [];
    if (type) lines.push(['Type', type]);
    if (observed) lines.push(['Observed', observed]);
    if (comment) lines.push(['Notes', comment]);
    const other = names.length ? numbers : catalog.slice(1).join(' · ');
    if (other) lines.push([names.length ? 'Catalog' : 'Other numbers', other]);
    if (aliases) lines.push(['Other names', aliases]);
    if (date) lines.push(['Julian date', date]);
    if (!type || !id.endsWith(',-1,-1')) lines.push(['Object ID', id]);
    cards.push({ title, lines });
    rows.push([title, type ?? null, numbers || null, observed || null, date || null, comment || null, aliases || null, id]);
  }

  for (const [raw] of text.matchAll(/[^\r\n]+/g)) {
    if (raw.length > 16384 || ++count > 200000) throw new Error('SkySafari line limit exceeded');
    const line = raw.trim();
    if (count === 1) {
      if (line !== header) throw new Error('Unsupported SkySafari list version');
      continue;
    }
    if (!line) continue;
    if (line === 'SkyObject=BeginObject') {
      if (current) throw new Error('Nested SkySafari object');
      if (cards.length >= 20000) throw new Error('Too many SkySafari objects');
      objectSize = 0;
      current = { id: '', names: [], catalog: [], date: '', notes: [] };
      continue;
    }
    // The list's own settings, such as its sort order, stand before the first object.
    if (!current && !cards.length && /^(?!SkyObject|EndObject|SkySafari)\w+=/.test(line)) continue;
    if (!current) throw new Error('Expected a SkySafari object');
    if (line === 'EndObject=SkyObject') {
      add(current);
      current = undefined;
      continue;
    }
    objectSize += raw.length;
    if (objectSize > 16384) throw new Error('SkySafari object is too large');
    const eq = line.indexOf('=');
    if (eq <= 0) throw new Error('Invalid SkySafari field');
    const key = line.slice(0, eq), value = line.slice(eq + 1).trim();
    switch (key) {
      case 'ObjectID':
        if (current.id || !/^\d{1,10},\s*-?\d{1,10},\s*-?\d{1,10}$/.test(value)) throw new Error('Invalid SkySafari object ID');
        current.id = value;
        break;
      case 'CatalogNumber': if (value) current.catalog.push(value); break;
      case 'CommonName': if (value) current.names.push(value); break;
      case 'DateObserved':
        if (current.date || !value) throw new Error('Invalid SkySafari observation date');
        current.date = value;
        break;
      case 'Comment': current.notes.push(value.replaceAll('\\n', '\n')); break;
      case 'SkyObject': case 'EndObject': case 'SkySafariObservingListVersion': throw new Error('Invalid SkySafari delimiter');
      default: skipped++;
    }
  }
  if (current || !cards.length) throw new Error('Incomplete SkySafari list');
  return { view: { kind: 'cards', cards },
    also: [{ name: 'Table', view: { kind: 'table', sheets: [{ name: 'Targets', rows, header: true }] } }],
    facts: { Entries: cards.length, 'With observation date': dated, 'Unrecognized fields omitted': skipped || undefined } };
};
export default open;
