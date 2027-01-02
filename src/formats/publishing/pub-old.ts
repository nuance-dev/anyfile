// Publisher 1 to 2000. Everything sits in "Contents": a list of numbered chunks at the end points at pages, frames, pictures and typefaces.
// Words are kept there too, in one row with the looks beside them in blocks of 512 bytes; Publisher 98 and 2000 moved them to "Quill".
import type { Bytes } from '../../core/types.ts';
import { hex, picture, svgData, type Pic } from './draw.ts';
import { Doc, EMU, u16, u32, type Char, type Plan, type Shape, type Sp, type Style } from './pub.ts';
import { compose, type Cell, type Para } from './type.ts';

/** The colours of the old palette, by number. */
const INKS = '000000 ffffff ff0000 00ff00 0000ff ffff00 00ffff ff00ff 808080 c0c0c0 800000 008000 000080 808000 008080 800080 ff9933 330033 000099 009900 999900 cc6600 990000 cc99cc 6666ff 66ff66 ffff99 ffcc99 ff6666 ff9900 0066ff ffcc00 990033 663300 424242 ff9966 993300 ff6600 333300 99cc00 ffff99 003300 339966 ccffcc 003366 33cccc ccffff 3366ff 00ccff 99ccff 333399 666699 993366 cc99ff 333333 969696'.split(' ').map(s => parseInt(s, 16));
const swap = (c: number) => (c & 255) << 16 | c & 0xff00 | c >> 16 & 255, plain = (n: number) => swap(INKS[n] ?? 0);
/** An old colour in the way the later versions write it: red first, or a number in the document's own palette. */
const ink = (c: number) => { const k = c >>> 24; return k === 0xc0 || k === 0xe0 ? (0x08000000 | c & 255) >>> 0 : k === 0x90 || k === 0x20 ? c & 0xffffff : plain(c & 255); };
/** Line widths: whole points, or thirds of a point above 0x81. */
const thick = (w: number) => w > 0x81 ? (w - 0x81) / 3 : w === 0x81 ? .25 : w;
const PRESET: Record<number, number> = { 1: 6, 2: 5, 3: 68, 4: 12, 5: 74, 6: 5, 7: 7, 9: 70, 10: 59, 12: 4, 13: 8, 14: 55, 15: 91, 16: 92, 18: 56, 19: 15, 22: 71, 24: 9, 28: 72, 30: 10, 31: 11, 32: 16, 34: 73 };
/** Where the parts of a frame are written, by version: the box, the fill, the line, the kind of shape, the number of its words. */
interface Form { box: number; fill: number; line: number; kind: number; text: number; bytes: boolean }
const V1: Form = { box: 4, fill: 20, line: 24, kind: 0x1e, text: -1, bytes: true }, V2: Form = { box: 4, fill: 22, line: 26, kind: 0x1c, text: 0x2e, bytes: true }, V95: Form = { box: 6, fill: 0x18, line: 0x22, kind: 0x27, text: 0x46, bytes: false }, V98: Form = { box: 6, fill: 0x22, line: 0x2c, kind: 0x31, text: 0x58, bytes: false };

interface Parts { kids: Map<number, number[]>; form: Form; quill: boolean; list: number[]; cells: { end: number; s: number }[]; links: Map<number, number> }
const made = new WeakMap<Doc, Parts>();

export class Old extends Doc {
  /** The numbers listed behind a chunk: how many, how big, then the numbers. */
  ids(at: number): number[] { const C = this.C; if (made.get(this)!.form === V1) return [...this.chunks].filter(([, c]) => c.parent !== 0xffff && this.chunks.get(c.parent)?.at === at).sort((a, b) => a[1].at - b[1].at).map(([id]) => id); return this.row(at + C[at + 3]); }
  row(p: number): number[] { const C = this.C, n = u16(C, p), o: number[] = []; if (u16(C, p + 4) !== 2 || n > 4096) return o; for (let i = 0; i < n && p + 12 + 2 * i <= C.length; i++) o.push(u16(C, p + 10 + 2 * i)); return o; }

  contents() {
    const C = this.C; if (C[0] === 0xe7) return this.first(); const quill = u16(C, 4) >= 300 && u32(C, 0x12) + 30 < C.length && !this.looksLikeWords(u32(C, 0x12)), form = u16(C, 4) < 300 ? V2 : quill ? V98 : V95, me: Parts = { kids: new Map(), form, quill, list: [], cells: [], links: new Map() }; made.set(this, me);
    const t = u32(C, 0x16), n = u16(C, t); if (!t || t + 2 + n * 10 > C.length) throw new Error('the file is cut short'); let doc = -1;
    for (let i = 0; i < n; i++) { const p = t + 2 + i * 10, id = u16(C, p + 2), at = u32(C, p + 6); if (at + 4 > C.length) continue; const type = u16(C, at); this.chunks.set(id, { type, at, parent: u16(C, p + 4) }); if (type === 0x15 && doc < 0) doc = at; }
    if (doc < 0) throw new Error('not a Publisher file'); this.w = u32(C, doc + 0x14) / EMU; this.h = u32(C, doc + 0x18) / EMU;
    if (!(this.w > 1 && this.h > 1 && this.w < 20000 && this.h < 20000)) throw new Error('the page size is damaged');
    // Two master pages come first; the later versions end with pages of their own that are never printed.
    const pages = this.ids(doc), last = form === V2 ? 0 : quill ? 3 : 1; me.list = pages.filter((id, i) => i >= 2 && this.chunks.get(id)?.type === 0x14 && (i < pages.length - last || this.ids(this.chunks.get(id)!.at).length > 0));
    for (const c of this.chunks.values()) {
      if (c.type === 0x47 && !this.palette.length) for (let i = 0; i < 8; i++) { const v = ink(u32(C, c.at + 0xa0 + 4 * i)); this.palette.push(hex(v & 255, v >> 8 & 255, v >> 16 & 255)); }
      if (c.type === 0x1e && !quill) this.typefaces(c.at);
    }
  }
  /** The first version is a plain file: places in twips, pages that hold their frames, and a number beside each frame for its words or its picture. */
  first() {
    const C = this.C, me: Parts = { kids: new Map(), form: V1, quill: false, list: [], cells: [], links: new Map() }; made.set(this, me);
    const doc = u32(C, 0x10), t = u32(C, 0x1c), n = u16(C, t); this.w = u16(C, doc + 0x14) / 20; this.h = u16(C, doc + 0x16) / 20; if (!(this.w > 1 && this.h > 1) || t + 4 + n * 10 > C.length) throw new Error('the file is damaged');
    for (let i = 0; i < n; i++) { const p = t + 4 + i * 10, id = u16(C, p), parent = u16(C, p + 2), base = parent === 0xffff ? 0 : this.chunks.get(parent)?.at, at = base === undefined ? -1 : base + (base ? u16(C, p + 4) : u32(C, p + 4)); if (!id || at < 0 || at + 4 > C.length) continue; this.chunks.set(id, { type: parent === 0xffff ? 0x21 : u16(C, at), at, parent }); if (base) me.links.set(id, u16(C, p + 6)); }
    me.list = this.row(u32(C, 0x18)).filter(id => this.chunks.get(id)?.parent === 0xffff); this.typefaces(u32(C, 0x20) - 4);
  }
  looksLikeWords(at: number) { return u16(this.C, at) === 0xf0de && u32(this.C, at + 18) >= u32(this.C, at + 14); }
  typefaces(at: number) {
    const C = this.C, p = at + 4, long = u16(C, p + 2) === 0 && u16(C, p + 4) === u16(C, p), n = u16(C, p), from = p + (long ? 18 : 10); if (n > 2000) return;
    for (let i = 0; i < n; i++) { const a = from + (long ? u32(C, from + 4 * i) : u16(C, from + 2 * i)) + 2; let e = a; while (e < C.length && C[e]) e++; this.fonts.push(new TextDecoder('windows-1252').decode(C.subarray(a, e))); }
  }

  quill(Q: Bytes) {
    const me = made.get(this)!; if (me.quill) { super.quill(Q); this.inks = this.inks.map(c => ink(c)); return; }
    const C = this.C, d = u32(C, me.form === V1 ? 0x0c : 0x12); if (!this.looksLikeWords(d)) return; const from = u32(C, d + 14), to = Math.min(C.length, u32(C, d + 18)), [p0, p1, p2, p3] = [0, 2, 4, 6].map(k => u16(C, d + 22 + k));
    /** Blocks of 512 bytes: where each run ends, then where in the block its look is written. */
    const runs = <T>(a: number, e: number, read: (at: number) => T) => { const o: { end: number; s: T }[] = []; for (let k = a; k < e && k < a + 65536; k++) { const b = k * 512, n = C[b + 511]; if (b + 512 > C.length || n * 5 + 4 > 511) break; for (let i = 0; i < n; i++) { const at = C[b + 4 * n + 4 + i] * 2; o.push({ end: u32(C, b + 4 * i + 4) - from, s: read(at ? b + at : -1) }); } } return o; };
    const chars = runs(p0, p1, a => this.oldChar(a)), paras = runs(p1, p2, a => this.oldPara(a)); if (me.form !== V1) me.cells = runs(p2, p3, a => a);
    const raw = C.subarray(from, to); let high = 0, low = 0; for (const c of raw) if (c >= 0xc0) high++; else if (c >= 0x41 && c <= 0x7a) low++;
    const text = new TextDecoder(high > low ? 'windows-1251' : 'windows-1252').decode(raw); this.looks.push({}); this.styles.push({});
    // A list says where each story starts. Empty ones leave no mark in the words themselves.
    const row = me.form === V1 ? u32(C, d + 36) : [...this.chunks.values()].find(c => c.type === 0x1c)?.at ?? 0, q0 = me.form === V1 ? row : row + 4, n = u16(C, q0), starts = Array.from({ length: Math.min(n, 65535) + 1 }, (_, i) => u32(C, q0 + 18 + 4 * i));
    const good = n > 0 && !starts[0] && starts.every((v, i) => v <= text.length && (!i || v >= starts[i - 1])), list = good ? starts.slice(0, -1).map((v, i) => [v, starts[i + 1] > v && text[starts[i + 1] - 1] === '\f' ? starts[i + 1] - 1 : starts[i + 1]]) : (() => { let p = 0; return text.split('\f').map(t => { const o = [p, p + t.length]; p += t.length + 1; return o; }); })();
    let ci = 0, pi = 0; list.forEach(([at, to], id) => {
      const story = { paras: [] as NonNullable<ReturnType<typeof this.stories.get>>['paras'], at: at * 2, cells: undefined as number[] | undefined };
      if (text.slice(at, to).includes('\x0f')) { story.cells = []; for (let i = at; i < to; i++) if (text[i] === '\x0f') story.cells.push(i * 2); }
      for (let p = at; p < to;) { while (pi < paras.length && paras[pi].end <= p) pi++; const br = text.indexOf('\n', p), pe = Math.min(to, br < 0 ? to : br + 1); const q = { style: paras[pi]?.s ?? {}, runs: [] as { t: string; s: Char }[], at: p * 2, end: pe * 2 }; while (p < pe) { while (ci < chars.length && chars[ci].end <= p) ci++; const ce = Math.max(p + 1, Math.min(pe, chars[ci]?.end ?? pe)); q.runs.push({ t: text.slice(p, ce).replace(/[\n\x0f]/g, '\x01'), s: chars[ci]?.s ?? {} }); p = ce; } story.paras.push(q); }
      this.stories.set(id, story);
    });
  }
  oldChar(at: number): Char {
    const o: Char = {}; if (at < 0) return o; const C = this.C, n = C[at], b = at + 1; if (n >= 1) { if (C[b] & 1) o.bold = true; if (C[b] & 2) o.italic = true; } if (n >= 3) o.font = C[b + 2]; if (n >= 9 && C[b + 8] & 1) o.under = true;
    if (n >= 5) { const v = n >= 6 ? u16(C, b + 4) << 16 >> 16 : C[b + 4] << 24 >> 24; o.size = Math.max(2, 10 + v / 2); } if (n >= 16) { o.color = this.inks.length; this.inks.push(ink(u32(C, b + 12))); } return o;
  }
  oldPara(at: number): Style {
    const o: Style = {}; if (at < 0) return o; const C = this.C, n = C[at + 1] - 1, b = at + 2, v = (k: number) => n >= k + 2 ? u16(C, b + k) << 16 >> 16 : 0;
    if (n >= 2) o.align = [0, 2, 1, 6][C[b + 1]] ?? 0; o.right = v(2) / 20; o.left = v(4) / 20; o.first = v(6) / 20; o.before = v(10) / 20; o.after = v(12) / 20;
    const l = v(8); if (l < 0) o.line = Math.round(-l / 20 * EMU) * 8 + 1; else if (l > 0) o.line = Math.round(l / 240 * EMU * 24) * 4 + 2; if (n >= 32 && C[b + 30]) o.bullet = '\u2022'; return o;
  }

  escher() {
    const me = made.get(this)!, seen = new Set<number>(), order = new Map<number, number>(), wide = me.form !== V1 && u16(this.C, this.docAt() + 0x12) === 7;
    const read = (id: number, depth: number): Sp | null => {
      const c = this.chunks.get(id); if (!c || seen.has(id) || depth > 40 || ![0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0xf].includes(c.type)) return null; seen.add(id);
      const C = this.C, F = me.form, at = c.at, off = me.quill ? 0 : (wide ? 120 : 25) * 914400, i32 = (k: number) => u32(C, at + k) | 0;
      const sp: Sp = { type: 1, flags: 0, seq: id, box: (F === V1 ? [0, 2, 4, 6].map(k => (u16(C, at + 4 + k) - 14940) * 635) : [0, 4, 8, 12].map(k => i32(F.box + k) - off)) as Sp['box'], f: new Map(), x: new Map() }; order.set(id, order.size);
      const turn = F.bytes ? 0 : u16(C, at + 4); if (turn && c.type !== 4 && c.type !== 0xf) sp.f.set(4, Math.round((360 - turn / 10) * 65536)); if (c.type === 0xf) { sp.kids = this.ids(at).map(k => read(k, depth + 1)).filter(s => s !== null); return sp; }
      const col = (k: number) => F.bytes ? plain(C[at + k]) : ink(u32(C, at + k)), how = C[at + F.fill + (F.bytes ? 2 : 8)], fore = col(F.fill), back = col(F.fill + (F.bytes ? 1 : 4)), pen = (j: number) => F === V1 ? 0 : col(F.line + step[j] + 1), step = F === V1 ? [0, 8, 9, 10] : F.bytes ? [0, 7, 9, 11] : me.quill ? [0, 9, 15, 21] : [0, 11, 17, 23];
      // A table says how its cells look one by one, so the fill behind it is left out.
      if (c.type !== 4 && how && c.type !== (me.quill ? 9 : 1)) { sp.f.set(0x181, how === 1 ? back : how === 2 ? fore : mix(fore, back)); sp.f.set(0x1bf, 0x100010); }
      const set = (k: number, j: number, flag: number, wide: number) => { const w = C[at + F.line + step[j]]; if (!w) return; sp.f.set(k, pen(j)); sp.f.set(wide, Math.round(thick(w) * EMU)); sp.f.set(flag, 0x80008); };
      const sides = [0, 1, 2, 3].map(j => `${C[at + F.line + step[j]]} ${pen(j)}`);
      if (c.type === 4 || c.type === 6 || c.type === 7 || sides.every(s => s === sides[0])) set(0x1c0, 0, 0x1ff, 0x1cb); else [0x540, 0x580, 0x5c0, 0x600].forEach((k, j) => set(k, j, k + 0x3f, k + 11));
      if (c.type === 4) { sp.type = 20; if (C[at + C[at + 2] - 2] & 1) sp.flags |= 0x80; } else if (c.type === 7) sp.type = 3; else if (c.type === 6) sp.type = PRESET[C[at + F.kind]] ?? 1;
      if (c.type === 2 || c.type === 3) sp.f.set(0x104, id); const words = c.type === (me.quill ? 8 : 0), table = c.type === (me.quill ? 9 : 1);
      if (words || table) {
        const sh: Shape = { seq: id, order: F === V1 ? sp.box[0] * 1e3 + sp.box[1] : order.get(id)!, valign: 0, text: F === V1 ? me.links.get(id) : u16(C, at + F.text), push: words && F !== V1 ? this.ids(at) : undefined }, m = at + (F === V1 ? 35 : F.text - (me.quill ? 18 : 8)), side = (k: number) => F === V1 && k > 2 ? 0 : u16(C, m + k) * 635; sp.f.set(0x81, side(0)); sp.f.set(0x83, side(2)); sp.f.set(0x82, side(4)); sp.f.set(0x84, side(6));
        if (table && F === V95) { const cols = u16(C, at + 0x4a), rows = u16(C, at + 0x50), p = at + C[at + 3]; if (cols && rows && cols * rows < 20000 && u16(C, p) >= cols + rows && u16(C, p + 4) === 14) { const g = Array.from({ length: cols + rows }, (_, i) => u32(C, p + 10 + 14 * i) / EMU), size = (l: number[]) => l.map((v, i) => Math.max(1, v - (i ? l[i - 1] : 0))); sh.table = { cols: size(g.slice(0, cols)), rows: size(g.slice(cols)), cells: 0 }; } }
        this.shapes.set(id, sh);
      }
      return sp;
    };
    for (const p of me.list) { const l: Sp[] = []; for (const id of this.ids(this.chunks.get(p)!.at)) { const s = read(id, 0); if (s) { l.push(s); me.kids.set(s.seq, [p]); } } this.sps.push(...l); }
  }
  docAt() { for (const c of this.chunks.values()) if (c.type === 0x15) return c.at; return 0; }

  plan() { const me = made.get(this)!, info: Plan = new Map(me.list.map(p => [p, { isMaster: false, n: 1 }])); return { info, list: me.list, where: (s: number) => me.kids.get(s)?.[0] ?? -1 }; }

  async pic(id: number): Promise<Pic | null> {
    if (!this.pics.has(id)) this.pics.set(id, (async () => {
      const C = this.C, own = this.chunks.get(made.get(this)!.links.get(id) ?? -1), list = own ? [C.subarray(unwrap(C, own.at))] : [...this.chunks.values()].filter(c => c.parent === id && c.type === 0x21).map(c => C.subarray(c.at + 8, c.at + 8 + u32(C, c.at + 4)));
      for (const b of list) { try { const r = await (await import('../vector-legacy/wmf.ts')).wmf(b); if (r.svg) return { href: svgData(r.svg), w: r.w, h: r.h }; } catch { const p = await picture(b); if (p) return p; } } return null;
    })()); return this.pics.get(id)!;
  }

  table(sh: Shape) {
    const { cols, rows } = sh.table!, story = this.stories.get(sh.text!); if (!story) return ''; const T: { h: number; cells: Cell[] }[] = rows.map(h => ({ h, cells: [] })), ends = story.cells ?? [], C = this.C, looks = made.get(this)!.cells; let from = story.at, li = 0;
    const edge = (at: number, k: number) => { const w = at >= 0 && C[at] >= k + 5 ? C[at + 1 + k] : 0, c = ink(u32(C, at + 2 + k)); return w ? { w: thick(w), color: hex(c & 255, c >> 8 & 255, c >> 16 & 255) } : null; };
    for (let i = 0; i < cols.length * rows.length; i++) { const to = ends[i] ?? Infinity, paras: Para[] = from < to ? this.words(story, from, to) : []; while (li < looks.length && looks[li].end * 2 <= from + 2) li++; const k = looks[li]?.s ?? -1; from = to; T[Math.floor(i / cols.length)].cells.push({ col: i % cols.length, span: 1, rows: 1, paras, inset: [2.9, 2.9, 2.9, 2.9], edges: [edge(k, 26), edge(k, 20), edge(k, 38), edge(k, 32)] }); }
    return compose([{ pieces: [], align: 'left', first: 0, left: 0, right: 0, before: 0, after: 0, table: { cols, rows: T } }], [{ cols: [{ x: 0, w: cols.reduce((a, b) => a + b, 0) + 1 }], top: 0, bottom: rows.reduce((a, b) => a + b, 0) + 500 }]).svg[0];
  }
}
/** An object of another program carries a drawing of itself, behind a name and five numbers. */
function unwrap(C: Bytes, at: number) { if (C[at + 1] !== 1) return at; const name = 'METAFILEPICT'; for (let p = at; p < at + 65536 && p + 60 < C.length; p++) if (C[p] === 77 && [...name].every((c, i) => C[p + i] === c.charCodeAt(0))) return p + 13 + 12 + 8; return at; }
/** Patterns and blends are drawn as the colour halfway. */
const mix = (a: number, b: number) => [0, 8, 16].reduce((o, k) => o | ((a >> k & 255) + (b >> k & 255) >> 1) << k, 0);
