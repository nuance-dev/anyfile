// The small file system inside older Office style files: streams by path, such as "Quill/QuillSub/CONTENTS".
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export function streams(b: Bytes): Map<string, Uint8Array> {
  const r = new Reader(b); if (b.length < 1536 || r.u32() !== 0xe011cfd0) throw new Error('not a compound file');
  const ss = 1 << Math.min(16, r.seek(30).u16()), ms = 1 << Math.min(12, r.u16()), dir0 = r.seek(48).u32(), cut = r.seek(56).u32(), mfat0 = r.u32(), nm = r.u32(), dif0 = r.u32(), max = Math.ceil(b.length / ss) + 1;
  if (ss < 128) throw new Error('bad sector size');
  const sector = (n: number) => { const o = (n + 1) * ss; return b.subarray(Math.min(o, b.length), Math.min(o + ss, b.length)); };
  const ints = (u: Uint8Array) => { const v = new DataView(u.buffer, u.byteOffset, u.byteLength), o: number[] = []; for (let i = 0; i + 4 <= u.length; i += 4) o.push(v.getUint32(i, true)); return o; };
  const heads = ints(b.subarray(76, 512)); for (let d = dif0, k = 0; d < 0xfffffff0 && k < max; k++) { const v = ints(sector(d)); d = v.pop() ?? 0xffffffff; heads.push(...v); }
  const fat: number[] = []; for (const h of heads) { if (h >= max) continue; for (const v of ints(sector(h))) fat.push(v); if (fat.length > max + ss) break; }
  const chain = (s: number, table: number[], piece: (n: number) => Uint8Array, size: number) => { const out = new Uint8Array(Math.min(size, b.length)); let at = 0; for (let k = 0; s < table.length && k <= table.length && at < out.length; k++, s = table[s]) { const p = piece(s); out.set(p.subarray(0, out.length - at), at); at += p.length; if (!p.length) break; } return out.subarray(0, at); };
  const dir = chain(dir0, fat, sector, b.length), mfat = nm ? ints(chain(mfat0, fat, sector, nm * ss)) : [], n = dir.length >> 7, d = new Reader(dir), utf = new TextDecoder('utf-16le');
  const item = (i: number) => { const o = i * 128, l = Math.max(0, Math.min(64, d.seek(o + 64).u16()) - 2); return { name: utf.decode(dir.subarray(o, o + l)), kind: d.seek(o + 66).u8(), left: d.seek(o + 68).u32(), right: d.u32(), child: d.u32(), start: d.seek(o + 116).u32(), size: d.u32() }; };
  const out = new Map<string, Uint8Array>(); if (!n) return out; const root = item(0), mini = chain(root.start, fat, sector, root.size), seen = new Set<number>();
  const todo: [number, string][] = [[root.child, '']];
  while (todo.length) { const [i, base] = todo.pop()!; if (i >= n || seen.has(i)) continue; seen.add(i); const e = item(i), p = base + e.name; todo.push([e.left, base], [e.right, base]); if (e.kind === 1) todo.push([e.child, p + '/']); else if (e.kind === 2) out.set(p, e.size < cut ? chain(e.start, mfat, s => mini.subarray(s * ms, (s + 1) * ms), e.size) : chain(e.start, fat, sector, e.size)); }
  return out;
}
