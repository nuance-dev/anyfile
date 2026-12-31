import type { Open } from '../../core/types.ts';
import { finish, sheet } from './paint.ts';
import { readers } from './atari.ts';
import { amos, amosSprites, anim, chunky, deep, icon, ilbm, stAnim } from './iff.ts';
import { ice, isIce } from './unpack.ts';

const open: Open = async (id, { bytes, name, ext, sibling }) => {
  if (['ilbm', 'ham', 'ham8', 'ehb', 'sham', 'amiga-multipalette', 'ham-e', 'acbm', 'iff-rgb8', 'iff-rgbn', 'degas-block'].includes(id)) return finish(ilbm(bytes));
  if (id === 'iff-anim') return finish(anim(bytes)); if (id === 'dpaint-st-anim') return finish(stAnim(bytes)); if (id === 'iff-deep') return finish(deep(bytes)); if (id === 'iff-chunky') return finish(chunky(bytes));
  if (id === 'amiga-icon' || id === 'newicon' || id === 'glowicon') return finish(await icon(id, bytes));
  if (id === 'amos-picture' || id === 'amos-packed') return finish(amos(bytes)); if (id === 'amos-sprites' || id === 'amos-icons') { const p = amosSprites(bytes); return finish(sheet(p, { [id === 'amos-icons' ? 'Icons' : 'Sprites']: p.length })); }
  const read = readers[id]; if (!read) throw new Error('unknown type'); const b = isIce(bytes) && !id.startsWith('spectrum512-ext') ? ice(bytes) : bytes;
  return finish(await read(b, ext, e => sibling(name.replace(/[^.]*$/, e)).then(s => s ?? sibling(name.replace(/[^.]*$/, e.toUpperCase())))));
};
export default open;
