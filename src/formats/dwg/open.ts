import type { Opened, Open, Page } from '../../core/types.ts';
import { DARK, Scene, type Box, type Pictures, type Solid } from './draw.ts';
import { look, mul, move, ONE, size, type M } from './curve.ts';
import { Drawing, type Rec } from './objects.ts';

const YEAR: Record<number, string> = { 13: 'AutoCAD R13', 14: 'AutoCAD R14', 2000: 'AutoCAD 2000', 2004: 'AutoCAD 2004', 2007: 'AutoCAD 2007', 2010: 'AutoCAD 2010', 2013: 'AutoCAD 2013', 2018: 'AutoCAD 2018' };
const SIDE = 1600, FINE = 1000;   // a sheet is this long on screen, and its lines are kept a thousand times finer
const PLAIN = { color: { aci: 7 }, layer: 0, ltype: 0, lscale: 1, deep: 0 };
type Board = Page & { x: number; y: number; page?: string };

/** Reads the file, and says one plain thing when it cannot. */
function read(bytes: Uint8Array) { try { return new Drawing(bytes); } catch (e) { throw /^This drawing/.test((e as Error).message) ? e : new Error('This drawing is damaged or cut short.'); } }

const open: Open = async (_, { bytes, sibling }) => {
  const d = read(bytes), pics = await pictures(d, sibling), solids = new Map<number, Solid>(), missing = new Map<string, number>(); const note = (s: Scene) => { for (const [k, n] of s.missing) missing.set(k, Math.max(n, missing.get(k) ?? 0)); return s; };
  const layouts = d.all('LAYOUT').filter(l => l.block).sort((a, b) => a.tab - b.tab), model = layouts.find(l => /^\*model_space$/i.test(d.rec(l.block)?.name ?? ''))?.block ?? d.space('*MODEL_SPACE'), eye = view(d);
  const boards: Board[] = [], later = new Map<number, () => Page>(); let cut = false;
  const main = note(new Scene(d, false, pics, solids)); main.block(model, { ...PLAIN, m: eye }); cut = main.full; const whole = main.bounds();
  if (whole) { const b = pad(whole), k = SIDE / Math.max(b[2] - b[0], b[3] - b[1]); boards.push({ x: 0, y: 0, w: (b[2] - b[0]) * k, h: (b[3] - b[1]) * k, name: 'Model', page: 'Model', svg: main.svg(b, { k: k * FINE }) }); }
  const papers = layouts.length ? layouts.filter(l => l.block !== model) : [{ t: 'LAYOUT', h: 0, name: 'Layout', block: d.space('*PAPER_SPACE') } as Rec]; let n = 0;
  for (const l of papers) {
    if (n >= 60 || !d.rec(l.block)) continue; const rec = d.rec(l.block)!, list = d.ordered(l.block, rec.owned, rec.first).map(h => d.ent(h)), ports = list.filter(e => e?.t === 'VIEWPORT').slice(1); if (!list.some(e => e && !/^(VIEWPORT|BLOCK|ENDBLK)$/.test(e.t)) && !(whole && ports.length)) continue; n++;
    const p = note(new Scene(d, true, pics, solids)); p.block(l.block, { ...PLAIN, m: ONE }); const q = p.bounds(); let known = sheet(l); if (known && !(known[2] > known[0] && known[3] > known[1])) known = null; if (!q && !(known && ports.some(e => e!.view > 0))) continue;
    if (known && q && (q[0] > known[2] || q[2] < known[0] || q[1] > known[3] || q[3] < known[1])) known = null; let box: Box = known ? q ? [Math.min(known[0], q[0]), Math.min(known[1], q[1]), Math.max(known[2], q[2]), Math.max(known[3], q[3])] : known : pad(q!); if (known && q && (box[2] - box[0]) * (box[3] - box[1]) > 40 * (known[2] - known[0]) * (known[3] - known[1])) box = pad(q);
    const b = box, k = SIDE / Math.max(b[2] - b[0], b[3] - b[1]), w = (b[2] - b[0]) * k, h = (b[3] - b[1]) * k, i = boards.length, name = l.name || `Layout ${n}`; boards.push({ x: 0, y: 0, w, h, name, page: name });
    later.set(i, () => { const K = k * FINE, W = Math.round(w * FINE), H = Math.round(h * FINE), at = known ?? b, X = (x: number) => Math.round((x - b[0]) * K), Y = (y: number) => Math.round((b[3] - y) * K); let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"><rect x="${X(at[0])}" y="${Y(at[3])}" width="${X(at[2]) - X(at[0])}" height="${Y(at[1]) - Y(at[3])}" fill="#fff"/>`;
      ports.forEach((e, j) => { if (!e || !(e.w > 0) || !(e.hgt > 0) || !(e.view > 0) || e.flags & 0x20000) return; const s = e.hgt / e.view, m = mul(mul(move(e.p[0], e.p[1]), size(s)), mul(move(-e.centre[0], -e.centre[1]), mul(look(e.dir, e.twist), move(-e.target[0], -e.target[1], -e.target[2])))), q = note(new Scene(d, true, pics, solids, e.frozen)); q.block(model, { ...PLAIN, m, lscale: d.vars.psltscale === 1 ? 1 / s : 1 }); const edge: Box = [e.p[0] - e.w / 2, e.p[1] - e.hgt / 2, e.p[0] + e.w / 2, e.p[1] + e.hgt / 2], id = `v${j}`;
        out += `<clipPath id="${id}p"><rect x="${X(edge[0])}" y="${Y(edge[3])}" width="${X(edge[2]) - X(edge[0])}" height="${Y(edge[1]) - Y(edge[3])}"/></clipPath><g clip-path="url(#${id}p)"><g transform="translate(${X(edge[0])} ${Y(edge[3])})">${q.svg(edge, { k: K, id, inner: true })}</g></g>`; });
      return { w, h, name, svg: `${out}${p.svg(b, { k: K, inner: true })}</svg>` }; });
  }
  if (!boards.length) throw new Error('This drawing is empty.');
  const left = [...missing.values()].reduce((a, v) => a + v, 0) + [...d.bad.values()].reduce((a, v) => a + v, 0), layers = d.all('LAYER').length, o: Opened = { view: { kind: 'boards', boards, background: DARK }, facts: { 'Saved for': YEAR[d.v], Layers: layers, 'Not shown': left ? `${left} ${left === 1 ? 'object' : 'objects'}` : undefined, Note: cut ? 'Only the first part of this very large drawing is drawn.' : undefined }, page: i => later.get(i)?.() ?? boards[i] };
  return o;
};
export default open;

const pad = (b: Box): Box => { let w = b[2] - b[0], h = b[3] - b[1]; const m = Math.max(w, h) || 1, g = m * .01; w = Math.max(w, m * .02); h = Math.max(h, m * .02); const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; return [x - w / 2 - g, y - h / 2 - g, x + w / 2 + g, y + h / 2 + g]; };
/** The way the model was last looked at. */
function view(d: Drawing): M { const v = d.all('VPORT').find(p => /^\*active$/i.test(p.name ?? '')); return v?.dir && Math.hypot(...(v.dir as number[])) > 1e-9 ? look(v.dir, v.twist || 0) : ONE; }
/** The paper a layout is set on, in the layout's own units. */
function sheet(l: Rec): Box | null {
  if (!l.paper || !(l.paper[0] > 0) || !(l.paper[1] > 0)) return null; const [L, B, R, T] = l.margin as number[], u = l.units === 0 ? 1 / 25.4 : 1, k = l.real > 0 && l.drawn > 0 ? u * l.drawn / l.real : u, [w, h] = l.paper as number[], [ox, oy] = l.origin as number[];
  const lim = l.min && l.max ? [l.max[0] - l.min[0], l.max[1] - l.min[1]] : [0, 0], near = (a: number, b: number) => Math.abs(a - b) < .02 * b, odd = l.turn & 1; if (near(lim[0], (odd ? h : w) * k) && near(lim[1], (odd ? w : h) * k)) return [l.min[0], l.min[1], l.max[0], l.max[1]];
  const [W, H, x, y] = l.turn === 1 ? [h, w, B, R] : l.turn === 2 ? [w, h, R, T] : l.turn === 3 ? [h, w, T, L] : [w, h, L, B], x0 = -(x + ox) * k, y0 = -(y + oy) * k; return [x0, y0, x0 + W * k, y0 + H * k];
}
/** Pictures the drawing points at, when they lie in the same folder. */
async function pictures(d: Drawing, sibling: (n: string) => Promise<Uint8Array | null>): Promise<Pictures> {
  const out: Pictures = new Map(); let total = 0; for (const r of d.all('IMAGEDEF').slice(0, 40)) { const name = String(r.path ?? '').split(/[\\/]/).pop()!; if (!name || out.has(name.toLowerCase())) continue; const b = await sibling(name).catch(() => null); if (!b || (total += b.length) > 3e7) continue; const type = b[0] === 0x89 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x47 ? 'image/gif' : b[0] === 0x42 && b[1] === 0x4d ? 'image/bmp' : ''; if (!type) continue; let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); out.set(name.toLowerCase(), `data:${type};base64,${btoa(s)}`); }
  return out;
}
