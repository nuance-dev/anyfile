import { inflate } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

const SETS: Record<string, string> = {
  commodore: 'd64 d71 d81 d80 d82 g64 c64-nib t64 p00 c64-tap crt lynx-c64 c64-seq c64-prg', amiga: 'amiga-adf adz amiga-hdf', fat: 'atari-st msa atari-stx', apple: 'apple-dsk apple-do apple-po apple-nib 2mg woz moof diskcopy mfs', atari: 'atr xfd atx atari-cas atari-basic',
  acorn: 'ssd dsd uef bbc-basic adfs', sinclair: 'zx-tap tzx scl trd mdr zx-z80 zx-sna szx zx81-p mgt', flux: 'cpc-dsk imd td0 zx-fdi d88 dmk hfe scp', micros: 'msx-cas coco-cas trs80-cas oric-tap mzf cpc-sna ti-file msx-basic coco-disk ti-disk x68-disk msx-disk', saves: 'ps1-card mcs psx-save ps3-psv psu ps2-card vms dci vmu mpk gci gc-card',
};
const home = (id: string) => Object.keys(SETS).find(k => SETS[k].split(' ').includes(id));
const open: Open = async (id, { bytes }) => {
  const b = bytes[0] === 0x1f && bytes[1] === 0x8b ? await inflate(bytes, 'gzip', 80e6) : bytes;
  switch (home(id)) {
    case 'commodore': return (await import('./commodore.ts')).openCommodore(id, b);
    case 'amiga': { const m = await import('./amiga.ts'); return id === 'amiga-hdf' ? m.hdf(b) : m.adf(b); }
    case 'fat': { const m = await import('./fat.ts'), { show, rings, fail, first } = await import('./lib.ts'); let d = b, tracks = 80, sides = 2; if (id === 'msa') d = m.msa(b); if (id === 'atari-stx') ({ data: d, tracks, sides } = m.stx(b)); else sides = d.length > 450000 ? 2 : 1; if (d.length < 300000 && id === 'atari-st') fail(); const disk = first(d, x => m.fat(x)), face = rings(d, tracks, sides); if (!disk && id === 'atari-st') { let sum = 0; for (let i = 0; i < 512; i += 2) sum += d[i] << 8 | d[i + 1]; if ((sum & 0xffff) !== 0x1234) fail('This is not an Atari ST disk'); } return disk ? show(disk, { Disk: 'Atari ST' }, [{ name: 'Surface', view: face }]) : { view: face, facts: { Disk: 'Atari ST', Files: 'None listed' } }; }
    case 'apple': return (await import('./apple.ts')).openApple(id, b);
    case 'atari': return (await import('./atari.ts')).openAtari(id, b);
    case 'acorn': return (await import('./acorn.ts')).openAcorn(id, b);
    case 'sinclair': return (await import('./sinclair.ts')).openSinclair(id, b);
    case 'flux': return (await import('./flux.ts')).openFlux(id, b);
    case 'micros': return (await import('./micros.ts')).openMicro(id, b);
    case 'saves': return (await import('./saves.ts')).openSave(id, b);
  }
  throw new Error('This file could not be read');
};
export default open;
