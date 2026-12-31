import type { Bytes } from '../../core/types.ts';
import { Path, type Pix } from './pen.ts';

/** A picture that came along, with its size. */
export function picture(d: Bytes): Pix | null {
  const v = new DataView(d.buffer, d.byteOffset, d.length), blob = (type: string, w: number, h: number) => ({ w, h, blob: { type, data: d } });
  try {
    if (d[0] === 0x89) return blob('image/png', v.getUint32(16), v.getUint32(20)); if (d[0] === 0x47) return blob('image/gif', v.getUint16(6, true), v.getUint16(8, true));
    if (d[0] === 0xff && d[1] === 0xd8) { let p = 2; while (p + 9 < d.length) { if (d[p] !== 0xff) { p++; continue; } const c = d[p + 1]; if (c >= 0xc0 && c <= 0xcf && c !== 0xc4 && c !== 0xc8 && c !== 0xcc) return blob('image/jpeg', v.getUint16(p + 7), v.getUint16(p + 5)); p += c === 0xff ? 1 : 2 + v.getUint16(p + 2); } }
    if (d[0] === 0x50 && (d[1] === 0x35 || d[1] === 0x36)) { let p = 2; const n: number[] = []; while (n.length < 3 && p < d.length) { if (d[p] === 35) while (p < d.length && d[p] !== 10) p++; else if (d[p] >= 48 && d[p] <= 57) { let q = 0; while (d[p] >= 48 && d[p] <= 57) q = q * 10 + d[p++] - 48; n.push(q); } else p++; } p++; const [w, h] = n, k = d[1] === 0x36 ? 3 : 1; if (!(w * h > 0) || p + w * h * k > d.length) return null; const o = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) o[i * 4 + c] = d[p + i * k + (k > 1 ? c : 0)]; o[i * 4 + 3] = 255; } return { w, h, rgba: o }; }
  } catch { /* cut short */ } return null;
}
/** The words of an SVG path, drawn. */
export function trace(p: Path, d: string) {
  const t = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []; let i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, lx = 0, ly = 0, was = '';
  const n = () => { const v = Number(t[i++]); if (v !== v) throw new RangeError('path'); return v; };
  try {
    while (i < t.length) {
      if (/[a-zA-Z]/.test(t[i])) c = t[i++]; else if (!c || /z/i.test(c)) { i++; continue; } const r = c >= 'a', C = c.toUpperCase(), X = r ? x : 0, Y = r ? y : 0; let ax = x, ay = y;
      if (C === 'M') { x = sx = X + n(); y = sy = Y + n(); p.to(x, y); c = r ? 'l' : 'L'; } else if (C === 'L') { x = X + n(); y = Y + n(); p.line(x, y); } else if (C === 'H') { x = X + n(); p.line(x, y); } else if (C === 'V') { y = Y + n(); p.line(x, y); }
      else if (C === 'C' || C === 'S') { let a = x, b = y; if (C === 'C') { a = X + n(); b = Y + n(); } else if (/[CS]/.test(was)) { a = 2 * x - lx; b = 2 * y - ly; } ax = X + n(); ay = Y + n(); x = X + n(); y = Y + n(); p.curve(a, b, ax, ay, x, y); }
      else if (C === 'Q' || C === 'T') { if (C === 'Q') { ax = X + n(); ay = Y + n(); } else if (/[QT]/.test(was)) { ax = 2 * x - lx; ay = 2 * y - ly; } x = X + n(); y = Y + n(); p.quad(ax, ay, x, y); }
      else if (C === 'A') { const rx = n(), ry = n(), f = n(), big = n(), sw = n(), x0 = x, y0 = y; x = X + n(); y = Y + n(); bow(p, x0, y0, Math.abs(rx), Math.abs(ry), f * Math.PI / 180, !!big, !!sw, x, y); ax = x; ay = y; }
      else if (C === 'Z') { p.close(); x = sx; y = sy; ax = x; ay = y; } else i++; lx = ax; ly = ay; was = C;
    }
  } catch (e) { if (!(e instanceof RangeError)) throw e; } return p;
}
/** An arc given by its two ends, as SVG does. */
export function bow(p: Path, x0: number, y0: number, rx: number, ry: number, f: number, big: boolean, sweep: boolean, x: number, y: number) {
  if (!rx || !ry || (x0 === x && y0 === y)) return p.line(x, y); const C = Math.cos(f), S = Math.sin(f), dx = (x0 - x) / 2, dy = (y0 - y) / 2, u = C * dx + S * dy, v = C * dy - S * dx, l = u * u / rx / rx + v * v / ry / ry; if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const k = (big === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u))), a = k * rx * v / ry, b = -k * ry * u / rx, t0 = Math.atan2((v - b) / ry, (u - a) / rx); let w = Math.atan2((-v - b) / ry, (-u - a) / rx) - t0; if (sweep && w < 0) w += 2 * Math.PI; if (!sweep && w > 0) w -= 2 * Math.PI;
  return p.arc(C * a - S * b + (x0 + x) / 2, S * a + C * b + (y0 + y) / 2, rx, ry, t0, w, f, 'none');
}
