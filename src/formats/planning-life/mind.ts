// Mind maps. Every program's file becomes the same small tree, then one drawing: a thought in the middle and its branches.
import { esc } from '../../core/bytes.ts';
import type { Opened } from '../../core/types.ts';
import { Ink, extent, flow, luma, mix, num, on, type Box, type Line, type Run, type Shape, type Type } from '../diagrams/ink.ts';
import { BRANCH } from '../diagrams/tree.ts';

export interface Picture { href: string; w: number; h: number }
export interface Node {
  t: string | Run[]; kids: Node[]; id?: string; side?: 'l' | 'r'; fill?: string; ink?: string; edge?: string; border?: string; shape?: Shape; line?: boolean; size?: number; b?: boolean; i?: boolean;
  /** Marks in front of the words: a tick, a star, a priority. */
  marks?: { t: string; c: string; round?: boolean }[]; note?: string; link?: string; labels?: string[]; image?: Picture; at?: [number, number]; loose?: boolean; done?: boolean;
}
export interface Tie { from: string; to: string; label?: string; color?: string }
export interface Style { colors?: string[]; root?: string; way?: 'both' | 'right' | 'left' | 'down'; back?: string; lines?: boolean; font?: string; edge?: string }
export interface Sheet { name?: string; roots: Node[]; ties?: Tie[]; style?: Style }

type P = Box & { n: Node; lines: Line[]; lead: number; pic?: Picture; span: number; kids: P[]; d: number; type: Type; words: Box; mw: number };
const GAP = 12, MARK = 18;
const words = (t: string | Run[]) => typeof t === 'string' ? t : t.map(r => r.t).join('');

function draw(s: Sheet): Ink {
  const k = new Ink(), st = s.style ?? {}, colors = st.colors?.length ? st.colors : BRANCH, where = new Map<string, P>(); let count = 0, floor = 0;
  const prep = (n: Node, d: number): P => {
    if (++count > 12000 || d > 300) throw new Error('This map has too many branches to draw.');
    const size = Math.min(40, n.size ?? (d ? d === 1 ? 14.5 : 13 : 18)), type: Type = { size, font: st.font, b: n.b ?? d < 2, i: n.i }, lines = flow(n.t || ' ', type, d ? 260 : 320), e = extent(lines), mw = (n.marks?.length ?? 0) * MARK, lab = n.labels?.length ? n.labels.join('  ') : '';
    let pic = n.image; if (pic) { const f = Math.min(1, 220 / pic.w, 180 / pic.h); pic = { ...pic, w: pic.w * f, h: pic.h * f }; }
    const px = d ? n.line ? 4 : 13 : 22, py = d ? n.line ? 3 : 7.5 : 14, inner = Math.max(e.w + mw, pic?.w ?? 0, lab ? 40 : 0), ph = pic ? pic.h + (words(n.t).trim() ? 8 : -e.h) : 0;
    const p: P = { n, lines, lead: 0, pic, x: 0, y: 0, w: inner + 2 * px, h: e.h + ph + 2 * py, span: 0, kids: [], d, type, mw, words: { x: px + (inner - e.w - mw) / 2 + mw, y: py + ph, w: e.w, h: e.h } };
    if (n.shape === 'ellipse' && d) { p.w += 16; p.h += 6; p.words.x += 8; p.words.y += 3; } if (n.shape === 'diamond') { p.w += 40; p.h += 24; p.words.x += 20; p.words.y += 12; }
    if (n.id) where.set(n.id, p); p.kids = n.kids.map(c => prep(c, d + 1)); return p;
  };
  const tall = (n: P): number => n.span = Math.max(n.h, n.kids.reduce((a, c) => a + tall(c) + GAP, -GAP)), wide = (n: P): number => n.span = Math.max(n.w, n.kids.reduce((a, c) => a + wide(c) + 22, -22));
  const beside = (n: P, x: number, cy: number, dir: 1 | -1) => { n.x = dir > 0 ? x : x - n.w; n.y = cy - n.h / 2; let y = cy - n.kids.reduce((a, c) => a + c.span + GAP, -GAP) / 2; for (const c of n.kids) { beside(c, dir > 0 ? n.x + n.w + 44 : n.x - 44, y + c.span / 2, dir); y += c.span + GAP; } };
  const below = (n: P, cx: number, y: number) => { n.x = cx - n.w / 2; n.y = y; let x = cx - n.kids.reduce((a, c) => a + c.span + 22, -22) / 2; for (const c of n.kids) { below(c, x + c.span / 2, y + n.h + 46); x += c.span + 22; } };
  const bottom = (n: P): number => n.kids.reduce((a, c) => Math.max(a, bottom(c)), n.y + n.h), top = (n: P): number => n.kids.reduce((a, c) => Math.min(a, top(c)), n.y), left = (n: P): number => n.kids.reduce((a, c) => Math.min(a, left(c)), n.x);
  const shift = (n: P, dx: number, dy: number) => { n.x += dx; n.y += dy; for (const c of n.kids) shift(c, dx, dy); };
  const placed = (n: P): boolean => !!n.n.at && n.kids.every(placed), pin = (n: P) => { n.x = n.n.at![0] - n.w / 2; n.y = n.n.at![1] - n.h / 2; n.kids.forEach(pin); };
  const all = s.roots.map(r => prep(r, 0)); if (!all.length) throw new Error('This map is empty.'); const pinned = all.every(placed) && count > 1; let first = true;
  for (const r of all) {
    if (pinned) { pin(r); continue; }
    if (st.way === 'down') { wide(r); below(r, 0, 0); } else {
      r.kids.forEach(tall); let lh = 0, rh = 0; const L: P[] = [], R: P[] = [], total = r.kids.reduce((a, c) => a + c.span + GAP, 0), sided = r.kids.some(c => c.n.side);
      for (const c of r.kids) { const l = st.way === 'left' || st.way !== 'right' && (sided ? c.n.side === 'l' : r.kids.length > 2 && rh + c.span / 2 > total / 2); if (l) { L.push(c); lh += c.span + GAP; } else { R.push(c); rh += c.span + GAP; } }
      r.x = -r.w / 2; r.y = -r.h / 2; let y = -(rh - GAP) / 2; for (const c of R) { beside(c, r.w / 2 + 58, y + c.span / 2, 1); y += c.span + GAP; } y = -(lh - GAP) / 2; for (const c of L) { beside(c, -r.w / 2 - 58, y + c.span / 2, -1); y += c.span + GAP; }
    }
    if (!first) shift(r, r.n.at && r.n.loose ? 0 : -left(r), floor + 50 - top(r)); floor = bottom(r); first = false;
  }
  const back = st.back ?? '#ffffff', later: (() => void)[] = [];
  const walk = (n: P, c: string) => {
    for (const [i, q] of n.kids.entries()) {
      const cc = q.n.edge ?? st.edge ?? (n.d ? c : q.n.fill && luma(q.n.fill) < .9 ? q.n.fill : colors[i % colors.length]), w = Math.max(1.4, 3.6 - n.d * 1.1); let d: string;
      if (st.way === 'down' && !pinned) { const y = q.y - 22; d = `M${num(n.x + n.w / 2)} ${num(n.y + n.h)}V${num(y)}H${num(q.x + q.w / 2)}V${num(q.y)}`; }
      else if (pinned && Math.abs(q.x + q.w / 2 - n.x - n.w / 2) < (q.w + n.w) / 2) { const down = q.y > n.y, x1 = n.x + n.w / 2, y1 = down ? n.y + n.h : n.y, x2 = q.x + q.w / 2, y2 = down ? q.y : q.y + q.h, m = (y1 + y2) / 2; d = `M${num(x1)} ${num(y1)}C${num(x1)} ${num(m)} ${num(x2)} ${num(m)} ${num(x2)} ${num(y2)}`; }
      else { const right = q.x + q.w / 2 > n.x + n.w / 2, x1 = right ? n.x + n.w : n.x, x2 = right ? q.x : q.x + q.w, y1 = n.n.line && n.d ? n.y + n.h : n.y + n.h / 2, y2 = q.n.line ? q.y + q.h : q.y + q.h / 2, m = (x1 + x2) / 2; d = `M${num(x1)} ${num(y1)}C${num(m)} ${num(y1)} ${num(m)} ${num(y2)} ${num(x2)} ${num(y2)}`; }
      k.add(`<path d="${d}" fill="none" stroke="${esc(cc)}" stroke-width="${num(w)}" stroke-linecap="round" stroke-linejoin="round"/>`); walk(q, cc);
    }
    later.push(() => {
      const f = n.n, line = f.line && n.d > 0, fill = f.fill ?? (line ? 'none' : n.d === 0 ? st.root ?? '#2b3038' : n.d === 1 && !f.edge ? c : mix('#ffffff', c, .13)), under = fill === 'none' ? back : fill;
      if (line) { if (fill !== 'none') k.shape('round', n, { fill, r: 4 }); k.line(n.x, n.y + n.h, n.x + n.w, n.y + n.h, c, Math.max(1.4, 3.6 - n.d * 1.1)); }
      else k.shape(f.shape ?? (n.d ? 'round' : 'stadium'), n, { fill, stroke: f.border ?? (n.d < 2 && !f.edge ? 'none' : mix(under === 'none' ? '#ffffff' : under, c, .5)), width: 1.2, r: 8 });
      const dark = luma(under) < .55, inkc = f.ink && Math.abs(luma(f.ink) - luma(under)) > .3 ? f.ink : on(under), bx = n.x + n.words.x, by = n.y + n.words.y;
      if (n.pic) { const iw = n.pic.w; k.add(`<image href="${esc(n.pic.href)}" x="${num(n.x + (n.w - iw) / 2)}" y="${num(n.y + (n.d ? line ? 3 : 7.5 : 14))}" width="${num(iw)}" height="${num(n.pic.h)}"/>`); }
      f.marks?.forEach((m, i) => { const cx = bx - n.mw + i * MARK + 7, cy = by + n.words.h / 2; k.add(`<circle cx="${num(cx)}" cy="${num(cy)}" r="7" fill="${esc(m.c)}"${dark ? ' stroke="#fff" stroke-width="1"' : ''}/>`); k.text(m.t, { x: cx - 7, y: cy - 7, w: 14, h: 14 }, { size: 9.5, b: true, color: '#fff' }); });
      if (words(f.t).trim()) k.text(n.lines, { x: bx, y: by, w: n.words.w, h: n.words.h }, { ...n.type, color: inkc }, n.d && n.lines.length > 1 && !n.pic ? 'l' : 'c');
      if (f.done) k.add(`<path d="M${num(bx)} ${num(by + n.words.h / 2)}h${num(n.words.w)}" stroke="${inkc}" opacity=".6"/>`);
      if (f.labels?.length) k.text(f.labels.join('   '), { x: n.x, y: n.y + n.h + 1, w: n.w, h: 13 }, { size: 10, color: '#7a828c', halo: back }, 'l');
    });
  };
  for (const r of all) walk(r, r.n.edge ?? '#8a929c');
  for (const t of s.ties ?? []) {
    const a = where.get(t.from), b = where.get(t.to); if (!a || !b || a === b) continue; const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2, dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, bend = Math.min(90, l * .22), cx = (ax + bx) / 2 - dy / l * bend, cy = (ay + by) / 2 + dx / l * bend, col = t.color ?? '#d5663a';
    const edge = (p: P): [number, number] => { const ux = cx - p.x - p.w / 2, uy = cy - p.y - p.h / 2, f = Math.min(Math.abs(ux) > .01 ? (p.w / 2 + 4) / Math.abs(ux) : 1e9, Math.abs(uy) > .01 ? (p.h / 2 + 4) / Math.abs(uy) : 1e9, 1); return [p.x + p.w / 2 + ux * f, p.y + p.h / 2 + uy * f]; }, [x1, y1] = edge(a), [x2, y2] = edge(b), g = Math.atan2(y2 - cy, x2 - cx), h = (o: number) => `${num(x2 - 9 * Math.cos(g + o))} ${num(y2 - 9 * Math.sin(g + o))}`;
    later.push(() => { k.grow(cx, cy); k.add(`<path d="M${num(x1)} ${num(y1)}Q${num(cx)} ${num(cy)} ${num(x2)} ${num(y2)}" fill="none" stroke="${esc(col)}" stroke-width="1.6" stroke-dasharray="6 4"/><path d="M${h(.42)}L${num(x2)} ${num(y2)}L${h(-.42)}" fill="none" stroke="${esc(col)}" stroke-width="1.6"/>`); if (t.label) k.text(t.label, { x: (x1 + 2 * cx + x2) / 4 - 60, y: (y1 + 2 * cy + y2) / 4 - 9, w: 120, h: 18 }, { size: 12, color: col, halo: back }); });
  }
  for (const f of later) f(); return k;
}

const outline = (n: Node, d = 0): string => { const t = words(n.t).trim(), more = `${n.link && /^(https?|mailto):/i.test(n.link) ? ` <a href="${esc(n.link)}">${esc(n.link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</a>` : ''}${n.note ? `<br><small>${esc(n.note).replace(/\n/g, '<br>')}</small>` : ''}`, kids = n.kids.map(k => outline(k, d + 1)).join(''); return d ? `<li>${esc(t)}${more}${kids ? `<ul>${kids}</ul>` : ''}</li>` : `<h1>${esc(t)}</h1>${more ? `<p>${more.replace(/^<br>/, '')}</p>` : ''}<ul>${kids}</ul>`; };
const total = (n: Node): number => n.kids.reduce((a, c) => a + total(c), 1), noted = (n: Node): number => n.kids.reduce((a, c) => a + noted(c), n.note ? 1 : 0);

export function mind(sheets: Sheet[], facts: Opened['facts'] = {}): Opened {
  const ok = sheets.filter(s => s.roots.length); if (!ok.length) throw new Error('This map is empty.');
  const seen = new Map<string, number>(), boards = ok.map((s, i) => { let name = (s.name || words(s.roots[0].t)).replace(/\s+/g, ' ').trim() || `Map ${i + 1}`; const c = (seen.get(name) ?? 0) + 1; seen.set(name, c); if (c > 1) name += ` ${c}`; return draw(s).page({ pad: 40, back: s.style?.back, name: ok.length > 1 ? name : undefined }); });
  const roots = ok.flatMap(s => s.roots), notes = roots.reduce((a, r) => a + noted(r), 0);
  return { view: { kind: 'boards', boards, background: ok[0].style?.back ?? '#ffffff' }, facts: { ...facts, Topics: roots.reduce((a, r) => a + total(r), 0), Maps: ok.length > 1 ? ok.length : undefined, Notes: notes || undefined }, also: [{ name: 'Outline', view: { kind: 'doc', html: roots.map(r => outline(r)).join('') } }] };
}
