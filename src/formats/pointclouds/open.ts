import type { Open } from '../../core/types.ts';
const read: Open = async (id, input) => {
  const b = input.bytes;
  switch (id) {
    case 'las': case 'laz': case 'copc': return (await import('./las.ts')).las(b);
    case 'e57': return (await import('./e57.ts')).e57(b);
    case 'pcd': return (await import('./pcd.ts')).pcd(b);
    case 'pts': return (await import('./text.ts')).pts(b);
    case 'ptx': return (await import('./text.ts')).ptx(b);
    case 'xyz-points': return (await import('./text.ts')).xyz(b, input.ext === 'txt');
    case 'velodyne': return (await import('./survey.ts')).velodyne(b);
    case 'terrascan': return (await import('./survey.ts')).terrascan(b);
    case 'bpf': return (await import('./survey.ts')).bpf(b);
    case 'qfit': return (await import('./survey.ts')).qfit(b);
    case 'optech': return (await import('./survey.ts')).optech(b);
    case 'gsf': return (await import('./survey.ts')).gsf(b);
    case 'potree': return (await import('./tiles.ts')).potree1(input);
    case 'potree2': return (await import('./tiles.ts')).potree2(input);
    case 'ept': return (await import('./tiles.ts')).ept(input);
    case 'gaussian-ply': return (await import('./splat.ts')).trained(b);
    case 'gaussian-packed': return (await import('./splat.ts')).packedPly(b);
    case 'splat': return (await import('./splat.ts')).splat(b);
    case 'ksplat': return (await import('./splat.ts')).ksplat(b);
    case 'spz': return (await import('./splat.ts')).spz(b);
    case 'sog': return (await import('./splat.ts')).sog(input);
  }
  throw new Error('not a cloud');
};
// Plain sentences go through; what a parser mutters when it trips does not.
const open: Open = async (id, input) => { try { return await read(id, input); } catch (e) { const m = e instanceof Error ? e.message : ''; throw new Error(/^[A-Z].* .*[a-z]\.$/.test(m) && !m.includes('Exception') ? m : 'This file is damaged.'); } };
export default open;
