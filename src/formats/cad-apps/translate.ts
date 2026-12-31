// Files whose shape is written in their maker's own way are first turned into STEP by cadmpeg (Apache-2.0), one wasm file for each maker, loaded only when needed.
import type { Bytes, Opened } from '../../core/types.ts';
import { ascii, Zip } from '../../core/bytes.ts';
import { bytesOf } from '../cad-solid/wasm.ts';
import { drawn, solid } from '../cad-solid/occt.ts';
import { cfb } from './cfb.ts';
import { pictures, preview } from './see.ts';
import { member } from './unpack.ts';

interface Loss { code: string; message: string }
interface Engine { default(o: { module_or_path: Uint8Array }): Promise<unknown>; convert(b: Uint8Array, to: string): { takeBytes(): Uint8Array; report: string; free(): void } }
const LOAD = {
  catia: () => [import('../../../node_modules/cadmpeg-ts/dist/wasm/catia.js' as string), new URL('../../../node_modules/cadmpeg-ts/dist/wasm/catia_bg.wasm', import.meta.url)],
  f3d: () => [import('../../../node_modules/cadmpeg-ts/dist/wasm/f3d.js' as string), new URL('../../../node_modules/cadmpeg-ts/dist/wasm/f3d_bg.wasm', import.meta.url)],
  inventor: () => [import('../../../node_modules/cadmpeg-ts/dist/wasm/inventor.js' as string), new URL('../../../node_modules/cadmpeg-ts/dist/wasm/inventor_bg.wasm', import.meta.url)],
} as const;
export type Maker = keyof typeof LOAD;
const ready = new Map<Maker, Promise<Engine>>();
const engine = (m: Maker) => { let p = ready.get(m); if (!p) ready.set(m, p = (async () => { const [js, wasm] = LOAD[m](), e = await js as unknown as Engine; await e.default({ module_or_path: await bytesOf(wasm as URL) }); return e; })().catch(e => { ready.delete(m); throw e; })); return p; };

export interface Made { step: Uint8Array; losses: Loss[] }
export async function translate(m: Maker, b: Bytes): Promise<Made> {
  const e = await engine(m); let o; try { o = e.convert(b as Uint8Array, 'step'); } catch (x) { if (x instanceof WebAssembly.RuntimeError) ready.delete(m); throw new Error('This model could not be read.'); }
  try { return { step: o.takeBytes(), losses: (JSON.parse(o.report) as { losses?: Loss[] }).losses ?? [] }; } finally { o.free(); }
}
const SAVED: Record<Maker, (b: Bytes) => Promise<Bytes | undefined>> = {
  catia: async b => pictures(b)[0], inventor: async b => { const c = cfb(b); return c.paths.map(p => pictures(c.read(p))[0]).filter(Boolean).sort((a, z) => z.length - a.length)[0]; },
  f3d: async b => { const z = new Zip(b), n = [...z.entries.keys()].filter(k => /Previews\/.*\.png$/i.test(k)).sort((a, q) => z.entries.get(q)!.size - z.entries.get(a)!.size)[0]; return n ? member(z, n, 5e7) : undefined; },
};
/** The real shape when it came through whole enough to trust, else the picture saved with it. */
export async function model(m: Maker, b: Bytes, up: 'y' | 'z'): Promise<Opened> {
  try {
    const { step } = await translate(m, b); let t = ascii(step); const loose = new Set<string>(); for (const x of t.matchAll(/(#\d+) = (?:EDGE_BASED_WIREFRAME_MODEL|GEOMETRIC_(?:CURVE_)?SET)\(/g)) loose.add(x[1]);
    // Construction lines reach far past the part, and the fineness of round faces follows from the size of everything.
    if (loose.size) { const axis = /(#\d+) = AXIS2_PLACEMENT_3D/.exec(t)?.[1]; t = t.replace(/ = SHAPE_REPRESENTATION\('[^']*',\(([^)]*)\)/g, (a, l: string) => { const k = l.split(',').filter(i => !loose.has(i)); return k.length || axis ? a.replace(l, k.join(',') || axis!) : a; }); }
    const count = (w: string) => t.split(w).length - 1, wanted = count('ADVANCED_FACE('), open = count('OPEN_SHELL('), closed = count('CLOSED_SHELL('), s = await solid('Step', loose.size ? Uint8Array.from(t, c => c.charCodeAt(0)) : step);
    if (!wanted || s.faces < wanted * .9 || !closed && open > 1) throw new Error('torn');
    return { view: { kind: 'mesh', meshes: drawn(s), up }, facts: { Parts: s.parts.length > 1 ? s.parts.length : undefined, Faces: s.faces, 'Faces not drawn': Math.max(0, wanted - s.faces) || undefined, Note: !closed ? 'The surface is not closed, faces may be missing' : m === 'catia' ? 'Rebuilt from CATIA data, small details can be wrong' : undefined } };
  } catch (e) { const p = await SAVED[m](b).catch(() => undefined); if (p) return preview(p); throw new Error('This model could not be read, and it holds no saved preview.', { cause: e }); }
}
