// Setting text into a box: words, lines, alignment, and a stand-in typeface when the file brings none.
import { esc } from '../../core/bytes.ts';
import { face, letter } from './kit.ts';
import type { Path, Rgba } from './paint.ts';
import type { Group } from './stage.ts';

/** Letters that came with the file. em: units per em, as the paths and widths are stored. */
export interface Face { name: string; em: number; glyphs: Path[]; codes: number[]; adv: number[]; up: number; down: number; bold?: boolean; italic?: boolean }
export interface Style { size: number; color: Rgba; bold?: boolean; italic?: boolean; under?: boolean; align?: number; name?: string; space?: number }
export interface Run { text: string; style: Style }
export interface Setting { box: number[]; face?: Face; look?: Face; faces?: Face[]; size: number; color: Rgba; align: number; left?: number; right?: number; indent?: number; lead?: number; wrap: boolean; multi: boolean; html: boolean }
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }, un = (s: string) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, /^#x/i.test(e) ? parseInt(e.slice(2), 16) || 32 : +e.slice(1) || 32)) : ENT[e.toLowerCase()] ?? m);
export const colour = (s: string): Rgba | null => { const m = /^#?([\da-f]{6})([\da-f]{2})?$/i.exec(s.trim()); if (!m) return null; const v = parseInt(m[1], 16); return [v >> 16, v >> 8 & 255, v & 255, m[2] ? parseInt(m[2], 16) : 255]; };
/** The little HTML that Flash text fields know. */
export function runsOf(t: string, base: Style): Run[] {
  const out: Run[] = [], st: { tag: string; s: Style }[] = []; let s = base; for (const m of t.matchAll(/<(\/?)([a-z]+)([^<>]*)>|([^<]+)|</gi)) {
    if (m[4] !== undefined || !m[2]) { out.push({ text: un(m[4] ?? '<').replace(/[\r\n\t]+/g, ' '), style: s }); continue; } const tag = m[2].toLowerCase(); if (m[1]) { if (tag === 'p' || tag === 'li') out.push({ text: '\n', style: s }); while (st.length) { const q = st.pop()!; s = q.s; if (q.tag === tag) break; } continue; } if (tag === 'br' || tag === 'sbr') { out.push({ text: '\n', style: s }); continue; } if (/\/\s*$/.test(m[3])) continue;
    const a = (k: string) => new RegExp(`\\b${k}\\s*=\\s*["']?([^"'>]*)`, 'i').exec(m[3])?.[1]; st.push({ tag, s }); s = { ...s }; if (tag === 'b') s.bold = true; else if (tag === 'i') s.italic = true; else if (tag === 'u') s.under = true; else if (tag === 'p') { const v = a('align')?.toLowerCase(); if (v) s.align = v === 'right' ? 1 : v === 'center' ? 2 : v === 'justify' ? 3 : 0; } else if (tag === 'font') { const z = a('size'); if (z) s.size = /^[+-]/.test(z) ? s.size + +z : +z || s.size; const c = colour(a('color') ?? ''); if (c) s.color = c; s.name = a('face') ?? s.name; if (a('letterspacing')) s.space = +a('letterspacing')!; }
  } while (out.length && out[out.length - 1].text === '\n') out.pop(); return out;
}
interface Set1 { d: Path; k: number; adv: number; style: Style; ch: string; loose: boolean }
const maps = new WeakMap<Face, Map<number, number>>(), index = (f: Face) => { let m = maps.get(f); if (!m) maps.set(f, m = new Map(f.codes.map((c, i) => [c, i]))); return m; };

export async function set(runs: Run[], o: Setting): Promise<{ groups: Group[]; text: string }> {
  const chars: Set1[] = [], cache = new Map<string, { d: Path; adv: number }>(); let n = 0;
  for (const r of runs) { const s = r.style, own = s.name ? o.faces?.find(f => f.name === s.name && !!f.bold === !!s.bold && !!f.italic === !!s.italic && f.codes.length) ?? o.face : o.face, map = own ? index(own) : null; for (const ch of r.text) { if (++n > 20000) break; const g = map?.get(ch.codePointAt(0)!); if (ch === '\n' || ch === '\r') { chars.push({ d: [], k: 1, adv: 0, style: s, ch: '\n', loose: false }); continue; } if (own && g !== undefined) { chars.push({ d: own.glyphs[g] ?? [], k: s.size / own.em, adv: (own.adv[g] ?? own.em * .5) * s.size / own.em + (s.space ?? 0), style: s, ch, loose: true }); continue; } const b = !!(s.bold ?? o.look?.bold), i = !!(s.italic ?? o.look?.italic), key = `${b}${i}${ch}`; let c = cache.get(key); if (!c) { c = letter(await face(b, i), ch, 100); cache.set(key, c); } chars.push({ d: c.d, k: s.size / 100, adv: c.adv * s.size / 100 + (s.space ?? 0), style: s, ch, loose: false }); } }
  const [x0, y0, x1] = o.box, gut = 2, L = x0 + gut + (o.left ?? 0), R = x1 - gut - (o.right ?? 0), up = o.face?.up ? o.face.up / o.face.em : .905, down = o.face?.up ? o.face.down / o.face.em : .212, lines: { a: number; z: number; w: number; first: boolean; hard: boolean }[] = [];
  for (let a = 0, first = true; a <= chars.length;) { let w = 0, z = a, space = -1, sw = 0; const room = R - L - (first ? o.indent ?? 0 : 0); for (; z < chars.length && (chars[z].ch !== '\n' || !o.multi); z++) { const c = chars[z]; if (c.ch === ' ' || c.ch === '\u3000') { space = z; sw = w; } if (o.wrap && o.multi && w + c.adv > room && z > a && c.ch !== ' ') { if (space > a) { z = space; w = sw; } break; } w += c.adv; } const hard = z >= chars.length || chars[z].ch === '\n'; lines.push({ a, z, w, first, hard }); if (z >= chars.length) break; a = chars[z].ch === '\n' || chars[z].ch === ' ' ? z + 1 : z; first = hard; if (lines.length > 4000) break; }
  let y = y0 + gut; const by = new Map<string, { path: Path; color: Rgba; loose: boolean }>(), bars: Group['fills'] = [];
  for (const l of lines) {
    const row = chars.slice(l.a, l.z), size = Math.max(...(row.length ? row : chars.slice(Math.min(l.a, chars.length - 1), l.a + 1)).map(c => c.style.size), row.length ? 0 : o.size), al = row[0]?.style.align ?? o.align, room = R - L - (l.first ? o.indent ?? 0 : 0); let x = L + (l.first ? o.indent ?? 0 : 0) + (al === 1 ? room - l.w : al === 2 ? (room - l.w) / 2 : 0); if (al && !(al === 3) && l.w > room) x = L; const gaps = row.filter(c => c.ch === ' ').length, extra = al === 3 && !l.hard && gaps ? (room - l.w) / gaps : 0, base = y + size * up;
    for (const c of row) { if (c.d.length) { const key = `${c.style.color}|${c.loose}`; let q = by.get(key); if (!q) by.set(key, q = { path: [], color: c.style.color, loose: c.loose }); const d = c.d; for (let i = 0; i < d.length;) { const e = i + (d[i] < 2 ? 3 : d[i] === 2 ? 5 : 7); q.path.push(d[i]); for (let j = i + 1; j < e; j += 2) q.path.push(d[j] * c.k + x, d[j + 1] * c.k + base); i = e; } } const w = c.adv + (c.ch === ' ' ? extra : 0); if (c.style.under) { const t = Math.max(.6, size / 16), Y = base + size * .1; bars.push({ path: [0, x, Y, 1, x + w, Y, 1, x + w, Y + t, 1, x, Y + t], paint: { kind: 'flat', color: c.style.color } }); } x += w; }
    y += size * (up + down) + (o.lead ?? 0);
  }
  return { groups: [...[...by.values()].map(q => ({ fills: [{ path: q.path, paint: { kind: 'flat' as const, color: q.color }, loose: q.loose }], lines: [] })), ...(bars.length ? [{ fills: bars, lines: [] }] : [])], text: chars.map(c => c.ch).join('') };
}
export const dress = (t: string, o: Setting) => set(o.html ? runsOf(t, { size: o.size, color: o.color }) : [{ text: t.replace(/\r\n?/g, '\n'), style: { size: o.size, color: o.color } }], o);
