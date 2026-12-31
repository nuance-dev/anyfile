import type { Entry, Open } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';
import { source } from '../../core/far.ts';
import { Mem } from '../disks/dev.ts';

const open: Open = (_, input) => {
  const disk = new Mem(source(input)), s = disk.r(1024, 32);
  const magic = s.seek(16).u16();
  const version = magic === 0x137f || magic === 0x138f ? 1 : magic === 0x2468 || magic === 0x2478 ? 2 :
    s.seek(24).u16() === 0x4d5a ? 3 : 0;
  if (!version) throw new Error('This is not a MINIX filesystem.');
  const old = version === 1, v3 = version === 3;
  const block = v3 ? s.seek(28).u16() : 1024, inodeBytes = old ? 32 : 64;
  const record = v3 ? 64 : magic === 0x137f || magic === 0x2468 ? 16 : 32;
  const inodes = v3 ? s.seek(0).u32() : s.seek(0).u16();
  const zones = old ? s.seek(2).u16() : s.seek(20).u32();
  const imap = s.seek(v3 ? 6 : 4).u16(), zmap = s.u16(), first = s.u16(), shift = s.u16();
  const table = (2 + imap + zmap) * block;
  if (![1024, 2048, 4096].includes(block) || shift !== 0) throw new Error('Unsupported MINIX zone size.');
  if (!inodes || inodes >= imap * block * 8 || zones - first >= zmap * block * 8 ||
      table + inodes * inodeBytes > first * block || first >= zones || zones * block > disk.size)
    throw new Error('The MINIX filesystem is incomplete or damaged.');

  function allocated(start: number, bit: number) {
    return disk.get(start * block + Math.floor(bit / 8), 1)[0] & (1 << (bit % 8));
  }
  function inode(n: number) {
    if (n < 1 || n > inodes || !allocated(2, n)) throw new Error('Invalid MINIX inode.');
    const r = disk.r(table + (n - 1) * inodeBytes, inodeBytes);
    const type = r.u16() & 0xf000, size = r.seek(old ? 4 : 8).u32(), date = r.seek(old ? 8 : 16).u32() * 1000;
    return { type, size, date, r: r.seek(old ? 14 : 24) };
  }

  // Seven direct zones, then one tree per level of indirection. A missing
  // pointer spans a hole, so leave those bytes zero even for a whole subtree.
  function contents(n: number) {
    const { size, r } = inode(n);
    if (size > 128 * 1024 * 1024) throw new Error('This file is too large to open.');
    const out = new Uint8Array(size), fanout = block / (old ? 2 : 4);
    let pos = 0;
    function take(from: Reader, depth: number) {
      const zone = old ? from.u16() : from.u32();
      if (!zone) { pos += block * fanout ** depth; return; }
      if (zone < first || zone >= zones || !allocated(2 + imap, zone - first + 1))
        throw new Error('Invalid MINIX data zone.');
      if (depth === 0) {
        out.set(disk.get(zone * block, Math.min(size - pos, block)), pos);
        pos += block;
      } else {
        const pointers = disk.r(zone * block, block);
        while (!pointers.end && pos < size) take(pointers, depth - 1);
      }
    }
    for (let i = 0; i < 7 && pos < size; i++) take(r, 0);
    for (let level = 1; level <= (old ? 2 : 3) && pos < size; level++) take(r, level);
    if (pos < size) throw new Error('Incomplete MINIX file.');
    return out;
  }

  const entries: Entry[] = [], files = new Map<string, number>(), seen = new Set<number>();
  const pending = [{ n: 1, parent: 1, prefix: '' }];
  let budget = 16 * 1024 * 1024, skipped = 0, pathChars = 0;
  for (const { n, parent, prefix } of pending) {
    const dir = inode(n);
    budget -= dir.size;
    if (dir.type !== 0x4000 || dir.size < 2 * record || dir.size % record || seen.has(n) || budget < 0)
      throw new Error('Invalid or oversized MINIX directory tree.');
    seen.add(n);
    const r = new Reader(contents(n)), names = new Set<string>();
    let self = false, up = false;
    while (!r.end) {
      const child = v3 ? r.u32() : r.u16(), name = r.text(record - (v3 ? 4 : 2));
      if (!child) continue;
      if (name === '.') { self = child === n; continue; }
      if (name === '..') { up = child === parent; continue; }
      if (!name || /[\/\\\x00-\x1f\ufffd]/.test(name) || names.has(name)) { skipped++; continue; }
      names.add(name);
      const path = prefix + name, { type, size, date } = inode(child);
      pathChars += path.length;
      if (entries.length >= 50_000 || path.length > 4096 || pathChars > 8_000_000)
        throw new Error('This MINIX directory tree is too large.');
      if (type === 0x4000) {
        entries.push({ path, date, dir: true });
        pending.push({ n: child, parent: n, prefix: path + '/' });
      } else if (type === 0x8000) {
        entries.push({ path, date, size });
        files.set(path, child);
      } else skipped++; // Never follow symbolic links or open devices.
    }
    if (!self || !up) throw new Error('Damaged MINIX directory links.');
  }
  return {
    view: { kind: 'files', entries },
    facts: { Format: 'MINIX V' + version, Files: files.size, 'Special or unsafe entries omitted': skipped || undefined },
    read(path) {
      const n = files.get(path);
      if (!n) throw new Error('No such file on this MINIX disk.');
      return contents(n);
    },
  };
};
export default open;
