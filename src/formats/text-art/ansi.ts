import { inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { Cells, DOS, gif, paint, show, TRUE, XTERM } from './cells.ts';
import { CP437, cp437, screen, table, unicode, type Face } from './glyphs.ts';
import { facts, sauce, type Sauce } from './sauce.ts';

const ORDER = [0, 4, 2, 6, 1, 5, 3, 7];
const LINES = '◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·';

/** A terminal. Art files never scroll; films and old terminal pieces (rows given) do. */
export class Term {
  s: Cells; x = 0; y = 0; f = 7; b = 0; bold = false; blink = false; swap = false; line = false; hide = false; ice = false; rows: number; top = 0; low: number; sx = 0; sy = 0; put = 0; over = 0; clears = 0; homes = 0; g0 = false; g1 = false; so = false; wrapAt = false; vt: boolean; bright = false;
  readonly uni: boolean; readonly w: number;
  constructor(w: number, rows = 0, uni = false, vt = false) { this.w = w; this.rows = rows; this.low = rows - 1; this.uni = uni; this.vt = vt; this.s = new Cells(w); }
  reset() { this.f = 7; this.b = 0; this.bold = this.blink = this.swap = this.line = this.hide = false; }
  down() { if (this.rows && this.y === this.low) { this.s.row(this.rows - 1); this.s.roll(this.top, this.low); } else if (!this.rows || this.y < this.rows - 1) this.y++; }
  colours(): [number, number] {
    let f = this.f, b = this.b; if (this.bold && f < 8) f += 8; if (this.blink && this.ice && b < 8) b += 8; if (this.swap) [f, b] = [b < 8 || !this.vt ? b : b, f]; if (this.hide) f = b; return [f, b];
  }
  glyph(c: number) {
    if (this.vt || this.rows) { if (this.wrapAt || this.x >= this.w) { this.x = 0; this.wrapAt = false; this.down(); } } else if (this.x >= this.w) { this.x = 0; this.y++; }
    if (this.vt && (this.so ? this.g1 : this.g0) && c >= 96 && c < 127) c = LINES.charCodeAt(c - 96);
    const [f, b] = this.colours(); const s = this.s; s.row(Math.min(this.y, s.max - 1)); const r = s.ch[this.y]; if (r) { this.put++; if (r[this.x] !== 32 && r[this.x] !== c) this.over++; }
    s.put(this.x, this.y, c, f, b); if (this.line) s.under.add(this.y * this.w + this.x); else if (s.under.size) s.under.delete(this.y * this.w + this.x);
    if (this.vt && this.x === this.w - 1) this.wrapAt = true; else this.x++;
  }
  go(x: number, y: number) { this.wrapAt = false; this.x = Math.max(0, Math.min(this.w - 1, x)); this.y = Math.max(0, Math.min(this.rows ? this.rows - 1 : this.s.max - 1, y)); }
  /** Reads codes a..z of d. Returns where it stopped: an unfinished command waits for more. */
  feed(d: ArrayLike<number>, a = 0, z = d.length, last = true) {
    let i = a; const s = this.s;
    while (i < z) {
      const c = d[i];
      if (c === 27) {
        const n = d[i + 1]; if (n === undefined) return z;
        if (n === 91) {
          let j = i + 2; const args: number[] = []; let v = -1, mark = 0; for (; j < d.length && j < i + 64; j++) { const q = d[j]; if (q >= 48 && q <= 57) v = Math.min(99999, (v < 0 ? 0 : v) * 10 + q - 48); else if (q === 59 || q === 58) { args.push(v); v = -1; } else if (q >= 60 && q <= 63 || q === 61) mark = q; else if (q >= 32 && q < 48) mark ||= q; else break; }
          if (j >= d.length) return z; if (d[j] < 32) { i = j; continue; } if (v >= 0 || args.length) args.push(v); i = j + 1; this.command(d[j], args, mark); continue;
        }
        if (n === 80 || n === 93 || n === 95 || n === 94) { let j = i + 2; while (j < d.length && d[j] !== 7 && !(d[j] === 27 && d[j + 1] === 92) && j < i + 4000) j++; i = d[j] === 27 ? j + 2 : j + 1; continue; }
        if (n === 40 || n === 41) { if (n === 40) this.g0 = d[i + 2] === 48; else this.g1 = d[i + 2] === 48; i += 3; continue; }
        if (n === 35) { const k = d[i + 2]; if (this.vt && this.y < 1000) { const b = k === 51 ? 2 : k === 52 ? 3 : k === 54 ? 1 : 0; if (b) this.s.big.set(this.y, b); else this.s.big.delete(this.y); } i += 3; continue; }
        if (n === 55) { this.sx = this.x; this.sy = this.y; } else if (n === 56) this.go(this.sx, this.sy); else if (n === 68) this.down(); else if (n === 69) { this.x = 0; this.down(); } else if (n === 77) { if (this.y === this.top && this.rows) this.unroll(); else if (this.y) this.y--; } else if (n === 99) { this.reset(); this.top = 0; this.low = this.rows - 1; this.clear(); } else if (!this.vt) { this.glyph(27); i++; continue; } else if (n < 32) { i++; continue; }
        i += 2; continue;
      }
      i++;
      if (c === 13) { this.x = 0; this.wrapAt = false; } else if (c === 10) { if (this.vt || !this.rows) { if (this.lone) this.x = 0; this.wrapAt = false; this.down(); } else this.down(); } else if (c === 9) this.x = Math.min(this.w - 1, (this.x >> 3) + 1 << 3); else if (c === 26 && !this.vt) { if (!this.rows) break; } else if (c === 8 && (this.rows || this.vt)) { if (this.x) this.x--; this.wrapAt = false; } else if (c === 7 && (this.rows || this.vt) || c === 0 && (this.rows || this.vt || this.uni)) continue; else if (this.vt && c === 14) this.so = true; else if (this.vt && c === 15) this.so = false; else if (this.vt && (c < 32 || c === 127)) continue; else if (this.uni && (c >= 0x300 && c < 0x370 || c === 0xfe0f || c === 0xfeff || c === 0x200d)) continue; else this.glyph(c);
      if (!this.rows && this.y >= s.max) break;
    }
    void last; return i;
  }
  lone = false;
  unroll() { const s = this.s; s.row(this.rows - 1); for (const g of [s.ch, s.fg, s.bg]) { const [r] = g.splice(this.low, 1); g.splice(this.top, 0, r); } s.wipe(this.top); }
  clear() { this.clears++; const s = this.s; for (let y = 0; y < s.ch.length; y++) s.wipe(y); s.under.clear(); s.big.clear(); this.x = this.y = 0; }
  command(c: number, a: number[], mark: number) {
    const n = Math.max(1, a[0] ?? 1), s = this.s, back = this.b, k = String.fromCharCode(c);
    if (k === 'm' && !mark) { if (!a.length) a = [0]; this.sgr(a); }
    else if (k === 'A') this.go(this.x, this.y - n); else if (k === 'B' || k === 'e') this.go(this.x, this.y + n); else if (k === 'C' || k === 'a') this.go(this.x + n, this.y); else if (k === 'D') this.go(this.x - n, this.y); else if (k === 'E') this.go(0, this.y + n); else if (k === 'F') this.go(0, this.y - n);
    else if (k === 'G' || k === '`') this.go(n - 1, this.y); else if (k === 'd') this.go(this.x, n - 1); else if (k === 'H' || k === 'f') { const y = Math.max(1, a[0] ?? 1) - 1, x = Math.max(1, a[1] ?? 1) - 1; if (!x && !y) this.homes++; this.go(x, y); }
    else if (k === 'J') { const m = a[0] ?? 0; if (m >= 2) { const x = this.x, y = this.y; this.clear(); if (this.vt) { this.x = x; this.y = y; } } else if (m <= 0) { s.row(this.y); s.wipe(this.y, this.x, s.w, back); for (let y = this.y + 1; y < s.ch.length; y++) s.wipe(y); } else { for (let y = 0; y < this.y; y++) s.wipe(y); s.wipe(this.y, 0, this.x + 1); } }
    else if (k === 'K') { s.row(Math.min(this.y, s.max - 1)); const m = a[0] ?? 0; s.wipe(this.y, m <= 0 ? this.x : 0, m === 1 ? this.x + 1 : s.w, back); if (back) s.used = Math.max(s.used, this.y + 1); }
    else if (k === 's' && !mark) { this.sx = this.x; this.sy = this.y; } else if (k === 'u' && !mark) this.go(this.sx, this.sy); else if (k === 'r' && this.rows && !mark) { this.top = Math.min(this.rows - 1, Math.max(0, (a[0] ?? 1) - 1)); this.low = Math.min(this.rows - 1, Math.max(this.top, (a[1] > 0 ? a[1] : this.rows) - 1)); this.go(0, 0); }
    else if (k === 't' && a.length >= 4) { const v = TRUE + ((a[1] & 255) << 16 | (a[2] & 255) << 8 | a[3] & 255); if (a[0] === 1) this.f = v; else this.b = v; }
    else if (k === 'X') { s.row(this.y); s.wipe(this.y, this.x, Math.min(s.w, this.x + n)); } else if ((k === 'L' || k === 'M') && this.rows) { const t = this.top; this.top = this.y; for (let i = 0; i < Math.min(n, this.rows); i++) if (k === 'M') { s.row(this.rows - 1); s.roll(this.y, this.low); } else this.unroll(); this.top = t; }
    else if (k === 'P' || k === '@') { s.row(this.y); for (const [g, v] of [[s.ch, s.blank], [s.fg, 7], [s.bg, 0]] as const) { const r = g[this.y], q = Math.min(n, s.w - this.x); if (k === 'P') { r.copyWithin(this.x, this.x + q); r.fill(v, s.w - q); } else { r.copyWithin(this.x + q, this.x); r.fill(v, this.x, this.x + q); } } }
    else if ((k === 'h' || k === 'l') && a[0] === 33) this.ice = k === 'h';
  }
  sgr(a: number[]) {
    for (let i = 0; i < a.length; i++) {
      const v = Math.max(0, a[i]);
      if (v === 0) this.reset(); else if (v === 1) this.bold = true; else if (v === 5 || v === 6) this.blink = true; else if (v === 4) this.line = this.uni || this.vt; else if (v === 7) this.swap = true; else if (v === 8) this.hide = true; else if (v === 21 || v === 22) this.bold = false; else if (v === 24) this.line = false; else if (v === 25) this.blink = false; else if (v === 27) this.swap = false; else if (v === 28) this.hide = false;
      else if (v >= 30 && v < 38) this.f = ORDER[v - 30]; else if (v >= 40 && v < 48) this.b = ORDER[v - 40]; else if (v === 39) this.f = 7; else if (v === 49) this.b = 0; else if (v >= 90 && v < 98) this.f = ORDER[v - 90] + 8; else if (v >= 100 && v < 108) this.b = ORDER[v - 100] + 8;
      else if (v === 38 || v === 48) { let c = -1; if (a[i + 1] === 5) { const q = a[i + 2] & 255; c = q < 8 ? ORDER[q] : q < 16 ? ORDER[q - 8] + 8 : TRUE + XTERM[q]; i += 2; } else if (a[i + 1] === 2) { c = TRUE + ((a[i + 2] & 255) << 16 | (a[i + 3] & 255) << 8 | a[i + 4] & 255); i += 4; } if (c >= 0) if (v === 38) this.f = c; else this.b = c; }
    }
  }
}

/** Text that is UTF-8 with real characters above ASCII, not the PC set that happens to look like it. */
export const codes = (b: Bytes, force = false): Uint32Array | null => { let hi = 0; for (let i = 0; i < b.length; i++) if (b[i] > 127) { hi++; break; } if (!hi && !force) return null; try { const t = new TextDecoder('utf-8', { fatal: true }).decode(b); return Uint32Array.from(t, c => c.codePointAt(0)!); } catch { return null; } };

export async function faceOf(l: Sauce | null): Promise<Face> { const f = l?.font ?? ''; return /amiga|topaz|micro?knight|mosoul|noodle/i.test(f) ? screen('latin') : /866/.test(f) ? screen('866') : /850/.test(f) ? screen('850') : /50/.test(f) && /VGA50|EGA43/.test(f) ? screen('vga8') : screen(); }
const uniMap = (c: number) => c < 32 ? ' ' : String.fromCodePoint(c), pcMap = (c: number) => CP437[c] ?? ' ';
const HALF = /[░▒▓█▄▀▌▐■─-╬]/;

async function film(d: ArrayLike<number>, w: number, rows: number, uni: boolean, vt: boolean, homes: number, l: Sauce | null, lone = false): Promise<Opened> {
  const face = uni || vt ? await unicode() : await faceOf(l), more = uni || vt ? undefined : await unicode(), t = new Term(w, rows, uni, vt); t.ice = !!l?.ice; t.lone = lone; const steady = homes >= 5 && d.length / homes > 150 && d.length / homes < 20000, cuts: number[] = [];
  if (steady) for (let i = 0; i < d.length - 2; i++) if (d[i] === 27 && d[i + 1] === 91 && (d[i + 2] === 72 || d[i + 2] === 102 || d[i + 2] === 49 && d[i + 3] === 59 && d[i + 4] === 49 && (d[i + 5] === 72 || d[i + 5] === 102))) cuts.push(i);
  const each = Math.max(vt ? 96 : 240, Math.ceil(d.length / 500)); if (!steady) for (let i = each; i < d.length; i += each) cuts.push(i); while (cuts.length > 600) for (let i = cuts.length - 1; i > 0; i -= 2) cuts.splice(i, 1); cuts.push(d.length); let at = 0, first: Uint8Array | null = null;
  const W = w * 8, H = rows * face.h, frames = function* () { for (let i = 0; i < cuts.length; i++) { if (cuts[i] <= at) continue; at = t.feed(d, at, cuts[i]); const p = paint(t.s, face, DOS, w, rows, more); first ??= p.rgba; yield { rgba: p.rgba, ms: i === cuts.length - 1 ? 3000 : steady ? 90 : 50 }; } };
  const data = gif(W, H, frames()); return { view: { kind: 'image', w: W, h: H, blob: { type: 'image/gif', data } }, facts: { ...facts(l, w, rows), Kind: 'Animation' } };
}

export async function ansi(id: string, bytes: Bytes): Promise<Opened> {
  const { body, label: l } = sauce(bytes); if (!body.length) throw new Error('nothing drawn'); const vt = id === 'vt'; let zero = 0; for (let i = 0; i < Math.min(body.length, 8000); i++) if (!body[i]) zero++; if (zero > body.length / 50 && !l && !vt) throw new Error('not text');
  const text = l ? null : codes(body, vt), uni = !!text, d: ArrayLike<number> = text ?? body; let esc = 0; for (let i = 0; i < d.length - 1; i++) if (d[i] === 27 && d[i + 1] === 91) esc++;
  const plain = !esc && !l, w = l && l.data === 1 && l.w >= 1 && l.w <= 1000 ? l.w : vt ? 80 : uni || plain || id !== 'ansi' ? Math.min(400, Math.max(80, widest(d, uni))) : 80, crlf = body.indexOf(13) >= 0;
  const t = new Term(w, vt ? 24 : 0, uni, vt); t.ice = !!l?.ice; t.lone = !crlf; t.feed(d);
  if (id === 'ansi' && !esc && !l && !HALF.test(cp437(body.subarray(0, 20000)))) throw new Error('plain text, no drawing');
  if (vt || t.over > 600 && t.over > t.put * .25 || t.clears > 3 && t.over > 200) return film(d, w, vt ? 24 : l && l.file === 2 && l.h ? Math.min(l.h, 60) : 25, uni, vt, t.homes, l, !crlf);
  const e = t.s.extent(), cols = l || id === 'ansi' && !uni ? w : Math.max(e.w, 1), h = Math.max(e.h, 1); if (!e.h) throw new Error('nothing drawn');
  const old = /amiga|topaz/i.test(l?.font ?? ''), p = paint(t.s, uni ? await unicode() : await faceOf(l), DOS, cols, h, uni ? undefined : await unicode());
  const words = t.s.text(uni ? uniMap : old ? c => String.fromCharCode(c) : pcMap); return { view: show(p), facts: facts(l, cols, h), also: [{ name: 'Text', view: { kind: 'text', text: words, lang: 'text' } }] };
}
function widest(d: ArrayLike<number>, uni: boolean) { let m = 0, n = 0; for (let i = 0; i < d.length; i++) { const c = d[i]; if (c === 10 || c === 13) n = 0; else if (c === 27) { while (i < d.length && !(d[i] >= 65 && d[i] !== 91)) i++; } else if (!(uni && c >= 0x300 && c < 0x370) && ++n > m) m = n; } return m; }

/** NFO and FILE_ID.DIZ: plain PC text with block graphics. */
export async function notes(id: string, bytes: Bytes): Promise<Opened> {
  const { body, label: l } = sauce(bytes); if (/^\s*(\xef\xbb\xbf)?(<\?xml|<[a-z]+[\s>])/i.test(String.fromCharCode(...body.subarray(0, 100)))) throw new Error('a list, not a drawing'); if (body[0] === 0xff && body[1] === 0xfe || body.subarray(0, 4000).includes(0)) throw new Error('not PC text');
  return ansi(id, bytes);
}

export async function pcboard(bytes: Bytes): Promise<Opened> {
  const { body, label: l } = sauce(bytes), t = new Term(80); let n = 0; const hex = (c: number) => c >= 48 && c < 58 ? c - 48 : c >= 65 && c < 71 ? c - 55 : c >= 97 && c < 103 ? c - 87 : -1; t.ice = true;
  for (let i = 0; i < body.length; i++) { if (body[i] === 64) { const a = hex(body[i + 2]), b = hex(body[i + 3]); if ((body[i + 1] | 32) === 120 && a >= 0 && b >= 0) { t.b = a; t.f = b; t.bold = false; i += 3; n++; continue; } const m = /^@([A-Z]+)(?::(\d+))?@/.exec(String.fromCharCode(...body.subarray(i, i + 24))); if (m) { i += m[0].length - 1; if (m[1] === 'CLS') t.clear(); else if (m[1] === 'POS' && m[2]) t.go(+m[2] - 1, t.y); continue; } } if (body[i] === 26) break; t.feed(body, i, i + 1); }
  if (!n) throw new Error('no colour codes'); return done(t, l);
}
async function done(t: Term, l: Sauce | null, face?: Face): Promise<Opened> { const h = t.s.extent().h; if (!h) throw new Error('nothing drawn'); return { view: show(paint(t.s, face ?? await faceOf(l), DOS, t.w, h)), facts: facts(l, t.w, h), also: [{ name: 'Text', view: { kind: 'text', text: t.s.text(pcMap), lang: 'text' } }] }; }

export async function avatar(bytes: Bytes): Promise<Opened> {
  const { body, label: l } = sauce(bytes), t = new Term(l?.w || 80); let n = 0; t.f = 3; t.ice = true;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]; if (c === 22) { const k = body[++i]; n++; if (k === 1) { const v = body[++i]; t.f = v & 15; t.b = v >> 4 & 7; t.bold = false; } else if (k === 2) t.b |= 8; else if (k === 3) t.go(t.x, t.y - 1); else if (k === 4) t.go(t.x, t.y + 1); else if (k === 5) t.go(t.x - 1, t.y); else if (k === 6) t.go(t.x + 1, t.y); else if (k === 7) { t.s.row(t.y); t.s.wipe(t.y, t.x); } else if (k === 8) { const y = body[++i], x = body[++i]; t.go(x - 1, y - 1); } }
    else if (c === 12) { t.clear(); t.f = 3; t.b = 0; } else if (c === 25) { const q = body[++i], k = body[++i]; n++; for (let j = 0; j < k; j++) t.glyph(q); } else if (c === 26) break; else t.feed(body, i, i + 1);
  }
  if (!n) throw new Error('no colour codes'); return done(t, l);
}
/** Synchronet boards: control A and a letter. */
export async function controlA(bytes: Bytes): Promise<Opened> {
  const { body, label: l } = sauce(bytes), t = new Term(80); let n = 0; const F: Record<string, number> = { K: 0, B: 1, G: 2, C: 3, R: 4, M: 5, Y: 6, W: 7 }, held: [number, number, boolean, boolean][] = [];
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== 1) { if (body[i] === 26) break; t.feed(body, i, i + 1); continue; } const v = body[++i], k = String.fromCharCode(v).toUpperCase(); n++;
    if (v >= 128) t.go(t.x + v - 127, t.y); else if (k in F) t.f = F[k]; else if (k >= '0' && k <= '7') t.b = [0, 4, 2, 6, 1, 5, 3, 7][+k]; else if (k === 'H') t.bold = true; else if (k === 'I' || k === 'E') { t.blink = true; t.ice = k === 'E' || t.ice; } else if (k === 'N') t.reset(); else if (k === 'L') t.clear(); else if (k === "'") t.go(0, 0); else if (k === '+') held.push([t.f, t.b, t.bold, t.blink]); else if (k === '-') { const h = held.pop(); if (h) [t.f, t.b, t.bold, t.blink] = h; else t.reset(); } else if (k === '[') t.x = 0; else if (k === ']') t.y++; else if (k === '<') t.go(t.x - 1, t.y); else if (k === 'Z') break; else if (k === 'A') t.glyph(1);
  }
  if (n < 2) throw new Error('no colour codes'); return done(t, l);
}

const EGA = [0, 1, 2, 3, 4, 5, 20, 7, 56, 57, 58, 59, 60, 61, 62, 63], six = (b: Bytes, o: number) => ((b[o] & 63) * 255 / 63 & 255) << 16 | ((b[o + 1] & 63) * 255 / 63 & 255) << 8 | (b[o + 2] & 63) * 255 / 63 & 255;
function pairs(d: Bytes, w: number, wide = false) { const h = Math.floor(d.length / 2 / w), s = new Cells(w); if (!h) throw new Error('nothing drawn'); for (let y = 0, i = 0; y < Math.min(h, s.max); y++) for (let x = 0; x < w; x++, i += 2) { const a = d[i + 1]; s.put(x, y, wide && a & 8 ? d[i] + 256 : d[i], wide ? a & 7 : a & 15, a >> 4); } return s; }
const end = (s: Cells, face: Face, pal: number[], l: Sauce | null, pc = true, aspect?: number): Opened => { const e = s.extent(); if (!e.h) throw new Error('nothing drawn'); if (s.used > e.h + 2 && s.used > 25) s.used = Math.max(25, e.h + 1); return { view: show(paint(s, face, pal), aspect), facts: facts(l, s.w, s.used), also: pc ? [{ name: 'Text', view: { kind: 'text', text: s.text(c => pcMap(c & 255)), lang: 'text' } }] : undefined }; };

export async function binary(id: string, bytes: Bytes): Promise<Opened> {
  const { body: b, label: l } = sauce(bytes), u = (o: number) => b[o] | b[o + 1] << 8;
  if (id === 'xbin') {
    const w = u(5), h = u(7), fh = b[9] || 16, f = b[10]; if (!w || w > 4000 || !h || fh > 32) throw new Error('damaged header'); let p = 11, pal = DOS, face = fh === 8 ? await screen('vga8') : await screen(); if (f & 1) { pal = Array.from({ length: 16 }, (_, i) => six(b, p + i * 3)); p += 48; } const many = !!(f & 16);
    if (f & 2) { const n = many ? 512 : 256; if (p + n * fh > b.length) throw new Error('cut short'); face = table(b.subarray(p, p + n * fh), fh, n); p += n * fh; } let d = b.subarray(p); const need = w * h * 2; if (need > 6e7) throw new Error('too big');
    if (f & 4) { const o = new Uint8Array(need); let q = 0, i = 0; while (i < d.length && q < need) { const k = d[i] >> 6, n = (d[i] & 63) + 1; i++; const A = d[i], B = d[i + 1]; if (k === 3) i += 2; else if (k) i++; for (let j = 0; j < n && q < need; j++) { if (k === 0) { o[q++] = d[i++]; o[q++] = d[i++]; } else if (k === 1) { o[q++] = A; o[q++] = d[i++]; } else if (k === 2) { o[q++] = d[i++]; o[q++] = A; } else { o[q++] = A; o[q++] = B; } } } d = o; }
    if (d.length < w * 2) throw new Error('cut short'); return end(pairs(d.subarray(0, need), w, many), face, pal, l, !(f & 2));
  }
  if (id === 'artworx') { if (b.length < 4449) throw new Error('cut short'); return end(pairs(b.subarray(4289), 80), table(b.subarray(193, 4289), 16), EGA.map(i => six(b, 1 + i * 3)), l, false); }
  if (id === 'icedraw') {
    const w = u(8) + 1 - u(4), z = b.length - 4144; if (w < 1 || w > 1000 || z < 14) throw new Error('damaged header'); const o: number[] = []; let i = 12; while (i + 1 < z && o.length < 4e6) { if (b[i] === 1 && b[i + 1] === 0) { const n = u(i + 2); for (let j = 0; j < n; j++) o.push(b[i + 4], b[i + 5]); i += 6; } else { o.push(b[i], b[i + 1]); i += 2; } }
    return end(pairs(Uint8Array.from(o), w), table(b.subarray(z, z + 4096), 16), Array.from({ length: 16 }, (_, k) => six(b, z + 4096 + k * 3)), l, false);
  }
  if (id === 'tundra') {
    const s = new Cells(l?.w || 80), be = (o: number) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0; let x = 0, y = 0, f = TRUE, g = TRUE, i = 9;
    while (i < b.length && y < s.max) { let c = b[i++]; if (c === 1 && i + 8 <= b.length) { y = be(i); x = be(i + 4); i += 8; if (x >= s.w || y >= s.max) throw new Error('damaged'); continue; } if ((c === 2 || c === 4 || c === 6) && i < b.length) { const k = c; c = b[i++]; if (k & 2) { f = TRUE | be(i) & 0xffffff; i += 4; } if (k & 4) { g = TRUE | be(i) & 0xffffff; i += 4; } } s.put(x, y, c, f, g); if (++x >= s.w) { x = 0; y++; } }
    if (!s.used) throw new Error('nothing drawn'); return end(s, await faceOf(l), DOS, l);
  }
  if (id === 'bin-art') {
    let w = l?.data === 5 && l.file ? l.file * 2 : 160; if (!l) { if (b.length < 320 || b.length % 2) throw new Error('not a text screen'); let good = 0; const seen = new Set<number>(), n = Math.min(b.length, 40000); for (let i = 0; i < n; i += 2) { const c = b[i]; if (c === 0 && b[i + 1] < 16 && b[i + 1] || c >= 32 && c < 127 || c >= 176 && c <= 223 || c === 250 || c === 254 || c === 249) good++; seen.add(b[i + 1]); } if (good < n / 2 * .93 || seen.size > 110) throw new Error('not a text screen'); }
    if (!l?.file) { const like = (n: number) => { let q = 0; for (let i = n * 2; i < b.length; i++) if (b[i] === b[i - n * 2]) q++; return q / Math.max(1, b.length - n * 2); }; if (like(80) >= like(160) * .97) w = 80; }   // no label: rows resemble the row above
    return end(pairs(b, w), await faceOf(l), DOS, l);
  }
  throw new Error('unknown');
}

/** REXPaint: gzip, layers, columns first. Magenta means nothing here. */
export async function rexpaint(bytes: Bytes): Promise<Opened> {
  const b = bytes[0] === 31 ? await inflate(bytes, 'gzip', 1 << 28) : bytes, v = new DataView(b.buffer, b.byteOffset, b.length); let p = 0, n = v.getInt32(0, true); if (n < 0) { n = v.getInt32(4, true); p = 8; } else p = 4; if (n < 1 || n > 64) throw new Error('not a drawing');
  const W = v.getInt32(p, true), H = v.getInt32(p + 4, true); if (W < 1 || H < 1 || W * H * 10 > b.length) throw new Error('cut short'); const s = new Cells(W, 32, H + 1); s.row(H - 1);
  for (let k = 0; k < n && p + 8 <= b.length; k++) { const w = v.getInt32(p, true), h = v.getInt32(p + 4, true); p += 8; for (let x = 0; x < w; x++) for (let y = 0; y < h; y++, p += 10) { if (p + 10 > b.length) break; const c = v.getUint32(p, true), f = b[p + 4] << 16 | b[p + 5] << 8 | b[p + 6], g = b[p + 7] << 16 | b[p + 8] << 8 | b[p + 9]; if (g !== 0xff00ff) s.put(x, y, c, TRUE + f, TRUE + g); } }
  s.used = H; const vga = await screen('vga8'), more = await unicode('square'); return { view: show(paint(s, vga, DOS, W, H, more)), facts: { Size: `${W} × ${H} characters`, Layers: n > 1 ? n : undefined }, also: [{ name: 'Text', view: { kind: 'text', text: s.text(c => CP437[c] ?? String.fromCodePoint(Math.min(c, 0x10ffff))), lang: 'text' } }] };
}

interface Frame { delay?: number; contents: string[]; colorMap: [number, number][][] }
export async function durdraw(bytes: Bytes): Promise<Opened> {
  const b = bytes[0] === 31 ? await inflate(bytes, 'gzip', 1 << 28) : bytes, m = JSON.parse(new TextDecoder().decode(b)).DurMovie as { name?: string; artist?: string; framerate?: number; sizeX?: number; sizeY?: number; columns?: number; lines?: number; colorFormat?: string; formatVersion?: number; encoding?: string; frames: Frame[] }; if (!m?.frames?.length) throw new Error('not a Durdraw file');
  const w = Math.min(600, m.sizeX ?? m.columns ?? 80), h = Math.min(400, m.sizeY ?? m.lines ?? 24), version = m.formatVersion ?? 7, wide = m.colorFormat === '256', face = await unicode();
  // Files before version 7 counted their colours another way.
  const OLD = wide ? [0, 7, 3, 5, 1, 6, 2, 4, 0, 12, 10, 14, 9, 13, 11, 15, 8] : [0, 7, 3, 5, 1, 6, 2, 4, 0, 15, 11, 13, 9, 14, 10, 12, 8], pick = (c: number, bg: boolean) => c < 0 ? 0 : version < 7 && c <= 16 ? OLD[c] : bg && !wide ? c === 8 ? 0 : c & 15 : wide ? c < 16 ? c : c === 16 ? 0 : TRUE + (XTERM[c] ?? 0) : Math.min(15, Math.max(0, c - 1));
  const draw = (f: Frame) => { const s = new Cells(w, 32, h + 1); s.row(h - 1); for (let y = 0; y < h; y++) { const line = [...(f.contents[y] ?? '')]; for (let x = 0; x < w; x++) { const c = (version >= 8 ? f.colorMap?.[y]?.[x] : f.colorMap?.[x]?.[y]) ?? [8, 0], q = line[x]?.codePointAt(0) ?? 32; s.put(x, y, q < 32 ? 32 : q, pick(c[0], false), pick(c[1], true)); } } return s; };
  const known = { Title: m.name || undefined, Artist: m.artist || undefined, Size: `${w} × ${h} characters` }; const first = draw(m.frames[0]), also = [{ name: 'Text', view: { kind: 'text' as const, text: first.text(uniMap), lang: 'text' } }]; if (m.frames.length === 1) return { view: show(paint(first, face, DOS, w, h)), facts: known, also };
  const ms = 1000 / Math.max(.2, Math.min(60, m.framerate || 10)), list = m.frames.slice(0, 1500); const data = gif(w * 8, h * 16, function* () { for (const f of list) yield { rgba: paint(draw(f), face, DOS, w, h).rgba, ms: ms + (f.delay ?? 0) * 1000 }; }());
  return { view: { kind: 'image', w: w * 8, h: h * 16, blob: { type: 'image/gif', data } }, facts: { ...known, Frames: m.frames.length }, also };
}
