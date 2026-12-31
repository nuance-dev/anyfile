import type { Bitmap, Blobby, Cell, Open, Opened, Page, View } from '../../core/types.ts';
import { Html } from './html.ts';
import { Pack } from './iwa.ts';
import type { Item } from './model.ts';
import { load, type Doc } from './new.ts';
import { loadOld } from './old.ts';
import { cellText } from './tables.ts';

const TYPE: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml' };
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 24573) s += btoa(String.fromCharCode(...b.subarray(i, i + 24573))); return s; };

/** Pictures by the name of their file, made ready for a page once and kept. */
class Pics {
  private had = new Map<string, Promise<Blobby | null>>(); lost = new Set<string>(); private readonly k: Pack;
  constructor(k: Pack) { this.k = k; }
  get(n: string): Promise<Blobby | null> { let p = this.had.get(n); if (!p) this.had.set(n, p = this.load(n).catch(() => null).then(b => { if (!b) this.lost.add(n); return b; })); return p; }
  private async load(n: string): Promise<Blobby | null> { if (this.k.size(n) > 8e7) return null; const b = await this.k.read(n); if (!b?.length) return null; const t = b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif' : TYPE[n.toLowerCase().split('.').pop()!]; return t ? { type: t, data: b } : null; }
  /** Puts the pictures into finished HTML. */
  async into(html: string): Promise<string> { const names = new Set([...html.matchAll(/"img:([^"]*)"/g)].map(m => m[1])), done = new Map<string, string>(); for (const n of names) { const b = await this.get(plain(n)); done.set(n, b ? `data:${b.type};base64,${b64(b.data)}` : 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'); } return html.replace(/"img:([^"]*)"/g, (_, n: string) => `"${done.get(n) ?? ''}"`); }
}
const plain = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

async function pageOf(d: Doc, i: number, pics: Pics): Promise<Page> {
  const l = d.leaf(i), h = new Html(), back = l.back ? h.item({ kind: 'shape', x: 0, y: 0, w: d.w, h: d.h, d: `M0 0H${d.w}V${d.h}H0Z`, fill: l.back }) : '', body = back + l.items.map(x => h.item(x, { page: i + 1, pages: d.count })).join('') + (l.draw?.(h) ?? '');
  return { w: d.w, h: d.h, name: l.name, html: await pics.into(h.sheet() + body) };
}
const reach = (i: Item): [number, number, number, number] => { if (i.kind === 'pic' && i.crop) return [i.x + i.crop.x, i.y + i.crop.y, i.x + i.crop.x + i.crop.w, i.y + i.crop.y + i.crop.h]; if (i.kind === 'table') { const w = i.table.cols.reduce((a, w, n) => a + (i.table.hidden?.cols.has(n) ? 0 : w), 0), h = i.table.rows.reduce((a, w, n) => a + (i.table.hidden?.rows.has(n) ? 0 : w), 0) + (i.table.title ? (i.table.title.c.size ?? 12) * 1.3 + 6 : 0); return [i.x, i.y, i.x + w, i.y + (i.table.hidden?.rows.size || i.h > h * 2 ? h : Math.max(i.h, h)) + (i.below ? 30 : 0)]; } return [i.x, i.y, i.x + i.w, i.y + i.h]; };

/** The numbers without the design: every table as rows. */
function grid(d: Doc): View & { kind: 'table' } {
  const many = d.sheets!.reduce((a, s) => a + s.tables.length, 0) > d.sheets!.length; return { kind: 'table', sheets: d.sheets!.flatMap(s => s.tables.map(t => { const own = /^Table \d+$/.test(t.name) || !t.name; return { name: many ? (own && s.tables.length === 1 ? s.name : `${s.name} · ${t.name}`) : s.name, header: t.table.heads[0] > 0, widths: t.table.cols.map(w => Math.round(w * 1.25)), total: t.table.more, rows: t.table.cells.map(r => Array.from({ length: t.table.cols.length }, (_, c): Cell => { const x = r[c]; return !x || x.under ? null : x.show !== undefined && x.show !== String(x.v) ? cellText(x) : x.v; })) }; })) };
}
async function canvas(d: Doc, pics: Pics): Promise<View> {
  const boards = []; for (const s of d.sheets!) {
    const b = s.items.map(reach), x0 = Math.min(0, ...b.map(q => q[0])), y0 = Math.min(0, ...b.map(q => q[1])), w = Math.max(320, ...b.map(q => q[2])) - x0 + 40, h = Math.max(200, ...b.map(q => q[3])) - y0 + 40, k = new Html(), body = s.items.map(i => k.item({ ...i, x: i.x - x0, y: i.y - y0 })).join(''); boards.push({ x: 0, y: 0, w: Math.ceil(w), h: Math.ceil(h), page: s.name, html: await pics.into(`${k.sheet()}<div style="position:absolute;inset:0;background:${s.back && 'color' in s.back ? s.back.color : '#fff'}"></div>${body}`) });
  } return { kind: 'boards', boards, background: d.sheets!.map(s => s.back && 'color' in s.back ? s.back.color : '#ffffff')[0] ?? '#ffffff' };
}
async function reading(d: Doc, pics: Pics): Promise<View> {
  const k = 4 / 3, h = new Html(k), notes: { n: string; blocks: import('./model.ts').Block[] }[] = [], look = { flow: true, notes: { list: notes, from: 0 } }, f = d.flow!; let html = h.blocks(f.blocks, look) + f.loose.map(i => `<div style="position:relative;margin:20px auto;width:${i.kind === 'pic' && i.crop ? i.crop.w * k : i.w * k}px;height:${(i.kind === 'pic' && i.crop ? i.crop.h : i.h) * k}px;max-width:100%">${h.item({ ...i, x: i.kind === 'pic' && i.crop ? -i.crop.x : 0, y: i.kind === 'pic' && i.crop ? -i.crop.y : 0, angle: 0 })}</div>`).join('');
  if (notes.length) html += `<hr>${notes.map(n => `<aside id="n${n.n}">${h.blocks(n.blocks.map((b, i) => i ? b : { ...b, runs: [{ t: `${n.n} `, c: {} }, ...b.runs] }))}</aside>`).join('')}`; const images: Record<string, Blobby> = {}; for (const m of html.matchAll(/"img:([^"]*)"/g)) { const n = plain(m[1]), b = await pics.get(n); if (b) images[n] = b; }
  // a table may reach into the margins, though not past the paper
  const wide = Math.min(d.w * k, Math.max((d.w - 144) * k, ...[...html.matchAll(/<table style="[^"]*;width:([\d.]+)px/g)].map(m => Math.ceil(+m[1])))) || 0;
  return { kind: 'doc', html: `<div class="iw">${html}</div>`, css: `${h.sheet().replace(/<\/?style>/g, '')}.doc{max-width:${Math.round(wide)}px;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;white-space:normal}.iw{white-space:pre-wrap}`, images };
}

const open: Open = async (_id, { bytes }): Promise<Opened> => {
  try { return await inside(bytes); } catch (e) { const m = e instanceof Error ? e.message : ''; throw m.startsWith('This ') || m === 'not an iWork document' ? e : new Error(m === 'not a zip' ? 'This document is cut short.' : 'This document is damaged.', { cause: e }); }
};
async function inside(bytes: Uint8Array): Promise<Opened> {
  const k = await Pack.open(bytes), names = k.names(); if (names.some(n => /^\.iwp[hv]\d?$/.test(n))) throw new Error('This document is locked with a password.');
  const old = !names.some(n => n.startsWith('Index/')) && names.some(n => /^(index|presentation)\.(xml|apxl)(\.gz)?$/.test(n)), pics = new Pics(k), d = await (old ? loadOld(k) : load(k)), facts = d.facts;
  if (d.kind === 'numbers') { const cells = d.sheets!.reduce((a, s) => a + s.tables.reduce((n, t) => n + t.table.cols.length * t.table.rows.length, 0), 0), t = grid(d); if (cells > 12000) return { view: t, facts }; const v = await canvas(d, pics); return { view: v, facts, also: t.sheets.length ? [{ name: 'Cells', view: t }] : [] }; }
  if (!d.count) { if (d.flow) return { view: await reading(d, pics), facts }; const p = await preview(k); if (p) return p; throw new Error('This document is empty.'); }
  const also: Opened['also'] = []; if (d.flow && d.count > 0) also.push({ name: 'Text', view: await reading(d, pics) }); const notes = d.notes?.map((n, i) => n ? `Slide ${i + 1}\n${n}` : '').filter(Boolean); if (notes?.length) also.push({ name: 'Notes', view: { kind: 'text', text: notes.join('\n\n'), wrap: true } });
  return { view: { kind: 'pages', count: d.count, size: [d.w, d.h] }, facts, page: i => pageOf(d, i, pics), also };
}
/** The picture that iWork saves for the Finder, when nothing else can be read. */
async function preview(k: Pack): Promise<Opened | null> { for (const n of ['preview.jpg', 'QuickLook/Thumbnail.jpg']) { const b = await k.read(n); if (b?.length) { const v: Bitmap & { kind: 'image' } = { kind: 'image', w: 0, h: 0, blob: { type: 'image/jpeg', data: b } }; return { view: v, facts: { Shown: 'only the saved preview' } }; } } return null; }
export default open;
