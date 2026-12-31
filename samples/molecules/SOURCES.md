# Where the samples come from

Protein Data Bank, https://www.rcsb.org, CC0: dna.pdb (1BNA), haemoglobin.pdb.gz (4HHB), green-fluorescent-protein.cif (1EMA), potassium-channel.bcif (1BL8), designed-helix.xml (1AL1), vitamin-b12.cif (chemical component B12).

NGL Viewer test data, https://github.com/nglviewer/ngl, MIT: ferredoxin.mmtf (1BLU), crambin.gro, ala3.psf, adrenalin.mol2.

pymatgen test files, https://github.com/materialsproject/pymatgen (v2022.0.17), MIT: buckyball.xyz, edingtonite.cssr, garnet.cif, gadolinium-boride.mcif, lithium-conductor.cif, molecule-density.cube.gz, nickel-oxide.mcif, silicon.pwscf.out.

cclib test data, https://github.com/cclib/cclib, BSD-3-Clause: divinylbenzene-gaussian.log, divinylbenzene-orca.out, divinylbenzene-qchem.out.

RDKit test data, https://github.com/rdkit/rdkit, BSD-3-Clause: aspirin-synthesis.mrv, marvin01.mrv, beta-cypermethrin.cdxml, rxn1.cdxml, ring-stereo1.cdx.

Indigo test data, https://github.com/epam/Indigo, Apache-2.0: bonds.cdx, test-multi.cdx.

maeparser test data, https://github.com/schrodinger/maeparser, MIT: formic-acid.mae.

## Made for the test

Written by other programs, from Protein Data Bank coordinates (CC0) or textbook cells:

- RDKit: paclitaxel.mol, paclitaxel-v3000.mol, medicine-cabinet.sdf, kitchen.inchi, aspirin.rxn, two-reactions.rdf. medicine-cabinet.smi is the list they start from.
- Open Babel: atp.pdbqt, caffeine.cml, caffeine.gjf, caffeine.hin, caffeine.txyz, paclitaxel.mol2.
- ASE: XDATCAR, diamond.xsf, geometry.in, nanotube.data, nanotube.xyz, perovskite.vasp, quartz.cif, quartz.res, rutile.xsd, salt.extxyz, spinel.cell.

Written by small scripts from the format descriptions, not with this project's readers:

- caffeine.car, caffeine.cjson, caffeine.inpcrd, caffeine.prmtop, crambin.crd (1CRN), penicillin.ket, ubiquitin.pqr (1UBQ, formal charges only).
- divinylbenzene.fchk, divinylbenzene.molden: the numbers of divinylbenzene-orca.out.
- buckyball-orbital.cube: a molecular orbital by the Hückel method.
- diamond.chgcar: a model density, not a calculation.

Larger files, fetched only for the tests, are listed in remote.json with their licences.

Names, folders and addresses of the people who saved these files were blanked in these copies.

## Original conformance drawings (MIT)

`haloalkene.ket` and `haloalkene.mol` are hand-written Ketcher and MDL V2000
drawings of Cl–CH=CH–C(Br)(F)–C≡N. Both use the same original coordinates.
The alkene geometry is unspecified (crossed double bond). The solid wedge
to Br and hashed wedge to F both start at the tetrahedral carbon.
