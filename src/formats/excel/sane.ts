// Damage that sends the spreadsheet library round in circles, taken out before it reads the file.
import type { Bytes } from '../../core/types.ts';

type Box = { FileIndex: { name: string; content: unknown }[] };
interface Cfb { read(b: Bytes, o: { type: 'array' }): Box; write(c: Box, o: { type: 'array' }): ArrayLike<number> }
const END = 0xfffffffe, FREE = 0xfffffffa, HARMLESS = 0x5c;

/** Chains of sectors that lead back into themselves are cut where they close. */
export function uncoil(b: Bytes): Bytes {
  if (b.length < 1536) return b; const ss = b[30] === 12 ? 4096 : 512; if (b.length % ss) { const whole = new Uint8Array(Math.ceil(b.length / ss) * ss).fill(255); whole.set(b); b = whole; }
  let out = b; const v = new DataView(b.buffer, b.byteOffset, b.length), per = ss / 4, n = Math.ceil(b.length / ss) - 1, tables: number[] = [];
  for (let i = 0; i < 109; i++) { const s = v.getUint32(76 + i * 4, true); if (s < n) tables.push(s); else break; }
  let more = v.getUint32(68, true); for (let k = 0; more < n && k < n; k++) { const at = (more + 1) * ss; if (at + ss > b.length) break; for (let i = 0; i < per - 1; i++) { const s = v.getUint32(at + i * 4, true); if (s < n) tables.push(s); } more = v.getUint32(at + ss - 4, true); }
  const place = (s: number) => { const t = tables[Math.floor(s / per)]; return t === undefined ? -1 : (t + 1) * ss + s % per * 4; }, all = tables.length * per, seen = new Uint32Array(all);
  for (let s = 0; s < all; s++) for (let at = s; at < all && !seen[at];) { seen[at] = s + 1; const p = place(at); if (p < 0 || p + 4 > b.length) break; const next = v.getUint32(p, true); if (next >= FREE) break; if (next < all && seen[next] === s + 1) { if (out === b) out = b.slice(); new DataView(out.buffer).setUint32(p, END, true); break; } at = next; }
  return out;
}
/** Records too short for the formula they announce are renamed to one nobody reads. */
function short(b: Uint8Array): boolean {
  let p = 0, hit = false, old = false; while (p + 4 <= b.length) { const id = b[p] | b[p + 1] << 8, n = b[p + 2] | b[p + 3] << 8, k = id & 0xff; if ((id === 0x209 || id === 0x409)) old = true; if (k === 6 && id < 0x500 && n < (old ? 18 : 22) || id === 0x4bc && n < 10 || id === 0x221 && n < 14 || (id === 0x18 || id === 0x218) && n < 15) { b[p] = HARMLESS; b[p + 1] = 0; hit = true; } p += 4 + n; } return hit;
}
export function sane(b: Bytes, cfb: Cfb): Bytes {
  if (b[0] === 9 && b[1] < 9) { const c = b.slice(); return short(c) ? c : b; }
  if (b[0] === 0xd0 && b[1] === 0xcf) {
    const c = uncoil(b), box = cfb.read(c, { type: 'array' }); let hit = false;
    for (const f of box.FileIndex) if (/^(Workbook|Book)$/i.test(f.name) && f.content) { const x = Uint8Array.from(f.content as ArrayLike<number>); if (short(x)) { f.content = x; hit = true; } } else if (/SummaryInformation$/.test(f.name) && f.content) { const x = Uint8Array.from(f.content as ArrayLike<number>), v = new DataView(x.buffer), n = (at: number) => at + 4 <= x.length ? v.getUint32(at, true) : 0; if (n(24) > 2 || [44, 64].slice(0, n(24)).some(at => n(n(at) + 4) > x.length / 8)) { f.content = new Uint8Array(); hit = true; } } return hit ? Uint8Array.from(cfb.write(box, { type: 'array' })) : c;
  }
  if (b[0] === 0x3c || b[0] === 0xef || b[0] === 0xff) {   // a merge as big as the sheet is filled in cell by cell
    const wide = b[0] === 0xff, s = new TextDecoder(wide ? 'utf-16le' : 'latin1').decode(b); let hit = false; const t = s.replace(/<(?:\w+:)?Cell\b[^>]*Merge(?:Across|Down)[^>]*>/g, m => { const g = (k: string) => Math.abs(+(new RegExp(`${k}="([^"]*)"`).exec(m)?.[1] ?? 0)); if ((g('MergeAcross') + 1) * (g('MergeDown') + 1) < 2e6) return m; hit = true; return m.replace(/\s(?:\w+:)?Merge(Across|Down)="[^"]*"/g, ''); });
    if (!hit) return b; return wide ? new Uint8Array(Uint16Array.from({ length: t.length }, (_, i) => t.charCodeAt(i)).buffer) : Uint8Array.from({ length: t.length }, (_, i) => t.charCodeAt(i));
  }
  return b;
}
