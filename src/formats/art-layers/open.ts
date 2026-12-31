import { decodeText, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
const open: Open = async (id, { bytes: b, name, sibling }) => {
  switch (id) {
    case 'xcf': return (await import('./xcf.ts')).xcf(b);
    case 'pdn': return (await import('./pdn.ts')).pdn(b);
    case 'acorn': return (await import('./acorn.ts')).acorn(b);
    case 'mypaint-brush': return (await import('./mypaint.ts')).myb(decodeText(b), name.replace(/\.myb$/i, '').replace(/_/g, ' '), await sibling(name.replace(/\.myb$/i, '') + '_prev.png').catch(() => null));
    case 'drawpile': return (await import('./drawpile.ts')).drawpile(b);
    case 'gimp-brush': case 'gimp-pipe': case 'gimp-pattern': case 'gimp-round-brush': { const g = await import('./gimp.ts'); return id === 'gimp-brush' ? g.gbr(b) : id === 'gimp-pipe' ? g.gih(b) : id === 'gimp-pattern' ? g.pat(b) : g.vbr(decodeText(b)); }
  }
  const z = await import('./zipped.ts');
  switch (id) {
    case 'kra': case 'krz': return z.kra(b);
    case 'krita-bundle': return z.bundle(b);
    case 'krita-texture': return z.carried(b, 'script.se');
    case 'krita-gamut-mask': return z.carried(b, 'gamutmask.svg');
    case 'openraster': return z.ora(b);
    case 'pixelmator-pro': return z.pxd(b);
    case 'kpp': { const t = (await import('./png.ts')).pngText(b).preset, p = t ? Xml.parse(t).find('Preset') : undefined; return { view: z.picture(b), facts: { Name: p?.attr.name?.replace(/_/g, ' '), Engine: ENGINE[p?.attr.paintopid ?? ''] ?? p?.attr.paintopid } }; }
  }
  throw new Error(id);
};
const ENGINE: Record<string, string> = { paintbrush: 'Pixel', colorsmudge: 'Colour smudge', sketchbrush: 'Sketch', hairybrush: 'Bristle', spraybrush: 'Spray', mypaintbrush: 'MyPaint', deformbrush: 'Deform', duplicate: 'Clone', filter: 'Filter', hatchingbrush: 'Hatching', gridbrush: 'Grid', curvebrush: 'Curve', dynabrush: 'Dyna', particlebrush: 'Particle', roundmarker: 'Quick brush', tangentnormal: 'Tangent normal', eraser: 'Eraser', chalkbrush: 'Chalk' };
export default open;
