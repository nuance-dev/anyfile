import type { Open } from '../../core/types.ts';
const open: Open = async (id, input) => {
  if (id === 'djvu' || id === 'iw44') return (await import('./djvu.ts')).djvu(input);
  if (id === 'max') return (await import('./max.ts')).max(input.bytes);
  const c = await import('./comic.ts'); return id === 'cbc' ? c.collection(input.bytes) : id === 'acbf' ? c.acbfFile(input.bytes) : c.comic(input.bytes);
};
export default open;
