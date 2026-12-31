// LDtk and Ogmo: levels as their editors show them.
import { decodeText, esc } from '../../core/bytes.ts';
import type { Input, Opened, View } from '../../core/types.ts';
import { art, beside, colour, cut, decoded, fromBase64, label, line, mirror, over, plural, resize, Sheet, source, stand, stem, wall, type J, type Pix } from './kit.ts';

const FREE = /^(\s*\ufeff?)/;
export async function ldtk(i: Input): Promise<Opened> {
  const text = decodeText(i.bytes), d: J = JSON.parse(text.replace(FREE, '')), one = !d.defs && Array.isArray(d.layerInstances); if (!one && (!d.defs || !d.jsonVersion && !Array.isArray(d.levels))) throw new Error('not an LDtk file');
  let defs: J = d.defs ?? {}; if (one) { const up = await beside(i, `../${i.name.split('/').slice(-2, -1)[0] ?? 'world'}.ldtk`); if (up) try { defs = JSON.parse(decodeText(up)).defs ?? {}; } catch { /* the level stands alone */ } }
  const sets = new Map<number, { p: Pix | null; g: number }>(), lost = new Set<string>(), cutouts = new Map<string, Pix>(); const set = async (uid: number, rel?: string) => { let s = sets.get(uid); if (!s) { const f = defs.tilesets?.find((t: J) => t.uid === uid), path = f?.relPath ?? rel; s = { p: await art(i, path), g: f?.tileGridSize ?? 16 }; if (!s.p && path) lost.add(path); sets.set(uid, s); } return s; };
  const tile = (uid: number, p: Pix, x: number, y: number, w: number, h: number, f = 0) => { const k = `${uid}/${x}/${y}/${w}/${h}/${f}`; let q = cutouts.get(k); if (!q) cutouts.set(k, q = mirror(cut(p, x, y, w, h), !!(f & 1), !!(f & 2))); return q; };
  const worlds: { name?: string; levels: J[]; how?: string }[] = one ? [{ levels: [d] }] : [{ levels: d.levels ?? [], how: d.worldLayout }, ...(d.worlds ?? []).map((w: J) => ({ name: w.identifier, levels: w.levels ?? [], how: w.worldLayout }))].filter(w => w.levels.length);
  const boards: (Extract<View, { kind: 'boards' }>['boards'][number])[] = [], all = worlds.reduce((a, w) => a + w.levels.length, 0), most = Math.max(2e5, Math.min(2.4e7, 6e7 / Math.max(1, all))), depths = new Set(worlds.flatMap(w => w.levels.map(l => l.worldDepth ?? 0)));
  for (const w of worlds) {
    let run = 0; for (const l0 of w.levels.slice(0, 2000)) {
      let l: J = l0; if (!l.layerInstances && l.externalRelPath) { const b = await beside(i, l.externalRelPath); if (b) try { l = { ...l, ...JSON.parse(decodeText(b).replace(FREE, '')) }; } catch { /* drawn empty */ } else lost.add(l.externalRelPath); }
      const W = l.pxWid, H = l.pxHei; if (!(W > 0 && H > 0)) continue; const s = new Sheet(W, H, colour(l.__bgColor ?? l.bgColor ?? d.bgColor ?? '#40465b'), most), svg: string[] = [];
      if (l.bgRelPath && l.__bgPos) { const p = await art(i, l.bgRelPath), b = l.__bgPos; if (p) { const [cx, cy, cw, ch] = b.cropRect.map(Math.round), c = cut(p, cx, cy, Math.max(1, cw), Math.max(1, ch)); s.put(resize(c, cw * b.scale[0], ch * b.scale[1]), b.topLeftPx[0], b.topLeftPx[1]); } else lost.add(l.bgRelPath); }
      for (const y of [...l.layerInstances ?? []].reverse()) {
        if (y.visible === false) continue; const ox = y.__pxTotalOffsetX ?? 0, oy = y.__pxTotalOffsetY ?? 0, g = y.__gridSize || 16, o = y.__opacity ?? 1, uid = y.__tilesetDefUid, t = uid !== null && uid !== undefined ? await set(uid, y.__tilesetRelPath) : null, put: J[] = [...y.autoLayerTiles ?? [], ...y.gridTiles ?? []];
        const vals: J[] = defs.layers?.find((q: J) => q.uid === y.layerDefUid)?.intGridValues ?? [], grid: number[] = y.intGridCsv ?? []; if (y.__type === 'IntGrid' && (!put.length || !t?.p)) for (let k = 0; k < grid.length; k++) if (grid[k]) { const v = vals.find(q => q.value === grid[k]); s.box(k % y.__cWid * g + ox, Math.floor(k / y.__cWid) * g + oy, g, g, [...(v ? colour(v.color).slice(0, 3) : stand(grid[k])), 255 * o]); }
        for (const q of put) { if (t?.p) s.put(tile(uid, t.p, q.src[0], q.src[1], t.g, t.g, q.f), q.px[0] + ox, q.px[1] + oy, o * (q.a ?? 1)); else if (y.__type !== 'IntGrid') s.box(q.px[0] + ox, q.px[1] + oy, g, g, stand(q.t ?? 0)); }
        for (const e of y.entityInstances ?? []) {
          const def = defs.entities?.find((q: J) => q.uid === e.defUid) ?? {}, c = e.__smartColor ?? '#ffcc00', w = e.width, h = e.height, px = e.px[0] - w * e.__pivot[0] + ox, py = e.px[1] - h * e.__pivot[1] + oy, r = e.__tile, p = r ? (await set(r.tilesetUid)).p : null;
          if (p && r.w > 0 && r.h > 0) { const q = tile(r.tilesetUid, p, r.x, r.y, r.w, r.h), how = def.tileRenderMode; if (how === 'Repeat') { const c = new Sheet(Math.max(1, w), Math.max(1, h), null, 4e6); for (let b = 0; b < h; b += r.h) for (let a = 0; a < w; a += r.w) c.put(q, a, b); s.put(c.p, px, py, o); } else { const k = how === 'Stretch' ? 0 : how === 'Cover' ? Math.max(w / r.w, h / r.h) : how === 'FullSizeUncropped' || how === 'FullSizeCropped' ? 1 : Math.min(w / r.w, h / r.h), a = k ? r.w * k : w, b = k ? r.h * k : h; if (a >= 1 && b >= 1 && a * b < 4e6) s.put(resize(q, a, b), px + (w - a) * e.__pivot[0], py + (h - b) * e.__pivot[1], o); } }
          else if (def.renderMode === 'Ellipse') svg.push(`<ellipse cx="${px + w / 2}" cy="${py + h / 2}" rx="${w / 2}" ry="${h / 2}" ${line(esc(c), .35)}/>`); else svg.push(`<rect x="${px}" y="${py}" width="${w}" height="${h}" ${line(esc(c), .35)}/>`);
          if (def.showName !== false && svg.length < 3000 && !p) svg.push(label(px + w / 2, py - 2, String(e.__identifier), Math.max(4, g * .4), esc(c), 'text-anchor="middle" stroke="#000" stroke-opacity=".7" stroke-width=".16em" paint-order="stroke"'));
        }
      }
      const line1 = /^Linear/.test(w.how ?? '') || l.worldX === -1 && l.worldY === -1, x = line1 && w.how !== 'LinearVertical' ? run : line1 ? 0 : l.worldX ?? 0, yy = w.how === 'LinearVertical' ? run : line1 ? 0 : l.worldY ?? 0; run += (w.how === 'LinearVertical' ? H : W) + 32;
      boards.push({ x, y: yy, w: W, h: H, name: all > 1 && all < 60 ? l.identifier : undefined, image: s.p, svg: svg.length ? over(W, H, svg.join('')) : undefined, page: worlds.length > 1 || depths.size > 1 ? [w.name, depths.size > 1 ? `Depth ${l.worldDepth ?? 0}` : ''].filter(Boolean).join(', ') || 'World' : undefined });
    }
  }
  if (!boards.length) throw new Error('This world has no levels.');
  return { view: { kind: 'boards', boards, background: one ? undefined : d.bgColor }, facts: { Levels: all, Version: d.jsonVersion, Missing: lost.size ? `${plural(lost.size, 'file')} not beside this one` : undefined }, also: [source(text, 'json')] };
}

const rgba = (s: unknown) => { const h = String(s ?? '').replace('#', ''); return h.length === 8 ? colour(h.slice(6) + h.slice(0, 6)) : colour(h); };
export async function ogmoProject(i: Input): Promise<Opened> {
  const text = decodeText(i.bytes); if (/^\ufeff?\s*</.test(text)) { if (!/<project\b/.test(text) || !/OgmoVersion/i.test(text)) throw new Error('not an Ogmo project'); return { view: source(text, 'xml').view }; }
  const d: J = JSON.parse(text.replace(FREE, '')); if (!d.ogmoVersion || !d.layers) throw new Error('not an Ogmo project'); const list = [];
  for (const t of d.tilesets ?? []) { const p = (t.image ? await decoded(fromBase64(t.image)) : null) ?? await art(i, t.path); if (p) list.push({ name: t.label, p }); }
  for (const e of d.entities ?? []) { const p = e.textureImage ? await decoded(fromBase64(e.textureImage)) : await art(i, e.texture); if (p) list.push({ name: e.name, p }); }
  const facts = { Name: d.name, Layers: d.layers.length, Entities: d.entities?.length, Tilesets: d.tilesets?.length }; return list.length ? wall(list, { facts, also: [source(text, 'json')] }) : { view: { kind: 'tree', root: d as never }, facts, also: [source(text, 'json')] };
}
export async function ogmoLevel(i: Input): Promise<Opened> {
  const text = decodeText(i.bytes), d: J = JSON.parse(text.replace(FREE, '')); if (!d.ogmoVersion || !Array.isArray(d.layers) || !(d.width > 0) || !(d.height > 0)) throw new Error('not an Ogmo level');
  let P: J = {}, at = ''; for (const n of ['project.ogmo', '../project.ogmo', 'game.ogmo', '../game.ogmo', `${stem(i.name)}.ogmo`, 'levels.ogmo', '../levels.ogmo', 'ogmo.ogmo']) { const b = await beside(i, n); if (b) try { P = JSON.parse(decodeText(b)); at = n.replace(/[^/]*$/, ''); break; } catch { /* another */ } }
  const s = new Sheet(d.width, d.height, P.backgroundColor ? rgba(P.backgroundColor) : [40, 44, 52, 255]), svg: string[] = [], lost = new Set<string>();
  for (const l of [...d.layers].reverse()) {
    const g = l.gridCellWidth || 16, h = l.gridCellHeight || g, C = l.gridCellsX || Math.ceil(d.width / g), ox = l.offsetX ?? 0, oy = l.offsetY ?? 0, def = P.layers?.find((q: J) => q.exportID === l._eid) ?? {};
    const each = (v: unknown, f: (x: number, y: number, v: any) => void) => { if (Array.isArray(v)) if (Array.isArray(v[0]) && (l.data2D || l.grid2D || l.dataCoords2D)) v.forEach((r, y) => r.forEach((c: unknown, x: number) => f(x, y, c))); else v.forEach((c, k) => f(k % C, Math.floor(k / C), c)); };
    if (l.tileset !== undefined) { const t = P.tilesets?.find((q: J) => q.label === l.tileset), p = t ? (t.image ? await decoded(fromBase64(t.image)) : null) ?? await art(i, at + t.path) : null; if (!p) lost.add(l.tileset); const tw = t?.tileWidth ?? g, th = t?.tileHeight ?? h, sx = t?.tileSeparationX ?? 0, sy = t?.tileSeparationY ?? 0, m = t?.tileMarginX ?? 0, cols = p ? Math.floor((p.w - 2 * m + sx) / (tw + sx)) : 1, kept = new Map<number, Pix>(); let k = 0; const flags: number[] = l.tileFlags ?? [];
      const put = (x: number, y: number, a: number, b: number) => { const f = flags[k++] ?? 0, id = b * 4096 + a; if (!p) return s.box(x * g + ox, y * h + oy, g, h, stand(id)); let q = kept.get(id * 8 + f); if (!q) kept.set(id * 8 + f, q = mirror(cut(p, m + a * (tw + sx), (t?.tileMarginY ?? 0) + b * (th + sy), tw, th), !!(f & 4), !!(f & 2), !!(f & 1))); s.put(q, x * g + ox, y * h + oy); };
      if (l.dataCoords || l.dataCoords2D) each(l.dataCoords ?? l.dataCoords2D, (x, y, v) => { if (Array.isArray(v) && v[0] >= 0 && v.length > 1) put(x, y, v[0], v[1]); else k++; }); else each(l.data ?? l.data2D, (x, y, v) => { if (v >= 0) p ? put(x, y, v % cols, Math.floor(v / cols)) : put(x, y, v, 0); else k++; }); }
    if (l.grid || l.grid2D) each(l.grid ?? l.grid2D, (x, y, v) => { if (v === '0' || v === '' || v === 0) return; const c = def.legend?.[v]; const q = c ? rgba(c) : [...stand(String(v).charCodeAt(0)), 255]; if (q[3]) s.box(x * g + ox, y * h + oy, g, h, q); });
    for (const e of l.entities ?? []) { const f = P.entities?.find((q: J) => q.exportID === e._eid || q.name === e.name), p = f?.textureImage ? await decoded(fromBase64(f.textureImage)) : f?.texture ? await art(i, f.texture) : null, w = e.width ?? f?.size?.x ?? g, hh = e.height ?? f?.size?.y ?? h, x = e.x - (e.originX ?? 0) + ox, y = e.y - (e.originY ?? 0) + oy, c = f?.color ? `rgb(${rgba(f.color).slice(0, 3)})` : '#ffb000'; if (p) { s.put(w * hh < 4e6 ? resize(p, w, hh) : p, x, y); continue; } svg.push(`<rect x="${+x}" y="${+y}" width="${+w}" height="${+hh}" ${line(c, .4)}/>`, label(+x + w / 2, +y - 2, String(e.name), Math.max(4, g * .45), c, 'text-anchor="middle" stroke="#000" stroke-opacity=".7" stroke-width=".16em" paint-order="stroke"')); if (e.nodes?.length) svg.push(`<polyline points="${[e, ...e.nodes].map((n: J) => `${+n.x},${+n.y}`).join(' ')}" ${line(c, 0)}/>`); }
    for (const c of l.decals ?? []) { const p = await art(i, `${at}${l.folder ? l.folder + '/' : ''}${c.texture}`); if (p) s.put(p, c.x - p.w / 2 + ox, c.y - p.h / 2 + oy); else lost.add(c.texture); }
  }
  return { view: { kind: 'boards', boards: [{ x: 0, y: 0, w: d.width, h: d.height, image: s.p, svg: svg.length ? over(d.width, d.height, svg.join('')) : undefined }] }, facts: { Size: `${d.width} × ${d.height}`, Layers: d.layers.length, Missing: lost.size ? `${plural(lost.size, 'picture')} not beside this level` : undefined }, also: [source(text, 'json')] };
}
