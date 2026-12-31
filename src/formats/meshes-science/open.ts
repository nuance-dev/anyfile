import type { Open, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { show, type Look } from './show.ts';
import { walls, type Deck } from './deck.ts';
import type { Grid } from './grid.ts';

const deck = (d: Deck, look: Look = {}, label?: string): Opened => { walls(d); const list = d.list; return show([d.done(label)], { ...look, facts: { Parts: list, ...look.facts } }); };
const read: Open = async (id, input) => {
  const { bytes: b, name, sibling } = input, ext = input.ext.toLowerCase();
  if (b.length < 8) throw new Error('This file is empty.');
  const plain = () => import('./plain.ts'), decks = () => import('./decks.ts'), cases = () => import('./cases.ts'), hold = () => import('./hold.ts'), many = (r: { grids: Grid[]; facts: Look['facts'] }, look: Look = {}) => show(r.grids, { ...look, facts: r.facts });
  switch (id) {
    case 'vtk': case 'vtu': case 'vtp': case 'vti': case 'vts': case 'vtr': case 'vtm': case 'pvtu': case 'pvd': case 'vtkhdf': return (await import('./vtk.ts')).vtk(id, input);
    case 'gmsh': { const r = (await import('./gmsh.ts')).gmsh(b); return show([r.grid], { up: 'z', facts: r.facts }); }
    case 'gmsh-pos': return show((await import('./gmsh.ts')).pos(b), { up: 'z' });
    case 'fluent-msh': { const r = (await cases()).fluent(b); return show([r.grid], { facts: r.facts }); }
    case 'abaqus': { const l = await (await decks()).abaqus(b, sibling), first = l[0]; for (const d of l.slice(1)) for (let i = 0; i < d.part.n; i++) first.names.set(d.part.a[i], d.names.get(d.part.a[i])!); const used = new Set(l.flatMap(d => [...d.part.done])), names = [...first.names].filter(([k]) => used.has(k)).map(([, n]) => n); return show(l.map(d => walls(d).done()), { facts: { Parts: names.length > 6 ? names.length : names.length > 1 ? names.join(', ') : undefined } }); }
    case 'nastran': return deck(await (await decks()).nastran(b, sibling));
    case 'ansys-cdb': return deck((await decks()).ansys(b));
    case 'ls-dyna': return deck(await (await decks()).dyna(b, sibling));
    case 'radioss': return deck((await decks()).radioss(b));
    case 'unv': return deck((await decks()).unv(b));
    case 'su2': return deck((await plain()).su2(b), {}, 'Surfaces');
    case 'med': { const r = await (await hold()).med(b); return show([r.grid], { facts: r.facts }); }
    case 'cgns': return many(await (await hold()).cgns(b));
    case 'exodus': return many(await (await hold()).exodus(b));
    case 'moab': return show([await (await hold()).moab(b)]);
    case 'xdmf': return many(await (await hold()).xdmf(b, sibling));
    case 'tetgen': case 'tetgen-poly': return deck(await (await plain()).tetgen(b, name, ext, sibling), {}, 'Regions');
    case 'medit': return deck(await (await plain()).medit(b, name, sibling), {}, 'Surfaces');
    case 'mfem': return deck((await plain()).mfem(b), {}, 'Regions');
    case 'netgen': return deck((await plain()).netgen(b), {}, 'Surfaces');
    case 'freefem': return deck((await plain()).freefem(b), {}, 'Regions');
    case 'elmer': return deck(await (await plain()).elmer(b, name, sibling), {}, 'Bodies');
    case 'comsol': return deck((await plain()).comsol(b), {}, 'Surfaces');
    case 'flac3d': return deck((await plain()).flac(b), {}, 'Groups');
    case 'dolfin': return deck((await plain()).dolfin(b));
    case 'ugrid': return deck((await plain()).ugrid(b, name), {}, 'Surfaces');
    case 'avs-ucd': return deck((await plain()).ucd(b), {}, 'Materials');
    case 'gambit': return deck((await plain()).gambit(b), {}, 'Groups');
    case 'patran': return deck((await plain()).patran(b));
    case 'sms-2dm': case 'adcirc': return deck((await plain()).water(b, id), { up: 'z' }, 'Regions');
    case 'selafin': return deck((await plain()).selafin(b), { up: 'z' });
    case 'gocad': return show((await plain()).gocad(b), { up: 'z' });
    case 'febio': return deck((await plain()).febio(b));
    case 'frd': return deck((await plain()).frd(b), {}, 'Materials');
    case 'kratos': return deck((await plain()).kratos(b), {}, 'Materials');
    case 'code-aster': return deck((await plain()).aster(b), {}, 'Groups');
    case 'tecplot': return show((await cases()).tecplot(b));
    case 'tecplot-plt': return show((await cases()).plt(b));
    case 'ensight': return show(await (await cases()).ensight(b, sibling), { up: 'z' });
    case 'openfoam-case': { const r = await (await cases()).foamZip(b); return show([r.grid], { facts: r.facts }); }
    case 'openfoam': {
      const text = decodeText(b), base = name.replace(/\.gz$/, ''); if (/^(points|faces|owner|neighbour|boundary)$/.test(base) || ext === 'foam') { try { const r = await (await cases()).foamPart(b, base, sibling); return show([r.grid], { facts: r.facts }); } catch (e) { if (ext === 'foam') throw e; } }
      if (/format\s+binary/.test(text.slice(0, 4000))) throw new Error('This file is one part of an OpenFOAM case and needs the others next to it.'); return { view: { kind: 'text', text, lang: 'cpp' } };
    }
  }
  throw new Error('This is not a mesh.');
};
/** The unpackers speak in fragments, so anything that is not a sentence is said as one. */
const open: Open = async (id, input) => {
  try { return await read(id, input); } catch (e) { const m = e instanceof Error ? e.message : ''; if (/^[A-Z][^\n]*\.$/.test(m)) throw e; throw new Error('This file is damaged, or was not saved whole.', { cause: e }); }
};
export default open;
