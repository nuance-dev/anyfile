import type { Open } from '../../core/types.ts';
const open: Open = async (id, input) => {
  switch (id) {
    case 'pe': case 'dotnet': case 'efi': return (await import('./pe.ts')).windows(input, id);
    case 'win-res': { const [p, r] = await Promise.all([import('./pe.ts'), import('./res.ts')]); return p.resources32(input, r.resFile(input.bytes)); }
    case 'ne': return (await import('./dos.ts')).ne(input);
    case 'le': case 'lx': return (await import('./dos.ts')).le(input);
    case 'dos-exe': return (await import('./dos.ts')).dos(input);
    case 'dos-com': return (await import('./dos.ts')).com(input);
    case 'elf': case 'ebpf': return (await import('./elf.ts')).elf(input);
    case 'macho': case 'macho-fat': return (await import('./macho.ts')).macho(input);
    case 'coff': return (await import('./coff.ts')).coff(input);
    case 'win-lib': return (await import('./coff.ts')).lib(input);
    case 'omf': case 'omf-lib': return (await import('./coff.ts')).omf(input);
    case 'aout': return (await import('./coff.ts')).aout(input);
    case 'amiga-hunk': return (await import('./coff.ts')).hunk(input);
    case 'wasm': return (await import('./wasm.ts')).wasm(input);
    case 'java-class': return (await import('./java.ts')).javaClass(input);
    case 'dex': return (await import('./dex.ts')).dex(input);
    case 'pyc': return (await import('./pyc.ts')).pyc(input);
    case 'luac': case 'luajit': return (await import('./lua.ts')).lua(input);
    case 'beam': return (await import('./beam.ts')).beam(input);
    case 'hermes': return (await import('./hbc.ts')).hbc(input);
    case 'switch-nro': return (await import('./console.ts')).nro(input);
    case 'switch-nso': return (await import('./console.ts')).nso(input);
    case 'xbe': return (await import('./console.ts')).xbe(input);
    case 'xex': return (await import('./console.ts')).xex(input);
    case 'dol': return (await import('./console.ts')).dol(input);
    case '3dsx': return (await import('./console.ts')).tdsx(input);
    case 'option-rom': return (await import('./rom.ts')).option(input);
    case 'uefi-firmware': return (await import('./rom.ts')).firmware(input);
  }
  throw new Error('unknown program');
};
export default open;
