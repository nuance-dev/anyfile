import type { Cell, Open, Opened } from '../../core/types.ts';
import { halves } from '../image-film/half.ts';
import { develop } from '../image-film/tone.ts';

// HDRE 3 (UPF-GTI): six cubemaps, each in WebGL order +X -X +Y -Y +Z -Z.
// Return the face and its horizontal and vertical coordinates in [-1, 1].
function project(x: number, y: number, z: number) {
  const a = Math.abs(x), b = Math.abs(y), c = Math.abs(z);
  if (a >= b && a >= c) return [x > 0 ? 0 : 1, -z / x, -y / a];
  if (b >= c) return [y > 0 ? 2 : 3, x / b, z / y];
  return [z > 0 ? 4 : 5, x / z, -y / c];
}

// Bilinear taps outside the face must come from its neighbours, particularly
// at the coarsest levels where a single texel can span a whole face.
function neighbour(face: number, u: number, v: number) {
  switch (face) {
    case 0: return project(1, -v, -u);
    case 1: return project(-1, -v, u);
    case 2: return project(u, 1, v);
    case 3: return project(u, -1, -v);
    case 4: return project(u, -v, 1);
    default: return project(-u, -v, -1);
  }
}

const open: Open = (_, { bytes }) => {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i: number) => data.getUint16(i, true), f32 = (i: number) => data.getFloat32(i, true);
  if (bytes.length < 256 || data.getUint32(0) !== 0x48445245) throw new Error('Missing HDRE header');
  if (f32(4) !== 3 || u16(20) !== 256 || u16(22) !== 1) throw new Error('Expected little-endian HDRE 3');
  const side = u16(8), channels = u16(16), bits = u16(18), type = u16(28);
  if (side < 32 || side > 256 || side !== u16(10) || (side & (side - 1))) throw new Error('Invalid HDRE face size');
  if (![3, 4].includes(channels) || !(type === 2 && bits === 16 || type === 3 && bits === 32))
    throw new Error('Expected HDRE RGB or RGBA floating-point data');

  const step = bits / 8, stride = channels * step;
  let end = 256;
  const levels = Array.from({ length: 6 }, (_, i) => {
    const n = side >> i, start = end;
    end += 6 * n * n * stride;
    return { n, start };
  });
  if (end !== bytes.length || !Number.isFinite(f32(12)) || end > f32(12)) throw new Error('Invalid HDRE payload length');
  const half = bits === 16 ? halves() : null;
  const read = (i: number) => half ? half[u16(i)] : f32(i);
  // Validate every component, including unused alpha and texels a projection can skip.
  for (let i = 256; i < end; i += step) if (!Number.isFinite(read(i))) throw new Error('Non-finite HDRE sample');

  const sh = u16(30), rows: Cell[][] = [['Coefficient', 'Red', 'Green', 'Blue']];
  if (sh > 1 || (sh && f32(32) !== 9)) throw new Error('Invalid HDRE harmonic count');
  if (sh) for (let i = 0; i < 9; i++) {
    const p = 36 + i * 12, rgb = [f32(p), f32(p + 4), f32(p + 8)];
    if (!rgb.every(Number.isFinite)) throw new Error('Invalid HDRE harmonic coefficient');
    rows.push([i, ...rgb]);
  }

  function tap(level: number, face: number, x: number, y: number) {
    const { n, start } = levels[level];
    if (x < 0 || x >= n || y < 0 || y >= n) {
      const [next, u, v] = neighbour(face, (2 * x + 1) / n - 1, (2 * y + 1) / n - 1);
      face = next;
      x = Math.min(n - 1, Math.floor((1 + u) * n / 2));
      y = Math.min(n - 1, Math.floor((1 + v) * n / 2));
    }
    // The v3 writer stores the original upside down relative to the filtered maps.
    if (!level) y = n - 1 - y;
    return start + ((face * n + y) * n + x) * stride;
  }

  function sample(line: Float32Array, p: number, level: number, x: number, y: number, z: number) {
    const [face, u, v] = project(x, y, z), n = levels[level].n;
    const s = (1 + u) * n / 2 - .5, t = (1 + v) * n / 2 - .5;
    const i = Math.floor(s), j = Math.floor(t), dx = s - i, dy = t - j;
    const a = tap(level, face, i, j), b = tap(level, face, i + 1, j);
    const c = tap(level, face, i, j + 1), d = tap(level, face, i + 1, j + 1);
    for (let k = 0; k < 3; k++) {
      const o = k * step;
      line[p + k] = (1 - dy) * ((1 - dx) * read(a + o) + dx * read(b + o))
                         + dy * ((1 - dx) * read(c + o) + dx * read(d + o));
    }
    line[p + 3] = 1;
  }

  // Develop both views together so every reflection uses the same exposure.
  const tile = Math.max(192, side * 2), w = 3 * tile, h = w / 2;
  const { rgba, stops } = develop(w, h + 2 * tile, (y, line) => {
    if (y < h) {
      const lat = Math.PI * (.5 - (y + .5) / h), r = Math.cos(lat), up = Math.sin(lat);
      for (let x = 0; x < w; x++) {
        const lon = 2 * Math.PI * ((x + .5) / w - .5);
        sample(line, x * 4, 0, r * Math.sin(lon), up, r * Math.cos(lon));
      }
    } else {
      line.fill(0);
      const row = Math.floor((y - h) / tile), ny = (.5 - ((y - h) % tile + .5) / tile) / .46;
      for (let x = 0; x < w; x++) {
        const nx = ((x % tile + .5) / tile - .5) / .46, square = 1 - nx * nx - ny * ny;
        if (square <= 0) continue;
        // Mirror a +Z eye direction about the surface normal.
        const nz = Math.sqrt(square), level = 3 * row + Math.floor(x / tile);
        sample(line, x * 4, level, 2 * nz * nx, 2 * nz * ny, 2 * square - 1);
        line[x * 4 + 3] = Math.min(1, square * tile * .23);
      }
    }
  }, { alpha: true, straight: true });

  const also: NonNullable<Opened['also']> = [
    { name: 'Reflections', view: { kind: 'image', w, h: 2 * tile, rgba: rgba.slice(w * h * 4) } },
  ];
  if (sh) also.push({ name: 'Harmonics', view: { kind: 'table', sheets: [{ name: 'Spherical harmonics', header: true, rows }] } });
  return {
    view: { kind: 'image', w, h, rgba: rgba.slice(0, w * h * 4) }, also,
    facts: {
      Format: 'HDRE 3', 'Face width by level': levels.map(l => l.n + ' px').join(' · '),
      Channels: bits + '-bit float ' + (channels === 3 ? 'RGB' : 'RGBA (alpha ignored for lighting)'),
      Panorama: 'Equirectangular · +Y up · +Z centre', Exposure: stops + ' EV',
      Reflections: 'Original and five filtered levels, left to right then top to bottom',
    },
  };
};
export default open;
