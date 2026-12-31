import type { Cell, Open } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';

// CTF MEG File Formats, revision 1.3, pp. 57–63. Both lists use zero-based trials.
const invalid = (): never => { throw new Error('Invalid or incomplete CTF MEG event file.'); };
function integer(value: string, max = Number.MAX_SAFE_INTEGER) {
  if (!/^\+?\d+$/.test(value) || +value > max) invalid();
  return +value;
}

const open: Open = (id, { bytes }) => {
  const markers = id === 'ctf-markers', items = markers ? 'SAMPLES' : 'TRIALS';
  if (bytes.length > 8 * 1024 * 1024) throw new Error('CTF MEG file exceeds 8 MiB.');
  const lines = decodeText(bytes).split(/\r\n?|\n/, 160001);
  if (lines.length > 160000) invalid();
  let pos = 0;
  function line() {
    const text = lines[pos++];
    if (text === undefined || text.length > 4096) return invalid();
    return text.trim();
  }
  function expect(label: string) {
    let text = line();
    while (!text) text = line();
    if (text.toUpperCase() !== label + ':') invalid();
  }
  function field(label: string) { expect(label); return line(); }

  field('PATH OF DATASET'); // Never follow the reference.
  const count = integer(field(markers ? 'NUMBER OF MARKERS' : 'NUMBER OF CLASSES'), 2048);
  const sets: Cell[][] = [['ID', markers ? 'Marker' : 'Class', markers ? 'Samples' : 'Trials', 'Group', 'Colour', 'Editable', 'Comment']];
  const rows: [number, number, string, number][] = [];
  const names = new Set<string>();
  for (let i = 0; i < count; i++) {
    const group = integer(field('CLASSGROUPID')), name = field('NAME');
    const comment = field('COMMENT'), colour = field('COLOR'), editable = field('EDITABLE');
    const index = integer(field('CLASSID'));
    if (!name || name.length > 128 || names.has(name) || index !== i + 1) invalid();
    names.add(name);
    const size = integer(field('NUMBER OF ' + items), 100000 - rows.length);
    expect('LIST OF ' + items);
    const heading = line().replace(/\s+/g, ' ').toUpperCase();
    if (heading !== (markers ? 'TRIAL NUMBER TIME FROM SYNC POINT (IN SECONDS)' : 'TRIAL NUMBER')) invalid();
    sets.push([index, name, size, ['Trigger', 'Template', 'Condition', 'Manual'][group] ?? group, colour, editable, comment]);
    for (let j = 0; j < size; j++) {
      const parts = line().split(/\s+/);
      if (parts.length !== (markers ? 2 : 1)) invalid();
      const trial = integer(parts[0]), time = markers ? parts[1] : '0';
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(time) || !Number.isFinite(+time)) invalid();
      rows.push([trial, +time, name, index]);
    }
  }
  while (pos < lines.length) if (line()) invalid();
  if (!count) invalid();

  // Interleave sets in trial order, preserving ties and simultaneous markers.
  rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const entries: Cell[][] = [markers ? ['Trial', 'Time from sync (s)', 'Marker', 'Set ID'] : ['Trial', 'Class', 'Class ID']];
  for (const row of rows) entries.push(markers ? row : [row[0], row[2], row[3]]);
  const definitions = { name: markers ? 'Marker sets' : 'Classes', header: true, rows: sets };
  const occurrences = { name: markers ? 'Events' : 'Trial membership', header: true, rows: entries };
  return {
    view: { kind: 'table', sheets: rows.length ? [occurrences, definitions] : [definitions] },
    facts: { 'Trial numbering': 'Starts at 0', [markers ? 'Marker sets' : 'Classes']: count, [markers ? 'Events' : 'Memberships']: rows.length },
  };
};
export default open;
