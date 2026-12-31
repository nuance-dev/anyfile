// Text as AutoCAD writes it: %%c signs, one-line text, and paragraphs with their own small language.
import { type M, type Sheet, at, mapped, MONO, move, mul, SANS, SERIF } from './draw.ts';
import { type Face, width, write } from './letters.ts';

export interface Style { font: string; big?: string; wf: number; oblique: number; height: number; flags: number; bold?: boolean; italic?: boolean }
export function face(file: string, bold = false, italic = false): Face {
  const f = file.toLowerCase().trim().replace(/^.*[\\/]/, ''); if (!f || /\.shx$/.test(f) || /^(txt|simplex|romans|romand|romanc|romant|isocp\d?|isoct\d?|iso|monotxt|complex|standard|gdt|bold)$/.test(f)) return { font: null };
  const b = bold || /bold|bd\.ttf|black|heavy/.test(f) || /^(arialbd|timesbd|courbd|calibrib)/.test(f), i = italic || /ital|obli/.test(f), name = file.replace(/^.*[\\/]/, '').replace(/\.(ttf|otf|ttc|pfb)$/i, '').replace(/['"\\<>]/g, ''), q = /^[\w\u0080-\uffff][\w\u0080-\uffff -]{0,60}$/.test(name) && !/^(arial|times|cour)/i.test(name) ? `'${name}', ` : '';
  if (/cour|consol|mono|lucon/.test(f)) return { font: q + MONO, mono: true, bold: b, italic: i }; if (/^times|serif|roman|georgia|garamond|book|cambria|palat|mincho|simsun|song/.test(f) && !/sans/.test(f)) return { font: q + SERIF, bold: b, italic: i }; return { font: q + SANS, bold: b, italic: i };
}
const SIGN: Record<string, string> = { d: '\u00b0', c: '\u2300', p: '\u00b1', '%': '%' };
export const unicode = (s: string) => s.replace(/\\U\+([\da-f]{4,5})/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/\\M\+([1-5])([\da-f]{4})/gi, (_, k: string, h: string) => { try { return new TextDecoder(['', 'shift_jis', 'big5', 'euc-kr', 'euc-kr', 'gbk'][+k]).decode(new Uint8Array([parseInt(h.slice(0, 2), 16), parseInt(h.slice(2), 16)])); } catch { return '?'; } });
export const caret = (s: string) => s.replace(/\^(.)/g, (_, c: string) => c === ' ' ? '^' : c === 'I' ? '\t' : c === 'J' || c === 'M' ? '\n' : '');
/** One line split where underline or overline switches. */
export function signs(s: string): { s: string; u: boolean; o: boolean; k: boolean }[] {
  const out: { s: string; u: boolean; o: boolean; k: boolean }[] = []; let u = false, o = false, k = false, c = ''; const end = () => { if (c) out.push({ s: c, u, o, k }); c = ''; };
  s = unicode(s); for (let i = 0; i < s.length; i++) { if (s[i] === '%' && s[i + 1] === '%' && i + 2 < s.length) { const x = s[i + 2].toLowerCase(), n = /^\d{3}/.exec(s.slice(i + 2)); if (n) { c += String.fromCharCode(+n[0]); i += 4; continue; } if (x === 'u' || x === 'o' || x === 'k') { end(); if (x === 'u') u = !u; else if (x === 'o') o = !o; else k = !k; i += 2; continue; } if (SIGN[x]) { c += SIGN[x]; i += 2; continue; } } c += s[i]; } end(); return out;
}
export const plain = (s: string) => signs(s).map(r => r.s).join('');
const rule = (on: Sheet, m: M, x: number, y: number, w: number, c: string) => { const [a, b] = at(m, x, y), [d, e] = at(m, x + w, y); on.line([0, a, b, 1, d, e], c); };

/** m puts a line with capitals 1 high at its start on the baseline. */
export function line(on: Sheet, s: string, m: M, f: Face, color: string): number { let x = 0; for (const r of signs(s)) { const w = write(on, r.s, mul(m, move(x, 0)), f, color); if (r.u) rule(on, m, x, -.2, w, color); if (r.o) rule(on, m, x, 1.2, w, color); if (r.k) rule(on, m, x, .5, w, color); x += w; } return x; }

interface Look { h: number; f: Face; c: string; wf: number; ob: number; u: boolean; o: boolean; k: boolean; gap: number; low: number }
type Bit = { s: string; w: number; look: Look; space?: boolean } | { top: string; low: string; kind: string; w: number; look: Look; space?: false };
export interface Para { height: number; width: number; attach: number; face: Face; wf: number; oblique: number; color: string; spacing: number; exact?: boolean; back?: string; columns?: { width: number; gap: number; heights: number[] }; aci(n: number): string }
const read = (s: string, i: number): [string, number] => { const e = s.indexOf(';', i); return e < 0 || e - i > 200 ? ['', i] : [s.slice(i, e), e + 1]; };
/** A paragraph block. m has its insertion point at 0, 0 and drawing units. Gives the size it took. */
export function paragraph(on: Sheet, raw: string, m: M, p: Para): { w: number; h: number } {
  const s = caret(raw.slice(0, 200000)); let look: Look = { h: p.height, f: p.face, c: p.color, wf: p.wf, ob: p.oblique, u: false, o: false, k: false, gap: 1, low: 0 }, side = (p.attach - 1) % 3, first = 0, rest = 0; const stack: Look[] = [];
  type Row = { bits: Bit[]; side: number; first: number; rest: number; open: boolean; h: number }; const rows: Row[] = []; let row: Row = { bits: [], side, first, rest, open: true, h: look.h };
  const wide = (t: string, l: Look) => width(t, l.f) * l.h * l.wf * (l.gap || 1), next = (open: boolean) => { if (!row.bits.length) row.h = look.h; rows.push(row); row = { bits: [], side, first, rest, open, h: look.h }; };
  let word = ''; const end = () => { if (word) row.bits.push({ s: word, w: wide(word, look), look }); word = ''; }, set = (c: Partial<Look>) => { end(); look = { ...look, ...c }; };
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length) {
      const k = s[i + 1]; let v: string; i += 2;
      if (k === 'P' || k === 'X') { end(); next(true); } else if (k === 'N') { end(); next(true); } else if (k === '~') word += '\u00a0'; else if (k === '\\' || k === '{' || k === '}') word += k;
      else if (k === 'L') set({ u: true }); else if (k === 'l') set({ u: false }); else if (k === 'O') set({ o: true }); else if (k === 'o') set({ o: false }); else if (k === 'K') set({ k: true }); else if (k === 'k') set({ k: false });
      else if (k === 'U' && /^\+[\da-f]{4}/i.test(s.slice(i, i + 5))) { word += String.fromCharCode(parseInt(s.slice(i + 1, i + 5), 16)); i += 5; } else if (k === 'M' && s[i] === '+') { word += unicode(`\\M${s.slice(i, i + 6)}`); i += 6; }
      else if (k === 'S') { [v, i] = read(s, i); const q = /[\/#^]/.exec(v.replace(/\\./g, '__')), j = q ? q.index : v.length, a = plain(v.slice(0, j).replace(/\\(.)/g, '$1')).trim(), b = plain(v.slice(j + 1).replace(/\\(.)/g, '$1')).trim(), kind = q ? q[0] : ' '; end(); const w = Math.max(wide(a, look), wide(b, look)) * .7; row.bits.push({ top: a, low: b, kind, w: kind === '#' ? (wide(a, look) + wide(b, look)) * .7 + look.h * .4 : w + look.h * .15, look }); }
      else if ('HWQTCcAfFp'.includes(k)) {
        [v, i] = read(s, i); const n = parseFloat(v); if (k === 'H' && n > 0) set({ h: /x\s*$/i.test(v) ? look.h * n : n }); else if (k === 'W' && n > 0 && n < 100) set({ wf: /x\s*$/i.test(v) ? look.wf * n : n }); else if (k === 'Q') set({ ob: Math.max(-85, Math.min(85, n || 0)) }); else if (k === 'T' && n > 0 && n < 10) set({ gap: n });
        else if (k === 'C') set({ c: n === 256 || n === 0 ? p.color : p.aci(n) }); else if (k === 'c' && Number.isFinite(n)) set({ c: `#${[n & 255, n >> 8 & 255, n >> 16 & 255].map(x => x.toString(16).padStart(2, '0')).join('')}` });
        else if (k === 'A') set({ low: n }); else if (k === 'f' || k === 'F') { const a = v.split('|'); set({ f: face(a[0], a.includes('b1'), a.includes('i1')) }); }
        else if (k === 'p') { const q = /q([lrcjd])/.exec(v); if (q) side = 'lcr'.indexOf(q[1]) < 0 ? 0 : 'lcr'.indexOf(q[1]); const g = (r: RegExp, was: number) => { const e = r.exec(v); return e ? e[1] === '*' ? 0 : parseFloat(e[1]) * p.height : was; }; first = g(/(?:^|,|x)i(-?[\d.]+|\*)/, first); rest = g(/(?:^|,|x)l(-?[\d.]+|\*)/, rest); row.side = side; row.first = first; row.rest = rest; }
      } else word += k;
    } else if (c === '{') { stack.push(look); i++; } else if (c === '}') { end(); look = stack.pop() ?? look; i++; } else if (c === '\n') { end(); next(true); i++; }
    else if (c === ' ' || c === '\t') { end(); row.bits.push({ s: c === '\t' ? '    ' : ' ', w: wide(c === '\t' ? '    ' : ' ', look), look, space: true }); i++; }
    else if (c === '%' && s[i + 1] === '%' && s[i + 2]) { const n = /^\d{3}/.exec(s.slice(i + 2, i + 5)); if (n) { word += String.fromCharCode(+n[0]); i += 5; } else { word += SIGN[s[i + 2].toLowerCase()] ?? ''; i += 3; } }
    else { word += c; i++; if (word.length > 1 && /[\u3000-\u9fff\uac00-\ud7a3]/.test(c)) end(); }
  }
  end(); next(true); rows.length = Math.min(rows.length, 20000);
  const col = p.columns, limit = col?.width || p.width; let widest = 0; const lines: { bits: Bit[]; side: number; dent: number; w: number; h: number }[] = [];
  for (const r of rows) {
    let bits: Bit[] = [], w = 0, dent = r.first + r.rest; const done = () => { while (bits.length && bits[bits.length - 1].space) w -= bits.pop()!.w; lines.push({ bits, side: r.side, dent, w, h: bits.reduce((a, b) => Math.max(a, 'top' in b ? b.look.h * 1.5 : b.look.h), 0) || r.h }); widest = Math.max(widest, w + dent); bits = []; w = 0; dent = r.rest; };
    // Bits without a space between them are one word and stay together.
    for (let i = 0; i < r.bits.length;) { let j = i, g = 0; if (r.bits[i].space) { g = r.bits[i].w; j++; } else while (j < r.bits.length && !r.bits[j].space) g += r.bits[j++].w; if (limit > 0 && w + g + dent > limit * 1.005 && bits.length && !r.bits[i].space) done(); if (!(r.bits[i].space && !bits.length && lines.length && dent === r.rest && r.rest !== r.first + r.rest)) for (; i < j; i++) { bits.push(r.bits[i]); w += r.bits[i].w; } i = j; } done();
  }
  const step = (h: number) => (p.exact ? p.height : h) * 5 / 3 * (p.spacing || 1); let total = 0; const ys: number[] = []; lines.forEach((l, i) => { if (i) total += step(l.h); else total += l.h; ys.push(total); }); const box = limit > 0 ? Math.max(limit, 0) : widest, hang = Math.floor((p.attach - 1) / 3); let deep = total;
  const x0 = -[0, .5, 1][(p.attach - 1) % 3] * box, y0 = hang === 1 ? total / 2 : hang === 2 ? total : 0; if (p.back) on.fill(mapped([0, x0 - p.height * .25, y0 + p.height * .25, 1, x0 + box + p.height * .25, y0 + p.height * .25, 1, x0 + box + p.height * .25, y0 - total - p.height * .5, 1, x0 - p.height * .25, y0 - total - p.height * .5, 3], m), p.back);
  let c = 0, top = 0; if (col) deep = 0;
  lines.forEach((l, i) => {
    let y = ys[i] - top; const max = col?.heights[Math.min(c, col.heights.length - 1)]; if (col && max && y > max * 1.02 && i && ys[i] - l.h > top) { c++; top = ys[i] - l.h; y = l.h; } if (col) deep = Math.max(deep, y);
    let x = x0 + (col ? c * (col.width + col.gap) : 0) + (l.side === 1 ? (box - l.w) / 2 : l.side === 2 ? box - l.w : l.dent);
    for (const b of l.bits) {
      const k = b.look, lift = k.low === 1 ? (l.h - k.h) / 2 : k.low === 2 ? l.h - k.h : 0, put = (t: string, dx: number, dy: number, q: number) => write(on, t, mul(m, [k.h * k.wf * k.gap * q, 0, Math.tan(k.ob * Math.PI / 180) * k.h * q, k.h * q, x + dx, y0 - y + lift + dy]), k.f, k.c);
      if ('top' in b) { const wa = wide(b.top, k) * .7, wb = wide(b.low, k) * .7, e = Math.max(wa, wb); if (b.kind === '#') { put(b.top, 0, k.h * .45, .7); put(b.low, wa + k.h * .3, -k.h * .15, .7); on.line(mapped([0, x + wa, y0 - y - k.h * .15, 1, x + wa + k.h * .3, y0 - y + k.h * 1.15], m), k.c); } else { put(b.top, b.kind === '^' ? 0 : (e - wa) / 2, k.h * (b.low ? .65 : .4), .7); put(b.low, b.kind === '^' ? 0 : (e - wb) / 2, -k.h * (b.top ? .4 : .2), .7); if (b.kind === '/') on.line(mapped([0, x, y0 - y + k.h * .5, 1, x + e, y0 - y + k.h * .5], m), k.c); } }
      else { if (!b.space) put(b.s, 0, 0, 1); const r = (d: number) => on.line(mapped([0, x, y0 - y + d * k.h, 1, x + b.w, y0 - y + d * k.h], m), k.c); if (k.u) r(-.2); if (k.o) r(1.2); if (k.k) r(.5); }
      x += b.w;
    }
  });
  return { w: col ? (c + 1) * (col.width + col.gap) - col.gap : Math.max(widest, 0), h: deep };
}
