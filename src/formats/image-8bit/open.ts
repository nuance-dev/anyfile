import metas from './meta.ts';
import type { Meta, Open } from '../../core/types.ts';
import type { Decode } from './pix.ts';
const open: Open = async (id, input) => {
  const meta = (metas as Meta[]).find(m => m.id === id); if (meta?.sniff && !meta.sniff(input.bytes.subarray(0, 65536), input.name)) throw new Error('not this kind');   // nearly any bytes would draw something, so be strict
  const [a, b, c, d, e, f, g, j] = await Promise.all([import('./c64.ts'), import('./commodore.ts'), import('./sinclair.ts'), import('./micros.ts'), import('./msx.ts'), import('./apple.ts'), import('./atari.ts'), import('./japan.ts')]);
  const all: Record<string, Decode> = { ...a.c64, ...b.commodore, ...c.sinclair, ...d.micros, ...e.msx, ...f.apple, ...g.atari, ...j.japan }, p = await all[id](input.bytes, input);
  return { view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba, pixelated: true }, facts: { Computer: meta?.name.match(/\(([^)]+)\)$/)?.[1], ...p.facts } };
};
export default open;
