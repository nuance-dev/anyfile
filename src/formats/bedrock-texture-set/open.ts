import type { Blobby, Bytes, Input, Open } from '../../core/types.ts';
import { concat, esc, Reader } from '../../core/bytes.ts';
import { crc32 } from '../archives/crc.ts';
import { png as encode } from '../notes-ink/png.ts';

type MapData = { w: number; h: number; rgba: Uint8Array; channels: number };
const mer = 'metalness_emissive_roughness', mers = mer + '_subsurface';

function dimensions(w: number, h: number) {
  if (!w || !h || w > 2048 || h > 2048 || w * h > 1024 * 1024) throw Error('Texture dimensions out of range');
}

// Feed small chunks to the inflater so even highly compressed data cannot
// enqueue the entire expansion before we check its size. Keep straight alpha:
// the fourth MERS component is data even when it is zero.
async function scanlines(w: number, h: number, channels: number, data: Bytes): Promise<MapData> {
  const stride = 1 + w * channels, raw = new Uint8Array(h * stride);
  let pos = 0, used = 0;
  const reader = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (pos >= data.length) return controller.close();
      controller.enqueue(new Uint8Array(data.subarray(pos, pos + 2048)));
      pos += 2048;
    }
  }).pipeThrough(new DecompressionStream('deflate')).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.length > raw.length - used) { await reader.cancel(); throw Error('Excess PNG data'); }
    raw.set(value, used);
    used += value.length;
  }
  if (used !== raw.length) throw Error('Short PNG data');
  const rgba = new Uint8Array(w * h * 4);
  for (let row = 0, out = 0; row < raw.length; row += stride) {
    const filter = raw[row];
    if (filter > 4) throw Error('Invalid PNG filter');
    for (let i = row + 1; i < row + stride; i++) {
      const left = i > row + channels ? raw[i - channels] : 0;
      const up = row ? raw[i - stride] : 0;
      const corner = row && i > row + channels ? raw[i - stride - channels] : 0;
      if (filter === 1) raw[i] += left;
      if (filter === 2) raw[i] += up;
      if (filter === 3) raw[i] += (left + up) >> 1;
      if (filter === 4) {
        const dl = Math.abs(up - corner), du = Math.abs(left - corner), dc = Math.abs(left + up - 2 * corner);
        raw[i] += dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      }
    }
    for (let p = row + 1; p < row + stride; p += channels) {
      rgba[out++] = raw[p];
      rgba[out++] = channels === 1 ? raw[p] : raw[p + 1];
      rgba[out++] = channels === 1 ? raw[p] : raw[p + 2];
      rgba[out++] = channels === 4 ? raw[p + 3] : 255;
    }
  }
  return { w, h, rgba, channels };
}

async function png(b: Bytes): Promise<MapData> {
  const r = new Reader(b, false);
  if (r.u32() !== 0x89504e47 || r.u32() !== 0x0d0a1a0a) throw Error('Expected PNG');
  const parts: Bytes[] = [];
  let w = 0, h = 0, channels = 0;
  for (let i = 0; i < 1024; i++) {
    const n = r.u32(), start = r.pos, tag = r.str(4), data = r.bytes(n);
    if (crc32(b.subarray(start, r.pos)) >>> 0 !== r.u32()) throw Error('Damaged PNG');
    if (!i) {
      if (tag !== 'IHDR' || n !== 13) throw Error('Missing PNG header');
      const head = new Reader(data, false);
      w = head.u32(); h = head.u32();
      dimensions(w, h);
      channels = ({ 0: 1, 2: 3, 6: 4 } as Record<number, number>)[data[9]];
      if (!channels || data[8] !== 8 || data[10] || data[11] || data[12]) throw Error('Unsupported PNG layout');
    } else if (tag === 'IDAT') parts.push(data);
    else if (tag === 'IEND' && !n && !r.left) return scanlines(w, h, channels, concat(parts));
    else if (tag === 'tRNS' || tag === 'acTL' || (tag !== 'PLTE' && /^[A-Z]/.test(tag))) throw Error('Unsupported PNG chunk');
  }
  throw Error('Too many PNG chunks');
}

function tga(b: Bytes): MapData {
  const r = new Reader(b), id = r.u8(), palette = r.u8(), kind = r.u8();
  r.skip(9);
  const w = r.u16(), h = r.u16(), channels = r.u8() / 8, flags = r.u8();
  dimensions(w, h);
  if (palette || flags & 192 || !(kind === 2 && (channels === 3 || channels === 4) || kind === 3 && channels === 1))
    throw Error('Expected uncompressed TGA');
  const data = r.skip(id).bytes(w * h * channels), rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * channels, q = ((flags & 32 ? y : h - y - 1) * w + (flags & 16 ? w - x - 1 : x)) * 4;
    rgba[q] = data[p + (channels === 1 ? 0 : 2)];
    rgba[q + 1] = data[p + (channels === 1 ? 0 : 1)];
    rgba[q + 2] = data[p];
    rgba[q + 3] = channels === 4 ? data[p + 3] : 255;
  }
  return { w, h, rgba, channels };
}

function uniform(value: unknown, n: number): MapData {
  let a = value;
  if (typeof a === 'string' && /^#(?:[a-f\d]{2}){1,4}$/i.test(a)) {
    const bytes = a.slice(1).match(/../g)!.map(s => parseInt(s, 16));
    if (bytes.length === 4) bytes.push(bytes.shift()!); // ARGB hex, RGBA array
    a = bytes;
  } else if (typeof a === 'number') a = [a];
  if (!Array.isArray(a) || a.length !== n || !a.every(v => Number.isInteger(v) && v >= 0 && v <= 255))
    throw Error('Invalid texture channels');
  return { w: 1, h: 1, channels: n, rgba: Uint8Array.of(a[0], a[1] ?? a[0], a[2] ?? a[0], a[3] ?? 255) };
}

async function layer(value: unknown, n: number, sibling: Input['sibling'], role = ''): Promise<MapData | null> {
  if (typeof value !== 'string' || value.startsWith('#')) {
    if (role === 'normal') throw Error('Expected a normal map');
    return uniform(value, n);
  }
  // Only a basename in the same pack folder. TGA takes precedence over PNG.
  if (!/^[a-z0-9_-]{1,128}$/i.test(value) || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(value)) throw Error('Unsafe texture name');
  for (const ext of ['tga', 'png']) {
    const b = await sibling(value + '.' + ext);
    if (!b) continue;
    if (b.length > 5 * 1024 * 1024) throw Error('Texture too large');
    const map = ext === 'png' ? await png(b) : tga(b);
    const rgb = role === 'color' || n === 3;
    if (rgb ? map.channels < 3 : map.channels !== n) throw Error('Unexpected texture channels');
    return map;
  }
  return null;
}

const linear = Array.from({ length: 256 }, (_, i) => i <= 10 ? i / 3294.6 : ((i / 255 + .055) / 1.055) ** 2.4);
const srgb = (v: number) => Math.round(255 * (v < .0031308 ? 12.92 * v : 1.055 * Math.min(1, v) ** (1 / 2.4) - .055));
const offset = (m: MapData, u: number, v: number) => 4 * (Math.floor(v * m.h) * m.w + Math.floor(u * m.w));

// Orthographic material study. A fixed studio light and GGX lobe make changes in
// roughness comparable across files. The flat swatches retain the exact source bytes.
function sphere(color: MapData, packed: MapData, hasSubsurface: boolean) {
  const size = 448, rgba = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + .5) / (size / 2) - 1, y = 1 - (j + .5) / (size / 2), d = 1 - x*x - y*y;
    if (d <= 0) continue;
    const z = Math.sqrt(d), u = .5 + Math.atan2(x, z) / Math.PI, v = Math.acos(y) / Math.PI;
    const c = offset(color, u, v), p = offset(packed, u, v), a = packed.rgba;
    const s = hasSubsurface ? a[p + 3] : 0, m = a[p] > s ? a[p] / 255 : 0, scatter = s >= a[p] ? s / 255 : 0;
    const e = a[p + 1] / 255, r = Math.max(.09, a[p + 2] / 255);
    const nl = Math.max(0, -.48*x + .64*y + .6*z), nh = Math.max(0, (-.48*x + .64*y + 1.6*z) / Math.sqrt(3.2));
    const k = (r + 1) ** 2 / 8, distribution = r**4 / (1 + nh*nh * (r**4 - 1)) ** 2;
    const spec = distribution * nl / (4 * (nl * (1-k) + k) * (z * (1-k) + k));
    const reflection = (.13 + .28 * (1 + 2*y*z)) * (1 - .45*r) + .65 * (1-z)**4;
    const diffuse = (1-m) * (.13 + .09*y + .93*nl + scatter * .6 * (1-z)**2) + e;
    const out = 4 * (j * size + i);
    for (let k = 0; k < 3; k++) {
      const base = linear[color.rgba[c+k]], f0 = .04 * (1-m) + m * base;
      rgba[out+k] = srgb(base * diffuse + f0 * (spec + reflection));
    }
    rgba[out+3] = color.rgba[c+3];
  }
  return { w: size, h: size, rgba };
}

const css = `
.doc { max-width: 700px; font: 15px/1.4 var(--sans); }
.study { display: flex; align-items: center; justify-content: center; gap: 7%; margin-bottom: 28px; }
.study img { width: 100%; display: block; margin: 0; }
.study .orb { width: 43%; filter: drop-shadow(0 12px 8px #0002); }
.study .tile { width: 37%; }
.tile img { aspect-ratio: 1; object-fit: contain; border-radius: 6px; outline: 1px solid #8886; outline-offset: -1px; image-rendering: pixelated;
  background: repeating-conic-gradient(#aaa3 0 25%, #8881 25% 50%) 0 / 16px 16px; }
.tile span { display: block; margin-top: 8px; font-weight: 600; }
.tile small { display: block; color: var(--soft); font: 13px/1.6 var(--mono,monospace); }
.layers { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit,minmax(min(100px,100%),1fr)); }
.layers img { width: 100%; display: block; margin: 0; }
@media (max-width: 400px) { .layers { gap: 10px; grid-template-columns: repeat(auto-fit,minmax(min(84px,100%),1fr)); font-size: 13px; } }
@media (prefers-color-scheme: dark) { .study .orb { filter: drop-shadow(0 12px 8px #0006); } }
.note { font-size: 13px; color: var(--soft); text-align: center; margin: 18px auto 0; }
`;

const open: Open = async (_, { bytes, sibling }) => {
  if (bytes.length > 65536) throw Error('Texture set too large');
  const root = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), set = root?.['minecraft:texture_set'];
  if (typeof root?.format_version !== 'string' || !/^1\.\d{1,3}\.\d{1,3}$/.test(root.format_version) ||
      !set || typeof set !== 'object' || !Object.hasOwn(set, 'color') ||
      mer in set && mers in set || 'normal' in set && 'heightmap' in set) throw Error('Invalid Bedrock texture set');
  const hasSubsurface = mers in set, key = hasSubsurface ? mers : mer;
  const color = await layer(set.color, 4, sibling, 'color');
  const packed = key in set ? await layer(set[key], hasSubsurface ? 4 : 3, sibling) : null;
  const detail = 'normal' in set ? 'normal' : 'heightmap' in set ? 'heightmap' : null;
  const relief = detail ? await layer(set[detail], detail === 'normal' ? 3 : 1, sibling, detail) : null;
  if (!color && !packed && !relief) {
    // Packs are often shared without their pictures beside this file, so list what it points to.
    const names: Record<string, string> = { color: 'Color', metalness_emissive_roughness: 'Metalness, emissive, roughness',
      metalness_emissive_roughness_subsurface: 'Metalness, emissive, roughness, subsurface', normal: 'Normal', heightmap: 'Height' };
    const rows = Object.entries(set).slice(0, 64).map(([k, v]) => [names[k] ?? k, typeof v === 'string' ? v : JSON.stringify(v)?.slice(0, 200) ?? '']);
    return { view: { kind: 'table', sheets: [{ name: 'Texture set', header: true, rows: [['Layer', 'Picture or value'], ...rows] }] },
      facts: { Version: root.format_version, Preview: 'Open it from its own folder to see the material' } };
  }
  const images: Record<string, Blobby> = {}, facts: Record<string, string> = { Version: root.format_version };
  const image = async (name: string, map: Pick<MapData, 'w' | 'h' | 'rgba'>) => {
    images[name] = { type: 'image/png', data: await encode(map.w, map.h, map.rgba) };
    return `<img src="img:${name}" alt="${name}">`;
  };
  const tile = async (name: string, map: MapData, value: string) => {
    facts[name] = value;
    return `<div class="tile">${await image(name, map)}<span>${name}</span><small>${esc(value)}</small></div>`;
  };
  const label = (map: MapData) => map.w * map.h > 1 ? `${map.w} × ${map.h}` : [...map.rgba.slice(0, map.channels)].join(', ');
  let ball = '', layers = '';
  if (packed) {
    if (color) ball = `<div class="orb">${await image('Material', sphere(color, packed, hasSubsurface))}</div>`;
    const titles = ['Metalness', 'Emissive', 'Roughness', 'Subsurface'];
    for (let k = 0; k < (hasSubsurface ? 4 : 3); k++) {
      const rgba = new Uint8Array(packed.rgba.length);
      let min = 255, max = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        const v = packed.rgba[i+k];
        rgba[i] = rgba[i+1] = rgba[i+2] = v; rgba[i+3] = 255;
        min = Math.min(min, v); max = Math.max(max, v);
      }
      layers += await tile(titles[k], { ...packed, rgba }, min === max ? String(min) : `${min}–${max}`);
    }
  }
  if (relief) {
    if (detail === 'normal') {
      relief.channels = 3;
      for (let i = 3; i < relief.rgba.length; i += 4) relief.rgba[i] = 255;
    }
    layers += await tile(detail === 'normal' ? 'Normal' : 'Height', relief, label(relief));
  }
  const notes = [];
  if (ball) notes.push('Studio lighting approximation');
  const missing = [!color && set.color, key in set && !packed && set[key], detail && !relief && set[detail]].filter(Boolean);
  if (missing.length) notes.push('Missing local PNG or TGA for ' + missing.join(', '));
  if (relief && ball) notes.push('Relief shown separately');
  if (notes.length) facts.Preview = notes.join(' · ');
  const study = color ? `<div class="study">${ball}${await tile('Color', color, label(color))}</div>` : '';
  const html = study + `<div class="layers">${layers}</div>` +
    (notes.length ? `<div class="note">${esc(facts.Preview)}</div>` : '');
  return { view: { kind: 'doc', html, css, images }, facts };
};
export default open;
