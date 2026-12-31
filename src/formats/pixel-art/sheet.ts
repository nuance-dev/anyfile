import { Xml, decodeText, esc } from '../../core/bytes.ts';
import type { Input, Opened, Page, View } from '../../core/types.ts';
import { moving } from './ase.ts';
import { mime, picture } from './png.ts';
import { bounds, cut, lay, pix, remap, room, type Pix } from './raster.ts';

/** One picture inside a sheet. x, y, w, h say where it lies there; turned means it was packed a quarter turn: 1 clockwise, -1 the other way, 2 upside down. ox, oy, fw, fh put it back into its full size. */
export interface Sprite { name: string; x: number; y: number; w: number; h: number; turned?: number; ox?: number; oy?: number; fw?: number; fh?: number; page: number; order?: number; ms?: number }
export interface Atlas { images: string[]; sizes?: ([number, number] | null)[]; sprites: Sprite[]; clips?: { name: string; of: Sprite[]; ms?: number }[]; app?: string }
type J = Record<string, any>;

const nums = (s: unknown) => (String(s ?? '').match(/-?\d+(\.\d+)?/g) ?? []).map(Number), yes = (v: unknown) => v === true || v === 'true' || v === 'y' || v === 'True';
const tail = (s: string) => s.split(/[\\/]/).pop()!;
/** A sprite as it was before packing. */
export function whole(sheet: Pix, s: Sprite): Pix {
  const w = Math.round(s.w), h = Math.round(s.h), x = Math.round(s.x), y = Math.round(s.y), p = s.turned === 1 ? remap(cut(sheet, x, y, h, w), w, h, (a, b) => [h - 1 - b, a]) : s.turned === -1 ? remap(cut(sheet, x, y, h, w), w, h, (a, b) => [b, w - 1 - a]) : s.turned === 2 ? remap(cut(sheet, x, y, w, h), w, h, (a, b) => [w - 1 - a, h - 1 - b]) : cut(sheet, x, y, w, h);
  const fw = Math.round(s.fw ?? w), fh = Math.round(s.fh ?? h); if (fw === w && fh === h && !s.ox && !s.oy) return p; const out = pix(fw, fh); lay(out, p, Math.round(s.ox ?? 0), Math.round(s.oy ?? 0)); return out;
}

/** Every sprite by name, for figures made of them. */
export function cutOut(a: Atlas, pages: (Pix | null)[], art: Map<string, Pix>, key = (s: Sprite) => s.name) { let px = 0; for (const s of a.sprites) { const p = pages[s.page]; if (!p || !(s.w > 0 && s.h > 0)) continue; if ((px += (s.fw ?? s.w) * (s.fh ?? s.h)) > 6e7) break; art.set(key(s), whole(p, s)); } }

/* Readers: every one of them ends in an Atlas. */
function frame(name: string, f: J, page: number): Sprite | null {
  const r = f.frame ?? f, s = f.spriteSourceSize, z = f.sourceSize; if (typeof r?.x !== 'number') return null; const w = r.w ?? r.width, h = r.h ?? r.height;
  return { name, x: r.x, y: r.y, w, h, turned: f.rotated ? 1 : 0, ox: s?.x ?? 0, oy: s?.y ?? 0, fw: z?.w ?? w, fh: z?.h ?? h, page, ms: f.duration };
}
export function packed(d: J): Atlas {
  const sprites: Sprite[] = [], images: string[] = [], sizes: Atlas['sizes'] = [], take = (fs: unknown, page: number) => { for (const [k, f] of Object.entries(fs as J)) { if (!f || typeof f !== 'object') continue; const s = frame(Array.isArray(fs) ? String((f as J).filename ?? (f as J).name ?? k) : k, f as J, page); if (s) sprites.push(s); } };
  const size = (z: J | undefined): [number, number] | null => z && +z.w > 0 ? [+z.w, +z.h] : null;
  if (Array.isArray(d.textures)) d.textures.forEach((t: J, i: number) => { images.push(String(t.image)); sizes.push(size(t.size)); take(t.frames, i); }); else { images.push(String(d.meta?.image ?? '')); sizes.push(size(d.meta?.size)); take(d.frames, 0); }
  const at = new Map(sprites.map(s => [s.name, s])), clips: Atlas['clips'] = [];
  for (const [n, l] of Object.entries((d.animations ?? {}) as J)) if (Array.isArray(l)) { const of = l.map(x => at.get(String(x))).filter((s): s is Sprite => !!s); if (of.length > 1) clips.push({ name: n, of }); }
  for (const t of (d.meta?.frameTags ?? []) as J[]) { const of = sprites.slice(+t.from, +t.to + 1); if (/^reverse/.test(t.direction)) of.reverse(); if (of.length > 1) clips.push({ name: String(t.name), of }); }
  return { images, sizes, sprites, clips, app: /aseprite/i.test(d.meta?.app ?? '') ? 'Aseprite' : /codeandweb|texturepacker/i.test(d.meta?.app ?? '') ? 'TexturePacker' : undefined };
}
export function egret(d: J): Atlas {
  const sprites: Sprite[] = []; for (const [name, f] of Object.entries((d.frames ?? d.res) as J)) sprites.push({ name, x: +f.x, y: +f.y, w: +f.w, h: +f.h, ox: +(f.offX ?? 0), oy: +(f.offY ?? 0), fw: +(f.sourceW ?? f.w), fh: +(f.sourceH ?? f.h), page: 0 });
  return { images: [String(d.file ?? '')], sprites };
}
/** CreateJS. Frames are plain lists: x, y, width, height, picture, and the point it is held by. */
export function easel(d: J): Atlas {
  const images = (d.images as unknown[]).map(String), sprites: Sprite[] = [], f = d.frames, each = 1000 / (+d.framerate || 20), names = new Map<number, string>(), clips: NonNullable<Atlas['clips']> = [];
  if (!Array.isArray(f)) throw new Error('even frames need the picture'); const x0 = Math.min(...f.map(q => -(q[5] ?? 0))), y0 = Math.min(...f.map(q => -(q[6] ?? 0))), fw = Math.max(...f.map(q => q[2] - (q[5] ?? 0))) - x0, fh = Math.max(...f.map(q => q[3] - (q[6] ?? 0))) - y0;
  for (const [n, a] of Object.entries((d.animations ?? {}) as J)) { const l: number[] = typeof a === 'number' ? [a] : Array.isArray(a) ? Array.from({ length: Math.max(1, Math.min(9999, (a[1] ?? a[0]) - a[0] + 1)) }, (_, i) => a[0] + i) : (Array.isArray(a.frames) ? a.frames : [a.frames]).map(Number); if (l.length === 1) names.set(l[0], n); clips.push({ name: n, of: l as never, ms: each / (a.speed ?? a[3] ?? 1) }); }
  if (!clips.length && f.length > 2 && f.some(q => q[5])) clips.push({ name: 'All', of: f.map((_, i) => i) as never, ms: each });   // without names, every picture plays in turn
  f.forEach((q: number[], i) => sprites.push({ name: names.get(i) ?? String(i + 1), x: q[0], y: q[1], w: q[2], h: q[3], page: q[4] ?? 0, ...(clips.some(c => c.of.length > 1) ? { ox: -(q[5] ?? 0) - x0, oy: -(q[6] ?? 0) - y0, fw, fh } : {}) })); for (const c of clips) c.of = (c.of as unknown as number[]).map(i => sprites[i]).filter(Boolean);
  return { images, sprites, clips: clips.filter(c => c.of.length > 1) };
}
export function starling(t: string): Atlas {
  const a = Xml.parse(t).find('TextureAtlas'); if (!a) throw new Error('no atlas'); const n = (v: string | undefined, or: number) => v === undefined || !Number.isFinite(+v) ? or : +v;
  const sprites = [...a.of('SubTexture'), ...a.of('sprite')].map(s => { const q = s.attr, old = s.is('sprite'), turned = yes(q.rotated) || q.r === 'y' ? 1 : 0; let w = n(old ? q.w : q.width, 0), h = n(old ? q.h : q.height, 0); if (turned && !old) [w, h] = [h, w]; return { name: (old ? q.n : q.name) ?? '', x: n(q.x, 0), y: n(q.y, 0), w, h, turned, ox: old ? n(q.oX, 0) : -n(q.frameX, 0), oy: old ? n(q.oY, 0) : -n(q.frameY, 0), fw: n(old ? q.oW : q.frameWidth, w), fh: n(old ? q.oH : q.frameHeight, h), page: 0 } as Sprite; });
  return { images: [a.attr.imagePath ?? ''], sizes: [+a.attr.width > 0 ? [+a.attr.width, +a.attr.height] : null], sprites };
}
/** libGDX and Spine write the same text file, in two generations. */
export function gdx(t: string): Atlas {
  const images: string[] = [], sizes: Atlas['sizes'] = [], sprites: Sprite[] = []; let page = -1, s: Sprite | null = null, open = false; const scale: number[] = [];
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim(); if (!line) { open = false; s = null; continue; } const c = line.indexOf(':');
    if (c < 0 || !open && /\.(png|jpe?g|webp|cim|ktx|pvr)$/i.test(line)) { if (!open) { images.push(line); sizes.push(null); page++; open = true; s = null; } else { s = { name: line, x: 0, y: 0, w: 0, h: 0, page }; sprites.push(s); } continue; }
    if (page < 0) throw new Error('not an atlas'); const k = line.slice(0, c).trim(), v = line.slice(c + 1).trim(), n = nums(v);
    if (!s) { if (k === 'size') sizes[page] = [n[0], n[1]]; if (k === 'scale') scale[page] = n[0]; continue; }
    if (k === 'bounds') [s.x, s.y, s.w, s.h] = n; else if (k === 'xy') [s.x, s.y] = n; else if (k === 'size') [s.w, s.h] = n; else if (k === 'orig') [s.fw, s.fh] = n; else if (k === 'offset') [s.ox, s.oy] = n; else if (k === 'offsets') [s.ox, s.oy, s.fw, s.fh] = n; else if (k === 'rotate') s.turned = v === 'true' || n[0] === 90 ? -1 : n[0] === 270 ? 1 : n[0] === 180 ? 2 : 0; else if (k === 'index' && n[0] >= 0) s.order = n[0];
  }
  for (const q of sprites) { if (q.fh !== undefined) q.oy = q.fh - q.h - (q.oy ?? 0); else q.ox = q.oy = 0; }   // measured from the bottom left
  return { images, sizes, sprites };
}
function plistValue(x: Xml): any { if (x.is('dict')) { const o: J = {}; let k = ''; for (const n of x.nodes) if (n.is('key')) k = n.text; else o[k] = plistValue(n); return o; } if (x.is('array')) return x.nodes.map(plistValue); if (x.is('true')) return true; if (x.is('false')) return false; return x.is('integer') || x.is('real') ? +x.text : x.text; }
export function cocos(t: string): Atlas {
  const top = Xml.parse(t).find('dict'); if (!top) throw new Error('no list'); const d = plistValue(top) as J, m = d.metadata ?? {}, sprites: Sprite[] = [];
  for (const [name, f] of Object.entries((d.frames ?? {}) as J)) {
    if (f.width !== undefined) { const fw = Math.abs(+f.originalWidth || +f.width), fh = Math.abs(+f.originalHeight || +f.height); sprites.push({ name, x: +f.x, y: +f.y, w: +f.width, h: +f.height, fw, fh, ox: (fw - f.width) / 2 + (+f.offsetX || 0), oy: (fh - f.height) / 2 - (+f.offsetY || 0), page: 0 }); continue; }
    const r = nums(f.frame ?? f.textureRect), z = nums(f.spriteSize), full = nums(f.sourceSize ?? f.spriteSourceSize), off = nums(f.offset ?? f.spriteOffset); if (r.length < 4) continue; const w = z[0] ?? r[2], h = z[1] ?? r[3], fw = full[0] ?? w, fh = full[1] ?? h;
    sprites.push({ name, x: r[0], y: r[1], w, h, turned: yes(f.rotated ?? f.textureRotated) ? 1 : 0, fw, fh, ox: Math.floor((fw - w) / 2 + (off[0] ?? 0)), oy: Math.floor((fh - h) / 2 - (off[1] ?? 0)), page: 0 });
  }
  const z = nums(m.size); return { images: [String(m.realTextureFileName ?? m.textureFileName ?? d.texture?.textureFileName ?? '')], sizes: [z.length > 1 ? [z[0], z[1]] : null], sprites };
}
export function unity(t: string): Atlas {
  const head = (k: string) => new RegExp(`^:${k}=(.*)$`, 'm').exec(t)?.[1].trim() ?? '', z = nums(head('size')), H = z[1] || 0, sprites: Sprite[] = []; for (const l of t.split(/\r?\n/)) { if (!l || l[0] === '#' || l[0] === ':') continue; const p = l.split(';').map(s => s.trim()); if (p.length < 5) continue; const [x, y, w, h] = p.slice(1, 5).map(Number); if ([x, y, w, h].every(Number.isFinite)) sprites.push({ name: p[0].replace(/%23/g, '#').replace(/%3B/gi, ';'), x, y: H - y - h, w, h, page: 0 }); }
  return { images: [head('texture')], sizes: [H ? [z[0], H] : null], sprites };
}
export function godot(d: J): Atlas {
  const sprites: Sprite[] = [], ts = d.textures as J[]; ts.forEach((t, page) => { for (const s of t.sprites as J[]) { const r = s.region, m = s.margin ?? {}; sprites.push({ name: String(s.filename), x: +r.x, y: +r.y, w: +r.w, h: +r.h, ox: +(m.x ?? 0), oy: +(m.y ?? 0), fw: +r.w + +(m.w ?? 0), fh: +r.h + +(m.h ?? 0), page }); } });
  return { images: ts.map(t => String(t.image)), sizes: ts.map(t => t.size ? [+t.size.w, +t.size.h] : null), sprites };
}
export function darkFunction(t: string): Atlas {
  const img = Xml.parse(t).find('img'); if (!img) throw new Error('no sheet'); const sprites: Sprite[] = [], walk = (d: Xml, path: string) => { for (const n of d.nodes) { const q = n.attr; if (n.is('dir')) walk(n, q.name === '/' ? '/' : `${path}${q.name}/`); else if (n.is('spr')) sprites.push({ name: path + q.name, x: +q.x, y: +q.y, w: +q.w, h: +q.h, page: 0 }); } }; walk(img.one('definitions') ?? img, '/');
  return { images: [img.attr.name ?? ''], sizes: [+img.attr.w > 0 ? [+img.attr.w, +img.attr.h] : null], sprites };
}

/** The sheets themselves, when they lie next to the file. */
export async function sheets(a: Atlas, input: Input): Promise<(Pix | null)[]> {
  const base = input.name.replace(/\.[^.]*$/, '').replace(/\.(png|atlas|json)$/i, '');
  return Promise.all(a.images.slice(0, 32).map(async (n, i) => { const tries = [n, tail(n), ...(a.images.length === 1 ? [`${base}.png`, `${tail(n) || base}.png`] : [])]; for (const t of new Set(tries)) { if (!t || t === input.name) continue; const b = await input.sibling(t).catch(() => null); if (!b || !mime(b)) continue; try { const p = await picture(b), z = a.sizes?.[i]; return z && p.w !== z[0] && Number.isInteger(z[0] / p.w) && z[0] / p.w === z[1] / p.h ? remap(p, z[0], z[1], (x, y) => [x * p.w / z[0] | 0, y * p.h / z[1] | 0]) : p; } catch { /* try the next name */ } } return null; }));
}
/** walk_01, walk_02, walk_03 are one movement. */
function runs(list: Sprite[]): NonNullable<Atlas['clips']> {
  const by = new Map<string, [number, Sprite][]>(); for (const s of list) { const m = /^(.*?)[ _\-/.(]*(\d+)\)?(\.\w+)?$/.exec(s.name), k = s.order !== undefined ? s.name : m?.[1], n = s.order ?? +(m?.[2] ?? 0); if (k === undefined) continue; by.set(k, [...by.get(k) ?? [], [n, s]]); }
  return [...by].filter(([, l]) => l.length > 2 && l.every(([, s]) => (s.fw ?? s.w) === (l[0][1].fw ?? l[0][1].w) && (s.fh ?? s.h) === (l[0][1].fh ?? l[0][1].h))).map(([k, l]) => ({ name: tail(k.replace(/[/\\]$/, '')) || 'All', of: l.sort((a, b) => a[0] - b[0]).map(x => x[1]) }));
}
/** Boards in rows, like prints laid out on a table. */
export function rows(list: { name?: string; w: number; h: number; image?: Page['image']; svg?: string }[], gap = 0): View {
  const g = gap || Math.max(8, Math.round(list.reduce((s, b) => s + (b.w + b.h) / 2, 0) / list.length * .3)), area = list.reduce((s, b) => s + (b.w + g) * (b.h + g), 0), wide = Math.max(...list.map(b => b.w), Math.sqrt(area * 1.6)); let x = 0, y = 0, tall = 0;
  return { kind: 'boards', boards: list.map(b => { if (x && x + b.w > wide) { x = 0; y += tall + g; tall = 0; } const o = { ...b, x, y }; x += b.w + g; tall = Math.max(tall, b.h); return o; }) };
}
/** How bright the ink is, 0 to 255; -1 when there is none. */
const light = (p: Pix) => { let n = 0, l = 0; for (let i = 0; i < p.rgba.length; i += 4) if (p.rgba[i + 3] > 8) { n++; l += (p.rgba[i] + p.rgba[i + 1] + p.rgba[i + 2]) / 3; } return n ? l / n : -1; };
/** White on nothing would be lost on a white sheet. */
const dimmed = (p: Pix) => { const o = pix(p.w, p.h); new Uint32Array(o.rgba.buffer).fill(0xff3a3432); lay(o, p); return o; };
const short = (n: string) => tail(n).replace(/\.(png|jpg|jpeg|gif|bmp|psd|webp)$/i, '');
export async function show(a: Atlas, input: Input): Promise<Opened> {
  const good = a.sprites.filter(s => s.w > 0 && s.h > 0 && s.w < 16384 && s.h < 16384 && [s.x, s.y].every(Number.isFinite)); if (!good.length) throw new Error('no sprites'); const art = await sheets(a, input), have = art.some(Boolean), names = [...new Set(a.images.map(tail).filter(Boolean))], facts: Opened['facts'] = { Sprites: good.length, Sheet: names.length > 3 ? `${names.length} pictures` : names.join(', '), 'Made with': a.app };
  if (!have) {
    const boards = a.images.map((n, i) => { const on = good.filter(s => s.page === i), at = (s: Sprite) => s.turned && s.turned !== 2 ? [s.h, s.w] : [s.w, s.h], w = a.sizes?.[i]?.[0] ?? Math.max(1, ...on.map(s => s.x + at(s)[0])), h = a.sizes?.[i]?.[1] ?? Math.max(1, ...on.map(s => s.y + at(s)[1])); const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/>${on.slice(0, 5000).map((s, k) => { const [q, r] = at(s), f = Math.min(r * .4, q / Math.max(3, short(s.name).length) * 1.7, Math.max(w, h) / 40); return `<rect x="${s.x + .5}" y="${s.y + .5}" width="${Math.max(.5, q - 1)}" height="${Math.max(.5, r - 1)}" fill="hsl(${k * 47 % 360} 70% 94%)" stroke="hsl(${k * 47 % 360} 45% 62%)" stroke-width="${Math.max(w, h) / 1000}"/>${f > Math.max(w, h) / 400 ? `<text x="${s.x + q / 2}" y="${s.y + r / 2}" font-family="Inter,system-ui,sans-serif" font-size="${f}" fill="#444" text-anchor="middle" dominant-baseline="central">${esc(short(s.name))}</text>` : ''}`; }).join('')}</svg>`; return { name: tail(n) || undefined, w, h, svg }; });
    return { view: rows(boards), facts: { ...facts, Sheet: names.length ? `${names.join(', ')}, not next to this file` : 'Not next to this file' } };
  }
  // hero_walk_1, hero_jump_1: the shared start says nothing.
  const all = good.map(s => short(s.name)); let same = all.length > 3 ? all[0] : ''; for (const n of all) while (same && !n.startsWith(same)) same = same.slice(0, -1); same = same.replace(/[^_\-. /]*$/, ''); const named = (n: string) => short(n).slice(same.length) || short(n);
  let px = 0, empty = 0; const list: { name: string; w: number; h: number; image: Page['image'] }[] = [], done = new Map<Sprite, Pix>(), get = (s: Sprite) => { let p = done.get(s); if (!p && art[s.page]) done.set(s, p = whole(art[s.page]!, s)); return p; };
  for (const s of good) { if ((px += (s.fw ?? s.w) * (s.fh ?? s.h)) > 4e7 || list.length >= 3000) break; const p = get(s); if (!p) continue; const l = light(p); if (l < 0) empty++; else list.push({ name: named(s.name), w: p.w, h: p.h, image: l > 235 ? dimmed(p) : p }); }
  if (!list.length) throw new Error('an empty sheet');
  const clips = [...a.clips ?? [], ...a.clips?.length ? [] : runs(good)].slice(0, 24).flatMap(c => { const f = c.of.slice(0, 200).flatMap(s => { const p = get(s); return p ? [{ p, ms: s.ms ?? c.ms ?? 80 }] : []; }); if (f.length < 2 || f.some(q => q.p.w !== f[0].p.w || q.p.h !== f[0].p.h)) return []; return [{ name: c.name, view: moving(f[0].p.w, f[0].p.h, f.map(q => ({ rgba: q.p.rgba, ms: q.ms }))) }]; });
  const also = [...clips, ...art.flatMap((p, i): { name: string; view: View }[] => p ? [{ name: tail(a.images[i]) || 'Sheet', view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba } }] : [])];
  // One movement and nothing else: play it.
  if (clips.length === 1 && a.sprites.length === (a.clips?.[0] ?? runs(good)[0]).of.length) return { view: clips[0].view, also: [{ name: 'Sprites', view: rows(list) }, ...also.slice(1)], facts };
  // A whole figure, every picture part of some movement: play them all, one after the other.
  const f = clips.flatMap(c => c.view.kind === 'image' ? c.view.frames ?? [] : []), one = clips[0]?.view; if (one?.kind === 'image' && clips.length > 1 && f.length >= good.length * .9 && f.length >= clips.length * 4 && f.length <= room(one.w, one.h, f.length) && clips.every(c => c.view.kind === 'image' && c.view.w === one.w && c.view.h === one.h)) {
    const [x, y, w, h] = bounds(f.map(s => s.rgba as Uint8Array), one.w, one.h); return { view: moving(w, h, f.map(s => ({ rgba: cut({ w: one.w, h: one.h, rgba: s.rgba as Uint8Array }, x, y, w, h).rgba, ms: s.ms }))), also: [{ name: 'Sprites', view: rows(list) }, ...also], facts: { ...facts, Animations: clips.map(c => named(c.name).replace(/[_\- ]+$/, '')).join(', ') } };
  }
  return { view: rows(list), also, facts: { ...facts, Animations: clips.length || undefined, Empty: empty || undefined, 'Not shown': list.length + empty < good.length ? `${good.length - list.length - empty} sprites` : undefined } };
}

/** darkFunction animations point to a .sprites file, which points to the picture. */
export async function darkAnim(input: Input): Promise<Opened> {
  const root = Xml.parse(decodeText(input.bytes)).find('animations'); if (!root) throw new Error('no animations'); const file = root.attr.spriteSheet ?? '', b = await input.sibling(file) ?? await input.sibling(tail(file)); if (!b) throw new Error(`${file} is not next to this file`);
  const a = darkFunction(decodeText(b)), [sheet] = await sheets(a, { ...input, name: file }); if (!sheet) throw new Error(`${a.images[0]} is not next to this file`); const by = new Map(a.sprites.map(s => [s.name, s]));
  const clips = root.of('anim').flatMap(an => {
    const cells = an.of('cell').slice(0, 500).map(c => ({ ms: (+c.attr.delay || 1) * 1000 / 30, of: c.of('spr').map(s => ({ s: by.get(s.attr.name), x: +s.attr.x || 0, y: +s.attr.y || 0, z: +s.attr.z || 0, a: +s.attr.angle || 0, fh: s.attr.flipH === '1', fv: s.attr.flipV === '1' })).filter(o => o.s).sort((p, q) => p.z - q.z) })); if (!cells.some(c => c.of.length)) return [];
    let x0 = 0, y0 = 0, x1 = 1, y1 = 1; for (const c of cells) for (const o of c.of) { x0 = Math.min(x0, o.x - o.s!.w / 2); y0 = Math.min(y0, o.y - o.s!.h / 2); x1 = Math.max(x1, o.x + o.s!.w / 2); y1 = Math.max(y1, o.y + o.s!.h / 2); } x0 = Math.floor(x0); y0 = Math.floor(y0); const W = Math.ceil(x1 - x0), H = Math.ceil(y1 - y0);
    return [{ name: an.attr.name ?? '', view: moving(W, H, cells.map(c => { const p = pix(W, H); for (const o of c.of) { const q = whole(sheet, o.s!); lay(p, o.fh || o.fv ? remap(q, q.w, q.h, (x, y) => [o.fh ? q.w - 1 - x : x, o.fv ? q.h - 1 - y : y]) : q, Math.floor(o.x - q.w / 2 - x0), Math.floor(o.y - q.h / 2 - y0)); } return { rgba: p.rgba, ms: c.ms }; })) }];
  });
  if (!clips.length) throw new Error('nothing moves'); return { view: clips[0].view, also: clips.length > 1 ? clips : undefined, facts: { Animations: clips.map(c => c.name).join(', '), Sheet: tail(a.images[0]) } };
}
