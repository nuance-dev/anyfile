// QuarkXPress 3.1 to 4.x, made on a Mac (big end first) or on Windows. Later versions are scrambled another way.
import { ascii, concat, Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { hex, image, n2, page, picture, tint, via, type Pic } from './draw.ts';
import { face } from './fonts.ts';
import { COLUMN, fit, FRAME, type Frame, type Look, type Para, type Rule } from './type.ts';

const NAME: Record<number, string> = { 0x42: '5', 0x43: '6', 0x44: '7', 0x45: '8' };
interface Char { font: string; flags: number; size: number; color: string; up: number }
interface Style { align: number; left: number; first: number; right: number; lead: number; more: boolean; before: number; after: number; above?: Rule; below?: Rule; tabs: NonNullable<Para['tabs']> }
interface Run { s: number; n: number }
interface Story { text: string; chars: Run[]; paras: Run[] }
interface Pen { w: number; color: string; gap?: string; style: number; tips: number }
type Pt = [number, number];
interface Item { kind: 'none' | 'text' | 'pic' | 'group'; shape: string; fill?: string; ink: string; grad?: { type: number; to: string; angle: number }; rot: number; flip: [boolean, boolean]; content: number; link: number; x: number; y: number; w: number; h: number; radius: number; pen: Pen; wrap: boolean; curves?: Pt[][]; poly?: Pt[]; at: number; more?: boolean; cols: number; gap: number; inset: number[]; valign: number; pic?: { rot: number; x: number; y: number; sx: number; sy: number }; path?: boolean }

export async function open(input: Input): Promise<Opened> {
  const d = new Doc(input.bytes), pages = await d.pages(); if (!pages.length) throw new Error('no pages');
  return { view: { kind: 'pages', pages }, facts: { Pages: d.count, 'Pictures not shown': d.lost || undefined, 'Read to the end': d.short ? 'no' : undefined } };
}

class Doc {
  b: Bytes; be: boolean; v: number; lost = 0; count = 0; two = false; short = false; fonts = new Map<number, string>(); colors = new Map<number, string>(['#ffffff', '#000000', '#ed1c24', '#00a651', '#0054a6', '#00aeef', '#ec008c', '#fff200', '#000000'].map((c, i) => [i, c]));
  chars: Char[] = []; styles: Style[] = []; tabs: Style['tabs'][] = []; dashes = new Map<number, number[]>([[1, [3, 2]], [2, [3, 1]], [3, [6, 2, 1, 2]], [4, [0, 2]]]); stripes = new Set<number>(); stories = new Map<number, Story>(); masters: number; n: number; seed: number; step: number; auto: number; uid = 0; seen = new Set<number>(); starts = new Map<number, number[]>();

  constructor(b: Bytes) {
    if (b.length < 768 || ascii(b, 4, 3) !== 'XPR') throw new Error('not a QuarkXPress file'); this.b = b; this.be = b[2] !== 0x49; const r = new Reader(b, !this.be); this.v = r.seek(8).u16() & 0x7fff; if (this.v > 0x39 && this.v < 0x3e) { this.v = 0x3e; this.two = true; }
    if (r.seek(8).u16() & 0x8000 && this.v < 0x41) throw new Error('saved by QuarkXPress Passport, which scrambles its pages'); if (this.v > 0x41) throw new Error(`saved by QuarkXPress ${NAME[this.v] ?? 'in a newer version'}, which scrambles its pages`); if (![0x39, 0x3e, 0x3f, 0x41].includes(this.v)) throw new Error('made by a version of QuarkXPress that is too old to read');
    if (this.v === 0x41) { if (['BK', 'LB'].includes(ascii(b, 12, 2))) throw new Error('a book or library, not a document'); const c = r.seek(34).u16(); this.masters = r.seek(77).u8(); this.step = r.seek(0x52).u16(); this.auto = r.seek(0x58).i32() / 65536; this.seed = r.seek(0x80).u16(); const n = this.clear(c); this.n = n & 0xfffc | n & 3 ^ 3; }
    else { this.n = r.seek(0x40).u16(); this.masters = r.seek(0x40 + 53).u8(); this.auto = r.seek(0x40 + 60).i32() / 65536; r.seek(0x40 + 64 + 84 + 32 + 28); this.seed = r.u16(); this.step = r.u16(); }
  }
  clear(v: number) { return v + this.seed - ((v & this.seed) << 1) & 0xffff; }
  turn(n: number, by: number) { by &= 15; if (!by) return n; const mask = 0xffff >> 16 - by, a = n & mask | n >> 15; let r = by, v = a; while (!(v & 1) && r > 0) { v >>= 1; r--; } const s = by - r; return ((a | 0xffff >> s << s) & mask) << 16 - by & 0xffff | n >> by; }

  /** Blocks of 256 bytes, each run ending with the number of the next one. */
  chain(i: number): Uint8Array {
    const b = this.b, wide = this.v >= 0x39 ? 4 : 2, last = Math.ceil(b.length / 256), out: Bytes[] = [], seen = new Set<number>(); let big = false, r = new Reader(b, !this.be), size = 0;
    while (i > 0 && i <= last && !seen.has(i)) { seen.add(i); r.seek((i - 1) * 256); const n: number = big ? Math.min(r.u16(), last - i + 1) : 1, end: number = (i - 1 + n) * 256 - wide; if (!n || end > b.length) { out.push(b.subarray(r.pos)); break; } out.push(b.subarray(r.pos, end)); size += end - r.pos; if (size > b.length * 2) break; const x: number = r.seek(end).i32(); big = x < 0; i = Math.abs(x); }
    let n = 0; for (const p of out) n += p.length; const o = new Uint8Array(n); n = 0; for (const p of out) { o.set(p, n); n += p.length; } return o;
  }
  color(i: number, shade: number, base = this.colors.get(i) ?? '#000000') { return tint(base, shade < 0 || shade > 1 ? 1 : shade); }

  head(r: Reader) {
    const four = this.v === 0x41, fx = () => r.i32() / 65536, skip = () => { const n = r.u32(); if (n > r.left) throw new Error('the file is damaged'); r.skip(n); }, part = (f: (end: number) => void) => { const n = r.u32(), end = r.pos + n; if (n > r.left) throw new Error('the file is damaged'); try { f(end); } catch (e) { if (!(e instanceof RangeError)) throw e; } r.seek(end); }, dec = new TextDecoder(this.be ? 'macintosh' : 'windows-1252');
    const name = () => { if (this.be) return dec.decode(r.bytes(r.u8())); const z = r.b.indexOf(0, r.pos), s = dec.decode(r.b.subarray(r.pos, z < 0 ? r.b.length : z)); r.seek(z < 0 ? r.b.length : z + 1); return s; };
    for (let i = 0; i < (four ? 5 : 4); i++) skip(); part(() => { const n = r.u16(); for (let i = 0; i < n; i++) { const k = r.i16(); if (four) r.skip(2); this.fonts.set(k, name()); name(); } }); if (four || this.v === 0x3f) skip();
    const rgb = () => hex(r.u16() / 257, r.u16() / 257, r.u16() / 257);
    if (four) part(() => { const at = r.pos; r.skip(14); const n = r.u16(); r.skip(20); const off = [0]; for (let i = 0; i < n; i++) off.push(r.u32() & 0xfffffff); for (let i = 2; i <= n; i++) try { r.seek(at + off[i]); if (r.u16() + r.u16() !== 6) continue; r.skip(30); const id = r.u16(); r.skip(70); const k = r.u16(); if (k && k < off.length) { r.seek(at + off[k] + 16); this.colors.set(id, rgb()); } } catch { /* one colour lost */ } });
    else part(end => { r.skip(1); const n = r.u8(); r.skip(32); for (let i = 0; i < n && r.pos < end; i++) { const id = r.u8(); r.skip(1); this.colors.set(id, rgb()); r.skip(42); const s = r.pos; name(); if (r.pos - s & 1) r.skip(1); } });
    if (four) { let tabs = 0; part(end => { while (r.pos + 244 <= end) { r.skip(90); if (r.u16()) tabs++; r.skip(152); } }); for (let i = 0; i < tabs; i++) skip(); } else skip(); skip(); skip();
    if (four) { part(end => { while (r.pos + 252 <= end) { const s = r.pos, id = r.seek(s + 168).u16(), stripe = r.u8() === 1; r.skip(1); const n = Math.min(42, r.u16()), prop = r.u8() === 1; r.skip(69); const len = fx() || 1; r.seek(s); const v = Array.from({ length: n }, () => fx()); if (stripe) this.stripes.add(id); else if (n > 1) this.dashes.set(id, prop ? v.map(q => q * len) : v); r.seek(s + 252); } }); skip(); const n = r.u32(); if (n < 4 || n > r.left) throw new Error('the file is damaged'); const c = r.u32(); r.skip(n - 4); for (let i = 0; i < c && r.left > 4; i++) skip(); } else skip();
    part(end => { while (r.pos + 40 <= end) { r.skip(four ? 8 : 2); const f = r.i16(), flags = r.u16(), size = fx(); r.skip(4); const id = four ? r.u16() : r.u8(); r.skip(four ? 2 : 1); const color = this.color(id, fx()); r.skip(8); const up = fx(); r.skip(four ? 24 : 14); this.chars.push({ font: this.fonts.get(f) ?? 'Helvetica', flags, size: size > 0 && size < 5000 ? size : 12, color, up }); } });
    const tab = () => { const t = r.u8(), c = r.u8(), fill = r.u16() & 255, at = fx(); return { at, align: (['left', 'center', 'right', 'decimal'] as const)[t] ?? 'left', fill: fill > 32 && fill < 127 ? String.fromCharCode(fill) : undefined, c }; };
    if (four) { const n = r.u32() >> 3; if (n * 8 > r.left) throw new Error('the file is damaged'); const cnt: number[] = []; for (let i = 0; i < n; i++) { r.skip(2); cnt.push(r.u16()); r.skip(4); } for (let i = n - 1; i >= 0; i--) { r.skip(4); this.tabs[i] = Array.from({ length: Math.min(cnt[i], r.left >> 3) }, tab); } }
    const rule = (): Rule => { const w = fx(); four ? r.u16() : r.u8(); const id = four ? r.u16() : r.u8(), color = this.color(id, fx()); return { w, color, left: fx(), right: fx(), off: fx() }; };
    part(end => { while (r.pos + 90 <= end) { r.skip(four ? 8 : 2); const f = r.u8(), [more, a, b] = this.be ? [f & 32, f & 4, f & 2] : [f & 4, f & 32, f & 64]; r.skip(2); const align = r.u8(); r.skip(8); const left = fx(), first = fx(), right = fx(), lead = fx(), before = fx(), after = fx(); if (four) r.skip(4); const above = rule(), below = rule(); let tabs: Style['tabs'] = []; if (four) { const i = r.u16(); r.skip(2); tabs = this.tabs[i] ?? []; } else { r.skip(8); for (let i = 0; i < 20; i++) { const t = tab(); if (t.at >= 0) tabs.push(t); } r.skip(6); } this.styles.push({ align, left, first, right, lead, more: !!more, before, after, tabs, above: a ? above : undefined, below: b ? below : undefined }); } });
    skip();
  }

  story(i: number): Story {
    const had = this.stories.get(i); if (had) return had; const s: Story = { text: '', chars: [], paras: [] }, four = this.v === 0x41; this.stories.set(i, s);
    try {
      const r = new Reader(this.chain(i), !this.be), parts: Bytes[] = []; r.skip(4); let n = r.u32(); for (const end = r.pos + Math.min(n, r.left); r.pos + 6 <= end;) { const k = r.u32(), len = four ? r.u32() : r.u16(), at = (k - 1) * 256; if (k > 0 && at < this.b.length) parts.push(this.b.subarray(at, at + Math.min(len, 256))); }
      const dec = new TextDecoder(this.be ? 'macintosh' : 'windows-1252'); s.text = parts.map(p => dec.decode(p)).join('');
      for (const l of [s.chars, s.paras]) { n = Math.min(r.u32(), r.left); for (const end = r.pos + n; r.pos + 6 <= end;) { const k = four ? r.u32() : r.u16(); l.push({ s: k, n: r.u32() }); } }
    } catch (e) { if (!(e instanceof RangeError)) throw e; }
    return s;
  }

  item(r: Reader): Item {
    const four = this.v === 0x41, fx = () => r.i32() / 65536, be = this.be, o: Item = { kind: 'none', shape: 'rect', ink: '#000', rot: 0, flip: [false, false], content: 0, link: 0, x: 0, y: 0, w: 0, h: 0, radius: 0, pen: { w: 0, color: '#000', style: 0, tips: 0 }, wrap: false, at: 0, cols: 1, gap: 0, inset: [1, 1, 1, 1], valign: 0 };
    const box = () => { const t = fx(), l = fx(), b = fx(), a = fx(); o.x = l; o.y = t; o.w = a - l; o.h = b - t; }, jump = (n: number) => { if (n > r.left) throw new Error('the file is damaged'); r.skip(n); }, rec = () => jump(r.u32());
    const grad = () => { const n = r.u32(), end = r.pos + n; if (n > r.left) throw new Error('the file is damaged'); if (n >= (four ? 36 : 30)) { r.skip(four ? 16 : 10); const type = r.u16() & 255; r.skip(4); const id = four ? r.u16() : r.u8(); if (!four) r.skip(1); const to = this.color(id, fx()), angle = fx(); if (type >= 0x10 && type <= 0x1c) o.grad = { type, to, angle }; } r.seek(end); };
    if (!four) {
      let t = this.clear(r.u8()) & 255, id = r.u8(); o.ink = this.color(id, fx()); o.content = this.clear(r.u32() & 0xffff); const f = r.u8(); if (!(f & (be ? 0x80 : 1))) o.fill = o.ink; o.wrap = !(f & (be ? 2 : 32)); r.skip(1); o.rot = fx(); fx(); o.link = r.u32(); const g = r.u32(); r.skip(4); const a = r.u8(), b = r.u8(), [h, v, bevel, cave] = be ? [a & 128, b & 128, b & 32, b & 64] : [a & 1, b & 1, b & 2, b & 4]; o.flip = [!!h, !!v];
      const S = ['line', 'ortho', 'rect', 'round', 'oval', 'poly']; if (this.v === 0x3f) { const c = r.u8(), s = r.u8(); o.kind = c === 1 ? 'group' : c === 3 ? 'text' : c === 5 ? 'pic' : 'none'; if (c < 1 || c > 5 || !S[s]) throw new Error('the file is damaged'); o.shape = S[s]; o.radius = fx(); } else { const m = ({ 0: ['none', 'line'], 1: ['none', 'ortho'], 3: ['text', 'rect'], 11: ['group', 'rect'], 12: ['pic', 'rect'], 13: ['pic', 'round'], 14: ['pic', 'oval'], 15: ['pic', 'poly'] } as Record<number, [Item['kind'], string]>)[t]; if (!m) throw new Error('the file is damaged'); [o.kind, o.shape] = m; }
      if (o.shape === 'round') o.shape = cave ? 'cave' : bevel ? 'bevel' : 'round'; if (g) grad(); box(); const line = o.shape === 'line' || o.shape === 'ortho', frame = () => { o.pen.w = fx(); const s = fx(); o.pen.color = this.color(r.u8(), s); r.skip(1); }, poly = () => { const n = r.u32(); if (n < 18 || n > r.left) throw new Error('the file is damaged'); r.skip(18); o.poly = Array.from({ length: n - 18 >> 3 }, () => { const y = fx(); return [fx(), y] as Pt; }); if ((n - 18) % 8) r.skip((n - 18) % 8); };
      if (o.kind === 'group') { r.skip(10); const n = r.u16(); r.skip(6); jump(n * 4); }
      else if (o.kind === 'none' && line) { o.pen = { w: fx(), color: o.ink, style: r.u8(), tips: r.u8() }; if (o.pen.style & 128) o.pen.style = 0; }
      else if (o.kind === 'none') { frame(); r.skip(4); const run = r.u32(); r.skip(74); if (o.shape === 'poly') poly(); if (run) rec(); }
      else if (o.kind === 'text') {
        frame(); r.skip(4); const run = r.u32(); o.at = r.u32(); r.skip(4); o.gap = fx(); o.inset = [fx(), fx(), fx(), fx()]; r.skip(8); o.cols = r.u8(); o.valign = r.u8(); r.skip(8); r.skip(4); r.skip(8); if (o.shape === 'poly') poly();
        if (!o.content || !this.on(o)) { r.skip(4); const f = r.u32(); r.skip(4); if (f) rec(); if (!o.content) r.skip(12); } if (run) rec();
      } else {
        frame(); r.skip(4); let run = 0, clip = 0; if (this.v === 0x3f || this.two) { if (this.two) o.radius = fx(); run = r.u32(); r.skip(2); clip = r.u32(); r.skip(14); } else { r.skip(4); if (['round', 'cave', 'bevel'].includes(o.shape)) { o.radius = fx(); o.shape = ['bevel', 'round', 'cave'][r.u8()] ?? 'round'; } else if (o.shape === 'poly') r.skip(5); }
        o.pic = { rot: fx(), ...(fx(), {}), x: fx(), y: fx(), sx: fx(), sy: fx() }; r.skip(22); const more = r.u32(); r.skip(4); if (o.shape === 'poly') poly(); if (run) rec(); if (clip) rec(); if (more) rec();
      } return o;
    }
    const f = r.u8(); r.skip(1); const id = r.u16(); o.ink = this.color(id, fx()); if (!(f & (be ? 0x80 : 1))) o.fill = o.ink; r.skip(4); const cx = r.u32() & 0xffff; o.rot = fx(); fx(); o.link = r.u32(); const ole = r.u32(), g = r.u32(); r.skip(4); const a = r.u8(), b = r.u8(); o.flip = [!!(a & (be ? 128 : 1)), !!(b & (be ? 128 : 1))];
    const c = this.clear(r.u8()) & 255; this.seed = this.turn(this.seed, c); o.content = this.clear(cx); const s = this.clear(r.u8()) & 255; const K = ({ 0: 'none', 2: 'group', 3: 'text', 4: 'pic' } as const)[c], H = ({ 1: 'line', 2: 'ortho', 4: 'curve', 5: 'rect', 6: 'round', 7: 'cave', 8: 'bevel', 9: 'oval', 11: 'shape' } as Record<number, string>)[s]; if (!K || !H) throw new Error('the file is damaged'); o.kind = K; o.shape = H;
    const curves = () => { const n = r.u32(), at = r.pos, end = at + n; if (n > r.left) throw new Error('the file is damaged'); try { r.skip(2); const k = r.u16(); if (k > n / 24) throw new RangeError(); box(); const off = Array.from({ length: k }, () => r.u32()); o.curves = off.map(q => { r.seek(at + q + 2); const m = r.u16(); if (m > n / 8) throw new RangeError(); r.skip(16); return Array.from({ length: m }, () => { const y = fx(); return [fx(), y] as Pt; }); }); } catch (e) { if (!(e instanceof RangeError)) throw e; } r.seek(end); };
    if (o.kind === 'group') { r.skip(68); box(); r.skip(24); if (g) grad(); const n = r.u16(); r.skip(10); jump(n * 4); }
    else {
      const free = o.shape === 'curve' || o.shape === 'shape', line = o.shape === 'line' || o.shape === 'ortho' || o.shape === 'curve'; o.pen.w = fx(); const sh = fx(); o.pen.color = this.color(r.u16(), sh); const gi = r.u16(); o.pen.gap = this.color(gi, fx()); o.pen.tips = r.u8() >> 2 & 15; const bitmap = r.u8() === 1, st = r.u16(); o.pen.style = bitmap ? 0 : st; if (line) { o.pen.color = o.ink; }
      r.skip(4); o.wrap = r.u8() === 1; r.skip(39); if (free) r.skip(o.kind === 'pic' ? 40 : 44); else { r.skip(4); box(); if (!line) o.radius = fx(); r.skip(line ? 24 : o.kind === 'pic' ? 16 : 20); }
      const tail = () => { if (!o.content || !this.on(o)) { r.skip(4); const f = r.u32(); r.skip(4); if (f) rec(); if (!o.content) r.skip(16); } };
      if (o.kind === 'none') { if (g) grad(); if (free) curves(); }
      else if (o.kind === 'pic') { rec(); if (g) grad(); r.skip(24); o.pic = { rot: fx(), ...(fx(), {}), x: fx(), y: fx(), sx: fx(), sy: fx() }; r.skip(76); if (o.content && !ole && r.left > 8 && /^[A-Z]{3}/.test(ascii(r.b, r.pos + 4, 4))) rec(); if (free) curves(); }
      else if (line) { if (g) grad(); o.path = true; o.at = r.u32(); r.skip(44 + 8 + 4 + 4 + 4); if (free) curves(); tail(); }
      else { if (g) grad(); o.at = r.u32(); r.skip(4); o.gap = fx(); o.inset = [fx(), fx(), fx(), fx()]; r.skip(8); o.cols = r.u8(); o.valign = r.u8(); r.skip(10 + 8 + 12); if (free) curves(); tail(); }
    }
    this.seed = this.seed + this.step & 0xffff; this.step = this.turn(this.step, o.content); return o;
  }

  /** Whether a text box carries on a story that began in another box; such a box names its place in the row, not a block. */
  on(o: Item) { const on = o.at > 0 || o.content > 0 && (o.content < 4 || this.seen.has(o.link)); if (!on && o.content) this.seen.add(o.link); o.more = on; return on; }

  async pages(): Promise<Page[]> {
    const r = new Reader(this.chain(3), !this.be), four = this.v === 0x41, fx = () => r.i32() / 65536; this.head(r); const all: [number[][], Item[]][] = [], out: Page[] = [], total = Math.min(this.n + this.masters, 20000);
    for (let i = 0; i < total; i++) {
      const sheets: number[][] = []; const items: Item[] = [];
      try {
        r.skip(6); const c = r.u16(); if (!c || c > 2) throw new Error('the file is damaged'); r.skip(2); for (let k = 0; k < c; k++) { sheets.push([fx(), fx(), fx(), fx()]); r.skip(four ? 48 : 44); } for (let k = 0; k < 2 * c + 2; k++) { const n = r.u32(); if (n > r.left) throw new Error('the file is damaged'); r.skip(n); } if (!this.be) r.skip(4); const nl = r.u32(); if (nl > r.left) throw new Error('the file is damaged'); r.skip(nl);
        let n = r.u32(); if (four) { n = this.clear(n & 0xffff); this.seed = this.seed + 0xffff - this.step & 0xffff; } if (n > r.left / 20) throw new Error('the file is damaged'); for (let k = 0; k < n; k++) { items.push(this.item(r)); if (!four) this.seed = this.seed + this.step & 0xffff; }
      } catch (e) { if (!all.length && !(i >= this.masters && items.length)) throw e; if (i >= this.masters && items.length && sheets.length) all.push([sheets, items]); this.short = true; break; }
      if (i >= this.masters) all.push([sheets, items]);
    }
    const heads = new Map<number, number>(); for (const [, l] of all) { l.reverse(); for (const o of l) if (o.kind === 'text' && o.content && !o.more && o.link) heads.set(o.link, o.content); }
    for (const [, l] of all) for (const o of l) if (o.kind === 'text' && o.content) { if (o.more) o.content = heads.get(o.link) ?? 0; if (!o.content) continue; const s = this.starts.get(o.content) ?? []; if (!o.more || o.at) s.push(o.at); else o.content = 0; this.starts.set(o.content, s); } for (const s of this.starts.values()) s.sort((a, b) => a - b);
    for (const [s, l] of all) out.push(await this.sheet(s, l)); return out;
  }

  async sheet(s: number[][], items: Item[]): Promise<Page> {
    const x0 = Math.min(...s.map(p => p[1])), y0 = Math.min(...s.map(p => p[0])), w = Math.max(...s.map(p => p[3])) - x0, h = Math.max(...s.map(p => p[2])) - y0; if (!(w > 1 && h > 1 && w < 30000 && h < 30000)) throw new Error('the page size is damaged'); const from = this.count; this.count += s.length;
    let o = ''; for (let i = 0; i < items.length; i++) o += await this.draw(items[i], items.slice(i + 1), p => from + (s.length > 1 && p >= s[1][1] - .5 ? 2 : 1));
    const paper = s.map(p => `<rect x="${n2(p[1])}" y="${n2(p[0])}" width="${n2(p[3] - p[1])}" height="${n2(p[2] - p[0])}" fill="#fff"/>`).join(''); return { w, h, svg: page(w, h, paper + o, `${n2(x0)} ${n2(y0)} ${n2(w)} ${n2(h)}`) };
  }

  outline(o: Item): string {
    const { w, h } = o, X = (v: number) => n2(v), r = Math.min(Math.abs(o.radius), w / 2, h / 2), local = (p: Pt) => `${n2(p[0] - o.x)} ${n2(p[1] - o.y)}`;
    if (o.curves) return o.curves.map(c => { if (c.length < 4) return ''; let d = `M${local(c[1])}`; for (let i = 1; i + 3 < c.length; i += 3) d += `C${local(c[i + 1])} ${local(c[i + 2])} ${local(c[i + 3])}`; return d + (o.shape === 'shape' ? 'Z' : ''); }).join('');
    if (o.poly && o.poly.length > 1) return 'M' + o.poly.map(local).join('L') + 'Z'; if (o.shape === 'line' || o.shape === 'ortho') return `M0 0L${X(w)} ${X(h)}`; if (o.shape === 'oval') return `M0 ${X(h / 2)}A${X(w / 2)} ${X(h / 2)} 0 1 1 ${X(w)} ${X(h / 2)}A${X(w / 2)} ${X(h / 2)} 0 1 1 0 ${X(h / 2)}Z`;
    if (r > 0 && ['round', 'cave', 'bevel'].includes(o.shape)) { const a = (x: number, y: number) => o.shape === 'bevel' ? `L${X(x)} ${X(y)}` : `A${X(r)} ${X(r)} 0 0 ${o.shape === 'round' ? 1 : 0} ${X(x)} ${X(y)}`; return `M${X(r)} 0H${X(w - r)}${a(w, r)}V${X(h - r)}${a(w - r, h)}H${X(r)}${a(0, h - r)}V${X(r)}${a(r, 0)}Z`; } return `M0 0H${X(w)}V${X(h)}H0Z`;
  }
  async draw(o: Item, over: Item[], number: (x: number) => number): Promise<string> {
    if (o.kind === 'group' || Math.abs(o.w) > 1e5 || Math.abs(o.h) > 1e5) return ''; const d = this.outline(o), line = ['line', 'ortho', 'curve'].includes(o.shape), pen = o.pen, id = `q${++this.uid}`; let s = '', defs = '', fill = line ? 'none' : o.fill ?? 'none';
    if (o.grad && !line && o.fill) { const g = o.grad, round = g.type >= 0x19, stops = g.type === 0x18 ? [[0, o.fill], [.5, g.to], [1, o.fill]] : [[0, round ? g.to : o.fill], [1, round ? o.fill : g.to]], st = stops.map(([p, c]) => `<stop offset="${p}" stop-color="${c}"/>`).join(''), t = -g.angle * Math.PI / 180, cx = Math.cos(t) / 2, cy = Math.sin(t) / 2; defs += round ? `<radialGradient id="${id}">${st}</radialGradient>` : `<linearGradient id="${id}" x1="${n2(.5 - cx)}" y1="${n2(.5 - cy)}" x2="${n2(.5 + cx)}" y2="${n2(.5 + cy)}">${st}</linearGradient>`; fill = `url(#${id})`; }
    if (fill !== 'none') s += `<path d="${d}" fill="${fill}" fill-rule="evenodd"/>`;
    if (o.kind === 'pic' && o.content) { const p = await this.shown(o); if (p) { defs += `<clipPath id="${id}c"><path d="${d}"/></clipPath>`; s += `<g clip-path="url(#${id}c)"${o.fill ? '' : ' style="mix-blend-mode:multiply"'}>${p}</g>`; } else this.lost++; }
    if (o.kind === 'text' && o.content && !o.path) s += this.words(o, over, number(o.x + o.w / 2));
    if (pen.w > 0 && (line || pen.w < 200)) { const D = this.dashes.get(pen.style), k = pen.w; s += `<path d="${d}" fill="none" stroke="${pen.color}" stroke-width="${n2(line ? k : k * 2)}"${D ? ` stroke-dasharray="${D.map(v => n2(v * k)).join(' ')}"${pen.style === 4 ? ' stroke-linecap="round"' : ''}` : ''}${line ? '' : ` clip-path="url(#${id}f)"`}/>`; if (!line) defs += `<clipPath id="${id}f"><path d="${d}"/></clipPath>`; if (line && pen.tips && !o.curves) { const L = Math.hypot(o.w, o.h) || 1, tip = (x: number, y: number, f: number) => `<path transform="matrix(${n2(o.w / L * f)} ${n2(o.h / L * f)} ${n2(-o.h / L * f)} ${n2(o.w / L * f)} ${n2(x)} ${n2(y)})" d="M0 0L${n2(-k * 4)} ${n2(-k * 1.5)}L${n2(-k * 3.8)} 0L${n2(-k * 4)} ${n2(k * 1.5)}Z" fill="${pen.color}"/>`; if ([1, 3, 5].includes(pen.tips)) s += tip(o.w, o.h, 1); if ([2, 4, 5].includes(pen.tips)) s += tip(0, 0, -1); } }
    if (!s) return ''; const spin = o.rot ? ` rotate(${n2(-o.rot)} ${n2(o.w / 2)} ${n2(o.h / 2)})` : ''; return `${defs ? `<defs>${defs}</defs>` : ''}<g transform="translate(${n2(o.x)} ${n2(o.y)})${spin}">${s}</g>`;
  }
  pics = new Map<number, Promise<{ p: Pic; w: number; h: number } | null>>();
  /** The preview Quark keeps of an imported picture: a Mac picture, or a Windows bitmap behind 50 bytes. */
  async look(i: number) {
    const c = this.chain(i), r = new Reader(c, !this.be); if (c.length < 60) return null; const n = r.u32();
    if (this.be) { const b = c.subarray(4, 4 + n), [, t, l, d, a] = [r.u16(), r.i16(), r.i16(), r.i16(), r.i16()]; const p = await via(() => import('../image-legacy/open.ts'), 'pict', concat([new Uint8Array(512), b])).catch(() => null); return p && { p, w: a - l, h: d - t }; }
    const [l, t, a, d] = [r.seek(8).i16(), r.i16(), r.i16(), r.i16()], b = c.subarray(50, 50 + n), p = await picture(b); return p && { p, w: a - l || p.w, h: d - t || p.h };
  }
  async shown(o: Item): Promise<string> {
    if (!this.pics.has(o.content)) this.pics.set(o.content, this.look(o.content).catch(() => null)); const v = await this.pics.get(o.content)!, q = o.pic!; if (!v || !(v.w > 0 && v.h > 0) || !(q.sx > .0005 && q.sy > .0005)) return '';
    const w = v.w * q.sx, h = v.h * q.sy, s = image(v.p, q.x, q.y, w, h), f = o.flip[0] || o.flip[1] ? ` transform="matrix(${o.flip[0] ? -1 : 1} 0 0 ${o.flip[1] ? -1 : 1} ${o.flip[0] ? n2(o.w) : 0} ${o.flip[1] ? n2(o.h) : 0})"` : ''; const t = q.rot ? `<g transform="rotate(${n2(-q.rot)} ${n2(q.x + w / 2)} ${n2(q.y + h / 2)})">${s}</g>` : s; return f ? `<g${f}>${t}</g>` : t;
  }

  words(o: Item, over: Item[], number: number): string {
    const st = this.story(o.content), to = (this.starts.get(o.content) ?? []).find(a => a > o.at) ?? st.text.length; if (to <= o.at) return '';
    const [t, l, r, b] = o.inset, cols = Math.max(1, Math.min(30, o.cols || 1)), cw = Math.max(1, (o.w - l - r - o.gap * (cols - 1)) / cols), base = this.auto;
    const paras: Para[] = []; let at = 0, ci = 0, cp = 0, pi = 0, pp = 0; const T = st.text;
    while (at < T.length && at < to) {
      while (pi < st.paras.length - 1 && pp + st.paras[pi].n <= at) pp += st.paras[pi++].n; const y = this.styles[st.paras[pi]?.s] ?? this.styles[0]; let e = T.indexOf('\r', at); e = e < 0 ? T.length : e + 1; const pieces: Para['pieces'] = []; let p = at, big = 0;
      while (p < e) {
        while (ci < st.chars.length - 1 && cp + st.chars[ci].n <= p) cp += st.chars[ci++].n; const q = Math.min(e, ci < st.chars.length - 1 ? cp + st.chars[ci].n : e), c = this.chars[st.chars[ci]?.s] ?? this.chars[0] ?? { font: 'Helvetica', flags: 0, size: 12, color: '#000000', up: 0 }, a = Math.max(p, o.at), z = Math.min(q, to); big = Math.max(big, c.size);
        if (z > a) { const f = c.flags, sup = f & 0x120 ? 1 : f & 0x40 ? -1 : 0, size = sup ? c.size * .6 : c.size, look: Look = { face: face(c.font, '', !!(f & 1), !!(f & 2)), size, lead: y && y.lead > 0 && !y.more ? y.lead : 0, color: f & 8 ? 'none' : c.color, under: !!(f & 0x1004), strike: !!(f & 0x200), caps: f & 0x400 ? 'all' : f & 0x800 ? 'small' : undefined, rise: c.up * c.size + (sup > 0 ? c.size * .33 : sup < 0 ? -c.size * .33 : 0) || undefined, ...(f & 8 ? { stroke: c.color, strokeW: .4 } : {}) }; pieces.push({ t: T.slice(a, z).replace(/\r/g, '').replace(/\x04/g, String(number)).replace(/\x07/g, '\n').replace(/\x0b/g, COLUMN).replace(/\x0c/g, FRAME).replace(/[\x00-\x08\x0e-\x1f]/g, ''), s: look }); }
        p = q;
      }
      if (pieces.length) { const whole = at >= o.at, extra = y?.more ? y.lead : 0; paras.push({ pieces, align: (['left', 'center', 'right', 'justify', 'full'] as const)[y?.align ?? 0] ?? 'left', first: whole ? y?.first ?? 0 : 0, left: y?.left ?? 0, right: y?.right ?? 0, before: whole ? y?.before ?? 0 : 0, after: y?.after ?? 0, auto: (base > 0 && base <= 1 ? 1 + base : base ? 1 + base / (big || 12) : 1.2) + extra / (big || 12), tabs: y?.tabs, above: whole ? y?.above : undefined, below: y?.below }); }
      at = e;
    }
    const push = o.rot ? [] : over.filter(q => q.wrap && q.kind !== 'group' && !q.path && q.w > 0 && q.h > 0 && q.x < o.x + o.w && q.x + q.w > o.x && q.y < o.y + o.h && q.y + q.h > o.y && !(q.x <= o.x + 2 && q.x + q.w >= o.x + o.w - 2 && q.y <= o.y + 4 && q.y + q.h >= o.y + o.h - 4)).map(q => [q.x - o.x - 1, q.y - o.y - 1, q.x + q.w - o.x + 1, q.y + q.h - o.y + 1]);
    const F: Frame = { cols: Array.from({ length: cols }, (_, i) => ({ x: l + i * (cw + o.gap), w: cw })), top: t, bottom: o.h - b, valign: (['top', 'center', 'bottom', 'justify'] as const)[o.valign] ?? 'top', first: 'ascent', hang: true, blocked: push.length ? (y0, y1) => {   // in each column, words keep to the wider side
      const hit = push.filter(q => q[1] < y1 && q[3] > y0).map(q => [q[0], q[2]] as [number, number]); if (!hit.length) return hit;
      return Array.from({ length: cols }, (_, i) => l + i * (cw + o.gap)).flatMap(x => { let a = x, best = [x, x]; for (const [p, q] of [...hit, [x + cw, x + cw]].sort((m, n) => m[0] - n[0])) { if (Math.min(p, x + cw) - a > best[1] - best[0]) best = [a, Math.min(p, x + cw)]; a = Math.max(a, q); } return [[x - .1, best[0]], [best[1], x + cw + .1]] as [number, number][]; });
    } : undefined };
    return fit(paras, [F], .75).svg[0];
  }
}
