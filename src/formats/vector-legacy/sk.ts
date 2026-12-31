// Skencil (once Sketch). The file is a list of calls in the manner of Python, one to a line: styles pile up, then an object takes them. They are read as text and never run.
import type { Bytes, Input, Page } from '../../core/types.ts';
import { at, hex, type M, mix, move, mul, Path, Pen, type Pix, type Stop, type Style, turn } from './pen.ts';
import { picture } from './picture.ts';
import { wide } from './words.ts';

type Val = number | string | null | Val[];
interface Fill { c?: string; grad?: 'l' | 'r' | 'c'; stops?: Stop[]; v?: number[]; hatch?: { fg: string; bg: string; v: number[] }; tile?: { id: string; m: M } }
interface Tip { p: Val[][]; closed: boolean }
interface Look { fill?: Fill | null; line?: string | null; w?: number; cap?: number; join?: number; dash?: number[]; a?: Tip | null; b?: Tip | null; font?: string; size?: number }
/** A path is its first point and then six numbers for each piece. */
interface Sub { p: number[]; closed: boolean }
interface Obj { k: 'path' | 'text' | 'image' | 'group' | 'mask' | 'blend' | 'steps' | 'along' | 'words'; s: Look; subs?: Sub[]; t?: string; m?: M; h?: number; v?: number; id?: string; n?: number; kids?: Obj[] }

const PAPER: Record<string, [number, number]> = { A0: [2384, 3370], A1: [1684, 2384], A2: [1191, 1684], A3: [842, 1191], A4: [595.28, 841.89], A5: [420, 595], A6: [298, 420], A7: [210, 298], letter: [612, 792], legal: [612, 1008], executive: [522, 756] };

function args(s: string): Val[] {
  let i = 0, depth = 0; const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', a: '', b: '', f: '', v: '' };
  const list = (end: string): Val[] => {
    const o: Val[] = []; if (++depth > 40) throw new Error('nested too deep');
    for (;;) {
      while (/[\s,]/.test(s[i] ?? '')) i++; const c = s[i]; if (c === undefined || c === end) { i++; depth--; return o; }
      if (c === '(') { i++; o.push(list(')')); } else if (c === '[') { i++; o.push(list(']')); }
      else if (c === "'" || c === '"' || /^[ur]['"]/.test(s.slice(i, i + 2))) { if (c !== "'" && c !== '"') i++; const q = s[i++]; let t = ''; while (i < s.length && s[i] !== q) { if (s[i] === '\\') { i++; const m = /^(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([0-7]{1,3}))/.exec(s.slice(i, i + 5)); if (m) { t += String.fromCharCode(m[1] || m[2] ? parseInt(m[1] ?? m[2], 16) : parseInt(m[3], 8)); i += m[0].length; } else t += ESC[s[i]] ?? s[i] ?? '', i++; } else t += s[i++]; } i++; o.push(t); }
      else { const m = /^[^\s,()[\]'"]+/.exec(s.slice(i, i + 200)); if (!m) { i++; continue; } i += m[0].length; if (m[0].endsWith('=')) continue; const v = Number(m[0].replace(/L$/, '')); o.push(v === v ? v : null); }
    }
  };
  return list(')');
}
const nums = (v: Val | undefined): number[] => Array.isArray(v) ? v.flatMap(x => nums(x)) : typeof v === 'number' ? [v] : [];
const color = (v: Val | undefined) => { const n = nums(v); return hex((n[0] ?? 0) * 255, (n[1] ?? 0) * 255, (n[2] ?? 0) * 255); };
const matrix = (v: Val | undefined): M => { const n = nums(v); return n.length >= 6 ? n.slice(0, 6) as M : n.length === 4 ? [n[0], n[1], n[2], n[3], 0, 0] : [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]; };

export async function sk(b: Bytes, sibling: Input['sibling']): Promise<Page> {
  const L = new TextDecoder('latin1').decode(b).split(/\r?\n/); if (!/^##Sketch 1/.test(L[0])) throw new Error('not a Skencil drawing');
  const root: Obj[] = [], named = new Map<string, Look>(), pics = new Map<string, Pix>(), stack: Obj[] = []; let into = root, s: Look = {}, stops: Stop[] = [], page: [number, number] | null = null, path: Sub[] | null = null, cur: Sub | null = null, show = true, count = 0;
  const add = (o: Omit<Obj, 's'>) => { if (++count > 2e5) throw new Error('too many shapes'); const q: Obj = { ...o, s }; s = {}; path = cur = null; if (show) into.push(q); return q; }, open = (k: Obj['k']) => { const o = add({ k, kids: [] }); stack.push(o); into = o.kids!; }, shut = () => { stack.pop(); into = stack[stack.length - 1]?.kids ?? root; };
  for (let i = 1; i < L.length; i++) {
    const m = /^\s*(\w+)\((.*)$/.exec(L[i]); if (!m) continue; const f = m[1], a = args(m[2]), n = nums(a[0]);
    if (f === 'bs' || f === 'bc') { if (!cur) continue; const v = nums(a); if (f === 'bs') { if (!cur.p.length) cur.p.push(v[0], v[1]); else { const z = cur.p.length; cur.p.push(cur.p[z - 2], cur.p[z - 1], v[0], v[1], v[0], v[1]); } } else if (cur.p.length && v.length >= 6) cur.p.push(...v.slice(0, 6)); }
    else if (f === 'b') { path = [cur = { p: [], closed: false }]; const keep: Sub[] = path; add({ k: 'path', subs: keep }); path = keep; cur = keep[0]; }
    else if (f === 'bn') { if (path) path.push(cur = { p: [], closed: false }); }
    else if (f === 'bC') { if (cur) cur.closed = true; }
    else if (f === 'layout') { const p = typeof a[0] === 'string' ? PAPER[a[0]] : n.length > 1 ? [n[0], n[1]] as [number, number] : null; page = p ?? PAPER.A4; if (a[1]) page = [page[1], page[0]]; }
    else if (f === 'layer') { while (stack.length) shut(); show = a[1] !== 0; }
    else if (f === 'guidelayer') { while (stack.length) shut(); show = false; }
    else if (f === 'gl') stops = (Array.isArray(a[0]) ? a[0] : []).slice(0, 500).map(v => Array.isArray(v) ? [Number(v[0]) || 0, color(v[1])] as Stop : [0, '#000000'] as Stop);
    else if (f === 'pgl' || f === 'pgr' || f === 'pgc') s.fill = { grad: f[2] as 'l', stops, v: nums(a) };
    else if (f === 'phs') s.fill = { hatch: { fg: color(a[0]), bg: color(a[1]), v: nums(a.slice(2)) } };
    else if (f === 'pit') s.fill = { tile: { id: String(a[0]), m: matrix(a[1]) } };
    else if (f === 'ps' || (f === 'fp' && a.length)) s.fill = { c: color(a[0]) };
    else if (f === 'fe' || f === 'pe') s.fill = null;
    else if (f === 'lp') s.line = a.length ? color(a[0]) : '#000000'; else if (f === 'le') s.line = null;
    else if (f === 'lw') s.w = n[0]; else if (f === 'lc') s.cap = n[0]; else if (f === 'lj') s.join = n[0]; else if (f === 'ld') s.dash = n;
    else if (f === 'la1' || f === 'la2') { const t = Array.isArray(a[0]) ? a[0] : null, tip = t && Array.isArray(t[0]) ? { p: t[0].filter(Array.isArray) as Val[][], closed: !!t[1] } : null; if (f === 'la1') s.a = tip; else s.b = tip; }
    else if (f === 'Fn') s.font = String(a[0]); else if (f === 'Fs') s.size = n[0];
    else if (f === 'dstyle') { named.set(String(a[0]), s); s = {}; } else if (f === 'style') s = { ...s, ...named.get(String(a[0])) };
    else if (f === 'r') { const v = nums(a), q = matrix(v), p = new Sketch(q); v[6] && v[7] ? p.rect(0, 0, 1, 1, v[6], v[7]) : p.rect(0, 0, 1, 1); add({ k: 'path', subs: p.subs() }); }
    else if (f === 'e') { const v = nums(a), p = new Sketch(matrix(v)); if (v.length < 8 || v[6] === v[7]) p.ellipse(0, 0, 1); else { let w = v[7] - v[6]; while (w <= 0) w += 2 * Math.PI; p.arc(0, 0, 1, 1, v[6], w); if (v[8] === 2) p.line(0, 0); if (v[8]) p.close(); } add({ k: 'path', subs: p.subs() }); }
    else if (f === 'txt') add({ k: 'text', t: String(a[0] ?? ''), m: matrix(a[1]), h: nums(a[2])[0], v: nums(a[3])[0] });
    else if (f === 'pt') { const q = Array.isArray(a[1]); add({ k: 'words', t: String(a[0] ?? ''), m: q ? matrix(a[1]) : undefined, h: nums(a[q ? 2 : 1])[0] ?? 1, v: nums(a[q ? 3 : 2])[0] ?? 0 }); }
    else if (f === 'im') add({ k: 'image', m: matrix(a[0]), id: String(a[1]) });
    else if (f === 'bm') { let d: Bytes | null = null; if (typeof a[1] === 'string') { const g = a[1].split(/[\\/]/).pop()!; d = await sibling(g).catch(() => null); } else { let t = ''; while (++i < L.length && L[i][0] !== '-') t += L[i].trim(); try { d = Uint8Array.from(atob(t), c => c.charCodeAt(0)); } catch { /* damaged */ } } const p = d && picture(d); if (p) pics.set(String(a[0]), p); }
    else if (f === 'G' || f === 'PC') open('group'); else if (f === 'M') open('mask'); else if (f === 'B') open('blend'); else if (f === 'PT') open('along');
    else if (f === 'Bi') add({ k: 'steps', n: n[0] ?? 2 });
    else if (/^(G|PC|M|B|PT)_$/.test(f)) shut();
  }
  const pen = new Pen(), H = page?.[1] ?? 0, up: M = [1, 0, 0, -1, 0, H];
  const shape = (o: Obj) => { const p = new Path(up); for (const u of o.subs ?? []) { if (u.p.length < 2) continue; p.to(u.p[0], u.p[1]); for (let i = 2; i + 5 < u.p.length; i += 6) { const [a, b2, c, d, x, y] = u.p.slice(i, i + 6); a === u.p[i - 2] && b2 === u.p[i - 1] && c === x && d === y ? p.line(x, y) : p.curve(a, b2, c, d, x, y); } if (u.closed) p.close(); } return p; };
  const tip = (t: Tip, x: number, y: number, dx: number, dy: number, w: number, c: string) => { if (!dx && !dy) return; const p = new Path(mul(up, mul([w, 0, 0, w, x, y], turn(Math.atan2(dy, dx))))); t.p.forEach((q, i) => { const v = nums(q); if (!i || v.length < 6) i ? p.line(v[0], v[1]) : p.to(v[0], v[1]); else p.curve(v[0], v[1], v[2], v[3], v[4], v[5]); }); if (t.closed) p.close(); pen.draw(p, t.closed ? { fill: c } : { stroke: c, w }); };
  const paint = (o: Obj) => {
    const p = shape(o), q = o.s; if (p.empty) return; const w = q.w ?? 0, line = q.line === null ? null : q.line ?? '#000000', st: Style = { stroke: line, w, rule: 'evenodd', cap: q.cap === 2 ? 'round' : q.cap === 3 ? 'square' : 'butt', join: q.join === 1 ? 'round' : q.join === 2 ? 'bevel' : 'miter', miter: 10, dash: q.dash?.map(v => v * Math.max(1, w)) }, F = q.fill, cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2, W = p.x1 - p.x0, h = p.y1 - p.y0; let fill: string | null = null;
    if (F?.c) fill = F.c;
    else if (F?.grad && F.stops?.length) {
      const [vx = 0, vy = 1, e = 0, g = 0] = F.v ?? [], stop = F.stops, last = stop.length - 1;
      if (F.grad === 'l') { const l = Math.hypot(vx, vy) || 1, x = vx / l, y = -vy / l, k = (Math.abs(x) * W + Math.abs(y) * h) / 2 * (1 - e); fill = pen.linear(cx + x * k, cy + y * k, cx - x * k, cy - y * k, stop); }
      else if (F.grad === 'r') { const x = p.x0 + vx * W, y = p.y1 - vy * h; fill = pen.radial(x, y, Math.max(...[p.x0, p.x1].flatMap(X => [p.y0, p.y1].map(Y => Math.hypot(X - x, Y - y)))) * (1 - e) || 1, stop.map(([v, c]) => [1 - v, c] as Stop).reverse()); }
      else { const x = p.x0 + vx * W, y = p.y1 - vy * h, z = Math.atan2(-g, e), rgb = stop.map(([v, c]) => { const n = parseInt(c.slice(1), 16); return [v, n >> 16, n >> 8 & 255, n & 255]; }); pen.raster(p, { rule: 'evenodd' }, (X, Y) => { let t = Math.abs(Math.atan2(Y - y, X - x) - z); if (t > Math.PI) t = 2 * Math.PI - t; t /= Math.PI; let i = 0; while (i < last - 1 && t > rgb[i + 1][0]) i++; const A = rgb[i], B = rgb[Math.min(last, i + 1)], u = Math.max(0, Math.min(1, (t - A[0]) / (B[0] - A[0] || 1))); return [1, 2, 3].map(j => A[j] + (B[j] - A[j]) * u); }, 260); }
    } else if (F?.hatch) { const [dx = 1, dy = 0, gap = 5, lw = .5] = F.hatch.v; const q = Math.atan2(dy, dx), r = gap; fill = gap > .05 ? pen.pattern(r, r, `<rect width="${r}" height="${r}" fill="${F.hatch.bg}"/><path d="M0 ${r / 2}H${r}" stroke="${F.hatch.fg}" stroke-width="${lw}"/>`, turn(-q)) : F.hatch.bg; }
    else if (F?.tile) { const t = pics.get(F.tile.id); if (t) fill = pen.tile(t, t.w, t.h, mul(up, F.tile.m)); }
    pen.draw(p, { ...st, fill });
    if (line && (q.a || q.b)) for (const u of o.subs!) { if (u.closed || u.p.length < 8) continue; const v = u.p, z = v.length, near = (x: number, y: number, c: number[]) => { for (let i = 0; i + 1 < c.length; i += 2) if (Math.hypot(c[i] - x, c[i + 1] - y) > 1e-3) return [x - c[i], y - c[i + 1]]; return [0, 0]; }, k = Math.max(1, w); if (q.a) { const d = near(v[0], v[1], v.slice(2, 8)); tip(q.a, v[0], v[1], d[0], d[1], k, line); } if (q.b) { const d = near(v[z - 2], v[z - 1], [v[z - 4], v[z - 3], v[z - 6], v[z - 5], v[z - 8], v[z - 7]]); tip(q.b, v[z - 2], v[z - 1], d[0], d[1], k, line); } }
  };
  const type = (q: Look) => { const font = q.font ?? 'Times-Roman', name = font.replace(/^(Times|Palatino|Utopia)-Roman$/, '$1').replace(/-.*/, ''); return { size: q.size ?? 12, font: name === 'Times' ? 'Times New Roman' : name.replace(/([a-z])([A-Z])/g, '$1 $2'), bold: /bold|demi/i.test(font), italic: /ital|obli/i.test(font), fill: q.fill?.c ?? q.fill?.stops?.[0]?.[1] ?? '#000000' }; };
  const run = (o: Obj, deep = 0): void => {
    if (deep > 60) return; const y = type(o.s);
    if (o.k === 'path') paint(o);
    else if (o.k === 'text') pen.text(mul(mul(up, o.m!), [1, 0, 0, -1, 0, o.v === 1 ? -y.size * .28 : o.v === 2 ? -y.size * .72 : o.v === 3 ? y.size * .22 : 0]), o.t!, { ...y, anchor: o.h === 1 ? 'middle' : o.h === 2 ? 'end' : 'start' });
    else if (o.k === 'image') { const p = pics.get(o.id!); if (p) pen.image(p, mul(mul(up, o.m!), [p.w, 0, 0, -p.h, 0, p.h])); }
    else if (o.k === 'group') for (const c of o.kids!) run(c, deep + 1);
    else if (o.k === 'mask') { const [c, ...rest] = o.kids!; if (!c) return; if (c.k !== 'path') { for (const r of o.kids!) run(r, deep + 1); return; } const was = pen.clip; if (c.s.fill) paint({ ...c, s: { ...c.s, line: null } }); pen.cut(shape(c), 'evenodd', was); for (const r of rest) run(r, deep + 1); pen.clip = was; if (c.s.line !== null) paint({ ...c, s: { ...c.s, fill: null } }); }
    else if (o.k === 'blend') o.kids!.forEach((c, i, all) => { if (c.k !== 'steps') return run(c, deep + 1); const p = all[i - 1], q = all[i + 1], n = Math.min(1000, c.n!); if (p && q) for (let j = 1; j < n; j++) { const t = between(p, q, j / n); if (t) run(t, deep + 1); } });
    else if (o.k === 'along') { const t = o.kids!.find(k => k.k === 'words'), p = o.kids!.find(k => k.k === 'path'); if (t && p) follow(t, p, type(t.s)); if (p) paint(p); }
  };
  const follow = (t: Obj, o: Obj, y: ReturnType<typeof type>) => {
    const v = o.subs![0]?.p ?? [], p: number[] = v.slice(0, 2); for (let i = 2; i + 5 < v.length; i += 6) for (let j = 1; j <= 24; j++) { const u = j / 24, w = 1 - u, f = (k: number) => w * w * w * v[i - 2 + k] + 3 * w * w * u * v[i + k] + 3 * w * u * u * v[i + 2 + k] + u * u * u * v[i + 4 + k]; p.push(f(0), f(1)); }
    let i = 2, gone = 0, x = t.v!; const m = t.m ?? [1, 0, 0, 1, 0, 0] as M, k = Math.hypot(m[0], m[1]) || 1; if (o.subs![0]?.closed && p.length > 3) p.push(...p.slice(2));
    for (const c of t.t!) { const w = wide(c, y) * k, mid = x + w / 2; let l = 0; while (i < p.length && gone + (l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])) < mid) { gone += l; i += 2; } if (i >= p.length) return; const u = l ? (mid - gone) / l : 0, X = p[i - 2] + (p[i] - p[i - 2]) * u, Y = p[i - 1] + (p[i + 1] - p[i - 1]) * u, a = Math.atan2(p[i + 1] - p[i - 1], p[i] - p[i - 2]); pen.text(mul(up, mul(mul(move(X, Y), t.h === 2 ? [1, 0, 0, 1, 0, 0] : turn(a)), mul([m[0], m[1], m[2], m[3], 0, 0], [1, 0, 0, -1, -w / 2 / k, 0]))), c, y); x += w; }
  };
  for (const o of root) run(o); return pen.page(page ? [0, 0, page[0], H] : null, undefined, 1, '', true);
}

/** Collects a shape as plain points instead of markup. */
class Sketch extends Path {
  private o: Sub[] = []; private n: M; constructor(m: M) { super(m); this.n = m; }
  to(x: number, y: number) { super.to(x, y); this.o.push({ p: at(this.n, x, y), closed: false }); return this; }
  line(x: number, y: number) { super.line(x, y); const p = this.o[this.o.length - 1].p, z = p.length, q = at(this.n, x, y); p.push(p[z - 2], p[z - 1], ...q, ...q); return this; }
  curve(a: number, b: number, c: number, d: number, x: number, y: number) { super.curve(a, b, c, d, x, y); this.o[this.o.length - 1].p.push(...at(this.n, a, b), ...at(this.n, c, d), ...at(this.n, x, y)); return this; }
  close() { super.close(); this.o[this.o.length - 1].closed = true; return this; }
  subs() { return this.o; }
}
/** One step of a blend: points, colours and widths a part of the way. */
function between(a: Obj, b: Obj, t: number): Obj | null {
  const mid = (x = 0, y = x) => x + (y - x) * t, s: Look = { ...(t < .5 ? a.s : b.s), w: mid(a.s.w, b.s.w), line: a.s.line === null || b.s.line === null ? (t < .5 ? a : b).s.line : mix(a.s.line ?? '#000000', b.s.line ?? '#000000', t) }, F = a.s.fill, G = b.s.fill; if (F?.c && G?.c) s.fill = { c: mix(F.c, G.c, t) }; else if (F?.grad && F.grad === G?.grad) s.fill = { grad: F.grad, v: F.v!.map((v, i) => mid(v, G.v![i])), stops: F.stops!.map((v, i) => G.stops![i] ? [mid(v[0], G.stops![i][0]), mix(v[1], G.stops![i][1], t)] as Stop : v) };
  if (a.kids && b.kids) return { ...a, kids: a.kids.map((k, i) => b.kids![i] && between(k, b.kids![i], t)).filter(k => !!k) as Obj[] };
  if (a.subs && b.subs) return { k: 'path', s, subs: a.subs.slice(0, b.subs.length).map((u, i) => { const p = u.p, q = b.subs![i].p, n = Math.max(p.length, q.length), g = (v: number[], j: number) => j < v.length ? v[j] : v[v.length - 2 + (j & 1)]; return { closed: u.closed, p: Array.from({ length: n }, (_, j) => mid(g(p, j), g(q, j))) }; }) };
  return a.m && b.m && a.k === b.k ? { ...a, s, m: a.m.map((v, i) => mid(v, b.m![i])) as M } : null;
}
