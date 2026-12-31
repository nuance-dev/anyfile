import { decodeText, Xml } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';

// Which dots each letter of the North American code stands for, from space to underscore.
const CODE = ' A1B\'K2L@CIF/MSP"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)=';
const dots = (c: string): number => { const n = c.codePointAt(0)!; if (n >= 0x2800 && n < 0x2900) return n - 0x2800; const k = CODE.indexOf(n > 96 && n < 123 ? c.toUpperCase() : c === '`' ? '@' : c === '{' ? '[' : c === '|' ? '\\' : c === '}' ? ']' : c === '~' ? '^' : c); return k < 0 ? 0 : k; };
const C = 23, R = 38;
/** A page of raised dots: ten to the inch, seen in a low light. */
function paper(rows: string[], cols: number, lines: number, name: string): Page {
  const m = 46, w = cols * C + m * 2, h = lines * R + m * 2; let on = '', off = ''; rows.slice(0, 200).forEach((r, y) => [...r].slice(0, 200).forEach((c, x) => { const d = dots(c); if (!d) return; for (let k = 0; k < (d > 63 ? 8 : 6); k++) { const cx = m + x * C + (k < 6 ? k > 2 ? 9 : 0 : k === 7 ? 9 : 0) + 5, cy = m + y * R + (k < 6 ? k % 3 : 3) * 9 + 5, s = `M${cx} ${cy}h0`; if (d >> k & 1) on += s; else off += s; } }));
  return { w, h, name, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" stroke-linecap="round"><rect width="100%" height="100%" fill="#f7f4ec"/><path d="${off}" stroke="#ddd7c8" stroke-width="1.6"/><path d="${on}" stroke="#bfb7a3" stroke-width="7.4" transform="translate(.9 1.100)"/><path d="${on}" stroke="#4a4437" stroke-width="6"/></svg>` };
}
const WORD: Record<string, string> = { '1': ',', '2': ';', '3': ':', '4': '.', '6': '!', '8': '?', '-': '-', "'": "'", '7': '(', '0': '"' };
/** Letters, figures and stops only: contractions stay as they are written. */
function plain(rows: string[]): string { return rows.map(r => { let o = '', num = false, cap = 0; const s = [...r].map(c => { const d = dots(c); return d < 64 ? CODE[d] : ' '; }).join(''); for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '#') { num = true; continue; } if (c === ',' || c === '.' && /[A-Z]/.test(s[i + 1] ?? '')) { cap = s[i + 1] === c ? 99 : 1; if (cap === 99) i++; continue; } if (c === ' ') { num = false; cap = 0; o += ' '; continue; } if (num && c >= 'A' && c <= 'J') { o += 'JABCDEFGHI'.indexOf(c); continue; } if (c !== '1' && c !== '4') num = false; o += /[A-Z]/.test(c) ? cap ? c : c.toLowerCase() : WORD[c] ?? c; if (cap && cap < 99) cap = 0; } return o.trimEnd(); }).join('\n'); }
const show = (pages: Page[], words: string, facts: Opened['facts']): Opened => { if (!pages.length) throw new Error('There is no braille in this file'); return { view: { kind: 'pages', pages }, facts, ...(/[a-z]{3}/i.test(words) ? { also: [{ name: 'As letters', view: { kind: 'text' as const, text: words, wrap: true } }] } : {}) }; };

export function brf(b: Bytes): Opened {
  const t = decodeText(b).replace(/\r\n?/g, '\n').replace(/[\x1a\0]+$/, ''); let odd = 0; for (const c of t.slice(0, 20000)) { const n = c.codePointAt(0)!; if (!(n === 10 || n === 12 || n === 9 || n > 31 && n < 127 || n >= 0x2800 && n < 0x2900)) odd++; } if (odd > 5 || !t.trim()) throw new Error('This is not braille');
  if (/^\s*[{[<%\\]|[{};]\s*\n.*[{};]\s*\n/.test(t.slice(0, 2000)) || /[a-z]/.test(t) && /[A-Z]/.test(t) && !/[\u2800-\u28ff]/.test(t)) throw new Error('This is not braille');
  const sheets = t.split('\f'), pages: Page[] = [], all: string[] = []; let cols = 0, lines = 0; for (const s of sheets) { const r = s.replace(/\n+$/, '').split('\n'); lines = Math.max(lines, Math.min(r.length, 28)); for (const l of r) cols = Math.max(cols, [...l.trimEnd()].length); } if (cols > 120) throw new Error('This is not braille'); cols = cols > 30 && cols <= 40 ? 40 : Math.max(cols, 20); lines = Math.max(lines, sheets.length > 1 || lines > 18 ? 25 : lines);
  for (const s of sheets) { const r = s.replace(/^\n/, sheets.length > 1 ? '' : '\n').replace(/\n+$/, '').split('\n').map(l => l.trimEnd()); if (!r.join('')) continue; for (let i = 0; i < r.length && pages.length < 1000; i += lines) pages.push(paper(r.slice(i, i + lines), cols, lines, `Page ${pages.length + 1}`)); all.push(plain(r)); }
  return show(pages, all.join('\n\n').slice(0, 400000), { Pages: pages.length > 1 ? pages.length : undefined, Line: `${cols} cells` });
}
export function pef(b: Bytes): Opened {
  const x = Xml.parse(decodeText(b)).find('pef'), pages: Page[] = [], all: string[] = []; if (!x) throw new Error('This is not braille'); let title = '', who = ''; const local = (n: string) => n.replace(/^.*:/, '');
  const walk = (n: Xml, cols: number, rows: number, vol: string) => { const a = n.attr; cols = +(a.cols ?? cols) || cols; rows = +(a.rows ?? rows) || rows; const k = local(n.tag); if (k === 'title' && !title) title = n.text; if (k === 'creator' && !who) who = n.text; if (k === 'page') { const r = n.of('row').map(c => c.text); if (r.some(q => /[^\s\u2800]/.test(q)) && pages.length < 2000) { pages.push(paper(r, Math.min(120, cols || Math.max(20, ...r.map(q => q.length))), Math.min(100, Math.max(rows, r.length)), `${vol}Page ${pages.length + 1}`)); all.push(plain(r)); } return; } for (const c of n.nodes) walk(c, cols, rows, vol); };
  walk(x, 0, 0, ''); return show(pages, all.join('\n\n').slice(0, 400000), { Title: title.trim() || undefined, Author: who.trim() || undefined, Pages: pages.length > 1 ? pages.length : undefined });
}
