import type { Open } from '../../core/types.ts';
import { bad, decodeText, plainBytes } from './kit.ts';

const stem = (n: string) => n.replace(/\.[^.]+$/, '');
const read: Open = async (id, i) => {
  const b = i.bytes, text = () => decodeText(b); if (!b.length) bad('This file is empty.');
  switch (id) {
    case 'ttf': case 'otf': case 'otb-font': case 'woff': case 'woff2': return (await import('./sfnt.ts')).sfnt(i);
    case 'ttc': return (await import('./sfnt.ts')).collection(i);
    case 'eot': return (await import('./sfnt.ts')).eot(b, i.name);
    case 'cff': return (await import('./sfnt.ts')).bare(b, i.name);
    case 'type42': return (await import('./sfnt.ts')).type42(text(), i.name);
    case 'ttx': return (await import('./sfnt.ts')).ttx(text(), i.name);
    case 'dfont': case 'suitcase': case 'lwfn': return (await import('./mac.ts')).suitcase(i);
    case 'type1-pfb': case 'type1-pfa': return (await import('./type1.ts')).readType1(b, i.name);
    case 'afm': { const m = await import('./dosfonts.ts'); return m.beside(i, m.afm(text(), stem(i.name))); }
    case 'pfm-metrics': { const m = await import('./dosfonts.ts'); return m.beside(i, m.pfm(b, stem(i.name))); }
    case 'tfm': return (await import('./tex.ts')).tfm(b, i.name);
    case 'vf': return (await import('./tex.ts')).vf(b, i.name);
    case 'tex-pk': return (await import('./tex.ts')).pk(i);
    case 'tex-gf': return (await import('./tex.ts')).gf(i);
    case 'metafont': { const s = await import('./sources.ts'); if (!/\b(beginchar|mode_setup|font_size|enddef|endfor|vardef|input|fill|draw|def)\b/.test(text())) bad('This is not a Metafont program.'); return s.source(b, 'tex'); }
    case 'fea': return (await import('./sources.ts')).source(b);
    case 'bdf': return (await import('./unix.ts')).bdf(decodeText(await plainBytes(b)), stem(i.name));
    case 'pcf': return (await import('./unix.ts')).pcf(await plainBytes(b), stem(i.name));
    case 'snf': return (await import('./unix.ts')).snf(b, stem(i.name));
    case 'console-font': return (await import('./unix.ts')).psf(await plainBytes(b), i.name);
    case 'bsd-console': return (await import('./unix.ts')).vt(b, i.name);
    case 'grub-font': return (await import('./unix.ts')).pf2(b, stem(i.name));
    case 'rockbox-font': return (await import('./unix.ts')).rockbox(b, i.name);
    case 'unifont-hex': return (await import('./unix.ts')).hexFont(text(), i.name);
    case 'yaff': return (await import('./unix.ts')).yaff(text(), i.name);
    case 'windows-fon': return (await import('./dosfonts.ts')).fon(b, i.name);
    case 'windows-fnt': { const f = (await import('./dosfonts.ts')).fnt(b, i.name); return { view: f.view, facts: f.facts }; }
    case 'dos-codepage': return (await import('./dosfonts.ts')).cpi(b, i.name);
    case 'fontx': return (await import('./dosfonts.ts')).fontx(b, stem(i.name));
    case 'screen-font': return (await import('./dosfonts.ts')).screen(b, i.name);
    case 'bgi-font': return (await import('./dosfonts.ts')).chr(b, i.name);
    case 'laserjet-font': return (await import('./game.ts')).laserjet(b, stem(i.name));
    case 'bmfont': return (await import('./game.ts')).bmfont(i);
    case 'playdate-font': return (await import('./game.ts')).playdate(i);
    case 'vlw': return (await import('./game.ts')).vlw(b, i.name);
    case 'amiga-font': return (await import('./game.ts')).amigaFont(i);
    case 'amiga-diskfont': { const f = (await import('./game.ts')).diskfont(b, i.name); return { view: f.view, facts: f.facts }; }
    case 'gem-font': return (await import('./game.ts')).gdos(b, i.name);
    case 'c64-charset': return (await import('./game.ts')).c64(b, i.name);
    case 'atari-charset': return (await import('./game.ts')).atari8(b, i.name);
    case 'spectrum-charset': return (await import('./game.ts')).spectrum(b, i.name);
    case 'ufo': return (await import('./sources.ts')).ufo(b, i.name);
    case 'glif': return (await import('./sources.ts')).oneGlyph(text());
    case 'designspace': return (await import('./sources.ts')).designspace(text());
    case 'glyphs': return (await import('./sources.ts')).glyphs(text(), i.name);
    case 'glyphspackage': return (await import('./sources.ts')).glyphsPackage(b, i.name);
    case 'sfd': return (await import('./sources.ts')).sfd(text(), i.name);
    case 'vfj': return (await import('./sources.ts')).vfj(text(), i.name);
    case 'svg-font': return (await import('./sources.ts')).svgFont(decodeText(await plainBytes(b)), i.name);
    case 'typeface-json': return (await import('./sources.ts')).typeface(text(), i.name);
    default: return bad('This font cannot be read.');
  }
};
// The readers speak in plain sentences; anything else that goes wrong is damage, said once here.
const open: Open = async (id, i) => {
  try { return await read(id, i); } catch (e) { const m = e instanceof Error ? e.message : ''; if (/^(This|There|The|These|It) .*\.$/.test(m)) throw e; throw new Error('This font is damaged or cut short.', { cause: e }); }
};
export default open;
