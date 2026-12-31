// Chip layouts: GDSII, OASIS, Caltech CIF, Magic, LEF and DEF.
import { inflateSync } from 'fflate';
import { decodeText, Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { cell, disc, draw, fat, rect, turn, type Cell, type Chip, type M6 } from './chip.ts';

export function gds({ bytes }: Input): Promise<Opened> {
  const r = new Reader(bytes, false), cells = new Map<string, Cell>(); let unit = .001, c: Cell | null = null, kind = 0, layer = 0, type = 0, w = 0, ends = 0, e0 = 0, e1 = 0, xy: number[] = [], to = '', word = '', flip = false, mag = 1, angle = 0, cols = 1, rows = 1, n = 0;
  const real = () => { const a = r.u8(), hi = r.u24(), lo = r.u32(); return (a & 128 ? -1 : 1) * (hi * 2 ** 32 + lo) * 2 ** (((a & 127) - 64) * 4 - 56); }, name = (len: number) => r.str(len).replace(/\0+$/, '');
  while (r.left >= 4) {
    const len = r.u16(), t = r.u8(); r.u8(); if (len < 4) break; const end = Math.min(bytes.length, r.pos + len - 4), size = end - r.pos;
    if (t === 3 && size >= 16) { r.skip(8); unit = real() * 1e6; if (!(unit > 0)) unit = .001; }
    else if (t === 5) c = null; else if (t === 6) { const s = name(size); cells.set(s, c = cell(s)); }
    else if ([8, 9, 10, 11, 12, 0x15, 0x2d].includes(t)) { kind = t; layer = type = w = ends = e0 = e1 = angle = 0; mag = 1; flip = false; xy = []; to = word = ''; cols = rows = 1; }
    else if (t === 0x0d) layer = r.u16(); else if (t === 0x0e || t === 0x2e) type = r.u16(); else if (t === 0x0f) w = Math.abs(r.i32()); else if (t === 0x21) ends = r.u16(); else if (t === 0x30) e0 = r.i32(); else if (t === 0x31) e1 = r.i32();
    else if (t === 0x10) { xy = []; for (let i = size >> 2; i > 0; i--) xy.push(r.i32()); }
    else if (t === 0x12) to = name(size); else if (t === 0x13) { cols = r.u16(); rows = r.u16(); } else if (t === 0x19) word = name(size); else if (t === 0x1a) flip = !!(r.u16() & 0x8000); else if (t === 0x1b) mag = real(); else if (t === 0x1c) angle = real();
    else if (t === 0x11 && c) {
      if ((kind === 8 || kind === 0x2d) && xy.length >= 6) { if (xy[0] === xy[xy.length - 2] && xy[1] === xy[xy.length - 1]) xy.length -= 2; c.shapes.push({ l: `${layer}/${type}`, p: xy }); n++; }
      if (kind === 9 && w && xy.length >= 2) { const h = ends === 2 ? w / 2 : 0; c.shapes.push({ l: `${layer}/${type}`, p: fat(xy, w, ends === 4 ? e0 : h, ends === 4 ? e1 : h, ends === 1) }); n++; }
      if (kind === 12 && word && xy.length > 1) c.words.push({ t: word, x: xy[0], y: xy[1] });
      if ((kind === 10 || kind === 11) && xy.length > 1) { const m = turn(angle, mag, flip); m[4] = xy[0]; m[5] = xy[1]; let at: number[] | undefined; if (kind === 11 && xy.length >= 6 && cols && rows) { const ax = (xy[2] - xy[0]) / cols, ay = (xy[3] - xy[1]) / cols, bx = (xy[4] - xy[0]) / rows, by = (xy[5] - xy[1]) / rows; at = []; const C = Math.min(cols, 20000), R = Math.min(rows, Math.ceil(4e6 / C)); for (let i = 0; i < C; i++) for (let j = 0; j < R; j++) at.push(i * ax + j * bx, i * ay + j * by); } c.refs.push({ to, m, at }); }
      kind = 0;
    } else if (t === 4) break;
    r.seek(end);
  }
  if (!cells.size) throw new Error('This layout has no cells.'); return draw({ cells, unit });
}

/** OASIS: everything not said again keeps its last value. */
export function oasis({ bytes }: Input): Promise<Opened> {
  const cells = new Map<string, Cell>(), names = new Map<number, string>(), strings = new Map<number, string>(), layers = new Map<string, string>(), refs: { name: string }[] = [], words: { w: { t: string }; n: number }[] = [], late: [Cell, number][] = [];
  let unit = .001, r = new Reader(bytes, true, 13), c: Cell | null = null, nameNo = 0, strNo = 0, rel = false, done = false; const back: Reader[] = []; let blown = 0, made = 0;
  let layer = 0, dt = 0, tl = 0, tt = 0, x = 0, y = 0, px = 0, py = 0, tx = 0, ty = 0, w = 0, h = 0, hw = 0, cr = 0, s0 = 0, s1 = 0, ct = 0, rep: number[] = [0, 0], poly: number[] = [], line: number[] = [], put = '', putNo = -1, text = '', textNo = -1;
  const u = () => r.varint(), s = () => { const v = u(); return v % 2 ? -Math.floor(v / 2) : v / 2; }, str = () => { const n = u(); return r.str(n); };
  const real = (t = u()): number => t === 0 ? u() : t === 1 ? -u() : t === 2 ? 1 / u() : t === 3 ? -1 / u() : t === 4 ? u() / u() : t === 5 ? -u() / u() : t === 6 ? r.f32() : t === 7 ? r.f64() : (() => { throw new Error('damaged number'); })();
  const D = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]], d2 = () => { const v = u(), m = Math.floor(v / 4), d = D[v % 4]; return [d[0] * m, d[1] * m]; }, d3 = () => { const v = u(), m = Math.floor(v / 8), d = D[v % 8]; return [d[0] * m, d[1] * m]; };
  const g = () => { const v = u(); if (v % 2) { const m = Math.floor(v / 4); return [v & 2 ? -m : m, s()]; } const d = D[Math.floor(v / 2) % 8], m = Math.floor(v / 16); return [d[0] * m, d[1] * m]; };
  const many = (n: number) => { if (n > 4e6 || (made += n) > 2e7) throw new Error('This layout is too large.'); return n; };
  const repeat = () => {
    const t = u(); if (!t) return; const o: number[] = [], grid = (nx: number, ny: number, a: number[], b: number[]) => { many(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) o.push(i * a[0] + j * b[0], i * a[1] + j * b[1]); };
    if (t === 1) { const nx = u() + 2, ny = u() + 2, dx = u(), dy = u(); grid(nx, ny, [dx, 0], [0, dy]); } else if (t === 2) { const n = u() + 2; grid(n, 1, [u(), 0], [0, 0]); } else if (t === 3) { const n = u() + 2; grid(1, n, [0, 0], [0, u()]); }
    else if (t >= 4 && t <= 7) { const n = many(u() + 2), q = t & 1 ? u() : 1; let a = 0; o.push(0, 0); for (let i = 1; i < n; i++) { a += u() * q; t < 6 ? o.push(a, 0) : o.push(0, a); } }
    else if (t === 8) { const n = u() + 2, m = u() + 2, a = g(); grid(n, m, a, g()); } else if (t === 9) { const n = u() + 2; grid(n, 1, g(), [0, 0]); }
    else if (t === 10 || t === 11) { const n = many(u() + 2), q = t === 11 ? u() : 1; let a = 0, b = 0; o.push(0, 0); for (let i = 1; i < n; i++) { const d = g(); a += d[0] * q; b += d[1] * q; o.push(a, b); } } else throw new Error('damaged repetition'); rep = o;
  };
  const list = (closed: boolean) => {
    const t = u(), n = u(), o = [0, 0]; if (n > r.left) throw new Error('damaged outline'); let a = 0, b = 0, da = 0, db = 0;
    if (t < 2) { let flat = t === 0; for (let i = 0; i < n; i++) { flat ? a += s() : b += s(); flat = !flat; o.push(a, b); } if (closed) flat ? o.push(0, b) : o.push(a, 0); } else for (let i = 0; i < n; i++) { const d = t === 2 ? d2() : t === 3 ? d3() : g(); if (t === 5) { da += d[0]; db += d[1]; a += da; b += db; } else { a += d[0]; b += d[1]; } o.push(a, b); }
    return o;
  };
  const place = (i: number, sx: number, sy: number) => { if (i & 16) { const v = s(); x = rel ? sx + v : v; } else x = sx; if (i & 8) { const v = s(); y = rel ? sy + v : v; } else y = sy; if (i & 4) repeat(); };
  const add = (i: number, p: number[]) => { const l = `${layer}/${dt}`; if (!c) return; if (i & 4) { many(rep.length / 2); for (let k = 0; k < rep.length; k += 2) c.shapes.push({ l, p: p.map((v, j) => v + (j & 1 ? y + rep[k + 1] : x + rep[k])) }); } else c.shapes.push({ l, p: p.map((v, j) => v + (j & 1 ? y : x)) }); };
  const ld = (i: number) => { if (i & 1) layer = u(); if (i & 2) dt = u(); }, open = (key: string) => { c = cell(key); x = y = px = py = tx = ty = 0; rel = false; return c; };
  const span = () => { const t = u(); if (t === 4) { const a = u(); return [a, u()]; } if (!t) return [0, Infinity]; const a = u(); return t === 1 ? [0, a] : t === 2 ? [a, Infinity] : [a, a]; };
  while (!done) {
    if (r.end) { const p = back.pop(); if (!p) break; r = p; continue; }
    const id = u();
    if (id === 0) continue; if (id === 1) { str(); unit = 1 / real(); if (!u()) for (let i = 0; i < 12; i++) u(); if (!(unit > 0 && unit < 1e6)) unit = .001; }
    else if (id === 2) done = true; else if (id === 3) names.set(nameNo++, str()); else if (id === 4) { const n = str(); names.set(u(), n); } else if (id === 5) strings.set(strNo++, str()); else if (id === 6) { const n = str(); strings.set(u(), n); }
    else if (id === 7 || id === 9) str(); else if (id === 8 || id === 10) { str(); u(); } else if (id === 11 || id === 12) { const n = str(), a = span(), b = span(); if (id === 11 && a[0] === a[1]) layers.set(b[0] === b[1] ? `${a[0]}/${b[0]}` : `${a[0]}/`, n); }
    else if (id === 13) { const n = u(); late.push([open(''), n]); } else if (id === 14) { const n = str(); cells.set(n, open(n)); } else if (id === 15) rel = false; else if (id === 16) rel = true;
    else if (id === 17 || id === 18) {
      const i = r.u8(); if (i & 128) { if (i & 64) { putNo = u(); } else { put = str(); putNo = -1; } } const mag = id === 18 && i & 4 ? real() : 1, ang = id === 18 ? i & 2 ? real() : 0 : (i >> 1 & 3) * 90;
      const j = (i & 32 ? 16 : 0) | (i & 16 ? 8 : 0) | (i & 8 ? 4 : 0); place(j, px, py); px = x; py = y; const m = turn(ang, mag, !!(i & 1)); m[4] = x; m[5] = y; const f = { to: put, m, at: j & 4 ? rep : undefined }; if (putNo >= 0) refs.push(Object.assign(f, { name: `${putNo}` })); (c as Cell | null)?.refs.push(f);
    } else if (id === 19) { const i = r.u8(); if (i & 64) { if (i & 32) textNo = u(); else { text = str(); textNo = -1; } } if (i & 1) tl = u(); if (i & 2) tt = u(); place(i, tx, ty); tx = x; ty = y; const o = { t: text, x, y }; if (textNo >= 0) words.push({ w: o, n: textNo }); (c as Cell | null)?.words.push(o); }
    else if (id >= 20 && id <= 27) {
      const i = r.u8(); ld(i); let p: number[] = [];
      if (id === 20) { if (i & 64) w = u(); if (i & 128) h = w; else if (i & 32) h = u(); p = rect(0, 0, w, h); }
      if (id === 21) { if (i & 32) poly = list(true); p = poly; }
      if (id === 22) { if (i & 64) hw = u(); if (i & 128) { const e = u(), a = e >> 2 & 3, b = e & 3; if (a) s0 = a === 1 ? 0 : a === 2 ? hw : s(); if (b) s1 = b === 1 ? 0 : b === 2 ? hw : s(); } if (i & 32) line = list(false); p = fat(line, hw * 2, s0, s1); }
      if (id >= 23 && id <= 25) { if (i & 64) w = u(); if (i & 32) h = u(); const a = id !== 25 ? s() : 0, b = id !== 24 ? s() : 0; p = i & 128 ? [0, Math.max(a, 0), 0, h + Math.min(b, 0), w, h - Math.max(b, 0), w, -Math.min(a, 0)] : [Math.max(a, 0), h, w + Math.min(b, 0), h, w - Math.max(b, 0), 0, -Math.min(a, 0), 0]; }
      if (id === 26) { if (i & 128) ct = u(); if (i & 64) w = u(); if (i & 32) h = u(); p = trapezoid(ct, w, h); }
      if (id === 27) { if (i & 32) cr = u(); p = disc(0, 0, cr); }
      place(i, tx0.x, tx0.y); tx0.x = x; tx0.y = y; if (p.length >= 6) add(i, p);
    } else if (id === 28) { const i = r.u8(); if (i & 4) i & 2 ? u() : str(); if (!(i & 8)) { let n = i >> 4; if (n === 15) n = u(); for (; n > 0; n--) { const t = u(); if (t < 8) real(t); else if (t === 8) u(); else if (t === 9) s(); else if (t < 13) str(); else u(); } } } else if (id === 29) { /* the same property again */ }
    else if (id === 30) { u(); str(); } else if (id === 31) { u(); str(); u(); } else if (id === 32) { u(); str(); } else if (id === 33) { const i = r.u8(); u(); ld(i); str(); place(i, tx0.x, tx0.y); tx0.x = x; tx0.y = y; }
    else if (id === 34) { if (u()) throw new Error('unknown compression'); const n = u(), k = u(); if ((blown += n) > 1 << 29) throw new Error('This layout is too large.'); const d = inflateSync(r.bytes(k), { out: new Uint8Array(n) }); back.push(r); r = new Reader(d); } else throw new Error('This layout is damaged.');
    if (id === 13 || id === 14) tx0.x = tx0.y = 0;
  }
  for (const [k, n] of late) { k.name = names.get(n) ?? `Cell ${n}`; cells.set(k.name, k); } for (const f of refs as unknown as { to: string; name: string }[]) f.to = names.get(+f.name) ?? `Cell ${f.name}`; for (const o of words) o.w.t = strings.get(o.n) ?? '';
  const called = new Map<string, string>(); for (const k of cells.values()) for (const q of k.shapes) if (!called.has(q.l)) { const n = layers.get(q.l) ?? layers.get(q.l.split('/')[0] + '/'); if (n) called.set(q.l, n); }
  return draw({ cells, unit, names: called });
}
const tx0 = { x: 0, y: 0 };
function trapezoid(t: number, w: number, h: number): number[] {
  switch (t) {
    case 0: return [0, 0, 0, h, w - h, h, w, 0]; case 1: return [0, 0, 0, h, w, h, w - h, 0]; case 2: return [0, 0, h, h, w, h, w, 0]; case 3: return [h, 0, 0, h, w, h, w, 0]; case 4: return [0, 0, h, h, w - h, h, w, 0]; case 5: return [h, 0, 0, h, w, h, w - h, 0]; case 6: return [0, 0, h, h, w, h, w - h, 0]; case 7: return [h, 0, 0, h, w - h, h, w, 0];
    case 8: return [0, 0, 0, h, w, h - w, w, 0]; case 9: return [0, 0, 0, h - w, w, h, w, 0]; case 10: return [0, 0, 0, h, w, h, w, w]; case 11: return [0, w, 0, h, w, h, w, 0]; case 12: return [0, 0, 0, h, w, h - w, w, w]; case 13: return [0, w, 0, h - w, w, h, w, 0]; case 14: return [0, 0, 0, h - w, w, h, w, w]; case 15: return [0, w, 0, h, w, h - w, w, 0];
    case 16: return [0, 0, 0, w, w, 0]; case 17: return [0, 0, 0, w, w, w]; case 18: return [0, 0, w, w, w, 0]; case 19: return [0, w, w, w, w, 0]; case 20: return [0, 0, h, h, 2 * h, 0]; case 21: return [0, h, 2 * h, h, h, 0]; case 22: return [0, 0, 0, 2 * w, w, w]; case 23: return [0, w, w, 2 * w, w, 0]; case 24: return rect(0, 0, w, h); case 25: return rect(0, 0, w, w);
  } throw new Error('damaged shape');
}

/** Caltech Intermediate Form: a chip as a short program of boxes, wires and calls. */
export function cif({ bytes }: Input): Promise<Opened> {
  let s = decodeText(bytes); for (let k = 0; k < 8 && s.includes('('); k++) { const t = s.replace(/\([^()]*\)/g, ' '); if (t === s) break; s = t; }
  const cells = new Map<string, Cell>(), top = cell('Top'), names = new Map<string, string>(); let c = top, l = '', f = 1, n = 0;
  for (const raw of s.split(';')) {
    const q = raw.trim(); if (!q) continue; const nums = () => (q.slice(1).match(/-?\d+/g) ?? []).map(Number), k = q[0].toUpperCase();
    if (/^E\b|^E$/i.test(q)) break; if (/^DS/i.test(q)) { const v = nums(); f = v.length >= 3 && v[2] ? v[1] / v[2] : 1; cells.set(`${v[0]}`, c = cell(`${v[0]}`)); } else if (/^DF/i.test(q)) { c = top; f = 1; } else if (/^DD/i.test(q)) continue;
    else if (k === 'L') l = q.slice(1).trim(); else if (k === 'B') { const [a, b, x, y, dx = 1, dy = 0] = nums().map((v, i) => i < 4 ? v * f : v); const d = Math.hypot(dx, dy) || 1, ux = dx / d * a / 2, uy = dy / d * a / 2, vx = -dy / d * b / 2, vy = dx / d * b / 2; if (Number.isFinite(y)) { c.shapes.push({ l, p: [x - ux - vx, y - uy - vy, x + ux - vx, y + uy - vy, x + ux + vx, y + uy + vy, x - ux + vx, y - uy + vy] }); n++; } }
    else if (k === 'P') { const v = nums().map(v => v * f); if (v.length >= 6) { c.shapes.push({ l, p: v.slice(0, v.length & ~1) }); n++; } } else if (k === 'W') { const v = nums().map(v => v * f); if (v.length > 2) { c.shapes.push({ l, p: fat(v.slice(1, 1 + (v.length - 1 & ~1)), v[0], 0, 0, true) }); n++; } } else if (k === 'R') { const [d, x, y] = nums().map(v => v * f); c.shapes.push({ l, p: disc(x, y, d / 2) }); n++; }
    else if (k === 'C') { let m: M6 = [1, 0, 0, 1, 0, 0]; const id = /\d+/.exec(q)?.[0] ?? ''; for (const t of q.slice(1).replace(/^\s*\d+/, '').matchAll(/T\s*(-?\d+)[\s,]+(-?\d+)|M\s*([XY])|R\s*(-?\d+)[\s,]+(-?\d+)/gi)) { const a: M6 = t[1] ? [1, 0, 0, 1, +t[1] * f, +t[2] * f] : t[3] ? /x/i.test(t[3]) ? [-1, 0, 0, 1, 0, 0] : [1, 0, 0, -1, 0, 0] : (() => { const d = Math.hypot(+t[4], +t[5]) || 1, C = +t[4] / d, S = +t[5] / d; return [C, S, -S, C, 0, 0] as M6; })(); m = [a[0] * m[0] + a[2] * m[1], a[1] * m[0] + a[3] * m[1], a[0] * m[2] + a[2] * m[3], a[1] * m[2] + a[3] * m[3], a[0] * m[4] + a[2] * m[5] + a[4], a[1] * m[4] + a[3] * m[5] + a[5]]; } c.refs.push({ to: id, m }); }
    else if (q.startsWith('94')) { const v = /^94\s*(\S+)\s+(-?\d+)[\s,]+(-?\d+)/.exec(q); if (v) c.words.push({ t: v[1], x: +v[2] * f, y: +v[3] * f }); } else if (/^9\s*[^\d\s]|^9\s/.test(q)) names.set(c.name, q.slice(1).trim());
  }
  if (!n) throw new Error('There is nothing drawn in this layout.'); if (top.shapes.length || top.refs.length > 1) cells.set('Top', top); const named = new Map<string, Cell>(), nm = (k: string) => names.get(k) ?? k; for (const [k, v] of cells) { v.name = nm(k); v.refs.forEach(r => { r.to = nm(r.to); }); named.set(v.name, v); }
  return draw({ cells: named, unit: .01 });
}

/** Magic: one cell in a file, the cells it uses in files next to it. */
export async function mag({ bytes, name, sibling }: Input): Promise<Opened> {
  const cells = new Map<string, Cell>(), base = name.replace(/\.mag$/i, '').split(/[\\/]/).pop()!; let missing = 0, tech = '';
  const read = (b: Bytes, n: string) => {
    const c = cell(n), uses: string[] = []; let l = '', f = 1, use = '', m: M6 = [1, 0, 0, 1, 0, 0]; cells.set(n, c); let arr: number[] | null = null;
    for (const q of decodeText(b).split(/\r?\n/)) {
      const p = q.split(' '), v = p.slice(1).map(Number); if (q.startsWith('<<')) l = q.slice(2, -2).trim(); else if (p[0] === 'tech') tech ||= p[1]; else if (p[0] === 'magscale') f = v[0] / v[1] || 1;
      else if (l === 'checkpaint' || l === 'error_p' || l === 'error_s') continue; else if (p[0] === 'rect' && v.length >= 4) c.shapes.push({ l, p: rect(v[0] * f, v[1] * f, v[2] * f, v[3] * f) });
      else if (p[0] === 'tri' && v.length >= 4) { const [x, y, X, Y] = v.map(k => k * f), o = p[5] ?? ''; c.shapes.push({ l, p: o.includes('e') ? o.includes('s') ? [X, y, X, Y, x, y] : [X, y, X, Y, x, Y] : o.includes('s') ? [x, y, X, y, x, Y] : [x, y, X, Y, x, Y] }); }
      else if (p[0] === 'rlabel' && v.length >= 6) c.words.push({ t: p.slice(7).join(' '), x: (v[1] + v[3]) / 2 * f, y: (v[2] + v[4]) / 2 * f }); else if (p[0] === 'flabel' && v.length >= 6) { const i = p[2] === 's' ? 3 : 2, t = p.slice(i + 10).join(' ') || p[p.length - 1]; c.words.push({ t, x: (+p[i] + +p[i + 2]) / 2 * f, y: (+p[i + 1] + +p[i + 3]) / 2 * f }); }
      else if (p[0] === 'use') { use = p[1]; arr = null; } else if (p[0] === 'array') arr = v; else if (p[0] === 'transform' && v.length >= 6) m = [v[0], v[3], v[1], v[4], v[2] * f, v[5] * f];
      else if (p[0] === 'box' && use) { let at: number[] | undefined; if (arr && arr.length >= 6) { at = []; const nx = Math.min(1e4, Math.abs(arr[1] - arr[0]) + 1), ny = Math.min(4e6 / nx, Math.abs(arr[4] - arr[3]) + 1); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) at.push(m[0] * i * arr[2] * f + m[2] * j * arr[5] * f, m[1] * i * arr[2] * f + m[3] * j * arr[5] * f); } c.refs.push({ to: use, m, at }); if (!cells.has(use)) { const k = cell(use); k.box = [v[0] * f, v[1] * f, v[2] * f, v[3] * f]; k.shapes.push({ l: 'outline', p: rect(...k.box) }); k.words.push({ t: use, x: (v[0] + v[2]) / 2 * f, y: (v[1] + v[3]) / 2 * f }); cells.set(use, k); uses.push(use); } use = ''; }
    } return uses;
  };
  const todo = read(bytes, base); let tried = 0; while (todo.length) { const n = todo.shift()!, b = tried++ < 400 ? await sibling(`${n}.mag`).catch(() => null) : null; if (b && decodeText(b.subarray(0, 5)) === 'magic') todo.push(...read(b, n)); else missing++; }
  return draw({ cells, unit: tech.startsWith('sky130') ? .01 : 1, top: base }, { Process: tech || undefined, ...tech.startsWith('sky130') ? {} : { Size: undefined }, ...missing ? { Missing: `${missing} cells are in files that are not here` } : {} });
}

const words = (b: Bytes) => decodeText(b).replace(/#[^\n]*/g, '').match(/"[^"]*"|[^\s"]+/g) ?? [];
interface Via { l: string; p: number[] }
/** LEF: the outside of each cell a router may touch. */
export function lef({ bytes }: Input): Promise<Opened> | Opened {
  const w = words(bytes), cells = new Map<string, Cell>(), rows: (string | number | null)[][] = []; let c: Cell | null = null, l = '', pin = '', named = false, obs = false;
  for (let i = 0; i < w.length; i++) {
    const t = w[i].toUpperCase();
    if (t === 'MACRO') { cells.set(w[i + 1], c = cell(w[i + 1])); i++; } else if (!c) { if (t === 'LAYER' && w[i - 1]?.toUpperCase() !== 'END') { const n = w[++i], row: (string | number | null)[] = [n, null, null, null]; let k = i; while (k < w.length && !(w[k].toUpperCase() === 'END' && w[k + 1] === n)) { const q = w[k].toUpperCase(); if (q === 'TYPE') row[1] = w[k + 1].toLowerCase(); if (q === 'WIDTH' && row[2] === null) row[2] = +w[k + 1]; if (q === 'PITCH' && row[3] === null) row[3] = +w[k + 1]; k++; } if (k < w.length && row[1]) { rows.push(row); i = k + 1; } } }
    else if (t === 'SIZE' && w[i + 2]?.toUpperCase() === 'BY') c.box = [0, 0, +w[i + 1], +w[i + 3]]; else if (t === 'PIN') { pin = w[++i]; named = false; obs = false; } else if (t === 'OBS') { obs = true; pin = ''; } else if (t === 'LAYER') l = w[++i];
    else if (t === 'RECT' || t === 'POLYGON') { const v: number[] = []; let k = i + 1; if (w[k]?.toUpperCase() === 'MASK') k += 2; while (Number.isFinite(+w[k])) v.push(+w[k++]); i = k - 1; const p = t === 'RECT' ? rect(v[0], v[1], v[2], v[3]) : v; if (p.length >= 6 && p.every(Number.isFinite)) { c.shapes.push({ l, p }); if (pin && !named) { named = true; let x = 0, y = 0; for (let j = 0; j < p.length; j += 2) { x += p[j]; y += p[j + 1]; } c.words.push({ t: pin, x: x / p.length * 2, y: y / p.length * 2 }); } } }
    else if (t === 'END' && w[i + 1] === c.name) { if (c.box) c.shapes.unshift({ l: 'outline', p: rect(...c.box) }); c = null; i++; } else if (t === 'END' && w[i + 1] === pin) { pin = ''; i++; }
  }
  void obs; if (cells.size) return draw({ cells, unit: 1 }, cells.size > 1 ? { Cells: cells.size } : {}); if (!rows.length) throw new Error('There are no cells or layers in this file.');
  return { view: { kind: 'table', sheets: [{ name: 'Layers', header: true, rows: [['Layer', 'Kind', 'Width (µm)', 'Pitch (µm)'], ...rows] }] } };
}
/** DEF: a placed and routed chip. The cells themselves are in the LEF next to it, when there is one. */
export async function def({ bytes, name, sibling }: Input): Promise<Opened> {
  const w = words(bytes), top = cell('Chip'), cells = new Map([['Chip', top]]), vias = new Map<string, Via[]>(), wide = new Map<string, number>(); let dbu = 1000, title = '', nets = 0, parts = 0, pins = 0, i = 0; const T = (k = i) => w[k]?.toUpperCase();
  const macros = new Map<string, [number, number]>(); for (const n of [name.replace(/\.def$/i, '.lef'), 'tech.lef', 'cells.lef', 'merged.lef']) { const b = await sibling(n).catch(() => null); if (!b) continue; const q = words(b); let m = '', l = ''; for (let k = 0; k < q.length; k++) { const t = q[k].toUpperCase(); if (t === 'MACRO') m = q[k + 1]; else if (t === 'LAYER') { l = q[k + 1]; } else if (t === 'WIDTH' && !m && !wide.has(l)) wide.set(l, +q[k + 1]); else if (t === 'SIZE' && m) macros.set(m, [+q[k + 1], +q[k + 3]]); } }
  const point = (px: number, py: number): [number, number] => { const a = w[i + 1], b = w[i + 2]; i += 3; while (i < w.length && w[i] !== ')') i++; i++; return [a === '*' ? px : +a, b === '*' ? py : +b]; };
  const pitch = new Map<string, number>(), widthOf = (l: string) => wide.has(l) ? wide.get(l)! * dbu : (pitch.get(l) ?? dbu * .4) * .42, body = () => { while (i < w.length && w[i] !== ';') i++; };
  const route = (special: boolean) => {
    let l = '', wd = 0, on = false, x = 0, y = 0, path: number[] = []; const flush = () => { if (path.length > 2 && l) top.shapes.push({ l, p: fat(path, wd || widthOf(l), special ? 0 : (wd || widthOf(l)) / 2) }); path = []; };
    while (i < w.length && w[i] !== ';') {
      const t = T(); if (t === '+' || t === 'NEW') { flush(); if (t === '+') i++; const k = T(); if (t === 'NEW' || ['ROUTED', 'FIXED', 'COVER'].includes(k)) { on = true; i++; l = w[i++]; wd = special ? +w[i++] || 0 : 0; } else if (k === 'SHAPE' || k === 'STYLE') { i += 2; } else if (k === 'RECT' || k === 'POLYGON') { i++; const n = w[i++]; let p: number[] = [], q: [number, number] = [0, 0]; while (w[i] === '(') { q = point(q[0], q[1]); p.push(...q); } if (k === 'RECT') p = rect(p[0], p[1], p[2], p[3]); if (p.length >= 6) top.shapes.push({ l: n, p }); on = false; } else on = false; continue; }
      if (!on) { i++; continue; }
      if (t === '(') { const p = point(x, y); [x, y] = p; path.push(x, y); } else if (t === 'TAPER') i++; else if (t === 'TAPERRULE' || t === 'MASK') i += 2; else if (t === 'RECT') { flush(); i++; if (w[i] === '(') { const v = w.slice(i + 1, i + 5).map(Number); i += 6; if (v.every(Number.isFinite)) top.shapes.push({ l, p: rect(x + v[0], y + v[1], x + v[2], y + v[3]) }); } path = [x, y]; }
      else { const v = vias.get(w[i]); flush(); if (v) for (const s of v) top.shapes.push({ l: s.l, p: s.p.map((q, k) => q + (k & 1 ? y : x)) }); path = [x, y]; const m = /(?:^|_)(?:M|met|metal)?(\d)(\d?)(?:_|M\d)/i.exec(w[i]); void m; i++; if (/^[NSEW]$|^F[NSEW]$/.test(T() ?? '')) i++; }
    } flush();
  };
  while (i < w.length) {
    const t = T(); if (t === 'DESIGN' && !title) { title = w[i + 1]; body(); } else if (t === 'UNITS') { dbu = +w[i + 3] || 1000; body(); }
    else if (t === 'DIEAREA') { i++; const p: number[] = []; let q: [number, number] = [0, 0]; while (w[i] === '(') { q = point(q[0], q[1]); p.push(...q); } top.shapes.push({ l: 'outline', p: p.length === 4 ? rect(p[0], p[1], p[2], p[3]) : p }); body(); }
    else if (t === 'TRACKS') { const l = T(i + 7) === 'LAYER' ? w[i + 8] : '', s = +w[i + 6]; if (l && s) pitch.set(l, Math.min(s, pitch.get(l) ?? s)); body(); }
    else if (t === 'VIAS') { body(); i++; while (i < w.length && T() !== 'END') { if (w[i] === '-') { const n = w[i + 1], v: Via[] = []; i += 2; let cut: number[] = [], gap: number[] = [], enc: number[] = [], ls: string[] = [], rc = [1, 1]; while (i < w.length && w[i] !== ';') { const k = T(); if (k === 'RECT') { const l = w[++i]; i++; while (i < w.length && w[i] !== '(') i++; const a = point(0, 0), b = point(0, 0); v.push({ l, p: rect(a[0], a[1], b[0], b[1]) }); } else if (k === 'CUTSIZE') { cut = [+w[i + 1], +w[i + 2]]; i += 3; } else if (k === 'CUTSPACING') { gap = [+w[i + 1], +w[i + 2]]; i += 3; } else if (k === 'ENCLOSURE') { enc = w.slice(i + 1, i + 5).map(Number); i += 5; } else if (k === 'ROWCOL') { rc = [+w[i + 1], +w[i + 2]]; i += 3; } else if (k === 'LAYERS') { ls = w.slice(i + 1, i + 4); i += 4; } else i++; }
      if (cut.length && gap.length && enc.length === 4 && ls.length === 3 && rc[0] * rc[1] < 1e4) { const W = rc[1] * cut[0] + (rc[1] - 1) * gap[0], H = rc[0] * cut[1] + (rc[0] - 1) * gap[1]; v.push({ l: ls[0], p: rect(-W / 2 - enc[0], -H / 2 - enc[1], W / 2 + enc[0], H / 2 + enc[1]) }, { l: ls[2], p: rect(-W / 2 - enc[2], -H / 2 - enc[3], W / 2 + enc[2], H / 2 + enc[3]) }); for (let a = 0; a < rc[1]; a++) for (let b = 0; b < rc[0]; b++) { const x = -W / 2 + a * (cut[0] + gap[0]), y = -H / 2 + b * (cut[1] + gap[1]); v.push({ l: ls[1], p: rect(x, y, x + cut[0], y + cut[1]) }); } } vias.set(n, v); } i++; } i += 2; }
    else if (t === 'COMPONENTS') { body(); i++; while (i < w.length && T() !== 'END') { if (w[i] === '-') { const m = w[i + 2]; parts++; let k = i; while (k < w.length && w[k] !== ';') k++; const at = w.slice(i, k).findIndex(q => /^(PLACED|FIXED|COVER)$/i.test(q)), z = macros.get(m); if (at > 0 && z) { const x = +w[i + at + 2], y = +w[i + at + 3], o = w[i + at + 5], s = /^F?[EW]$/i.test(o); top.shapes.push({ l: 'outline', p: rect(x, y, x + z[s ? 1 : 0] * dbu, y + z[s ? 0 : 1] * dbu) }); } i = k; } i++; } i += 2; }
    else if (t === 'PINS') { body(); i++; while (i < w.length && T() !== 'END') { if (w[i] === '-') { const n = w[i + 1]; pins++; const rs: Via[] = []; let x = 0, y = 0, o = 'N', put = false; while (i < w.length && w[i] !== ';') { const k = T(); if (k === 'LAYER') { const l = w[++i]; while (i < w.length && w[i] !== '(' && w[i] !== '+' && w[i] !== ';') i++; if (w[i] === '(') { const a = point(0, 0), b = point(0, 0); rs.push({ l, p: rect(a[0], a[1], b[0], b[1]) }); } } else if (/^(PLACED|FIXED|COVER)$/.test(k)) { i++; if (w[i] === '(') { [x, y] = point(0, 0); o = T(); put = true; } } else i++; } if (put) { const m = turn(({ N: 0, W: 90, S: 180, E: 270 } as Record<string, number>)[o.slice(-1)] ?? 0), f = o[0] === 'F' && o.length > 1 ? -1 : 1; for (const s of rs) { const p: number[] = []; for (let q = 0; q < s.p.length; q += 2) { const a = s.p[q] * f, b = s.p[q + 1]; p.push(m[0] * a + m[2] * b + x, m[1] * a + m[3] * b + y); } top.shapes.push({ l: s.l, p }); } if (pins < 300) top.words.push({ t: n, x, y }); } } i++; } i += 2; }
    else if (t === 'SPECIALNETS' || t === 'NETS') { body(); i++; while (i < w.length && T() !== 'END') { if (w[i] === '-') { if (t === 'NETS') nets++; i += 2; route(t === 'SPECIALNETS'); } i++; } i += 2; } else if (t === 'END') { i += 2; } else { body(); i++; }
  }
  if (!top.shapes.length) throw new Error('There is nothing placed on this chip.'); return draw({ cells, unit: 1 / dbu }, { Design: title, Cells: parts || undefined, Nets: nets || undefined, Pins: pins || undefined });
}
