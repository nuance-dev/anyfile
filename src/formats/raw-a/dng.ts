// Wraps bare sensor values in a minimal DNG, so cameras the decoder does not know get the same development.
export interface Sensor {
  w: number; h: number;
  /** One value per pixel under a colour filter; three per pixel when there is no filter. */
  data: Uint16Array;
  /** The filter's colours, row by row: "RGGB", "GBRG", or 36 letters for X-Trans. Leave out for three values per pixel. */
  cfa?: string;
  black?: number | number[]; white: number;
  /** Multipliers for red, green, blue. */
  wb?: ArrayLike<number>;
  /** XYZ (D65) to camera, nine numbers, as dcraw and Adobe list them (divide theirs by 10000). */
  matrix?: ArrayLike<number>;
  /** x, y, w, h of the good part. */
  crop?: [number, number, number, number];
  /** 1 to 8, as in EXIF. */
  orientation?: number;
  /** Stops to add. */
  exposure?: number;
}
type Tag = [id: number, type: 1 | 2 | 3 | 4 | 5 | 10, v: number[]];
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 10: 8 }, SRGB = [3.2406, -1.5372, -.4986, -.9689, 1.8758, .0415, .0557, -.204, 1.057];

export function dng(s: Sensor): Uint8Array {
  const n = s.cfa ? 1 : 3, px = s.w * s.h * n; if (!(s.w > 0 && s.h > 0) || s.data.length < px) throw new Error('not enough sensor data');
  const side = Math.sqrt(s.cfa?.length ?? 4), black = typeof s.black === 'number' ? [s.black] : s.black ?? [0], bs = Math.sqrt(black.length), wb = s.wb && s.wb[0] > 0 && s.wb[2] > 0 ? [s.wb[0], s.wb[1] || 1, s.wb[2]] : [1, 1, 1], q = (v: number, d = 10000) => [Math.round(v * d), d];
  const tags: Tag[] = [
    [254, 4, [0]], [256, 4, [s.w]], [257, 4, [s.h]], [258, 3, Array(n).fill(16)], [259, 3, [1]], [262, 3, [s.cfa ? 32803 : 34892]], [273, 4, [0]], [274, 3, [s.orientation ?? 1]], [277, 3, [n]], [278, 4, [s.h]], [279, 4, [px * 2]], [284, 3, [1]],
    ...(s.cfa ? [[33421, 3, [side, side]], [33422, 1, [...s.cfa].map(c => 'RGB'.indexOf(c))]] as Tag[] : []),
    [50706, 1, [1, 4, 0, 0]], [50707, 1, [1, 1, 0, 0]], [50708, 2, [...'Camera\0'].map(c => c.charCodeAt(0))],
    ...(s.cfa && Number.isInteger(bs) ? [[50713, 3, [bs, bs]], [50714, 5, black.flatMap(b => q(b, 100))]] as Tag[] : [[50714, 5, Array.from({ length: n }, (_, i) => q(black[i] ?? black[0], 100)).flat()]] as Tag[]),
    [50717, 4, Array(n).fill(s.white)],
    ...(s.crop ? [[50719, 4, s.crop.slice(0, 2)], [50720, 4, s.crop.slice(2)]] as Tag[] : []),
    [50721, 10, Array.from(s.matrix ?? SRGB).slice(0, 9).flatMap(v => q(v))], [50728, 5, wb.flatMap(v => q(wb[1] / v, 1e6))], [50730, 10, q(s.exposure ?? 0, 100)], [50778, 3, [21]],
  ];
  const dir = 8, body = dir + 2 + tags.length * 12 + 4; let extra = 0; for (const [, t, v] of tags) { const b = SIZE[t] * (t === 5 || t === 10 ? v.length / 2 : v.length); if (b > 4) extra += b + (b & 1); }
  const at = Math.ceil((body + extra) / 16) * 16, out = new Uint8Array(at + px * 2), d = new DataView(out.buffer); tags.find(t => t[0] === 273)![2][0] = at;
  out.set([0x49, 0x49, 42, 0, dir]); d.setUint16(dir, tags.length, true); let p = dir + 2, x = body;
  for (const [id, t, v] of tags) {
    const count = t === 5 || t === 10 ? v.length / 2 : v.length, b = SIZE[t] * count, to = b > 4 ? x : p + 8; d.setUint16(p, id, true); d.setUint16(p + 2, t, true); d.setUint32(p + 4, count, true); if (b > 4) { d.setUint32(p + 8, x, true); x += b + (b & 1); }
    v.forEach((c, i) => t <= 2 ? d.setUint8(to + i, c) : t === 3 ? d.setUint16(to + i * 2, c, true) : d.setInt32(to + i * 4, c, true)); p += 12;
  }
  new Uint16Array(out.buffer, at, px).set(s.data.subarray(0, px)); return out;
}
