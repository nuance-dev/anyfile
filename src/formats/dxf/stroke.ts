// Stroke fonts and shapes: AutoCAD SHX and its source SHP, Hershey JHF, LibreCAD LFF. Every letter is a pen's path, shown as a specimen.
import { ascii, decodeText, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { arc, bulge, canvas, mapped, type M, type Path, Sheet } from './draw.ts';
import { em, jhf, write } from './letters.ts';

interface Glyph { code: number; name?: string; w: number; path: Path }
interface Set { name: string; font: boolean; glyphs: Glyph[]; above: number; below: number; lost: number }
interface Shapes { specs: Map<number, { name: string; b: number[] }>; above: number; below: number; font: boolean; name: string; kind: 'shapes' | 'unifont' | 'bigfont' }

const DX = [1, 1, 1, .5, 0, -.5, -1, -1, -1, -1, -1, -.5, 0, .5, 1, 1], DY = [0, .5, 1, 1, 1, 1, 1, .5, 0, -.5, -1, -1, -1, -1, -1, -.5], signed = (n: number) => n << 24 >> 24;
/** Runs the pen orders of one shape. Returns where the pen ends: the start of the next letter. */
function pen(set: Shapes, code: number): Glyph | null {
  const spec = set.specs.get(code); if (!spec) return null; const out: Path = []; let budget = 60000;
  const run = (b: number[], S: { x: number; y: number; k: number; ky: number; down: boolean; stack: number[][] }, deep: number) => {
    let skip = false; const go = (dx: number, dy: number) => { if (!skip) { const x = S.x + dx * S.k, y = S.y + dy * S.ky; if (S.down) { out.push(0, S.x, S.y, 1, x, y); } S.x = x; S.y = y; } }, bend = (dx: number, dy: number, h: number) => { if (skip) return; const x = S.x + dx * S.k, y = S.y + dy * S.ky; if (S.down) { out.push(0, S.x, S.y); if (h) bulge(S.x, S.y, x, y, h / 127, out); else out.push(1, x, y); } S.x = x; S.y = y; };
    const round = (r: number, a: number, sweep: number) => { if (skip) return; const cx = S.x - Math.cos(a) * r * S.k, cy = S.y - Math.sin(a) * r * S.ky; if (S.down) arc(cx, cy, r * S.k, r * S.ky, 0, a, sweep, out); S.x = cx + Math.cos(a + sweep) * r * S.k; S.y = cy + Math.sin(a + sweep) * r * S.ky; };
    for (let i = 0; i < b.length;) {
      if (--budget < 0) throw new Error('This font is damaged.'); const c = b[i++], over = skip; let next = false;
      if (c === 0) break; else if (c === 1) { if (!skip) S.down = true; } else if (c === 2) { if (!skip) S.down = false; } else if (c === 3) { const n = b[i++]; if (!skip && n) { S.k /= n; S.ky /= n; } } else if (c === 4) { const n = b[i++]; if (!skip && n) { S.k *= n; S.ky *= n; } }
      else if (c === 5) { if (!skip) S.stack.push([S.x, S.y]); } else if (c === 6) { if (!skip) { const p = S.stack.pop(); if (p) [S.x, S.y] = p; } }
      else if (c === 7) {
        let id = b[i++], box: number[] | null = null; if (set.kind === 'unifont') id = id << 8 | b[i++]; else if (set.kind === 'bigfont' && id === 0) { id = b[i] << 8 | b[i + 1]; box = b.slice(i + 2, i + 6); i += 6; }
        const s = set.specs.get(id); if (s && !skip && deep < 12) { if (box) { const [x, y, w, h] = box, q = { x: S.x + signed(x) * S.k, y: S.y + signed(y) * S.ky, k: S.k * w / (set.above || 1), ky: S.ky * h / (set.above || 1), down: true, stack: [] }; run(s.b, q, deep + 1); } else { const k = S.k, ky = S.ky; run(s.b, S, deep + 1); S.k = k; S.ky = ky; } }
      } else if (c === 8) { go(signed(b[i]), signed(b[i + 1])); i += 2; } else if (c === 9) { while (i + 1 < b.length) { const x = signed(b[i]), y = signed(b[i + 1]); i += 2; if (!x && !y) break; go(x, y); } }
      else if (c === 10) { const r = b[i], o = signed(b[i + 1]); i += 2; const n = Math.abs(o), s = o === -128 ? 0 : n >> 4 & 7, e = n & 7 || 8; round(r, s * Math.PI / 4, (o < 0 ? -1 : 1) * e * Math.PI / 4); }
      else if (c === 11) { const s0 = b[i], e0 = b[i + 1], r = b[i + 2] * 256 + b[i + 3], o = signed(b[i + 4]); i += 5; const n = Math.abs(o), sign = o < 0 ? -1 : 1, s = n >> 4 & 7, e = n & 7 || 8, from = s * 45 + sign * s0 * 45 / 256, to = s * 45 + sign * ((e - (e0 ? 1 : 0)) * 45 + e0 * 45 / 256); round(r, from * Math.PI / 180, (to - from) * Math.PI / 180); }
      else if (c === 12) { bend(signed(b[i]), signed(b[i + 1]), signed(b[i + 2])); i += 3; } else if (c === 13) { while (i + 1 < b.length) { const x = signed(b[i]), y = signed(b[i + 1]); i += 2; if (!x && !y) break; bend(x, y, signed(b[i++])); } }
      else if (c === 14) next = true; else if (c > 15) { const l = c >> 4; go(DX[c & 15] * l, DY[c & 15] * l); }
      skip = next; if (over && c === 14) skip = false;
    }
  };
  const S = { x: 0, y: 0, k: 1, ky: 1, down: true, stack: [] as number[][] }; try { run(spec.b, S, 0); } catch (e) { if (!(e instanceof RangeError)) throw e; } return { code, name: spec.name, w: S.x, path: out };
}
const heads = (s: Shapes, info: { name: string; b: number[] } | undefined) => { if (info && info.b.length >= 2 && info.b[0]) { s.font = true; s.name = info.name; s.above = info.b[0]; s.below = info.b[1]; } };
const set = (s: Shapes): Set => { const glyphs: Glyph[] = []; let lost = 0; for (const c of [...s.specs.keys()].sort((a, b) => a - b)) { if (!c && s.font) continue; const g = pen(s, c); if (g && (g.path.length || g.w)) glyphs.push(g); else lost++; } return { name: s.name, font: s.font, glyphs, above: s.above, below: s.below, lost }; };

function compiled(b: Bytes): Set {
  const head = ascii(b, 0, Math.min(b.length, 40)), kind = /^AutoCAD-86 (shapes|unifont|bigfont) /i.exec(head)?.[1].toLowerCase() as Shapes['kind'] | undefined, z = head.indexOf('\x1a'); if (!kind || z < 0) throw new Error('not a shape file');
  const r = new Reader(b, true, z + 1), s: Shapes = { specs: new Map(), above: 0, below: 0, font: false, name: '', kind }, one = (q: Bytes) => { const e = q.indexOf(0); return e < 0 ? { name: '', b: [...q] } : { name: ascii(q, 0, e), b: [...q.subarray(e + 1)] }; };
  if (kind === 'shapes') { r.skip(4); const list = Array.from({ length: r.u16() }, () => [r.u16(), r.u16()]); for (const [c, n] of list) if (r.left >= n) s.specs.set(c, one(r.bytes(n))); heads(s, s.specs.get(0)); }
  else if (kind === 'unifont') { const n = r.u16(); heads(s, one(r.bytes(r.u16()))); s.font = true; s.above ||= 1; for (let i = 1; i < n && r.left >= 4; i++) { const c = r.u16(), l = r.u16(); if (r.left < l) break; s.specs.set(c, one(r.bytes(l))); } }
  else { r.u16(); const n = r.u16(), ranges = r.u16(); r.skip(4 * ranges); for (let i = 0; i < n && r.left >= 8; i++) { const c = r.u16(), l = r.u16(), o = r.u32(); if (l && o + l <= b.length) s.specs.set(c, one(b.subarray(o, o + l))); } const info = s.specs.get(0); heads(s, info); if (info && info.b.length >= 5) s.above = info.b[0]; s.font = true; s.above ||= 1; }
  return set(s);
}
function source(b: Bytes): Set {
  const text = decodeText(b).replace(/;[^\n]*/g, ''), s: Shapes = { specs: new Map(), above: 0, below: 0, font: false, name: '', kind: /^\s*\*UNIFONT\b/im.test(text) ? 'unifont' : /^\s*\*BIGFONT\b/im.test(text) ? 'bigfont' : 'shapes' }, n = (t: string) => { t = t.trim(); const m = /^(-?)(0?)([\da-f]*)$/i.exec(t); return m ? (m[1] ? -1 : 1) * (parseInt(m[3] || '0', m[2] ? 16 : 10) || 0) : 0; };
  for (const part of text.split(/^\s*\*/m).slice(1)) { const at = part.indexOf('\n'), head = (at < 0 ? part : part.slice(0, at)).split(','), bytes = at < 0 ? [] : part.slice(at).replace(/[()\s]+/g, x => /\n/.test(x) && !/[()]/.test(x) ? ',' : '').split(',').filter(x => x.trim()).map(x => { const v = n(x); return v < 0 ? v + 256 : v; }); if (head.length < 3) continue;
    const id = head[0].trim().toUpperCase(), big = bytes.flatMap(v => v > 255 ? [v >> 8, v & 255] : [v]), it = { name: head.slice(2).join(',').trim(), b: big }; if (id === 'BIGFONT') continue; if (id === 'UNIFONT' || id === '0') { heads(s, it); if (id === '0') s.specs.set(0, it); } else if (/^0?[\da-f]+$/i.test(id)) s.specs.set(n(id), it); }
  if (!s.specs.size) throw new Error('not a shape file'); return set(s);
}
function hershey(b: Bytes): Set {
  const lines = ascii(b).replace(/\r/g, '').split('\n'), glyphs: Glyph[] = []; let many = 0;
  for (let i = 0; i < lines.length; i++) { const m = /^([ \d]{5})([ \d]{3})/.exec(lines[i]); if (!m) { if (lines[i].trim()) throw new Error('not a Hershey font'); continue; } const n = +m[2]; let s = lines[i].slice(8); while (s.length < n * 2 && i + 1 < lines.length) s += lines[++i]; const g = jhf(s.slice(0, n * 2)), path: Path = []; for (const r of g.runs) for (let k = 0; k < r.length; k += 2) path.push(k ? 1 : 0, r[k] - g.l, r[k + 1] + 9); glyphs.push({ code: +m[1], w: g.r - g.l, path }); many++; }
  if (!many) throw new Error('not a Hershey font'); if (many === 96 || many === 95) glyphs.forEach((g, i) => { g.code = 32 + i; }); return { name: '', font: true, glyphs, above: 21, below: 7, lost: 0 };
}
function lff(b: Bytes): Set {
  const lines = decodeText(b).split(/\r?\n/), glyphs: Glyph[] = [], by = new Map<number, Glyph>(); let g: Glyph | null = null, name = '', space = 3, gap = 6.75;
  const end = () => { if (g) { let r = 0; for (let i = 0; i < g.path.length; i += g.path[i] === 2 ? 7 : 3) r = Math.max(r, g.path[i + (g.path[i] === 2 ? 5 : 1)]); g.w = r + space; } g = null; };
  for (const l of lines) { let m = /^#\s*(\w+):\s*(.*)$/.exec(l); if (m) { if (m[1] === 'Name') name = m[2]; else if (m[1] === 'LetterSpacing') space = +m[2] || 0; else if (m[1] === 'WordSpacing') gap = +m[2] || 0; continue; } m = /^\[#?([\da-f]+)\]/i.exec(l); if (m) { end(); g = { code: parseInt(m[1], 16), w: 0, path: [] }; glyphs.push(g); by.set(g.code, g); continue; } if (!g || !l.trim()) continue;
    if (/^C[\da-f]+/i.test(l)) { const c = by.get(parseInt(l.slice(1), 16)); if (c && c !== g) g.path.push(...c.path); continue; } let px = 0, py = 0; l.split(';').forEach((s, i) => { const q = s.split(','), x = +q[0], y = +q[1], a = q[2]?.startsWith('A') ? +q[2].slice(1) : 0; if (!Number.isFinite(x + y)) return; if (!i) g!.path.push(0, x, y); else if (a) bulge(px, py, x, y, a, g!.path); else g!.path.push(1, x, y); px = x; py = y; }); }
  end(); if (!glyphs.length) throw new Error('not a stroke font'); if (!by.has(32)) glyphs.unshift({ code: 32, w: gap, path: [] }); return { name, font: true, glyphs, above: 9, below: 3, lost: 0 };
}

const LINES = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789  +-=/%&()[]  .,:;!?', 'The quick brown fox jumps over the lazy dog'];
export function strokes(id: string, b: Bytes): Opened {
  const f = id === 'shx' ? compiled(b) : id === 'shp-source' ? source(b) : id === 'hershey' ? hershey(b) : lff(b); if (!f.glyphs.length) throw new Error('This font is empty.');
  const sheet = new Sheet(), by = new Map(f.glyphs.map(g => [g.code, g])), k = 1 / (f.above || 1), W = 34, put = (g: Glyph, m: M, c = '#f4f4f5', w = 0) => { if (g.path.length) sheet.line(mapped(g.path, m), c, w); }; let y = 0;
  if (f.font) for (const l of LINES) { const cs = [...l].map(c => by.get(c.charCodeAt(0))); if (cs.filter((g, i) => g || l[i] === ' ').length < l.length * .8) continue; let w = 0; for (const g of cs) w += (g?.w || f.above * .6) * k; if (!(w > 0)) continue; const s = Math.min(W / w, 2.6); y -= s * 1.25; let x = 0; for (const g of cs) { if (g) put(g, [s * k, 0, 0, s * k, x, y], '#f4f4f5', -1.6); x += (g?.w || f.above * .6) * k * s; } y -= s * .6; }
  if (y) y -= 1.2; const some = f.glyphs.filter(g => g.path.length).slice(0, 6000), across = some.length > 1500 ? 48 : f.font ? 16 : Math.min(8, Math.max(2, Math.ceil(Math.sqrt(some.length * 1.6)))), cell = W / across, label = cell * .1;
  some.forEach((g, i) => {
    const X = (i % across) * cell, Y = y - Math.floor(i / across) * cell * 1.15; let l = Infinity, r = -Infinity, lo = Infinity, hi = -Infinity; for (let q = 0; q < g.path.length;) { const o = g.path[q], n = o === 2 ? 7 : o === 3 ? 1 : 3; for (let j = 1; j < n; j += 2) { l = Math.min(l, g.path[q + j]); r = Math.max(r, g.path[q + j]); lo = Math.min(lo, g.path[q + j + 1]); hi = Math.max(hi, g.path[q + j + 1]); } q += n; }
    if (!(r >= l)) return; const s = f.font ? Math.min(cell * .5 * k, cell * .8 / (r - l || 1), cell * .75 / (hi - lo || 1)) : cell * .66 / Math.max(r - l, hi - lo, 1e-9), base = f.font && lo * s > -cell * .3 && hi * s < cell * .65 ? Y - cell * .72 : Y - cell * .42 - (lo + hi) / 2 * s; put(g, [s, 0, 0, s, X + cell / 2 - (l + r) / 2 * s, base]);
    const t = f.font ? g.code > 32 && id !== 'hershey' ? g.code.toString(16).toUpperCase().padStart(4, '0') : String(g.code) : g.name || String(g.code), full = em(t) / .716 * label, q = Math.min(1, cell * .9 / full); write(sheet, t, [label * q, 0, 0, label * q, X + cell / 2 - full * q / 2, Y - cell * 1.04], { font: "Arial, 'Liberation Sans', Helvetica, sans-serif" }, '#7c828d');
  });
  return { view: canvas([sheet.page({ margin: .04 })]), facts: { Name: f.font && f.name ? f.name : undefined, [f.font ? 'Letters' : 'Shapes']: some.length, 'Not shown': f.glyphs.filter(g => g.path.length).length - some.length || undefined } };
}
