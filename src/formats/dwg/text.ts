import glyphs from './stroke.data.ts';
import { unescape, type Colour } from './bits.ts';

// Words in drawings: which letters to use, how wide they run, and the codes that change them on the way. A letter's height is that of its capitals.
export interface Face { stroke: boolean; family: string; bold?: boolean; italic?: boolean }
export interface Run { s: string; face: Face; h: number; color?: Colour; wide: number; slant: number; gap: number; under?: boolean; over?: boolean; strike?: boolean; up: number; w: number; x: number; frac?: boolean }
export interface Line { runs: Run[]; w: number; h: number; y: number; x: number; anchor: number }

type Glyph = { w: number; d: number[][] };
let table: Map<string, Glyph> | null = null;
function strokes() { if (table) return table; table = new Map(); const n = (c: string, i: number) => { const k = c[i] === '~' ? 92 : c.charCodeAt(i); return (k - 56) / 42; }; for (const l of glyphs.split('\n')) { const g: Glyph = { w: n(l, 1), d: [] }; for (const s of l.slice(2).split(' ')) { if (!s) continue; const p: number[] = []; for (let i = 0; i < s.length; i++) p.push(n(s, i)); g.d.push(p); } table.set(l[0], g); } return table; }
export const known = (s: string) => { const t = strokes(); for (const c of s) if (!t.has(c)) return false; return true; };
/** Each letter as lines, one capital high, from the left end of the baseline. */
export function letters(s: string, gap = 1): { d: number[][]; w: number } { const t = strokes(), d: number[][] = []; let x = 0; for (const c of s) { const g = t.get(c); if (!g) continue; for (const p of g.d) d.push(p.map((v, i) => i & 1 ? v : v + x)); x += g.w * gap; } return { d, w: x }; }

const SANS = '278278355556556889667191333333389584278333278278556556556556556556556556556556278278584584584556015667667722722667611778722278500667556833722778667778722667611722667944667667611278278278469556333556556500556556278556556222222500222833556556556556333500278556500722500500500334260334584';
const wide = (c: string) => { const i = c.charCodeAt(0) - 32; if (i === 32) return 1.418; if (i >= 0 && i < 95) return +SANS.slice(i * 3, i * 3 + 3) / 716; return i > 0x2e00 - 32 ? 1.36 : .78; };
export function width(s: string, f: Face, gap = 1) { if (f.stroke && known(s)) { const t = strokes(); let w = 0; for (const c of s) w += t.get(c)!.w * gap; return w; } let w = 0; for (const c of s) w += wide(c) * gap; return f.bold ? w * 1.06 : w; }

const SERIF = /times|roman(?!s)|serif(?<!sans.?serif)|georgia|garamond|bookman|palatino|cambria|century(?! gothic)|minion|song|ming|simsun/i, MONO = /courier|consol|mono|lucida con/i;
export function face(font: string, family?: string, bold = false, italic = false): Face {
  const f = (font || '').trim(), n = family || f.replace(/\.(ttf|ttc|otf|shx|pfb)$/i, ''), ttf = /\.(ttf|ttc|otf|pfb)$/i.test(f) || !!family && !/\.shx$/i.test(f); if (!ttf) return { stroke: true, family: 'Arial, Helvetica, sans-serif' };
  const b = bold || /bold|bd$|^arialbd|black/i.test(n) || /^(arialbd|timesbd|arialbi)/i.test(f), i = italic || /italic|oblique/i.test(n) || /^(ariali|timesi|arialbi)/i.test(f), known: Record<string, string> = { arial: 'Arial', arialbd: 'Arial', ariali: 'Arial', arialbi: 'Arial', arialn: 'Arial Narrow', times: 'Times New Roman', timesbd: 'Times New Roman', timesi: 'Times New Roman', cour: 'Courier New', verdana: 'Verdana', tahoma: 'Tahoma', calibri: 'Calibri' }, name = (known[n.toLowerCase()] ?? n).replace(/["'<>&;]/g, '').slice(0, 60);
  return { stroke: false, family: `${/^[a-z][\w-]*$/i.test(name) ? name : `'${name}'`}, ${SERIF.test(n) ? "'Times New Roman', Times, serif" : MONO.test(n) ? "'Courier New', monospace" : 'Arial, Helvetica, sans-serif'}`, bold: b || undefined, italic: i || undefined };
}

/** %%c, %%d, %%p and the lines they switch on, in single-line text. */
export function percent(s: string): { s: string; under: boolean; over: boolean; strike: boolean } { let under = false, over = false, strike = false; const t = unescape(s).replace(/%%(\d{3}|.)/g, (m, c: string) => { const k = c.toLowerCase(); if (k === 'c') return '\u00d8'; if (k === 'd') return '\u00b0'; if (k === 'p') return '\u00b1'; if (k === '%') return '%'; if (k === 'u') { under = true; return ''; } if (k === 'o') { over = true; return ''; } if (k === 'k') { strike = true; return ''; } return /^\d{3}$/.test(c) ? String.fromCharCode(+c) : m; }).replace(/[\r\n]+/g, ' '); return { s: t, under, over, strike }; }

interface Mark { face: Face; h: number; color?: Colour; wide: number; slant: number; gap: number; under: boolean; over: boolean; strike: boolean; up: number; align: number }
/** The formatting language of MTEXT, set in lines no wider than `room` (0: as wide as it needs). */
export function paragraphs(text: string, base: Face, h: number, wideness: number, slant: number, room: number): { runs: Run[]; w: number; h: number; align: number }[] {
  const s = text.replace(/\r\n?|\n/g, '\\P').replace(/\^J/g, '\\P').replace(/\^M/g, '').replace(/\^I/g, '    '), out: { runs: Run[]; w: number; h: number; align: number }[] = [], stack: Mark[] = []; let m: Mark = { face: base, h, wide: wideness, slant, gap: 1, under: false, over: false, strike: false, up: 0, align: 0 }, runs: Run[] = [], x = 0, buf = '', i = 0;
  const line = (end: boolean) => { while (!end && runs.length && /^ +$/.test(runs[runs.length - 1].s)) x -= runs.pop()!.w; const last = runs[runs.length - 1]; if (last && !end) { const t = last.s.replace(/ +$/, ''), w = width(t, last.face, last.gap) * last.h * last.wide; x += w - last.w; last.s = t; last.w = w; } out.push({ runs, w: x, h: runs.reduce((a, r) => r.frac ? a : Math.max(a, r.h), 0) || m.h, align: m.align }); runs = []; x = 0; };
  const put = (t: string, over: Partial<Run> = {}) => { const h = over.h ?? m.h, w = width(t, m.face, m.gap) * h * m.wide, last = runs[runs.length - 1]; if (last && !over.h && !last.frac && last.h === h && last.face === m.face && last.color === m.color && last.wide === m.wide && last.slant === m.slant && last.gap === m.gap && last.under === m.under && last.over === m.over && last.strike === m.strike && last.up === m.up) { last.s += t; last.w += w; } else runs.push({ s: t, face: m.face, h, color: m.color, wide: m.wide, slant: m.slant, gap: m.gap, under: m.under, over: m.over, strike: m.strike, up: m.up, w, x, ...over }); x += w; };
  const flush = () => { if (!buf) return; const t = percent(buf).s; buf = ''; if (!(room > 0)) return put(t); for (const word of t.match(/ +|[^ ]+/g) ?? []) { const w = width(word, m.face, m.gap) * m.h * m.wide; if (x + w > room * 1.0001 && x > 0 && word[0] !== ' ') line(false); put(word); } };
  const arg = () => { const e = s.indexOf(';', i); if (e < 0) { const r = s.slice(i); i = s.length; return r; } const r = s.slice(i, e); i = e + 1; return r; };
  while (i < s.length && out.length < 5000) {
    const c = s[i++]; if (c === '{') { flush(); stack.push({ ...m }); continue; } if (c === '}') { flush(); const p = stack.pop(); if (p) m = p; continue; } if (c !== '\\' || i >= s.length) { buf += c; continue; }
    const k = s[i++]; switch (k) {
      case 'P': case 'X': case 'N': flush(); line(true); break; case '~': buf += '\u00a0'; break; case '\\': case '{': case '}': buf += k; break;
      case 'L': flush(); m.under = true; break; case 'l': flush(); m.under = false; break; case 'O': flush(); m.over = true; break; case 'o': flush(); m.over = false; break; case 'K': flush(); m.strike = true; break; case 'k': flush(); m.strike = false; break;
      case 'f': case 'F': { flush(); const a = arg().split('|'), on = (t: string) => a.some(p => p === t); m.face = face(a[0], k === 'f' && !/\.shx$/i.test(a[0]) ? a[0].replace(/\.(ttf|ttc|otf)$/i, '') : undefined, on('b1'), on('i1')); break; }
      case 'H': { flush(); const a = arg(), v = parseFloat(a); if (v > 0) m.h = /x$/i.test(a) ? m.h * v : v; break; } case 'W': { flush(); const v = parseFloat(arg()); if (v > 0 && v < 100) m.wide = v; break; } case 'Q': { flush(); const v = parseFloat(arg()); if (Math.abs(v) < 86) m.slant = v * Math.PI / 180; break; } case 'T': { flush(); const v = parseFloat(arg()); if (v > 0 && v < 20) m.gap = v; break; }
      case 'C': { flush(); const v = parseInt(arg()); if (v >= 0) m.color = { aci: v }; break; } case 'c': { flush(); const v = parseInt(arg()); if (v >= 0) m.color = { aci: 256, rgb: (v & 255) << 16 | v & 0xff00 | v >> 16 & 255 }; break; }
      case 'A': arg(); break; case 'p': { flush(); const a = /q([lcrjd])/.exec(arg()); if (a) m.align = a[1] === 'c' ? 2 : a[1] === 'r' ? 3 : a[1] === 'l' ? 1 : 0; break; }
      case 'S': { flush(); let a = '', e = i; while (e < s.length && s[e] !== ';') { if (s[e] === '\\' && e + 1 < s.length) e++; a += s[e++]; } i = e + 1; const q = /[\^/#]/.exec(a), mark = q?.[0], top = percent(q ? a.slice(0, q.index).trim() : a).s, low = percent(q ? a.slice(q.index + 1).trim() : '').s, hh = m.h * .7, W = (t: string) => width(t, m.face, m.gap) * hh * m.wide; if (mark === '#') { put(`${top}/${low}`); break; } const from = x, w = Math.max(W(top), W(low)); if (room > 0 && x + w > room && x > 0) line(false); const x0 = x; if (top) put(top, { h: hh, up: m.h * (low ? .72 : .5), frac: true, under: mark === '/' }); x = x0; if (low) put(low, { h: hh, up: top ? -m.h * .42 : -m.h * .15, frac: true, under: false, over: false }); x = x0 + w; void from; break; }
      case 'U': case 'M': buf += `\\${k}`; break; default: buf += k;
    }
  }
  flush(); line(true); return out;
}
