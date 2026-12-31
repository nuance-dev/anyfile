import type { Open } from '../../core/types.ts';
const route: Open = async (id, input) => {
  switch (id) {
    case 'gds': return (await import('./layout.ts')).gds(input); case 'oasis': return (await import('./layout.ts')).oasis(input); case 'caltech-cif': return (await import('./layout.ts')).cif(input);
    case 'magic': return (await import('./layout.ts')).mag(input); case 'lef': return (await import('./layout.ts')).lef(input); case 'def': return (await import('./layout.ts')).def(input);
    case 'vcd': return (await import('./waves.ts')).vcd(input); case 'fst': return (await import('./waves.ts')).fst(input); case 'ghw': return (await import('./waves.ts')).ghw(input); case 'sigrok': return (await import('./waves.ts')).sigrok(input); case 'saleae': return (await import('./waves.ts')).saleae(input);
    case 'ltspice': return (await import('./schematic.ts')).ltspice(input); case 'ltspice-symbol': return (await import('./schematic.ts')).ltsymbol(input); case 'falstad': return (await import('./schematic.ts')).falstad(input); case 'xschem': case 'xschem-symbol': return (await import('./schematic.ts')).xschem(input);
    case 'logisim': return (await import('./logic.ts')).logisim(input); case 'digital-circuit': return (await import('./logic.ts')).digital(input); case 'wavedrom': return (await import('./timing.ts')).wavedrom(input);
    case 'blif': return (await import('./net.ts')).blif(input); case 'yosys': return (await import('./net.ts')).yosys(input); case 'aiger': return (await import('./net.ts')).aiger(input); case 'bench': return (await import('./net.ts')).bench(input); case 'edif': return (await import('./net.ts')).edif(input); case 'kiss2': return (await import('./net.ts')).kiss(input); case 'pla': return (await import('./net.ts')).pla(input);
    case 'spice': return (await import('./lists.ts')).spice(input); case 'liberty': return (await import('./lists.ts')).liberty(input); case 'svf': return (await import('./lists.ts')).svf(input); case 'bsdl': return (await import('./lists.ts')).bsdl(input);
    case 'spice-results': return (await import('./rf.ts')).spiceRaw(input); case 'touchstone': return (await import('./rf.ts')).touchstone(input); case 'ibis': return (await import('./rf.ts')).ibis(input);
    case 'intel-hex': return (await import('./flash.ts')).intel(input); case 'srec': return (await import('./flash.ts')).srec(input); case 'ti-txt': case 'verilog-memory': return (await import('./flash.ts')).atHex(input); case 'fpga-mif': case 'coe': return (await import('./flash.ts')).table(input, id);
    case 'uf2': return (await import('./flash.ts')).uf2(input); case 'dfu': return (await import('./flash.ts')).dfu(input); case 'jedec': return (await import('./flash.ts')).jedec(input); case 'bitstream': return (await import('./flash.ts')).bitstream(input);
  }
  throw new Error('This file is not known.');
};
// A reader that trips over damaged bytes speaks in its own terms; people get one plain sentence.
const open: Open = async (id, input) => { try { return await route(id, input); } catch (e) { const m = e instanceof Error ? e.message : ''; throw /^[A-Z][^{}<>"]{4,160}\.$/.test(m) ? e : new Error('This file is damaged or cut short.'); } };
export default open;
