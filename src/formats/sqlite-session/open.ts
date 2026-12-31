import { Reader } from '../../core/bytes.ts';
import type { Cell, Open } from '../../core/types.ts';

// SQLite session records use big-endian varints for column counts and byte lengths.
function size(r: Reader) {
  let n = 0;
  for (let i = 0; i < 5; i++) {
    const b = r.u8();
    n = n * 128 + (b & 127);
    if (n > 0x7fffffff) break;
    if (b < 128) return n;
  }
  throw Error('Invalid SQLite session length');
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const DELETE = 9, INSERT = 18, UPDATE = 23;

const open: Open = (id, { bytes }) => {
  const patch = id === 'sqlite-patchset', marker = patch ? 0x50 : 0x54;
  const r = new Reader(bytes, false), sheets: { name: string; rows: Cell[][]; header: true }[] = [];
  let cells = 0, changes = 0, omitted = 0, budget = 4 * 1024 * 1024;

  // A missing value (tag 0) is distinct from SQL NULL and from an empty string.
  function value(): string | null {
    const tag = r.u8();
    if (tag === 0) return null;
    if (tag === 1) {
      const b = r.bytes(8);
      return new DataView(b.buffer, b.byteOffset, 8).getBigInt64(0).toString();
    }
    if (tag === 2) return String(r.f64());
    if (tag === 5) return 'NULL';
    if (tag !== 3 && tag !== 4) throw Error('Unknown SQLite value');
    const b = r.bytes(size(r));
    if (b.length > 65536 || b.length > budget) {
      omitted++;
      return `[${tag === 3 ? 'Text' : 'Blob'}, ${b.length} bytes omitted]`;
    }
    budget -= b.length;
    if (tag === 3) return JSON.stringify(utf8.decode(b));
    return "X'" + Array.from(b, v => v.toString(16).padStart(2, '0')).join('') + "'";
  }

  while (!r.end) {
    if (r.u8() !== marker || sheets.length >= 256) throw Error('Invalid or oversized SQLite session');
    const n = size(r);
    if (!n || n > 2048) throw Error('Invalid or oversized SQLite column count');
    const key = r.bytes(n), end = bytes.indexOf(0, r.pos);
    if (!key.includes(1) || key.some(k => k > n) || end <= r.pos || end - r.pos > 4096) throw Error('Invalid SQLite table header');
    const name = utf8.decode(r.bytes(end - r.pos));
    r.skip(1);
    const rows: Cell[][] = [['Change', ...Array.from(key, (k, i) => `Column ${i + 1}${k ? ' (key)' : ''}`)]];
    sheets.push({ name, rows, header: true });

    do {
      const op = r.u8(), indirect = r.u8();
      if (![INSERT, UPDATE, DELETE].includes(op) || indirect > 1) throw Error('Invalid SQLite change');
      cells += n + 1;
      if (cells > 200000) throw Error('Too many SQLite session cells');
      const action = op === INSERT ? 'Insert' : op === DELETE ? 'Delete' : 'Update';
      // Patchset deletes carry only keys. Patchset updates combine keys and new values in one record.
      const row = Array.from(key, k => patch && op === DELETE && !k ? null : value());
      if (op === UPDATE && !patch) {
        for (let i = 0; i < n; i++) {
          const after = value();
          if (key[i] ? after !== null : (row[i] === null) !== (after === null)) throw Error('Invalid SQLite update');
          if (after !== null) row[i] = `${row[i]} → ${after}`;
        }
      }
      const full = op === INSERT || (op === DELETE && !patch);
      if (row.some((v, i) => v === null && (full || key[i]))) throw Error('Missing SQLite record value');
      rows.push([indirect ? action + ' (indirect)' : action, ...row]);
      changes++;
    } while (!r.end && bytes[r.pos] !== marker);
  }
  if (!changes) throw Error('Empty SQLite session');
  return {
    view: { kind: 'table', sheets },
    facts: {
      Changes: changes,
      Columns: 'Numbered in table order. Blank cells were not recorded.',
      Updates: patch ? 'New values only. Deletes contain only keys.' : 'Old → new',
      'Large values omitted': omitted || undefined,
    },
  };
};
export default open;
