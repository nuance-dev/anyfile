import { decodeText, Xml } from '../../core/bytes.ts';
import type { Cell, Open, Opened, View } from '../../core/types.ts';
import { schema } from './meta.ts';

const terms = 'http://rs.tdwg.org/dwc/terms/';
const xsi = 'http://www.w3.org/2001/XMLSchema-instance';
const first = ['scientificName', 'vernacularName', 'eventDate', 'occurrenceStatus', 'individualCount',
  'locality', 'countryCode', 'basisOfRecord', 'occurrenceID', 'decimalLatitude', 'decimalLongitude',
  'geodeticDatum', 'coordinateUncertaintyInMeters'];

// Only three levels are meaningful. Resolve prefixes where they are used, including local overrides.
function namespace(tag: string, ...scope: Xml[]) {
  const colon = tag.indexOf(':'), key = colon < 0 ? 'xmlns' : 'xmlns:' + tag.slice(0, colon);
  return scope.find(x => Object.hasOwn(x.attr, key))?.attr[key];
}

function coordinate(s: string | null | undefined, limit: number) {
  if (!s || s.length > 40 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return;
  const n = Number(s);
  if (Math.abs(n) <= limit) return n;
}

type RecordRow = Map<string, string | null>;
type Features = Extract<View, { kind: 'map' }>['features'];

function plot(row: RecordRow, features: Features) {
  const lat = coordinate(row.get('decimalLatitude'), 90), lon = coordinate(row.get('decimalLongitude'), 180);
  if (lat === undefined || lon === undefined || !/^(?:WGS ?84|EPSG:4326)$/i.test(row.get('geodeticDatum') ?? '')) return;
  const props: Record<string, Cell> = {};
  for (const key of first) {
    const v = row.get(key);
    if (v && v.length <= 256 && !v.includes('<')) props[key] = v;
  }
  // A survey reporting absence must not look like another sighting.
  const label = props.scientificName ?? props.vernacularName ?? props.occurrenceID;
  const name = [label, props.occurrenceStatus].filter(Boolean).join(' · ');
  const color = row.get('occurrenceStatus')?.toLowerCase() === 'absent' ? '#bc601b' : undefined;
  features.push({ type: 'point', coords: [[[lon, lat]]], name, props, color });
}

// Xml.parse recovers from mismatched tags. For flat records this could attach a
// field to the wrong observation, so check the structure before building a tree.
function checkStructure(xml: string) {
  const stack: string[] = [];
  let tags = 0;
  const tokens = /<!--.*?-->|<\?.*?\?>|<!\[CDATA\[.*?\]\]>|<(\/?)([\w:.-]{1,256})(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/sy;
  for (let i = xml.indexOf('<'); i !== -1; i = xml.indexOf('<', tokens.lastIndex)) {
    if (++tags > 200000) throw new Error('Too many XML tags.');
    tokens.lastIndex = i;
    const match = tokens.exec(xml);
    if (!match) throw new Error('Malformed XML or unsupported DTD.');
    if (!match[2]) continue;
    if (match[0].length > 16384) throw new Error('XML tag is too long.');
    if (match[1]) {
      if (stack.pop() !== match[2]) throw new Error('Mismatched XML tags.');
    } else if (!match[0].endsWith('/>')) {
      stack.push(match[2]);
      if (stack.length > 16) throw new Error('Darwin Core XML is nested too deeply.');
    }
  }
  if (stack.length) throw new Error('Incomplete Darwin Core XML.');
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 << 20) throw new Error('Simple Darwin Core file is too large.');
  const xml = decodeText(bytes);
  checkStructure(xml);
  const roots = Xml.parse(xml).nodes, root = roots[0];
  if (roots.length !== 1 || !root.is('SimpleDarwinRecordSet') || namespace(root.tag, root) !== schema)
    throw new Error('Expected a Simple Darwin Core record set.');
  const records = root.nodes;
  if (records.length > 10000) throw new Error('Too many Darwin Core records.');

  const columns = new Set<string>(), rows: RecordRow[] = [], features: Features = [];
  const names = new Map<string, { present: number; absent: number; other: number }>();
  let skipped = 0;
  for (const record of records) {
    if (!record.is('SimpleDarwinRecord') || namespace(record.tag, record, root) !== schema)
      throw new Error('Unexpected element in Darwin Core record set.');
    const row: RecordRow = new Map();
    for (const field of record.nodes) {
      const ns = namespace(field.tag, field, record, root);
      const prefix = ns === terms ? '' : ns === 'http://purl.org/dc/terms/' ? 'dcterms:' : ns === 'http://purl.org/dc/elements/1.1/' ? 'dc:' : null;
      if (prefix === null || field.nodes.length) { skipped++; continue; }
      const key = prefix + field.tag.slice(field.tag.indexOf(':') + 1);
      if (key.length > 128 || row.has(key)) throw new Error('Invalid or repeated Darwin Core term.');
      const nil = Object.entries(field.attr).some(([k, v]) => k.endsWith(':nil') && (v === 'true' || v === '1') && namespace(k, field, record, root) === xsi);
      row.set(key, nil ? null : field.text.trim() || null);
      columns.add(key);
      if (columns.size > 384 || columns.size * records.length > 1000000) throw new Error('Darwin Core table is too wide.');
    }
    if (!row.size) throw new Error('No readable Darwin Core terms in record.');
    rows.push(row);
    plot(row, features);
    const name = row.get('scientificName');
    if (name) {
      const counts = names.get(name) ?? { present: 0, absent: 0, other: 0 };
      const status = row.get('occurrenceStatus')?.toLowerCase();
      if (status === 'present') counts.present++;
      else if (status === 'absent') counts.absent++;
      else counts.other++;
      names.set(name, counts);
    }
  }
  if (!rows.length) throw new Error('No Darwin Core records.');
  const keys = [...first.filter(k => columns.has(k)), ...[...columns].filter(k => !first.includes(k))];
  const sheets: Extract<View, { kind: 'table' }>['sheets'] = [
    { name: 'Records', header: true, rows: [keys, ...rows.map(row => keys.map(k => row.get(k) ?? null))] },
  ];
  if (names.size) sheets.push({ name: 'Scientific names', header: true, rows: [
    ['Scientific name', 'Records', 'Present', 'Absent', 'Other or unspecified'],
    ...Array.from(names, ([name, c]) => [name, c.present + c.absent + c.other, c.present, c.absent, c.other]),
  ] });
  const also: Opened['also'] = [];
  if (features.length) also.push({ name: 'WGS 84 locations', view: { kind: 'map', features } });
  also.push({ name: 'XML', view: { kind: 'text', text: xml, lang: 'xml' } });
  return { view: { kind: 'table', sheets }, also, facts: {
    Records: rows.length, 'Scientific names': names.size, 'Mapped records': features.length,
    'Without a valid WGS 84 pair': rows.length - features.length || undefined,
    'Foreign or structured fields omitted': skipped || undefined,
  } };
};
export default open;
