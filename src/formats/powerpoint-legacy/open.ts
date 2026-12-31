import type { Input, Open, Opened } from '../../core/types.ts';
import { ole } from '../vector-legacy/ole.ts';
const HURT = 'This presentation is damaged and cannot be read.';
async function start(id: string, i: Input): Promise<Opened> {
  if (id === 'corelshow') return (await import('./corel.ts')).openShow(i.bytes);
  // Before PowerPoint 4 the file was a plain list of its own, with a version after the first four bytes.
  const h = i.bytes, first = h[0] << 24 | h[1] << 16 | h[2] << 8 | h[3]; if (first === (0x0baddeed | 0) || first === (0xeddead0b | 0)) throw new Error(`This presentation is from PowerPoint ${h[0] === 0xed ? h[4] : h[7]}, which cannot be read yet.`);
  const s = ole(i.bytes), get = (n: string) => s.get(n)?.(), d = get('PowerPoint Document');
  if (!d) { if (s.has('EncryptedPackage')) throw new Error('This presentation is locked with a password.'); throw new Error(s.has('PP40') ? 'This presentation is from PowerPoint 4, which cannot be read yet.' : 'There is no presentation in this file.'); }
  // PowerPoint 95 keeps its slides under the same name, in an older form.
  if (d[0] === 3 && d[1] === 0 && d[4] === 0xff && d[5] === 0xff) return (await import('./ppt95.ts')).openPpt95(d);
  return (await import('./ppt.ts')).openPpt(get);
}
const plain = (e: unknown, or: string) => e instanceof Error && /^(This|There) .*\.$/.test(e.message) ? e : new Error(or);
const open: Open = async (id, i) => {
  let o: Opened; try { o = await start(id, i); } catch (e) { throw plain(e, HURT); } const page = o.page;
  return page ? { ...o, page: async n => { try { return await page(n); } catch (e) { throw plain(e, 'This slide could not be read.'); } } } : o;
};
export default open;
