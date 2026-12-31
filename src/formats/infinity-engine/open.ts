import { Reader, inflate } from '../../core/bytes.ts';
import { source } from '../../core/far.ts';
import type { Bytes, Far, Open, Opened, View } from '../../core/types.ts';

// Classic V1 palettes store BGR plus an unused byte. TIS always keys index 0,
// BAM keys the first pure green entry (default 0), independently of the RLE key.
function palette(r: Reader, sprite: boolean) {
  const colors = new Uint8Array(1024);
  let clear = -1;
  for (let p = 0; p < colors.length; p += 4) {
    const b = r.u8(), g = r.u8(), red = r.u8(); r.skip(1);
    colors[p] = red; colors[p + 1] = g; colors[p + 2] = b; colors[p + 3] = 255;
    if (sprite && clear < 0 && !red && g === 255 && !b) clear = p;
  }
  colors[Math.max(0, clear) + 3] = 0;
  return new Uint32Array(colors.buffer);
}

// A TIS stores tiles in file order. The area layout lives in a separate WED.
function tiles(file: Far): Opened {
  const header = new Reader(file.get(0, 24));
  if (header.str(8) !== 'TIS V1  ') throw new Error('Not a V1 tileset');
  const count = header.u32(), stride = header.u32(), start = header.u32(), side = header.u32();
  if (stride === 12) throw new Error('This tileset needs external PVRZ images');
  if (stride !== 5120 || side !== 64 || start !== 24 || !count || count > 1e6 || start + count * stride > file.size) throw new Error('Invalid tileset');
  const cols = Math.ceil(Math.sqrt(Math.min(count, 1024))), w = cols * side;
  const sheet = (page: number) => {
    const first = page * 1024, n = Math.min(1024, count - first);
    if (!Number.isInteger(page) || page < 0 || n <= 0) throw new Error('Invalid tile sheet');
    const r = new Reader(file.get(start + first * stride, n * stride));
    const h = Math.ceil(n / cols) * side, pixels = new Uint32Array(w * h);
    for (let i = 0; i < n; i++) {
      const colors = palette(r, false), origin = (Math.floor(i / cols) * w + i % cols) * side;
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) pixels[origin + y * w + x] = colors[r.u8()];
    }
    return { w, h, rgba: new Uint8Array(pixels.buffer) };
  };
  const facts = { Tiles: count, Layout: '64 × 64 tiles in file order' };
  if (count <= 1024) return { view: { kind: 'image', ...sheet(0), pixelated: true }, facts };
  return { view: { kind: 'pages', count: Math.ceil(count / 1024), size: [w, w] }, facts,
    page: i => { const image = sheet(i); return { w, h: image.h, image }; } };
}

interface Frame { w: number; h: number; x: number; y: number; offset: number; raw: boolean }

function draw(r: Reader, f: Frame, colors: Uint32Array, key: number, w: number, h: number, cx: number, cy: number) {
  const pixels = new Uint32Array(w * h), size = f.w * f.h;
  r.seek(f.offset);
  for (let i = 0; i < size;) {
    const index = r.u8(), end = i + (!f.raw && index === key ? r.u8() + 1 : 1);
    if (end > size) throw new Error('Run exceeds sprite frame');
    for (; i < end; i++) pixels[(cy - f.y + Math.floor(i / f.w)) * w + cx - f.x + i % f.w] = colors[index];
  }
  return new Uint8Array(pixels.buffer);
}

async function sprite(bytes: Bytes): Promise<Opened> {
  let r = new Reader(bytes);
  if (r.str(8) === 'BAMCV1  ') {
    const size = r.u32();
    if (size < 24 || size > (64 << 20) || r.left > (65 << 20)) throw new Error('Invalid compressed sprite size');
    const unpacked = await inflate(r.bytes(r.left), 'deflate', size);
    if (unpacked.length !== size) throw new Error('Wrong sprite length');
    r = new Reader(unpacked);
  }
  if (r.seek(0).str(8) !== 'BAM V1  ') throw new Error('Not a V1 sprite');
  const count = r.u16(), cycles = r.u8(), key = r.u8(), table = r.u32(), pal = r.u32(), lookup = r.u32();
  const cycleTable = table + count * 12;
  if (!count || table < 24 || cycleTable + cycles * 4 > pal || pal + 1024 > lookup || lookup > r.b.length) throw new Error('Invalid sprite tables');
  let dataStart = r.b.length;
  const colors = palette(r.seek(pal), true), frames: Frame[] = [];
  r.seek(table);
  for (let i = 0; i < count; i++) {
    const w = r.u16(), h = r.u16(), x = r.i16(), y = r.i16(), data = r.u32(), offset = data & 0x7fffffff;
    if (!w || !h || offset < lookup || offset >= r.b.length || (data >= 0x80000000 && offset + w * h > r.b.length)) throw new Error('Invalid sprite frame');
    dataStart = Math.min(dataStart, offset);
    frames.push({ w, h, x, y, offset, raw: data >= 0x80000000 });
  }

  // Each cycle can repeat or share frames. Bound the expanded sequences and
  // their aligned canvases, including padding caused by signed centre offsets.
  const views: { name: string; view: View }[] = [];
  let steps = 0, pixels = 0;
  for (let i = 0; i < cycles; i++) {
    r.seek(cycleTable + i * 4);
    const n = r.u16(), first = r.u16();
    if (!n) continue;
    if ((steps += n) > 65536 || lookup + (first + n) * 2 > dataStart) throw new Error('Invalid sprite sequence');
    const sequence: Frame[] = [];
    let cx = -Infinity, cy = -Infinity, right = -Infinity, bottom = -Infinity;
    r.seek(lookup + first * 2);
    for (let j = 0; j < n; j++) {
      const f = frames[r.u16()];
      if (!f) throw new Error('Missing sprite frame');
      sequence.push(f);
      cx = Math.max(cx, f.x); cy = Math.max(cy, f.y);
      right = Math.max(right, f.w - f.x); bottom = Math.max(bottom, f.h - f.y);
    }
    const w = cx + right, h = cy + bottom;
    if (w > 8192 || h > 8192 || (pixels += n * w * h) > 32e6) throw new Error('Sprite too large');
    const cache = new Map<Frame, Uint8Array>();
    const animation = sequence.map(f => {
      if (!cache.has(f)) cache.set(f, draw(r, f, colors, key, w, h, cx, cy));
      return { rgba: cache.get(f)!, ms: 100 };
    });
    const content = n === 1 ? { rgba: animation[0].rgba } : { frames: animation };
    views.push({ name: 'Cycle ' + (i + 1), view: { kind: 'image', w, h, ...content, pixelated: true } });
  }
  if (!views.length) throw new Error('No sprite cycles to show');
  return { view: views[0].view, also: views.slice(1), facts: { Frames: count, Cycles: cycles,
    Preview: views[0].name + ' · classic palette' + (steps > views.length ? ' · 10 fps (timing is external)' : '') } };
}

const open: Open = (id, input) => id === 'ie-tis' ? tiles(source(input)) : sprite(input.bytes);
export default open;
