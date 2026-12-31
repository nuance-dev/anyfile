import type { Input, Open, Opened } from '../../core/types.ts';
type Read = (i: Input) => Opened | Promise<Opened>;
const READ: Record<string, () => Promise<Read>> = {
  'kicad-pcb': async () => (await import('./kicad-pcb.ts')).kicadPcb, 'kicad-mod': async () => (await import('./kicad-pcb.ts')).kicadMod,
  'kicad-sch': async () => (await import('./kicad-sch.ts')).kicadSch, 'kicad-sym': async () => (await import('./kicad-sch.ts')).kicadSym, 'kicad-wks': async () => (await import('./frame.ts')).kicadWks,
  'eagle-board': async () => (await import('./eagle.ts')).eagle, 'eagle-schematic': async () => (await import('./eagle.ts')).eagle, 'eagle-library': async () => (await import('./eagle.ts')).eagle,
  gerber: async () => (await import('./films.ts')).oneGerber, excellon: async () => (await import('./films.ts')).oneDrill, 'gerber-zip': async () => (await import('./films.ts')).gerberZip, 'gerber-job': async () => (await import('./films.ts')).gerberJob,
  'altium-board': async () => (await import('./altium-pcb.ts')).altiumPcb, 'altium-footprints': async () => (await import('./altium-pcb.ts')).altiumPcbLib, 'altium-schematic': async () => (await import('./altium-sch.ts')).altiumSch, 'altium-symbols': async () => (await import('./altium-sch.ts')).altiumSchLib,
  'kicad-old-sch': async () => (await import('./kicad-old.ts')).oldSch,
  'kicad-old-lib': async () => (await import('./kicad-old.ts')).oldLib,
  'kicad-old-brd': async () => (await import('./kicad-old.ts')).oldPcb,
  'ipc-2581': async () => (await import('./ipc2581.ts')).ipc2581,
  'geda-pcb': async () => (await import('./geda-pcb.ts')).gedaPcb,
  'specctra-dsn': async () => (await import('./specctra.ts')).specctraDsn,
  'specctra-ses': async () => (await import('./specctra.ts')).specctraSes,
  'tscircuit': async () => (await import('./json-boards.ts')).circuitJson,
  'easyeda-board': async () => (await import('./json-boards.ts')).easyEda,
  'fritzing': async () => (await import('./fritzing.ts')).fritzing,
  'fritzing-part': async () => (await import('./fritzing.ts')).fritzingPart,
  'kicad-pro': async () => (await import('./kicad-pro.ts')).kicadPro,
};
const open: Open = async (id, input) => { const r = READ[id]; if (!r) throw new Error('unknown'); return (await r())(input); };
export default open;
