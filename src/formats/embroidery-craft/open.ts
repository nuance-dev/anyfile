import type { Bytes, Input, Open, Opened } from '../../core/types.ts';
import { crossStitch } from './cross.ts';
import { lightburn, ruida, scanncut } from './cut.ts';
import { knitout } from './knit.ts';
import { sand } from './sand.ts';
import { janomeClf, wilcom } from './saved.ts';
import { sew } from './sew.ts';
import { readStitches, type Pattern } from './stitch.ts';
import { weaving } from './weave.ts';
import type { Thread } from './threads.ts';

/** Formats without thread colours often travel with a small file that lists them: four bytes a thread. */
async function threads(p: Pattern, name: string, sibling: (n: string) => Promise<Bytes | null>) {
  if (p.threads.length) return; const base = name.replace(/\.[^.]*$/, '');
  for (const e of ['edr', 'rgb', 'EDR', 'RGB']) { const b = await sibling(`${base}.${e}`).catch(() => null); if (!b || b.length < 4 || b.length % 4 || b.length > 4096) continue; const t: Thread[] = []; for (let i = 0; i < b.length; i += 4) t.push({ c: [b[i], b[i + 1], b[i + 2]] }); p.threads = t; return; }
}
async function read(id: string, { name, bytes, sibling }: Input): Promise<Opened> {
  switch (id) {
    case 'oxs': return crossStitch(bytes);
    case 'wif': case 'fiberworks': case 'weavepoint': case 'tempoweave': return weaving(id, bytes);
    case 'knitout': return knitout(bytes);
    case 'theta-rho': return sand(bytes);
    case 'lightburn': return lightburn(bytes);
    case 'ruida': return ruida(bytes);
    case 'scanncut': return scanncut(bytes);
    case 'wilcom-emb': return wilcom(bytes);
    case 'janome-clf': return janomeClf(bytes);
  }
  const p = await readStitches(id === 'tajima-tap' ? 'tap' : id === 'barudan-u01' ? 'u01' : id === 'toyota-100' ? '10o' : id, bytes); await threads(p, name, sibling); return sew(p);
}
export default (async (id, input) => { try { return await read(id, input); } catch (e) { const m = e instanceof Error ? e.message : ''; throw new Error(!m || /^(past the end|damaged)|RangeError|Invalid/.test(m) ? 'This file is damaged or cut short.' : m); } }) satisfies Open;
