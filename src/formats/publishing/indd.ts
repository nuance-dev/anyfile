// InDesign's own file is a small database: 4096-byte pages, an index of objects, and objects made of numbered parts. From it come the pages and the words; the first pages come from the pictures it keeps for file browsers.
import { ascii } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { at, ID, image, mul, page, picture, type Mat } from './draw.ts';
import { face } from './fonts.ts';
import { compose, type Look, type Para } from './type.ts';

const P = 4096, SIZE = /^(256|512|1024)$/, MARK = [0xde, 0x39, 0x39, 0x79, 0x51, 0x88, 0x4b, 0x6c, 0x8e, 0x63, 0xee, 0xf8, 0xae, 0xe0, 0xdd, 0x38];
const DOC = 0xe01, SPREAD = 0x501, MASTER = 0x1401, SHEET = 0x50f, LAYER = 0x301, STORY = 0x201, FLOW = 0x228;

class Store {
  b: Bytes; v: DataView; kinds = new Map<number, number>(); parts = new Map<number, [number, number, number][]>(); shared = new Map<number, number>(); seen = new Map<number, Map<number, Bytes>>();
  constructor(b: Bytes) {
    this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); const n = Math.floor(b.length / P); if (n < 3) throw new Error('the file is cut short');
    const m = this.v.getBigUint64(P + 264, true) > this.v.getBigUint64(264, true) ? P : 0, map = this.u32(m + 0x160), side = map > this.u32(map * P + 4088) ? 1 : 0, free = [map + 2]; if (map < 2 || map > 8) throw new Error('the file is damaged');
    // One page lists which of 32640 others are free. Each list has two copies, and the one on the same side as the current map counts.
    for (let k = 1; k * 32640 < n; k++) free.push(k * 32640 + side);
    const used = (p: number) => { const k = Math.floor(p / 32640), q = free[k]; if (q === undefined || q >= n) return true; const i = p % 32640; return !(b[q * P + 4 + (i >> 3)] >> (i & 7) & 1); };
    const leaf: number[] = []; for (let p = 2; p < n; p++) { if (!used(p)) continue; const o = p * P, k = this.u32(o + 4084); if (k === 9) this.shared.set(this.u32(o + 4088), p); else if (k === 6) leaf.push(o); }
    for (const o of leaf) for (let i = 0, c = Math.min(this.u32(o), 255); i < c; i++) {
      const q = o + 4 + i * 16, part = this.u32(q), id = this.u32(q + 4), x = this.u32(q + 8), y = this.u32(q + 12);
      if (!part) { if (x) this.kinds.set(id, x); } else { const l = this.parts.get(id); if (l) l.push([part, x, y]); else this.parts.set(id, [[part, x, y]]); }
    }
  }
  u32(o: number) { return o + 4 <= this.b.length ? this.v.getUint32(o, true) : 0; }
  raw(id: number): Bytes {
    const l = (this.parts.get(id) ?? []).sort((a, b) => a[0] - b[0]), out: Bytes[] = []; let n = 0;
    for (const [, x, y] of l) {
      const len = x & 0xffff, slot = x >>> 16; let s: Bytes | undefined;
      if (!slot) s = this.b.subarray(y * P, y * P + len);
      else { const p = this.shared.get(y); if (p !== undefined) for (let q = p * P, e = q + 4080; q < e;) { const h = this.u32(q), w = h & 0xffff; if (h >>> 16 === slot) { s = this.b.subarray(q + 4, q + 4 + len); break; } if (w < 4) break; q += w; } }
      if (!s || s.length < len || (n += len) > this.b.length) break; out.push(s);
    }
    if (out.length === 1) return out[0]; const r = new Uint8Array(out.reduce((a, s) => a + s.length, 0)); n = 0; for (const s of out) { r.set(s, n); n += s.length; } return r;
  }
  /** One numbered part of an object. */
  get(id: number, part: number): View | null {
    let m = this.seen.get(id); if (!m) { m = new Map(); const r = this.raw(id), v = new View(r); for (let p = 0; p + 8 <= r.length;) { const n = v.u32(p + 4); if (p + 8 + n > r.length) break; m.set(v.u32(p), r.subarray(p + 8, p + 8 + n)); p += 8 + n; } this.seen.set(id, m); }
    const s = m.get(part); return s ? new View(s) : null;
  }
  of(kind: number) { const o: number[] = []; for (const [id, k] of this.kinds) if (k === kind) o.push(id); return o; }
  kids(id: number, part: number) { return this.get(id, part)?.list(8) ?? []; }
}
class View {
  b: Bytes; v: DataView; constructor(b: Bytes) { this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u16(o: number) { return o + 2 <= this.b.length ? this.v.getUint16(o, true) : 0; }
  u32(o: number) { return o + 4 <= this.b.length ? this.v.getUint32(o, true) : 0; }
  nums(o: number, n: number): number[] | null { if (o + n * 8 > this.b.length) return null; const r: number[] = []; for (let i = 0; i < n; i++) r.push(this.v.getFloat64(o + i * 8, true)); return r.every(x => Number.isFinite(x) && Math.abs(x) < 1e6) ? r : null; }
  list(o: number): number[] { const n = Math.min(this.u32(o), (this.b.length - o - 4) / 4), r: number[] = []; for (let i = 0; i < n; i++) r.push(this.u32(o + 4 + i * 4)); return r; }
}

interface Sheet { no: number; w: number; h: number; m: Mat; box: number[] }

/** Characters are kept in short stretches, one or two bytes each. */
function words(v: View): string {
  const n = v.u32(14); let s = '', p = 18;
  while (s.length < n && p + 2 <= v.b.length) { const h = v.u16(p), c = h & 0x3fff; p += 2; if (h & 0x8000) { for (let i = 0; i < c && p + 2 <= v.b.length; i++, p += 2) s += String.fromCharCode(v.u16(p)); } else if (h & 0x4000) { s += ascii(v.b, p, Math.min(c, v.b.length - p)); p += c; } else break; if (!c) break; }
  return s;
}

class File {
  d: Store; sheets = new Map<number, Sheet[]>(); order: number[] = []; count = 0;
  constructor(b: Bytes) {
    const d = this.d = new Store(b), doc = d.of(DOC)[0]; if (doc === undefined) return;
    for (const s of d.get(doc, 0x501)?.list(0) ?? []) {
      if (d.kinds.get(s) !== SPREAD || this.sheets.has(s)) continue; const l: Sheet[] = [];
      for (const k of d.kids(s, 0x503)) if (d.kinds.get(k) === LAYER) for (const q of d.kids(k, 0x303)) { if (d.kinds.get(q) !== SHEET) continue; const box = d.get(q, 0x5dd)?.nums(0, 4), m = d.get(q, 0x5cc)?.nums(0, 6) as Mat | null; this.count++; if (box) l.push({ no: this.count, w: box[2] - box[0], h: box[3] - box[1], m: m ?? ID, box }); }
      this.sheets.set(s, l); this.order.push(s);
    }
  }
  text(story: number): string {
    const h = this.d.get(story, 0x223); if (!h) return ''; const n = Math.min(h.u32(10), 64);
    for (let i = 0; i < n; i++) {
      const strand = h.u32(14 + i * 4); if (this.d.kinds.get(strand) !== 0x234) continue; const r = this.d.get(strand, 0x261); if (!r) return ''; let s = '';
      for (let k = 0, c = Math.min(r.u16(0), (r.b.length - 2) / 8); k < c; k++) { const t = this.d.get(r.u32(6 + k * 8), 0x262); if (t) s += words(t).slice(0, r.u32(2 + k * 8)); } return s;
    }
    return '';
  }
  /** Which page a story starts on, and how far down. Null when it is on a master page, on the pasteboard or nowhere. */
  place(flow: number): { story: number; no: number; y: number; x: number } | null {
    const f = this.d.get(flow, 0x205); if (!f) return null; const story = f.u32(0); let id = f.list(4)[0], m: Mat = ID, c: [number, number] | null = null; if (id === undefined) return null;
    for (let i = 0; i < 60; i++) {
      const k = this.d.kinds.get(id); if (k === SPREAD) { if (!c) return null; const [x, y] = at(m, c[0], c[1]); let best: Sheet | undefined, far = Infinity; for (const s of this.sheets.get(id) ?? []) { const [a, b] = at(s.m, s.box[0], s.box[1]), dx = Math.max(a - x, 0, x - a - s.w), dy = Math.max(b - y, 0, y - b - s.h), e = Math.hypot(dx, dy); if (e < far) { far = e; best = s; } } return best && far < best.w * .02 ? { story, no: best.no, y, x } : null; }
      if (k === MASTER || k === undefined) return null; c ??= (q => q && [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2] as [number, number])(this.d.get(id, 0x2d6)?.nums(0, 4)) ?? null;
      if (c) { const t = this.d.get(id, 0x2de)?.nums(0, 6) ?? this.d.get(id, 0x40d)?.nums(0, 6) ?? this.d.get(id, 0x151)?.nums(0, 6); if (t) m = mul(t as Mat, m); }
      const up = this.d.get(id, 0x15b)?.u32(4) ?? this.d.get(id, 0x303)?.u32(4); if (!up || up === id) return null; id = up;
    }
    return null;
  }
  stories() {
    const o: { no: number; x: number; y: number; t: string }[] = [], done = new Set<number>();
    for (const f of this.d.of(FLOW)) { const p = this.place(f); if (!p || done.has(p.story)) continue; done.add(p.story); const t = this.text(p.story); if (/[^\s\x00-\x1f\ufeff\ufffc]/.test(t)) o.push({ ...p, t }); }
    return o.sort((a, b) => a.no - b.no || a.y - b.y || a.x - b.x);
  }
}

/** The pictures of the first pages, from the newest description in the file. */
async function covers(b: Bytes): Promise<{ no: number; href: string; w: number; h: number }[]> {
  let o = -1; for (let i = b.indexOf(MARK[0]); i >= 0; i = b.indexOf(MARK[0], i + 1)) if (MARK.every((v, k) => b[i + k] === v)) o = i; if (o < 0 || o + 40 > b.length) return [];
  const n = new DataView(b.buffer, b.byteOffset + o + 24, 4).getUint32(0, true), x = ascii(b, o + 36, Math.min(n, b.length - o - 36, 64 << 20)), out: { no: number; href: string; w: number; h: number }[] = [], from = x.indexOf('<xmp:PageInfo'); if (from < 0) return [];
  for (const li of x.slice(from, x.indexOf('</xmp:PageInfo', from)).split('<rdf:li').slice(1, 40)) {
    const g = (k: string) => new RegExp(`${k}(?:>|=")([^<"]*)`).exec(li)?.[1].trim(), t = g('xmpGImg:image')?.replace(/&#x?\w+;|\s/g, ''); if (!t || !SIZE.test(g('xmpGImg:height') ?? '256')) continue;
    try { const s = atob(t), a = new Uint8Array(s.length); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i); const p = await picture(a); if (p) out.push({ no: Number(g('xmpTPg:PageNumber')) || out.length + 1, ...p }); } catch { /* a broken picture is left out */ }
  }
  return out;
}

const ink = (size: number, color: string, weight = false): Look => ({ face: face('Minion Pro', weight ? 'Bold' : ''), size, lead: size * 1.45, color });
function set(list: { no: number; t: string }[], numbered: boolean): Page[] {
  const paras: Para[] = [], body = ink(11, '#1c1c1e'), head = ink(9, '#8e8e93'); let last = 0, n = 0;
  const add = (t: string, s: Look, before: number, after: number) => { paras.push({ pieces: [{ t, s }], align: 'left', first: 0, left: 0, right: 0, before, after }); n += Math.ceil((t.length + 1) / 80) + (before + after) / 16; };
  for (const s of list) {
    if (numbered && s.no !== last) add(`Page ${last = s.no}`, head, paras.length ? 22 : 0, 6);
    const rows = s.t.replace(/[\x00-\x08\x0e-\x1f\ufeff\ufffc\ufffe\uffff\ue000-\uf8ff]/g, '').split(/[\r\x0b\x0c]/); rows.forEach((t, i) => { if (t.trim()) add(t.trimEnd(), body, 0, i === rows.length - 1 ? 9 : 4); });
  }
  const W = 612, H = 792, max = Math.min(400, Math.ceil(n / 30) + 2), r = compose(paras, Array.from({ length: max }, () => ({ cols: [{ x: 72, w: W - 144 }], top: 72, bottom: H - 72 }))), out = r.svg.slice(0, max); while (out.length && !out[out.length - 1]) out.pop();
  return out.map(s => ({ w: W, h: H, svg: page(W, H, s), name: 'Text' }));
}

export async function open(input: Input): Promise<Opened> {
  const b = input.bytes; if (b[0] !== 6 || b[1] !== 6 || b[2] !== 0xed || b[3] !== 0xf5) throw new Error('not an InDesign file'); const f = new File(b), pics = await covers(b), all = [...f.sheets.values()].flat(), text = f.stories();
  const pages: Page[] = pics.map((p, i) => { const s = all[p.no - 1], fits = s && s.w > 0 && s.h > 0 && Math.abs(s.w / s.h - p.w / p.h) < .05 * p.w / p.h, w = fits ? s.w : p.w, h = fits ? s.h : p.h; return { w, h, svg: page(w, h, image(p, 0, 0, w, h)), name: pics.length > 1 || f.count > 1 ? `Page ${i + 1}` : undefined }; });
  pages.push(...set(text, f.count > 1)); if (!pages.length) throw new Error(f.count ? 'this file holds no preview and no text' : 'no pages in this file');
  const s = all[0]; return { view: { kind: 'pages', pages }, facts: { Pages: f.count || undefined, Size: s ? `${Math.round(s.w)} × ${Math.round(s.h)} pt` : undefined, Shown: pics.length ? `Preview of ${pics.length === 1 ? 'the first page' : `the first ${pics.length} pages`}${text.length ? ', then all the text' : ''}` : 'The text; the file has no preview' } };
}
