import { Reader } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
import { move, mul, Path, Pen, turn, type M } from './pen.ts';

// A chart saved by Lotus 1-2-3 for its PrintGraph program: pens up and down on a sheet of 3200 by 2311, counted from the bottom left.
const INK = ['#000000', '#0b57a4', '#c62828', '#2e7d32', '#e08a00', '#6a3fa0', '#00838f', '#8d5524'];
// Which point of the words sits on the spot: middle, left, top, right, bottom, then the corners.
const ACROSS = ['middle', 'start', 'middle', 'end', 'middle', 'start', 'end', 'start', 'end'] as const, DOWN = [.5, .5, 1, .5, 0, 1, 1, 0, 0];

export async function lotuspic(b: Bytes): Promise<Page> {
  const r = new Reader(b, false); r.seek(13); const W = r.u16() || 3199, H = r.u16() || 2310, k = 640 / W, m: M = [k, 0, 0, -k, 0, H * k], pen = new Pen();
  let x = 0, y = 0, color = INK[0], font = 0, tall = 60, wide = 70, line: Path | null = null, px = 0, py = 0, drawn = 0;
  const stroke = () => { if (line) pen.draw(line, { stroke: color, w: 1, join: 'round', cap: 'round' }); line = null; };
  while (r.left > 0) {
    const op = r.u8();
    if (op === 0xa0) { stroke(); x = r.i16(); y = r.i16(); }
    else if (op === 0xa2) { if (r.left < 4) break; px = r.i16(); py = r.i16(); if (!line) line = new Path(m).to(x, y); line.line(x = px, y = py); drawn++; }
    else if (op === 0xa7) font = r.u8();
    else if (op === 0xac) { wide = r.i16(); tall = r.i16(); }
    else if (op === 0xa8) {
      stroke(); const how = r.u8(), from = r.pos; while (r.left && b[r.pos]) r.skip(1); const words = new TextDecoder('windows-1252').decode(b.subarray(from, r.pos)).trim(); if (r.left) r.skip(1); if (!words) continue;
      // The box of a letter is wider and taller than the letter.
      const a = how & 15, size = Math.max(5, Math.min(tall * .95, wide * 1.15) * k);
      pen.text(mul(mul(move(x * k, (H - y) * k), turn(-(how >> 4 & 3) * Math.PI / 2)), move(0, size * (.72 * (DOWN[a] ?? .5) + .1 * ((DOWN[a] ?? .5) * 2 - 1)))), words, { size, font: font ? 'Arial' : 'Times New Roman', fill: color, anchor: ACROSS[a] ?? 'middle' }); drawn++;
    } else if (op >= 0xb0 && op <= 0xbf) { stroke(); color = INK[(op & 15) % INK.length]; }
    else if (op === 0x30 || op === 0xd0) {
      stroke(); const n = r.u8() + 1, p: number[] = []; if (r.left < n * 4) break; for (let i = 0; i < n * 2; i++) p.push(r.i16());
      pen.draw(new Path(m).poly(p, true), op === 0xd0 ? { fill: color, stroke: '#000000', w: .8 } : { fill: color }); drawn++;
    } else if (op >= 0x60 && op <= 0x6f) break; else throw new Error('damaged');
  }
  stroke(); if (!drawn) throw new Error('nothing drawn'); return pen.page([-12, -12, W * k + 24, H * k + 24], undefined, 1, '', true);
}
