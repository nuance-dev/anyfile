import type { Bytes, Open, Opened } from '../../core/types.ts';
import { bad, DAMAGED, files, inner, starts } from './kit.ts';
import type { Fork } from './mac.ts';
import type { Item } from './kit.ts';

const one = (path: string, d: Bytes): Opened => files([{ path, size: d.length, get: () => d }]);
/** A Mac file wrapped for travel: when it holds an archive, show what is in the archive. */
async function unwrap(f: Fork): Promise<Opened> {
  const m = await import('./mac.ts'), d = f.data; for (const [ok, fn] of [[starts(d, 'StuffIt (c)'), m.sit5], [starts(d, 'rLau', 10), m.sit], [d[0] === 1 && f.type === 'PACT', m.compact], [starts(d, 'PMa'), m.packit]] as const) if (ok) try { return files(fn(d), { Wrapping: f.name }); } catch { /* show the wrapped file itself */ }
  return files(m.forks(f));
}
async function program(b: Bytes): Promise<Opened> {
  const { packedAt } = await import('./setup.ts'); let why: unknown;
  for (let from = 0, k = 0; k < 20; k++) {
    const p = packedAt(b, from); if (!p) break; from = p.at + 1; const rest = b.subarray(p.at);
    try {
      if (p.kind === 'zip' || p.kind === 'rar' || p.kind === '7z') return one('Contents.' + p.kind, rest); if (p.kind === 'cab') return await (await import('./cab.ts')).cab(b, p.at); if (p.kind === 'ace') return files((await import('./ace.ts')).ace(b, p.at));
      const d = await import('./dos.ts'); return files(p.kind === 'lha' ? d.lha(b, p.at) : p.kind === 'arj' ? d.arj(b, p.at) : d.zoo(rest));
    } catch (e) { why = e; }
  }
  if (why) throw why; return bad('No packed files were found in this program.');
}
const route: Open = async (id, { name, bytes: b, sibling }) => {
  const dos = () => import('./dos.ts'), mac = () => import('./mac.ts'), amiga = () => import('./amiga.ts'), unix = () => import('./unix.ts'), cab = () => import('./cab.ts');
  switch (id) {
    case 'arj': return files((await dos()).arj(b, 0)); case 'lha': return files((await dos()).lha(b, 0)); case 'zoo': return files((await dos()).zoo(b)); case 'arc': return files((await dos()).arc(b, 0)); case 'arcfs': return files((await dos()).arcfs(b));
    case 'ha': return files((await dos()).haArchive(b)); case 'hyper': return files((await dos()).hypArchive(b)); case 'sqz': return files((await dos()).sqz(b)); case 'lbr': return files((await dos()).lbr(b)); case 'squeeze': return files((await dos()).squeezed(b, name)); case 'lha-ice': return files((await dos()).ice(b, name));
    case 'ace': return files((await import('./ace.ts')).ace(b, 0)); case 'uc2': { const l = (await import('./uc2.ts')).uc2(b); return files(l, l.some(i => i.get) ? {} : { Contents: 'Names only for now' }); }
    case 'cab': return (await cab()).cab(b); case 'szdd': return files([await (await cab()).szdd(b, name)]); case 'installshield-z': return (await cab()).shieldZ(b); case 'installshield-cab': return (await cab()).shieldCab(b, name, sibling);
    case 'nsis': return (await import('./setup.ts')).nsis(b); case 'sfx': return program(b);
    case 'amiga-lzx': return (await amiga()).lzx(b); case 'dms': return (await amiga()).dms(b, name);
    case 'powerpacker': return one(inner(name, /\.pp$|^pp\./i), (await amiga()).pp20(b)); case 'xpk': return one(inner(name, /\.xpkf?$/i), await (await amiga()).xpk(b)); case 'rob-northen': return one(inner(name, /\.rnc$/i), (await amiga()).rnc(b)); case 'imploder': return one(inner(name, /\.imp$/i), (await amiga()).imploder(b)); case 'crunch-mania': return one(inner(name, /\.crm2?$/i), (await amiga()).crunch(b));
    case 'stuffit': { const m = await mac(); return files(starts(b, 'StuffIt (c)') ? m.sit5(b) : m.sit(b)); } case 'compact-pro': return files((await mac()).compact(b)); case 'packit': return files((await mac()).packit(b));
    case 'binhex': return unwrap((await mac()).binhex(b)); case 'macbinary': return unwrap((await mac()).macbinary(b)); case 'applesingle': return unwrap((await mac()).appleSingle(b, inner(name, /\.(as|applesingle|rsrc)$|^\._/i)));
    case 'shrinkit': { const m = await mac(); for (let i = b.indexOf(0x4e); i >= 0 && i < 65536; i = b.indexOf(0x4e, i + 1)) if (starts(b, 'N\xf5F\xe9l\xe5', i)) try { return files(m.shrinkit(b, i)); } catch { /* a program names the mark before it uses it */ } return bad(); } case 'binary2': return files((await mac()).binary2(b));
    case 'alz': return (await import('./korean.ts')).alz(b); case 'alzip-egg': return (await import('./korean.ts')).egg(b);
    case 'cpio': return (await unix()).cpio(b); case 'ar': return (await unix()).ar(b); case 'shar': return (await unix()).shar(b); case 'uuencode': return (await unix()).uu(b); case 'xxencode': return (await unix()).xx(b); case 'yenc': return (await unix()).yenc(b);
  }
  return bad();
};
/** Only whole sentences reach people; anything a decoder mutters means the bytes are wrong. */
const plainly = async <T>(work: () => T | Promise<T>): Promise<T> => { try { return await work(); } catch (e) { throw e instanceof Error && /^[A-Z].*\.$/.test(e.message) ? e : new Error(DAMAGED); } };
const open: Open = (id, input) => plainly(async () => { const o = await route(id, input), read = o.read; return read ? { ...o, read: p => plainly(() => read(p)) } : o; });
export default open;
