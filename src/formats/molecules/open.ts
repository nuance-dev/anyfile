import type { Open } from '../../core/types.ts';
import { decodeText, inflate } from '../../core/bytes.ts';
import { split, tidy } from './model.ts';

const need = (n: number) => { if (n > 5e8) throw new Error('This file is too large to open.'); };
const read: Open = async (id, input) => {
  let b = input.bytes; if (b[0] === 0x1f && b[1] === 0x8b) { b = await inflate(b, 'gzip'); input = { ...input, bytes: b, name: input.name.replace(/\.gz$/i, '') }; } need(b.length); const text = () => decodeText(b), sim = () => import('./sim.ts'), chem = () => import('./chem.ts'), done = async (m: Parameters<Awaited<ReturnType<typeof sim>>['out']>[0]) => (await sim()).out(m);
  switch (id) {
    case 'pdb': case 'pdbqt': case 'pqr': { const m = (await import('./bio.ts')).pdb(text(), id); if (id === 'pdbqt' && m.atoms.length < 500 && !m.bonds) m.bonds = (await sim()).near(m.atoms); return done(m); }
    case 'mmcif': case 'bcif': { const { textCif, binaryCif } = await import('./cif.ts'), c = id === 'bcif' ? binaryCif(b) : textCif(text()); const bio = await import('./bio.ts'); if (!c.data.has('atom_site') && !c.data.has('chem_comp_atom') && id === 'mmcif' && c.blocks > 1) return done(bio.mmcif(textCif(text(), c.blocks - 1))); return done(bio.mmcif(c)); }
    case 'mmtf': return done((await import('./bio.ts')).mmtf(b)); case 'pdbml': return done((await import('./bio.ts')).pdbml(text()));
    case 'cif': case 'mcif': { const { textCif } = await import('./cif.ts'), { smallCif } = await import('./crystal.ts'), s = text(); let first = textCif(s); for (let i = 1; i < Math.min(first.blocks, 20) && !first.data.get('')?.col('_atom_site_fract_x') && !first.data.get('atom_site')?.col('fract_x'); i++) { const n = textCif(s, i); if (n.data.get('')?.col('_atom_site_fract_x') || n.data.get('atom_site')?.col('fract_x')) first = { ...n, blocks: first.blocks }; } const m = smallCif(first); if (id === 'mcif') m.lattice ??= 'Atoms'; return done(m); }
    case 'mol': { const c = await chem(), { g } = c.molfile(split(text())); return c.present([g]); } case 'sdf': { const c = await chem(), { gs, total } = c.sdf(text()); return c.present(gs, { total }); }
    case 'rxn': { const c = await chem(); return c.reactions([c.rxn(split(text()))]); } case 'rdfile': { const c = await chem(), r = c.rdfile(text()); return c.reactions(r.steps, r.gs); }
    case 'mol2': case 'mae': { const c = await chem(), r = c[id](text()); return r.gs.length === 1 && r.atoms[0].some(a => a.ca) && r.gs[0].atoms.length > 200 ? done({ atoms: r.atoms[0], facts: { Name: tidy(r.gs[0].name) } }) : c.present(r.gs, { atoms: r.atoms }); }
    case 'smiles': return (await chem()).smiles(text()); case 'inchi': return (await import('./inchi.ts')).inchi(text());
    case 'cdx': { const c = await import('./chemdraw.ts'); return c.chemdraw(c.cdxTree(b)); } case 'cdxml': return (await import('./chemdraw.ts')).cdxml(text());
    case 'cml': case 'mrv': { const c = await chem(), r = c.cml(text()); return r.steps.length ? c.reactions(r.steps) : c.present(r.gs); } case 'cjson': { const c = await chem(); return c.present([c.cjson(text())]); } case 'ket': { const c = await chem(); return c.present(c.ket(text())); }
  }
  const s = await sim(), t = text(); switch (id) {
    case 'xyz': return s.out(s.xyz(t)); case 'tinker-xyz': return s.out(s.tinker(t)); case 'gro': return s.out(s.gro(t)); case 'charmm-crd': return s.out(s.charmm(t)); case 'prmtop': case 'inpcrd': case 'psf': return s.topology(id, input, t);
    case 'cube': return s.cube(t); case 'xsf': return s.xsf(t); case 'chgcar': return s.chgcar(t, input.name); case 'poscar': return s.out((await import('./crystal.ts')).poscar(split(t), input.name).m); case 'xdatcar': return s.out(s.xdatcar(t, input.name));
    case 'gaussian-in': return s.out(s.gaussianIn(t)); case 'gaussian-log': case 'orca': case 'gamess': case 'qchem': return s.output(id, t); case 'espresso': return s.out(s.espresso(t)); case 'gaussian-fchk': return s.out(s.fchk(t)); case 'molden': return s.out(s.molden(t));
    case 'shelx': return s.out((await import('./crystal.ts')).shelx(t)); case 'cssr': return s.out(s.cssr(t)); case 'castep-cell': return s.out(s.castep(t)); case 'aims': return s.out(s.aims(t)); case 'biosym-car': return s.out(s.car(t)); case 'hin': return s.out(s.hin(t)); case 'lammps-data': return s.out(s.lammps(t)); case 'xsd-structure': return s.out(s.xsd(t));
  }
  throw new Error('This kind of file is not known.');
};
/** What a parser stumbles over is no news to anyone; only whole sentences get through. */
const open: Open = async (id, input) => { try { return await read(id, input); } catch (e) { const m = e instanceof Error ? e.message : ''; throw new Error(/^[A-Z][^{}\[\]"]* [^{}\[\]"]*\.$/.test(m) ? m : 'This file is damaged.', { cause: e }); } };
export default open;
