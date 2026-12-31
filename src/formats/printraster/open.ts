import type { Bytes, Open, Page } from '../../core/types.ts';

interface Sheet {
  start: number; width: number; height: number; bits: number;
  w: number; h: number;
}

// PWG 5102.4 §4.4. Both streams count repeated rows, then runs of whole
// pixels (packed octets for bilevel pages). Scan without expanding to index pages.
function rows(b: Bytes, sheet: Sheet, emit?: (row: Uint8Array, y: number) => void) {
  const { width, height, bits } = sheet;
  const unit = bits === 24 ? 3 : 1, stride = Math.ceil(width * bits / 8);
  const row = emit && new Uint8Array(stride);
  let p = sheet.start;
  for (let y = 0; y < height;) {
    const copies = b[p++] + 1;
    if (!copies || copies > height - y) throw new Error('Invalid raster row count');
    for (let x = 0; x < stride;) {
      const code = b[p++], literal = code > 128;
      const size = unit * (literal ? 257 - code : code + 1), stored = literal ? size : unit;
      if (code === 128 || p + stored > b.length || x + size > stride) throw new Error('Invalid raster run');
      if (row) {
        if (literal) row.set(b.subarray(p, p + size), x);
        else if (unit === 1) row.fill(b[p], x, x + size);
        else for (let i = 0; i < size; i++) row[x + i] = b[p + i % 3];
      }
      x += size;
      p += stored;
    }
    if (row && emit) for (let i = 0; i < copies; i++) emit(row, y + i);
    y += copies;
  }
  return p;
}

// Average blocks on high-resolution jobs to bound the page cache while
// preserving fine text and halftone coverage. Keep page geometry in points.
function render(b: Bytes, sheet: Sheet, step: number): Page {
  const { width, height, bits } = sheet;
  const w = Math.ceil(width / step), h = Math.ceil(height / step);
  const rgba = new Uint8ClampedArray(w * h * 4), sums = new Uint32Array(w * 3);
  let out = 0;
  rows(b, sheet, (row, y) => {
    const flush = (y + 1) % step === 0 || y + 1 === height;
    for (let x = 0, i = 0; x < width; x += step, i += 3) {
      const end = Math.min(width, x + step);
      for (let j = x; j < end; j++) {
        if (bits === 24) {
          sums[i] += row[j * 3];
          sums[i + 1] += row[j * 3 + 1];
          sums[i + 2] += row[j * 3 + 2];
        } else {
          const v = bits === 8 ? row[j] : (row[j >> 3] >> (7 - (j & 7)) & 1) * 255;
          sums[i] += v; sums[i + 1] += v; sums[i + 2] += v;
        }
      }
      if (flush) {
        const n = (end - x) * (y % step + 1);
        for (let c = 0; c < 3; c++) rgba[out++] = sums[i + c] / n;
        rgba[out++] = 255;
      }
    }
    if (flush) sums.fill(0);
  });
  return { w: sheet.w, h: sheet.h, image: { w, h, rgba } };
}

const open: Open = (id, { bytes: b }) => {
  const apple = id === 'urf', data = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const word = (p: number) => data.getUint32(p);
  const matches = (p: number, s: string) => String.fromCharCode(...b.subarray(p, p + s.length)) === s;
  if (!matches(0, apple ? 'UNIRAST\0' : 'RaS2')) throw new Error('Invalid raster signature');
  const sheets: Sheet[] = [];
  let p = apple ? 12 : 4, total = apple ? word(8) : 0;
  while (p < b.length) {
    const start = p + (apple ? 32 : 1796);
    if (start >= b.length || sheets.length >= 4096) throw new Error('Incomplete or oversized print job');
    const width = word(p + (apple ? 12 : 372)), height = word(p + (apple ? 16 : 376));
    const dx = word(p + (apple ? 20 : 276)), dy = apple ? dx : word(p + 280);
    const w = width * 72 / dx, h = height * 72 / dy;
    if (!width || !height || width > 32768 || height > 32768 || width * height > 64000000 ||
        !dx || !dy || dx > 9600 || dy > 9600 || w / h > 64 || h / w > 64) throw new Error('Invalid raster dimensions');
    const bits = apple ? b[p] : word(p + 388), space = apple ? b[p + 1] : word(p + 400);
    const rgb = space === (apple ? 1 : 19) && bits === 24;
    const gray = space === (apple ? 0 : 18) && (bits === 8 || (!apple && bits === 1));
    if (!rgb && !gray) throw new Error('Unsupported raster colour space or depth');
    if (!apple) {
      if (!matches(p, 'PwgRaster\0') || word(p + 384) !== (rgb ? 8 : bits) ||
          word(p + 392) !== Math.ceil(width * bits / 8) || word(p + 396) !== 0 ||
          word(p + 420) !== (rgb ? 3 : 1)) throw new Error('Invalid PWG raster layout');
      if (!sheets.length) total = word(p + 452);
    }
    const sheet = { start, width, height, bits, w, h };
    p = rows(b, sheet);
    sheets.push(sheet);
  }
  if (!sheets.length || (total && total !== sheets.length)) throw new Error('Incomplete print job');
  const budget = Math.min(16000000, 60000000 / Math.min(sheets.length, 24));
  const steps = sheets.map(s => Math.ceil(Math.sqrt(s.width * s.height / budget)));
  return {
    view: { kind: 'pages', count: sheets.length, size: [sheets[0].w, sheets[0].h] },
    page: i => render(b, sheets[i], steps[i]),
    facts: { Pages: sheets.length, Preview: steps.some(n => n > 1) ? 'Large pages reduced in resolution' : undefined },
  };
};
export default open;
