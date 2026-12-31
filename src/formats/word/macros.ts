// The program text kept inside a macro document.
import { decode } from '../vector-legacy/letters.ts';
import { ole } from '../vector-legacy/ole.ts';

function unpack(b: Uint8Array): Uint8Array {
  if (b[0] !== 1) throw new Error('not packed text'); const out: number[] = []; let p = 1;
  while (p + 2 <= b.length && out.length < 4e7) {
    const h = b[p] | b[p + 1] << 8, end = Math.min(b.length, p + (h & 0xfff) + 3), from = out.length; p += 2; if (!(h & 0x8000)) { while (p < end) out.push(b[p++]); continue; }
    while (p < end) { const f = b[p++]; for (let i = 0; i < 8 && p < end; i++) { if (!(f >> i & 1)) { out.push(b[p++]); continue; } const t = b[p] | b[p + 1] << 8; p += 2; const at = out.length - from; let bits = 4; while (1 << bits < at) bits++; const n = (t & 0xffff >> bits) + 3, back = (t >> 16 - bits) + 1; if (back > out.length) throw new Error('bad macro text'); for (let k = 0; k < n; k++) out.push(out[out.length - back]); } }
  }
  return new Uint8Array(out);
}
export function macros(b: Uint8Array): string {
  const files = ole(b), d = files.get('dir'); if (!d) return ''; const dir = unpack(d()), v = new DataView(dir.buffer); let p = 0, stream = '', page = 1252; const out: string[] = [];
  while (p + 6 <= dir.length) {
    const id = v.getUint16(p, true); let n = v.getUint32(p + 2, true); p += 6; if (id === 9) n = 6; if (p + n > dir.length) break;
    if (id === 3) page = v.getUint16(p, true); if (id === 0x1a) stream = decode(dir.subarray(p, p + n), ({ 932: 128, 936: 134, 950: 136, 1250: 238, 1251: 204, 1253: 161, 1254: 162, 1255: 177, 1256: 178, 1257: 186 } as Record<number, number>)[page] ?? 0); if (id === 0x32) stream = new TextDecoder('utf-16le').decode(dir.subarray(p, p + n)) || stream;
    if (id === 0x31 && stream) { const s = files.get(stream); if (s) try { const t = decode(unpack(s().subarray(v.getUint32(p, true))), 0).replace(/\r\n?/g, '\n').replace(/^Attribute VB_.*\n/gm, '').trim(); if (t) out.push(`' ${stream}\n\n${t}`); } catch { /* one module less */ } }
    p += n;
  }
  return out.join('\n\n\n');
}
