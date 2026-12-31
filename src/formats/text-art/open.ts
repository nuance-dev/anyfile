import type { Open } from '../../core/types.ts';
// Each kind loads only its own reader.
const open: Open = async (id, input) => {
  const b = input.bytes; if (!b.length) throw new Error('empty');
  if (id === 'bin-art' && b.includes(10)) { let t = ''; try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { /* not text */ } if (t && !/[\0-\x06\x0e-\x1a]/.test(t)) throw new Error('This is plain text'); }
  switch (id) {
    case 'ansi': case 'vt': return (await import('./ansi.ts')).ansi(id, b);
    case 'nfo': case 'diz': return (await import('./ansi.ts')).notes(id, b);
    case 'xbin': case 'bin-art': case 'artworx': case 'icedraw': case 'tundra': return (await import('./ansi.ts')).binary(id, b);
    case 'pcboard': return (await import('./ansi.ts')).pcboard(b);
    case 'avatar': return (await import('./ansi.ts')).avatar(b);
    case 'ctrl-a': return (await import('./ansi.ts')).controlA(b);
    case 'rexpaint': return (await import('./ansi.ts')).rexpaint(b);
    case 'durdraw': return (await import('./ansi.ts')).durdraw(b);
    case 'nft': return (await import('./nft.ts')).nft(b);
    case 'petscii': return (await import('./petscii.ts')).petscii(b);
    case 'petmate': return (await import('./petscii.ts')).petmate(b);
    case 'atascii': return (await import('./petscii.ts')).atascii(b);
    case 'tti': return (await import('./teletext.ts')).tti(b);
    case 't42': return (await import('./teletext.ts')).packets(b);
    case 'ep1': return (await import('./teletext.ts')).ep1(b);
    case 'mode7': return (await import('./teletext.ts')).mode7(b);
    case 'videotex': return (await import('./teletext.ts')).videotex(b);
    case 'tdf': return (await import('./specimen.ts')).thedraw(b);
    case 'figlet': case 'toilet': return (await import('./specimen.ts')).figlet(b, input.name);
    case 'cow': return (await import('./specimen.ts')).cow(b, input.name);
    case 'rip': return (await import('./rip.ts')).rip(input);
    case 'rip-icon': return (await import('./rip.ts')).iconView(b);
    case 'naplps': return (await import('./naplps.ts')).naplps(b);
    case 'sixel': return (await import('./terminal.ts')).sixel(b);
    case 'regis': return (await import('./terminal.ts')).regis(b);
    case 'tektronix': return (await import('./terminal.ts')).tek(b);
    case 'zpl': return (await import('./labels.ts')).zpl(b);
    case 'epl': return (await import('./labels.ts')).epl(b);
    case 'tspl': return (await import('./labels.ts')).tspl(b);
    case 'cpcl': return (await import('./labels.ts')).cpcl(b);
    case 'escpos': return (await import('./receipt.ts')).escpos(b);
    case 'escp': return (await import('./receipt.ts')).escp(b);
    case 'pcl': return (await import('./pcl.ts')).pcl(b);
    case 'afp': return (await import('./afp.ts')).afp(b);
    case 'brf': return (await import('./braille.ts')).brf(b);
    case 'braille-pef': return (await import('./braille.ts')).pef(b);
  }
  throw new Error('unknown');
};
export default open;
