import type { Open } from '../../core/types.ts';

// https://github.com/Stenway/RSV-Specification
const open: Open = (_, { bytes }) => {
  if (bytes.length > 64 * 1024 * 1024) throw new Error('This RSV table is too large to display.');
  if (bytes.length && bytes.at(-1) !== 0xfd) throw new Error('The last RSV row is incomplete.');

  // Each value is a separate string. Even an initial U+FEFF is data.
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const rows: (string | null)[][] = [];
  let row: (string | null)[] = [];
  let start = 0, values = 0, nulls = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0xff) {
      if (++values > 1_000_000 || row.length >= 4096) throw new Error('Too many values in this RSV table.');
      if (i === start + 1 && bytes[start] === 0xfe) {
        row.push(null);
        nulls++;
      } else {
        row.push(utf8.decode(bytes.subarray(start, i)));
      }
      start = i + 1;
    } else if (bytes[i] === 0xfd) {
      if (start !== i) throw new Error('An RSV value is missing its terminator.');
      if (rows.length >= 100_000) throw new Error('Too many rows in this RSV table.');
      rows.push(row);
      row = [];
      start = i + 1;
    }
  }
  return {
    view: { kind: 'table', sheets: [{ name: 'RSV', rows }] },
    // In the grid, null, an empty string and a missing cell all look blank.
    also: [{ name: 'Values', view: { kind: 'tree', root: rows } }],
    facts: { Rows: rows.length, Values: values, Nulls: nulls },
  };
};

export default open;
