// IconVG, the first version of the format: a small machine with 64 colour and 64 number registers.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { ink, n, mixed, stop, wrap, type Drawing, type Rgba } from './draw.ts';

export function iconvg(b: Bytes): Drawing {
  const r = new Reader(b); if (r.u8() !== 0x89 || r.str(3) !== 'IVG') throw new Error('not this version of IconVG');
  const raw = (): [number, number] => { const a = b[r.pos]; if (!(a & 1)) return [r.u8() >> 1, 1]; if (!(a & 2)) return [r.u16() >> 2, 2]; return [r.u32() >>> 2, 4]; };
  const f = new DataView(new ArrayBuffer(4)), real = (v: number) => { f.setUint32(0, v * 4 >>> 0); return f.getFloat32(0); };
  const nat = () => raw()[0], num = () => { const [v, s] = raw(); return s === 4 ? real(v) : v; }, xy = () => { const [v, s] = raw(); return s === 1 ? v - 64 : s === 2 ? v / 64 - 128 : real(v); }, unit = () => { const [v, s] = raw(); return s === 1 ? v / 120 : s === 2 ? v / 15120 : real(v); };
  const black = (): Rgba => [0, 0, 0, 255], pal: Rgba[] = Array.from({ length: 64 }, black); let creg: Rgba[] = pal.map(c => [...c] as Rgba); const nreg = new Float64Array(64), LV = [0, 64, 128, 192, 255];
  const one = (v: number): Rgba => v < 125 ? [LV[Math.floor(v / 25)], LV[Math.floor(v / 5) % 5], LV[v % 5], 255] : v < 128 ? [[192, 192, 192, 192], [128, 128, 128, 128], [0, 0, 0, 0]][v - 125] as Rgba : v < 192 ? pal[v - 128] : creg[v - 192];
  const color = (k: number): Rgba => {
    if (k === 0) return one(r.u8()); if (k === 1) { const p = r.u8(), q = r.u8(); return [(p >> 4) * 17, (p & 15) * 17, (q >> 4) * 17, (q & 15) * 17]; } if (k === 2) return [r.u8(), r.u8(), r.u8(), 255]; if (k === 3) return [r.u8(), r.u8(), r.u8(), r.u8()];
    const t = r.u8(), p = one(r.u8()), q = one(r.u8()); return p.map((v, i) => Math.floor(((255 - t) * v + t * q[i] + 128) / 255)) as Rgba;
  };
  let box = [-32, -32, 32, 32];
  for (let c = nat(); c > 0; c--) { const len = nat(), end = r.pos + len, id = nat(); if (end > b.length) throw new Error('cut short'); if (id === 0) box = [xy(), xy(), xy(), xy()]; else if (id === 1) { const h = r.u8(); for (let i = 0; i <= (h & 63); i++) { const c = color(h >> 6); pal[i] = c[0] > c[3] || c[1] > c[3] || c[2] > c[3] ? black() : c; } } r.seek(end); }
  creg = pal.map(c => [...c] as Rgba); const [x0, y0, x1, y1] = box; if (!(x1 > x0 && y1 > y0)) throw new Error('no size');
  const plain = (c: Rgba): Rgba => c[3] ? [c[0] * 255 / c[3], c[1] * 255 / c[3], c[2] * 255 / c[3], c[3]] : [0, 0, 0, 0]; let defs = '', body = '', made = 0, cs = 0, ns = 0, lod0 = 0, lod1 = Infinity;
  const fill = (c: Rgba) => {
    if (c[3] || c[2] < 128) return ink('fill', plain(c));
    const stops = c[0] & 63, cb = c[1] & 63, nb = c[2] & 63, spread = c[1] >> 6, m = [6, 5, 4, 3, 2, 1].map(i => nreg[nb - i & 63]), id = `g${made++}`, round = c[2] & 64; let s = '';
    const list = Array.from({ length: stops }, (_, i) => [nreg[nb + i & 63], plain(creg[cb + i & 63])] as const); if (!list.length) return 'fill="none"';
    if (spread === 0) s += stop(0, [0, 0, 0, 0]) + stop(Math.max(0, list[0][0]), [...list[0][1].slice(0, 3), 0] as Rgba); s += mixed(list); if (spread === 0) s += stop(list[stops - 1][0], [...list[stops - 1][1].slice(0, 3), 0] as Rgba);
    // The file maps the drawing to the gradient; SVG wants the way back.
    const [a, bb, e, d, g, h] = m, D = a * g - bb * d; let inv: number[]; if (round || Math.abs(D) > 1e-12) { if (Math.abs(D) < 1e-12) return 'fill="none"'; inv = [g / D, -d / D, -bb / D, a / D, (bb * h - g * e) / D, (d * e - a * h) / D]; } else { const q = a * a + bb * bb; if (!q) return ink('fill', list[stops - 1][1]); inv = [a / q, bb / q, -bb / q, a / q, -e * a / q, -e * bb / q]; }
    const t = `id="${id}" gradientUnits="userSpaceOnUse" spreadMethod="${['pad', 'pad', 'reflect', 'repeat'][spread]}" gradientTransform="matrix(${inv.map(v => { n(v); return +v.toPrecision(8); }).join(' ')})"`;
    defs += round ? `<radialGradient ${t} cx="0" cy="0" r="1">${s}</radialGradient>` : `<linearGradient ${t} x1="0" y1="0" x2="1" y2="0">${s}</linearGradient>`; return `fill="url(#${id})"`;
  };
  while (!r.end) {
    const o = r.u8();
    if (o < 0x40) cs = o; else if (o < 0x80) ns = o & 63;
    else if (o < 0xa8) { const adj = o & 7, c = color(o - 0x80 >> 3); if (adj === 7) { creg[cs] = c; cs = cs + 1 & 63; } else creg[cs - adj & 63] = c; }
    else if (o < 0xc0) { const adj = o & 7, v = o < 0xb0 ? num() : o < 0xb8 ? xy() : unit(); if (adj === 7) { nreg[ns] = v; ns = ns + 1 & 63; } else nreg[ns - adj & 63] = v; }
    else if (o === 0xc7) { lod0 = num(); lod1 = num(); }
    else if (o < 0xc7) {
      const paint = fill(creg[cs - (o & 7) & 63]); let d = `M${n(xy())} ${n(xy())}`; const p = (c: string, k: number, times: number) => { while (times-- > 0) d += c + Array.from({ length: k }, () => n(xy())).join(' '); };
      for (;;) {
        const q = r.u8(), rel = (c: string) => q & 16 ? c.toLowerCase() : c;
        if (q < 0x40) p(q & 32 ? 'l' : 'L', 2, (q & 31) + 1); else if (q < 0x60) p(rel('T'), 2, (q & 15) + 1); else if (q < 0x80) p(rel('Q'), 4, (q & 15) + 1); else if (q < 0xa0) p(rel('S'), 4, (q & 15) + 1); else if (q < 0xc0) p(rel('C'), 6, (q & 15) + 1);
        else if (q < 0xe0) for (let i = 0; i <= (q & 15); i++) { const rx = xy(), ry = xy(), a = unit() * 360, k = nat(); d += `${rel('A')}${n(rx)} ${n(ry)} ${n(a)} ${k & 1} ${k >> 1 & 1} ${n(xy())} ${n(xy())}`; }
        else if (q === 0xe1) { d += 'Z'; break; } else if (q === 0xe2 || q === 0xe3) p(q === 0xe2 ? 'ZM' : 'Zm', 2, 1); else if (q >= 0xe6 && q <= 0xe9) p('HhVv'[q - 0xe6], 1, 1); else throw new Error('unknown step');
      }
      if (lod0 <= 512 && 512 < lod1) body += `<path d="${d}" ${paint}/>`;
    } else throw new Error('unknown step');
  }
  return { svg: wrap(`<defs>${defs}</defs>${body}`, x0, y0, x1 - x0, y1 - y0), w: x1 - x0, h: y1 - y0, facts: { Weight: `${b.length} bytes` } };
}
