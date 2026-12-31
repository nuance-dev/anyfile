import type { Open } from '../../core/types.ts';
const open: Open = async (id, input) => {
  const b = input.bytes;
  switch (id) {
    case 'dds': case 'edds': return (await import('./gpu.ts')).dds(b, id);
    case 'ktx': case 'ktx2': case 'pvr': case 'vtf': case 'astc': case 'pkm': case 'crn': case 'basis': return (await import('./gpu.ts'))[id](b);
    case 'stex': case 'ctex': return (await import('./gpu.ts')).godot(b, id);
    case 'tpl': case 'bti': case 'gvr': case 'ctpk': case 't3x': case 'bntx': case 'xtx': case 'xpr': return (await import('./nin.ts'))[id](b);
    case 'bclim': return (await import('./nin.ts')).clim(b); case 'tex0': case 'pvrt': return (await import('./nin.ts'))[id](b, input);
    case 'tim': case 'tim2': case 'gim': case 'gxt': case 'gnf': return (await import('./sony.ts'))[id](b);
    case 'blp1': case 'blp2': return (await import('./game.ts')).blp(b, id); case 'ozj': case 'ozt': return (await import('./game.ts')).mu(b, id);
    case 'xnb': case 'wal': case 'mip': case 'lmp': case 'spr': case 'm8': case 'm32': case 'paa': case 'txd': case 'ctxr': case 'ftex': return (await import('./game.ts'))[id](b);
  }
  throw new Error(`no reader for ${id}`);
};
export default open;
