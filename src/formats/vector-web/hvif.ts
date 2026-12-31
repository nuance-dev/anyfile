// Haiku icons. A few hundred bytes: styles, paths and shapes that join them, on a 64 unit grid.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { attrs, ink, n, stop, wrap, type Drawing, type Rgba } from './draw.ts';

export function hvif(b: Bytes): Drawing {
  const r = new Reader(b, false), defs: string[] = [], fills: (((k: 'fill' | 'stroke') => string) | null)[] = [], paths: string[] = []; if (r.str(4) !== 'ncif') throw new Error('not a Haiku icon');
  const coord = () => { const v = r.u8(); return v & 128 ? ((v & 127) << 8 | r.u8()) / 102 - 128 : v - 32; };
  const f24 = () => { const v = r.u24(); return v ? (v >> 23 ? -1 : 1) * 2 ** ((v >> 17 & 63) - 32) * (1 + (v & 0x1ffff) / 0x20000) : 0; };
  const matrix = () => Array.from({ length: 6 }, f24), color = (alpha: boolean, gray: boolean): Rgba => { const a = r.u8(), g = gray ? a : r.u8(), c = gray ? a : r.u8(); return [a, g, c, alpha ? r.u8() : 255]; }, skip = () => { r.skip(r.u16(true)); };
  let odd = 0;
  for (let i = 0, c = r.u8(); i < c; i++) {
    const t = r.u8();
    if (t === 1 || t === 3 || t === 4 || t === 5) { const q = color(t === 1 || t === 4, t > 3); fills.push(k => ink(k, q)); }
    else if (t === 2) {
      const g = r.u8(), f = r.u8(), count = r.u8(), m = f & 2 ? matrix() : null, id = `g${i}`; let s = ''; for (let j = 0; j < count; j++) { const at = r.u8() / 255; s += stop(at, color(!(f & 4), !!(f & 16))); }
      const x = `id="${id}" gradientUnits="userSpaceOnUse"${m ? ` gradientTransform="matrix(${m.map(n).join(' ')})"` : ''}`; if (g > 1) odd++;
      defs.push(g === 0 ? `<linearGradient ${x} x1="-64" y1="0" x2="64" y2="0">${s}</linearGradient>` : `<radialGradient ${x} cx="0" cy="0" r="64">${s}</radialGradient>`); fills.push(k => `${k}="url(#${id})"`);
    } else { skip(); fills.push(null); }
  }
  for (let i = 0, c = r.u8(); i < c; i++) {
    const f = r.u8(), count = r.u8(), p: number[][] = [];   // each point: where it is, the handle before, the handle after
    if (f & 8) for (let j = 0; j < count; j++) { const x = coord(), y = coord(); p.push([x, y, x, y, x, y]); }
    else if (f & 4) {
      const cmd = r.bytes(count + 3 >> 2); let x = 0, y = 0;
      for (let j = 0; j < count; j++) { const k = cmd[j >> 2] >> (j & 3) * 2 & 3; if (k === 0) x = coord(); else if (k === 1) y = coord(); else { x = coord(); y = coord(); } p.push(k === 3 ? [x, y, coord(), coord(), coord(), coord()] : [x, y, x, y, x, y]); }
    } else for (let j = 0; j < count; j++) p.push([coord(), coord(), coord(), coord(), coord(), coord()]);
    let d = ''; const to = (a: number[], z: number[]) => a[0] === a[4] && a[1] === a[5] && z[0] === z[2] && z[1] === z[3] ? `L${n(z[0])} ${n(z[1])}` : `C${[a[4], a[5], z[2], z[3], z[0], z[1]].map(n).join(' ')}`;
    p.forEach((q, j) => { d += j ? to(p[j - 1], q) : `M${n(q[0])} ${n(q[1])}`; }); if (f & 2 && p.length > 1) d += `${to(p[p.length - 1], p[0])}Z`; paths.push(d);
  }
  let body = ''; const JOIN = ['miter', 'miter', 'round', 'bevel', 'round'], CAP = ['butt', 'square', 'round'];
  for (let i = 0, c = r.u8(); i < c; i++) {
    if (r.u8() !== 10) { skip(); continue; }
    const style = fills[r.u8()], d = Array.from({ length: r.u8() }, () => paths[r.u8()] ?? '').join(''), f = r.u8(); let m: number[] | null = null, small = false, grow = 0, join = 'miter', line = '';
    if (f & 2) m = matrix(); else if (f & 32) m = [1, 0, 0, 1, coord(), coord()]; if (f & 8) { r.u8(); small = r.u8() < 255; }
    if (f & 16) for (let j = 0, k = r.u8(); j < k; j++) {
      const t = r.u8();
      if (t === 20) { const a = Array.from({ length: 6 }, () => r.f32(true)); m = m ? [m[0] * a[0] + m[2] * a[1], m[1] * a[0] + m[3] * a[1], m[0] * a[2] + m[2] * a[3], m[1] * a[2] + m[3] * a[3], m[0] * a[4] + m[2] * a[5] + m[4], m[1] * a[4] + m[3] * a[5] + m[5]] : a; }
      else if (t === 21) { grow = r.u8() - 128; join = JOIN[r.u8()] ?? 'miter'; r.u8(); }
      else if (t === 22) { for (let q = 0; q < 9; q++) f24(); odd++; }
      else if (t === 23) { const w = r.u8() - 128, o = r.u8(), l = r.u8(); line = attrs({ 'stroke-width': Math.abs(w), 'stroke-linejoin': JOIN[o & 15], 'stroke-linecap': CAP[o >> 4], 'stroke-miterlimit': Math.max(1, l) }); }
      else skip();
    }
    if (!style || small || !d) continue;   // some shapes are only for tiny sizes
    const at = m ? ` transform="matrix(${m.map(n).join(' ')})"` : '';
    if (line) body += `<path d="${d}" fill="none" ${style('stroke')}${line}${at}/>`;
    else if (grow > 0) body += `<path d="${d}" ${style('fill')} ${style('stroke')} stroke-width="${grow}" stroke-linejoin="${join}"${at}/>`;
    else if (grow < 0) { defs.push(`<mask id="m${i}" maskUnits="userSpaceOnUse" x="-512" y="-512" width="1024" height="1024"><path d="${d}" fill="#fff" stroke="#000" stroke-width="${-grow}" stroke-linejoin="${join}"/></mask>`); body += `<path d="${d}" ${style('fill')} mask="url(#m${i})"${at}/>`; }
    else body += `<path d="${d}" ${style('fill')}${at}/>`;
  }
  if (!body) throw new Error('nothing drawn');
  return { svg: wrap(`<defs>${defs.join('')}</defs>${body}`, 0, 0, 64, 64), w: 64, h: 64, facts: { Weight: `${b.length} bytes`, Note: odd ? 'Some shading is simplified' : undefined } };
}
