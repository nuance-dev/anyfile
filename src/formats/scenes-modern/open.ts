import { decodeText } from '../../core/bytes.ts';
import type { Json, Mesh, Open, Opened } from '../../core/types.ts';
import { count, triangles } from './math.ts';

const lines = (ms: Mesh[]) => ms.reduce((a, m) => a + (m.mode === 'points' ? (m.indices?.length ?? m.positions.length / 3) : 0), 0);
const show = (meshes: Mesh[], up: 'y' | 'z', facts: Opened['facts'] = {}): Opened => { if (!meshes.length) throw new Error('There is no shape in this file.'); return { view: { kind: 'mesh', meshes, up }, facts: { Triangles: count(triangles(meshes)), Points: count(lines(meshes)), ...facts } }; };
const some = (n: number, one: string, many = `${one}s`) => n ? `${n} ${n === 1 ? one : many}` : undefined;
const word = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim().replace(/^(.{0,119})\s[\s\S]{2,}$/, (m, x) => m.length > 120 ? `${x}...` : m).slice(0, 124) : undefined;
/** Program names without the build marks and web addresses that some of them add. */
const maker = (v: unknown) => word(typeof v === 'string' ? v.replace(/^(created|exported|made|generated) (by|with|using) /i, '').replace(/\s*\|.*$/s, '').replace(/@[\da-f]{12,}$/i, '') : v);

const read: Open = async (id, input) => {
  const { bytes } = input, side = (n: string) => input.sibling(n);
  if (id === 'glb' || id === 'gltf' || id === 'vrm') {
    const { gltf } = await import('./gltf.ts'), s = await gltf(bytes, side), J = s.json, x = J.extensions ?? {}, m = x.VRMC_vrm?.meta ?? x.VRM?.meta;
    const o = show(s.meshes, 'y', m ? { Name: word(m.name ?? m.title), Author: word(Array.isArray(m.authors) ? m.authors.join(', ') : m.author) } : { Animations: J.animations?.length || undefined, 'Made with': maker(J.asset?.generator), Copyright: word(J.asset?.copyright) }); if (s.missing) o.facts!.Missing = some(s.missing, 'picture');
    const small = JSON.parse(JSON.stringify(J, (_, v) => typeof v === 'string' && v.length > 400 ? `${v.slice(0, 60)}...` : v)) as Json; return { ...o, also: [{ name: 'Structure', view: { kind: 'tree', root: small } }] };
  }
  if (id === 'b3dm' || id === 'i3dm' || id === 'pnts' || id === 'cmpt') { const { readTile, settle } = await import('./tiles.ts'); return show(settle(await readTile(bytes, side)), 'z'); }
  if (id === 'tileset' || id === '3tz') { const t = await import('./tiles.ts'), s = id === '3tz' ? await t.readZipped(bytes) : await t.readSet(JSON.parse(decodeText(bytes)), side); if (!s.meshes.length) throw new Error(s.lost ? 'The tiles of this set are not next to it.' : 'There is no shape in this set.'); return show(t.settle(s.meshes), 'z', { Tiles: s.tiles, Missing: some(s.lost, 'tile') }); }
  if (id === 'drc') { const { drc } = await import('./draco.ts'); return show([await drc(bytes)], 'y'); }
  if (id === 'alembic') { const { abc } = await import('./abc.ts'), s = abc(bytes); return show(s.meshes, 'y', { Motion: s.moves ? 'yes, one moment shown' : undefined, 'Made with': maker(s.made) }); }
  if (id === 'materialx') {
    const { mtlx } = await import('./mtlx.ts'), s = await mtlx(bytes, side), source = { kind: 'text' as const, text: decodeText(bytes), lang: 'xml' }; if (!s.meshes.length) return { view: source };
    const o = show(s.meshes, 'y'); return { ...o, facts: { [s.names.length > 1 ? 'Materials' : 'Material']: word(s.names.join(', ')), Missing: some(s.lost, 'picture'), 'Not shown': s.plain && !s.lost ? 'some patterns' : undefined }, also: [{ name: 'Source', view: source }] };
  }
  if (id === 'usda' || id === 'usdc' || id === 'usdz') {
    const { usd, unzip } = await import('./usd.ts'); let main = bytes, name = '', read = side; if (id === 'usdz') { const z = unzip(bytes); name = z.main; read = z.read; main = (await z.read(name))!; }
    const s = await usd(main, name, read); if (!s.meshes.length) { const facts = { Missing: some(s.lost, 'file') }, root = s.tree as { [k: string]: Json }; if (id === 'usda') return { view: { kind: 'text', text: decodeText(bytes) }, facts }; if (!Object.keys(root).length) throw new Error('This scene is empty.'); return { view: { kind: 'tree', root }, facts }; }
    return { ...show(s.meshes, s.up, { 'Made with': maker(s.made), Missing: some(s.lost, 'file') }), also: [{ name: 'Structure', view: { kind: 'tree', root: s.tree } }, ...id === 'usda' ? [{ name: 'Source', view: { kind: 'text' as const, text: decodeText(bytes) } }] : []] };
  }
  throw new Error('not supported');
};
/** Parsers complain in their own words; people get plain ones. */
const open: Open = async (id, input) => { try { return await read(id, input); } catch (e) { if (e instanceof SyntaxError || e instanceof RangeError || e instanceof TypeError || (e as Error).message === 'damaged') throw new Error('The file is damaged or cut short.', { cause: e }); throw e; } };
export default open;
