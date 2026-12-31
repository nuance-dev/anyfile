// The drawing CorelDRAW 4 leaves of itself inside other files: plain words, one command a line, thousandths of an inch, up is up.
import type { Bytes } from '../../core/types.ts';
import { data, image, n2, png } from '../publishing/draw.ts';

const ink = (v: number[]) => { const [c, m, y, k] = v.map(q => Math.min(255, Math.max(0, q || 0)) / 255); return '#' + [c, m, y].map(q => Math.round(255 * (1 - q) * (1 - k)).toString(16).padStart(2, '0')).join(''); };
/** The drawing as SVG that fills its box, or null when there is nothing in it. */
export async function corelMf(b: Bytes): Promise<{ svg: string; w: number; h: number } | null> {
  const text = new TextDecoder('latin1').decode(b), head = /^@CorelMF \d+ (-?\d+) (-?\d+) (-?\d+) (-?\d+)/.exec(text); if (!head) return null; const [x0, y0, x1, y1] = head.slice(1).map(Number), w = x1 - x0, h = y1 - y0; if (!(w > 0 && h > 0)) return null;
  const X = (v: number) => n2(v - x0), Y = (v: number) => n2(y1 - v), defs: string[] = []; let o = '', d = '', fill = 'none', pen = 'none', wide = 14;
  for (let at = 0, next = 0; at < text.length; at = next) {
    next = text.indexOf('\n', at) + 1 || text.length; const line = text.slice(at, Math.min(next, at + 4000)); if (line[0] !== '@') { if (line[0] === '}') break; continue; } const [k, ...rest] = line.slice(1).trim().split(/\s+/), v = rest.map(Number); if (k !== 'b24' && v.some(q => !Number.isFinite(q))) continue;
    switch (k) {
      case 'm': case 'L': case 'l': if (v.length > 1) d += `${k === 'm' || !d ? 'M' : 'L'}${X(v[0])} ${Y(v[1])}`; break; case 'C': case 'c': if (v.length > 5 && d) d += `C${X(v[0])} ${Y(v[1])} ${X(v[2])} ${Y(v[3])} ${X(v[4])} ${Y(v[5])}`; break; case 'cl': if (d) d += 'Z'; break;
      case 'p': if (d && (fill !== 'none' || pen !== 'none')) o += `<path d="${d}" fill="${fill}" fill-rule="evenodd"${pen === 'none' ? '' : ` stroke="${pen}" stroke-width="${n2(wide)}"`}/>`; d = ''; break;
      case 'xO': pen = 'none'; break; case 'uO': pen = ink(v); break; case 'wd': wide = Math.max(3, v[0] || 3); break; case 'xF': fill = 'none'; break; case 'uF': fill = ink(v); break;
      // Angle in tenths of a degree; after the count, each colour with its place in percent.
      case 'fF': { const n = v[7], c = Array.from({ length: n >= 2 && n < 100 ? n : 0 }, (_, i) => v.slice(8 + i * 5, 13 + i * 5)).filter(q => q.length === 5); if (c.length < 2) break; const id = `f${defs.length}`, t = v[0] / 10 * Math.PI / 180, dx = Math.cos(t) / 2, dy = -Math.sin(t) / 2; defs.push(`<linearGradient id="${id}" x1="${n2(.5 - dx)}" y1="${n2(.5 - dy)}" x2="${n2(.5 + dx)}" y2="${n2(.5 + dy)}">${c.map(q => `<stop offset="${n2(q[4] / 100)}" stop-color="${ink(q)}"/>`).join('')}</linearGradient>`); fill = `url(#${id})`; break; }
      // A bitmap in full colour, the shape that follows is only its frame.
      case 'b24': { const [l, t, r, u, pw, ph] = v, row = pw * 3 + 3 & ~3, from = at + (/^@b24 [-\d ]+\[ 0 -?\d+ /.exec(line)?.[0].length ?? 1e9); if (!(pw > 0 && ph > 0 && pw * ph < 2e7) || from + row * ph > b.length + row) break; const q = new Uint8Array(pw * ph * 4); for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { const p = from + y * row + x * 3, z = (y * pw + x) * 4; q[z] = b[p]; q[z + 1] = b[p + 1]; q[z + 2] = b[p + 2]; q[z + 3] = 255; } o += image({ href: data('image/png', await png(pw, ph, q)), w: pw, h: ph }, Math.min(l, r) - x0, y1 - Math.max(t, u), Math.abs(r - l), Math.abs(u - t)); fill = 'none'; const z = text.indexOf('}', from + row * ph); next = z < 0 || z > from + row * ph + 40 ? from + row * ph : text.indexOf('\n', z) + 1 || text.length; break; }
    }
  }
  return o ? { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n2(w)} ${n2(h)}" preserveAspectRatio="none">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${o}</svg>`, w: w * .072, h: h * .072 } : null;
}
