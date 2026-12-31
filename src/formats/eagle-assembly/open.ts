import type { Bytes, Cell, Open, Opened } from '../../core/types.ts';

function* records(bytes: Bytes) {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('EAGLE assembly file too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let start = 0, count = 0;
  while (start < text.length) {
    const end = text.indexOf('\n', start);
    if ((end < 0 ? text.length : end) - start > 16384 || ++count > 50000)
      throw new Error('Too many or overlong EAGLE records');
    const line = text.slice(start, end < 0 ? undefined : end).replace(/\r$/, '');
    if (/[\x00-\x08\x0a-\x1f\x7f]/.test(line)) throw new Error('Invalid EAGLE text');
    if (line.trim()) yield line;
    if (end < 0) break;
    start = end + 1;
  }
}

function addPart(seen: Set<string>, part: string) {
  if (seen.size >= 100000 || !/^[^\s,;]{1,128}$/.test(part) || seen.has(part))
    throw new Error('Invalid, duplicate or excessive EAGLE part names');
  seen.add(part);
}

// bom.ulp pads every field to its widest entry. Derive offsets from the
// headings so an empty Value or a space inside a description stays in place.
function bill(lines: Generator<string, void>): Opened {
  let header = lines.next().value ?? '';
  if (header.startsWith('Partlist exported from ')) {
    header = lines.next().value ?? '';
    if (header.trim() === 'Board and schematic are consistent') header = lines.next().value ?? '';
  }
  const grouped = header.startsWith('Qty ');
  const fields = grouped ? /^Qty +Value +Device +Package +Parts(?: +|$)/ :
    /^Part +Value +Device +Package +Description(?: +|$)/;
  if (!fields.test(header) || header.includes('\t')) throw new Error('Unknown EAGLE parts layout');
  const columns = [...header.matchAll(/\S+/g)];
  const names = columns.map(m => m[0]);
  if (names.length > 32 || new Set(names).size !== names.length) throw new Error('Invalid EAGLE columns');
  const rows: Cell[][] = [names], parts = new Set<string>();
  for (const line of lines) {
    if (line.includes('\t') || rows.length * names.length > 500000) throw new Error('Invalid EAGLE table');
    const values = columns.map(({ index }, i) => {
      if (index && index <= line.length && line[index - 1] !== ' ') throw new Error('Misaligned EAGLE field');
      return line.slice(index, columns[i + 1]?.index).trim();
    });
    if (!values[2]) throw new Error('Missing EAGLE device');
    const refs = grouped ? values[4].split(',').map(r => r.trim()) : [values[0]];
    if (grouped && (!/^\d+$/.test(values[0]) || Number(values[0]) !== refs.length))
      throw new Error('EAGLE quantity does not match parts');
    for (const ref of refs) addPart(parts, ref);
    const row: Cell[] = values.map(v => v || null);
    if (grouped) row[0] = refs.length;
    rows.push(row);
  }
  if (!parts.size) throw new Error('Empty EAGLE parts list');
  return { view: { kind: 'table', sheets: [{ name: grouped ? 'By value' : 'Parts', rows, header: true }] },
    facts: { Components: parts.size, 'Line items': rows.length - 1 } };
}

// mount.ulp stores populated parts from either side in mils. mountsmd.ulp
// writes one file per side in millimetres and includes the package name.
function placements(lines: Generator<string, void>, ext: string): Opened {
  const rows: Cell[][] = [], seen = new Set<string>();
  const groups = new Map<string, { value: string; pkg: string; refs: string[] }>();
  let smd = false;
  for (const line of lines) {
    if (!rows.length) smd = !line.includes(';');
    if (line.length > 1024 || (!smd && ext === 'mnb')) throw new Error('Invalid EAGLE mount record');
    let part, value, x, y, angle, pkg = '';
    if (smd) {
      const m = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s(.*)$/.exec(line.trim());
      if (!m) throw new Error('Incomplete EAGLE SMD record');
      [, part, x, y, angle] = m;
      const last = Math.max(m[5].lastIndexOf(' '), m[5].lastIndexOf('\t'));
      if (last < 0) throw new Error('Missing EAGLE package');
      value = m[5].slice(0, last).trim();
      pkg = m[5].slice(last + 1);
    } else {
      const fields = line.split(';').map(v => v.trim());
      if (fields.length !== 5) throw new Error('Incomplete EAGLE mount record');
      [value, x, y, angle, part] = fields;
    }
    addPart(seen, part);
    const coordinate = smd ? /^[+-]?\d{1,7}(?:\.\d{1,6})?$/ : /^[+-]?\d{1,8}$/;
    if (!coordinate.test(x) || !coordinate.test(y) || !/^\d{1,3}(?:\.\d{1,4})?$/.test(angle) || +angle > 360)
      throw new Error('Invalid EAGLE coordinates or rotation');
    const row: Cell[] = [part, value || null, +x, +y, +angle];
    if (smd) row.push(pkg);
    rows.push(row);
    const key = value + '\0' + pkg;
    const group = groups.get(key);
    if (group) group.refs.push(part);
    else groups.set(key, { value, pkg, refs: [part] });
  }
  if (!rows.length) throw new Error('Empty EAGLE placement list');
  const unit = smd ? 'mm' : 'mil', side = smd ? (ext === 'mnb' ? 'Bottom' : 'Top') : undefined;
  const header = ['Part', 'Value', 'X (' + unit + ')', 'Y (' + unit + ')', 'Rotation (°)'];
  if (smd) header.push('Package');
  rows.unshift(header);
  const summary: Cell[][] = [smd ? ['Qty', 'Value', 'Package', 'Parts'] : ['Qty', 'Value', 'Parts']];
  for (const { value, pkg, refs } of groups.values())
    summary.push([refs.length, value || null, ...(smd ? [pkg] : []), refs.join(', ')]);
  return { view: { kind: 'table', sheets: [
    { name: side ? side + ' placements' : 'Placements', rows, header: true },
    { name: smd ? 'By value and package' : 'By value', rows: summary, header: true },
  ] }, facts: { Components: seen.size, Units: unit, Side: side } };
}

const open: Open = (id, { bytes, ext }) => id === 'eagle-bom' ? bill(records(bytes)) : placements(records(bytes), ext);
export default open;
