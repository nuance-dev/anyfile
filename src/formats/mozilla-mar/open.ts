import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes, Entry, Open } from '../../core/types.ts';
import { unxz } from '../packages/lzma.ts';
import { bunzip2 } from '../statistics/bzip2.ts';

const damaged = () => new Error('This Mozilla archive is damaged.');
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function terminated(r: Reader, limit: number) {
  const end = r.b.subarray(r.pos, r.pos + limit).indexOf(0);
  if (end < 0) throw damaged();
  const text = utf8.decode(r.bytes(end));
  r.skip(1);
  return text;
}

// Early MARs start file data at byte 8. Later ones put signatures and
// optional sections before it. Never treat those bytes as file contents.
function header(b: Bytes, first: number) {
  const facts: Record<string, string | number> = {};
  if (first === 8) return facts;
  const r = new Reader(b.subarray(0, first), false, 8);
  if (r.u64() !== b.length) throw damaged();
  const signatures = r.u32();
  if (signatures > 8) throw damaged();
  for (let i = 0; i < signatures; i++) {
    r.skip(4); // algorithm
    const n = r.u32();
    if (n > 2048) throw damaged();
    r.bytes(n);
  }
  facts.Signatures = signatures ? `${signatures} (not verified)` : 'None';
  if (r.end) return facts;
  const count = r.u32();
  if (count > Math.min(1024, r.left / 8)) throw damaged();
  for (let i = 0; i < count; i++) {
    const size = r.u32(), id = r.u32(), data = r.bytes(size - 8);
    if (id === 1) {
      const info = new Reader(data);
      facts.Channel = terminated(info, 64);
      facts.Version = terminated(info, 32);
    }
  }
  if (!r.end) throw damaged();
  return facts;
}

const open: Open = (_, { bytes: b }) => {
  const r = new Reader(b, false);
  if (r.str(4) !== 'MAR1') throw damaged();
  const index = r.u32();
  if (index < 8 || index + 4 > b.length) throw damaged();
  const length = r.seek(index).u32();
  if (length !== r.left || length > (16 << 20)) throw damaged();

  const entries: Entry[] = [], files = new Map<string, { at: number; size: number }>();
  while (!r.end) {
    if (entries.length >= 100_000) throw new Error('Too many files in this archive.');
    const at = r.u32(), size = r.u32();
    r.u32(); // Unix permissions
    if (at < 8 || at + size > index) throw damaged();
    const path = terminated(r, 4096);
    if (/^[a-z]:/i.test(path) || path.includes('\\') || path.split('/').some(s => !s || s === '.' || s === '..') || files.has(path)) throw damaged();
    files.set(path, { at, size });
    entries.push({ path, size });
  }

  // The index may list files in any order. They must cover the data
  // between the header and the index exactly once.
  let first = index;
  for (const { at, size } of [...files.values()].sort((a, b) => b.at - a.at || b.size - a.size)) {
    if (at + size !== first) throw damaged();
    first = at;
  }
  const facts = header(b, first);
  return {
    view: { kind: 'files', entries },
    facts: { ...facts, Files: entries.length, Sizes: 'As stored in the archive' },
    read(path) {
      const file = files.get(path);
      if (!file) throw new Error('No such file in this archive.');
      const data = b.subarray(file.at, file.at + file.size), limit = 256 << 20;
      // Compression is per member. MAR itself has no compression field.
      if (ascii(data, 0, 6) === '\xfd7zXZ\0') {
        if (data.length < 32 || ascii(data, data.length - 2) !== 'YZ') throw damaged();
        return unxz(data, limit);
      }
      if (/^BZh[1-9]/.test(ascii(data, 0, 4))) return bunzip2(data, limit);
      return data.slice();
    },
  };
};
export default open;
