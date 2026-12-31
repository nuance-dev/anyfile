import type { Open } from '../../core/types.ts';
import { Zip, inflate } from '../../core/bytes.ts';
const read = async (id: string, bytes: Uint8Array) => {
  if (bytes.length < 32) throw new Error('This song is empty');
  if (id === 'ahx' || id === 'hively') return (await import('./hively.ts')).hively(bytes);
  if (['famitracker', 'furnace', 'deflemask', 'klystrack', 'sunvox', 'renoise'].includes(id)) { const n = await import('./notes.ts'); return n[id as 'furnace'](bytes); }
  const { module } = await import('./openmpt.ts');
  if (id === 'zipped-module') {
    if (bytes[0] === 0x1f) return module(await inflate(bytes, 'gzip', 1 << 28));
    const z = new Zip(bytes), f = z.list().filter(e => !e.dir && e.size < 1 << 28 && !/\.(txt|nfo|diz|htm|html|url|jpg|png|gif)$/i.test(e.path)).sort((a, b) => b.size - a.size)[0]; if (!f) throw new Error('There is no song in this archive'); return module(await z.read(f.path));
  }
  return module(bytes);
};
/** Readers stop where the bytes stop. People get one sentence, whatever went wrong inside. */
const open: Open = async (id, { bytes }) => { try { return await read(id, bytes); } catch (e) { throw e instanceof Error && /^(This|There) |import|fetch/.test(e.message) ? e : new Error('This song is damaged or cut short'); } };
export default open;
