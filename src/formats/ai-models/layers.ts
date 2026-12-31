// A model that only says what its parts are called: the parts inside one another, like the plan of a building. No arrows, because the file has none.
import type { View } from '../../core/types.ts';
import { box, cut, INK, kindOf, n1, PAPER, sheet, SOFT, text, TONE, width, type Kind } from './draw.ts';
import { few, times, total, type Tensor } from './tensors.ts';

interface Part { name: string; kids: Map<string, Part>; own: [string, Tensor][]; n: number; sig: string; copies: number; w: number; h: number; items: { p: Part; x: number; y: number }[]; kind: Kind }
const part = (name: string): Part => ({ name, kids: new Map(), own: [], n: 0, sig: '', copies: 1, w: 0, h: 0, items: [], kind: 'other' });
const HEAD = 28, ROW = 17, PAD = 12, GAP = 12;

function finish(p: Part, depth = 0): void {
  if (depth > 40) throw new Error('nested too deeply'); let kids = [...p.kids.values()]; for (const k of kids) finish(k, depth + 1);
  // A part with nothing but one part inside is one name: model.layers
  const many = kids.filter(k => /^\d+$/.test(k.name)).length > 1; kids = kids.map(k => { if (many && /^\d+$/.test(k.name)) return k; while (!k.own.length && k.kids.size === 1 && k.copies === 1) { const c = [...k.kids.values()][0]; if (c.copies > 1) break; c.name = `${k.name}.${c.name}`; k = c; } return k; });
  const num = (k: Part) => /^\d+$/.test(k.name); if (kids.filter(num).length > 1) { const a = kids.filter(num).sort((x, y) => +x.name - +y.name); let i = 0; kids = kids.flatMap(k => num(k) ? a[i++] : k); }
  const out: Part[] = []; for (const k of kids) { const q = out[out.length - 1]; if (q && num(k) && q.sig === k.sig && /^\d+( – \d+)?$/.test(q.name)) { q.copies++; q.name = `${q.name.split(' ')[0]} – ${k.name}`; } else out.push(k); }
  p.kids = new Map(out.map((k, i) => [`${i}`, k])); p.n = p.own.reduce((a, [, t]) => a + total(t.shape), 0) + out.reduce((a, k) => a + k.n * k.copies, 0);
  p.sig = `${p.own.map(([n, t]) => `${n}:${t.type}:${t.shape.join('x')}`).join(',')}(${out.map(k => `${num(k) || k.copies > 1 ? '#' : k.name}${k.copies}${k.sig}`).join('|')})`; if (p.sig.length > 200) { let a = 5381, b = 52711; for (let i = 0; i < p.sig.length; i++) { const c = p.sig.charCodeAt(i); a = Math.imul(a, 33) ^ c; b = Math.imul(b, 31) + c | 0; } p.sig = `${a >>> 0}.${b >>> 0}.${p.sig.length}`; }
}
const order = (k: Part) => /embed|wte|wpe|stem|patch|tok_/i.test(k.name) ? 0 : /head|classifier|lm_|logit|output|norm_f|ln_f|final/i.test(k.name) ? 2 : 1;
const toneOf = (p: Part, up: Kind): Kind => { const n = p.name.split('.').filter(s => !/^[\d –]+$/.test(s)).pop() ?? ''; if (!n) return up; if (/embd/.test(n)) return 'embed'; const k = kindOf(n); return k === 'data' || k === 'shape' ? 'other' : k; };
const size = (p: Part) => p.copies > 1 ? `${p.copies} × ${few(p.n)}` : few(p.n);

let drawn = 0;
function measure(p: Part, root = false): void {
  if (++drawn > 4000) throw new Error('too many parts to draw'); let w = root ? 0 : width(p.name, 12.5, true) + width(size(p), 11) + 40, y = root ? 0 : HEAD;
  if (p.own.length) { for (const [n, t] of p.own.slice(0, 40)) w = Math.max(w, width(n, 11) + width(times(t.shape), 11) + 24 + 18); y += Math.min(p.own.length, 41) * ROW + 10; } w = Math.min(w, 460);
  let kids = [...p.kids.values()]; if (root) kids = kids.map((k, i) => [k, i] as const).sort((a, b) => order(a[0]) - order(b[0]) || a[1] - b[1]).map(x => x[0]);
  if (kids.length) {
    for (const k of kids) measure(k); const pad = root ? 0 : PAD, widest = Math.max(...kids.map(k => k.w)), whole = kids.reduce((a, k) => a + k.w + GAP, -GAP), want = root ? 1.55 : 1.5, y0 = y + (p.own.length || root ? 0 : 2);
    const flow = (max: number) => { const at: { p: Part; x: number; y: number }[] = []; let x = 0, y = 0, tall = 0, far = 0; for (const k of kids) { const h = k.h + (k.copies > 1 ? 8 : 0), kw = k.w + (k.copies > 1 ? 8 : 0); if (x && x + kw > max + .5) { x = 0; y += tall + GAP; tall = 0; } at.push({ p: k, x, y }); x += kw + GAP; far = Math.max(far, x - GAP); tall = Math.max(tall, h); } return { at, w: far, h: y + tall }; };
    const stack = (max: number) => { const at: { p: Part; x: number; y: number }[] = []; let x = 0, y = 0, wide = 0, deep = 0; for (const k of kids) { const e = k.copies > 1 ? 8 : 0; if (y && y + k.h + e > max + .5) { y = 0; x += wide + GAP; wide = 0; } at.push({ p: k, x, y }); y += k.h + e + GAP; deep = Math.max(deep, y - GAP); wide = Math.max(wide, k.w + e); } return { at, w: x + wide, h: deep }; };
    const filled = kids.reduce((a, k) => a + k.w * k.h, 0), high = Math.max(...kids.map(k => k.h)), pile = kids.reduce((a, k) => a + k.h + GAP, 0); let best = flow(whole + 1e3), off = Infinity; for (let i = 0; i <= 16; i++) for (const f of [flow(widest + 8 + (whole - widest) * (i / 16) ** 2), stack(high + 8 + (pile - high) * (i / 16) ** 2)]) { const d = Math.abs(Math.log((f.w + 2 * pad) / (f.h + y0 + pad) / want)) + 1.4 * Math.max(0, 1 - filled / (f.w * f.h || 1)); if (d < off) { off = d; best = f; } }
    p.items = best.at.map(i => ({ p: i.p, x: i.x + pad, y: i.y + y0 })); w = Math.max(w, best.w + 2 * pad); y = y0 + best.h + pad;
  }
  p.w = Math.ceil(w); p.h = Math.ceil(y);
}
function draw(p: Part, x: number, y: number, depth: number, up: Kind): string {
  const kind = toneOf(p, up), [tint, edge, ink] = TONE[kind], leaf = !p.items.length; let s = '';
  if (p.copies > 1) s += box(x + 8, y + 8, p.w, p.h, 9, '#fff', edge) + box(x + 4, y + 4, p.w, p.h, 9, '#fff', edge);
  s += box(x, y, p.w, p.h, 9, leaf ? '#fff' : depth % 2 ? '#fbfbfc' : '#fff', leaf ? edge : '#d9dce2'); if (leaf) s += `<path d="M${n1(x + .5)} ${n1(y + HEAD - 2)}V${n1(y + 9)}a8.5 8.5 0 0 1 8.5 -8.5H${n1(x + p.w - 9)}a8.5 8.5 0 0 1 8.5 8.5V${n1(y + HEAD - 2)}Z" fill="${tint}"/>`;
  s += text(x + PAD, y + 18, cut(p.name, 12.5, p.w - 40 - width(size(p), 11), true), 12.5, leaf ? ink : INK, { b: true }) + text(x + p.w - PAD, y + 18, size(p), 11, leaf ? ink : SOFT, { a: 'end' }); let q = y + HEAD + 14;
  for (const [n, t] of p.own.slice(0, 40)) { const v = times(t.shape), room = p.w - 24 - 14 - width(v, 11); s += text(x + PAD, q, cut(n, 11, room), 11, SOFT) + text(x + p.w - PAD, q, v, 11, INK, { a: 'end' }); q += ROW; } if (p.own.length > 40) s += text(x + PAD, q, `and ${p.own.length - 40} more`, 11, SOFT);
  for (const i of p.items) s += draw(i.p, x + i.x, y + i.y, depth + 1, kind); return s;
}

export function layers(ts: Tensor[]): View {
  if (!ts.length) throw new Error('This model has no weights'); if (ts.length > 60000) throw new Error('too many parts to draw'); const root = part('');
  const sep = ts.filter(t => t.name.includes('.')).length >= ts.filter(t => t.name.includes('/')).length ? '.' : '/';
  for (const t of ts) { const bits = t.name.replace(/:0$/, '').split(sep).filter(Boolean), last = bits.pop() ?? t.name; let p = root; for (const b of bits) { let k = p.kids.get(b); if (!k) p.kids.set(b, k = part(b)); p = k; } p.own.push([last, t]); }
  // Weights that hang loose at the top get a card of their own.
  if (root.own.length) { const loose = root.own; root.own = []; if (!root.kids.size && loose.length > 6) for (const o of loose) { const k = part(o[0]); k.own.push(['', o[1]]); root.kids.set(o[0], k); } else { const k = part('weights'); k.own = loose; root.kids.set('\0', k); } }
  const rank = (n: string) => /^(weight|kernel|gamma|table|lora_a)$/i.test(n) ? 0 : /^(bias|beta|lora_b)$/i.test(n) ? 1 : /tracked|counter/.test(n) ? 3 : 2, sort = (p: Part) => { p.own.sort((a, b) => rank(a[0]) - rank(b[0])); p.kids.forEach(sort); }; sort(root);
  finish(root); drawn = 0; let all = [...root.kids.values()]; while (all.length === 1 && all[0].copies === 1 && !all[0].own.length && all[0].kids.size > 1) { const p = all[0]; root.kids = p.kids; all = [...p.kids.values()].map(k => (k.name = /^\d/.test(k.name) ? `${p.name}.${k.name}` : k.name, k)); }
  measure(root, true); let body = ''; for (const i of root.items) body += draw(i.p, i.x, i.y, 1, 'other');
  return { kind: 'boards', background: PAPER, boards: [{ x: 0, y: 0, w: root.w + 14, h: root.h + 14, svg: sheet(root.w + 14, root.h + 14, body, -2, -2) }] };
}
