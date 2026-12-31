import { Reader, Zip } from '../../core/bytes.ts';
import { source } from '../../core/far.ts';
import type { Bytes, Cell, Open } from '../../core/types.ts';

const maxEntry = 64 << 20;
const slice = (i: number) => `slice/${String(i).padStart(8, '0')}.png`;
const positive = (x: number) => Number.isFinite(x) && x > 0;
const invalid = () => new Error('This UVJ print is damaged or incomplete.');

// Check dimensions before handing a mask to the image decoder. Keep the original
// grayscale values, including partially exposed pixels along antialiased edges.
function mask(data: Bytes, w: number, h: number) {
  const r = new Reader(data, false);
  if (r.u32() !== 0x89504e47 || r.u32() !== 0x0d0a1a0a || r.u32() !== 13 || r.str(4) !== 'IHDR'
    || r.u32() !== w || r.u32() !== h || r.u8() !== 8 || r.u8() !== 0) throw invalid();
  if (r.u8() !== 0 || r.u8() !== 0 || r.u8() > 1) throw invalid();
  r.skip(4);
  let pixels = false;
  for (let chunks = 0; r.left >= 12 && chunks < 65536; chunks++) {
    const n = r.u32(), tag = r.str(4);
    if (n > r.left - 4 || tag === 'IHDR' || tag === 'acTL') throw invalid();
    if (tag === 'IDAT' && n) pixels = true;
    if (tag === 'IEND' && !n && pixels) return { w, h, blob: { type: 'image/png', data } };
    r.skip(n + 4);
  }
  throw invalid();
}

const open: Open = async (_, input) => {
  const file = source(input);
  // Limit the ZIP directory too, before a large file can request an arbitrary read.
  const zip = new Zip({ size: file.size, get(at, n) {
    if (!Number.isSafeInteger(at) || at < 0 || n < 0 || n > maxEntry || at + n > file.size) throw invalid();
    return file.get(at, n);
  } });
  function entry(path: string, limit: number) {
    const e = zip.entries.get(path);
    if (!e || e.encrypted || e.dir || !e.size || e.size > limit || !e.packed || e.packed > maxEntry
      || !(e.method === 8 || e.method === 0 && e.size === e.packed)) throw invalid();
    return e;
  }
  async function read(path: string, limit: number) {
    const e = entry(path, limit), bytes = await zip.read(path, e.size);
    if (bytes.length !== e.size) throw invalid();
    return bytes;
  }

  const config = JSON.parse(new TextDecoder().decode(await read('config.json', 16 << 20)));
  const { Size, Exposure, Bottom } = config?.Properties ?? {};
  const { X: w, Y: h, Layers: count, Millimeter: mm, LayerHeight } = Size ?? {};
  const layers = config?.Layers ?? [];
  if (![w, h, count].every(x => Number.isInteger(x) && x > 0) || w > 16384 || h > 16384 || w * h > 48e6
    || count > 50000 || !positive(mm?.X) || !positive(mm?.Y) || !positive(LayerHeight)
    || !Number.isInteger(Bottom?.Count) || Bottom.Count < 0 || Bottom.Count > count
    || !Array.isArray(layers) || layers.length && layers.length !== count) throw invalid();

  const rows: Cell[][] = [['Layer', ...(layers.length ? ['Z (mm)'] : []), 'Light on (s)', 'PWM']];
  const limit = Math.min(maxEntry, 2 * w * h + (1 << 20));
  for (let i = 0; i < count; i++) {
    entry(slice(i), limit);
    const layer = layers[i], defaults = i < Bottom.Count ? Bottom : Exposure;
    if (layers.length && (!Number.isFinite(layer?.Z) || layer.Z < 0 || i && layer.Z <= layers[i - 1].Z)) throw invalid();
    const on = layer?.Exposure?.LightOnTime ?? defaults?.LightOnTime;
    const pwm = layer?.Exposure?.LightPWM ?? defaults?.LightPWM ?? 255;
    if (!Number.isFinite(on) || on < 0 || !Number.isInteger(pwm) || pwm < 1 || pwm > 255) throw invalid();
    rows.push([i + 1, ...(layer ? [layer.Z] : []), on, pwm]);
  }

  // Each page is one exact exposure mask, in slice number order, regardless of
  // ZIP entry order or any preview images in the archive.
  async function page(i: number) {
    if (!Number.isInteger(i) || i < 0 || i >= count) throw invalid();
    return { w, h, image: mask(await read(slice(i), limit), w, h) };
  }
  const first = await page(0);
  return {
    view: { kind: 'pages', count, size: [w, h] }, page: i => i === 0 ? first : page(i),
    also: [{ name: 'Exposures', view: { kind: 'table', sheets: [{ name: 'Layers', header: true, rows }] } }],
    facts: { Layers: count, 'Bottom layers': Bottom.Count, 'Nominal layer height': `${LayerHeight} mm`,
      'Build area': `${mm.X} × ${mm.Y} mm`, 'Mask resolution': `${w} × ${h} px` },
  };
};
export default open;
