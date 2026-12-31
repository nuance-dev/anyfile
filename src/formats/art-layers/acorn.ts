import type { Bytes, Opened } from '../../core/types.ts';
import { compose, knows, type Layer } from './blend.ts';
import { isPng, png, tiff } from './png.ts';
import { Sqlite, type Value } from './sqlite.ts';
import { picture } from './zipped.ts';

const nums = (v: Value | undefined) => (String(v ?? '').match(/-?[\d.]+/g) ?? []).map(Number), MODE: Record<string, string> = { plusLighter: 'merge', plusDarker: 'linearburn', linearDodge: 'add', passThrough: 'normal' };
/** An Acorn image is a small database: layers in rows, and the finished picture beside them. */
export function acorn(b: Bytes): Opened {
  const db = new Sqlite(b), img = new Map<string, Value>(); for (const r of db.rows('image_attributes')) img.set(String(r.name), r.value); const rows = [...db.rows('layers')], [W, H] = nums(img.get('imageSize')); if (!(W > 0 && H > 0)) throw new Error('no picture inside');
  const facts: Opened['facts'] = { Dimensions: `${W} × ${H}`, Layers: rows.filter(r => !String(r.parent_id ?? '').startsWith('mask-')).length, 'Saved with': img.has('acorn.appVersion') ? `Acorn ${img.get('acorn.appVersion')}` : undefined }, whole = img.get('composite'); if (whole instanceof Uint8Array && whole.length > 8) try { return { view: picture(whole), facts }; } catch { /* use the layers */ }
  const attr = new Map<string, Record<string, Value>>(); for (const r of db.rows('layer_attributes')) { const k = String(r.id); let o = attr.get(k); if (!o) attr.set(k, o = {}); o[String(r.name)] = r.value; } let left = false; const read = (d: Uint8Array) => isPng(d) ? png(d) : tiff(d);
  const build = (parent: string | null, d: number): Layer[] => { const out: Layer[] = []; if (d > 24) return out; for (const r of rows.filter(r => (r.parent_id || null) === parent).sort((a, b) => Number(a.sequence) - Number(b.sequence))) {
    const id = String(r.id), a = attr.get(id) ?? {}; if (a.visible === 0) continue; const m = String(a.blendMode ?? 'normal'), mode = MODE[m] ?? m.replace(/^color(?=[BD])/, '').toLowerCase(), l: Layer = { x: 0, y: 0, w: 0, h: 0, opacity: Number(a.opacity ?? 1), mode: knows(mode) ? mode : 'normal' }, place = (at: Record<string, Value>, h: number) => { const [x = 0, y = 0] = nums(at.frame); return { x: Math.round(x), y: Math.round(H - y - h) }; };
    if (r.uti === 'com.acorn.group') { l.kids = build(id, d + 1); l.through = m === 'passThrough'; out.push(l); continue; } const data = a.composite instanceof Uint8Array ? a.composite : r.data; if (!(data instanceof Uint8Array) || !/^public\./.test(String(r.uti))) { left = true; continue; }
    try { const p = read(data); Object.assign(l, place(a, p.h), { w: p.w, h: p.h, rows: p.h, band: () => p.rgba }); const q = rows.find(q => q.parent_id === `mask-${id}`); if (q?.data instanceof Uint8Array && a['acorn.maskEnabled'] !== 0) { const t = read(q.data), g = new Uint8Array(t.w * t.h); for (let i = 0; i < g.length; i++) g[i] = t.rgba[i * 4] * t.rgba[i * 4 + 3] / 255; l.masks = [{ ...place(attr.get(String(q.id)) ?? {}, t.h), w: t.w, h: t.h, rows: t.h, band: () => g }]; } out.push(l); } catch { left = true; }
  } return out; };
  const layers = build(null, 0); if (!layers.length) throw new Error('saved without a finished picture'); return { view: { kind: 'image', w: W, h: H, rgba: compose(W, H, layers) }, facts: { ...facts, 'Not shown': left ? 'text and shapes' : undefined } };
}
