import { ascii } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { screen, type Face } from './glyphs.ts';
import { strokes, type Stroke } from './strokes.ts';

const W = 640, H = 350, EGA = [0, 1, 2, 3, 4, 5, 20, 7, 56, 57, 58, 59, 60, 61, 62, 63], ega = (v: number) => { const c = (hi: number, lo: number) => (v >> hi & 1) * 0xaa + (v >> lo & 1) * 0x55; return c(2, 5) << 16 | c(1, 4) << 8 | c(0, 3); };
const FILL = ['0000000000000000', 'ffffffffffffffff', 'ffff0000ffff0000', '0102040810204080', 'e0c183070e1c3870', 'f0783c1e0f87c3e1', 'a5d269b45a2d964b', 'ff888888ff888888', '8142241818244281', 'cc33cc33cc33cc33', '8000080080000800', '8800220088002200'].map(s => s.match(/../g)!.map(h => parseInt(h, 16)));
const LINE = [0xffff, 0xcccc, 0xfc78, 0xf8f8];
// How far each scalable font reaches: top and baseline for sizes 1 to 10.
const REACH: Record<number, number[][]> = { 1: [[6, 18], [6, 20], [8, 23], [10, 31], [13, 41], [16, 51], [20, 62], [25, 77], [30, 93], [40, 124]], 2: [[2, 5], [2, 6], [2, 6], [3, 9], [4, 12], [5, 15], [6, 18], [7, 22], [9, 27], [12, 36]], 3: [[7, 19], [7, 21], [9, 24], [11, 32], [14, 42], [18, 53], [22, 64], [28, 80], [33, 96], [44, 128]], 5: [[10, 22], [10, 24], [12, 27], [16, 37], [21, 49], [26, 61], [32, 74], [40, 92], [48, 111], [63, 147]], 6: [[9, 21], [9, 23], [11, 26], [14, 35], [18, 46], [23, 58], [28, 70], [35, 87], [42, 105], [56, 140]], 7: [[5, 17], [5, 19], [7, 22], [9, 30], [12, 40], [15, 50], [19, 61], [24, 77], [29, 92], [39, 123]], 8: [[8, 20], [8, 22], [10, 25], [13, 34], [17, 45], [22, 57], [27, 69], [34, 86], [41, 104], [54, 139]], 9: [[7, 32], [7, 35], [9, 40], [12, 54], [16, 72], [20, 96], [25, 109], [31, 136], [38, 164], [51, 219]], 10: [[11, 35], [13, 39], [14, 44], [19, 59], [27, 79], [33, 99], [39, 119], [49, 149], [59, 179], [79, 239]] };
const TYPE = ['', 'timesrb', 'futural', 'futural', 'gothiceng', 'scriptc', 'futural', 'timesr', 'timesr', 'futuram', 'timesrb'] as const;

interface Pic { w: number; h: number; px: Uint8Array }
/** A picture as the drawing program kept it: four planes, row by row. */
export function icon(b: Bytes): Pic { const w = (b[0] | b[1] << 8) + 1, h = (b[2] | b[3] << 8) + 1, s = (w + 7) >> 3; if (w > 2048 || h > 2048 || 4 + s * 4 * h > b.length) throw new Error('not an icon'); const px = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let p = 0; p < 4; p++) { const o = 4 + (y * 4 + p) * s; for (let x = 0; x < w; x++) if (b[o + (x >> 3)] >> 7 - (x & 7) & 1) px[y * w + x] |= 8 >> p; } return { w, h, px }; }
export function iconView(b: Bytes): Opened { const p = icon(b); if (b.length > 4 + ((p.w + 7) >> 3) * 4 * p.h + 16) throw new Error('not an icon'); const rgba = new Uint8Array(p.w * p.h * 4); p.px.forEach((c, i) => { const v = ega(EGA[c]); rgba.set([v >> 16, v >> 8 & 255, v & 255, 255], i * 4); }); return { view: { kind: 'image', w: p.w, h: p.h, rgba, pixelated: true }, facts: { Dimensions: `${p.w} × ${p.h}` } }; }

class Board {
  px = new Uint8Array(W * H); pal = EGA.slice(); c = 15; x = 0; y = 0; vx = 0; vy = 0; vX = W - 1; vY = H - 1; mode = 0; dash = 0xffff; thick = 1; fc = 15; fp = FILL[1]; font = 0; up = false; size = 1; budget = 6e7; clip: Pic | null = null;
  readonly small: Face; readonly type: ((c: number) => Stroke | undefined)[]; constructor(small: Face, type: ((c: number) => Stroke | undefined)[]) { this.small = small; this.type = type; }
  dot(x: number, y: number, c: number, xor = false) { x += this.vx; y += this.vy; if (x < this.vx || y < this.vy || x > this.vX || y > this.vY) return; if (--this.budget < 0) throw new Error('too much to draw'); const i = y * W + x; this.px[i] = xor ? this.px[i] ^ c : c; }
  tint(x: number, y: number) { this.dot(x, y, this.fp[(y + this.vy) & 7] >> 7 - ((x + this.vx) & 7) & 1 ? this.fc : 0); }
  span(x0: number, x1: number, y: number) { for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) this.tint(x, y); }
  line(x0: number, y0: number, x1: number, y1: number, c = this.c, thick = this.thick, dash = this.dash, xor = this.mode === 1) {
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx - dy, n = 0; const flat = dx >= dy;
    for (;;) { if (dash >> 15 - (n & 15) & 1) { this.dot(x0, y0, c, xor); if (thick === 3) if (flat) { this.dot(x0, y0 - 1, c, xor); this.dot(x0, y0 + 1, c, xor); } else { this.dot(x0 - 1, y0, c, xor); this.dot(x0 + 1, y0, c, xor); } } n++; if (x0 === x1 && y0 === y1 || n > 4000) break; const q = 2 * e; if (q > -dy) { e -= dy; x0 += sx; } if (q < dx) { e += dx; y0 += sy; } }
  }
  poly(p: [number, number][], close: boolean) { for (let i = 1; i < p.length; i++) this.line(...p[i - 1], ...p[i]); if (close && p.length > 2) this.line(...p[p.length - 1], ...p[0]); }
  solid(p: [number, number][]) { let a = H, z = 0; for (const [, y] of p) { a = Math.min(a, y); z = Math.max(z, y); } for (let y = Math.max(0, a); y <= Math.min(H - 1, z); y++) { const xs: number[] = []; for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; if (y0 === y1) continue; if (y >= Math.min(y0, y1) && y < Math.max(y0, y1)) xs.push(x0 + (y - y0) * (x1 - x0) / (y1 - y0)); } xs.sort((m, n) => m - n); for (let i = 0; i + 1 < xs.length; i += 2) this.span(Math.round(xs[i]), Math.round(xs[i + 1]), y); } }
  arc(x: number, y: number, a: number, z: number, rx: number, ry: number): [number, number][] { if (z < a) z += 360; const n = Math.max(8, Math.ceil((z - a) / 360 * Math.min(400, (rx + ry) * 2.2 + 12))), out: [number, number][] = []; for (let i = 0; i <= n; i++) { const t = (a + (z - a) * i / n) * Math.PI / 180, q: [number, number] = [Math.round(x + Math.cos(t) * rx), Math.round(y - Math.sin(t) * ry)], l = out[out.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) out.push(q); } return out; }
  /** Curves are never dashed. */
  dashless(f: () => void) { const d = this.dash; this.dash = 0xffff; f(); this.dash = d; }
  bar(x0: number, y0: number, x1: number, y1: number) { for (let y = Math.min(y0, y1); y <= Math.min(H, Math.max(y0, y1)); y++) this.span(Math.min(x0, x1), Math.max(x0, x1), y); }
  flat(x0: number, y0: number, x1: number, y1: number, c: number) { for (let y = Math.max(0, y0); y <= Math.min(H, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W, x1); x++) this.dot(x, y, c); }
  flood(x: number, y: number, edge: number) {
    x += this.vx; y += this.vy; if (x < this.vx || y < this.vy || x > this.vX || y > this.vY || this.px[y * W + x] === edge) return; const seen = new Uint8Array(W * H), todo = [y * W + x]; seen[y * W + x] = 1;
    while (todo.length) { const i = todo.pop()!, X = i % W, Y = i / W | 0; for (const [q, r] of [[X - 1, Y], [X + 1, Y], [X, Y - 1], [X, Y + 1]]) { if (q < this.vx || r < this.vy || q > this.vX || r > this.vY) continue; const j = r * W + q; if (!seen[j] && this.px[j] !== edge) { seen[j] = 1; todo.push(j); } } }
    for (let i = 0; i < seen.length; i++) if (seen[i]) { const X = i % W, Y = i / W | 0; this.px[i] = this.fp[Y & 7] >> 7 - (X & 7) & 1 ? this.fc : 0; }
  }
  scale(): [number, number, number] { const r = (REACH[this.font === 4 ? 3 : this.font] ?? REACH[1])[Math.min(9, Math.max(0, this.size - 1))], k = (r[1] - r[0]) / 21; return [this.font === 3 ? k * .82 : this.font === 9 || this.font === 10 ? k * .9 : this.font === 5 ? k : k * .9, k, r[1]]; }
  width(t: string) { if (!this.font || !this.type[this.font]) return t.length * 8 * Math.max(1, this.size); const [k] = this.scale(); let n = 0; for (const c of t) n += Math.round((this.type[this.font](c.charCodeAt(0))?.adv ?? 16) * k); return n; }
  high() { return this.font && this.type[this.font] ? this.scale()[2] : 8 * Math.max(1, this.size); }
  text(x: number, y: number, t: string, c = this.c) {
    const xor = this.mode === 1; if (!this.font || !this.type[this.font]) { const s = Math.max(1, Math.min(20, this.size)), total = t.length * 8 * s; for (let i = 0; i < t.length; i++) { const g = this.small.glyph(t.charCodeAt(i) & 255); for (let r = 0; r < 8 * s; r++) for (let q = 0; q < 8 * s; q++) if (this.small.bits[g + (r / s | 0)] >> 7 - (q / s | 0) & 1) if (this.up) this.dot(x + r, y + total - 1 - i * 8 * s - q, c, xor); else this.dot(x + i * 8 * s + q, y + r, c, xor); } }
    else { const [kx, ky, base] = this.scale(), at = this.type[this.font], total = this.width(t); let n = 0; for (const ch of t) { const g = at(ch.charCodeAt(0)); if (!g) { n += Math.round(16 * kx); continue; } for (const l of g.lines) for (let i = 1; i < l.length; i++) { const p = (q: [number, number]): [number, number] => { const X = n + Math.round(q[0] * kx), Y = base + Math.round((q[1] - 22) * ky); return this.up ? [x + Y, y + total - X] : [x + X, y + Y]; }; this.line(...p(l[i - 1]), ...p(l[i]), c, 1, 0xffff); } n += Math.round(g.adv * kx); } }
    if (this.up) y -= this.width(t); else x += this.width(t); this.x = x; this.y = y;
  }
  take(x0: number, y0: number, x1: number, y1: number): Pic { const w = Math.min(W, Math.abs(x1 - x0) + 1), h = Math.min(H, Math.abs(y1 - y0) + 1), px = new Uint8Array(w * h); x0 = Math.min(x0, x1); y0 = Math.min(y0, y1); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = this.px[(y + y0) * W + x + x0] ?? 0; return { w, h, px }; }
  stamp(p: Pic, x: number, y: number, mode: number) { for (let r = 0; r < p.h; r++) for (let q = 0; q < p.w; q++) { const X = x + q, Y = y + r; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const i = Y * W + X, c = p.px[r * p.w + q]; this.px[i] = mode === 1 ? this.px[i] ^ c : mode === 2 ? this.px[i] | c : mode === 3 ? this.px[i] & c : mode === 4 ? ~c & 15 : c; } }
}

export async function rip(input: Input): Promise<Opened> {
  const all = ascii(input.bytes).replace(/\x1a[\s\S]*$/, ''); const lines = all.replace(/\\\r?\n/g, '').split(/\r?\n/); let n = 0; const type = await Promise.all(TYPE.map(t => t ? strokes(t) : Promise.resolve(() => undefined))), b = new Board(await screen('vga8'), type), missing = new Set<string>();
  let style = { w: 0, h: 0, at: 2, flags: 0, bevel: 0, fore: 15, back: 8, bright: 15, dark: 8, face: 7, f2: 0, line: 15, corner: 7 };
  const load = async (name: string): Promise<Pic | null> => { name = name.trim(); if (!name || /[\\/]/.test(name)) return null; for (const f of /\.\w+$/.test(name) ? [name] : [`${name}.ICN`, `${name}.icn`]) { const d = await input.sibling(f) ?? await input.sibling(f.toLowerCase()); if (d) try { return icon(d); } catch { return null; } } missing.add(name.toUpperCase()); return null; };
  for (const raw of lines) {
    const s = raw.search(/(^|[\x01\x02]|!)[!\x01\x02]?\|/); if (s < 0 || !/[!\x01\x02]\|/.test(raw)) continue; const body = raw.slice(raw.search(/[!\x01\x02]\|/) + 1);
    for (const cmd of body.replace(/\\\\/g, '\x03').replace(/\\\|/g, '\x04').replace(/\\!/g, '!').split('|')) {
      if (!cmd) continue; const t = cmd.replace(/\x03/g, '\\').replace(/\x04/g, '|'); let i = 0, level = 0; if (/^[1-9]/.test(t)) { level = +t[0]; i = 1; } const k = t[i++]; if (k === undefined) continue; const num = (w: number) => { const v = parseInt(t.slice(i, i + w), 36); i += w; return Number.isFinite(v) ? v : 0; }, two = () => num(2), rest = () => t.slice(i);
      n++;
      if (!level) switch (k) {
        case 'v': { const [x0, y0, x1, y1] = [two(), two(), two(), two()]; if (!x0 && !y0 && !x1 && !y1) break; b.vx = Math.min(x0, x1, W - 1); b.vy = Math.min(y0, y1, H - 1); b.vX = Math.min(W - 1, Math.max(x0, x1)); b.vY = Math.min(H - 1, Math.max(y0, y1)); break; }
        case '*': b.px.fill(0); b.pal = EGA.slice(); b.vx = b.vy = 0; b.vX = W - 1; b.vY = H - 1; b.c = 15; b.x = b.y = 0; b.mode = 0; b.dash = 0xffff; b.thick = 1; b.fc = 15; b.fp = FILL[1]; b.font = 0; b.size = 1; b.up = false; break;
        case 'E': for (let y = b.vy; y <= b.vY; y++) b.px.fill(0, y * W + b.vx, y * W + b.vX + 1); break; case 'e': break;
        case 'c': b.c = two() & 15; break; case 'Q': for (let q = 0; q < 16; q++) b.pal[q] = two() & 63; break; case 'a': { const q = two() & 15; b.pal[q] = two() & 63; break; } case 'W': b.mode = two(); break;
        case 'm': b.x = two(); b.y = two(); break; case 'T': b.text(b.x, b.y, rest()); break; case '@': { const x = two(), y = two(); b.text(x, y, rest()); break; } case 'Y': b.font = Math.min(10, two()); b.up = two() === 1; b.size = Math.max(1, two()); break;
        case 'X': b.dot(two(), two(), b.c); break; case 'L': b.line(two(), two(), two(), two()); break; case 'R': { const [x0, y0, x1, y1] = [two(), two(), two(), two()]; b.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true); break; } case 'B': b.bar(two(), two(), two(), two()); break;
        case 'C': { const x = two(), y = two(), r = two(); b.dashless(() => b.poly(b.arc(x, y, 0, 360, r, r * .775), false)); break; } case 'O': case 'V': { const x = two(), y = two(), a = two(), z = two(), rx = two(), ry = two(); b.dashless(() => b.poly(b.arc(x, y, a, z, rx, ry), false)); break; } case 'A': { const x = two(), y = two(), a = two(), z = two(), r = two(); b.dashless(() => b.poly(b.arc(x, y, a, z, r, r * .775), false)); break; }
        case 'o': { const x = two(), y = two(), rx = two(), ry = two(), p = b.arc(x, y, 0, 360, rx, ry); b.solid(p); b.dashless(() => b.poly(p, true)); break; }
        case 'I': case 'i': { const x = two(), y = two(), a = two(), z = two(), rx = two(), ry = k === 'i' ? two() : rx * .775, p: [number, number][] = [[x, y], ...b.arc(x, y, a, z, rx, ry)]; b.solid(p); b.dashless(() => b.poly(p, true)); break; }
        case 'Z': { const p = Array.from({ length: 4 }, () => [two(), two()] as [number, number]), c = Math.min(200, Math.max(1, two())), o: [number, number][] = []; for (let q = 0; q <= c; q++) { const u = q / c, v = 1 - u, f = (j: 0 | 1) => Math.round(v ** 3 * p[0][j] + 3 * v * v * u * p[1][j] + 3 * v * u * u * p[2][j] + u ** 3 * p[3][j]); o.push([f(0), f(1)]); } b.poly(o, false); break; }
        case 'P': case 'p': case 'l': { const c = Math.min(600, two()), p: [number, number][] = []; for (let q = 0; q < c && i + 4 <= t.length; q++) p.push([two(), two()]); if (p.length < 2) break; if (k === 'p') b.solid(p); b.poly(p, k !== 'l'); break; }
        case 'F': b.flood(two(), two(), two() & 15); break; case '=': { const q = two(), u = num(4), h = two(); b.dash = q === 4 ? u & 0xffff : LINE[q] ?? 0xffff; b.thick = h === 3 ? 3 : 1; break; } case 'S': { const q = two(); b.fp = FILL[q] ?? FILL[1]; b.fc = two() & 15; break; } case 's': b.fp = Array.from({ length: 8 }, () => two() & 255); b.fc = two() & 15; break;
        case '#': case '$': case 'w': case 'g': case 'H': case '>': break; default: n--;
      } else if (level === 1) switch (k) {
        case 'C': b.clip = b.take(two(), two(), two(), two()); break; case 'P': { const x = two(), y = two(), m = two(); if (b.clip) b.stamp(b.clip, x, y, m); break; } case 'I': { const x = two(), y = two(), m = two(), c = num(1); i += 2; const p = await load(rest()); if (p) { b.stamp(p, x, y, m); if (c) b.clip = p; } break; } case 'G': { const x0 = two(), y0 = two(), x1 = two(), y1 = two(); i += 2; b.stamp(b.take(x0, y0, x1, y1), Math.min(x0, x1), two(), 0); break; }
        case 'B': { style = { w: two(), h: two(), at: two(), flags: num(4), bevel: two(), fore: two(), back: two(), bright: two(), dark: two(), face: two(), f2: (two(), two()), line: two(), corner: two() }; break; }
        case 'U': await button(b, style, [two(), two(), two(), two()], two(), (i += 2, rest()), load); break;
        default: }
    }
  }
  if (n < 3) throw new Error('no RIP drawing'); const rgba = new Uint8Array(W * H * 4), pal = b.pal.map(ega); for (let i = 0; i < W * H; i++) { const c = pal[b.px[i] & 15]; rgba[i * 4] = c >> 16; rgba[i * 4 + 1] = c >> 8; rgba[i * 4 + 2] = c; rgba[i * 4 + 3] = 255; }
  return { view: { kind: 'image', w: W, h: H, rgba, aspect: .7292 }, facts: { Commands: n, Missing: missing.size ? `${missing.size} icon ${missing.size > 1 ? 'files' : 'file'}` : undefined }, also: [{ name: 'Source', view: { kind: 'text', text: ascii(input.bytes), lang: 'text' } }] };
}

type Style = { w: number; h: number; at: number; flags: number; bevel: number; fore: number; back: number; bright: number; dark: number; face: number; f2: number; line: number; corner: number };
async function button(b: Board, s: Style, [x0, y0, x1, y1]: number[], key: number, text: string, load: (n: string) => Promise<Pic | null>) {
  const [file, label = ''] = text.split('<>'), f = s.flags, one = (xa: number, ya: number, xb: number, yb: number, c: number) => b.line(xa, ya, xb, yb, c & 15, 1, 0xffff, false); if (s.w && s.h) { x1 = x0 + s.w - 1; y1 = y0 + s.h - 1; }
  const pic = f & 128 ? await load(file) : f & 1 ? b.clip : null; if (pic) { x1 = x0 + pic.w - 1; y1 = y0 + pic.h - 1; b.stamp(pic, x0, y0, 0); } else if (f & 256) b.flat(x0, y0, x1, y1, s.face & 15); else if (x1 <= x0) return; const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (f & 512) for (let i = 1; i <= Math.min(40, s.bevel); i++) { one(x0 - i, y0 - i, x1 + i, y0 - i, s.bright); one(x0 - i, y0 - i, x0 - i, y1 + i, s.bright); one(x0 - i, y1 + i, x1 + i, y1 + i, s.dark); one(x1 + i, y0 - i, x1 + i, y1 + i, s.dark); b.dot(x0 - i, y0 - i, s.corner & 15); b.dot(x1 + i, y0 - i, s.corner & 15); b.dot(x0 - i, y1 + i, s.corner & 15); b.dot(x1 + i, y1 + i, s.corner & 15); }
  if (f & 8) { const r = [[11, 1, 1], [24, 3, 2], [39, 4, 3], [74, 6, 5], [149, 7, 5], [199, 8, 6], [249, 10, 7], [299, 11, 8], [9999, 13, 9]].find(q => h <= q[0])!, X0 = x0 + r[1], Y0 = y0 + r[2], X1 = x1 - r[1], Y1 = y1 - r[2]; for (const [d, c] of [[1, s.bright], [0, s.dark]]) { one(X0 + d, Y0 + d, X1 - 1 + d, Y0 + d, c); one(X0 + d, Y0 + d, X0 + d, Y1 - 1 + d, c); one(X0 + d, Y1 - 1 + d, X1 - 1 + d, Y1 - 1 + d, c); one(X1 - 1 + d, Y0 + d, X1 - 1 + d, Y1 - 1 + d, c); } }
  if (f & 32768) { one(x0, y0, x1, y0, s.dark); one(x0, y0, x0, y1, s.dark); one(x0, y1, x1, y1, s.bright); one(x1, y0, x1, y1, s.bright); }
  const e = f & 512 ? s.bevel : 0; if (f & 16) { const a = x0 - e - 1, c = y0 - e - 1, d = x1 + e + 1, g = y1 + e + 1; one(a, c, d, c, 0); one(a, c, a, g, 0); one(a, g, d, g, 0); one(d, c, d, g, 0); one(a - 1, c - 1, d + 1, c - 1, s.dark); one(a - 1, c - 1, a - 1, g + 1, s.dark); one(a - 1, g + 1, d + 1, g + 1, s.bright); one(d + 1, c - 1, d + 1, g + 1, s.bright); }
  if (f & 64) { b.clip = b.take(x0 - e, y0 - e, x1 + e, y1 + e); s.flags = f & ~(128 | 256 | 8 | 512 | 64 | 32768) | 1; }
  if (!label) return; const up = b.up, xx = b.x, yy = b.y, mode = b.mode; b.up = false; b.mode = 0; const tw = b.width(label), th = b.high(), top = b.font ? b.scale()[2] - Math.round(21 * b.scale()[1]) : 0, mid = s.f2 & 8 ? x0 + 4 : s.f2 & 16 ? x1 - tw - 4 : x0 + Math.round((w - tw) / 2), cy = y0 + Math.round((h - th - top) / 2);
  const [tx, ty] = s.at === 0 ? [mid, y0 - e - th - 4] : s.at === 1 ? [x0 - e - tw - 6, cy] : s.at === 3 ? [x1 + e + 6, cy] : s.at === 4 ? [mid, y1 + e + 4] : [mid, cy]; if (f & 32) b.text(tx + 1, ty + 1, label, s.back & 15); b.text(tx, ty, label, s.fore & 15);
  const q = key && key < 255 ? label.toUpperCase().indexOf(String.fromCharCode(key).toUpperCase()) : -1; if (q >= 0 && (f & 1024)) { const a = tx + b.width(label.slice(0, q)), c = b.width(label[q]); if (f & 2048) one(a, ty + th + 1, a + c - 2, ty + th + 1, s.line); if (s.f2 & 2) b.text(a, ty, label[q], s.line & 15); } b.up = up; b.x = xx; b.y = yy; b.mode = mode;
}
