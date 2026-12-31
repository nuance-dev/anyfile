// Compiled Flash: tags, one after another, each a shape, a picture, a letter, or an order for the stage.
import { Reader, ascii, concat, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Entry, Opened } from '../../core/types.ts';
import { frameActs } from './abc.ts';
import { clock, face, letter, lzma, picture, topPng } from './kit.ts';
import { mul, type Blend, type Line, type Mat, type Paint, type Path, type Pic, type Rgba, type Tint } from './paint.ts';
import { present, type Char, type Filter, type Group, type Movie, type Put, type Timeline } from './stage.ts';
import { dress, type Face } from './type.ts';

class Bits extends Reader {
  private n = 0; private c = 0;
  ub(k: number) { let v = 0; while (k > 0) { if (!this.n) { this.c = this.u8(); this.n = 8; } const t = Math.min(k, this.n); v = v * (1 << t) + (this.c >> this.n - t & (1 << t) - 1); this.n -= t; k -= t; } return v; }
  sb(k: number) { if (!k) return 0; const v = this.ub(k); return v >= 2 ** (k - 1) ? v - 2 ** k : v; } fb(k: number) { return this.sb(k) / 65536; } flush() { this.n = 0; return this; }
  rect() { this.flush(); const k = this.ub(5), a = this.sb(k), b = this.sb(k), c = this.sb(k), d = this.sb(k); this.flush(); return [a / 20, c / 20, b / 20, d / 20]; }   // left top right bottom
  matrix(): Mat { this.flush(); let a = 1, d = 1, b = 0, c = 0; if (this.ub(1)) { const k = this.ub(5); a = this.fb(k); d = this.fb(k); } if (this.ub(1)) { const k = this.ub(5); b = this.fb(k); c = this.fb(k); } const k = this.ub(5), e = this.sb(k), f = this.sb(k); this.flush(); return [a, b, c, d, e / 20, f / 20]; }
  tint(alpha: boolean): Tint { this.flush(); const add = this.ub(1), m = this.ub(1), k = this.ub(4), t: Tint = [1, 1, 1, 1, 0, 0, 0, 0], n = alpha ? 4 : 3; if (m) for (let i = 0; i < n; i++) t[i] = this.sb(k) / 256; if (add) for (let i = 0; i < n; i++) t[4 + i] = this.sb(k); this.flush(); return t; }
  rgb(): Rgba { return [this.u8(), this.u8(), this.u8(), 255]; } rgba(): Rgba { return [this.u8(), this.u8(), this.u8(), this.u8()]; } argb(): Rgba { const a = this.u8(); return [this.u8(), this.u8(), this.u8(), a]; }
  fixed() { return this.i32() / 65536; } fix8() { return this.i16() / 256; } count() { const n = this.u8(); return n === 255 ? this.u16() : n; }
}
interface Fill { paint: Paint | null; end?: Paint | null } interface Pen { line: Line; paint: Paint; endWidth?: number; endPaint?: Paint }
interface Sound { id: number; format: number; rate: number; wide: boolean; stereo: boolean; data: Bytes[] }
type Pics = Map<number, Pic>;
const GRAD = 1638.4;

export interface Swf { mv: Movie; ids: number[]; pics: Map<number, { pic: Pic; raw?: Bytes }>; sounds: Sound[]; version: number; as3: boolean; script: boolean; words: string[]; video: boolean; missing: boolean; title?: string }

export async function unwrap(b: Bytes): Promise<Bytes> {
  const k = b[0], v = new DataView(b.buffer, b.byteOffset, b.length); if (b.length < 21) throw new Error('cut short'); if (k === 0x46 || k === 0x47) return b.subarray(8);
  if (k === 0x43) return inflate(b.subarray(8), 'deflate', 5e8); if (k === 0x5a) { const n = Math.min(v.getUint32(4, true) - 8, 5e8); if (n <= 0) throw new Error('no size'); return lzma(b.subarray(12, 17), b.subarray(17), n); } throw new Error('not Flash');
}

export async function swf(file: Bytes): Promise<Swf> {
  const version = file[3], b = await unwrap(file), r = new Bits(b), box = r.rect(), fps = r.u16() / 256 || 12; r.u16(); if (!(box[2] > box[0]) || !(box[3] > box[1])) { box[2] = box[0] + Math.max(1, box[2] - box[0]); box[3] = box[1] + Math.max(1, box[3] - box[1]); } if (box[2] - box[0] > 30000 || box[3] - box[1] > 30000) throw new Error('no such stage');
  const tags = list(r), pics = new Map<number, { pic: Pic; raw?: Bytes }>(), lib: Pics = new Map(), chars = new Map<number, Char>(), names = new Map<number, string>(), faces = new Map<number, Face>(), sounds: Sound[] = []; let back: Rgba = [255, 255, 255, 255], as3 = false, script = false, video = false, missing = false, tables: Bytes = new Uint8Array(), title: string | undefined; const enc = version < 6 ? 'windows-1252' : 'utf-8', words: string[] = [], abc: Bytes[] = [], byClass = new Map<string, number>(), stream: { id: number; s: Sound | null }[] = [];

  /* Pictures first: shapes point at them */
  for (const t of tags) if (t.id === 8) tables = t.b;
  for (const t of tags) { try { const id = t.b[0] | t.b[1] << 8, d = t.b.subarray(2); if (t.id === 6) await keep(id, jpg(tables, d)); else if (t.id === 21) await keep(id, jpg(null, d)); else if (t.id === 35 || t.id === 90) { const q = new Reader(d), n = q.u32(); if (t.id === 90) q.u16(); const j = q.bytes(Math.min(n, q.left)), a = q.bytes(q.left); await keep(id, jpg(null, j), a.length ? await inflate(a, 'deflate', 2e8) : undefined); } else if (t.id === 20 || t.id === 36) { const p = await lossless(d, t.id === 36); pics.set(id, { pic: p }); lib.set(id, p); } } catch { missing = true; } }
  async function keep(id: number, d: Bytes, alpha?: Bytes) { const p = await picture(d); if (alpha && alpha.length >= p.w * p.h) { const o = new Uint8Array(p.rgba); for (let i = 0; i < p.w * p.h; i++) { const a = o[i * 4 + 3] = alpha[i]; if (a) for (let c = 0; c < 3; c++) o[i * 4 + c] = Math.min(255, o[i * 4 + c] * 255 / a); } p.rgba = o; } pics.set(id, { pic: p, raw: alpha || d[0] !== 0xff ? undefined : d }); lib.set(id, p); }
  for (const [id, p] of lib) chars.set(id, { kind: 'shape', groups: [{ fills: [{ path: [0, 0, 0, 1, p.w, 0, 1, p.w, p.h, 1, 0, p.h], paint: { kind: 'pic', pic: p, m: [1, 0, 0, 1, 0, 0], repeat: false, smooth: true } }], lines: [] }] });

  const edits: { id: number; b: Bytes }[] = [], late: { p: Put; cls: string }[] = [], root = walk(tags, true);
  function walk(l: Tag[], top: boolean): Timeline {
    const t: Timeline = { frames: [], acts: new Map(), labels: new Map() }; let now: Put[] = [], snd: Sound | null = null; const flow = { id: -1, s: null as Sound | null }; stream.push(flow);
    for (const g of l) {
      const q = new Bits(g.b); try {
        switch (g.id) {
          case 1: t.frames.push(now); now = []; if (t.frames.length > 65000) throw new Error('too long'); break;
          case 9: if (top) back = q.rgb(); break;
          case 2: case 22: case 32: case 83: { const id = q.u16(); q.rect(); if (g.id === 83) { q.rect(); const f = q.u8(); chars.set(id, { kind: 'shape', groups: shape(q, 4, lib, !!(f & 4)) }); } else chars.set(id, { kind: 'shape', groups: shape(q, g.id === 2 ? 1 : g.id === 22 ? 2 : 3, lib, false) }); break; }
          case 46: case 84: { const id = q.u16(); chars.set(id, morph(q, g.id === 84, lib)); break; }
          case 39: { const id = q.u16(); q.u16(); chars.set(id, { kind: 'sprite', time: walk(list(q), false) }); break; }
          case 4: { const id = q.u16(), depth = q.u16(), m = q.matrix(); now.push({ depth, id, m, tint: q.left ? q.tint(false) : null }); break; }
          case 26: case 70: case 94: { const p = place(q, g.id, version); if (p) { now.push(p.put); if (p.cls) late.push({ p: p.put, cls: p.cls }); } break; }
          case 5: q.u16(); now.push({ depth: q.u16(), gone: true }); break; case 28: now.push({ depth: q.u16(), gone: true }); break;
          case 7: chars.set(q.u16(), { kind: 'button', up: button(q, false) }); break; case 34: { const id = q.u16(); q.skip(3); chars.set(id, { kind: 'button', up: button(q, true) }); break; }
          case 10: case 48: case 75: { const id = q.u16(); faces.set(id, font(q, g.id)); break; }
          case 13: case 62: { const f = faces.get(q.u16()); if (f && f.glyphs.length) { const n = q.u8(); f.name ||= q.str(n); const fl = q.u8(); f.bold = !!(fl & 2); f.italic = !!(fl & 4); if (g.id === 62) q.u8(); while (q.left > 1 && f.codes.length < f.glyphs.length) f.codes.push(fl & 1 || g.id === 62 ? q.u16() : q.u8()); } break; }
          case 11: case 33: { const id = q.u16(); chars.set(id, { kind: 'shape', groups: text(q, g.id === 33, faces, words) }); break; }
          case 37: { const id = q.u16(); edits.push({ id, b: g.b }); break; }
          case 43: { t.labels.set(q.text(q.left, enc), t.frames.length); break; }
          case 86: { q.varint(); break; }
          case 12: { script = true; const a = avm1(g.b); if (a) t.acts.set(t.frames.length, { ...t.acts.get(t.frames.length), ...a }); break; }
          case 59: script = true; break;
          case 72: abc.push(g.b); as3 = script = true; break; case 82: { q.u32(); q.cstr(); abc.push(q.bytes(q.left)); as3 = script = true; break; }
          case 56: { const n = q.u16(); for (let i = 0; i < n; i++) { const id = q.u16(); names.set(id, q.cstr()); } break; }
          case 76: { const n = q.u16(); for (let i = 0; i < n; i++) { const id = q.u16(), s = q.cstr(); byClass.set(s, id); if (id) names.set(id, s); } break; }
          case 57: case 71: missing = true; break; case 60: video = true; break;
          case 77: { title = /<dc:title[^>]*>([\s\S]*?)<\/dc:title>/.exec(decodeText(g.b))?.[1].replace(/<[^>]+>/g, '').trim() || undefined; break; }
          case 14: { const id = q.u16(), f = q.u8(); q.u32(); const s: Sound = { id, format: f >> 4, rate: 5512.5 * 2 ** (f >> 2 & 3), wide: !!(f & 2), stereo: !!(f & 1), data: [] }; if (s.format === 2) q.skip(2); s.data.push(q.bytes(Math.max(0, q.left))); sounds.push(s); break; }
          case 18: case 45: { q.u8(); const f = q.u8(); q.u16(); snd = { id: 0, format: f >> 4, rate: 5512.5 * 2 ** (f >> 2 & 3), wide: !!(f & 2), stereo: !!(f & 1), data: [] }; flow.s = snd; break; }
          case 19: if (snd) { if (snd.format === 2) q.skip(4); if (q.left > 0) snd.data.push(q.bytes(q.left)); } break;
        }
      } catch (e) { if ((e as Error).message === 'too long') throw e; missing = true; }
    }
    if (now.length || !t.frames.length) t.frames.push(now); return t;
  }
  for (const s of stream) if (s.s?.data.length) sounds.push(s.s);
  for (const l of late) { const id = byClass.get(l.cls); if (id !== undefined) l.p.id = id; }
  for (const { id, b } of edits) { try { chars.set(id, { kind: 'shape', groups: await edit(new Bits(b), faces, byClass, words, version) }); } catch { missing = true; } }
  if (abc.length) for (const a of abc) { try { for (const [cls, acts] of frameActs(a)) { const id = byClass.get(cls), c = id === undefined ? undefined : id === 0 ? { kind: 'sprite' as const, time: root } : chars.get(id); if (c?.kind === 'sprite') for (const [f, x] of acts) if (f < c.time.frames.length) c.time.acts.set(f, x); } } catch { /* the film can still be shown without its program */ } }
  const has = (s: string) => /^(mx|spark|flash|fl)\.|^_[0-9a-f]{20}/.test(s), good = (id: number) => { const c = chars.get(id); return c && (c.kind !== 'sprite' || c.time.frames.some(f => f.some(p => p.id !== undefined))); }, named = [...names.keys()].filter(i => good(i) && !has(names.get(i)!)), rest = [...chars.keys()].filter(i => !names.has(i) && good(i)), rank = (i: number) => ({ sprite: 0, button: 1, morph: 2, shape: lib.has(i) ? 3 : 4 })[chars.get(i)!.kind];
  for (const [k, v] of names) names.set(k, v.replace(/^.*[.:/]/, '').replace(/_(\d)/g, ' $1')); return { mv: { w: box[2] - box[0], h: box[3] - box[1], x: box[0], y: box[1], fps, back, root, chars, names }, ids: [...named, ...rest.sort((a, b) => rank(a) - rank(b))], pics, sounds, version, as3, script, words, video, missing, title };
}
interface Tag { id: number; b: Bytes }
function list(r: Reader): Tag[] { const o: Tag[] = []; while (r.left >= 2) { const h = r.u16(); let n = h & 63; if (n === 63) { if (r.left < 4) break; n = r.u32(); } const id = h >> 6; if (!id) break; o.push({ id, b: r.bytes(Math.min(n, r.left)) }); if (o.length > 2e6) break; } return o; }

/* Pictures */
function jpg(tables: Bytes | null, d: Bytes): Bytes {
  if (d[0] === 0x89 || d[0] === 0x47) return d; let j = tables?.length ? concat([tables, d]) : d; if (j[0] === 0xff && j[1] === 0xd9 && j[2] === 0xff && j[3] === 0xd8) j = j.subarray(4);
  const parts: Bytes[] = []; let p = 0, seen = false; while (p + 1 < j.length) { if (j[p] !== 0xff) { p++; continue; } const m = j[p + 1]; if (m === 0xd8) { if (!seen) parts.push(j.subarray(p, p + 2)); seen = true; p += 2; continue; } if (m === 0xd9) { p += 2; continue; } if (m === 0xff) { p++; continue; } if (m === 0xda) { parts.push(j.subarray(p)); break; } const n = (j[p + 2] << 8 | j[p + 3]) + 2; parts.push(j.subarray(p, p + n)); p += n; } return concat(parts);
}
async function lossless(d: Bytes, alpha: boolean): Promise<Pic> {
  const r = new Reader(d), f = r.u8(), w = r.u16(), h = r.u16(); if (!w || !h || w * h > 6e7) throw new Error('bad size'); const n = f === 3 ? r.u8() + 1 : 0, z = await inflate(r.bytes(r.left), 'deflate', w * h * 4 + 4096), o = new Uint8Array(w * h * 4);
  if (f === 3) { const s = alpha ? 4 : 3, row = w + 3 & ~3; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = z[n * s + y * row + x], k = (y * w + x) * 4; if (c >= n) continue; o[k] = z[c * s]; o[k + 1] = z[c * s + 1]; o[k + 2] = z[c * s + 2]; o[k + 3] = alpha ? z[c * s + 3] : 255; } }
  else if (f === 4) { const row = w * 2 + 3 & ~3; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = z[y * row + x * 2] << 8 | z[y * row + x * 2 + 1], k = (y * w + x) * 4; o[k] = (c >> 10 & 31) * 255 / 31; o[k + 1] = (c >> 5 & 31) * 255 / 31; o[k + 2] = (c & 31) * 255 / 31; o[k + 3] = 255; } }
  else for (let k = 0; k < o.length; k += 4) { o[k] = z[k + 1]; o[k + 1] = z[k + 2]; o[k + 2] = z[k + 3]; o[k + 3] = alpha ? z[k] : 255; }
  if (alpha) for (let k = 0; k < o.length; k += 4) { const a = o[k + 3]; if (a && a < 255) { o[k] = Math.min(255, o[k] * 255 / a); o[k + 1] = Math.min(255, o[k + 1] * 255 / a); o[k + 2] = Math.min(255, o[k + 2] * 255 / a); } } return { w, h, rgba: o };
}

/* Shapes */
function gradient(q: Bits, kind: number, ver: number, m: Mat, m2?: Mat): [Paint, Paint?] {
  const f = q.u8(), spread = f >> 6 as 0 | 1 | 2, linearRgb = (f >> 4 & 3) === 1, n = ver === 5 ? f & 15 || f : f & 15, a: [number, Rgba][] = [], b: [number, Rgba][] = []; for (let i = 0; i < n; i++) { const at = q.u8() / 255; a.push([at, ver >= 3 ? q.rgba() : q.rgb()]); if (m2) b.push([q.u8() / 255, q.rgba()]); }
  const focal = kind === 0x13 ? q.fix8() : 0, focal2 = m2 && kind === 0x13 ? q.fix8() : 0, unit: Mat = kind === 0x10 ? [GRAD, 0, 0, GRAD, -GRAD / 2, 0] : [GRAD / 2, 0, 0, GRAD / 2, 0, 0], make = (s: [number, Rgba][], M: Mat, fo: number): Paint => ({ kind: kind === 0x10 ? 'linear' : 'radial', stops: s, m: mul(M, unit), focal: fo, spread: spread === 1 ? 1 : spread === 2 ? 2 : 0, linearRgb }); return m2 ? [make(a, m, focal), make(b, m2, focal2)] : [make(a, m, focal)];
}
function fillStyle(q: Bits, ver: number, pics: Pics, two: boolean): Fill {
  const k = q.u8(); if (k === 0) { const c = ver >= 3 ? q.rgba() : q.rgb(); return { paint: { kind: 'flat', color: c }, end: two ? { kind: 'flat', color: q.rgba() } : undefined }; }
  if (k === 0x10 || k === 0x12 || k === 0x13) { const m = q.matrix(), m2 = two ? q.matrix() : undefined, [a, b] = gradient(q, k, ver, m, m2); return { paint: a, end: b }; }
  if (k >= 0x40 && k <= 0x43) { const id = q.u16(), m = q.matrix(), m2 = two ? q.matrix() : undefined, pic = pics.get(id); if (!pic) return { paint: null }; const make = (m: Mat): Paint => ({ kind: 'pic', pic, m: [m[0] / 20, m[1] / 20, m[2] / 20, m[3] / 20, m[4], m[5]], repeat: !(k & 1), smooth: k < 0x42 }); return { paint: make(m), end: m2 && make(m2) }; } throw new Error('unknown fill');
}
function pen(q: Bits, ver: number, pics: Pics, two: boolean): Pen {
  const w = q.u16() / 20, w2 = two ? q.u16() / 20 : undefined; if (ver < 4 || ver === 5) { const c = ver >= 3 ? q.rgba() : q.rgb(), c2 = two ? q.rgba() : undefined; return { line: { width: w }, paint: { kind: 'flat', color: c }, endWidth: w2, endPaint: c2 && { kind: 'flat', color: c2 } }; }
  const a = q.u8(), b = q.u8(), join = (a >> 4 & 3) as 0 | 1 | 2, line: Line = { width: w, cap: (a >> 6) as 0 | 1 | 2, join, endCap: (b & 3) as 0 | 1 | 2, fixed: (a & 4 ? 1 : 0) + (a & 2 ? 2 : 0) as 0 | 1 | 2 | 3, close: !(b & 4), miter: join === 2 ? q.fix8() : undefined };
  if (a & 8) { const f = fillStyle(q, two ? 3 : 4, pics, two); return { line, paint: f.paint ?? { kind: 'flat', color: [0, 0, 0, 255] }, endWidth: w2, endPaint: f.end ?? undefined }; } const c = q.rgba(), c2 = two ? q.rgba() : undefined; return { line, paint: { kind: 'flat', color: c }, endWidth: w2, endPaint: c2 && { kind: 'flat', color: c2 } };
}
function styles(q: Bits, ver: number, pics: Pics, two = false) { const f: Fill[] = [], l: Pen[] = []; for (let n = ver === 1 ? q.u8() : q.count(); n > 0; n--) f.push(fillStyle(q, ver, pics, two)); for (let n = ver === 1 ? q.u8() : q.count(); n > 0; n--) l.push(pen(q, ver, pics, two)); q.flush(); return { f, l }; }
interface Edge { x0: number; y0: number; cx?: number; cy?: number; x: number; y: number }
/** Runs through the records of one outline. set is called when the pen changes. */
function records(q: Bits, ver: number, on: { edge(e: Edge): void; set(k: 'f0' | 'f1' | 'l', v: number): void; fresh?(): void; move?(): void }) {
  q.flush(); let nf = q.ub(4), nl = q.ub(4), x = 0, y = 0;
  for (;;) {
    if (q.ub(1)) { const x0 = x, y0 = y, line = q.ub(1), n = q.ub(4) + 2; if (line) { if (q.ub(1)) { x += q.sb(n); y += q.sb(n); } else if (q.ub(1)) y += q.sb(n); else x += q.sb(n); on.edge({ x0: x0 / 20, y0: y0 / 20, x: x / 20, y: y / 20 }); } else { const cx = x + q.sb(n), cy = y + q.sb(n); x = cx + q.sb(n); y = cy + q.sb(n); on.edge({ x0: x0 / 20, y0: y0 / 20, cx: cx / 20, cy: cy / 20, x: x / 20, y: y / 20 }); } continue; }
    const f = q.ub(5); if (!f) break; if (f & 1) { const n = q.ub(5); x = q.sb(n); y = q.sb(n); on.move?.(); } const f0 = f & 2 ? q.ub(nf) : -1, f1 = f & 4 ? q.ub(nf) : -1, l = f & 8 ? q.ub(nl) : -1; if (f & 16 && ver >= 2) { on.fresh?.(); q.flush(); nf = q.ub(4); nl = q.ub(4); } if (f0 >= 0) on.set('f0', f0); if (f1 >= 0) on.set('f1', f1); if (l >= 0) on.set('l', l);
  } q.flush();
}
const fwd = (p: Path, e: Edge) => { p.push(0, e.x0, e.y0); if (e.cx === undefined) p.push(1, e.x, e.y); else p.push(2, e.cx, e.cy!, e.x, e.y); }, rev = (p: Path, e: Edge) => { p.push(0, e.x, e.y); if (e.cx === undefined) p.push(1, e.x0, e.y0); else p.push(2, e.cx, e.cy!, e.x0, e.y0); };
function shape(q: Bits, ver: number, pics: Pics, nonzero: boolean): Group[] {
  const groups: Group[] = []; let s = styles(q, ver, pics), fills = s.f.map((): Path => []), lines = s.l.map((): Path => []), f0 = 0, f1 = 0, l = 0;
  const end = () => { groups.push({ fills: s.f.flatMap((f, i) => fills[i].length && f.paint ? [{ path: fills[i], paint: f.paint, even: !nonzero, loose: true }] : []), lines: s.l.flatMap((p, i) => lines[i].length ? [{ path: lines[i], paint: p.paint, line: p.line }] : []) }); };
  records(q, ver, { set: (k, v) => { if (k === 'f0') f0 = v; else if (k === 'f1') f1 = v; else l = v; }, fresh: () => { end(); s = styles(q, ver, pics); fills = s.f.map(() => []); lines = s.l.map(() => []); f0 = f1 = l = 0; }, edge: e => { if (f0 !== f1) { if (f1 && fills[f1 - 1]) fwd(fills[f1 - 1], e); if (f0 && fills[f0 - 1]) rev(fills[f0 - 1], e); } if (l && lines[l - 1]) fwd(lines[l - 1], e); } }); end(); return groups.filter(g => g.fills.length || g.lines.length);
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t, mixPaint = (a: Paint, b: Paint | null | undefined, t: number): Paint => { if (!b) return a; if (a.kind === 'flat' && b.kind === 'flat') return { kind: 'flat', color: a.color.map((v, i) => mix(v, b.color[i], t)) as Rgba }; if (a.kind === 'flat' || b.kind === 'flat') return a; const m = a.m.map((v, i) => mix(v, b.m[i], t)) as Mat; if (a.kind === 'pic' || b.kind === 'pic') return { ...a, m } as Paint; return { ...a, m, focal: mix(a.focal ?? 0, b.focal ?? 0, t), stops: a.stops.map(([at, c], i) => { const z = b.stops[i] ?? b.stops[b.stops.length - 1]; return [mix(at, z[0], t), c.map((v, j) => mix(v, z[1][j], t)) as Rgba]; }) }; };
function morph(q: Bits, second: boolean, pics: Pics): Char {
  q.rect(); q.rect(); if (second) { q.rect(); q.rect(); q.u8(); } const off = q.u32(), end = q.pos + off, s = styles(q, second ? 4 : 3, pics, true); const a: { e: Edge; f0: number; f1: number; l: number }[] = [], b: Edge[] = []; let f0 = 0, f1 = 0, l = 0;
  records(q, 1, { edge: e => a.push({ e, f0, f1, l }), set: (k, v) => { if (k === 'f0') f0 = v; else if (k === 'f1') f1 = v; else l = v; } }); if (off) q.seek(end); records(q, 1, { edge: e => b.push(e), set: () => {} }); let last = -1, made: Group[] = [];
  return { kind: 'morph', at: t => {
    if (t === last) return made; const fills = s.f.map((): Path => []), lines = s.l.map((): Path => []); a.forEach(({ e, f0, f1, l }, i) => { const z = b[i] ?? e, c = e.cx !== undefined || z.cx !== undefined, mid = (k: Edge) => k.cx !== undefined ? [k.cx, k.cy!] : [(k.x0 + k.x) / 2, (k.y0 + k.y) / 2], p = mid(e), r = mid(z), m: Edge = { x0: mix(e.x0, z.x0, t), y0: mix(e.y0, z.y0, t), x: mix(e.x, z.x, t), y: mix(e.y, z.y, t), ...(c ? { cx: mix(p[0], r[0], t), cy: mix(p[1], r[1], t) } : {}) }; if (f0 !== f1) { if (f1 && fills[f1 - 1]) fwd(fills[f1 - 1], m); if (f0 && fills[f0 - 1]) rev(fills[f0 - 1], m); } if (l && lines[l - 1]) fwd(lines[l - 1], m); });
    last = t; return made = [{ fills: s.f.flatMap((f, i) => fills[i].length && f.paint ? [{ path: fills[i], paint: mixPaint(f.paint, f.end, t), even: true, loose: true }] : []), lines: s.l.flatMap((p, i) => lines[i].length ? [{ path: lines[i], paint: mixPaint(p.paint, p.endPaint, t), line: { ...p.line, width: mix(p.line.width, p.endWidth ?? p.line.width, t) } }] : []) }];
  } };
}

/* The stage */
const BLEND: Blend[] = ['normal', 'normal', 'layer', 'multiply', 'screen', 'lighten', 'darken', 'difference', 'add', 'subtract', 'invert', 'alpha', 'erase', 'overlay', 'hardlight'];
function filters(q: Bits): Filter[] {
  const o: Filter[] = []; for (let n = q.u8(); n > 0; n--) {
    const k = q.u8(); if (k === 0) { const color = q.rgba(), x = q.fixed(), y = q.fixed(), a = q.fixed(), d = q.fixed(), strength = q.fix8(), f = q.u8(); o.push({ kind: 'shadow', color, x, y, dx: Math.cos(a) * d, dy: Math.sin(a) * d, strength, inner: !!(f & 128), knock: !!(f & 64), hide: !(f & 32), passes: f & 31 }); }
    else if (k === 1) { const x = q.fixed(), y = q.fixed(); o.push({ kind: 'blur', x, y, passes: q.u8() >> 3 }); } else if (k === 2) { const color = q.rgba(), x = q.fixed(), y = q.fixed(), strength = q.fix8(), f = q.u8(); o.push({ kind: 'shadow', color, x, y, dx: 0, dy: 0, strength, inner: !!(f & 128), knock: !!(f & 64), hide: !(f & 32), passes: f & 31 }); }
    else if (k === 3) { const light = q.rgba(), dark = q.rgba(), x = q.fixed(), y = q.fixed(), a = q.fixed(), d = q.fixed(), strength = q.fix8(), f = q.u8(); o.push({ kind: 'bevel', light, dark, x, y, dx: Math.cos(a) * d, dy: Math.sin(a) * d, strength, inner: !!(f & 128) || !!(f & 16), outer: !(f & 128) || !!(f & 16), knock: !!(f & 64), passes: f & 15 }); }
    else if (k === 4 || k === 7) { const c = q.u8(), cs = Array.from({ length: c }, () => q.rgba()), stops = cs.map(v => [q.u8() / 255, v] as [number, Rgba]), x = q.fixed(), y = q.fixed(), a = q.fixed(), d = q.fixed(), strength = q.fix8(), f = q.u8(); o.push({ kind: 'ramp', stops, x, y, dx: Math.cos(a) * d, dy: Math.sin(a) * d, strength, inner: !!(f & 128) || !!(f & 16), outer: !(f & 128) || !!(f & 16), knock: !!(f & 64), passes: f & 15, bevel: k === 7 }); }
    else if (k === 5) { const c = q.u8() * q.u8(); q.skip(8 + c * 4 + 4 + 1); } else if (k === 6) o.push({ kind: 'matrix', m: Array.from({ length: 20 }, () => q.f32()) }); else throw new Error('unknown filter');
  } return o;
}
function place(q: Bits, tag: number, version: number): { put: Put; cls?: string } | null {
  const f = q.u8(), g = tag > 26 ? q.u8() : 0, depth = q.u16(), put: Put = { depth, move: !!(f & 1) }; let cls: string | undefined; if (g & 8 || g & 16 && f & 2 && false) cls = q.cstr(); if (f & 2) put.id = q.u16(); if (f & 4) put.m = q.matrix(); if (f & 8) put.tint = q.tint(true); if (f & 16) put.ratio = q.u16(); if (f & 32) q.cstr(); if (f & 64) put.clip = q.u16();
  if (g & 1) put.filters = filters(q); if (g & 2) put.blend = BLEND[q.u8()] ?? 'normal'; if (g & 4) q.u8(); if (g & 32) { put.hidden = !q.u8(); } if (!put.move && put.id === undefined && !cls) return null; void version; return { put, cls };
}
function button(q: Bits, second: boolean): Put[] { const o: Put[] = []; for (;;) { const f = q.u8(); if (!f) break; const id = q.u16(), depth = q.u16(), m = q.matrix(), p: Put = { depth, id, m }; if (second) p.tint = q.tint(true); if (f & 16 && second) p.filters = filters(q); if (f & 32 && second) p.blend = BLEND[q.u8()] ?? 'normal'; if (f & 1) o.push(p); } return o; }

/* Letters */
function font(q: Bits, tag: number): Face {
  const glyph = (at: number): Path => { const p: Path = []; q.seek(at); let f0 = 0, f1 = 0; records(q, 1, { set: (k, v) => { if (k === 'f0') f0 = v; else if (k === 'f1') f1 = v; }, edge: e => { if (f1 && !f0) fwd(p, e); else if (f0 && !f1) rev(p, e); } }); return p; };
  if (tag === 10) { const at = q.pos, n = q.u16() / 2, off = [n * 2, ...Array.from({ length: Math.max(0, n - 1) }, () => q.u16())]; return { name: '', em: 1024 / 20, glyphs: off.map(o => { try { return glyph(at + o); } catch { return []; } }), codes: [], adv: [], up: 0, down: 0 }; }
  const f = q.u8(); q.u8(); const name = q.text(q.u8()), n = q.u16(), at = q.pos, wide = !!(f & 8), off = Array.from({ length: n }, () => wide ? q.u32() : q.u16()), em = tag === 75 ? 1024 : 1024 / 20, o: Face = { name, em, glyphs: [], codes: [], adv: [], up: 0, down: 0, bold: !!(f & 1), italic: !!(f & 2) }; if (!n) return o; const codes = wide ? q.u32() : q.u16();
  for (const x of off) { try { o.glyphs.push(glyph(at + x)); } catch { o.glyphs.push([]); } } q.seek(at + codes); for (let i = 0; i < n; i++) o.codes.push(f & 4 || tag === 75 ? q.u16() : q.u8()); if (f & 128) { o.up = q.u16() / 20; o.down = q.u16() / 20; q.i16(); for (let i = 0; i < n; i++) o.adv.push(q.i16() / 20); } return o;
}
const put = (p: Path, k: number, x: number, y: number, m: Mat | null = null): Path => { const o = p.slice(), X = (a: number, b: number) => m ? m[0] * a + m[2] * b + m[4] : a, Y = (a: number, b: number) => m ? m[1] * a + m[3] * b + m[5] : b; for (let i = 0; i < p.length; i += p[i] < 2 ? 3 : p[i] === 2 ? 5 : 7) for (let j = i + 1, e = i + (p[i] < 2 ? 3 : p[i] === 2 ? 5 : 7); j < e; j += 2) { const a = p[j] * k + x, b = p[j + 1] * k + y; o[j] = X(a, b); o[j + 1] = Y(a, b); } return o; };
function text(q: Bits, second: boolean, faces: Map<number, Face>, words: string[]): Group[] {
  q.rect(); const m = q.matrix(), gb = q.u8(), ab = q.u8(), o: Group[] = []; let f: Face | undefined, color: Rgba = [0, 0, 0, 255], x = 0, y = 0, h = 12, said = '';
  for (;;) { q.flush(); const t = q.u8(); if (!t) break; if (t & 8) f = faces.get(q.u16()); if (t & 4) color = second ? q.rgba() : q.rgb(); if (t & 1) x = q.i16() / 20; if (t & 2) { y = q.i16() / 20; said += ' '; } if (t & 8) h = q.u16() / 20; const n = q.u8(), path: Path = []; for (let i = 0; i < n; i++) { const g = q.ub(gb), a = q.sb(ab) / 20, d = f?.glyphs[g]; if (d?.length) path.push(...put(d, h / f!.em, x, y, m)); if (f?.codes[g]) said += String.fromCharCode(f.codes[g]); x += a; } if (path.length) o.push({ fills: [{ path, paint: { kind: 'flat', color }, loose: true, even: false }], lines: [] }); } if (said.trim()) words.push(said.trim()); return o;
}
async function edit(q: Bits, faces: Map<number, Face>, cls: Map<string, number>, words: string[], version: number): Promise<Group[]> {
  q.u16(); const box = q.rect(), a = q.u8(), b = q.u8(); let f: Face | undefined; if (a & 1) f = faces.get(q.u16()); if (b & 128) f = faces.get(cls.get(q.cstr()) ?? -1); const size = a & 1 || b & 128 ? q.u16() / 20 : 12, color: Rgba = a & 4 ? q.rgba() : [0, 0, 0, 255]; if (a & 2) q.u16(); let align = 0, left = 0, right = 0, indent = 0, lead = 0; if (b & 32) { align = q.u8(); left = q.u16() / 20; right = q.u16() / 20; indent = q.u16() / 20; lead = q.i16() / 20; }
  const at = q.b.indexOf(0, q.pos); q.pos = at < 0 ? q.b.length : at + 1; let t = a & 128 && !q.end ? q.text(q.left, version < 6 ? 'windows-1252' : 'utf-8') : ''; if (a & 16) t = '*'.repeat(Math.min(99, t.length)); const o: Group[] = [], [x0, y0, x1, y1] = box; if (b & 8) o.push({ fills: [{ path: [0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1], paint: { kind: 'flat', color: [255, 255, 255, 255] } }], lines: [{ path: [0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 1, x0, y0], paint: { kind: 'flat', color: [0, 0, 0, 255] }, line: { width: 0 } }] });
  if (t) { const d = await dress(t, { html: !!(b & 2), box, face: b & 1 ? f : undefined, look: f, faces: [...faces.values()], size, color, align, left, right, indent, lead, wrap: !!(a & 64), multi: !!(a & 32) }); o.push(...d.groups); if (d.text.trim()) words.push(d.text.trim()); } return o;
}

/* What the old scripting says before anything depends on anything: stop, play, go */
function avm1(b: Bytes): { stop?: boolean; to?: number | string } | null {
  const r = new Reader(b); let o: { stop?: boolean; to?: number | string } | null = null, last: string | number | undefined; while (r.left > 0) {
    const c = r.u8(); if (!c) break; const n = c > 127 ? r.u16() : 0, e = r.pos + n; if (c === 7) o = { ...(o ?? {}), stop: true }; else if (c === 6) o = { ...(o ?? {}), stop: false }; else if (c === 0x81) o = { to: r.u16(), stop: true }; else if (c === 0x8c) o = { to: r.cstr(), stop: true };
    else if (c === 0x96) { while (r.pos < e) { const t = r.u8(); if (t === 0) last = r.cstr(); else if (t === 1) last = r.f32(); else if (t === 7) last = r.i32(); else if (t === 6) { r.skip(8); last = undefined; } else if (t === 5 || t === 4 || t === 8) { r.skip(1); last = undefined; } else if (t === 9) { r.skip(2); last = undefined; } else last = undefined; } }
    else if (c === 0x9f) { const f = r.u8(); if (last !== undefined) o = { to: typeof last === 'number' ? last - 1 : /^\d+$/.test(last) ? +last - 1 : last, stop: !(f & 1) }; } else if (c === 0x9d || c === 0x99 || c === 0x8a || c === 0x8d) break; else if (c === 0x9b || c === 0x8e) { const at = r.pos; r.seek(e - 2); const body = r.u16(); r.seek(at); r.seek(e + body); continue; } else if (c === 0x8b || c === 0x20) break;
    r.seek(e);
  } return o;
}

/* Sound */
function wav(s: Sound): { name: string; data: Bytes } | null {
  const raw = concat(s.data); if (!raw.length) return null; if (s.format === 2) return { name: 'mp3', data: raw }; let pcm: Bytes = raw, wide = s.wide; if (s.format === 1) { pcm = adpcm(s); wide = true; } else if (s.format !== 0 && s.format !== 3) return null; const h = new Uint8Array(44), v = new DataView(h.buffer), ch = s.stereo ? 2 : 1, by = wide ? 2 : 1, rate = Math.round(s.rate); h.set([82, 73, 70, 70]); v.setUint32(4, 36 + pcm.length, true); h.set([87, 65, 86, 69, 102, 109, 116, 32], 8); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * by, true); v.setUint16(32, ch * by, true); v.setUint16(34, by * 8, true); h.set([100, 97, 116, 97], 36); v.setUint32(40, pcm.length, true); return { name: 'wav', data: concat([h, pcm]) };
}
const STEP = Array.from({ length: 89 }, (_, i) => [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767][i]), JUMP = [[-1, 2], [-1, -1, 2, 4], [-1, -1, -1, -1, 2, 4, 6, 8], [-1, -1, -1, -1, -1, -1, -1, -1, 1, 2, 4, 6, 8, 10, 13, 16]];
function adpcm(s: Sound): Uint8Array { const out: number[] = [], ch = s.stereo ? 2 : 1; for (const d of s.data) { const q = new Bits(d); try { const k = q.ub(2) + 2, top = 1 << k - 1; while (q.left > 4) { const v: number[] = [], i: number[] = []; for (let c = 0; c < ch; c++) { v[c] = q.sb(16); i[c] = q.ub(6); out.push(v[c]); } for (let n = 1; n < 4096; n++) for (let c = 0; c < ch; c++) { const x = q.ub(k), st = STEP[Math.min(88, i[c])], m = x & top - 1; let e = st >> k - 1; for (let j = 0; j < k - 1; j++) if (m >> j & 1) e += st >> k - 2 - j; v[c] = Math.max(-32768, Math.min(32767, v[c] + (x & top ? -e : e))); i[c] = Math.max(0, Math.min(88, i[c] + JUMP[k - 2][m])); out.push(v[c]); } } } catch { /* the last block is seldom full */ } } return new Uint8Array(Int16Array.from(out).buffer); }

export async function show(file: Bytes, only = false): Promise<Opened> {
  const s = await swf(file), parts = new Map<string, () => Promise<Bytes> | Bytes>(), entries: Entry[] = [], add = (path: string, get: () => Promise<Bytes> | Bytes, size?: number) => { parts.set(path, get); entries.push({ path, size }); }; let n = 0; const clean = (v: string) => v.replace(/[\\/:*?"<>|]/g, ' ').trim();
  for (const [id, p] of s.pics) { const nm = clean(s.mv.names.get(id) ?? '') || `Picture ${++n}`; add(`Pictures/${nm}.${p.raw ? 'jpg' : 'png'}`, () => p.raw ?? topPng(p.pic), p.raw?.length); } n = 0; let mute = 0; for (const a of s.sounds) { const w = wav(a); if (!w) { mute++; continue; } add(`Sounds/${a.id ? clean(s.mv.names.get(a.id) ?? '') || `Sound ${++n}` : `Soundtrack${n++ ? ` ${n}` : ''}`}.${w.name}`, () => w.data, w.data.length); }
  const also: Opened['also'] = entries.length ? [{ name: 'Pictures and sounds', view: { kind: 'files', entries } }] : [], notes = [s.video ? 'Video inside it is not shown' : '', s.missing ? 'Some parts could not be read' : ''].filter(Boolean).join('. ');
  return present(s.mv, { ids: s.ids, also, only, facts: { Title: s.title, 'Flash version': s.version || undefined, Sounds: s.sounds.length - mute || undefined, Note: notes || undefined }, read: async p => { const g = parts.get(p); if (!g) throw new Error(`no ${p}`); return g(); } });
}
