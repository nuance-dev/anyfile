import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { mul, Path, Pen, type M, type Style } from './pen.ts';

// Harvard Graphics 3 for DOS: charts (.ch3), symbols (.sy3), templates (.tp3). Records of a number, a length and the contents.
// The last drawing is kept too, as a list of lines, shapes and words, so the chart is shown the way it was left.
/** The palette is a file of its own on the machine that made the chart. These stand in for it, on the dark slide the program starts with. */
export const INK = ['#000000', '#ffffff', '#5cc8d7', '#d56bc4', '#62c370', '#5b8def', '#e5604d', '#f4d35e', '#f29e4c', '#4169e1', '#e9c46a', '#9a7fd1', '#f2a7c3', '#a3a9b3', '#c8324a', '#2f7d4f',
  '#000000', '#ffffff', '#c9ced6', '#a3a9b3', '#ffffff', '#4da3e0', '#f2b84b', '#63bf7a', '#e46a5e', '#e8eaed', '#9b86d9', '#4fc1bd', '#f29e4c', '#d56bc4', '#8fb8de', '#c9ced6'];
const BACK = '#000000';
const color = (b: Bytes, at: number, pct = 100) => { const c = b[at] === 255 ? [b[at + 1], b[at + 2], b[at + 3]] : [1, 3, 5].map(i => parseInt(INK[b[at] & 31].slice(i, i + 2), 16)); return '#' + c.map(v => Math.round(v * Math.min(100, pct) / 100).toString(16).padStart(2, '0')).join(''); };

export async function harvard3(b: Bytes): Promise<Opened> {
  const pen = new Pen(), r = new Reader(b), K = 720 / 32766, flip: M = [K, 0, 0, -K, 0, 0]; let p = 12, title = '', symbol = false, next: M | null = null, drawn = 0, odd = 0, box = [-16383, -10922, 16383, 10922];
  const draw = (at: number, end: number, m: M) => {
    let line = '#ffffff', fill = '#ffffff', tone = 100, fillAt = -1, solid = true;
    while (at + 4 <= end) {
      const op = r.seek(at).u16(), n = r.u16(), q = at + 4; if (q + n > end) { odd++; return; } at = q + n;
      const pts = (k: number) => Array.from({ length: k * 2 }, () => r.i16()), paint = (o: Path, area: boolean) => { const s: Style = { rule: 'evenodd', join: 'round' }; if (area && solid) s.fill = fillAt < 0 ? fill : color(b, fillAt, tone); s.stroke = line; s.w = .7; pen.draw(o, s); drawn++; };
      try { switch (op) {
        case 0x1100: line = color(b, q); break; case 0x110b: fillAt = q; fill = color(b, q); break; case 0x112a: tone = r.seek(q).u16(); break;
        case 0x112d: solid = r.seek(q).u16() > 0; break; case 0x1120: case 0x112b: break;
        case 0x1020: case 0x1021: case 0x1030: case 0x1031: {
          r.seek(q); const [cx, cy, rx, ry] = pts(2), o = new Path(m); if (op < 0x1030) { paint(o.ellipse(cx, cy, rx, ry), op === 0x1021); break; }
          r.skip(2); const a = r.u16() / 1800 * Math.PI; let z = r.u16() / 1800 * Math.PI; if (z <= a) z += 2 * Math.PI; paint(o.to(cx, cy).arc(cx, cy, rx, ry, a, z - a, 0, 'line').close(), op === 0x1031); break;
        }
        case 0x1040: case 0x1041: { // the side of a thick slice
          r.seek(q); const [cx, cy, rx, ry] = pts(2), a = r.u16() / 1800 * Math.PI, z = r.u16() / 1800 * Math.PI, deep = r.i16(), o = new Path(m), N = 48, at2 = (i: number): [number, number] => { const t = a + (z - a) * i / N; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]; };
          o.to(...at2(0)); for (let i = 1; i <= N; i++) o.line(...at2(i)); for (let i = N; i >= 0; i--) { const [x, y] = at2(i); o.line(x, y - deep); } paint(o.close(), op === 0x1041); break;
        }
        case 0x1050: case 0x1051: case 0x1060: case 0x1061: case 0x1080: case 0x1081: case 0x1090: case 0x1091: {
          const all = r.seek(q).u16(), parts = r.u16(), long: number[] = []; for (let i = 0; i < parts; i++) long.push(r.u16()); if (all * 4 > q + n - r.pos) { odd++; break; }
          const o = new Path(m), shut = op === 0x1060 || op === 0x1061 || op >= 0x1090, curve = op >= 0x1080; for (const k of long) { const v = pts(k); if (k < 2) continue; if (!curve) { o.poly(v, shut); continue; } o.to(v[0], v[1]); for (let i = 2; i + 5 < v.length; i += 6) o.curve(v[i], v[i + 1], v[i + 2], v[i + 3], v[i + 4], v[i + 5]); if (shut) o.close(); } paint(o, shut && (op & 1) === 1 || op === 0x1051); break;
        }
        case 0x1070: case 0x1071: { r.seek(q + 4); const [x, y, x2, y2] = pts(2); paint(new Path(m).rect(Math.min(x, x2), Math.min(y, y2), Math.abs(x2 - x), Math.abs(y2 - y)), op === 0x1071); break; }
        case 0x10b0: {
          const from = r.seek(q).u16(), to = r.u16(), c = color(b, q + 34); r.seek(q + 54); const [x, y] = pts(1), count = r.seek(q + 80).u16(), heavy = q + n - 4 > q + to ? r.seek(q + n - 4).f32() : 58, words = b.subarray(q + from, q + Math.min(to, n));
          for (let i = 0; i < count; i++) {
            const l = q + 82 + i * 28; if (l + 28 > q + from) break; const start = r.seek(l + 4).u16(), len = b[l + 8], left = r.seek(l + 12).i16(), top = r.i16(), right = r.i16(); r.skip(2); const base = r.i16(); r.skip(4); const size = r.u16();
            const t = CP.decode(words.subarray(start, start + len)).replace(/[\0-\x1f]/g, '').trim(); if (!t || !size) continue;
            const w = mul(m, [1, 0, 0, -1, x + (left + right) / 2, y + top + base]); pen.text(w, t, { size, font: 'Arial', bold: heavy > 70, fill: c, anchor: 'middle' }); drawn++;
          } break;
        }
        case 0x1fff: return; default: odd++;
      } } catch (e) { if (e instanceof RangeError) odd++; else throw e; }
    }
  };
  while (p + 4 <= b.length) {
    const t = r.seek(p).u16(), n = r.u16(), q = p + 4; p = q + n; if (p > b.length) { odd++; break; }
    if (t === 0x190) title = CP.decode(b.subarray(q, q + n)).replace(/\0.*$/s, '').replace(/\s+/g, ' ').trim();
    else if (t === 0x200) symbol = true;
    else if (t === 0x204 && n >= 16) { const v = Array.from({ length: 8 }, () => r.i16()); if (v[2] > v[0] && v[3] > v[1]) box = v.slice(0, 4); }
    else if (t === 0x268 && n >= 24) { const v = Array.from({ length: 6 }, () => r.f32()); next = v.every(Number.isFinite) ? v as unknown as M : null; }
    else if (t === 0x264 && n > 16) { draw(q + 16, q + n, next ? mul(flip, next) : flip); next = null; }
  }
  if (!drawn) throw new Error('nothing drawn');
  const page: Page = await pen.page([box[0] * K, -box[3] * K, box[2] * K, -box[1] * K], title || undefined, 1, BACK, symbol);
  return { view: { kind: 'pages', pages: [page] }, facts: { Title: title || undefined, Colors: 'Close to the original: the palette is a separate file', 'Not drawn': odd ? `${odd} parts` : undefined } };
}
const CP = new TextDecoder('windows-1252');
