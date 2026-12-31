import { decodeText, Zip } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { Term } from './ansi.ts';
import { Cells, DOS, paint, show } from './cells.ts';
import { CP437, screen, unicode } from './glyphs.ts';

/** A letter as cells: rows of [character, colour]. */
interface Letter { w: number; h: number; at: (x: number, y: number) => [number, number] }
const ROWS = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789', '!?&@#$%*()[]{}<>/\\+-=.,:;\'"^_|~`'];

/** Sets words in a font, breaking lines at the width of the sheet. */
function set(s: Cells, y: number, text: string, get: (c: string) => Letter | undefined, gap: number, blank = 32) {
  let x = 2, tall = 0; for (const c of text) { const g = c === ' ' ? undefined : get(c); if (!g) { if (c === ' ') x += 4; continue; } if (x + g.w > s.w - 2 && x > 2) { y += tall + 1; x = 2; tall = 0; } for (let r = 0; r < g.h; r++) for (let k = 0; k < g.w; k++) { const [ch, a] = g.at(k, r); if (ch !== blank || a >> 4) s.put(x + k, y + r, ch, a & 15, a >> 4); } x += g.w + gap; tall = Math.max(tall, g.h); }
  return tall ? y + tall + 1 : y;
}

const EDGE: Record<number, number> = Object.fromEntries([...'ABCDEFGHIJKLMNO@'].map((c, i) => [c.charCodeAt(0), [0xc4, 0xc4, 0xb3, 0xb3, 0xda, 0xbf, 0xda, 0xbf, 0xc0, 0xd9, 0xc0, 0xd9, 0xb4, 0xc3, 32, 32][i]]));
export async function thedraw(b: Bytes): Promise<Opened> {
  const fonts: { name: string; kind: number; gap: number; get: (c: string) => Letter | undefined }[] = []; let p = 20; const u = (o: number) => b[o] | b[o + 1] << 8;
  while (p + 213 <= b.length && b[p] === 0x55 && b[p + 1] === 0xaa && fonts.length < 60) {
    let name = ''; for (let i = 0; i < Math.min(12, b[p + 4]); i++) name += CP437[b[p + 5 + i]]; const kind = b[p + 21], gap = b[p + 22], size = u(p + 23), index = p + 25, base = p + 213, stop = Math.min(b.length, base + size), kept = new Map<string, Letter | undefined>();
    fonts.push({ name: name.trim(), kind, gap, get: c => { if (kept.has(c)) return kept.get(c); const i = c.charCodeAt(0) - 33, o = i >= 0 && i < 94 ? u(index + i * 2) : 0xffff; let out: Letter | undefined; if (o !== 0xffff && base + o + 2 < stop) { const w = Math.min(60, b[base + o]), h = Math.min(30, b[base + o + 1]), g = new Uint16Array(w * h).fill(32); let x = 0, y = 0; for (let q = base + o + 2; q < stop && b[q]; q++) { let v = b[q]; if (v === 13) { x = 0; y++; continue; } let a = kind === 2 ? b[++q] : 15; if (v === 38 && kind !== 1) continue; if (kind === 0) { v = EDGE[v] ?? v; a = 15; } if (x < w && y < h) g[y * w + x] = v | a << 8; x++; } out = { w, h, at: (X, Y) => { const v = g[Y * w + X]; return [v & 255, v >> 8]; } }; } kept.set(c, out); return out; } });
    p = base + size;
  }
  if (!fonts.length) throw new Error('no fonts inside'); const s = new Cells(fonts.length > 1 ? 120 : 132, 32, 4000); let y = 1; const word = (t: string, a: number) => { for (let i = 0; i < t.length; i++) s.put(2 + i, y, Math.max(32, CP437.indexOf(t[i])), a, 0); y += 2; };
  for (const f of fonts) { word(f.name, 8); const has = (t: string) => [...t].filter(c => f.get(c)).length, title = has(f.name) >= has(f.name.toUpperCase()) ? f.name : f.name.toUpperCase(); const t = y; y = set(s, y, title, f.get, f.gap); if (y > t) y++; if (fonts.length <= 4) { for (const r of ROWS) y = set(s, y, r, f.get, Math.max(1, f.gap)); y += 2; } }
  s.used = Math.min(s.max, y); return { view: show(paint(s, await screen(), DOS)), facts: { Font: fonts.length === 1 ? fonts[0].name : undefined, Fonts: fonts.length > 1 ? fonts.length : undefined } };
}

export async function figlet(b: Bytes, name: string): Promise<Opened> {
  if (b[0] === 0x50 && b[1] === 0x4b) { const z = new Zip(b), f = z.list().find(e => !e.dir); if (!f || f.size > 2e7) throw new Error('empty'); b = await z.read(f.path); }
  const text = decodeText(b), lines = text.split(/\r?\n/), head = /^[ft]lf2.(.) *(\d+) +(-?\d+) +(-?\d+) +(-?\d+) +(\d+)/.exec(lines[0]); if (!head) throw new Error('not a FIGlet font'); const hard = head[1], h = Math.min(100, +head[2]), old = +head[5]; let p = 1 + +head[6]; if (!h) throw new Error('damaged header'); const letters = new Map<number, string[][]>();
  const read = () => { const g: string[][] = []; for (let i = 0; i < h; i++) { const l = (lines[p++] ?? '').replace(/\s+$/, ''), e = l.slice(-1); let z = l.length; while (z && l[z - 1] === e && l.length - z < 2) z--; g.push([...l.slice(0, z)]); } const w = Math.min(400, Math.max(0, ...g.map(r => r.length))); for (const r of g) while (r.length < w) r.push(' '); return g; };
  for (let c = 32; c < 127 && p < lines.length; c++) letters.set(c, read()); for (const c of [196, 214, 220, 228, 246, 252, 223]) if (p + h <= lines.length && !/^\s*-?(0x[\da-f]+|\d+)\s/i.test(lines[p] ?? '')) letters.set(c, read()); while (p + h < lines.length && letters.size < 4000) { const m = /^\s*(-?)(0x[\da-f]+|\d+)/i.exec(lines[p++]); if (!m) continue; const g = read(); if (!m[1]) letters.set(+m[2], g); }
  // Letters slide together until they touch, and share a column when the font allows it.
  const pairs = ['[]', '{}', '()'], order = ['|', '/\\', '[]', '{}', '()', '<>'], melt = (a: string, z: string) => { if (a === ' ') return z; if (z === ' ') return a; if (old <= 0) return ''; if (a === hard || z === hard) return a === z && old & 32 ? a : ''; if (old & 1 && a === z) return a; if (old & 2) { if (a === '_' && '|/\\[]{}()<>'.includes(z)) return z; if (z === '_' && '|/\\[]{}()<>'.includes(a)) return a; } if (old & 4) { const i = order.findIndex(o => o.includes(a)), j = order.findIndex(o => o.includes(z)); if (i >= 0 && j >= 0 && i !== j) return i > j ? a : z; } if (old & 8 && pairs.some(q => q === a + z || q === z + a)) return '|'; if (old & 16) { if (a + z === '/\\') return '|'; if (a + z === '\\/') return 'Y'; if (a + z === '><') return 'X'; } return ''; };
  const compose = (t: string): string[][] => { let out: string[][] = Array.from({ length: h }, () => []); for (const c of t) { const g = letters.get(c.codePointAt(0)!); if (!g || !g[0]?.length) continue; const W = out[0].length, w = g[0].length; let n = 0; if (W && old >= 0) { n = Math.min(W, w); for (let r = 0; r < h; r++) { let a = 0; while (a < W && out[r][W - 1 - a] === ' ') a++; let z = 0; while (z < w && g[r][z] === ' ') z++; let k = a + z; if (a < W && z < w && melt(out[r][W - 1 - a], g[r][z])) k++; n = Math.min(n, k); } } out = out.map((r, i) => { const q = r.slice(0, W - n); for (let k = 0; k < n; k++) q.push(melt(r[W - n + k], g[i][k]) || g[i][k]); return q.concat(g[i].slice(n)); }); } return out; };
  const s = new Cells(Math.min(240, Math.max(100, Math.ceil(Math.max(...[...letters.values()].map(g => g[0]?.length ?? 0)) * 9))), 32, 3000); let y = 1; const has = (t: string) => [...t].filter(c => letters.get(c.charCodeAt(0))?.some(r => r.some(q => q !== ' ' && q !== hard))).length, title = name.replace(/\.\w+$/, '').replace(/[_-]/g, ' ');
  const line = (t: string, colour: number) => { let part = ''; const flush = () => { if (!part) return; compose(part).forEach((r, i) => r.forEach((c, x) => { if (c !== ' ' && c !== hard && c !== '\u00a0') s.put(2 + x, y + i, c.codePointAt(0)!, colour, 0); })); y += h + (h < 3 ? 1 : 0); part = ''; }; for (const c of t) { if (part && compose(part + c)[0].length > s.w - 4) flush(); part += c; } flush(); };
  line(title, 15); y += 2; for (const r of ROWS) if (has(r) > r.length / 4) { line(r, 7); y++; } if (!s.used) throw new Error('no letters'); let odd = false; for (const r of s.ch) for (const c of r) if (c > 126) odd = true;
  const e = s.extent(); s.used = Math.min(s.max, e.h + 1); const sheet = s.text(c => String.fromCodePoint(c)); return { view: show(paint(s, odd ? await unicode() : await screen(), DOS, Math.min(s.w, e.w + 2))), facts: { Height: `${h} lines`, Characters: letters.size }, also: [{ name: 'Text', view: { kind: 'text', text: sheet, lang: 'text' } }, { name: 'Source', view: { kind: 'text', text, lang: 'text' } }] };
}

export async function cow(b: Bytes, name: string): Promise<Opened> {
  const text = decodeText(b), m = /\$the_cow\s*=\s*<<\s*"?'?(\w+)"?'?\s*;?[^\n]*\n([\s\S]*?)\n?^\1\s*$/m.exec(text) ?? /\$the_cow\s*=\s*<<\s*"?'?(\w+)"?'?\s*;?[^\n]*\n([\s\S]*)/.exec(text); if (!m) throw new Error('not a cowsay character');
  const vars: Record<string, string> = { thoughts: '\\', eyes: 'oo', tongue: '  ', eye: 'o', extra: 'o', eye2: 'o', el: 'o', er: 'o' }; for (const v of text.slice(0, m.index).matchAll(/\$(\w+)\s*=\s*"((?:[^"\\]|\\.)*)"/g)) vars[v[1]] = v[2];
  const plain = (s: string, deep = 0): string => s.replace(/\\N\{U\+([\da-f]+)\}|\\x\{([\da-f]+)\}|\\e|\\x1b|\\033|\\([\s\S])|\$\{?(\w+)\}?/gi, (a, u, x, c, v) => u || x ? String.fromCodePoint(Math.min(0x10ffff, parseInt(u ?? x, 16))) : c !== undefined ? c : v ? vars[v] !== undefined && deep < 4 ? plain(vars[v].replace(/^\\$/, '\\\\'), deep + 1) : '' : '\x1b' + (a.length > 99 ? a : ''));
  const says = name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' '), bubble = ` ${'_'.repeat(says.length + 2)}\n< ${says} >\n ${'-'.repeat(says.length + 2)}\n`, art = Uint32Array.from(bubble + plain(m[2]), c => c.codePointAt(0)!);
  const t = new Term(240, 0, true); t.lone = true; t.feed(art); const e = t.s.extent(); if (!e.h) throw new Error('nothing drawn'); t.s.used = e.h; const s = new Cells(e.w + 4, 32, e.h + 3); s.row(e.h + 1); for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) s.put(x + 2, y + 1, t.s.ch[y][x], t.s.fg[y][x], t.s.bg[y][x]); s.used = e.h + 2;
  return { view: show(paint(s, await unicode(), DOS)), facts: {}, also: [{ name: 'Source', view: { kind: 'text', text, lang: 'perl' } }] };
}
