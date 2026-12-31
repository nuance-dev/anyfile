// PageMaker 4 to 7, from a Mac (big end first) or from Windows. The file remembers every line of text with its place and width, so the pages come out as they were set.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { cmyk, esc, hex, image, n2, page, picture, tint, via, type Pic } from './draw.ts';
import { face, wide, type Face } from './fonts.ts';
import { streams } from './ole.ts';
import { signs } from './symbols.ts';

interface Rec { t: number; n: number; at: number }
interface Look { face: Face; font: string; size: number; color: string; flags: number; shift: number; track: number }
interface Rule { w: number; color: string; left: number; right: number }
interface Para { n: number; align: number; above?: Rule; below?: Rule; tabs: { at: number; lead: number }[] }
interface Seg { from: number; n: number; lead: number; base: number; x: number; w: number }
interface Frame { id: number; from: number; to: number; w: number; segs: Seg[] }
interface Story { raw: string; text: string; looks: { to: number; look: Look }[]; paras: (Para & { from: number })[]; frames: Frame[]; inline: { at: number; o: number }[] }
interface Run { t: string; look: Look; room?: number }
interface Rect { l: number; t: number; r: number; b: number }
const TW = 1 / 20, MARK: Record<string, string> = { '\x04': '\u2022', '\x05': '\u2013', '\x06': '\u2014', '\x0a': '\u201c', '\x0b': '\u201d', '\x19': '\u2003', '\x1a': '\u2002', '\x1b': '\u2009' };
const LINES = [0, .25, .5, 1, 2, 4, 6, 8, 12, 5, 5, 5, 6, 4, 4, 4], SHAPES = new Set([1, 3, 4, 5, 6, 10, 11, 12, 14]);

export async function open(input: Input): Promise<Opened> {
  let b = input.bytes; if (b[0] === 0xd0 && b[1] === 0xcf) { const s = streams(b).get('PageMaker'); if (!s) throw new Error('not a PageMaker file'); b = s; }
  const d = new Doc(b), pages = await d.pages(); if (!pages.length) throw new Error('no pages');
  return { view: { kind: 'pages', pages }, facts: { Pages: d.count, 'Pictures not shown': d.lost || undefined } };
}

class Doc {
  b: Bytes; le: boolean; v: number; r: Reader; lost = 0; count = 0; seqs = new Map<number, Rec[]>(); types = new Map<number, Rec[]>(); size: number; colors: string[] = []; fonts: string[] = []; turns = new Map<number, number[]>(); stories = new Map<number, Story | null>(); fits = new Map<string, number>(); pics = new Map<number, Promise<Pic | null>>(); uid = 0;

  constructor(b: Bytes) {
    if (b.length < 256 || !(b[6] === 0xff && b[7] === 0x99 || b[6] === 0x99 && b[7] === 0xff)) throw new Error('not a PageMaker file'); this.b = b; this.le = b[6] === 0xff; this.r = new Reader(b, this.le);
    const w = this.u16(10); if (w >> 8 !== 2) throw new Error('made by a version of PageMaker that is too old to read'); const m = w & 255; this.v = m <= 4 ? 4 : m < 8 ? 5 : 6; this.contents();
    const shapes = this.types.get(0x19) ?? [], good = (s: number) => shapes.reduce((a, r) => { for (let i = 0; i < r.n && r.at + i * s < b.length; i++) if (SHAPES.has(b[r.at + i * s])) a++; return a; }, 0), sizes = this.v === 4 ? [58] : this.v === 5 ? [78] : [258, 136]; this.size = sizes.reduce((a, s) => good(s) > good(a) ? s : a);
    this.looks();
  }
  u16(o: number) { return o + 2 <= this.b.length ? this.r.seek(o).u16() : 0; }
  i16(o: number) { return o + 2 <= this.b.length ? this.r.seek(o).i16() : 0; }
  u32(o: number) { return o + 4 <= this.b.length ? this.r.seek(o).u32() : 0; }
  i32(o: number) { return this.u32(o) | 0; }
  /** Two numbers, x first on Windows and y first on a Mac. */
  pt(o: number): [number, number] { const a = this.i16(o), b = this.i16(o + 2); return this.le ? [a, b] : [b, a]; }
  box(o: number): Rect { const [l, t] = this.pt(o), [r, b] = this.pt(o + 4); return { l, t, r, b }; }

  contents() {
    let seq = 0, left = Math.min(1e5, this.b.length / 10); const seen = new Set<number>(), add = (t: number, n: number, at: number) => { const r = { t, n, at }; this.seqs.get(seq)?.push(r) ?? this.seqs.set(seq, [r]); this.types.get(t)?.push(r) ?? this.types.set(t, [r]); };
    const walk = (o: number, n: number, sub: number | null, deep: number) => {
      if (!n || !o || seen.has(o) || deep > 8) return; seen.add(o);
      for (let i = 0; i < n && o + 10 <= this.b.length && left-- > 0; i++) {
        const t = this.b[o + 1], c = this.u16(o + 2), at = this.u32(o + 4); let kind = 0; o += 10; if (sub === null && (t || !c)) { kind = this.b[o + 1] ?? 0; o += 6; }
        if (sub !== null) { if (c && at) add(t || sub, c, at); } else if (!t && c) walk(at, c, null, deep + 1); else { if (t === 1) walk(at, c, kind, deep + 1); else if (t && c && at) add(t, c, at); seq++; }
      }
    };
    walk(this.u32(0x30), this.u16(0x2e), null, 0); if (!this.types.has(0x18) || !this.types.has(5)) throw new Error('the file is damaged');
  }
  /** Where each row of a table starts. */
  rows(list: Rec[] | undefined, size: number): number[] { const o: number[] = []; for (const r of list ?? []) for (let i = 0; i < r.n && r.at + (i + 1) * size <= this.b.length; i++) { o.push(r.at + i * size); if (o.length > 4e5) return o; } return o; }
  name(o: number, n: number) { let s = ''; for (let i = 0; i < n; i++) { const c = this.b[o + i]; if (!c) break; s += String.fromCharCode(c); } return s; }
  bytes(seq: number): Bytes { const l = (this.seqs.get(seq) ?? []).map(r => this.b.subarray(r.at, r.at + r.n)); if (l.length === 1) return l[0]; let n = 0; for (const p of l) n += p.length; if (n > this.b.length * 2) return new Uint8Array(); const o = new Uint8Array(n); n = 0; for (const p of l) { o.set(p, n); n += p.length; } return o; }

  looks() {
    const b = this.b, v6 = this.v === 6; this.fonts = this.rows(this.types.get(0x13), this.v === 4 ? 144 : 94).map(o => this.name(o, 63));
    for (const o of this.rows(this.types.get(0x15), v6 ? 210 : this.v === 5 ? 86 : 64)) {
      const n = this.name(o, 32), model = b[o + (v6 ? 0x22 : 0x20)], c = o + (v6 ? 0x26 : 0x22);
      this.colors.push(n === 'Registration' || n === 'Black' ? '#000000' : n === 'Paper' || n === 'None' ? '#ffffff' : model === 0x18 && v6 ? hex(b[c], b[c + 1], b[c + 2]) : model === 0x18 ? (this.le ? hex(b[o + 0x2e], b[o + 0x2f], b[o + 0x30]) : hex(b[o + 0x2e], b[o + 0x30], b[o + 0x32])) : hex(...cmyk(...[0, 2, 4, 6].map(i => this.u16(c + i) / 65535) as [number, number, number, number])));
    }
    for (const o of this.rows(this.types.get(0x28), 26)) this.turns.set(this.u32(o + 22), [this.i32(o) / 1000, this.i32(o + 4) / 1000, ...Object.values(this.box(o + 10)), ...this.pt(o + 18)]);
  }
  color(i: number, share = 1) { return tint(this.colors[i] ?? '#000000', share); }

  story(id: number): Story | null {
    let s = this.stories.get(id); if (s !== undefined) return s; const four = this.v === 4, o = this.rows(this.types.get(0x1a), four ? 34 : 36).find(o => this.u32(o + (four ? 30 : 32)) === id); this.stories.set(id, null); if (o === undefined) return null;
    const [fr, li, tx, ch, pa, st, inl] = [0, 2, 4, 6, 8, 10, 12].map(k => this.seqs.get(this.u16(o + k))), body = this.bytes(tx ? this.u16(o + 4) : -1); let raw = ''; for (let i = 0; i < body.length; i += 8192) raw += String.fromCharCode(...body.subarray(i, i + 8192));
    const text = new TextDecoder(this.le ? 'windows-1252' : 'macintosh').decode(body); s = { raw, text, looks: [], paras: [], frames: [], inline: [] };
    let p = 0; for (const o of this.rows(ch, four ? 26 : 30)) {
      const f = this.u16(o + 10), size = this.u16(o + 4) / 10, up = f & 0x200, down = f & 0x400, part = this.u16(o + 18) / 1000 || .583, font = this.fonts[this.u16(o + 2)] ?? 'Times', share = this.v === 6 ? Math.min(100, this.u16(o + 28)) / 100 : 1;
      s.looks.push({ to: p += this.u16(o), look: { face: face(font, '', !!(f & 1), !!(f & 2)), font, size: up || down ? size * part : size, color: f & 0x20 ? '#ffffff' : this.color(this.u16(o + 8), share), flags: f, shift: up ? size * .333 : down ? -size * .333 : 0, track: 0 } });
    }
    const v6 = this.v === 6, tabs = this.rows(st, 164); p = 0;
    this.rows(pa, v6 ? 80 : four ? 70 : 76).forEach((o, i) => {
      const rule = (q: number): Rule | undefined => { if (!(this.u16(q) & 1)) return; const e = q + (four ? 4 : 8); return { w: four ? LINES[this.b[q + 3]] ?? 1 : this.u32(q + 4) / 1280, color: this.color(this.u16(e), v6 ? this.u16(e + 2) / 100 : 1), left: this.i16(e + (v6 ? 4 : 2)), right: this.i16(e + (v6 ? 6 : 4)) }; }, q = o + (four ? 46 : 44), t = tabs[i], n = this.u16(o);
      s!.paras.push({ from: p, n, align: this.b[o + 3], above: rule(q), below: rule(q + (v6 ? 18 : four ? 12 : 16)), tabs: t === undefined ? [] : Array.from({ length: Math.min(40, this.u16(t + 2) >> (four && this.le ? 8 : 0)) }, (_, k) => ({ at: this.u16(t + 4 + k * 4), lead: this.b[t + 7 + k * 4] })) }); p += n;
    });
    const segs = this.rows(li, 16); let si = 0; p = 0;
    for (const o of this.rows(fr, 24)) {
      const f: Frame = { id: this.u32(o + 20), from: p, to: p + this.u16(o), w: this.u16(o + 10), segs: [] };
      for (let k = this.u16(o + 4); k > 0 && si < segs.length; k--, si++) { const g = segs[si], n = this.u16(g); f.segs.push({ from: p, n, lead: this.i16(g + 6), base: this.i16(g + 8), x: this.i16(g + 10), w: this.u16(g + 12) }); p += n; } s.frames.push(f); p = f.to;
    }
    if (inl) for (let step = this.size + 8; step < this.size + 60; step += 2) { const q = this.rows(inl, step), n = q.map(o => this.u16(o)); if (q.length < 2 || n.reduce((a, c) => a + c, 0) !== raw.length && Math.abs(n.reduce((a, c) => a + c, 0) - raw.length) > 1 || !q.slice(0, -1).every(o => SHAPES.has(this.b[o + 4]))) continue; let at = 0; q.slice(0, -1).forEach((o, i) => s!.inline.push({ at: (at += n[i]) - 1, o: o + 4 })); break; }
    this.stories.set(id, s); return s;
  }

  /** The words of a stretch of text in runs of one look. */
  runs(s: Story, from: number, to: number, no: string): Run[] {
    const o: Run[] = []; let i = s.looks.findIndex(l => l.to > from); if (i < 0) i = s.looks.length - 1; if (i < 0) return o;
    while (from < to) {
      const l = s.looks[i], end = i === s.looks.length - 1 ? to : Math.min(to, l.to), sign = signs(l.look.font, s.raw.slice(from, end)); let t = '';
      for (let k = from; k < end; k++) { const c = s.raw[k], last = k === to - 1; if (c === '\x11') { const q = s.inline.find(q => q.at === k), b = q && this.box(q.o + (this.v === 4 ? 4 : 6)); if (t) o.push({ t, look: l.look }); t = ''; o.push({ t: '', look: l.look, room: b ? Math.max(0, b.r - b.l) * TW : 0 }); continue; } t += c === '\x18' ? no : c >= '\x15' && c <= '\x17' ? (last ? '-' : '') : MARK[c] ?? (c < ' ' ? '' : sign ? sign[k - from] : s.text[k] === '\xad' ? (last ? '-' : '') : s.text[k]); }
      if (l.look.flags & 0x800) t = t.toUpperCase();
      if (l.look.flags & 0x1000) for (const m of t.matchAll(/(\p{Ll}+)|(\P{Ll}+)/gu)) o.push({ t: m[0].toUpperCase(), look: m[1] ? { ...l.look, size: l.look.size * .7 } : l.look }); else if (t) o.push({ t, look: l.look }); from = end; i++;
    }
    const z = o.at(-1); if (z) z.t = z.t.replace(/ +$/, ''); return o;
  }
  width(r: Run[]) { let w = 0; for (const { t, look: l, room } of r) w += room ?? wide(t, l.face) * l.size * (l.face.own ? 1 : l.face.k * (this.fits.get(l.face.key) ?? 1)); return w; }
  /** How much wider or narrower the typefaces used really are than the ones standing in for them, learned from every line whose width is on record. */
  learn(ids: Iterable<number>) {
    const seen = new Map<string, number[]>(); for (const id of ids) { const s = this.story(id); if (!s) continue; let k = 0; for (const p of s.paras) { if (p.align >= 3) continue; for (const f of s.frames) for (const g of f.segs) { if (g.from < p.from || g.from >= p.from + p.n || g.w < 200 || k++ > 4000) continue; const r = this.runs(s, g.from, g.from + g.n, '1'); if (!r.length || r.some(q => q.look.face !== r[0].look.face)) continue; const w = this.width(r); if (w > 5) { const l = seen.get(r[0].look.face.key); l ? l.push(g.w * TW / w) : seen.set(r[0].look.face.key, [g.w * TW / w]); } } } }
    for (const [k, l] of seen) { l.sort((a, b) => a - b); const m = l[l.length >> 1]; if (m > .5 && m < 1.8) this.fits.set(k, m); }
  }

  text(s: Story, f: Frame, x0: number, y0: number, no: string): string {
    const out: string[] = []; let y = y0, base = y0;
    f.segs.forEach((g, i) => {
      if (g.lead) base = y + g.base * TW; const top = y; y += g.lead * TW; if (!g.n) return; const more = f.segs[i + 1], p = s.paras.find(p => g.from >= p.from && g.from < p.from + p.n), ends = !!p && g.from + g.n >= p.from + p.n;
      if (p?.above && g.from === p.from) out.push(this.rule(p.above, x0, f.w, top, 1)); if (p?.below && ends) out.push(this.rule(p.below, x0, f.w, Math.max(y, top), -1));
      const r = this.runs(s, g.from, g.from + g.n, no); if (!r.length) return; const room = r.reduce((a, q) => a + (q.room ?? 0), 0), w = this.width(r) - room, want = g.w * TW - room; let k = 1, gap = 0; const gaps = r.reduce((a, q) => a + q.t.split(' ').length - 1, 0);
      if (w > 0 && want > 0) { k = want / w; if (p && p.align >= 3 && gaps && !ends || p?.align === 4 && gaps) { const size = r[0].look.size; gap = (want - w) / gaps; k = 1; if (gap < -.12 * size) { gap = -.12 * size; k = (want - gap * gaps) / w; } } } if (!(k > .4 && k < 2.5)) k = 1; let x = x0 + g.x * TW;
      for (const q of r) {
        if (q.room !== undefined) { x += q.room; continue; } const l = q.look, c = l.face.own ? 1 : l.face.k * (this.fits.get(l.face.key) ?? 1), W = wide(q.t, l.face) * l.size * c * k + gap * (q.t.split(' ').length - 1); let sx = c * k, ls = 0; if (sx > 1.25 && [...q.t].length > 1) { ls = (sx - 1.12) * wide(q.t, l.face) * l.size / [...q.t].length; sx = 1.12; }
        const deco = [l.flags & 4 && 'underline', l.flags & 0x100 && 'line-through'].filter(Boolean).join(' '), hollow = l.flags & 8, el = (dx: number, dy: number, fill: string, more = '') => `<text transform="matrix(${Math.round(sx * 1e4) / 1e4} 0 0 1 ${n2(x + dx)} ${n2(base - l.shift + dy)})" font-family="${esc(l.face.css)}" font-size="${n2(l.size)}"${l.face.weight !== 400 ? ` font-weight="${l.face.weight}"` : ''}${l.face.italic ? ' font-style="italic"' : ''} fill="${fill}"${gap ? ` word-spacing="${n2(gap / sx)}"` : ''}${ls ? ` letter-spacing="${n2(ls / sx)}"` : ''}${deco ? ` text-decoration="${deco}"` : ''}${more} xml:space="preserve">${esc(q.t)}</text>`;
        if (q.t.trim()) { if (l.flags & 0x10) out.push(el(l.size * .06, l.size * .06, tint(l.color, .4))); out.push(hollow ? el(0, 0, '#ffffff', ` stroke="${l.color}" stroke-width="${n2(l.size * .025)}"`) : el(0, 0, l.color)); } x += W;
      }
      if (p && more && !more.lead && s.raw[g.from + g.n - 1] === '\t') { const t = p.tabs.find(t => t.at > g.x + g.w), to = x0 + more.x * TW; if (t && t.lead >= 1 && t.lead <= 3 && to - x > 6) { const size = r[0].look.size; out.push(`<path d="M${n2(x + size * .2)} ${n2(base - (t.lead === 1 ? size * .04 : t.lead === 2 ? size * .25 : -size * .1))}H${n2(to - size * .2)}" fill="none" stroke="${r[0].look.color}" ${t.lead === 1 ? `stroke-width="${n2(size * .1)}" stroke-linecap="round" stroke-dasharray="0 ${n2(size * .25)}"` : t.lead === 2 ? `stroke-width="${n2(size * .06)}" stroke-dasharray="${n2(size * .25)} ${n2(size * .12)}"` : `stroke-width="${n2(size * .05)}"`}/>`); } }
    });
    return out.join('');
  }
  rule(r: Rule, x: number, w: number, y: number, down: number) { return `<path d="M${n2(x + r.left * TW)} ${n2(y + down * r.w / 2)}H${n2(x + (w - r.right) * TW)}" fill="none" stroke="${r.color}" stroke-width="${n2(r.w)}"/>`; }

  /** Lines, plain or made of several, along a path that is already placed. */
  stroke(d: string, style: number, w: number, color: string, closed = true): string {
    if (!w) return ''; const p = (sw: number, c = color, more = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${n2(sw)}"${more}/>`;
    if (style === 5) return p(w, color, ` stroke-dasharray="${n2(w * 1.5)} ${n2(w)}"`); if (style === 6) return p(w, color, ` stroke-dasharray="${n2(w)} ${n2(w)}"`); if (style === 7) return p(w, color, ` stroke-linecap="round" stroke-dasharray="0 ${n2(w * 2)}"`);
    if (style >= 1 && style <= 4 && !closed) return ''; if (style === 1) return p(w) + p(w * .6, '#ffffff'); if (style === 4) return p(w) + p(w * .67, '#ffffff') + p(w * .33); if (style === 2 || style === 3) return p(w) + p(w * .4, '#ffffff'); return p(w);
  }

  async shape(o: number, no: string): Promise<string> {
    const b = this.b, four = this.v === 4, t = b[o], B = o + (four ? 4 : 6), R = this.box(B), D = o + (four ? 26 : 32), ink = this.u16(o + (four ? 2 : 4)), turn = four ? undefined : this.turns.get(this.u32(o + 28)); let { l, t: y, r, b: z } = R, wrap = '';
    if (turn) { const [deg, skew, a, c, e, f, px, py] = turn; if (deg || skew) { wrap = `transform="translate(${n2(px * TW)} ${n2(py * TW)}) rotate(${n2(-deg)})${skew ? ` skewX(${n2(skew)})` : ''}"`; l = 0; y = 0; r = e - a; z = f - c; } }
    const x = l * TW, Y = y * TW, w = (r - l) * TW, h = (z - y) * TW, put = (s: string) => wrap && s ? `<g ${wrap}>${s}</g>` : s;
    if (t === 1) {
      const s = this.story(this.u32(D)), id = this.u32(D + 4), f = s?.frames.find(f => f.id === id); if (!s || !f) return ''; let more = ''; for (const q of s.inline) if (q.at >= f.from && q.at < f.to && SHAPES.has(b[q.o]) && b[q.o] !== 1) more += await this.shape(q.o, no); return put(this.text(s, f, x, Y, no)) + more;
    }
    if (t === 3) {
      const style = four ? this.styled(b[D + 1]) : b[D], sw = four ? LINES[b[D + 1] & 0x7f] ?? 1 : this.u32(D + 2) / 1280, c = this.color(ink, this.size > 200 ? this.u16(o + 0xe0) / 100 : 1), [ax, ay] = this.pt(o + (four ? 30 : 40)), [ex, ey] = this.pt(o + (four ? 34 : 44)); if (sw <= 0) return '';
      const flat = h <= sw * 1.6 + .5 || w <= sw * 1.6 + .5, along = w >= h, q = flat ? along ? [x, Y + h / 2, x + w, Y + h / 2] : [x + w / 2, Y, x + w / 2, Y + h] : (ex - ax) * (ey - ay) < 0 ? [x, Y + h, x + w, Y] : [x, Y, x + w, Y + h];
      if (style >= 1 && style <= 4 && flat) { const bars = { 1: [[0, .2], [.8, 1]], 2: [[0, .6], [.8, 1]], 3: [[0, .2], [.4, 1]], 4: [[0, .17], [.33, .67], [.83, 1]] }[style]!; return bars.map(([a, e]) => along ? `<rect x="${n2(x)}" y="${n2(q[1] - sw / 2 + a * sw)}" width="${n2(w)}" height="${n2((e - a) * sw)}" fill="${c}"/>` : `<rect x="${n2(q[0] - sw / 2 + a * sw)}" y="${n2(Y)}" width="${n2((e - a) * sw)}" height="${n2(h)}" fill="${c}"/>`).join(''); }
      return this.stroke(`M${n2(q[0])} ${n2(q[1])}L${n2(q[2])} ${n2(q[3])}`, style > 4 ? style : 0, sw, c, false);
    }
    if (t === 4 || t === 5 || t === 12) {
      const v6 = this.v === 6, style = four ? this.styled(b[D + 1]) : b[D], sw = four ? LINES[b[D + 1] & 0x7f] ?? 1 : this.u32(D + 2) / 1280, kind = b[D + (four ? 0 : 6)], share = v6 ? Math.min(100, this.u16(o + 44)) / 100 : 1, pen = this.color(four ? ink : this.u16(o + 40), this.size > 200 ? this.u16(o + 0xe0) / 100 : 1);
      const inset = wrap ? 0 : sw / 2; let d = `M${n2(x + inset)} ${n2(Y + inset)}H${n2(x + w - inset)}V${n2(Y + h - inset)}H${n2(x + inset)}Z`, closed = true;
      if (t === 5) { const cx = x + w / 2, cy = Y + h / 2, rx = Math.max(.1, w / 2 - inset), ry = Math.max(.1, h / 2 - inset); d = `M${n2(cx - rx)} ${n2(cy)}A${n2(rx)} ${n2(ry)} 0 1 1 ${n2(cx + rx)} ${n2(cy)}A${n2(rx)} ${n2(ry)} 0 1 1 ${n2(cx - rx)} ${n2(cy)}Z`; }
      if (t === 12) { const p = this.rows(this.seqs.get(this.u16(o + 46))?.filter(r => r.t === 0x11), 4).slice(0, 5000).map(o => this.pt(o)); if (p.length < 2) return ''; closed = b[o + 56] !== 1; const near = p.every(([a, c]) => a >= R.l - 40 && a <= R.r + 40 && c >= R.t - 40 && c <= R.b + 40), ox = near && !wrap ? 0 : (R.l + R.r) / 2, oy = near && !wrap ? 0 : (R.t + R.b) / 2; if (wrap) return ''; d = p.map(([a, c], i) => `${i ? 'L' : 'M'}${n2((a + ox) * TW)} ${n2((c + oy) * TW)}`).join('') + (closed ? 'Z' : ''); }
      let fill = '', defs = ''; if (kind === 1) fill = '#ffffff'; else if (kind === 2) fill = this.color(ink, share); else if (kind > 2) { const c = this.color(ink, share), id = `h${this.uid++}`; if (v6) { const g = kind % 2 ? 4 : 2, m = kind - 3 >> 1, line = m === 0 ? `M1 0V${g}` : m === 1 ? `M0 1H${g}` : m === 2 ? `M0 ${g}L${g} 0` : `M1 0V${g}M0 1H${g}`; defs = `<pattern id="${id}" width="${g}" height="${g}" patternUnits="userSpaceOnUse"><path d="${line}" stroke="${c}" stroke-width=".5"/></pattern>`; fill = `url(#${id})`; } else if (kind <= 8) fill = tint(this.color(ink), [.1, .2, .3, .4, .6, .8][kind - 3]); }
      return put(`${defs}${fill && closed ? `<path d="${d}" fill="${fill}"/>` : ''}${this.stroke(d, style, sw, pen)}`);
    }
    if (t === 6 || t === 10 || t === 11) {
      const seq = this.u16(D + 16), p = await (this.pics.get(seq) ?? this.pics.set(seq, this.pic(seq)).get(seq)!); if (!p || !(w > 0 && h > 0)) { this.lost++; return ''; }
      const crop = this.box(D), full = this.box(D + 8), cw = crop.r - crop.l, ch = crop.b - crop.t, kx = cw > 0 ? w / cw : 0, ky = ch > 0 ? h / ch : 0; if (!kx || !ky || full.r <= full.l || full.b <= full.t) return put(image(p, x, Y, w, h));
      const X = x + (full.l - crop.l) * kx, T = Y + (full.t - crop.t) * ky, W = (full.r - full.l) * kx, H = (full.b - full.t) * ky, whole = X >= x - .5 && T >= Y - .5 && X + W <= x + w + .5 && T + H <= Y + h + .5, id = `c${this.uid++}`, mix = p.small ? ' style="mix-blend-mode:multiply"' : '';
      return put(whole ? image(p, X, T, W, H, mix) : `<clipPath id="${id}"><path d="M${n2(x)} ${n2(Y)}h${n2(w)}v${n2(h)}h${n2(-w)}Z"/></clipPath><g clip-path="url(#${id})"${mix}>${image(p, X, T, W, H)}</g>`);
    }
    return '';
  }
  styled(c: number) { c &= 0x7f; return c < 9 ? 0 : c === 9 ? 1 : c === 10 ? 2 : c === 11 ? 3 : c === 12 ? 4 : c === 13 ? 5 : c === 14 ? 6 : c === 15 ? 7 : 0; }

  /** Black and white scans let the paper through, which small marks. */
  async pic(seq: number): Promise<Pic | null> {
    const b = this.bytes(seq); if (b.length < 20) return null;
    try {
      if (b[0] === 0x49 && b[1] === 0x49 || b[0] === 0x4d && b[1] === 0x4d) { const p = await picture(b); if (!p) return null; const r = new Reader(b, b[0] === 0x49), n = r.seek(r.seek(4).u32()).u16(); let bits = 1; for (let i = 0; i < n && r.left >= 12; i++) { const t = r.u16(), k = r.u16(), c = r.u32(), v = r.u16(); r.skip(2); if (t === 258 && k === 3) bits = c > 2 ? 8 : v; } return { ...p, small: bits === 1 }; }
      if (b[0] === 1 && b[1] === 0 && b[2] === 9 || b[0] === 0xd7 && b[1] === 0xcd) return await via(() => import('../vector-legacy/open.ts'), 'wmf', b);
      if (!this.le) { const o = new Uint8Array(512 + b.length); o.set(b, 512); return await via(() => import('../image-legacy/open.ts'), 'pict', o); }
      return await picture(b);
    } catch { return null; }
  }

  async pages(): Promise<Page[]> {
    const g = this.types.get(0x18)![0].at + (this.v === 4 ? 0x28 : this.v === 5 ? 0x2a : 0x36), L = this.box(g), R = this.box(g + 8), size = this.v === 4 ? 286 : this.v === 5 ? 290 : 472, all = this.rows(this.types.get(5), size), facing = L.l !== R.l, bad = (r: Rect) => !(r.r - r.l > 100 && r.b - r.t > 100);
    if (bad(L) || bad(R) || !all.length) throw new Error('the file is damaged'); const list = (seq: number) => this.rows(this.seqs.get(seq)?.filter(r => r.t === 0x19), this.size), masters = new Map<number, number>(), v6 = this.v === 6; if (v6) for (const o of this.rows(this.types.get(0x2f), 508)) masters.set(this.u32(o + 0x1f8), this.u16(o + 0x26));
    const own = v6 ? all : all.slice(Math.min(2, all.length - 1)), basic = v6 ? 0 : this.u16(all[1] + 2), ids = new Set<number>(), four = this.v === 4;
    for (const o of this.rows(this.types.get(0x19), this.size)) if (this.b[o] === 1) ids.add(this.u32(o + (four ? 26 : 32))); this.learn(ids);
    const out: Page[] = [], mid = L.r, side = (o: number) => { const q = this.box(o + (four ? 4 : 6)); return q.l + q.r < mid * 2 ? 0 : 1; }; let no = 1;
    const sheets: { o: number; right: boolean }[][] = []; if (!facing) for (const o of own) sheets.push([{ o, right: true }]); else own.forEach((o, i) => i % 2 || !i ? sheets.push([{ o, right: !i }]) : sheets.at(-1)!.push({ o, right: true }));   // facing pages: page 1 is alone on the right
    for (const sheet of sheets.slice(0, 2000)) {
      const a = sheet[0], z = sheet.at(-1)!, box = a.right ? R : z.right ? { l: L.l, t: L.t, r: R.r, b: R.b } : L, first = no; no += sheet.length;
      const below = sheet.flatMap(p => this.b[p.o] & (this.le ? 8 : 0x10) ? list(v6 ? masters.get(this.u32(p.o + 0x1bc)) ?? -1 : basic).filter(q => !facing || side(q) === +p.right) : []), mine = sheet.flatMap(p => list(this.u16(p.o + 2)));
      let s = ''; for (const q of [...below, ...mine]) { try { s += await this.shape(q, String(sheet.length > 1 && side(q) ? first + 1 : first)); } catch { this.lost++; } if (s.length > 6e7) break; }
      const w = (box.r - box.l) * TW, h = (box.b - box.t) * TW; out.push({ w, h, svg: page(w, h, s, `${n2(box.l * TW)} ${n2(box.t * TW)} ${n2(w)} ${n2(h)}`), name: sheet.length > 1 ? `${first}\u2013${first + 1}` : String(first) });
    }
    this.count = no - 1; return out;
  }
}
