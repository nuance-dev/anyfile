import type { Opened, Open, Page } from '../../core/types.ts';
import { Drawing, color, drawn } from './draw.ts';
import { gid, read } from './file.ts';
import type { Msg } from './kiwi.ts';
import { START } from './scene.ts';
import { ONE, mat } from './shape.ts';

interface Board { x: number; y: number; w: number; h: number; name?: string; page?: string; svg?: string }
const TOP = new Set(['FRAME', 'SYMBOL', 'INSTANCE', 'SECTION', 'WEBPAGE', 'RESPONSIVE_SET', 'SLIDE']);

const open: Open = async (id, { bytes }): Promise<Opened> => {
  const doc = await read(bytes), pen = new Drawing(doc), root = [...doc.nodes.values()].find(n => n.type === 'DOCUMENT'), pages = (doc.kids.get(gid(root?.guid)) ?? []).filter(n => n.type === 'CANVAS' && !n.internalOnly), kids = (n: Msg) => doc.kids.get(gid(n.guid)) ?? [];
  if (!pages.length) throw new Error('no pages in the file'); const count = (t: string) => { let c = 0; for (const n of doc.nodes.values()) if (n.type === t) c++; return c || undefined; };
  const fonts = new Set<string>(); for (const n of doc.nodes.values()) if (n.type === 'TEXT' && n.fontName?.family && fonts.size < 40) fonts.add(n.fontName.family); let last = 0; for (const n of doc.nodes.values()) last = Math.max(last, n.editInfo?.lastEditedAt ?? 0);
  const facts: Record<string, string | number | undefined> = { Fonts: [...fonts].slice(0, 6).join(', ') + (fonts.size > 6 ? ` and ${fonts.size - 6} more` : ''), Edited: last ? new Date(last * 1000).toISOString().slice(0, 10) : undefined };

  if (doc.mark === 'fig-deck') {
    const slides: { n: Msg; env: typeof START }[] = [], look = (n: Msg, env: typeof START) => { env = pen.scene.modes(n, env); for (const k of kids(n)) if (k.type === 'SLIDE') { if (k.visible !== false) slides.push({ n: k, env }); } else if (k.type === 'SLIDE_GRID' || k.type === 'SLIDE_ROW') look(k, env); }; for (const p of pages) look(p, START);
    if (slides.length) return { view: { kind: 'pages', count: slides.length, size: [slides[0].n.size?.x ?? 1920, slides[0].n.size?.y ?? 1080] }, facts: { Slides: slides.length, ...facts }, page: async (i): Promise<Page> => { const s = slides[i]; if (!s) throw new Error('no such slide'); const w = s.n.size?.x ?? 1920, h = s.n.size?.y ?? 1080, n = { ...s.n, transform: undefined, effects: undefined }; return { w, h, name: s.n.name, svg: await pen.paper([n], 0, 0, w, h, s.env) }; } };
  }

  const boards: Board[] = [], from: { on: Msg[]; env: typeof START }[] = [], filled = pages.filter(p => kids(p).some(drawn)), title = new Map<Msg, string>(), used = new Map<string, number>();
  for (const p of filled) { const t = (p.name ?? '').trim() || 'Page', k = used.get(t) ?? 0; used.set(t, k + 1); title.set(p, k ? `${t} ${k + 1}` : t); }
  for (const p of filled) {
    const env = pen.scene.modes(p, START), page = filled.length > 1 ? title.get(p) : undefined; let loose: Msg[] = [], room: [number, number, number, number] | null = null;
    const put = (on: Msg[], r: [number, number, number, number], name?: string) => { const w = r[2] - r[0], h = r[3] - r[1]; if (!(w > 0 && h > 0) || !Number.isFinite(w * h)) return; boards.push({ x: r[0], y: r[1], w, h, name, page }); from.push({ on, env }); }, flush = () => { if (loose.length && room) put(loose, room); loose = []; room = null; };
    // Loose things keep their place in the order: what lies between two frames is one drawing.
    for (const n of kids(p)) { const r = pen.reach(n, ONE); if (!r) continue; const pad = (v: typeof r): typeof r => [Math.floor(v[0]), Math.floor(v[1]), Math.ceil(v[2]), Math.ceil(v[3])]; if (doc.mark === 'fig-kiwi' && TOP.has(n.type) && !n.mask) { flush(); put([n], mat(n.transform).slice(0, 4).join() === '1,0,0,1' && r[2] - r[0] === n.size?.x && r[3] - r[1] === n.size?.y ? r : pad(r), n.name); } else { const q = pad(r); room = room ? [Math.min(room[0], q[0]), Math.min(room[1], q[1]), Math.max(room[2], q[2]), Math.max(room[3], q[3])] : q; loose.push(n); } } flush();
  }
  if (!boards.length) { const c = pages[0].backgroundColor; return { view: { kind: 'boards', boards: [{ x: 0, y: 0, w: 1440, h: 900, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' }], background: c ? color(c) : '#f5f5f5' }, facts: { Pages: pages.length, Content: 'Nothing drawn yet', ...facts } }; }
  const make = async (i: number): Promise<Page> => { const b = boards[i], f = from[i]; if (!b) throw new Error('no such board'); return { w: b.w, h: b.h, name: b.name, svg: await pen.paper(f.on, b.x, b.y, b.w, b.h, f.env) }; };
  let line: Promise<unknown> = Promise.resolve(); const page = (i: number) => { const p = line.then(() => make(i)); line = p.catch(() => {}); return p; };   // one at a time: the pen keeps its place
  if (doc.nodes.size < 3000 && boards.length < 2000) for (let i = 0; i < boards.length; i++) boards[i].svg = (await page(i)).svg;
  const bg = filled[0]?.backgroundColor, background = bg && filled[0].backgroundEnabled !== false ? color(bg) : '#f5f5f5';
  return { view: { kind: 'boards', boards, background }, facts: { Pages: filled.length > 1 ? filled.length : undefined, Frames: id === 'figma' ? boards.filter(b => b.name).length || undefined : undefined, Components: count('SYMBOL'), ...facts }, page };
};
export default open;
