import { Reader } from '../../core/bytes.ts';
import type { Input, Open } from '../../core/types.ts';
import { pix, wall, type Shown } from '../game-dev/kit.ts';
import type { Shot } from '../pixel-art/raster.ts';

const arcade = ['000000', 'ffffff', 'ff2121', 'ff93c4', 'ff8135', 'fff609', '249ca3', '78dc52',
  '003fad', '87f2ff', '8e2ec4', 'a4839f', '5c406c', 'e5cdc4', '91463d', '000000'];

async function palette(input: Input): Promise<string[]> {
  try {
    const b = await input.sibling('pxt.json');
    if (b && b.length <= 1024 * 1024) {
      const p = JSON.parse(new TextDecoder().decode(b))?.palette;
      if (Array.isArray(p) && p.length === 16 && p.every(c => typeof c === 'string' && /^#?[\da-f]{6}$/i.test(c)))
        return p.map(c => c.slice(-6));
    }
  } catch { /* The project settings need not accompany the sprites. */ }
  return arcade;
}

function unpack(data: string, encoding: string, animated: boolean) {
  // Animation resources contain base64 of ASCII hex, unlike the raw image buffers.
  if (encoding === 'base64') {
    data = atob(data);
    if (!animated) return Uint8Array.from(data, c => c.charCodeAt(0));
  } else if (encoding !== 'hex' || animated) throw new Error('Unsupported encoding');
  if (data.length % 2 || /[^\da-f]/i.test(data)) throw new Error('Invalid hex');
  const b = new Uint8Array(data.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(data.slice(2 * i, 2 * i + 2), 16);
  return b;
}

function sprite(b: Uint8Array, animated: boolean, colours: number[][], budget: number) {
  const r = new Reader(b);
  let w: number, h: number, count = 1, ms = 0;
  if (animated) {
    ms = r.u16(); w = r.u16(); h = r.u16(); count = r.u16();
    if (!ms || !count || count > 1024) throw new Error('Invalid animation');
  } else {
    const magic = r.u8();
    if (magic === 0x87 && r.u8() === 4) { w = r.u16(); h = r.u16(); r.u16(); }
    else if (magic === 0xe4) { w = r.u8(); h = r.u8(); r.u8(); }
    else throw new Error('Invalid image header');
  }

  // F4 stores two pixels per byte, low nibble first. Each column starts on a
  // word boundary. The editor's animation frames instead pack consecutive rows.
  const stride = Math.ceil(h / 8) * 4, size = animated ? Math.ceil(w * h / 2) : stride * w;
  if (!w || !h || w * h * count > budget || r.left !== size * count) throw new Error('Invalid sprite size');
  const frames: Shot[] = [];
  for (let f = 0; f < count; f++) {
    const src = r.bytes(size), { rgba } = pix(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, n = animated ? i : x * stride * 2 + y;
      const c = src[n >> 1] >> ((n & 1) * 4) & 15;
      if (c) rgba.set(colours[c], i * 4);
    }
    frames.push({ rgba, ms });
  }
  return { kind: 'image' as const, w, h, pixelated: true, rgba: frames[0].rgba, frames: animated ? frames : undefined };
}

const open: Open = async (_, input) => {
  if (input.bytes.length > 8 * 1024 * 1024) throw new Error('Sprite library too large');
  const resources = JSON.parse(new TextDecoder().decode(input.bytes));
  if (!resources || typeof resources !== 'object' || Array.isArray(resources)) throw new Error('Not a sprite library');
  const base = resources['*'], pal = await palette(input);
  const colours = pal.map(s => [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16)).concat(255));
  const art: Shown[] = [], animations = [];
  let left = 16_000_000, skipped = 0, entries = 0;
  for (const key in resources) {
    if (key === '*') continue;
    if (++entries > 2048) throw new Error('Too many resources');
    const item = resources[key], type = item?.mimeType ?? base?.mimeType;
    const data = typeof item === 'string' ? item : item?.data, animated = type === 'application/mkcd-animation';
    if ((!animated && type !== 'image/x-mkcd-f4') || typeof data !== 'string') { skipped++; continue; }
    const name = (typeof item.displayName === 'string' && item.displayName || key).slice(0, 160);
    try {
      const b = unpack(data, item.dataEncoding ?? base?.dataEncoding ?? 'base64', animated);
      const view = sprite(b, animated, colours, left);
      left -= view.w * view.h * (view.frames?.length ?? 1);
      art.push({ name, p: view, scale: 8 });
      if (animated) animations.push({ name, view });
    } catch { skipped++; }
  }
  if (!art.length) throw new Error('No readable MakeCode Arcade sprites');
  const facts = { Sprites: art.length, Palette: pal === arcade ? 'Arcade default' : 'pxt.json', 'Resources omitted': skipped || undefined };
  if (art.length === 1) return { view: animations[0]?.view ?? { kind: 'image', ...art[0].p, pixelated: true }, facts };
  return wall(art, { facts, also: animations });
};

export default open;
