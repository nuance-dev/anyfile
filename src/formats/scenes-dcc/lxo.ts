// modo scenes: LightWave's chunks for the shapes, and a list of items that says where they stand and what covers them.
import type { Input, Opened } from '../../core/types.ts';
import { Reader, ascii } from '../../core/bytes.ts';
import { ID, chunks, count, done, euler, move, mul, pictures, scale, type RGB } from './scene.ts';
import { draw, parse, type Surf } from './lwo.ts';

interface Item { type: string; name: string; id: number; links: Map<string, [number, number][]>; v: Map<string, number | string>; vec: Map<string, Record<string, number>> }
const s0 = (r: Reader) => { const a = r.pos, s = r.cstr(); if ((r.pos - a) & 1) r.skip(1); return s; };

export async function lxo(input: Input): Promise<Opened> {
  const b = input.bytes; if (!/^FORM[^]{4}LX(OB|PR)/.test(ascii(b, 0, 12))) throw new Error('not a modo scene'); const shape = parse(b), r = new Reader(b, false, 12), end = Math.min(b.length, 8 + new Reader(b, false, 4).u32()), items: Item[] = [], names: string[] = []; let made = '';
  for (const c of chunks(r, end)) {
    if (c.id === 'VRSN') { r.skip(8); made = r.cstr(); } else if (c.id === 'CHNM') { r.skip(4); while (r.pos < c.end) names.push(s0(r)); }
    else if (c.id === 'ITEM') try {
      const t: Item = { type: s0(r), name: s0(r), id: r.u32(), links: new Map(), v: new Map(), vec: new Map() }, value = (k: number) => k === 1 ? r.i32() : k === 2 ? r.f32() : s0(r);
      for (const k of chunks(r, c.end, { short: true })) {
        if (k.id === 'LINK') { const n = s0(r), l = t.links.get(n) ?? []; t.links.set(n, l); l.push([r.u32(), r.u32()]); }
        else if (k.id === 'CHAN') { const n = names[r.u16()], q = r.u16() & 15; if (n && q >= 1 && q <= 3) t.v.set(n, value(q)); } else if (k.id === 'CHNL') { const n = s0(r), q = r.u16() & 15; if (q >= 1 && q <= 3) t.v.set(n, value(q)); } else if (k.id === 'CHNS') { const n = s0(r); t.v.set(n, s0(r)); }
        else if (k.id === 'CHNV') { const n = s0(r), q = r.u16() & 15, o: Record<string, number> = {}; for (let m = r.u16(); m > 0 && r.pos < k.end; m--) { const x = s0(r); o[x] = +value(q); } t.vec.set(n, o); }
      }
      items.push(t);
    } catch { /* one broken item */ }
  }
  const by = new Map(items.map(i => [i.id, i])), world = new Map<Item, number[]>(), moves = new Map<number, [number, Item][]>(); for (const i of items) for (const [to, k] of i.links.get('xfrmCore') ?? []) (moves.get(to) ?? moves.set(to, []).get(to)!).push([k, i]);
  const place = (i: Item, deep = 0): number[] => {
    let m = world.get(i); if (m) return m; m = ID; world.set(i, m); for (const [, x] of (moves.get(i.id) ?? []).sort((a, c) => a[0] - c[0])) { const p = x.vec.get('pos'), q = x.vec.get('rot'), s = x.vec.get('scl'), o = String(x.v.get('order') ?? 'zxy').toUpperCase(); if (p) m = mul(move(p.X ?? 0, p.Y ?? 0, p.Z ?? 0), m); if (q) m = mul(euler(q.X ?? 0, q.Y ?? 0, q.Z ?? 0, /^[XYZ]{3}$/.test(o) ? o : 'ZXY'), m); if (s) m = mul(scale(s.X ?? 1, s.Y ?? 1, s.Z ?? 1), m); }
    const p = by.get(i.links.get('parent')?.[0]?.[0] ?? -1); if (p && deep < 300) m = mul(place(p, deep + 1), m); world.set(i, m); return m;
  };
  const gone = (i: Item): boolean => { for (let k = 0, x: Item | undefined = i; x && k < 300; k++, x = by.get(x.links.get('parent')?.[0]?.[0] ?? -1)) { const v = x.v.get('visible'); if (v === 'allOff' || v === 'off' && x === i) return true; } return false; };

  /* The tree of shading: groups that take one material name, with colours and pictures inside. The last one wins. */
  const surfs = new Map<string, Surf>(), inside = (id: number) => items.filter(i => i.links.get('parent')?.some(l => l[0] === id)).sort((a, c) => a.links.get('parent')![0][1] - c.links.get('parent')![0][1]), on = (i: Item) => i.v.get('enable') !== 0;
  const read = (into: Surf, id: number, deep = 0) => { for (const i of inside(id)) { if (!on(i)) continue; if (i.type === 'advancedMaterial') { const c = i.vec.get('diffCol'); if (c) { const k = Math.min(1, (+(i.v.get('diffAmt') ?? .8)) * 1.2); into.color = [c.R, c.G, c.B].map(x => Math.min(1, Math.max(0, (x ?? 0) * k)) ** .4545) as RGB; } const t = +(i.v.get('tranAmt') ?? 0); if (t > .02) into.opacity = 1 - t * .8; into.rough = Math.max(.15, +(i.v.get('rough') ?? .4)); const s = i.v.get('smooth'); into.smooth = s === 0 ? 0 : +(i.v.get('smAngle') ?? .698) || .698; }
    else if (i.type === 'imageMap' && /^(diffColor|diffuse)/.test(String(i.v.get('effect') ?? ''))) for (const [to] of i.links.get('shadeLoc') ?? []) { const x = by.get(to); if (x?.type === 'txtrLocator') into.uv = String(x.v.get('uvMap') ?? '').replace(/^\(none\)$/, ''); else if (x?.v.has('filename')) into.file = String(x.v.get('filename')); } else if (i.type === 'mask' && deep < 10 && !i.v.get('ptag')) read(into, i.id, deep + 1); } };
  const base: Surf = { color: [.8, .8, .8], rough: .5, smooth: .698 }; for (const i of items) if (i.type === 'polyRender') read(base, i.id); for (const t of shape.tags) surfs.set(t, { ...base, name: t }); for (const i of items) if (i.type === 'mask' && on(i)) { const s = surfs.get(String(i.v.get('ptag') ?? '')); if (s) read(s, i.id); }
  const missing = await pictures([...surfs.values()], input), meshes = [];
  for (const i of items) {
    if (i.type !== 'mesh' && i.type !== 'meshInst' || gone(i)) continue; let from = i; for (let k = 0; from.type === 'meshInst' && k < 9; k++) { const s = by.get(from.links.get('source')?.[0]?.[0] ?? from.links.get('meshInst')?.[0]?.[0] ?? -1); if (!s) break; from = s; } const L = shape.layers.find(l => l.index === from.id && from.type === 'mesh'); if (!L) continue; meshes.push(...draw(L, shape.tags, surfs, place(i)));
  }
  if (!meshes.length) for (const L of shape.layers) meshes.push(...draw(L, shape.tags, surfs, ID)); const l = done(meshes, 'There is no shape in this modo scene.');
  return { view: { kind: 'mesh', meshes: l, up: 'y' }, facts: { Made: made.split(' by ')[0] || undefined, Shapes: shape.layers.length, Triangles: count(l), Pictures: missing ? `${missing} not next to the file` : undefined } };
}
