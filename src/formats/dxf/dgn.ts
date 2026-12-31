// MicroStation design files up to version 7: a run of small records, coordinates as whole numbers with the high half first, and real numbers as a VAX wrote them.
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { arc, canvas, dash, DARK, type Drawn, mul, move, type M, mapped, type Path, poly, rgb, Sheet, turn } from './draw.ts';
import { width, write } from './letters.ts';
import { curve, nurbs, through } from './spline.ts';

const FIRST = 'ffffff 0000ff 00ff00 ff0000 ffff00 ff00ff ff7f00 00ffff 404040 c0c0c0 fe0060 a0e000 00fea0 8000a0 b0b0b0 00f0f0'.split(' ').map(s => '#' + s), HUES = [[1, 1, 1], [0, 0, 1], [0, 1, 0], [1, 0, 0], [1, 1, 0], [1, 0, 1], [1, .51, 0], [0, 1, 1]];
const colour = (i: number) => { if (i < 16) return FIRST[i]; const l = 240 - 15 * ((i - 16) >> 4), h = HUES[i & 7]; return rgb(h[0] * l, h[1] * l, h[2] * l); };
// Dashes of the seven built-in line styles.
const STYLES = [[], [0, -5], [10, -7], [22, -9], [22, -7, 0, -7], [5, -5], [22, -6, 0, -6, 0, -6], [22, -6, 8, -6]];
const name50 = (n: number) => [Math.floor(n / 1600) % 40, Math.floor(n / 40) % 40, n % 40].map(c => ' ABCDEFGHIJKLMNOPQRSTUVWXYZ$._0123456789'[c] ?? ' ').join('');

interface Cell { name: string; sheet: Sheet; box: [number, number, number, number] | null }
export function dgn(b: Bytes): Opened {
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('This design file is from MicroStation V8 or later, which cannot be opened yet.');
  const v = new DataView(b.buffer, b.byteOffset, b.length), u16 = (p: number) => v.getUint16(p, true), i32 = (p: number) => v.getInt16(p, true) * 65536 + v.getUint16(p + 2, true), turnOf = (p: number) => i32(p) / 360000 * Math.PI / 180;
  const real = (p: number) => { const e = (b[p + 1] & 127) << 1 | b[p] >> 7; if (!e) return 0; const m = 1 + (b[p] & 127) / 128 + u16(p + 2) / 2 ** 23 + u16(p + 4) / 2 ** 39 + u16(p + 6) / 2 ** 55; return (b[p + 1] & 128 ? -m : m) * 2 ** (e - 129); };
  const first = b[1] & 127; if (!(first === 9 || first === 5 || first === 1 || first === 8)) throw new Error('not a design file');
  let deep = false, master = '', sub = '', per = 0, uor = 0, count = 0, lost = 0, library = false; const table: string[] = [], cells: Cell[] = [], levels = new Set<number>(); let cell: Cell = { name: '', sheet: new Sheet(), box: null }; cells.push(cell);
  // The size of the whole drawing decides how long a dash is, as on a screen.
  let lx = Infinity, ly = Infinity, hx = -Infinity, hy = -Infinity, unit = 0;
  const walk = (on: (p: number, type: number, end: number) => void) => { for (let p = 0; p + 4 <= b.length;) { if (b[p] === 0xff && b[p + 1] === 0xff) break; const n = u16(p + 2) * 2 + 4; if (n < 4 || p + n > b.length) { if (p + n > b.length) lost++; break; } const t = b[p + 1]; if (!(t & 128)) try { on(p, t & 127, p + n); } catch (e) { if (!(e instanceof RangeError)) throw e; lost++; } p += n; } };
  walk((p, t, end) => {
    if (t === 9 && end - p > 1264) { deep = !!(b[p + 1214] & 64); uor = i32(p + 1116); per = i32(p + 1112); const s = (q: number) => String.fromCharCode(b[q], b[q + 1]).replace(/[^\x21-\x7e]/g, ''); master = s(p + 1120); sub = s(p + 1122); }
    else if (t === 5 && (b[p] & 63) === 1 && end - p >= 806) { const c = (q: number) => rgb(b[q], b[q + 1], b[q + 2]); for (let i = 0; i < 255; i++) table[i] = c(p + 41 + 3 * i); table[255] = c(p + 38); }
    else if (t === 1) library = true;
    else if ([3, 4, 6, 11, 15, 16, 17].includes(t) && end - p > 28) { const low = (q: number) => ((u16(q) ^ 0x8000) << 16 >> 16) * 65536 + u16(q + 2); const x = low(p + 4), y = low(p + 8), X = low(p + 16), Y = low(p + 20); if (X >= x && Y >= y) { lx = Math.min(lx, x); ly = Math.min(ly, y); hx = Math.max(hx, X); hy = Math.max(hy, Y); } }
  });
  unit = Math.max(hx - lx, hy - ly) / 1100 || 1;
  let group: { left: number; path: Path; fill: string | null } | null = null, hidden = false, spline: { order: number; closed: boolean; poles: number[][]; n: number; knots: number[]; k: number; weights: number[]; rational: boolean; pen: (p: Path) => void } | null = null;
  const bend = () => { const s = spline; spline = null; if (!s || s.poles.length < 2) return; const d = s.order - 1; let pts = s.poles, w = s.weights; const inner = s.knots; let K: number[];
    if (s.closed) { pts = [...pts, ...pts.slice(0, d)]; w = w.length ? [...w, ...w.slice(0, d)] : w; K = Array.from({ length: pts.length + s.order }, (_, i) => i); }
    else { const m = pts.length - s.order; K = [...Array(s.order).fill(0), ...(inner.length === m ? inner : Array.from({ length: Math.max(0, m) }, (_, i) => (i + 1) / (m + 1))), ...Array(s.order).fill(1)]; }
    s.pen(curve(nurbs(d, K, pts, w.length === pts.length ? w : undefined), q => [q[0], q[1]])); };
  walk((p, t, end) => {
    const part = !!(b[p] & 128); if (!part) { hidden = false; if (group) group = null; } if (hidden) return; if (spline && t !== 21 && t !== 26 && t !== 28) bend();
    if (t === 1) { cell = { name: (name50(u16(p + 32)) + name50(u16(p + 34))).trim(), sheet: new Sheet(), box: null }; cells.push(cell); if (cells.length > 5000) throw new Error('This library is too big to show.'); return; }
    if (t < 2 || t === 5 || (t > 7 && t < 11) || end - p < 38) return; const on = cell.sheet; levels.add(b[p] & 63);
    let ink = table[b[p + 35]] ?? colour(b[p + 35]); const style = b[p + 34] & 7, heavy = b[p + 34] >> 3; let fill: string | null = null; if (table.length && ink === table[255]) ink = '#ffffff';
    if (u16(p + 32) & 0x800) for (let q = p + 32 + u16(p + 30) * 2, i = 0; q + 4 <= end && i < 50; i++) { const dmrs = b[q] === 0 && (b[q + 1] === 0 || b[q + 1] === 128), n = dmrs ? 8 : b[q] * 2 + 2; if (!dmrs && u16(q + 2) === 0x41 && q + 9 <= end) { fill = table[b[q + 8]] ?? colour(b[q + 8]); break; } q += n; }
    const pen = (path: Path) => { on.line(style ? dash(path, STYLES[style].map(x => x * unit)) : path, ink, heavy ? -Math.min(8, 1 + heavy * .75) : 0); }, shape = (path: Path, closed: boolean) => { if (group && part) for (let i = 0; i < path.length; i++) group.path.push(path[i]); if (fill && closed) on.fill(path, fill); pen(path); if (group && part && --group.left <= 0) { if (group.fill) on.fill(joined(group.path), group.fill); group = null; } };
    const P = deep ? 12 : 8, points = (q: number, n: number) => { const l: number[][] = []; n = Math.min(n, Math.floor((end - q) / P)); for (let i = 0; i < n; i++) l.push([i32(q + i * P), i32(q + i * P + 4)]); return l; }, spin = (q: number): M => { const [w, x, y, z] = [0, 4, 8, 12].map(k => i32(q + k) / 2 ** 31), m: M = [w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * y + w * z), w * w - x * x + y * y - z * z, 0, 0]; return m; };
    count++;
    if (t === 3) shape(poly(points(p + 36, 2).flat()), false);
    else if (t === 4) shape(poly(points(p + 38, u16(p + 36)).flat()), false);
    else if (t === 6) shape([...poly(points(p + 38, u16(p + 36)).flat()), 3], true);
    else if (t === 11) { const l = points(p + 38, u16(p + 36)), m = l.length > 5 ? l.slice(2, -2) : l; shape(through(m, q => [q[0], q[1]]), false); }
    else if (t === 13 || t === 21) { const l = points(p + 38, u16(p + 36)); if (spline) spline.poles.push(...l); else pen(poly(l.flat())); }
    else if (t === 27) { spline = { order: (b[p + 40] & 15) + 2, closed: !!(b[p + 40] & 128), rational: !!(b[p + 40] & 64), poles: [], n: u16(p + 42), knots: [], k: u16(p + 44), weights: [], pen: q => shape(q, false) }; }
    else if ((t === 26 || t === 28) && spline) for (let q = p + 36; q + 4 <= end; q += 4) (t === 26 ? spline.knots : spline.weights).push(i32(q) / (2 ** 31 - 1));
    else if (t === 15 || t === 16) {
      const o = p + (t === 16 ? 44 : 36), a = real(o), c = real(o + 8), from = t === 16 ? turnOf(p + 36) : 0, back = t === 16 && b[p + 41] & 128, raw = t === 16 ? (back ? (v.getInt16(p + 40, true) & 0x7fff) * 65536 + u16(p + 42) : i32(p + 40)) : 0, sweep = t === 16 && raw ? raw / 360000 * Math.PI / 180 * (back ? -1 : 1) : 2 * Math.PI, q = deep ? o + 32 : o + 20;
      const m = mul(move(real(q), real(q + 8)), deep ? spin(o + 16) : turn(turnOf(o + 16))), path = mapped(arc(0, 0, a, c, 0, from, sweep), m); if (t === 15) path.push(3); shape(path, t === 15);
    } else if (t === 17) {
      const n = b[p + (deep ? 74 : 58)], q = p + (deep ? 76 : 60), two = b[q] === 0xff && b[q + 1] === 0xfd, raw = b.subarray(q, Math.min(end, q + n)), s = two ? String.fromCharCode(...Array.from({ length: (raw.length >> 1) - 1 }, (_, i) => u16(q + 2 + 2 * i))) : new TextDecoder('windows-1252').decode(raw).replace(/\0.*$/s, '');
      const w = i32(p + 38) * 6 / 1000, h = i32(p + 42) * 6 / 1000, o = deep ? p + 62 : p + 50, f = { font: null }; if (!s.trim() || !h || !w) return; const m = mul(move(i32(o), i32(o + 4)), deep ? spin(p + 46) : turn(turnOf(p + 46))), full = width(s, f), k = full ? w * [...s].length * .97 / full : w;
      write(on, s, mul(m, [Math.min(k, w * 1.6), 0, 0, h, 0, 0]), f, ink, heavy ? -Math.min(4, 1 + heavy * .4) : 0);
    } else if (t === 14) { if (!group) group = { left: u16(p + 38), path: [], fill }; }
    else if (t === 23 && deep) { const x1 = real(p + 54), y1 = real(p + 62), r1 = real(p + 78), x2 = real(p + 86), y2 = real(p + 94), r2 = real(p + 110), m = spin(p + 38); for (const [x, y, r] of [[x1, y1, r1], [x2, y2, r2]]) if (r) pen([...mapped(arc(0, 0, r, r, 0, 0, 2 * Math.PI), mul(move(x, y), m)), 3]); const l = Math.hypot(x2 - x1, y2 - y1); if (l > 0) { const nx = -(y2 - y1) / l, ny = (x2 - x1) / l; for (const s of [1, -1]) pen([0, x1 + s * nx * r1, y1 + s * ny * r1, 1, x2 + s * nx * r2, y2 + s * ny * r2]); } }
    else if (t === 34) { hidden = true; count--; } else if ([2, 7, 12, 18, 19].includes(t)) count--; else if (t === 33 || t === 35 || t === 24) { lost++; count--; } else count--;
  });
  if (spline) bend(); const full = cells.filter(c => !c.sheet.empty); if (!full.length) throw new Error('This drawing is empty.');
  const facts = { Units: master && per > 1 && sub ? `${master}, ${per} ${sub} each` : master, Size: !library && per && uor && hx > lx ? `${+((hx - lx) / per / uor).toPrecision(4)} × ${+((hy - ly) / per / uor).toPrecision(4)} ${master}` : undefined, Elements: count, Levels: levels.size > 1 ? levels.size : undefined, Cells: library ? full.length : undefined, Seen: deep ? 'from above' : undefined, 'Not shown': lost || undefined };
  if (library) return { view: grid(full.map(c => c.sheet.page({ name: c.name, margin: .1 }))), facts };
  return { view: canvas([full[0].sheet.page()]), facts };
}
/** The parts of an outline follow each other: only the first one starts it. */
function joined(p: Path): Path { const out: Path = []; for (let i = 0, x = NaN, y = NaN; i < p.length;) { const o = p[i], n = o === 3 ? 1 : o === 2 ? 7 : 3, near = o === 0 && Math.hypot(p[i + 1] - x, p[i + 2] - y) < 2; if (o !== 3 && !near) for (let k = 0; k < n; k++) out.push(p[i + k]); if (n > 1) { x = p[i + n - 2]; y = p[i + n - 1]; } i += n; } out.push(3); return out; }
/** Many small pictures on one canvas, in rows. */
export function grid(pages: Drawn[]) {
  const S = 400, across = Math.max(1, Math.ceil(Math.sqrt(pages.length * 1.5))), boards: (Page & { x: number; y: number })[] = pages.map((p, i) => { const k = S / Math.max(p.w, p.h), w = p.w * k, h = p.h * k; return { ...p, w, h, x: (i % across) * (S + 80) + (S - w) / 2, y: Math.floor(i / across) * (S + 100) + (S - h) / 2 }; });
  return { kind: 'boards' as const, background: DARK, boards };
}
