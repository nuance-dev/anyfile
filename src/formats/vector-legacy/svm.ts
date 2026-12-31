// StarView metafile: the picture format inside StarOffice and OpenOffice. Every record says how long it is, so what is not known is stepped over.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
import { dib } from './dib.ts';
import { at, hex, type M, mix, move, mul, Path, Pen, type Pix, size, type Stop, type Style, turn, type Type } from './pen.ts';
import { flow, write } from './words.ts';

/** Points for each unit: hundredths of a millimetre and up, inches, points, twips, pixels. */
const UNIT = [.0283465, .283465, 2.83465, 28.3465, .072, .72, 7.2, 72, 1, .05, .75];
interface State { m: M; line: string | null; fill: string | null; text: string; font: Type; tilt: number; align: number; clip: string }
interface Grad { style: number; a: string; b: string; angle: number; edge: number; x: number; y: number }

export async function svm(b: Bytes): Promise<Page> { const pen = new Pen(), box = play(pen, b, [1, 0, 0, 1, 0, 0], 0); return pen.page(box); }

function play(pen: Pen, b: Bytes, base: M, deep: number, fit?: [number, number, number, number]): [number, number, number, number] | null {
  if (String.fromCharCode(...b.subarray(0, 6)) !== 'VCLMTF') throw new Error('not a StarView metafile'); const r = new Reader(b, true, 6);
  const compat = (q: Reader) => { const v = q.u16(), n = q.u32(); return { v, end: q.pos + n }; }, map = (q: Reader): M => { const c = compat(q), u = UNIT[q.u16()] ?? .0283465, x = q.i32(), y = q.i32(), f = [q.i32(), q.i32(), q.i32(), q.i32()], sx = u * (f[0] / f[1] || 1), sy = u * (f[2] / f[3] || 1); q.seek(c.end); return [sx, 0, 0, sy, x * sx, y * sy]; };
  const head = compat(r); r.u32(); const m0 = map(r), W = r.i32(), H = r.i32(), count = r.u32(); r.seek(head.end); if (fit) base = mul(base, [fit[2] / (W || 1), 0, 0, fit[3] / (H || 1), fit[0], fit[1]]); const home = fit ? base : mul(base, m0);
  let s: State = { m: home, line: '#000000', fill: '#ffffff', text: '#000000', font: { size: 12 }, tilt: 0, align: 0, clip: pen.clip }, skip = false; const stack: State[] = [];
  const colour = (q: Reader) => { const v = q.u32(); return hex(v >> 16 & 255, v >> 8 & 255, v & 255); }, named = (q: Reader) => { const id = q.u16(); if (id & 0x8000) { const c = [0, 0, 0].map(() => q.u16() >> 8); return hex(c[0], c[1], c[2]); } return ['#000000', '#000080', '#008000', '#008080', '#800000', '#800080', '#808000', '#808080', '#c0c0c0', '#0000ff', '#00ff00', '#00ffff', '#ff0000', '#ff00ff', '#ffff00', '#ffffff'][id & 15]; };
  type Poly = { p: number[]; f?: number[] }; const plain = (q: Reader): Poly => { const n = q.u16(), p: number[] = []; for (let i = 0; i < n; i++) p.push(q.i32(), q.i32()); return { p }; }, rich = (q: Reader): Poly => { const c = compat(q), o = plain(q); if (q.u8()) o.f = Array.from(q.bytes(o.p.length / 2)); q.seek(c.end); return o; };
  const many = (q: Reader, end: number, v: number) => { const n = q.u16(), o: Poly[] = []; for (let i = 0; i < n; i++) o.push(plain(q)); if (v > 1 && q.pos + 2 <= end) { let k = q.u16(); while (k-- > 0 && q.pos + 2 <= end) { const i = q.u16(); o[i] = rich(q); } } return o; };
  const P = () => new Path(s.m), lay = (p: Path, o: Poly, closed: boolean) => { const v = o.p, n = v.length / 2; if (!n) return p; p.to(v[0], v[1]); for (let i = 1; i < n; i++) if (o.f?.[i] === 2 && i + 2 < n) { p.curve(v[i * 2], v[i * 2 + 1], v[i * 2 + 2], v[i * 2 + 3], v[i * 2 + 4], v[i * 2 + 5]); i += 2; } else if (o.f?.[i] === 2 && i + 2 === n && closed) { p.curve(v[i * 2], v[i * 2 + 1], v[i * 2 + 2], v[i * 2 + 3], v[0], v[1]); i += 2; } else p.line(v[i * 2], v[i * 2 + 1]); return closed ? p.close() : p; }, all = (o: Poly[]) => { const p = P(); for (const k of o) if (k) lay(p, k, true); return p; };
  const style = (): Style => ({ fill: s.fill, stroke: s.line, w: 0, rule: 'evenodd' }), draw = (p: Path, st = style()) => { pen.clip = s.clip; pen.draw(p, st); }, rect = (q: Reader) => [q.i32(), q.i32(), q.i32(), q.i32()], box = (p: Path, [x, y, X, Y]: number[], a = 0, c = 0) => X === -32767 || Y === -32767 ? p : p.rect(x, y, X - x, Y - y, a, c);
  const info = (q: Reader, end: number): Style => { const st: Style = { fill: null, stroke: s.line, w: 0 }; if (q.pos + 8 > end) return st; const c = compat(q), kind = q.u16(), w = q.i32() * size(s.m); st.w = w; if (kind === 0) st.stroke = null; if (kind === 2 && c.v > 1) { const dn = q.u16(), dl = q.i32(), pn = q.u16(), pl = q.i32(), gap = q.i32(), k = size(s.m); st.dash = []; for (let i = 0; i < Math.min(dn, 9); i++) st.dash.push(dl * k, gap * k); for (let i = 0; i < Math.min(pn, 9); i++) st.dash.push(pl * k, gap * k); if (c.v > 2) st.join = ({ 1: 'bevel', 4: 'round' } as const)[q.u16() as 1] ?? 'miter'; if (c.v > 3) st.cap = ({ 1: 'round', 2: 'square' } as const)[q.u16() as 1] ?? 'butt'; } q.seek(c.end); return st; };
  const bytesText = (q: Reader) => { const n = q.u16(); return new TextDecoder('windows-1252').decode(q.bytes(n)); }, wideText = (q: Reader) => { const n = q.u16(); return new TextDecoder('utf-16le').decode(q.bytes(n * 2)); };
  const say = (x: number, y: number, t: string, xs?: number[], length?: number) => { pen.clip = s.clip; const z = s.font.size, m = mul(mul(s.m, move(x, y)), turn(-s.tilt * Math.PI / 1800)); pen.text(mul(m, move(0, s.align === 0 ? z * .84 : s.align === 2 ? -z * .2 : 0)), t, { ...s.font, fill: s.text, xs, length }); };
  const gradient = (q: Reader): Grad => { const c = compat(q), style = q.u16(), a = named(q), e = named(q), angle = q.u16(), edge = q.u16(), x = q.u16(), y = q.u16(), i = q.u16(), j = q.u16(); q.seek(c.end); return { style, a: mix('#000000', a, Math.min(100, i) / 100), b: mix('#000000', e, Math.min(100, j) / 100), angle, edge: Math.min(1, edge / 100), x: x / 100, y: y / 100 }; };
  const blend = (p: Path, g: Grad) => {
    if (p.empty) return; pen.clip = s.clip; const w = p.x1 - p.x0, h = p.y1 - p.y0, cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2, a = g.angle * Math.PI / 1800, R = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2, dx = Math.sin(a) * R, dy = Math.cos(a) * R; let fill: string;
    if (g.style < 2) { const st: Stop[] = g.style ? [[g.edge / 2, g.a], [.5, g.b], [1 - g.edge / 2, g.a]] : [[g.edge, g.a], [1, g.b]]; fill = pen.linear(cx - dx, cy - dy, cx + dx, cy + dy, st); }
    else if (g.style < 4) { const x = p.x0 + w * g.x, y = p.y0 + h * g.y, k = g.style === 2 ? Math.hypot(w, h) / 2 : w * Math.SQRT1_2; fill = pen.radial(0, 0, k, [[0, g.b], [1 - g.edge, g.a]], mul(mul(move(x, y), turn(-a)), g.style === 2 ? [1, 0, 0, 1, 0, 0] : [1, 0, 0, h / (w || 1), 0, 0])); }
    else { const x = p.x0 + w * g.x, y = p.y0 + h * g.y, A = [g.a, g.b].map(c => { const n = parseInt(c.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }), C = Math.cos(a), S = Math.sin(a), rw = (Math.abs(w * C) + Math.abs(h * S)) / 2, rh = (Math.abs(w * S) + Math.abs(h * C)) / 2, q = g.style === 4 ? Math.max(rw, rh) : 0; pen.raster(p, { rule: 'evenodd' }, (X, Y) => { const u = (X - x) * C - (Y - y) * S, v = (X - x) * S + (Y - y) * C, t = Math.min(1, Math.max(0, (1 - Math.max(Math.abs(u) / (q || rw), Math.abs(v) / (q || rh))) / (1 - g.edge || 1))); return [0, 1, 2].map(i => A[0][i] + (A[1][i] - A[0][i]) * t); }, 220); return; }
    pen.draw(p, { fill, rule: 'evenodd' });
  };
  const region = (q: Reader): Path | null => { const c = compat(q); q.u16(); const kind = q.u16(), p = P(); if (kind === 0) { q.seek(c.end); return null; } if (kind > 1) { let t = 0, e = 0; while (q.pos + 2 <= c.end) { const k = q.u16(); if (k === 0) { t = q.i32(); e = q.i32(); } else if (k === 1) { const x = q.i32(), X = q.i32(); p.rect(x, t, X - x + 1, e - t + 1); } else break; } if (c.v > 1 && q.pos < c.end && q.u8()) { compat(q); const o = all(many(q, c.end, 1)); q.seek(c.end); return o; } } q.seek(c.end); return p; };
  const cut = (p: Path, on = true) => { pen.cut(on ? p : null, 'evenodd', on ? s.clip : ''); s.clip = pen.clip; };
  const paint = (d: Bytes, x: number, y: number, w: number, h: number) => {
    const n = d[2] | d[3] << 8 | d[4] << 16 | d[5] << 24, p = dib(d.subarray(14, n > 14 && n <= d.length ? n : d.length)), q = new Reader(d, true, n > 14 && n <= d.length ? n : d.length);
    if (p.rgba && q.left > 9 && q.u32() === 0x25091962 && q.u32() === 0xacb20201 && q.u8() === 2 && q.left > 14) { const k = dib(q.b.subarray(q.pos + 14)); if (k.rgba && k.w === p.w && k.h === p.h) for (let i = 0; i < p.w * p.h; i++) p.rgba[i * 4 + 3] = 255 - k.rgba[i * 4]; }
    pen.clip = s.clip; const px = 1 / (size(s.m) / .75 || 1); pen.image(p, mul(s.m, [w || p.w * px, 0, 0, h || p.h * px, x, y]));
  };
  for (let i = 0; i < count && r.left >= 8; i++) {
    const t = r.u16(), c = compat(r), end = Math.min(c.end, b.length), q = new Reader(b, true, r.pos); r.seek(end); if (skip && t !== 512) continue;
    try {
      if (t === 100 || t === 101) { const x = q.i32(), y = q.i32(), k = t === 100 ? colour(q) : s.line, u = .75 / size(s.m); if (k) draw(P().rect(x, y, u, u), { fill: k }); }
      else if (t === 102) { const v = rect(q); draw(P().to(v[0], v[1]).line(v[2], v[3]), info(q, end)); }
      else if (t === 103) draw(box(P(), rect(q))); else if (t === 104) { const v = rect(q); draw(box(P(), v, q.u32(), q.u32())); }
      else if (t >= 105 && t <= 108) { const [x, y, X, Y] = rect(q), cx = (x + X) / 2, cy = (y + Y) / 2, rx = Math.abs(X - x) / 2, ry = Math.abs(Y - y) / 2; if (t === 105) draw(P().ellipse(cx, cy, rx, ry)); else { const v = rect(q), A = Math.atan2((v[1] - cy) / ry, (v[0] - cx) / rx), B = Math.atan2((v[3] - cy) / ry, (v[2] - cx) / rx); let w = B - A; while (w >= 0) w -= 2 * Math.PI; const p = P().arc(cx, cy, rx, ry, A, w); if (t === 107) p.line(cx, cy); if (t !== 106) p.close(); draw(p, t === 106 ? { ...style(), fill: null } : style()); } }
      else if (t === 109) { let o = plain(q); const st = c.v > 1 ? info(q, end) : { ...style(), fill: null }; if (c.v > 2 && q.pos < end && q.u8()) o = rich(q); draw(lay(P(), o, false), st); }
      else if (t === 110) { let o = plain(q); if (c.v > 1 && q.pos < end && q.u8()) o = rich(q); draw(lay(P(), o, true)); }
      else if (t === 111) draw(all(many(q, end, c.v)));
      else if (t === 112) { const x = q.i32(), y = q.i32(), v = bytesText(q), i = q.u16(), n = q.u16(); say(x, y, (c.v > 1 && q.pos + 2 <= end ? wideText(q) : v).slice(i, i + n)); }
      else if (t === 113) { const x = q.i32(), y = q.i32(), v = bytesText(q), i = q.u16(), n = q.u16(), k = q.i32(), xs = [0]; for (let j = 0; j < k && q.pos + 4 <= end; j++) xs.push(q.i32()); const l = (c.v > 1 && q.pos + 2 <= end ? wideText(q) : v).slice(i, i + n); xs.length = Math.min(xs.length, l.length); say(x, y, l, k > 0 && xs.length === l.length ? xs : undefined); }
      else if (t === 114) { const x = q.i32(), y = q.i32(), v = bytesText(q), w = q.u32(), i = q.u16(), n = q.u16(); say(x, y, (c.v > 1 && q.pos + 2 <= end ? wideText(q) : v).slice(i, i + n), undefined, w); }
      else if (t === 115) { const [x, y, X, Y] = rect(q), v = bytesText(q), st = q.u16(), l = c.v > 1 && q.pos + 2 <= end ? wideText(q) : v, f = flow([{ runs: [{ ...s.font, fill: s.text, t: l }], align: st & 8 ? 'middle' : st & 16 ? 'end' : 'start' }], X - x); pen.clip = s.clip; write(pen, mul(s.m, move(x, st & 64 ? y + (Y - y - f.h) / 2 : st & 128 ? Y - f.h : y)), f.lines); }
      else if (t >= 116 && t <= 121) { const k = (t - 116) % 3, tail = new Reader(b, true, end - [8, 16, 32][k]), x = tail.i32(), y = tail.i32(), w = k ? tail.i32() : 0, h = k ? tail.i32() : 0; paint(b.subarray(q.pos, end - [8, 16, 32][k]), x, y, w, h); }
      else if (t === 125) { const v = rect(q); blend(box(P(), v), gradient(q)); } else if (t === 148) { const p = all(many(q, end, 1)); blend(p, gradient(q)); skip = true; }
      else if (t === 126) { const p = all(many(q, end, 1)), kind = (compat(q), q.u16()), k = named(q), gap = Math.max(.6, q.i32() * size(s.m)), a = q.u16() / 10; draw(p, { fill: pen.hatch(k, kind === 0 ? [180 - a] : kind === 1 ? [180 - a, 270 - a] : [180 - a, 270 - a, 225 - a], gap, .4), rule: 'evenodd' }); }
      else if (t === 128) { const p = region(q); s.clip = ''; if (p && q.pos < end && q.u8()) cut(p); } else if (t === 129) cut(box(P(), rect(q))); else if (t === 130) { const p = region(q); if (p) cut(p); }
      else if (t === 132 || t === 133) { const k = colour(q), on = q.u8(); s[t === 132 ? 'line' : 'fill'] = on ? k : null; } else if (t === 134) s.text = colour(q); else if (t === 136) s.align = q.u16();
      else if (t === 137) { if (!fit) s.m = mul(base, map(q)); }
      else if (t === 138) { compat(q); const name = bytesText(q); bytesText(q); q.i32(); const h = Math.abs(q.i32()); q.skip(6); const w = q.u16(), u = q.u16(), k = q.u16(), it = q.u16(); q.skip(4); s.tilt = q.i16(); s.align = 0; s.font = { size: h || 12 / size(s.m), font: name.split(';')[0], bold: w > 6, italic: it > 0 && it < 3, under: u > 0 && u < 19, strike: k > 0 && k < 7 }; }
      else if (t === 139) { if (stack.length < 5000) stack.push({ ...s }); } else if (t === 140) s = stack.pop() ?? s;
      else if (t === 142) { const p = all(many(q, end, 1)), o = q.u16(); draw(p, { ...style(), fo: 1 - o / 100, so: 1 - o / 100 }); }
      else if (t === 146) { const x = q.i32(), y = q.i32(), w = q.i32(); draw(P().to(x, y).line(x + w, y), { stroke: s.text, w: s.font.size * size(s.m) * .06 }); }
      else if ((t === 147 || t === 143) && deep < 4) { const z = find(b, q.pos, end); if (z >= 0) { const inner = b.subarray(z, end), e = t === 147 ? tailBox(inner) : null; pen.clip = s.clip; play(pen, inner, s.m, deep + 1, e ?? undefined); } }
      else if (t === 512) { const w = bytesText(q); if (w === 'XGRAD_SEQ_END') skip = false; } 
    } catch (e) { if (!(e instanceof RangeError)) throw e; }
  }
  pen.clip = ''; const p = at(home, 0, 0), e = at(home, W, H); return W > 0 && H > 0 ? [Math.min(p[0], e[0]), Math.min(p[1], e[1]), Math.max(p[0], e[0]), Math.max(p[1], e[1])] : null;
}
const find = (b: Bytes, from: number, to: number) => { for (let i = from; i + 6 < to; i++) if (b[i] === 0x56 && b[i + 1] === 0x43 && b[i + 2] === 0x4c && b[i + 3] === 0x4d && b[i + 4] === 0x54 && b[i + 5] === 0x46) return i; return -1; };
/** Where the inner picture goes is written after its last record. */
function tailBox(b: Bytes): [number, number, number, number] | null { const r = new Reader(b, true, 6); r.u16(); r.skip(r.u32() - 4); const n = r.u32(); for (let i = 0; i < n; i++) { r.u16(); r.u16(); r.skip(r.u32()); } return r.left >= 16 ? [r.i32(), r.i32(), r.i32(), r.i32()] : null; }
