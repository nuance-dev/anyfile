// Decision trees, drawn the way they are read: a question, yes to the left, no to the right, an answer at the end.
import type { Json, Opened, View } from '../../core/types.ts';
import { box, cut, INK, n1, PAPER, sheet, SOFT, text, width, WIRE } from './draw.ts';
import type { Net } from './net.ts';
import { show } from './show.ts';
import type { Tensor } from './tensors.ts';

export interface Node { q?: string; f?: string; yes?: Node; no?: Node; out?: string; note?: string; /** The answer's own colour: a class number, or below and above zero. */ tone?: number }
export interface Tree { name?: string; root: Node }
export const short = (v: number) => { if (!Number.isFinite(v)) return String(v); const a = Math.abs(v); return a >= 1e6 || a && a < 1e-4 ? v.toExponential(2) : String(+v.toPrecision(4)); };
const TONES: [string, string, string][] = [['#dfeaff', '#b9d0f8', '#15489c'], ['#ffe5dc', '#f5c5b4', '#a23c17'], ['#e0f3e6', '#b9dfc5', '#1f6b3c'], ['#fff0cc', '#eed699', '#7b5605'], ['#efe5fc', '#d6c2f2', '#65379f'], ['#dcf1f4', '#b0dbe1', '#125f6b'], ['#fde2ef', '#f2bcd6', '#99255f'], ['#ebedf0', '#d3d7dd', '#4d545f']];
const H = 28, DROP = 40, GAP = 12;

interface Spot { n: Node; w: number; h: number; x: number; d: number; kids: Spot[] }
function draw(t: Tree): { svg: string; w: number; h: number } {
  const levels: number[] = []; let left = 0, far = 0, count = 0;
  const put = (n: Node, d: number): Spot => {
    if (d > 60 || ++count > 1500) throw new Error('This tree is too large to draw'); const kids = [n.yes, n.no].filter((k): k is Node => !!k).map(k => put(k, d + 1)), label = cut(n.q ?? n.out ?? '', 11.5, 260), w = Math.max(44, width(label, 11.5, true) + 22, n.note ? width(n.note, 10) + 20 : 0), h = H + (n.note ? 13 : 0), s: Spot = { n, w, h, x: 0, d, kids }; levels[d] = Math.max(levels[d] ?? 0, h);
    if (!kids.length) { s.x = left + w / 2; left += w + GAP; } else { s.x = (kids[0].x + kids[kids.length - 1].x) / 2; const over = (ends[d] ?? 0) - (s.x - w / 2); if (over > 0) shift(s, over); } ends[d] = s.x + w / 2 + GAP; left = Math.max(left, kids.length ? 0 : left); far = Math.max(far, s.x + w / 2); return s;
  }, ends: number[] = [], shift = (s: Spot, by: number) => { s.x += by; far = Math.max(far, s.x + s.w / 2); ends[s.d] = Math.max(ends[s.d] ?? 0, s.x + s.w / 2 + GAP); if (!s.kids.length) left = Math.max(left, s.x + s.w / 2 + GAP); for (const k of s.kids) shift(k, by); };
  const root = put(t.root, 0), y: number[] = []; levels.reduce((a, h, i) => (y[i] = a, a + h + DROP), 0); let lines = '', body = ''; let lo = 0;
  const go = (s: Spot) => { lo = Math.min(lo, s.x - s.w / 2); s.kids.forEach((k, i) => { const y0 = y[s.d] + s.h, y1 = y[k.d], my = (y0 + y1) / 2; lines += `<path d="M${n1(s.x)} ${n1(y0)}C${n1(s.x)} ${n1(my)} ${n1(k.x)} ${n1(my)} ${n1(k.x)} ${n1(y1)}" fill="none" stroke="${WIRE}" stroke-width="1.3"/>`; if (s.d < 2) lines += text((s.x + 3 * k.x) / 4, my + 1, i ? 'no' : 'yes', 10.5, SOFT, { a: 'middle', halo: true }); go(k); });
    const [fill, edge, ink] = s.kids.length ? ['#fff', '#c9ced6', INK] : TONES[(s.n.tone ?? 7) % 8]; body += box(s.x - s.w / 2, y[s.d], s.w, s.h, s.kids.length ? 8 : 14, fill, edge) + text(s.x, y[s.d] + 18, cut(s.n.q ?? s.n.out ?? '', 11.5, 260), 11.5, ink, { b: true, a: 'middle' }) + (s.n.note ? text(s.x, y[s.d] + 32, s.n.note, 10, s.kids.length ? SOFT : ink, { a: 'middle' }) : ''); }; go(root);
  const w = far - lo, h = y[y.length - 1] + levels[levels.length - 1]; return { svg: sheet(w + 4, h + 4, lines + body, lo - 2, -2), w: w + 4, h: h + 4 };
}
const LIMIT = 48;
export function forest(trees: Tree[]): View {
  const made = trees.slice(0, LIMIT).map((t, i) => ({ ...draw(t), name: trees.length > 1 ? t.name ?? `Tree ${i + 1}` : undefined })), area = made.reduce((a, m) => a + (m.w + 60) * (m.h + 80), 0), wide = Math.max(...made.map(m => m.w), Math.sqrt(area * 1.6)); let x = 0, y = 0, tall = 0;
  return { kind: 'boards', background: PAPER, boards: made.map(m => { if (x && x + m.w > wide) { x = 0; y += tall + 80; tall = 0; } const b = { x, y, w: m.w, h: m.h, svg: m.svg, name: m.name }; x += m.w + 60; tall = Math.max(tall, m.h); return b; }) };
}
/** Which questions are asked, and how often. */
function asked(trees: Tree[]): View | null { const n = new Map<string, number>(); let all = 0; const go = (t: Node) => { if (t.f) { n.set(t.f, (n.get(t.f) ?? 0) + 1); all++; } if (t.yes) go(t.yes); if (t.no) go(t.no); }; for (const t of trees) go(t.root); return n.size ? { kind: 'table', sheets: [{ name: 'Questions', header: true, rows: [['Looks at', 'Times', 'Share'], ...[...n].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v, `${Math.round(v / all * 100)}%`])] }] } : null; }
export async function showTrees(trees: Tree[], facts: Record<string, string | number | undefined>, o: { details?: Json; nets?: Net[]; weights?: Tensor[] } = {}): Promise<Opened> {
  if (!trees.length) throw new Error('There are no trees in this file'); const also: { name: string; view: View }[] = [], q = asked(trees); if (q) also.push({ name: 'Questions', view: q }); const f = { Trees: trees.length, ...facts, Drawn: trees.length > LIMIT ? `the first ${LIMIT} trees` : undefined }, view = forest(trees);
  if (o.nets?.length) { const s = await show({ nets: o.nets, facts: f, details: o.details }); return { ...s, also: [{ name: 'Trees', view }, ...also, ...s.also ?? []].slice(0, 3) }; } if (o.details) also.push({ name: 'Details', view: { kind: 'tree', root: o.details } }); return { view, facts: f, also };
}
