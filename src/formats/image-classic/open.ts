import type { Bitmap, Bytes, Input, Open, Opened, View } from '../../core/types.ts';
import { ani, icns, ico, oldIcon, xcursor } from './ico.ts';
import { bmp, dib } from './bmp.ts';
import { gif } from './gif.ts';
import { miff, mrf, mtv, pam, pfm, pnm, xvthumb } from './pnm.ts';
import { andrew, face, fbm, mgr, puzzle, sunicon, sunraster, viff, vips, xbm, xpm, xwd, ybm } from './x11.ts';
import { aai, avs, cisrle, cut, dcx, epa, halopal, hrz, lbm, lss16, msp, otb, pcx, pfsart, qrt, rix, sgi, tga, wbmp } from './raster.ts';
import { cals, group3, group4, intergraph, sff } from './fax.ts';
import { disklabel, epoc, grob, hpicon, kiss, kisspal, nokia, palm, palmview, psion, rgf } from './pocket.ts';
import { clp, shg } from './windows.ts';
import { bad, swatches, type Pic } from './pix.ts';

type Read = (b: Bytes, i: Input) => Pic | { text: string } | Promise<Pic>;
const near = async (i: Input, ext: string) => { const base = i.name.replace(/\.[^.]*$/, ''); return await i.sibling(`${base}.${ext}`) ?? await i.sibling(`${base}.${ext.toUpperCase()}`); };
const READ: Record<string, Read> = {
  bmp, gif, ico, cur: ico, ani, icns, xcursor, 'win1-icon': oldIcon, dib: b => dib(b, 0), clp, shg,
  pbm: pnm, pgm: pnm, ppm: pnm, pam, pfm, phm: pfm, mtv, mrf, miff, 'xv-thumbnail': xvthumb,
  xbm, xpm, xwd, 'sun-raster': sunraster, 'sun-icon': sunicon, 'andrew-raster': andrew, mgr, 'face-bitmap': ybm, facesaver: face, fbm, viff, vips, puzzle,
  tga, pcx, dcx, wbmp, sgi, cut: async (b, i) => cut(b, await near(i, 'pal')), 'halo-colours': b => swatches(halopal(b)), 'kiss-colours': b => swatches(kisspal(b)), lbm, msp, avs, aai, hrz, otb, 'pfs-art': pfsart, qrt, rix, lss16, epa, 'cis-rle': cisrle,
  g3: group3, g4: group4, cals, intergraph, sff, jbig: async b => (await import('./jbig1.ts')).jbig(b), jbig2: async b => (await import('./jbig2.ts')).jbig2(b),
  'palm-bitmap': palm, 'palm-viewer': palmview, 'nokia-operator': nokia, 'nokia-group': nokia, 'nokia-picture': nokia, 'nokia-startup': nokia, 'nokia-manager': nokia, 'psion-pic': psion, 'epoc-sketch': epoc, mbm: epoc, 'hp-icon': hpicon, 'hp-grob': grob, 'mac-disk-label': disklabel, rgf, 'kiss-cel': async (b, i) => kiss(b, await near(i, 'kcf')),
};
const lay = (pics: { w: number; h: number; rgba?: Uint8Array; blob?: Bitmap['blob']; name?: string }[]): View => { const gap = Math.max(12, Math.round(pics[0].w / 12)), wide = Math.max(...pics.map(p => p.w)) * (pics.length > 9 ? 6 : 3); let x = 0, y = 0, row = 0; return { kind: 'boards', boards: pics.map(p => { if (x && x + p.w > wide) { x = 0; y += row + gap * 2; row = 0; } const b = { x, y, w: p.w, h: p.h, name: p.name, image: { w: p.w, h: p.h, rgba: p.rgba, blob: p.blob } }; x += p.w + gap; row = Math.max(row, p.h); return b; }) }; };
const open: Open = async (id, input): Promise<Opened> => {
  const p = await (READ[id] ?? bad('unknown'))(input.bytes, input); if ('text' in p) return { view: { kind: 'text', text: p.text, wrap: true }, facts: { Kept: 'Text' } };
  const facts: Opened['facts'] = id.endsWith('-colours') ? {} : { Dimensions: `${p.w} × ${p.h}` }; for (const [k, v] of Object.entries(p.facts ?? {})) if (v !== undefined && v !== '') facts[k] = v;
  if (p.pages) { const { count, size, get } = p.pages; return { view: { kind: 'pages', count, size }, facts, page: get }; }
  return { view: { kind: 'image', w: p.w, h: p.h, ...(p.blob && !p.rgba ? { blob: p.blob } : { rgba: p.rgba }), ...(p.frames ? { frames: p.frames, repetitions: p.repetitions } : {}), pixelated: p.pixelated }, facts, also: p.also?.map(a => ({ name: a.name, view: lay(a.pics) })) };
};
export default open;
