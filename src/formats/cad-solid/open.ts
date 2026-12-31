import type { Bytes, Open } from '../../core/types.ts';
import { ascii, decodeText, inflate, Zip } from '../../core/bytes.ts';
import { drawn, solid } from './occt.ts';
const open: Open = async (id, input) => {
  try { return await made(id, input); } catch (e) {
    const said = e instanceof Error && /^[A-Z].*\.$/.test(e.message) ? e.message : 'This model is damaged.';
    // A model that is a program can always be read, also when it cannot be built.
    if (id === 'openscad' || id === 'jscad') { const text = decodeText(input.bytes); if (text.trim() && !text.includes('\0')) return { view: { kind: 'text', text, lang: id === 'openscad' ? id : 'javascript' }, facts: { 'Not drawn': said } }; }
    throw new Error(said);
  }
};
export default open;
const made: Open = async (id, input) => {
  let { bytes } = input;
  if (id === '3dm') return (await import('./rhino.ts')).rhino3dm(bytes);
  if (id.startsWith('parasolid')) return (await import('./xt.ts')).parasolid(bytes);
  if (id === 'sat' || id === 'sab') return (await import('./acis.ts')).acis(bytes);
  if (id === 'openscad') return (await import('./scad.ts')).scad(input);
  if (id === 'jscad') return (await import('./jscad.ts')).jscad(input);
  if (id === 'jt') return (await import('./jt.ts')).jt(input);
  if (id === 'stpz') bytes = await unpacked(bytes);
  const s = await solid(id === 'iges' ? 'Iges' : id === 'brep' ? 'Brep' : 'Step', bytes); return { view: { kind: 'mesh', meshes: drawn(s), up: 'z' }, facts: { Parts: s.parts.length, Faces: s.faces } };
};
async function unpacked(b: Bytes): Promise<Bytes> {
  if (b[0] === 0x1f && b[1] === 0x8b) return inflate(b, 'gzip', 4e8); if (b[0] !== 0x50) return b;
  const z = new Zip(b), f = z.list().filter(e => !e.dir && /\.(ste?p|p21)$/i.test(e.path)).sort((a, b) => b.size - a.size)[0] ?? z.list().find(e => !e.dir); if (!f) throw new Error('This archive is empty.');
  const o = await z.read(f.path); if (!/ISO-10303-21/.test(ascii(o, 0, Math.min(o.length, 4096)))) throw new Error('There is no STEP model in this archive.'); return o;
}
