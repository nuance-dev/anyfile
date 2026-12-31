import { decodeText, Xml, Zip } from '../../core/bytes.ts';
import type { Input, Open, Opened } from '../../core/types.ts';
import { ready } from './bool.ts';
import { loose, move, Pictures, rect, solid, type Board } from './draw.ts';
import { read, type J } from './sketch.ts';
import { attributed, readOld } from './sketch-old.ts';
import { unarchive } from './plist.ts';
import { boards, Xd, type Place } from './xd.ts';
import { Studio } from './studio.ts';
import { Penpot } from './penpot.ts';
import { pencil } from './pencil.ts';
import { fromJson, fromXml, Wire, type Control, type Desk } from './balsamiq.ts';
import { Sqlite } from './sqlite.ts';

/** Named pages of boards. Pages that only hold parts go last. */
export function paged(pages: { name: string; boards: Board[]; dull?: boolean }[], facts: Opened['facts'], pics?: Pictures): Opened {
  const full = pages.filter(p => p.boards.length).sort((a, b) => +!!a.dull - +!!b.dull), many = full.length > 1; if (!full.length) throw new Error('nothing drawn in it');
  const all = full.flatMap((p, i) => p.boards.map(b => ({ ...b, page: many ? `${p.name || `Page ${i + 1}`}${'\u200b'.repeat(full.slice(0, i).filter(q => q.name === p.name).length)}` : undefined })));
  return { view: { kind: 'boards', boards: all.map(({ svg, ready, ...b }) => b) }, page: async i => { const { svg, ready, ...b } = all[i]; await ready?.(); return { ...b, svg: svg() }; }, facts: { Pages: many ? full.length : undefined, Artboards: all.length > 1 ? all.length : undefined, ...facts, 'Pictures left out': pics?.bad || undefined } };
}

async function sketch({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), document = JSON.parse(await z.text('document.json')) as J, pics = new Pictures(), pages: J[] = [], meta = z.has('meta.json') ? await z.text('meta.json').then(JSON.parse).catch(() => ({})) as J : {}; await ready();
  const refs: string[] = (document.pages ?? []).map((p: J) => p._ref ? `${p._ref}.json` : '').filter((p: string) => z.has(p)); for (const r of refs.length ? refs : z.list().filter(e => /^pages\/.*\.json$/.test(e.path)).map(e => e.path)) pages.push(JSON.parse(await z.text(r)));
  for (const p of document.pages ?? []) if (p.layers) pages.push(p);
  // Up to version 50 styled text is an archive inside the JSON.
  const fix = (o: any, d = 0) => { if (!o || typeof o !== 'object' || d > 200) return; const a = o.attributedString?.archivedAttributedString?._archive; if (typeof a === 'string') try { o.attributedString = attributed(unarchive(Uint8Array.from(atob(a), c => c.charCodeAt(0)))); } catch { o.attributedString = { string: '' }; } for (const k of ['layers', 'symbolMaster', 'objects', 'foreignSymbols', 'layerSymbols']) if (Array.isArray(o[k])) for (const x of o[k]) fix(x, d + 1); else if (o[k]) fix(o[k], d + 1); }; for (const p of pages) fix(p); fix(document);
  const files = new Map(z.list().filter(e => !e.dir && /^images\//.test(e.path)).map(e => [e.path.replace(/^images\//, '').replace(/\.\w+$/, ''), e.path])), name = (r: any): string => { const s = r?._ref ?? r?.ref; return typeof s === 'string' ? s.replace(/^images\//, '').replace(/\.\w+$/, '') : ''; }, inline = new Map<any, string>();
  for (const [k, p] of files) pics.add(k, await z.read(p).catch(() => null));
  const image = (r: any): string => { if (!r) return ''; const k = name(r); if (k) return k; const d = r.data?._data ?? r._data; if (typeof d !== 'string') return ''; let i = inline.get(r); if (!i) { inline.set(r, i = `in${inline.size}`); try { pics.add(i, Uint8Array.from(atob(d), c => c.charCodeAt(0))); } catch { /* not a picture */ } } return i; };
  const doc = read({ document, pages, pics, image }), v = meta.appVersion;
  return paged(pages.map(p => ({ name: String(p.name ?? ''), boards: doc.page(p), dull: /^symbols$/i.test(p.name ?? '') })), { 'Made with': v ? `Sketch ${v}` : undefined }, pics);
}

async function sketchOld({ bytes }: Input): Promise<Opened> {
  await ready(); const { document, version } = readOld(bytes), pics = new Pictures(), keys = new Map<any, string>(), pages: J[] = document.pages ?? [];
  const image = (r: any): string => { if (!r) return ''; const d = r.data ?? r; if (!(d instanceof Uint8Array)) return ''; let k = keys.get(d); if (!k) { keys.set(d, k = `im${keys.size}`); pics.add(k, d); } return k; };
  const doc = read({ document, pages, pics, image }); return paged(pages.map(p => ({ name: String(p.name ?? ''), boards: doc.page(p), dull: /^symbols$/i.test(p.name ?? '') })), { 'Made with': version ? `Sketch ${version}` : 'Sketch 3' }, pics);
}

async function adobe({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), pics = new Pictures(), json = async (p: string): Promise<J> => z.has(p) ? JSON.parse(await z.text(p)) : {}, res = await json('resources/graphics/graphicContent.agc'), manifest = await json('manifest').catch(() => ({} as J));
  for (const e of z.list()) if (/^resources\/[^/]+$/.test(e.path) && !e.dir) pics.add(e.path.slice(10), await z.read(e.path).catch(() => null));
  const parts = z.list().filter(e => /^artwork\/[^/]+\/graphics\/graphicContent\.agc$/.test(e.path)), order = new Map<string, J>(); const learn = (o: any, d = 0) => { if (d > 9 || !o || typeof o !== 'object') return; if (o.path && o['uxdesign#bounds']) order.set(o.path, o); for (const c of [...(o.children ?? []), ...(o.components ?? [])]) learn(c, d + 1); }; learn(manifest);
  const arts: { root: J; place: Place }[] = [], rest: J[] = [], roots: J[] = []; for (const e of parts) {
    const dir = e.path.split('/')[1], g = JSON.parse(await z.text(e.path)) as J; roots.push(g); for (const c of g.children ?? []) if (c?.type === 'artboard') { const id = c.artboard?.ref ?? c.id, a = (res.artboards ?? g.artboards)?.[id] ?? {}, m = order.get(dir), b = m?.['uxdesign#bounds'] ?? {}; arts.push({ root: c, place: { name: String(a.name ?? m?.name ?? ''), x: +(a.x ?? b.x) || 0, y: +(a.y ?? b.y) || 0, w: +(a.width ?? b.width) || 1, h: +(a.height ?? b.height) || 1 } }); } else if (c) rest.push(c);
  }
  const v = manifest['uxdesign#applicationVersion']; return paged([{ name: '', boards: boards(new Xd([...roots, { type: 'root', meta: { ux: { symbols: res.resources?.meta?.ux?.symbols } } }], res.resources?.gradients ?? {}, pics), arts, rest) }], { 'Made with': v ? `Adobe XD ${v}` : 'Adobe XD' }, pics);
}

async function studio({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), doc = JSON.parse(await z.text('snapshot.json')) as J, meta = z.has('metadata.json') ? JSON.parse(await z.text('metadata.json')) as J : {}, pics = new Pictures(), names = new Map<string, string>();
  for (const r of doc.resources?.images ?? []) { const p = `resources/images/${r?.hash}.${r?.ext}`; names.set(r?.id, r?.hash); if (z.has(p)) pics.add(r.hash, await z.read(p).catch(() => null)); }
  const s = new Studio(names, pics); return paged((doc.children ?? []).map((p: J) => ({ name: String(p?.name ?? ''), boards: s.page(p) })), { 'Shapes left out': s.missed || undefined, 'Made with': `InVision Studio${meta.appVersion ? ` ${String(meta.appVersion).split('-')[0]}` : ''}` }, pics);
}

async function penpot({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), pics = new Pictures(), pen = new Penpot(z, pics), manifest = await pen.json('manifest.json'), files: J[] = manifest.files ?? [], pages: { name: string; boards: Board[]; at: number }[] = [];
  for (const f of files) { const dir = `files/${f.id}`, own: typeof pages = []; for (const e of z.list()) { const m = /^(files\/[^/]+)\/pages\/([^/]+)\.json$/.exec(e.path); if (m?.[1] !== dir) continue; const p = await pen.json(e.path), name = String(p.name ?? ''); own.push({ name: files.length > 1 ? `${f.name}, ${name}` : name, at: +p.index || 0, boards: await pen.page(dir, m[2]) }); } pages.push(...own.sort((a, b) => a.at - b.at)); }
  const v = /^penpot\/(\d[\d.]*)/.exec(manifest.generatedBy ?? '')?.[1]; return paged(pages, { 'Made with': v ? `Penpot ${v}` : 'Penpot', 'Shapes left out': pen.missed || undefined }, pics);
}

const drawn = (w: Wire, pics: Pictures, list: Control[], name: string): Board | null => { const l = w.all(list), b = loose(pics, l), e = 24; return b && loose(pics, [{ w: b.w + 2 * e, h: b.h + 2 * e, m: move(b.x - e, b.y - e), d: rect(b.w + 2 * e, b.h + 2 * e), fills: [solid('#ffffff')] }, ...l], name); };
async function mockup(input: Input): Promise<Opened> {
  const x = Xml.parse(decodeText(input.bytes)).find('mockup'); if (!x) throw new Error('no wireframe'); const list = fromXml(x), pics = new Pictures(), parts = new Map<string, Control[]>(); let lost = 0;
  const walk = async (l: Control[], d = 0) => { for (const c of l) { const src = typeof c.p.src === 'string' ? c.p.src : ''; if (c.type === 'Image' && src && !pics.get(src)) { const b = await input.sibling(src.replace(/^\.\//, '')).catch(() => null); if (b) pics.add(src, b); else lost++; } else if (c.type === 'Component' && src) { const f = src.split('#')[0]; if (!parts.has(f)) { parts.set(f, []); const b = await input.sibling(f.replace(/^\.\//, '')).catch(() => null), m = b && Xml.parse(decodeText(b)).find('mockup'); if (m && d < 5) { const got = fromXml(m); parts.set(f, got); await walk(got, d + 1); } } } await walk(c.kids, d); } }; await walk(list);
  const desk: Desk = { picture: s => typeof s === 'string' ? s : null, part: s => { const [f, k] = String(s).split('#'); return parts.get(f)?.find(c => c.p.controlName === k) ?? null; } }, w = new Wire(pics, desk, x.attr.skin !== 'wireframe'), b = drawn(w, pics, list, ''); if (!b) throw new Error('nothing drawn in it');
  return paged([{ name: '', boards: [b] }], { 'Made with': 'Balsamiq', 'Pictures not found': lost || undefined, 'Parts left out': w.missed || undefined });
}
async function mockups({ bytes }: Input): Promise<Opened> {
  const db = new Sqlite(bytes), pics = new Pictures(), pages: { name: string; at: number; list: Control[] }[] = [], parts = new Map<string, Control[]>(); let skin = '';
  const json = (v: any): J => { try { return JSON.parse(v instanceof Uint8Array ? decodeText(v) : String(v ?? '{}')) ?? {}; } catch { return {}; } }; for (const r of db.all('branches')) if (r.id === 'Master') skin = String(json(r.attributes).skinName ?? '');
  for (const r of db.all('resources')) { const a = json(r.attributes), data = r.data instanceof Uint8Array ? decodeText(r.data) : String(r.data ?? ''), id = String(r.id); if (r.branchid !== 'Master' || a.trashed === true) continue; if (data[0] === '{') { const list = fromJson(json(data)); if (a.kind === 'symbolLibrary') parts.set(id, list); else pages.push({ name: String(a.name ?? ''), at: +a.order || 0, list }); } else if (/^image\//.test(a.mimeType ?? '')) try { pics.add(id, Uint8Array.from(atob(data), c => c.charCodeAt(0))); } catch { pics.bad++; } }
  const desk: Desk = { picture: s => s?.ID ?? null, part: s => parts.get(s?.ID)?.find(c => c.id === String(s?.Anchor)) ?? null }, w = new Wire(pics, desk, skin !== 'wireframe'), boards: Board[] = []; let x = 0, y = 0, tall = 0, wide = 6000;
  for (const p of pages.sort((a, b) => a.at - b.at)) { const b = drawn(w, pics, p.list, p.name); if (!b) continue; wide = Math.max(wide, b.w * 4); if (x && x + b.w > wide) { x = 0; y += tall + 160; tall = 0; } boards.push({ ...b, x, y }); x += b.w + 120; tall = Math.max(tall, b.h); }
  return paged([{ name: '', boards }], { 'Made with': 'Balsamiq', 'Parts left out': w.missed || undefined }, pics);
}
async function ep({ bytes }: Input): Promise<Opened> { const { boards, missed } = await pencil(bytes); return paged([{ name: '', boards }], { 'Made with': 'Pencil', 'Parts left out': missed || undefined }); }

const open: Open = (id, input) => id === 'sketch-3' ? sketchOld(input) : id === 'xd' ? adobe(input) : id === 'invision' ? studio(input) : id === 'penpot' ? penpot(input) : id === 'balsamiq' ? mockups(input) : id === 'balsamiq-mockup' ? mockup(input) : id === 'pencil' ? ep(input) : sketch(input);
export default open;
