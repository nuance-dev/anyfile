import type { Bytes } from '../../core/types.ts';
import type { Sensor } from '../raw-a/engine.ts';
// Minolta RD-175, 1995: three small chips behind a prism. Lines of 768 bytes come in 18 groups of 82, two chips for green, one for red and blue together, zigzagging between the greens.
// Its eight bits were balanced and brightened in the camera, so they are brought back to linear light here.
const W = 1534, H = 986, HEAD = 513, LINE = 768, LINES = 1481;
export function rd175(b: Bytes): Sensor {
  if (b.length < HEAD + LINE * LINES) throw new Error('cut short');
  const data = new Uint16Array(W * H), linear = Uint16Array.from({ length: 511 }, (_, i) => { const v = i / 510; return Math.round((v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) * 65535); });
  for (let n = 0; n < LINES; n++) {
    if (n === 1477 || n === 1479) continue;
    let group = n / 82 | 0, y = n % 82 * 12 + (group < 12 ? group | 1 : (group - 12) * 2); if (n === 1476) y = 984; else if (n === 1478) { y = 985; group = 1; } else if (n === 1480) y = 985;
    const p = b.subarray(HEAD + n * LINE, HEAD + (n + 1) * LINE), to = y * W;
    if (group < 12 && group & 1) for (let x = 0; x < W; x++) data[(x & 1 ? to - W : to) + x] = linear[x === 1 ? p[1] * 2 : x === W - 1 ? p[765] * 2 : (x + 1) & 2 ? p[(x >> 1) - 1] + p[(x >> 1) + 1] : p[x >> 1] * 2];
    else for (let x = y & 1; x < W; x += 2) data[to + x] = linear[p[x >> 1] * 2];
  }
  return { w: W, h: H, data, cfa: 'GRBG', white: 65535, exposure: -.5 };
}
