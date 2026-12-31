import { decodeText } from '../../core/bytes.ts';
import type { Open, Opened } from '../../core/types.ts';
import { conventions } from './cf.ts';
import type { Tree } from './model.ts';

const open: Open = async (id, input) => {
  const b = input.bytes, { show } = await import('./show.ts'), out = async (t: Tree): Promise<Opened> => show(conventions(t)),
    // Model grids are written from the south up. Without coordinates to say so, every climate viewer still puts the first row at the bottom.
    south = (t: Tree) => { const has = new Set(t.arrays.map(a => a.path)); for (const a of t.arrays) { const y = a.dims?.[a.shape.length - 2]; if (y && a.shape.length > 1 && !has.has(y) && /^(y|j|nj|nlat|lat|south_north|eta|yc|rows?)$/i.test(y)) a.up = true; } return t; }, hdf = async () => { const { Hdf5 } = await import('./hdf5.ts'); return new Hdf5(b).open(); };
  switch (id) {
    case 'npy': return out({ arrays: [(await import('./npy.ts')).npy(b, '')] });
    case 'npz': return out(await (await import('./npy.ts')).npz(b));
    case 'netcdf': return out(south((await import('./netcdf.ts')).netcdf(b)));
    case 'matlab': { const m = await import('./mat.ts'); return out(m.vars(await m.mat5(b))); }
    case 'matlab-4': { const m = await import('./mat.ts'); return out(m.vars(m.mat4(b))); }
    case 'matlab-73': { const m = await import('./mat.ts'); return out(m.vars(m.mat73(await hdf()))); }
    case 'matlab-figure': { const m = await import('./mat.ts'); return (await import('./fig.ts')).figure(await m.mat5(b)); }
    case 'octave': { const m = await import('./mat.ts'); return out(m.vars(m.octave(decodeText(b)))); }
    case 'idl-save': return out(await (await import('./idl.ts')).idl(b));
    case 'igor-wave': return out({ arrays: [(await import('./igor.ts')).wave(b)] });
    case 'igor-experiment': return out((await import('./igor.ts')).experiment(b));
    case 'igor-text': return out((await import('./igor.ts')).itx(decodeText(b)));
    case 'tdms': { const l = await import('./labview.ts'), t = l.tdms(b); return l.lanes(t.tree, t.waves, out); }
    case 'labview-text': { const l = await import('./labview.ts'), t = l.lvm(decodeText(b)); return l.lanes(t.tree, t.waves, out); }
    case 'cern-root': return out(await (await import('./root.ts')).root(b));
    case 'nasa-cdf': return out(await (await import('./cdf.ts')).cdf(b));
    case 'hdf4': return out(await (await import('./hdf4.ts')).hdf4(b));
    case 'zarr': { const z = await import('./zarr.ts'); return out(b[0] === 80 ? await z.zipped(b) : await z.beside(input.name.split(/[\\/]/).pop()!, b, n => input.sibling(n))); }
    case 'n5': return out(await (await import('./zarr.ts')).zipped(b));
    case 'grads': return out(await (await import('./grads.ts')).grads(input));
    case 'asdf': return out(await (await import('./asdf.ts')).asdf(b));
    default: return out((await import('./hdf5.ts')).tree(await hdf()));
  }
};
export default open;
