// Jw_cad, the free drawing program much of Japan builds with: drawings (jww, jwc) and symbols (jws, jwk).
import { Reader, ascii, inflate } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { arc, at, canvas, dash, mapped, mul, move, PAPER, type Path, poly, rgb, Sheet, turn } from './draw.ts';
import { em } from './letters.ts';
import { href } from './picture.ts';

const sjis = new TextDecoder('shift_jis'), FONT = "'MS Gothic', 'Osaka-Mono', 'Hiragino Sans', 'Noto Sans Mono CJK JP', 'Noto Sans CJK JP', 'IPAGothic', monospace", MINCHO = "'MS Mincho', 'Hiragino Mincho ProN', 'Noto Serif CJK JP', serif";
const INK = ['#ffffff', '#00c0c0', '#000000', '#00c000', '#c0c000', '#c000c0', '#0000ff', '#008080', '#ff0080', '#ff80ff', '#808080'];
/** Drawn, gap ... in millimetres on paper. */
const DASH: number[][] = [[], [], [1.25, -1.25], [2.5, -2.5], [4, -1.5], [7.5, -1.25, 1.25, -1.25], [12.5, -2, 2, -2], [7.5, -1.25, 1.25, -1.25, 1.25, -1.25], [12.5, -2, 2, -2, 2, -2], [0, -2]];
const SIZE: Record<number, [number, number]> = { 0: [1189, 841], 1: [841, 594], 2: [594, 420], 3: [420, 297], 4: [297, 210], 8: [1682, 1189], 9: [2378, 1682], 10: [3364, 2378], 11: [4756, 3364], 12: [10000, 7073], 13: [50000, 35366], 14: [100000, 70732] };

interface Base { t: string; group: number; style: number; pen: number; width: number; layer: number; glayer: number; flag: number }
interface Ent extends Base { n: number[]; s?: string; font?: string; kids?: Ent[]; color?: number }
interface Def { id: number; name: string; ents: Ent[] }

/** The lists that Windows programs of the time wrote: each class is named once and pointed to after that. */
class Archive {
  r: Reader; ver: number; map: string[] = ['']; left = 3e6; broken = false;
  constructor(r: Reader, ver: number) { this.r = r; this.ver = ver; }
  str(): string { const r = this.r; let n = r.u8(); if (n === 0xff) { n = r.u16(); if (n === 0xfffe) { n = r.u8(); if (n === 0xff) n = r.u16(); if (n === 0xffff) n = r.u32(); return new TextDecoder('utf-16le').decode(r.bytes(n * 2)); } if (n === 0xffff) n = r.u32(); } return sjis.decode(r.bytes(n)); }
  count() { const n = this.r.u16(); return n === 0xffff ? this.r.u32() : n; }
  kind(): string {
    const r = this.r, t = r.u16(); if (t === 0) return ''; if (t === 0xffff) { r.skip(2); const n = r.str(r.u16()); this.map.push(n); this.map.push(''); return n; }
    const big = t === 0x7fff ? r.u32() : 0, i = big ? big & 0x7fffffff : t & 0x7fff; if (big ? !(big & 0x80000000) : !(t & 0x8000)) throw new Error('damaged'); const n = this.map[i]; if (!n) throw new Error('damaged'); this.map.push(''); return n;
  }
  base(t: string): Ent { const r = this.r; return { t, group: r.u32(), style: r.u8(), pen: r.u16(), width: this.ver >= 351 ? r.u16() : 0, layer: r.u16(), glayer: r.u16(), flag: r.u16(), n: [] }; }
  line() { const e = this.base('CDataSen'); e.n = this.f(4); return e; } f(n: number) { const o: number[] = []; for (let i = 0; i < n; i++) o.push(this.r.f64()); return o; }
  point() { const e = this.base('CDataTen'); e.n = this.f(2); e.n.push(this.r.u32()); if (e.style === 100) e.n.push(this.r.u32(), ...this.f(2)); return e; }
  text() { const e = this.base('CDataMoji'); e.n = this.f(4); e.n.push(this.r.u32(), ...this.f(4)); e.font = this.str(); e.s = this.str(); return e; }
  one(): Ent | Def | null {
    const t = this.kind(), r = this.r; if (!t) return null; if (--this.left < 0) throw new Error('damaged');
    if (t === 'CDataSen') return this.line(); if (t === 'CDataTen') return this.point(); if (t === 'CDataMoji') return this.text();
    if (t === 'CDataEnko') { const e = this.base(t); e.n = this.f(7); e.n.push(r.u32()); return e; }
    if (t === 'CDataSolid') { const e = this.base(t); e.n = this.f(8); if (e.pen === 10) e.color = r.u32(); return e; }
    if (t === 'CDataBlock') { const e = this.base(t); e.n = this.f(5); e.n.push(r.u32()); return e; }
    if (t === 'CDataSunpou') { const e = this.base(t); e.kids = [this.line(), this.text()]; if (this.ver >= 420) { r.skip(2); e.kids.push(this.line(), this.line(), this.point(), this.point(), this.point(), this.point()); } return e; }
    if (t === 'CDataList') { this.base(t); const id = r.u32(); r.skip(8); const name = this.str(); return { id, name, ents: this.list() as Ent[] }; }
    throw new Error(`unknown ${t}`);
  }
  list(): (Ent | Def)[] { const n = this.count(), o: (Ent | Def)[] = []; for (let i = 0; i < n; i++) { try { const e = this.one(); if (e) o.push(e); } catch (x) { if (!o.length) throw x; this.broken = true; break; } if (this.broken) break; } return o; }
}
interface Scene { ents: Ent[]; defs: Map<number, Ent[]>; ink: (pen: number) => string; dash: (style: number) => number[]; hidden: (g: number, l: number) => boolean; paper?: [number, number]; pics: Map<string, string>; scales?: number[]; memo?: string; missed: number }
const bgr = (n: number) => rgb(n & 255, n >> 8 & 255, n >> 16 & 255);

function draw(s: Scene): { sheet: Sheet; solids: number } {
  const on = new Sheet(); let count = 0, solids = 0; const inkOf = (e: Ent) => { const c = s.ink(e.pen); return c === '#ffffff' ? '#000000' : c; };
  const put = (p: Path, e: Ent, m: Parameters<typeof mapped>[1]) => { const d = s.dash(e.style); if (d.length) p = dash(mapped(p, m), d); else p = mapped(p, m); on.line(p, inkOf(e), e.width > 20 && e.width < 3000 ? e.width / 100 : 0); };
  const go = (ents: Ent[], m: Parameters<typeof mapped>[1], depth: number) => { for (const e of ents) {
    if (++count > 2e6) throw new Error('This drawing is too big to show.'); if (s.hidden(e.glayer, e.layer)) continue; const n = e.n; if (n.some(v => !Number.isFinite(v))) continue;
    if (e.t === 'CDataSen') put([0, n[0], n[1], 1, n[2], n[3]], e, m);
    else if (e.t === 'CDataEnko') { const full = n[7] || Math.abs(n[4]) >= 2 * Math.PI - 1e-9; put(arc(n[0], n[1], n[2], n[2] * (n[6] || 1), n[5], full ? 0 : n[3], full ? 2 * Math.PI : n[4]), e, m); }
    else if (e.t === 'CDataTen') { const [x, y] = at(m, n[0], n[1]); if (e.style === 100) mark(on, n[3], mul(m, mul(move(n[0], n[1]), turn(n[4]))), n[5] || 1, inkOf(e)); else if (n[2]) on.line(arc(x, y, .6, .6, 0, 0, 2 * Math.PI), inkOf(e)); else on.fill(arc(x, y, .35, .35, 0, 0, 2 * Math.PI), inkOf(e), false); }
    else if (e.t === 'CDataSolid') { solids++; const c = e.pen === 10 && e.color !== undefined ? bgr(e.color) : inkOf(e); if (e.style < 101) { const p = [n[0], n[1], n[4], n[5], n[6], n[7], n[2], n[3]]; on.fill(mapped(poly(p, true), m), c, false); } else round(on, e, m, c); }
    else if (e.t === 'CDataMoji') words(on, e, m, inkOf(e), s);
    else if (e.t === 'CDataSunpou') go((e.kids ?? []).filter((k, i) => i < 2 || k.n.some(v => v !== 0)).map(k => ({ ...k, glayer: e.glayer, layer: e.layer })), m, depth);
    else if (e.t === 'CDataBlock' && depth < 12) { const d = s.defs.get(n[5]); if (d) go(d, mul(m, mul(mul(move(n[0], n[1]), turn(n[4])), [n[2] || 1, 0, 0, n[3] || 1, 0, 0])), depth + 1); }
  } }; go(s.ents, [1, 0, 0, 1, 0, 0], 0); return { sheet: on, solids };
}
function mark(on: Sheet, code: number, m: Parameters<typeof mapped>[1], k: number, c: string) { const p: Path = code === 1 || code === 11 ? [0, 0, 0, 1, -3 * k, .8 * k, 0, 0, 0, 1, -3 * k, -.8 * k] : [0, -k, 0, 1, k, 0, 0, 0, -k, 1, 0, k]; on.line(mapped(p, m), c); }
function round(on: Sheet, e: Ent, m: Parameters<typeof mapped>[1], c: string) {
  const [x, y, r, flat, tilt, from, sweep, kind] = e.n, f = flat || 1, all = Math.abs(sweep) >= 2 * Math.PI - 1e-6;
  if (e.style === 101) { if (kind === 100) on.fill(mapped(arc(x, y, r, r * f, tilt, 0, 2 * Math.PI), m), c); else { const p = arc(x, y, r, r * f, tilt, from, sweep); if (kind === 0) p.push(1, x, y, 3); else if (kind === 5) p.push(3); else { const a = from, b = from + sweep, h = sweep / 2, q = r / Math.cos(h), mid = (a + b) / 2, C = Math.cos(tilt), S = Math.sin(tilt), X = q * Math.cos(mid), Y = q * f * Math.sin(mid); p.push(1, x + X * C - Y * S, y + X * S + Y * C, 3); } on.fill(mapped(p, m), c); } }
  else if (e.style === 105 || e.style === 106) { const q = kind, qf = e.style === 106 ? (r * f - (r - q)) / (q || 1) : f; if (all) on.fill(mapped([...arc(x, y, r, r * f, tilt, 0, 2 * Math.PI), ...arc(x, y, q, q * qf, tilt, 0, 2 * Math.PI)], m), c); else { const p = arc(x, y, r, r * f, tilt, from, sweep); arc(x, y, q, q * qf, tilt, from + sweep, -sweep, p, true); p.push(3); on.fill(mapped(p, m), c); } }
  else if (e.style === 111) on.line(mapped(kind === 100 ? arc(x, y, r, r * f, tilt, 0, 2 * Math.PI) : arc(x, y, r, r * f, tilt, from, sweep), m), c);
}
function words(on: Sheet, e: Ent, m: Parameters<typeof mapped>[1], c: string, s: Scene) {
  const [x, y, X, Y, , w, h] = e.n, t = e.s ?? ''; if (!t) return; const rot = Math.atan2(Y - y, X - x);
  if (t.startsWith('^@BM')) { const a = t.slice(4).split(','), name = a[0].replace(/^%temp%/i, '').split(/[\\/]/).pop()!.toLowerCase(), pic = s.pics.get(name), iw = +a[1], ih = +a[2]; if (pic && iw > 0 && ih > 0) on.image(pic, mul(m, mul(mul(move(x, y), turn((+a[5] || 0) * Math.PI / 180)), [iw, 0, 0, ih, 0, 0]))); else s.missed++; return; }
  // Small marks inside a line: ^u raises, ^d lowers, ^c and friends pile letters up. The words stay, the marks go.
  const plain = t.replace(/\^[udcbtwno](?=.)/g, ''), n = [...plain].reduce((a, ch) => a + (/[\x20-\x7e\uff61-\uff9f]/.test(ch) ? .5 : 1), 0) || 1, len = Math.hypot(X - x, Y - y) || n * (w || h), size = h || w || 2.5; if (e.flag & 0x20 && e.t === 'CDataMoji' && !/[\x20-\x7e]/.test(plain)) { [...plain].forEach((ch, i, all) => on.words({ s: ch, m: mul(m, mul(mul(move(x, y), turn(rot)), [0, size, -size, 0, (i + .85) * len / all.length, 0])), font: FONT, color: c }, 1)); return; }
  const real = [...plain].reduce((a, ch) => a + (/[\x20-\x7e\uff61-\uff9f]/.test(ch) ? .5 : em(ch) > .9 ? 1 : 1), 0) || 1, k = len / (real * size); on.words({ s: plain, m: mul(m, mul(mul(move(x, y), turn(rot)), [size * k, 0, 0, size, 0, size * .13])), font: /明朝|mincho/i.test(e.font ?? '') ? MINCHO : FONT, length: real, color: c }, real);
}

/** 32 dots of a pattern into lengths. */
function pattern(bits: number, unit: number, pitch: number): number[] { unit = Math.min(32, unit); if (unit < 2 || !pitch || bits === 0 || (bits >>> 0) === 0xffffffff) return []; const o: number[] = []; for (let i = unit - 1; i >= 0; i--) { const b = bits >>> i & 1; if (o.length && (o[o.length - 1] > 0) === !!b) o[o.length - 1] += b ? 1 : -1; else o.push(b ? 1 : -1); } if (o.length > 1 && o[0] < 0) o.push(o.shift()!); if (o.length < 2) return []; if (o.length & 1) { o[0] += o.pop()!; } const k = pitch * .0847; return o.map(v => v * k); }

async function jww(b: Bytes): Promise<Scene> {
  const r = new Reader(b, true, 8), ver = r.u32(), A = new Archive(r, ver), pens = INK.slice(), scales: number[] = [], state: number[] = [], gstate: number[] = [], lines = new Map<number, number[]>(); let paper = 3, memo = '', ok = false; const d = (n: number) => { for (let i = 0; i < n; i++) r.f64(); }, w = (n: number) => r.skip(4 * n);
  try {
    memo = A.str(); paper = r.u32(); w(1); for (let g = 0; g < 16; g++) { gstate.push(r.u32()); w(1); scales.push(r.f64()); w(1); for (let l = 0; l < 16; l++) { state.push(r.u32()); w(1); } }
    w(14 + 5 + 1 + 1); d(3); w(2); d(5); for (let i = 0; i < 272; i++) A.str(); d(2); w(1); d(1); if (ver >= 300) d(2); w(1); d(6); for (let i = 0; i < (ver >= 300 ? 8 : 4); i++) { d(3); if (ver >= 300) w(1); } if (ver >= 300) { d(3); w(1); d(3); w(1); } d(11);
    for (let i = 0; i < 10; i++) { const c = r.u32(); w(1); if (i) pens[i] = bgr(c); } for (let i = 0; i < 10; i++) { w(2); d(1); } for (let i = 2; i < 10; i++) { const p = r.u32(), u = r.u32(); w(1); lines.set(i, pattern(p, u, r.u32())); } for (let i = 0; i < 5; i++) w(5); for (let i = 16; i < 20; i++) { const p = r.u32(), u = r.u32(); w(1); lines.set(i, pattern(p, u, r.u32())); }
    w(11); if (ver >= 223) { w(5); d(5); } if (ver >= 225) d(4); if (ver >= 230) w(2); if (ver >= 420) { for (let i = 0; i <= 256; i++) { pens[100 + i] = bgr(r.u32()); w(1); } for (let i = 0; i <= 256; i++) { A.str(); w(2); d(1); } for (let i = 0; i <= 32; i++) { const p = r.u32(), u = r.u32(); w(1); lines.set(30 + i, pattern(p, u, r.u32())); } for (let i = 0; i <= 32; i++) { A.str(); w(1); d(10); } }
    for (let i = 0; i < 10; i++) { d(3); w(1); } d(3); w(2); d(2); w(1); d(6); ok = b[r.pos + 2] === 0xff && b[r.pos + 3] === 0xff || r.u16() === 0; if (!ok) throw 0; if (b[r.pos - 2] === 0 && b[r.pos - 1] === 0 && !(b[r.pos + 2] === 0xff && b[r.pos + 3] === 0xff && ascii(b, r.pos + 8, 5) === 'CData')) r.pos -= 2;
  } catch { ok = false; }
  if (!ok || ascii(b, r.pos + 8, 5) !== 'CData') { let i = 8; for (; i + 12 < b.length; i++) if (b[i] === 0xff && b[i + 1] === 0xff && b[i + 6] === 0x43 && ascii(b, i + 6, 5) === 'CData') break; if (i + 12 >= b.length) throw new Error('This drawing is empty.'); r.pos = i - 2; }
  const ents = A.list() as Ent[], defs = new Map<number, Ent[]>(), pics = new Map<string, string>(); if (!A.broken) try { for (const x of A.list() as unknown as Def[]) if (x.ents) defs.set(x.id, x.ents); if (ver >= 700 && !A.broken) { const n = r.u32(); for (let i = 0; i < Math.min(n, 1000); i++) { const name = A.str(), raw = r.bytes(r.u32()); let p: Bytes = raw, nm = name.split(/[\\/]/).pop()!.toLowerCase(); if (nm.endsWith('.gz')) { nm = nm.slice(0, -3); p = await inflate(raw, raw[0] === 0x1f ? 'gzip' : 'deflate', 1e8); } const h = href(p); if (h) pics.set(nm, h); } } } catch { /* the lists before are whole */ }
  return { ents, defs, pics, memo, scales, missed: 0, paper: SIZE[paper], ink: p => pens[p] ?? '#000000', dash: s => lines.get(s)?.length ? lines.get(s)! : s === 9 ? DASH[9] : s > 1 && s < 9 && !lines.has(s) ? DASH[s] : [], hidden: (g, l) => gstate[g] === 0 || state[g * 16 + l] === 0 };
}
function jws(b: Bytes): Scene { const r = new Reader(b, true, 200), ver = r.u32(); r.seek(452); const A = new Archive(r, ver >= 351 && ver < 2000 ? ver : 700), ents = A.list() as Ent[], defs = new Map<number, Ent[]>(); try { if (!A.broken) for (const d of A.list() as unknown as Def[]) if (d.ents) defs.set(d.id, d.ents); } catch { /* none */ } return plainScene(ents, defs); }
const plainScene = (ents: Ent[], defs = new Map<number, Ent[]>()): Scene => ({ ents, defs, pics: new Map(), missed: 0, ink: p => INK[p] ?? '#000000', dash: s => DASH[s] ?? [], hidden: () => false });

const PRESET = [[2.5, 2.5, 0], [2, 2, 0], [2.5, 2.5, 0], [3, 3, .5], [4, 4, .5], [5, 5, .5], [6, 6, 1], [7, 7, 1], [8, 8, 1], [9, 9, 1], [10, 10, 1]];
/** The drawings and symbols of the DOS days share their records. */
function dos(b: Bytes, symbol: boolean): Scene {
  const r = new Reader(b), csv = (at: number) => ascii(b, at, 200).split('\0')[0].trim().split(',').map(s => s.trim()), n = csv(200).map(Number), shift = symbol ? 0 : b[22] === 0x66 ? 0 : 32, ents: Ent[] = [], [nl, na] = n, np = symbol ? n[2] : n[3], nt = symbol ? n[3] : n[2]; if (![nl, na, np, nt].every(v => v >= 0 && v < 1e6)) throw new Error('damaged');
  let pool = 0, k = 1, ox = 0, oy = 0; const paper = symbol ? undefined : SIZE[n[11]] ?? SIZE[3], sizes = PRESET.map(p => p.slice());
  if (symbol) { pool = n[7]; k = 1 / (n[8] || 1); } else { const [a, z] = csv(600), far = (s: string) => { const [x, y] = s.split(':').map(v => parseInt(v, 16)); return x * 16 + y; }; pool = far(z) - far(a); k = paper![0] / 518; ox = -paper![0] / 2; oy = -paper![1] / 2; for (let i = 1; i <= 10; i++) for (let j = 0; j < 3; j++) { const v = r.seek([1731, 1753, 1775][j] - shift + i * 2).u16() / 10; if (v || j === 2) sizes[i][j] = v; } }
  if (!(pool >= 0 && pool <= b.length)) throw new Error('damaged'); r.seek(symbol ? 400 : 2421 - shift); const e = (t: string, style: number, pen: number, lay: number, flag: number, v: number[], s?: string): void => { ents.push({ t, group: 0, style, pen: pen || 2, width: 0, layer: lay & 15, glayer: lay >> 4, flag, n: v, s }); }, X = () => r.f32() * k + ox, Y = () => r.f32() * k + oy;
  const points = () => { for (let i = 0; i < np; i++) { const v = [X(), Y(), 0], l = r.u8(), c = r.u8(); e('CDataTen', 1, c, l, r.u16(), v); } };
  for (let i = 0; i < nl; i++) { const v = [X(), Y(), X(), Y()], s = r.u8(), c = r.u8(), l = r.u8(); r.skip(1); e('CDataSen', s & 15, c, l, r.u16(), v); }
  for (let i = 0; i < na; i++) { const x = X(), y = Y(), q = r.f32() * k, f = r.u16() / 1e4, a = r.i32() / 65536 * Math.PI / 180, z = r.i32() / 65536 * Math.PI / 180, t = r.i32() / 65536 * Math.PI / 180, s = r.u8(), c = r.u8(), l = r.u8(); r.skip(1); let w = (z - a) % (2 * Math.PI); if (w < 0) w += 2 * Math.PI; e('CDataEnko', s & 15, c, l, r.u16(), [x, y, q, a, w, t, f, Math.abs(w) < 1e-6 ? 1 : 0]); }
  if (symbol) points(); const texts: [number[], number, number, number, number][] = []; for (let i = 0; i < nt; i++) texts.push([[X(), Y(), X(), Y()], r.u32(), r.u8(), r.u8(), r.u16()]);
  const from = r.pos; r.skip(pool); let q = from; for (const [v, , p, l, f] of texts) { let z = b.indexOf(0, q); if (z < 0 || z > from + pool) z = from + pool; const s = sjis.decode(b.subarray(q, z)), [w, h, g] = sizes[p] ?? sizes[2]; q = z + 1; const len = Math.hypot(v[2] - v[0], v[3] - v[1]), chars = [...s].reduce((a, ch) => a + (/[\x20-\x7e\uff61-\uff9f]/.test(ch) ? .5 : 1), 0) || 1, free = p === 0 ? len / chars : h; e('CDataMoji', 1, 2, l, f, [...v, 0, p === 0 ? free : w, free, g, 0], s); }
  if (!symbol) points(); const scene = plainScene(ents); scene.paper = paper; if (!symbol) { const vis = 2149 - shift, gv = 2133 - shift; scene.hidden = (g, l) => !(b[gv + g] & 1) || !(b[vis + g * 16 + l] & 1); scene.scales = Array.from({ length: 16 }, (_, i) => shift ? r.seek(1797 + i * 2).u16() : r.seek(1797 + i * 4).f32()); } return scene;
}

export async function jw(id: string, i: Input): Promise<Opened> {
  const s = id === 'jww' ? await jww(i.bytes) : id === 'jws' ? jws(i.bytes) : dos(i.bytes, id === 'jwk'), { sheet } = draw(s); if (sheet.empty) throw new Error('This drawing is empty.');
  let page: Page; if (s.paper) { const [w, h] = s.paper, b = sheet.box, out = b.x < -w / 2 - 1 || b.y < -h / 2 - 1 || b.r > w / 2 + 1 || b.b > h / 2 + 1, box: [number, number, number, number] = [Math.min(-w / 2, out ? b.x : 0), Math.min(-h / 2, out ? b.y : 0), Math.max(w / 2, out ? b.r : 0), Math.max(h / 2, out ? b.b : 0)]; page = sheet.page({ paper: PAPER, under: PAPER, box, margin: out ? .01 : 0 }); } else page = sheet.page({ paper: PAPER, under: PAPER, margin: .06 });
  const used = new Map<number, number>(); for (const e of s.ents) used.set(e.glayer, (used.get(e.glayer) ?? 0) + 1); const main = [...used].sort((a, b) => b[1] - a[1])[0]?.[0], sc = s.scales?.[main ?? 0], P = s.paper && Object.entries(SIZE).find(([, v]) => v === s.paper)?.[0];
  return { view: canvas([page as ReturnType<Sheet['page']>]), facts: { Scale: sc ? `1:${+sc.toFixed(2)}` : undefined, Paper: P && +P < 5 ? `A${P}` : undefined, Note: s.memo?.trim().slice(0, 200) || undefined, 'Not shown': s.missed ? `${s.missed} picture${s.missed > 1 ? 's' : ''} kept in another file` : undefined } };
}
