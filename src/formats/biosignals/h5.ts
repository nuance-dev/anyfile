import type { Bytes } from '../../core/types.ts';
/** A few named arrays out of an HDF5 file. */
export async function read(b: Bytes) {
  const [{ Hdf5 }, { ready }] = await Promise.all([import('../arrays/hdf5.ts'), import('../arrays/codecs.ts')]); await ready(); const h = new Hdf5(b); await h.open();
  const node = (p: string) => h.nodes.get(p) ?? h.nodes.get(h.follow(p)), get = (p: string) => { const n = node(p); if (!n || n.group || !n.load) return null; const d = n.dims ?? []; return n.load(0, d.length ? d[0] : 1); };
  const nums = (p: string): ArrayLike<number> | null => { const d = get(p); if (d?.k !== 'num') return null; return d.a instanceof BigInt64Array || d.a instanceof BigUint64Array ? Float64Array.from(d.a, Number) : d.a; }, words = (p: string): string[] => { const d = get(p); return d?.k === 'text' ? d.a.map(s => s.replace(/\0+$/, '')) : []; };
  return { has: (p: string) => !!node(p), nums, words, word: (p: string) => words(p)[0] ?? '', dims: (p: string) => node(p)?.dims ?? [] };
}
