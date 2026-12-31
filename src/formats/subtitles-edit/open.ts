import type { Input, Open, Opened } from '../../core/types.ts';
const EDIT: Record<string, string> = { premiere: 'premiere', fcpxml: 'fcpxml', xmeml: 'xmeml', motion: 'motion', resolve: 'resolve', edl: 'edl', ale: 'ale', kdenlive: 'mlt', mlt: 'mlt', pitivi: 'pitivi', openshot: 'openshot', capcut: 'capcut', camtasia: 'camtasia', losslesscut: 'losslesscut' };
const open: Open = async (id, input: Input): Promise<Opened> => {
  const b = input.bytes; if (!b.length) throw new Error('This file is empty.');
  if (id === 'ass' || id === 'ssa') return (await import('./ass.ts')).ass(b, id);
  if (id === 'pgs') return (await import('./pictures.ts')).pgs(b); if (id === 'vobsub') return (await import('./pictures.ts')).vobsub(input);
  if (id === 'scc' || id === 'mcc' || id === 'ebu-stl') { const m = await import('./broadcast.ts'); return id === 'scc' ? m.scc(b) : id === 'mcc' ? m.mcc(b) : m.ebu(b); }
  if (id === 'after-effects' || id === 'aepx') return (await import('./aep.ts')).aftereffects(b);
  if (id === 'otio' || id === 'otioz') return (await import('./edit.ts')).otio(b, id);
  if (EDIT[id]) return ((await import('./edit.ts')) as unknown as Record<string, (b: Input['bytes']) => Opened | Promise<Opened>>)[EDIT[id]](b);
  return (await import('./text.ts')).textual(id, b);
};
export default open;
