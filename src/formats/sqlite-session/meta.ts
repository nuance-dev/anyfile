import type { Bytes, Meta } from '../../core/types.ts';

// A lone T or P means little. Check the column count, key flags, table name and first operation.
const session = (marker: number) => (b: Bytes) => {
  if (b[0] !== marker || !b[1]) return false;
  let p = 2, n = b[1];
  if (n & 128) {
    if (!(b[p] < 128)) return false;
    n = (n & 127) * 128 + b[p++];
  }
  if (!n || n > 2048 || p + n >= b.length) return false;
  const key = b.subarray(p, p + n);
  if (!key.includes(1) || key.some(k => k > n)) return false;
  const end = b.indexOf(0, p + n);
  return end > p + n && [9, 18, 23].includes(b[end + 1]) && b[end + 2] <= 1 && b[end + 3] <= 5;
};

export default [
  { id: 'sqlite-changeset', name: 'SQLite changeset', ext: ['changeset'], group: 'data', sniff: session(0x54) },
  { id: 'sqlite-patchset', name: 'SQLite patchset', ext: ['patchset'], group: 'data', sniff: session(0x50) },
] satisfies Meta[];
