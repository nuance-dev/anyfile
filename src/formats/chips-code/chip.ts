// The one model behind every chip layout: cells made of flat shapes on named layers, placed inside each other. Drawn from above, and as a stack where the process is known.
import { esc } from '../../core/bytes.ts';
import type { Mesh, Opened, Page } from '../../core/types.ts';

export type M6 = [number, number, number, number, number, number];
export interface Shape { l: string; p: number[] }
export interface Ref { to: string; m: M6; at?: number[] }   // at: offsets of the copies, x y x y
export interface Cell { name: string; shapes: Shape[]; refs: Ref[]; words: { t: string; x: number; y: number }[]; box?: [number, number, number, number] }
export interface Chip { cells: Map<string, Cell>; unit: number; names?: Map<string, string>; top?: string }   // unit: micrometres in one step

export const cell = (name: string): Cell => ({ name, shapes: [], refs: [], words: [] });
export const turn = (a: number, mag = 1, flip = false): M6 => { const q = a / 90, r = a * Math.PI / 180, c = (Number.isInteger(q) ? [1, 0, -1, 0][(q % 4 + 4) % 4] : Math.cos(r)) * mag, s = (Number.isInteger(q) ? [0, 1, 0, -1][(q % 4 + 4) % 4] : Math.sin(r)) * mag; return flip ? [c, s, s, -c, 0, 0] : [c, s, -s, c, 0, 0]; };
export const times = (a: M6, b: M6): M6 => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const rect = (x: number, y: number, X: number, Y: number) => [x, y, X, y, X, Y, x, Y];

/** A line with a width, as an outline. */
export function fat(p: number[], w: number, e0 = 0, e1 = e0, round = false): number[] {
  const q: [number, number][] = []; for (let i = 0; i + 1 < p.length; i += 2) if (!q.length || p[i] !== q[q.length - 1][0] || p[i + 1] !== q[q.length - 1][1]) q.push([p[i], p[i + 1]]);
  const h = w / 2, n = q.length; if (n < 2) { if (!n) return []; const [x, y] = q[0], e = round ? h : Math.max(e0, e1, 0); return rect(x - e, y - h, x + e, y + h); }
  const dir = (i: number) => { const x = q[i + 1][0] - q[i][0], y = q[i + 1][1] - q[i][1], d = Math.hypot(x, y); return [x / d, y / d]; }, L: number[] = [], R: number[] = [], a = dir(0), z = dir(n - 2);
  if (!round) { q[0] = [q[0][0] - a[0] * e0, q[0][1] - a[1] * e0]; q[n - 1] = [q[n - 1][0] + z[0] * e1, q[n - 1][1] + z[1] * e1]; }
  for (let i = 0; i < n; i++) { const u = i ? dir(i - 1) : a, v = i < n - 1 ? dir(i) : z, k = Math.max(.25, 1 + u[0] * v[0] + u[1] * v[1]), x = -(u[1] + v[1]) / k * h, y = (u[0] + v[0]) / k * h; L.push(q[i][0] + x, q[i][1] + y); R.push(q[i][1] - y, q[i][0] - x); }
  const cap = (c: [number, number], t: number) => { const o: number[] = []; for (let i = 1; i < 8; i++) o.push(c[0] + h * Math.cos(t - i * Math.PI / 8), c[1] + h * Math.sin(t - i * Math.PI / 8)); return o; };
  return [...L, ...round ? cap(q[n - 1], Math.atan2(z[1], z[0]) + Math.PI / 2) : [], ...R.reverse(), ...round ? cap(q[0], Math.atan2(a[1], a[0]) - Math.PI / 2) : []];
}
export const disc = (x: number, y: number, r: number) => Array.from({ length: 48 }, (_, i) => i & 1 ? y + r * Math.sin((i - 1) * Math.PI / 24) : x + r * Math.cos(i * Math.PI / 24));

/* What a layer is, told by its name; the numbers of the open SkyWater process are public. */
const SKY: Record<string, string> = { '64/20': 'nwell', '64/18': 'dnwell', '65/20': 'diff', '65/44': 'tap', '66/20': 'poly', '66/44': 'licon', '67/20': 'li1', '67/44': 'mcon', '68/20': 'met1', '68/44': 'via', '69/20': 'met2', '69/44': 'via2', '70/20': 'met3', '70/44': 'via3', '71/20': 'met4', '71/44': 'via4', '72/20': 'met5' };
const KINDS: [RegExp, string, number][] = [   // name, colour, place in the stack
  [/^(d(eep)?_?n_?well)/i, '#5a5f7a', 1], [/^(n_?well|cwn|nwc?)$/i, '#7d86a8', 2], [/^(p_?well|cwp)$/i, '#a58c6e', 2], [/res|cap2m|mimcap/i, '#d0c060', 9], [/^(li1?c?|locali|viali)$/i, '#5aa9e6', 7],
  [/^(licon\d*|.*(ndiff|pdiff|poly|ndif|pdif|diff)_?c(ont)?(act)?|cont(act)?|co|cc[acp]?|ca|cont\d*)$/i, '#f2f2f2', 6], [/^(poly(silicon)?|cpg?|cms|gate|gc)$/i, '#ff4d4d', 5], [/^(mcon)$/i, '#dfe7ff', 8],
  [/(ptransistor|pmos|pfet|phv?t)/i, '#ff9b54', 5], [/(ntransistor|nmos|nfet|nhv?t)/i, '#ff6a4d', 5], [/^(m.*)?p.*(diff|active)|^pdiff/i, '#e0b04a', 3], [/^(m.*)?n.*(diff|active)|^ndiff/i, '#4fbf67', 3], [/^(diff(usion)?|act(ive)?|od|caa|cd|cmd|tap)$/i, '#4fbf67', 3], [/substr|tap/i, '#8a9a5b', 3],
];
const METAL = ['#4c8dff', '#c06bff', '#33d6c5', '#ffb02e', '#ff5fa2', '#8fe05a', '#ff7a45', '#9aa7ff', '#ffe066', '#5ad1ff'], WHEEL = ['#4c8dff', '#ff5d5d', '#3fd07f', '#ffb02e', '#c06bff', '#33d6c5', '#ff7ab8', '#a5e04f', '#ff8a3d', '#8fa3ff', '#ffe066', '#5ad1ff', '#e08cff', '#b7c4d8'];
function look(name: string, i: number): { c: string; z: number; hole?: boolean } {
  let m = /^(?:m|met|metal|cm|m_?)_?(\d+)(?:contact|c)?$/i.exec(name) ?? (/^(cmf|metal)$/i.test(name) ? ['', '1'] : /^cms$/i.test(name) ? ['', '2'] : null); if (m) return { c: METAL[(+m[1] - 1 + 10) % 10], z: 10 + 2 * +m[1] };
  m = /^(?:v|via|cv|m\d+m)_?(\d*)(?:contact|c)?$/i.exec(name); if (m) return { c: '#f4f6ff', z: 11 + 2 * +(m[1] || 1), hole: true };
  for (const [r, c, z] of KINDS) if (r.test(name)) return { c, z, hole: c === '#f2f2f2' || c === '#dfe7ff' };
  return { c: WHEEL[i % WHEEL.length], z: 40 + i / 1000 };
}
/** Heights in micrometres of the SkyWater 130 stack: bottom, thickness. */
const STACK: Record<string, [number, number]> = { nwell: [-.6, .6], diff: [-.12, .12], tap: [-.12, .12], poly: [.3262, .18], licon: [.12, .8161], li1: [.9361, .1], mcon: [1.0361, .34], met1: [1.3761, .36], via: [1.7361, .27], met2: [2.0061, .36], via2: [2.3661, .42], met3: [2.7861, .845], via3: [3.6311, .39], met4: [4.0211, .845], via4: [4.8661, .505], met5: [5.3711, 1.26] };

const area = (p: number[]) => { let a = 0; const n = p.length; for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return a; };
type Box = [number, number, number, number];
const grow = (b: Box, x: number, y: number) => { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; };

export async function draw(chip: Chip, facts: Opened['facts'] = {}): Promise<Opened> {
  const { cells, unit } = chip, used = new Set<string>(); for (const c of cells.values()) for (const r of c.refs) if (r.to !== c.name) used.add(r.to);
  const size = new Map<string, number>(), box = new Map<string, Box | null>();
  const count = (n: string, deep = 0): number => { const k = size.get(n); if (k !== undefined) return k; const c = cells.get(n); if (!c || deep > 60) return 0; size.set(n, 0); const s = c.shapes.length + c.refs.reduce((a, r) => a + count(r.to, deep + 1) * (r.at ? r.at.length / 2 : 1), 0); size.set(n, s); return s; };
  const bound = (n: string, deep = 0): Box | null => {
    const k = box.get(n); if (k !== undefined) return k; const c = cells.get(n); if (!c || deep > 60) return null; box.set(n, null); const b: Box = c.box ? [...c.box] : [Infinity, Infinity, -Infinity, -Infinity]; for (const s of c.shapes) for (let i = 0; i + 1 < s.p.length; i += 2) grow(b, s.p[i], s.p[i + 1]);
    for (const r of c.refs) { const q = bound(r.to, deep + 1); if (!q) continue; const o = r.at ?? [0, 0]; let ox = Infinity, oX = -Infinity, oy = Infinity, oY = -Infinity; for (let i = 0; i < o.length; i += 2) { ox = Math.min(ox, o[i]); oX = Math.max(oX, o[i]); oy = Math.min(oy, o[i + 1]); oY = Math.max(oY, o[i + 1]); } for (const x of [q[0], q[2]]) for (const y of [q[1], q[3]]) { const X = r.m[0] * x + r.m[2] * y + r.m[4], Y = r.m[1] * x + r.m[3] * y + r.m[5]; grow(b, X + ox, Y + oy); grow(b, X + oX, Y + oY); } }
    const out = b[2] >= b[0] && b.every(Number.isFinite) ? b : null; box.set(n, out); return out;
  };
  let tops = [...cells.keys()].filter(n => !used.has(n) && bound(n)); if (!tops.length) tops = [...cells.keys()].filter(n => bound(n)); if (chip.top && tops.includes(chip.top)) tops = [chip.top]; if (!tops.length) throw new Error('There is nothing drawn in this layout.');
  const all = tops.length; tops.sort((a, b) => count(b) - count(a)); tops = tops.slice(0, 200);
  const sky = ['67/20', '68/20'].some(k => [...cells.values()].some(c => c.shapes.some(s => s.l === k))) && [...cells.values()].some(c => c.shapes.some(s => s.l === '235/4' || s.l === '81/4' || s.l === '66/44')), called = (l: string) => (sky ? SKY[l] : undefined) ?? chip.names?.get(l) ?? l;
  const keys = new Set<string>(); for (const c of cells.values()) for (const s of c.shapes) keys.add(s.l);
  const num = (s: string) => s.split('/').map(Number), order = [...keys].sort((a, b) => { const x = num(a), y = num(b); return x[0] - y[0] || (x[1] ?? 0) - (y[1] ?? 0) || (a < b ? -1 : 1); }), looks = new Map(order.map((k, i) => { const n = called(k), l = look(n, i); return [k, sky && n === k ? { c: '#8b93a7', z: -1, thin: true } : /^(comment|checkpaint|error|outline|prb.*|bound.*|areaid.*)$/i.test(n) ? { c: '#8b93a7', z: -1, thin: true } : l] as [string, { c: string; z: number; hole?: boolean; thin?: boolean }]; }));
  order.sort((a, b) => looks.get(a)!.z - looks.get(b)!.z);

  let left = false; const BUDGET = 260000 / Math.min(tops.length, 8);
  /** Every shape of a cell where it ends up, leaving out what is too small to see when there are too many. */
  const walk = (n: string, put: (l: string, p: number[], m: M6, x: number, y: number) => void, say?: (t: string, x: number, y: number) => void) => {
    const b = bound(n)!, ext = Math.max(b[2] - b[0], b[3] - b[1]); let min = 0, total = count(n), budget = BUDGET * 2; if (total > BUDGET) min = ext / (total > BUDGET * 20 ? 700 : 2000);
    const go = (c: Cell, m: M6, ox: number, oy: number, deep: number) => {
      const k = Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]));
      for (const s of c.shapes) { if (min) { let a = Infinity, A = -Infinity, e = Infinity, E = -Infinity; const p = s.p; for (let i = 0; i < p.length; i += 2) { if (p[i] < a) a = p[i]; if (p[i] > A) A = p[i]; if (p[i + 1] < e) e = p[i + 1]; if (p[i + 1] > E) E = p[i + 1]; } if (Math.max(A - a, E - e) * k < min) { left = true; continue; } } if (budget-- < 0) { left = true; return; } put(s.l, s.p, m, ox, oy); }
      if (deep < 2) for (const w of c.words) say?.(w.t, m[0] * w.x + m[2] * w.y + m[4] + ox, m[1] * w.x + m[3] * w.y + m[5] + oy);
      if (deep > 60) return;
      for (const r of c.refs) { const t = cells.get(r.to), q = bound(r.to); if (!t || !q) continue; if (min && Math.max(q[2] - q[0], q[3] - q[1]) * k < min) { left = true; continue; } const f = times(m, r.m), o = r.at ?? [0, 0]; for (let i = 0; i < o.length; i += 2) { if (budget < 0) return; go(t, f, ox + m[0] * o[i] + m[2] * o[i + 1], oy + m[1] * o[i] + m[3] * o[i + 1], deep + 1); } }
    };
    go(cells.get(n)!, [1, 0, 0, 1, 0, 0], 0, 0, 0);
  };
  const boards: (Page & { x: number; y: number })[] = [];
  for (const n of tops) {
    const b = bound(n)!, W = b[2] - b[0] || 1, H = b[3] - b[1] || 1, f = 1600 / Math.max(W, H), pad = 30, by = new Map<string, string[]>(), words: string[] = [], said: [number, number, string][] = []; let shapes = 0; const r = (v: number) => Math.round(v * 100) / 100;
    walk(n, (l, p, m, ox, oy) => { let d = '', px = 0, py = 0; const flip = area(p) * (m[0] * m[3] - m[1] * m[2]) < 0, N = p.length >> 1; for (let i = 0; i < N; i++) { const j = 2 * (flip ? N - 1 - i : i), x = r((m[0] * p[j] + m[2] * p[j + 1] + m[4] + ox - b[0]) * f), y = r((b[3] - (m[1] * p[j] + m[3] * p[j + 1] + m[5] + oy)) * f); if (!i) d = `M${x} ${y}`; else if (y === py) d += `H${x}`; else if (x === px) d += `V${y}`; else d += `L${x} ${y}`; px = x; py = y; } shapes++; let a = by.get(l); if (!a) by.set(l, a = []); a.push(d + 'Z'); },
      (t, x, y) => { if (said.length < 6000) said.push([(x - b[0]) * f, (b[3] - y) * f, t.slice(0, 40)]); });
    const fs = Math.max(9, Math.min(17, 1600 / Math.sqrt(said.length * 14 + 1))), taken: number[][] = []; for (const [x, y, t] of said) { if (words.length >= 400) break; const w = t.length * fs * .31, q = [x - w, y - fs * .6, x + w, y + fs * .6]; if (taken.some(o => q[0] < o[2] && q[2] > o[0] && q[1] < o[3] && q[3] > o[1])) continue; taken.push(q); words.push(`<text x="${r(x)}" y="${r(y)}">${esc(t)}</text>`); }
    const line = shapes < 30000;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${r(W * f + 2 * pad)} ${r(H * f + 2 * pad)}">${order.filter(k => by.has(k)).map(k => { const s = looks.get(k)!; return `<path d="${by.get(k)!.join('')}" fill="${s.c}" fill-opacity="${s.thin ? .03 : s.hole ? .85 : s.z < 3 && s.z > 0 ? .13 : .4}"${line ? ` stroke="${s.c}" stroke-opacity="${s.thin ? .35 : .95}" stroke-width="${s.hole ? .5 : 1}" vector-effect="non-scaling-stroke"` : ''}/>`; }).join('')}${words.length ? `<g font-family="Helvetica,Arial,sans-serif" font-size="${fs}" fill="#fff" text-anchor="middle" dominant-baseline="central" style="paint-order:stroke" stroke="#0b0d12" stroke-width="${fs / 5}">${words.join('')}</g>` : ''}</svg>`;
    boards.push({ x: 0, y: 0, w: W * f + 2 * pad, h: H * f + 2 * pad, name: tops.length > 1 ? n : undefined, svg });
  }
  if (boards.length > 1) { let x = 0, y = 0, row = 0; const wide = Math.ceil(Math.sqrt(boards.reduce((a, b) => a + (b.w + 160) * (b.h + 160), 0) * 1.5)); for (const b of boards) { if (x && x + b.w > wide) { x = 0; y += row + 160; row = 0; } b.x = x; b.y = y; x += b.w + 120; row = Math.max(row, b.h); } }

  const also: Opened['also'] = [], main = tops[0];
  if (count(main) < 60000 && [...keys].filter(k => STACK[called(k).replace(/^ndiff.*|^pdiff.*/, 'diff').replace(/^locali$/, 'li1').replace(/^metal/, 'met')]).length > 3) {
    const { ShapeUtils, Vector2 } = await import('three'), b = bound(main)!, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, sets = new Map<string, { v: number[]; i: number[] }>(); let points = 0;
    walk(main, (l, p, m, ox, oy) => {
      const nm = called(l).replace(/^ndiff.*|^pdiff.*/, 'diff').replace(/^locali$/, 'li1').replace(/^metal/, 'met'), z = STACK[nm]; if (!z || nm === 'nwell' || points > 1.5e6) return; let s = sets.get(l); if (!s) sets.set(l, s = { v: [], i: [] });
      let q: { x: number; y: number }[] = []; for (let i = 0; i < p.length; i += 2) q.push(new Vector2((m[0] * p[i] + m[2] * p[i + 1] + m[4] + ox - cx) * unit, (m[1] * p[i] + m[3] * p[i + 1] + m[5] + oy - cy) * unit)); if (q.length > 1 && q[0].x === q[q.length - 1].x && q[0].y === q[q.length - 1].y) q.pop(); if (q.length < 3) return; if (ShapeUtils.isClockWise(q as InstanceType<typeof Vector2>[])) q = q.reverse();
      const at = s.v.length / 3, n = q.length, lo = z[0], hi = z[0] + z[1]; for (const t of [hi, lo]) for (const o of q) s.v.push(o.x, o.y, t); points += n * 6;
      for (const [a, b2, c] of ShapeUtils.triangulateShape(q as InstanceType<typeof Vector2>[], [])) s.i.push(at + a, at + b2, at + c, at + n + c, at + n + b2, at + n + a);
      for (let i = 0; i < n; i++) { const j = (i + 1) % n, k = s.v.length / 3; s.v.push(q[i].x, q[i].y, lo, q[j].x, q[j].y, lo, q[j].x, q[j].y, hi, q[i].x, q[i].y, hi); s.i.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    });
    const meshes: Mesh[] = [...sets].map(([l, s]) => { const c = looks.get(l)!.c; return { name: called(l), positions: new Float32Array(s.v), indices: new Uint32Array(s.i), color: [1, 3, 5].map(i => (parseInt(c.slice(i, i + 2), 16) / 255) ** 1.15) as [number, number, number], metal: .1, rough: .5 }; }).filter(m => m.positions.length);
    if (meshes.length > 2) also.push({ name: 'In depth', view: { kind: 'mesh', meshes, up: 'z' } });
  }
  const b = bound(main)!, um = (v: number) => { const x = v * unit; return x >= 1000 ? `${+(x / 1000).toPrecision(4)} mm` : `${+x.toPrecision(4)} µm`; };
  return { view: { kind: 'boards', boards, background: '#0b0d12' }, also: also.length ? also : undefined, facts: { ...tops.length === 1 ? { Size: `${um(b[2] - b[0])} × ${um(b[3] - b[1])}` } : {}, Cells: cells.size > 1 ? cells.size : undefined, Layers: keys.size, ...left ? { Detail: 'The smallest shapes are left out' } : {}, ...all > tops.length ? { Shown: `${tops.length} of ${all} drawings` } : {}, ...facts } };
}
