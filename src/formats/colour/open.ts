import type { Open } from '../../core/types.ts';
const SHELF = new Set(['photoshop-brushes', 'photoshop-patterns', 'photoshop-styles', 'photoshop-shapes']), BAR = new Set(['gimp-gradient', 'photoshop-gradients', 'gmt-colours', 'qgis-ramps', 'imagej-colours']), PRESET = new Set(['xmp', 'lightroom-template', 'rawtherapee']);
const LOOK = /look$|lut$|^spi|^cdl|^iridas|^nuke|^photoshop-(curves|levels|hue|mixer|selective)$/;
const open: Open = async (id, i) => {
  const m = await (id === 'icc' ? import('./profiles.ts') : SHELF.has(id) ? import('./photoshop.ts') : BAR.has(id) ? import('./gradients.ts') : PRESET.has(id) ? import('./presets.ts') : LOOK.test(id) ? import('./luts.ts') : import('./palettes.ts'));
  let o; try { o = await m.open(id, i); } catch (e) { throw e instanceof RangeError || e instanceof TypeError || e instanceof SyntaxError || !/^[A-Z].*\.$/.test((e as Error).message) ? new Error('This file is damaged or cut short.') : e; } if (!o) throw new Error('This file is of a kind we cannot read yet.'); return o;
};
export default open;
