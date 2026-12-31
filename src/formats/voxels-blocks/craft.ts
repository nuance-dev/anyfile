import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { Blocks, boxes, grain, skin, type Look, type Props } from './blocks.ts';
import { bedrock, legacy } from './legacy.ts';
import { bits, comp, list, Longs, num, raw, read, str, tree, type Compound, type Tag } from './nbt.ts';
import { outside, Pile, shell, Space, wrap } from './space.ts';

const SIDE: Record<string, [number, number]> = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }, MATTER: Record<string, Partial<Mesh>> = { water: { opacity: .72, rough: .12 }, tint: { opacity: .55, rough: .15 }, glass: { rough: .15 }, metal: { rough: .45 }, ice: { rough: .3 } };

/** Turns placed blocks into meshes, one per grain. */
export function build(s: Space, b: Blocks, sky = false): Mesh[] {
  if (s.empty) throw new Error('There are no blocks in this file.'); const solid = (v: number) => b.of(v).solid, seen = outside(s, solid, sky ? { up: 1, steps: 10 } : undefined);
  const look = b.list, piles = shell(s, { solid, cube: v => b.of(v).cube, skin: (v, f) => { const [group, rgb] = skin(b.of(v), f); return { group, rgb }; }, uv: true }, seen), pile = (k: string) => { let p = piles.get(k); if (!p) piles.set(k, p = new Pile(true)); return p; };
  if (look.some(l => !l.cube)) for (const [key, part] of s.parts) {
    const X = (key % 4096 - 2048) * 16, Y = (Math.floor(key / 4096) % 4096 - 2048) * 16, Z = (Math.floor(key / 16777216) - 2048) * 16;
    for (let i = 0; i < 4096; i++) {
      const v = part[i]; if (!v) continue; let l = look[v - 1]; if (l.cube) continue; const x = X + (i & 15), y = Y + (i >> 4 & 15), z = Z + (i >> 8); if (seen && !seen(x, y, z)) continue;
      if (l.form === 'cross') { const q = pile(l.side[0]), a = .1, c = .9; for (const [x0, z0, x1, z1] of [[a, a, c, c], [a, c, c, a]]) q.quad([x + x0, y, z + z0, x + x1, y, z + z1, x + x1, y + 1, z + z1, x + x0, y + 1, z + z0], [0, 1, 0], l.side[1], [0, 1, 1, 1, 1, 0, 0, 0]); continue; }
      if (l.form === 'door' && l.props.half === 'upper' && !l.props.facing) { const u = b.of(s.get(x, y - 1, z)); if (u?.form === 'door') l = { ...l, props: { ...u.props, half: 'upper', hinge: l.props.hinge } }; }
      const joins = (d: string) => { const [dx, dz] = SIDE[d], o = b.of(s.get(x + dx, y, z + dz)); return !!o && (o.cube && !/leaves|water|lava/.test(o.name) || o.form === l.form || l.form === 'fence' && o.form === 'gate' || l.form === 'pane' && o.form === 'wall'); };
      for (const [x0, y0, z0, x1, y1, z1] of boxes(l, joins)) {
        const lo = [x0 / 16, y0 / 16, z0 / 16], hi = [x1 / 16, y1 / 16, z1 / 16];
        for (let f = 0; f < 6; f++) {
          const a = f >> 1, e = f & 1, at = e ? hi[a] : lo[a]; if (at === e) { const n = [x, y, z]; n[a] += e ? 1 : -1; const o = b.of(s.get(n[0], n[1], n[2])); if (o?.solid) continue; }
          if (hi[a] - lo[a] < .02 && !e) continue; const u = (a + 1) % 3, w = (a + 2) % 3, pt = (p: number, q: number) => { const o = [0, 0, 0]; o[a] = at; o[u] = p; o[w] = q; return o; }, c = e ? [pt(lo[u], lo[w]), pt(hi[u], lo[w]), pt(hi[u], hi[w]), pt(lo[u], hi[w])] : [pt(lo[u], lo[w]), pt(lo[u], hi[w]), pt(hi[u], hi[w]), pt(hi[u], lo[w])], n = [0, 0, 0]; n[a] = e ? 1 : -1;
          const [g, rgb] = skin(l, f); pile(g).quad(c.flatMap(p => [p[0] + x, p[1] + y, p[2] + z]), n, rgb, c.flatMap(p => wrap(p, a)));
        }
      }
    }
  }
  return [...piles].filter(([, p]) => p.i).map(([k, p]) => p.mesh({ rough: .9, name: k, texture: grain(k), ...MATTER[k] }));
}
export const about = (s: Space, b: Blocks, more: Opened['facts'] = {}): Opened['facts'] => ({ Size: `${s.size[0]} × ${s.size[2]}, ${s.size[1]} high`, ...more, Pictures: 'our own, not the game’s', 'Unknown blocks': b.unknown.size ? [...b.unknown].slice(0, 4).join(', ') + (b.unknown.size > 4 ? ` and ${b.unknown.size - 4} more` : '') : undefined });

export const words = (t: Tag | undefined): Props => Object.fromEntries(Object.entries(comp(t)).map(([k, v]) => [k, String(v)]));
/** "minecraft:oak_stairs[facing=east]" */
const state = (t: string): [string, Props] => { const i = t.indexOf('['); return i < 0 ? [t, {}] : [t.slice(0, i), Object.fromEntries(t.slice(i + 1).replace(/\]$/, '').split(',').map(p => p.split('=') as [string, string]))]; };
const room = (w: number, h: number, d: number) => { if (!(w > 0 && h > 0 && d > 0 && w * h * d <= 3e8)) throw new Error('The size of this build makes no sense.'); return w * h * d; };

export async function craft({ bytes }: Input): Promise<Opened> {
  const { root } = await read(bytes), o = root.Schematic && !root.Width ? comp(root.Schematic) : root, s = new Space(), b = new Blocks(); let blocks = 0, name = '', by = '';
  const set = (x: number, y: number, z: number, v: number) => { if (v) { s.set(x, y, z, v); blocks++; } };
  if (o.Regions) {
    const meta = comp(o.Metadata); name = str(meta.Name); by = str(meta.Author); const crossing = true;
    for (const g of Object.values(comp(o.Regions)).map(comp)) {
      const p = comp(g.Position), z = comp(g.Size), sz = [num(z.x), num(z.y), num(z.z)], at = [num(p.x), num(p.y), num(p.z)].map((v, i) => sz[i] < 0 ? v + sz[i] + 1 : v), [w, h, d] = sz.map(Math.abs), n = room(w, h, d), pal = list(g.BlockStatePalette).map(comp).map(q => b.id(str(q.Name), words(q.Properties))), l = g.BlockStates; if (!(l instanceof Longs)) continue;
      const width = Math.max(2, 32 - Math.clz32(Math.max(0, pal.length - 1))); if (l.length * 64 < n * width - 63) throw new Error('This build is cut short.'); const v = bits(l, width, n, crossing); for (let i = 0; i < n; i++) if (v[i] && pal[v[i]]) set(at[0] + i % w, at[1] + (i / (w * d) | 0), at[2] + (i / w | 0) % d, pal[v[i]]);
    }
  } else if (o.block_indices || o.structure) {
    const st = comp(o.structure), [w, h, d] = list(o.size).map(q => num(q)), n = room(w, h, d), pal = list(comp(comp(comp(st.palette).default)).block_palette).map(comp).map(q => b.id(...bedrock(str(q.name), comp(q.states))));
    for (const layer of list(st.block_indices)) { const v = layer instanceof Int32Array ? layer : list(layer).map(q => num(q)); for (let i = 0; i < Math.min(n, v.length); i++) { const k = v[i] < 0 ? 0 : pal[v[i]], z = i % d, y = (i / d | 0) % h, x = i / (d * h) | 0; if (k && !s.get(x, y, z)) set(x, y, z, k); } }
  } else if (o.size && (o.palette || o.palettes) && o.blocks) {
    const pal = list(o.palette ?? list(o.palettes)[0]).map(comp).map(q => b.id(str(q.Name), words(q.Properties))); for (const q of list(o.blocks).map(comp)) { const [x, y, z] = list(q.pos).map(k => num(k)); set(x, y, z, pal[num(q.state)] ?? 0); } by = str(o.author);
  } else {
    const w = num(o.Width) & 0xffff, h = num(o.Height) & 0xffff, d = num(o.Length) & 0xffff, n = room(w, h, d), body = comp(o.Blocks), data = raw(o.BlockData) ?? raw(body.Data), palette = o.Palette ?? body.Palette; name = str(comp(o.Metadata).Name); by = str(comp(o.Metadata).Author);
    if (data && palette) { const pal: number[] = []; for (const [k, v] of Object.entries(comp(palette))) pal[num(v)] = b.id(...state(k)); for (let i = 0, p = 0; i < n && p < data.length; i++) { let v = 0, m = 0; for (;;) { const c = data[p++]; v |= (c & 127) << m; m += 7; if (!(c & 128) || p >= data.length || m > 28) break; } set(i % w, i / (w * d) | 0, (i / w | 0) % d, pal[v] ?? 0); } }
    else {
      const ids = raw(o.Blocks), more = raw(o.AddBlocks), dat = raw(o.Data); if (!ids) throw new Error('There are no blocks in this file.'); if (ids.length < n) throw new Error('This build is cut short.'); const own = Object.entries(comp(o.SchematicaMapping ?? o.BlockIDs)), map = new Map(own.map(([k, v]) => typeof v === 'string' ? [+k, v] : [num(v), k])), memo = new Map<number, number>();
      for (let i = 0; i < n; i++) { const id = ids[i] | (more ? (i & 1 ? more[i >> 1] >> 4 : more[i >> 1] & 15) << 8 : 0); if (!id) continue; const k = id << 4 | (dat ? dat[i] & 15 : 0); let v = memo.get(k); if (v === undefined) memo.set(k, v = id > 255 && map.get(id) ? b.id(map.get(id)!) : b.id(...legacy(id, k & 15))); set(i % w, i / (w * d) | 0, (i / w | 0) % d, v); }
    }
  }
  return { view: { kind: 'mesh', up: 'y', meshes: build(s, b) }, facts: about(s, b, { Name: name || undefined, Author: by || undefined, Blocks: blocks }) };
}

/** Luanti, once called Minetest: other names for much the same things. */
const LUANTI: [RegExp, string][] = [[/^(default|mcl_core):/, ''], [/^(stairs|moreblocks|walls|doors|farming|flowers|wool|dye|xpanels|fire|butterflies|bucket|vessels|beds|tnt|bones|carts|mcl_\w+):/, ''], [/^stair_(inner_|outer_)?(\w+)$/, '$2_stairs'], [/^slab_(\w+)$/, '$1_slab'], [/^dirt_with_(\w*grass\w*|coniferous_litter|rainforest_litter)$/, 'grass_block'], [/^dirt_with_snow$/, 'snow_block'], [/^stone_with_(\w+)$/, '$1_ore'], [/^cobble/, 'cobblestone'], [/^mossycobble/, 'mossy_cobblestone'], [/^desert_(stone|cobble)(\w*)$/, 'red_sandstone$2'], [/^(tree|wood|leaves|apple)$/, 'oak_$1'], [/^(jungle|pine|acacia|aspen)_?(tree|wood|leaves|needles)$/, '$1_$2'], [/^silver_sand/, 'sand'], [/^stonebrick/, 'stone_bricks'], [/^(water|river_water|lava)_(source|flowing)$/, '$1'], [/^river_water/, 'water'], [/^brick/, 'bricks'], [/^obsidian_glass/, 'glass'], [/^steelblock/, 'iron_block'], [/^goldblock/, 'gold_block'], [/^diamondblock/, 'diamond_block'], [/^copperblock/, 'copper_block'], [/^coalblock/, 'coal_block'], [/^bronzeblock/, 'waxed_cut_copper'], [/^meselamp|^mese$/, 'glowstone'], [/^snowblock/, 'snow_block'], [/^junglegrass|^dry_grass_\d|^grass_\d/, 'short_grass'], [/^papyrus/, 'sugar_cane'], [/^dry_shrub/, 'dead_bush'], [/^fence_(\w+)$/, '$1_fence'], [/^torch_wall/, 'wall_torch'], [/^furnace_active/, 'furnace'], [/^gate_wood_(closed|open)$/, 'oak_fence_gate'], [/^gate_(\w+?)(_wood)?_(closed|open)$/, '$1_fence_gate'], [/^door_wood_\w$/, 'oak_door'], [/^door_steel_\w$/, 'iron_door'], [/^door_\w+$/, 'spruce_door'], [/^rose$/, 'poppy'], [/^dandelion_\w+$/, 'dandelion'], [/^geranium$/, 'cornflower'], [/^tulip$/, 'orange_tulip'], [/^viola$/, 'allium'], [/^straw$/, 'hay_block'], [/^pane(_flat)?$/, 'glass_pane'], [/^bar(_flat)?$/, 'iron_bars'], [/^bookshelf$/, 'bookshelf']];
const luaName = (n: string) => { for (const [a, to] of LUANTI) n = n.replace(a, to); return n.replace(/^pine_(tree|wood|needles|leaves|stairs|slab|fence|fence_gate)$/, 'spruce_$1').replace(/^(\w*sandstone)_block$/, '$1').replace(/^aspen_/, 'birch_').replace(/^(\w+)_tree$/, '$1_log').replace(/^(\w+)_wood$/, '$1_planks').replace(/_needles$/, '_leaves').replace(/^pine_wood_/, 'spruce_wood_').replace(/^(\w+)_wood_(stairs|slab|fence)$/, '$1_$2').replace(/^wood_(stairs|slab|fence)$/, 'oak_$1').replace(/^(\w+)_cobble_/, '$1_'); };
export async function luanti(bytes: Bytes): Promise<Opened> {
  const r = new Reader(bytes, false); if (r.str(4) !== 'MTSM') throw new Error('not a Luanti schematic'); const ver = r.u16(), w = r.u16(), h = r.u16(), d = r.u16(), n = room(w, h, d); if (ver > 4) throw new Error('This schematic is from a newer version.'); if (ver >= 3) r.skip(h); const b = new Blocks(), pal: string[] = []; for (let c = r.u16(); c > 0; c--) pal.push(new TextDecoder().decode(r.bytes(r.u16())));
  const q = new Reader(await inflate(r.bytes(r.left), 'deflate', n * 4 + 16), false), id = q.bytes(n * 2), odds = q.bytes(n), turn = q.bytes(n), s = new Space(), memo = new Map<number, number>(); let blocks = 0; const F = ['north', 'east', 'south', 'west'];
  for (let i = 0; i < n; i++) { const k = id[i * 2] << 8 | id[i * 2 + 1], full = pal[k]; if (!full || full === 'air' || full === 'ignore' || !(odds[i] & 127)) continue; const key = k << 8 | turn[i]; let v = memo.get(key); if (v === undefined) { const m = luaName(full), p2 = turn[i] & 31, wall = turn[i] & 7; memo.set(key, v = b.id(m, /_log$/.test(m) ? { axis: p2 >= 12 && p2 < 20 ? 'x' : p2 >= 4 && p2 < 12 ? 'z' : 'y' } : /wall_torch|ladder/.test(m) ? { facing: ['', '', 'west', 'east', 'south', 'north'][wall] || 'north' } : /stairs|slab|chest|furnace|gate|door/.test(m) ? { facing: F[p2 & 3], ...(p2 >= 20 ? { half: 'top', type: 'top' } : {}) } : {})); } if (v) { s.set(i % w, (i / w | 0) % h, -(i / (w * h) | 0), v); blocks++; } }
  return { view: { kind: 'mesh', up: 'y', meshes: build(s, b) }, facts: about(s, b, { Blocks: blocks }) };
}

/** Everything else in this format: worlds' settings, players, items. Shown as the tree it is. */
export async function data(i: Input): Promise<Opened> {
  const { root } = await read(i.bytes); if (root.size && root.blocks && (root.palette || root.palettes) || root.Regions || root.Width && root.Height) return craft(i);
  const d: Compound = comp(root.Data), top = root.Data ? d : root, v = comp(d.Version), mode = ['Survival', 'Creative', 'Adventure', 'Spectator'][num(top.GameType ?? top.playerGameType, -1)];
  return { view: { kind: 'tree', root: tree(root) }, facts: { World: str(top.LevelName) || undefined, Version: str(v.Name) || undefined, Mode: root.Data || top.LevelName ? mode : undefined, Player: top.Inventory && top.Pos ? 'position and belongings' : undefined } };
}
export type { Look };
