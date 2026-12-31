// SquashFS 4, the read-only disk inside AppImages, snaps and Tiny Core extensions.
import type { Bytes } from '../../core/types.ts';
import { concat, Reader } from '../../core/bytes.ts';
import { unlzma, unxz } from './lzma.ts';
import { lz4, lzo } from './unpack.ts';
import { Vol } from './vol.ts';

export async function squash(b: Bytes): Promise<{ vol: Vol; made: number; codec: string }> {
  const r = new Reader(b); if (r.str(4) !== 'hsqs') throw new Error('no disk inside'); r.u32(); const made = r.u32() * 1000, bs = r.u32(), frags = r.u32(), comp = r.u16(); r.skip(6); if (r.u16() !== 4) throw new Error('This disk is of an older kind that is not supported.'); r.u16();
  const root = r.u64(), used = r.u64(); r.skip(16); const inodes = r.u64(), dirs = r.u64(), fragAt = r.u64(); if (bs < 4096 || bs > 1 << 20 || used > b.length + 4096) throw new Error('This file is cut short.');
  const { unzlibSync } = await import('fflate'), { decompress } = await import('fzstd'), codec = ['', 'zlib', 'lzma', 'lzo', 'xz', 'lz4', 'zstd'][comp] ?? '';
  const un = (d: Bytes, max: number): Uint8Array => { switch (comp) { case 1: return unzlibSync(d as Uint8Array); case 2: return unlzma(d, max); case 3: return lzo(d, max); case 4: return unxz(d, max); case 5: return lz4(d, max); case 6: return decompress(d as Uint8Array); default: throw new Error('This disk is packed in a way that is not supported.'); } };
  const cache = new Map<number, { d: Bytes; next: number }>(), meta = (at: number) => { let c = cache.get(at); if (!c) { const h = r.seek(at).u16(), n = h & 0x7fff, d = r.bytes(n); cache.set(at, c = { d: h & 0x8000 ? d : un(d, 8192), next: at + 2 + n }); } return c; };
  /** n bytes that may run over several blocks. */
  const cursor = (at: number, off: number) => ({ take(n: number) { const parts: Bytes[] = []; let left = n; while (left > 0) { const c = meta(at); if (off >= c.d.length) { if (!c.d.length) throw new Error('damaged'); off -= c.d.length; at = c.next; continue; } const k = Math.min(left, c.d.length - off); parts.push(c.d.subarray(off, off + k)); off += k; left -= k; } return new Reader(parts.length === 1 ? parts[0] : concat(parts)); } });
  const frag = (i: number) => { if (i >= frags) throw new Error('damaged'); const at = r.seek(fragAt + (i >> 9) * 8).u64(), q = cursor(at, (i & 511) * 16).take(16); return { at: q.u64(), size: q.u32() }; };
  const block = (at: number, size: number, max: number) => { const n = size & 0xffffff; if (!n) return new Uint8Array(max); const d = r.seek(at).bytes(n); return size & 0x1000000 ? d : un(d, bs); };
  let lastFrag = -1, lastData: Bytes = new Uint8Array(); const vol = new Vol(), seen = new Set<number>(); let left = 400000;
  const walk = (ref: number, path: string, deep: number) => {
    const c = cursor(inodes + Math.floor(ref / 65536), ref % 65536), h = c.take(16), type = h.u16(), mode = h.u16(); h.skip(4); const date = h.u32() * 1000; if (--left < 0 || deep > 200) return;
    if (type === 1 || type === 8) {
      if (path) vol.add({ path, dir: true, date, mode }); if (seen.has(ref)) return; seen.add(ref); let start: number, size: number, off: number; if (type === 1) { const q = c.take(16); start = q.u32(); q.u32(); size = q.u16(); off = q.u16(); } else { const q = c.take(24); q.u32(); size = q.u32(); start = q.u32(); q.u32(); q.u16(); off = q.u16(); }
      const d = cursor(dirs + start, off); size -= 3; const kids: [string, number][] = []; while (size > 0) { const q = d.take(12), n = q.u32() + 1, from = q.u32(); size -= 12; if (n > 256) throw new Error('damaged'); for (let i = 0; i < n; i++) { const e = d.take(8), o = e.u16(); e.skip(4); const l = e.u16() + 1; kids.push([d.take(l).text(l), from * 65536 + o]); size -= 8 + l; } }
      for (const [n, k] of kids) walk(k, path ? `${path}/${n}` : n, deep + 1);
    } else if (type === 2 || type === 9) {
      let start: number, size: number, fi: number, fo: number; if (type === 2) { const q = c.take(16); start = q.u32(); fi = q.u32(); fo = q.u32(); size = q.u32(); } else { const q = c.take(40); start = q.u64(); size = q.u64(); q.skip(12); fi = q.u32(); fo = q.u32(); q.u32(); }
      const n = fi === 0xffffffff ? Math.ceil(size / bs) : Math.floor(size / bs); let sizes: number[] | null = null;
      vol.add({ path, size, date, mode, get: () => {
        if (size > 1.5e9 || n * 4 > used) throw new Error('This file is too big to open from here.'); if (!sizes) { sizes = []; if (n) { const q = c.take(n * 4); for (let i = 0; i < n; i++) sizes.push(q.u32()); } }
        const parts: Bytes[] = []; let at = start, done = 0; for (const s of sizes) { const want = Math.min(bs, size - done); parts.push(block(at, s, want)); at += s & 0xffffff; done += want; }
        if (fi !== 0xffffffff) { if (fi !== lastFrag) { const f = frag(fi); lastData = block(f.at, f.size, bs); lastFrag = fi; } parts.push(lastData.subarray(fo, fo + size - done)); } return parts.length === 1 ? parts[0].slice() : concat(parts);
      } });
    } else if (type === 3 || type === 10) { const q = c.take(8); q.u32(); const n = q.u32(); if (n < 65536) vol.add({ path, link: c.take(n).text(n), date, mode }); }
  };
  walk(root, '', 0); return { vol, made, codec };
}
