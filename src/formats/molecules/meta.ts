import type { Bytes, Meta } from '../../core/types.ts';

/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const d = new TextDecoder('latin1'), T = memo((b: Bytes, n = 65536) => d.decode(b.subarray(0, n))), zipped = (h: Bytes, name: string, e: RegExp) => h[0] === 0x1f && h[1] === 0x8b && e.test(name), first = (s: string, n: number) => s.split(/\r?\n/, n);
const N = '-?\\d+\\.?\\d*(?:[eEdD][-+]?\\d+)?', xyzRow = new RegExp(`^\\s*(?:[A-Z][a-z]?\\d*|[A-Z]{2}|\\d{1,3})\\s+${N}\\s+${N}\\s+${N}(?:\\s|$)`), isXyz = (s: string) => { const l = first(s, 4); return /^\s*\d+\s*$/.test(l[0]) && l.length > 2 && xyzRow.test(l[2]); };
const isSmiles = (h: Bytes, name: string) => { if (!/\.(smi|smiles|can|ism)$/i.test(name)) return false; const s = T(h, 4096), l = s.split(/\r?\n/).map(x => x.trim()).filter(x => x && x[0] !== '#').slice(0, 5); return l.length > 0 && l.every((x, i) => !i && /smiles/i.test(x) || /^[A-Za-z0-9@+\-[\]()=#$:.\/\\%*>~]+$/.test(x.split(/[\s,]/)[0]) && !/^<|-->/.test(x)); };
const poscarish = (s: string) => { const l = first(s, 9); return l.length > 7 && /^\s*-?\d+\.?\d*\s*$/.test(l[1]) && [2, 3, 4].every(i => new RegExp(`^\\s*${N}\\s+${N}\\s+${N}\\s*$`).test(l[i])) && (/^\s*\d+(\s+\d+)*\s*$/.test(l[5]) || /^\s*[A-Z]/.test(l[5]) && /^\s*\d+(\s+\d+)*\s*$/.test(l[6])); };
const cifish = (s: string) => /^\s*(?:#[^\n]*\n\s*)*data_/i.test(s) || /\ndata_/i.test(s);
const g = 'science' as const;
export default [
  { id: 'pdb', name: 'Protein structure', ext: ['pdb', 'ent', 'pdb1', 'brk', 'pdb.gz', 'ent.gz'], group: g, sniff: (h, n) => zipped(h, n, /\.(pdb1?|ent)\.gz$/i) || !/\.(pqr|pdbqt)$/i.test(n) && (/^HEADER .{4,}\d\d-[A-Z]{3}-\d\d/.test(T(h, 80)) || /^(ATOM  |HETATM)[ \d]{5} .{4}.[ A-Z0-9]{3}/m.test(T(h))) },
  { id: 'mmcif', name: 'Protein structure (mmCIF)', ext: ['cif', 'mmcif', 'cif.gz'], group: g, sniff: (h, n) => { if (zipped(h, n, /\.cif\.gz$/i)) return true; const s = T(h); return cifish(s) && /^[ \t]*_(atom_site\.|entry\.id|audit_conform\.dict_name|chem_comp\.|chem_comp_atom\.|struct\.|entity\.)/m.test(s) && !/_atom_site\.fract_x|_atom_site_moment/i.test(s); } },
  { id: 'bcif', name: 'Protein structure (binary CIF)', ext: ['bcif', 'bcif.gz'], group: g, sniff: (h, n) => zipped(h, n, /\.bcif\.gz$/i) || h[0] === 0x83 && /dataBlocks/.test(T(h, 200)) },
  { id: 'mmtf', name: 'Protein structure (MMTF)', ext: ['mmtf', 'mmtf.gz'], group: g, sniff: (h, n) => zipped(h, n, /\.mmtf\.gz$/i) || (h[0] === 0xde || (h[0] & 0xf0) === 0x80) && /mmtfVersion|mmtfProducer|xCoordList/.test(T(h)) },
  { id: 'pdbml', name: 'Protein structure (PDBML)', ext: ['pdbml'], group: g, sniff: h => /<(\w+:)?datablock\b[^>]*pdbml/i.test(T(h, 3000)) },
  { id: 'pdbqt', name: 'Docking structure', ext: ['pdbqt'], group: g, sniff: (h, n) => /\.pdbqt$/i.test(n) && /^(ATOM|HETATM)/m.test(T(h)) },
  { id: 'pqr', name: 'Charged protein structure', ext: ['pqr'], group: g, sniff: (h, n) => /\.pqr$/i.test(n) && /^(ATOM|HETATM)/m.test(T(h)) },
  { id: 'cif', name: 'Crystal structure', ext: ['cif'], group: g, sniff: h => { const s = T(h); return cifish(s) && /_cell[_.]length_a|_atom_site_fract_x|_symmetry_equiv_pos|_atom_site\.fract_x/i.test(s) && !/_atom_site[_.]moment|_space_group[_.]?(symop_)?magn|_atom_site\.Cartn_x|_entry\.id/i.test(s); } },
  { id: 'mcif', name: 'Magnetic structure', ext: ['mcif'], group: g, sniff: h => { const s = T(h); return cifish(s) && /_atom_site[_.]moment|_space_group[_.]?(symop[_.])?magn/i.test(s); } },
  { id: 'mol', name: 'Molecule', ext: ['mol', 'mdl', 'v3000'], group: g, sniff: (h, n) => !/\.(sdf|sd|rxn|rdf)$/i.test(n) && /^[ \d]{6}.{20,}V[23]000/.test(first(T(h, 1000), 5)[3] ?? '') },
  { id: 'sdf', name: 'Set of molecules', ext: ['sdf', 'sd', 'sdf.gz'], group: g, sniff: (h, n) => zipped(h, n, /\.sdf?\.gz$/i) || /^[ \d]{6}.{0,40}V[23]000/.test(first(T(h, 1000), 5)[3] ?? '') && (/\.sdf?$/i.test(n) || /\n\${4}/.test(T(h))) },
  { id: 'rxn', name: 'Chemical reaction', ext: ['rxn'], group: g, magic: [{ is: "'$RXN" }] },
  { id: 'rdfile', name: 'Set of reactions', ext: ['rd'], group: g, sniff: h => /^\$RDFILE/.test(T(h, 10)) },
  { id: 'mol2', name: 'Molecule (Tripos)', ext: ['mol2', 'ml2'], group: g, sniff: h => /^[ \t]*@<TRIPOS>/m.test(T(h)) },
  { id: 'smiles', name: 'Molecules as text', ext: ['smiles', 'smi', 'ism'], group: g, sniff: isSmiles },
  { id: 'inchi', name: 'Chemical identifiers', ext: ['inchi', 'ich'], group: g, sniff: h => /^\s*(\S+[\s,]+)?InChI=1S?\//.test(T(h, 400)) },
  { id: 'cdx', name: 'ChemDraw drawing', ext: ['cdx'], group: g, magic: [{ is: "'VjCD0100" }] },
  { id: 'cdxml', name: 'ChemDraw drawing (XML)', ext: ['cdxml'], group: g, sniff: h => /<CDXML\b/.test(T(h, 4000)) },
  { id: 'cml', name: 'Molecule (CML)', ext: ['cml'], group: g, sniff: h => { const s = T(h, 8000); return /<(\w+:)?(cml|molecule|list)\b/i.test(s) && /xml-cml\.org|<(\w+:)?atomArray\b/.test(s) && !/chemaxon/i.test(s); } },
  { id: 'mrv', name: 'Marvin drawing', ext: ['mrv'], group: g, sniff: h => { const s = T(h, 4000); return /<MDocument\b|chemaxon/i.test(s) && /<(cml|MDocument)\b/.test(s); } },
  { id: 'ket', name: 'Ketcher drawing', ext: ['ket'], group: g, sniff: (h, n) => /^\s*\{\s*"root"\s*:\s*\{\s*"nodes"/.test(T(h, 400)) && (/\.ket$/i.test(n) || /"mol0"|"type"\s*:\s*"molecule"/.test(T(h))) },
  { id: 'cjson', name: 'Molecule (Avogadro)', ext: ['cjson'], group: g, sniff: h => /"chemical ?[jJ]son"/i.test(T(h)) },
  { id: 'mae', name: 'Maestro structure', ext: ['mae', 'maegz', 'mae.gz'], group: g, sniff: (h, n) => zipped(h, n, /\.(maegz|mae\.gz)$/i) || /^\s*(#[^\n]*\n\s*)*\{\s*s_m_m2io_version/.test(T(h, 1000)) },
  { id: 'xyz', name: 'Atoms in space', ext: ['xyz', 'extxyz'], group: g, sniff: h => isXyz(T(h, 4000)) },
  { id: 'tinker-xyz', name: 'Tinker structure', ext: ['txyz'], group: g, sniff: h => { const l = first(T(h, 4000), 4), r = new RegExp(`^\\s*[1-2]\\s+[A-Za-z][\\w*+'-]*\\s+-?\\d+\\.\\d+\\s+-?\\d+\\.\\d+\\s+-?\\d+\\.\\d+\\s+\\d+`); return /^\s*\d+(\s|$)/.test(l[0]) && (r.test(l[1] ?? '') || r.test(l[2] ?? '')); } },
  { id: 'gro', name: 'GROMACS structure', ext: ['gro'], group: g, sniff: h => { const l = first(T(h, 1000), 4); return /^\s*\d+\s*$/.test(l[1] ?? '') && /^[ \d]{5}.{5}.{5}[ \d]{5}\s*-?\d+\.\d+\s*-?\d+\.\d+\s*-?\d+\.\d+/.test(l[2] ?? ''); } },
  { id: 'cube', name: 'Electron cloud', ext: ['cube', 'cub', 'cube.gz'], group: g, sniff: (h, n) => { if (zipped(h, n, /\.cube?\.gz$/i)) return true; const l = first(T(h, 4000), 8), r = new RegExp(`^\\s*-?\\d+\\s+${N}\\s+${N}\\s+${N}`); return l.length > 6 && [2, 3, 4, 5].every(i => r.test(l[i]) && l[i].includes('.')) && [3, 4, 5].some(i => parseInt(l[i]) !== parseInt(l[2]) + i - 2); } },
  { id: 'xsf', name: 'XCrySDen structure', ext: ['xsf', 'axsf'], group: g, sniff: h => /^\s*(ANIMSTEPS|CRYSTAL|SLAB|POLYMER|MOLECULE|PRIMVEC|ATOMS)\b/m.test(T(h, 3000)) && /^\s*(PRIMVEC|PRIMCOORD|ATOMS)\b/m.test(T(h, 6000)) },
  { id: 'poscar', name: 'VASP crystal', ext: ['vasp', 'poscar', 'contcar'], names: ['POSCAR', 'CONTCAR'], group: g, sniff: (h, n) => !/chg|locpot|elfcar|parchg|xdatcar/i.test(n) && poscarish(T(h, 3000)) },
  { id: 'chgcar', name: 'VASP electron cloud', ext: ['chgcar', 'locpot', 'parchg', 'elfcar'], names: ['CHGCAR', 'LOCPOT', 'PARCHG', 'ELFCAR', 'CHG'], group: g, sniff: (h, n) => /chg|locpot|elfcar/i.test(n) && poscarish(T(h, 3000)) },
  { id: 'xdatcar', name: 'VASP trajectory', ext: ['xdatcar'], names: ['XDATCAR'], group: g, sniff: h => { const s = T(h, 6000); return poscarish(s) && /^\s*Direct configuration=/m.test(s); } },
  { id: 'gaussian-in', name: 'Gaussian input', ext: ['gjf', 'gau'], group: g, sniff: (h, n) => { const s = T(h, 3000); return /\.(gjf|com|gau)$/i.test(n) && /^\s*([%!][^\n]*\n\s*)*#/.test(s); } },
  { id: 'gaussian-log', name: 'Gaussian result', ext: [], group: g, sniff: h => /Entering Gaussian System|This is part of the Gaussian|Gaussian, Inc\./.test(T(h)) },
  { id: 'gaussian-fchk', name: 'Gaussian checkpoint', ext: ['fchk', 'fch'], group: g, sniff: h => /^Number of atoms +I +\d+/m.test(T(h, 3000)) },
  { id: 'orca', name: 'ORCA result', ext: [], group: g, sniff: h => /\* O +R +C +A \*/.test(T(h, 8000)) },
  { id: 'gamess', name: 'GAMESS result', ext: [], group: g, sniff: h => /GAMESS VERSION/.test(T(h, 12000)) },
  { id: 'qchem', name: 'Q-Chem result', ext: [], group: g, sniff: h => /Welcome to Q-Chem|Q-Chem, Inc\./.test(T(h, 20000)) },
  { id: 'espresso', name: 'Quantum ESPRESSO result', ext: ['pwo'], group: g, sniff: h => /Program PWSCF/.test(T(h, 6000)) },
  { id: 'molden', name: 'Molden file', ext: ['molden'], group: g, sniff: h => /^\s*\[Molden Format\]/i.test(T(h, 400)) },
  { id: 'prmtop', name: 'Amber topology', ext: ['prmtop', 'parm7'], group: g, sniff: h => /^%VERSION[^\n]*\n(%FLAG TITLE|%FLAG CTITLE)/.test(T(h, 400)) },
  { id: 'inpcrd', name: 'Amber coordinates', ext: ['inpcrd', 'rst7', 'restrt'], group: g, sniff: h => { const l = first(T(h, 1000), 4); return /^\s*\d+(\s+[-+.\dEe]+)*\s*$/.test(l[1] ?? '') && /^([ -]{1,4}\d+\.\d{7}){3,6}\s*$/.test(l[2] ?? ''); } },
  { id: 'charmm-crd', name: 'CHARMM coordinates', ext: ['cor'], group: g, sniff: h => { const l = T(h, 6000).split(/\r?\n/), i = l.findIndex(x => x[0] !== '*'); return /^\s*\d+(\s+EXT)?\s*$/.test(l[i] ?? '') && /^\s*1\s+1\s+\S+\s+\S+\s+-?\d+\.\d+\s*-?\d+\.\d+/.test(l[i + 1] ?? ''); } },
  { id: 'psf', name: 'CHARMM topology', ext: ['psf'], group: g, sniff: h => /^PSF\b/.test(T(h, 10)) && /!NTITLE|!NATOM/.test(T(h, 6000)) },
  { id: 'xsd-structure', name: 'Materials Studio structure', ext: [], group: g, sniff: h => /<XSD\b/.test(T(h, 2000)) && /<AtomisticTreeRoot|<Atom3d|<SymmetrySystem/.test(T(h)) },
  { id: 'shelx', name: 'SHELX crystal', ext: ['res', 'ins'], group: g, sniff: h => { const s = T(h); return /^TITL/m.test(s) && /^CELL\s+[\d.]+\s+[\d.]+\s+[\d.]+/m.test(s); } },
  { id: 'cssr', name: 'Crystal structure (CSSR)', ext: ['cssr'], group: g },
  { id: 'castep-cell', name: 'CASTEP crystal', ext: ['cell'], group: g, sniff: h => /%BLOCK\s+(LATTICE_(CART|ABC)|POSITIONS_(FRAC|ABS))/i.test(T(h)) },
  { id: 'aims', name: 'FHI-aims structure', ext: [], names: ['geometry.in'], group: g, sniff: h => /^\s*atom(_frac)?\s+-?[\d.]+\s+-?[\d.]+\s+-?[\d.]+\s+[A-Z]/m.test(T(h, 6000)) },
  { id: 'biosym-car', name: 'Biosym structure', ext: ['car'], group: g, magic: [{ is: "'!BIOSYM archive" }] },
  { id: 'hin', name: 'HyperChem molecule', ext: ['hin'], group: g, sniff: h => /^mol \d+/m.test(T(h, 6000)) && /^atom \d+ /m.test(T(h, 6000)) },
  { id: 'lammps-data', name: 'LAMMPS structure', ext: ['lmp', 'lammps'], group: g, sniff: h => { const s = T(h, 6000); return /^\s*\d+\s+atoms/m.test(s) && /xlo\s+xhi/.test(s); } },
] satisfies Meta[];
