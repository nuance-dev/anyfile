import { concat } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { decrypt, type1 } from '../postscript/outline.ts';
import { ascii, bad, byName, clean, dOf, type Drawn, rights, shapes, std } from './kit.ts';

/** Takes the length marks out of a Windows Type 1 file. */
export function unpfb(b: Bytes): Bytes {
  if (b[0] !== 0x80) return b; const parts: Bytes[] = []; let p = 0; while (p + 6 <= b.length && b[p] === 0x80 && b[p + 1] < 3) { const n = b[p + 2] | b[p + 3] << 8 | b[p + 4] << 16 | b[p + 5] << 24; if (n < 0) break; parts.push(b.subarray(p + 6, p + 6 + n)); p += 6 + n; } return parts.length ? concat(parts) : bad('This is not a printer font.');
}
const hexed = (b: Bytes, p: number) => { for (let i = 0; i < 4; i++) if (!/[\da-fA-F\s]/.test(String.fromCharCode(b[p + i]))) return false; return true; };
export function readType1(raw: Bytes, name: string): Opened {
  const b = unpfb(raw), head = ascii(b, 0, Math.min(b.length, 1 << 20)); let e = head.indexOf('eexec'); if (e < 0) bad('This printer font has no letters in it.'); const open = head.slice(0, e); e += 5; while (b[e] === 32 || b[e] === 10 || b[e] === 13 || b[e] === 9) e++;
  let c = b.subarray(e); if (hexed(b, e)) { const o = new Uint8Array(c.length >> 1); let n = 0, hi = -1; for (const x of c) { const v = x > 47 && x < 58 ? x - 48 : x > 64 && x < 71 ? x - 55 : x > 96 && x < 103 ? x - 87 : -1; if (v < 0) { if (x > 32) break; continue; } if (hi < 0) hi = v; else { o[n++] = hi << 4 | v; hi = -1; } } c = o.subarray(0, n); }
  const priv = decrypt(c, 55665, 4), text = ascii(priv), skip = +(/\/lenIV\s+(-?\d+)/.exec(text)?.[1] ?? 4), subrs: Bytes[] = [], chars = new Map<string, Bytes>(), cs = text.indexOf('/CharStrings');
  // Each piece says its own length, so the lengths lead the way and the bytes between them are never searched.
  const sub = /dup\s+(\d+)\s+(\d+)\s+(?:RD|-\||\S+) /g; sub.lastIndex = Math.max(0, text.indexOf('/Subrs')); for (let m; (m = sub.exec(text)) && (cs < 0 || m.index < cs || text.indexOf('/Subrs') > cs);) { const n = +m[2], i = +m[1]; if (i > 65535 || sub.lastIndex + n > priv.length) break; subrs[i] = decrypt(priv.subarray(sub.lastIndex, sub.lastIndex + n), 4330, skip); sub.lastIndex += n; }
  const ch = /\/([^\s/{}[\]()<>]+)\s+(\d+)\s+(?:RD|-\||\S+) /g; ch.lastIndex = Math.max(0, cs < 0 ? 0 : cs + 12); for (let m; (m = ch.exec(text)) && chars.size < 65535;) { const n = +m[2]; if (ch.lastIndex + n > priv.length) break; if (/^(CharStrings|Subrs|Private)$/.test(m[1])) continue; chars.set(m[1], decrypt(priv.subarray(ch.lastIndex, ch.lastIndex + n), 4330, skip)); ch.lastIndex += n; }
  if (!chars.size) bad('The letters of this printer font cannot be read.');
  const own = new Map<string, number>(); if (!/\/Encoding\s+StandardEncoding/.test(open)) for (const m of open.matchAll(/dup\s+(\d+)\s*\/([^\s/]+)\s+put/g)) if (!own.has(m[2])) own.set(m[2], +m[1]);
  const mx = /\/FontMatrix\s*\[\s*([-\d.eE]+)/.exec(open), em = Math.round(1 / (parseFloat(mx?.[1] ?? '.001') || .001)), sub1 = (i: number) => subrs[i] ?? null, made = new Map<string, ReturnType<typeof type1>>(), draw = (n: string) => { let g = made.get(n); if (!g) { const q = chars.get(n); if (!q) return null; made.set(n, g = type1(q, sub1)); } return g; }, glyphs: Drawn[] = [];
  for (const n of chars.keys()) { if (n === '.notdef') continue; try { const g = draw(n)!; let d = dOf(g.d); if (g.acc) { const B = draw(std[g.acc.b]), A = draw(std[g.acc.a]); if (B) d = dOf(B.d) + ' ' + (A ? dOf(A.d, g.acc.x - A.sb, g.acc.y) : ''); } const at = own.get(n); glyphs.push({ d, w: g.w, code: byName(n) ?? (at !== undefined && at > 32 && at < 127 ? at : undefined) }); } catch { /* one damaged letter */ } }
  const say = (k: string) => clean((new RegExp(`/${k}\\s*\\(((?:[^()\\\\]|\\\\.)*)\\)`).exec(open)?.[1] ?? '').replace(/\\(\d{3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8))).replace(/\\(.)/g, '$1'));
  const title = say('FullName') || say('FamilyName') || /\/FontName\s*\/(\S+)/.exec(open)?.[1] || name.replace(/\.[^.]+$/, ''); return { view: shapes(title, glyphs, em), facts: { Glyphs: chars.size, Weight: say('Weight') || undefined, Version: say('version') || undefined, Copyright: rights(say('Notice')) } };
}
