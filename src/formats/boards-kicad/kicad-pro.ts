// A KiCad project holds only settings. The board and the schematic it stands for lie beside it.
import type { Input, Json, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { kicadPcb } from './kicad-pcb.ts';
import { kicadSch } from './kicad-sch.ts';
export async function kicadPro(i: Input): Promise<Opened> {
  let root: Json; try { root = JSON.parse(decodeText(i.bytes)) as Json; } catch { throw new Error('This project file is damaged.'); } if (!root || typeof root !== 'object') throw new Error('This is not a KiCad project.');
  const base = i.name.replace(/\.kicad_pro$/i, ''), get = async (ext: string, go: (x: Input) => Opened | Promise<Opened>): Promise<Opened | null> => { const b = await i.sibling(`${base}.${ext}`).catch(() => null); if (!b) return null; try { return await go({ ...i, name: `${base}.${ext}`, ext, bytes: b }); } catch { return null; } };
  const board = await get('kicad_pcb', kicadPcb), sch = await get('kicad_sch', kicadSch); if (board) return sch ? { ...board, also: [{ name: 'Schematic', view: sch.view }, ...board.also ?? []] } : board; if (sch) return sch;
  return { view: { kind: 'tree', root }, facts: { Board: `in ${base}.kicad_pcb` } };
}
