// OS/2 metafiles, as written by Presentation Manager programs: a chain of fields, among them the drawing orders and the bitmaps they point to.
// Orders after IBM's Presentation Manager documentation (Graphics Orders); how real files use them was checked against the notes in LibreOffice's filter.
import type { Bytes, Page } from '../../core/types.ts';
import { codepage } from '../databases/codepage.ts';
import { hex, move, mul, Path, Pen, turn, type M, type Pix, type Style } from './pen.ts';

const INK = [0x000000, 0x0000ff, 0xff0000, 0xff00ff, 0x00ff00, 0x00ffff, 0xffff00, 0xffffff, 0x808080, 0x000080, 0x800000, 0x800080, 0x008000, 0x008080, 0x808000, 0xc0c0c0];
const DASH: Record<number, number[]> = { 1: [1, 2], 2: [6, 3], 3: [6, 3, 1, 3], 4: [1, 4], 5: [10, 4], 6: [6, 2, 1, 2, 1, 2] };
const rgb = (v: number) => hex(v >> 16 & 255, v >> 8 & 255, v & 255), dos = codepage(850), be = (b: Bytes, o: number) => b[o] << 8 | b[o + 1];
interface Pen0 { line: string; text: string; area: string; w: number; type: number; fill: number; cell: number; turn: number; font: number; arc: [number, number, number, number] }
interface Face { name?: string; bold?: boolean }

export async function met(b: Bytes): Promise<Page> {
  const data: Bytes[] = [], images = new Map<number, Pix>(), fonts = new Map<number, Face>(); let box: number[] | undefined, unit = 0, wide = true, colors: Map<number, number> | null = null, o = 0;
  let img: { id: number; w: number; h: number; bits: number; d: Bytes[]; pal: Map<number, number> } | null = null, odd = 0;
  while (o + 8 <= b.length) {
    const n = be(b, o), kind = b[o + 3] << 8 | b[o + 4]; if (b[o + 2] !== 0xd3 || n < 8) break; const f = b.subarray(o + 8, o + n), v = new DataView(f.buffer, f.byteOffset, f.length); o += n;
    if (kind === 0xb077) { /* colours: first index, bytes for each, then the values */
      const to = img ? img.pal : colors ??= new Map<number, number>(); let p = 3;
      while (p + 11 < f.length && f[p] > 11) { let i = be(f, p + 5); const each = f[p + 10]; if (each < 3) break; for (let q = p + 11; q + each <= Math.min(f.length, p + f[p]); q += each) to.set(i++, f[q + each - 3] << 16 | f[q + each - 2] << 8 | f[q + each - 1]); p += f[p]; }
    } else if (kind === 0xa6bb) { /* how to read numbers, and the size of the picture */
      let p = 0; while (p + 2 < f.length) { const k = f[p], len = f[p + 1]; if (k === 0xf7) wide = f[p + 8] !== 4; if (k === 0xf6 && len >= 18) { const big = f[p + 4] === 5, s = big ? 4 : 2, g = (i: number) => p + 6 + i * s + s <= f.length ? big ? v.getInt32(p + 6 + i * 4, true) : v.getInt16(p + 6 + i * 2, true) : 0; unit = g(0) > 0 ? (f[p + 5] === 1 ? 378 : 960) / g(0) : 0; box = [g(3), g(4), g(5), g(6)]; } p += len + 2; }
    } else if (kind === 0xeebb) data.push(f);
    else if (kind === 0xab8a) { const x: Face = {}; let id = 0; for (let p = 2; p + 1 < f.length && f[p]; p += f[p]) { if (f[p + 1] === 2 && (f[p + 2] === 8 || f[p + 2] === 0x84)) x.name = dos(f.subarray(p + 4, p + Math.min(f[p], 36))).replace(/\0.*$/s, '').trim(); else if (f[p + 1] === 0x24 && f[p + 2] === 5) id = f[p + 3]; else if (f[p + 1] === 0x1f) x.bold = f[p + 2] > 6; } fonts.set(id, x); }
    else if (kind === 0xa8fb) { let id = 0; for (let i = 0; i < 4; i++) id |= (f[i * 2] - 48 << 4 | f[i * 2 + 1] - 48 & 15) << i * 8; img = { id: id >>> 0, w: 0, h: 0, bits: 0, d: [], pal: new Map() }; }
    else if ((kind === 0xa6fb || kind === 0xeefb) && img) { let p = 0; while (p + 2 < f.length) { const long = f[p] === 0xfe, k = long ? f[p + 1] : f[p], len = long ? be(f, p + 2) : f[p + 1]; p += long ? 4 : 2; if (k === 0x94) { img.h = be(f, p + 5); img.w = be(f, p + 7); } else if (k === 0x96) img.bits = f[p]; else if (long && k === 0x92) img.d.push(f.subarray(p, p + len)); p += len; } }
    else if (kind === 0xa9fb && img) { const p = bitmap(img); if (p) images.set(img.id, p); else odd++; img = null; }
  }
  const all = new Uint8Array(data.reduce((a, d) => a + d.length, 0)); let at = 0; for (const d of data) { all.set(d, at); at += d.length; }
  const pen = new Pen(), k = unit > 0 && unit < 100 ? unit : .1, m: M = [k, 0, 0, -k, 0, box ? box[3] * k : 0], size = wide ? 4 : 2, v = new DataView(all.buffer); let p = 0;
  let s: Pen0 = { line: '#000000', text: '#000000', area: '#000000', w: 0, type: 0, fill: 16, cell: 0, turn: 0, font: 0, arc: [1, 1, 0, 0] }; const held: Pen0[] = [], first = { ...s };
  let x = 0, y = 0, area: { path: Path; edge: boolean } | null = null, path: { id: number; p: Path } | null = null, paths = new Map<number, Path>(), thick = new Set<number>(), left = 400000;
  const color = (i: number) => colors?.size ? colors.get(i) ?? i : i < 16 ? INK[i] : i, stroke = (): Style => ({ stroke: s.line, w: s.w * k, dash: DASH[s.type]?.map(d => d * Math.max(1, s.w * k)), cap: 'round', join: 'round' });
  const filled = (): Style => { const f = s.fill; return f === 15 || f === 64 ? {} : { fill: s.area, fo: f > 0 && f < 9 ? (9 - f) / 9 : f > 8 && f < 15 ? .4 : 1, rule: 'evenodd' } as Style; };
  /** Lines go to the path or area that is being built, or straight to the paper. */
  const shape = (f: (to: Path) => void) => { const into = area?.path ?? path?.p; if (into) { f(into); return; } const one = new Path(m); f(one); pen.draw(one, { ...stroke()}); };
  const begin = (to: Path, X: number, Y: number) => { if (to.empty || Math.abs(to.px - X) > .01 || Math.abs(to.py - Y) > .01) to.to(X, Y); };
  while (p < all.length && left-- > 0) {
    let op = all[p++], n: number; if (op === 0xfe) { op = 0xfe00 | all[p++]; n = be(all, p); p += 2; } else if (op === 0xf3) { n = be(all, p); p += 2; if (p + n > all.length) n = n >> 8 | (n & 255) << 8; } else if (op === 0 || op === 0xff) continue; else if (op === 0x36 || op === 0x76) n = 2; else if ((op & 0x88) === 8) n = 1; else n = all[p++];
    const from = p, end = Math.min(all.length, p + n), num = () => { if (p + size > end) { p = end; return 0; } const r = wide ? v.getInt32(p, true) : v.getInt16(p, true); p += size; return r; }, more = () => p + size * 2 <= end, given = (op & 0x40) !== 0;
    const start = () => { if (given) { x = num(); y = num(); } };
    const times = () => { const rest = end - p; if (rest >= 12 || (op & 0xbf) === 0x87 && rest >= 4) { p += 4; return v.getUint32(p - 4, true) / 65536; } if (rest >= 2) { p += 2; return v.getUint16(p - 2, true) / 256; } return 1; };
    const round = (to: Path, cx: number, cy: number, r: number, a: number, sweep: number, join: 'to' | 'line') => { const [P, Q, R, S] = s.arc, was = to.m; to.m = mul(was, [P * r, S * r, R * r, Q * r, cx, cy]); to.arc(0, 0, 1, 1, a, sweep, 0, join); to.m = was; const X = Math.cos(a + sweep), Y = Math.sin(a + sweep); x = cx + (P * X + R * Y) * r; y = cy + (S * X + Q * Y) * r; to.px = x; to.py = y; };
    if (op < 0x100 && [0x54, 0x4a, 0xe6, 0x66, 0x65, 0xe7, 0x4c, 0x4d, 0x48, 9, 0xe0, 0x5a, 0x5b, 0x58, 0x59, 0x51, 0x55, 0x7a, 0x79, 0x78, 0x74, 0x45, 3, 0x57, 0x75, 0x76, 0x7b, 0x7c, 0x69, 0x77, 0x62, 0x61, 0x64].includes(op)) { if (held.length < 4096) held.push({ ...s }); op = op === 9 ? 0x28 : op === 3 ? 0x33 : op === 0x69 ? 0x29 : op & ~0x40; }
    switch (op) {
      case 0xc1: case 0x81: shape(to => { start(); begin(to, x, y); while (more()) { x = num(); y = num(); to.line(x, y); } }); break;
      case 0xe1: case 0xa1: shape(to => { start(); begin(to, x, y); while (p + 2 <= end) { x += v.getInt8(p++); y += v.getInt8(p++); to.line(x, y); } }); break;
      case 0xe5: case 0xa5: shape(to => { start(); begin(to, x, y); while (p + size * 6 <= end) { const c = [num(), num(), num(), num()]; x = num(); y = num(); to.curve(c[0], c[1], c[2], c[3], x, y); } }); break;
      case 0xc5: case 0x85: shape(to => { start(); begin(to, x, y); const q: [number, number][] = []; while (more()) q.push([num(), num()]); if (q.length === 1) { [x, y] = q[0]; to.line(x, y); return; } q.forEach(([a, c], i) => { if (i === q.length - 1) return; const last = i === q.length - 2; x = last ? q[i + 1][0] : (a + q[i + 1][0]) / 2; y = last ? q[i + 1][1] : (c + q[i + 1][1]) / 2; to.quad(a, c, x, y); }); }); break;
      case 0xe4: case 0xa4: shape(to => { start(); begin(to, x, y); const room = end - p, each = size * 4 + 4, c = Math.floor(room / each), base = p; for (let i = 0; i < c; i++) { const a = num(), d = num(); x = num(); y = num(); to.quad(a, d, x, y); } p = base + c * each; }); break;
      case 0xc6: case 0x86: shape(to => { start(); begin(to, x, y); const a = num(), c = num(), X = num(), Y = num(); to.quad(2 * a - (x + X) / 2, 2 * c - (y + Y) / 2, X, Y); x = X; y = Y; }); break;
      case 0xc7: case 0x87: { start(); const X = x, Y = y, r = times(); shape(to => { round(to, X, Y, r, 0, Math.PI * 2, 'to'); to.close(); }); x = X; y = Y; break; }
      case 0xe3: case 0xa3: shape(to => { start(); begin(to, x, y); const X = num(), Y = num(), r = times(); if (p + 8 > end) return; const a = v.getInt32(p, true) / 65536, w = v.getInt32(p + 4, true) / 65536; round(to, X, Y, r, a * Math.PI / 180, w * Math.PI / 180, 'line'); }); break;
      case 0xc0: case 0x80: { const how = all[p]; p += 2; start(); const X = x, Y = y; x = num(); y = num(); const rx = num() / 2, ry = num() / 2, into = area?.path ?? path?.p, to = into ?? new Path(m); to.rect(X, Y, x - X, y - Y, rx, ry); if (!into) pen.draw(to, { ...(how & 0x40 ? filled() : {}), ...(how & 0x20 || !(how & 0x60) ? stroke() : {}) }); x = X; y = Y; break; }
      case 0xf3: { const how = all[p]; p++; const c = v.getUint32(Math.min(p, all.length - 4), true); p += 4; const to = new Path(m); for (let i = 0; i < c && p + 4 <= end; i++) { const q = v.getUint32(p, true); p += 4; if (i) { x = num(); y = num(); } to.to(x, y); for (let j = i ? 1 : 0; j < q && more(); j++) { x = num(); y = num(); to.line(x, y); } to.close(); } pen.draw(to, { ...filled(), ...(how & 1 ? stroke() : {}) }); break; }
      case 0xc3: case 0x83: case 0xf1: case 0xb1: case 0xfef0: case 0xfeb0: {
        if (op >= 0xfe00 ? op === 0xfef0 : given) { x = num(); y = num(); } let len = end - p; if (op >= 0xfe00) { p += 2; num(); num(); num(); num(); len = v.getUint16(Math.min(p, all.length - 2), true); p += 2; }
        const t = dos(all.subarray(p, Math.min(end, p + len))).replace(/\0/g, ''), f = fonts.get(s.font), h = s.cell || (box ? Math.abs(box[3] - box[2]) / 40 : 16 / k); pen.text(mul(mul(m, move(x, y)), mul(turn(s.turn), [1, 0, 0, -1, 0, 0])), t, { size: h, fill: s.text, font: f?.name, bold: f?.bold }); if (op === 0xf1 || op === 0xb1) x += t.length * h * .5; break; }
      case 0xc2: case 0x82: { start(); const spot = () => { const r = 3 / k; pen.draw(new Path(m).to(x - r, y - r).line(x + r, y + r).to(x - r, y + r).line(x + r, y - r), { stroke: s.line, w: 0 }); }; if (given || more()) spot(); while (more()) { x = num(); y = num(); spot(); } break; }
      case 0xd6: { p += 4; const id = v.getUint32(Math.min(p, all.length - 4), true); p += 8; const a = num(), c = num(), d = num(), e = num(), i = images.get(id) ?? (images.size === 1 ? [...images.values()][0] : undefined); if (i) pen.image(i, mul(m, [d - a, 0, 0, c - e, a, e])); else odd++; break; }
      case 0x68: area = { path: new Path(m), edge: !!(all[p] & 0x40) }; break;
      case 0x60: if (area) { const a = area; area = null; if (path) path.p.d += a.path.d, path.p.empty = false; else pen.draw(a.path, { ...filled(), ...(a.edge ? stroke() : {}) }); } break;
      case 0xd0: p += 2; path = { id: v.getUint32(Math.min(p, all.length - 4), true), p: new Path(m) }; break;
      case 0x7f: if (path) { paths.set(path.id, path.p); thick.delete(path.id); path = null; } break;
      case 0x7d: (area?.path ?? path?.p)?.close(); break;
      case 0xd8: p += 2; thick.add(1); break;
      case 0xd7: case 0xd4: { p += 2; const id = v.getUint32(Math.min(p, all.length - 4), true), q = paths.get(id); if (q) pen.draw(q, op === 0xd4 ? stroke() : thick.has(id) ? { ...stroke(), stroke: s.area } : filled()); break; }
      case 0xb4: { p += 2; const q = paths.get(v.getUint32(Math.min(p, all.length - 4), true)); pen.cut(q ?? null); break; }
      case 0x3f: s = held.pop() ?? s; break;
      case 0x0a: case 0x26: { const c = op === 0x0a ? all[p] : v.getUint16(Math.min(p, all.length - 2), true); s.line = s.text = s.area = c === 0 || c === 0xff00 ? '#000000' : c === 7 && op === 0x26 || c === 0xffff ? '#ffffff' : c === 8 && op === 0x26 || c === 0xfffe ? '#000000' : rgb(color(c & 255)); break; }
      case 0xa6: case 0x14: { let how = all[p], what = 0; if (op === 0x14) { if (all[p] !== 1) break; what = all[p + 1]; how = all[p + 2]; p += 2; } const c = all[p + 1] | all[p + 2] << 8 | all[p + 3] << 16, r = how & 0x80 ? '#000000' : how & 0x40 && c < 6 ? c === 2 || c === 4 ? '#ffffff' : '#000000' : rgb(color(c)); if (!what || what === 1) s.line = r; if (!what || what === 2) s.text = r; if (!what || what === 4) s.area = r; break; }
      case 0x28: s.fill = all[p] || first.fill; break;
      case 0x18: s.type = all[p]; break;
      case 0x15: if (all[p] & 0x80) s.w = 0; else { p += 2; s.w = Math.abs(num()); } break;
      case 0x38: s.font = all[p]; break;
      case 0x33: num(); s.cell = Math.abs(num()); break;
      case 0x34: { const X = num(), Y = num(); s.turn = X || Y ? Math.atan2(Y, X) : 0; break; }
      case 0x22: { const a = [num(), num(), num(), num()]; s.arc = [a[0], a[1], a[2], a[3]]; break; }
      case 0x21: x = num(); y = num(); break;
    }
    p = end;
  }
  if (!pen.any) throw new Error('nothing drawn'); if (odd) pen.facts['Not shown'] = `${odd} ${odd === 1 ? 'picture' : 'pictures'} inside`;
  return pen.page(box && box[1] > box[0] && box[3] > box[2] ? [box[0] * k, 0, box[1] * k, (box[3] - box[2]) * k] : undefined);
}
/** Rows stand from the bottom up and are padded to four bytes, as in a Windows bitmap, but true colours are red first. */
function bitmap(i: { w: number; h: number; bits: number; d: Bytes[]; pal: Map<number, number> }): Pix | null {
  const { w, h, bits } = i, row = Math.ceil(w * bits / 32) * 4; if (!w || !h || ![1, 4, 8, 24].includes(bits) || w * h > 6e7) return null; const b = new Uint8Array(i.d.reduce((a, d) => a + d.length, 0)); let o = 0; for (const d of i.d) { b.set(d, o); o += d.length; }
  const out = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = (h - 1 - y) * row, q = (y * w + x) * 4; let c: number; if (bits === 24) c = b[r + x * 3] << 16 | b[r + x * 3 + 1] << 8 | b[r + x * 3 + 2]; else { const n = bits === 8 ? b[r + x] : b[r + (x * bits >> 3)] >> 8 - bits - (x * bits & 7) & (1 << bits) - 1; c = i.pal.get(n) ?? (bits === 1 ? n ? 0xffffff : 0 : INK[n & 15]); } out[q] = c >> 16; out[q + 1] = c >> 8; out[q + 2] = c; out[q + 3] = 255; }
  return { w, h, rgba: out };
}
