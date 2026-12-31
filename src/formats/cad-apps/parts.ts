// NX parts keep an ordinary Parasolid body inside, which the reader for solids next door understands.
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { Unzlib } from 'fflate';
import { ascii, concat } from '../../core/bytes.ts';
import { cfb, isCfb } from './cfb.ts';
import { pictures, preview } from './see.ts';
import { unpack } from './unpack.ts';

const PS = (b: Bytes, p: number) => b[p] === 0x50 && b[p + 1] === 0x53 && !b[p + 2] && !b[p + 3];
/** The first bytes of a packed stream that goes on after the end of b. */
function peek(b: Bytes): Uint8Array { const out: Uint8Array[] = []; new Unzlib(d => { out.push(d); }).push(b as Uint8Array); return concat(out); }
/** Every Parasolid part anywhere in some bytes, largest first. Beside the model itself lie the shapes of its features, which are left alone. */
export function packed(b: Bytes): Bytes[] {
  const out: Bytes[] = []; let spent = 0;
  for (let p = 0; p + 8 < b.length && spent < 6e8; p++) { if (b[p] !== 0x78 || !(b[p + 1] === 1 || b[p + 1] === 0x5e || b[p + 1] === 0x9c || b[p + 1] === 0xda)) continue; try { const h = peek(b.subarray(p, p + 8192)); let q = 0; while (q < 200 && !PS(h, q)) q++; if (q === 200) continue; const all = unpack(b.subarray(p), 'zlib', 2e8); spent += all.length; out.push(all.subarray(q)); } catch { /* not a stream */ } }
  for (let p = 0; p + 40 < b.length; p++) if (PS(b, p) && ascii(b, p, 40).includes('TRANSMIT FILE')) { out.push(b.subarray(p)); p += 40; }
  const whole = out.filter(s => ascii(s, 0, 60).includes('(partition)')); return (whole.length ? whole : out).sort((a, z) => z.length - a.length);
}
export async function nx(input: Input): Promise<Opened> {
  const b = input.bytes, sources = isCfb(b) ? (() => { const c = cfb(b); return c.paths.map(p => { try { return c.read(p); } catch { return new Uint8Array(0); } }); })() : [b], [{ shape }, { shown }] = await Promise.all([import('../cad-solid/xt.ts'), import('../cad-solid/show.ts')]);
  const meshes: Mesh[] = []; let faces = 0, lost = 0; for (const s of sources.flatMap(packed)) try { const x = shape(s); if (!x.bodies.length) continue; const r = await shown(x.bodies, []); const want = x.bodies.reduce((a, o) => a + o.faces.length, 0) + x.missed; if (r.faces) { meshes.push(...r.meshes); faces += r.faces; lost += Math.max(0, want - r.faces); } } catch { /* a stream of changes, or damaged */ }
  if (meshes.length) return { view: { kind: 'mesh', meshes, up: 'z' }, facts: { Faces: faces, 'Faces not drawn': lost || undefined } };
  const p = sources.flatMap(s => pictures(s))[0]; if (p) return preview(p); throw new Error('This NX file holds no shape of its own. An assembly only points to its parts.');
}
