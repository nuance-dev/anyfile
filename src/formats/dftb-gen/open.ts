import type { Open, View } from '../../core/types.ts';
import { formula, inverse, lines, lower, number, place, words, type Atom, type V3 } from '../molecules/model.ts';
import { frame, solid } from '../molecules/solid.ts';

function vector(fields: string[]): V3 {
  const values = fields.map(s => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[ed][+-]?\d+)?$/i.test(s) ? Number(s.replace(/[dD]/, 'e')) : NaN);
  if (values.length !== 3 || !values.every(x => Math.abs(x) <= 1e5)) throw new Error('Invalid GEN coordinates.');
  return values as V3;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('This GEN geometry is too large.');
  const source = lines(new TextDecoder().decode(bytes));
  function next() {
    for (let row = source.next(); !row.done; row = source.next()) {
      if (row.value.length > 4096) throw new Error('A GEN record is too long.');
      const fields = words(row.value.split('#', 1)[0]);
      if (fields.length) return fields;
    }
    return [];
  }
  const header = next(), n = Number(header[0]), mode = header[1]?.toUpperCase();
  if (header.length !== 2 || !/^\d+$/.test(header[0]) || n < 1 || n > 4096 || !/^[CSF]$/.test(mode))
    throw new Error('Expected a GEN cluster or supercell with up to 4096 atoms.');
  const types = next().map(s => s[0].toUpperCase() + s.slice(1).toLowerCase());
  if (!types.length || types.length > 118 || types.some(s => !number(s))) throw new Error('Invalid GEN element list.');

  const sites: { index: number; el: string; xyz: V3 }[] = [];
  for (let i = 0; i < n; i++) {
    const [index, type, ...xyz] = next();
    if (!/^\d+$/.test(index) || !Number.isSafeInteger(+index) || !/^\d+$/.test(type) || !types[+type - 1]) throw new Error('Invalid GEN atom record.');
    sites.push({ index: +index, el: types[+type - 1], xyz: vector(xyz) });
  }

  const fractional = mode === 'F', cell: V3[] = [];
  const facts: Record<string, string | number> = {
    Geometry: mode === 'C' ? 'Cluster' : 'Periodic supercell', Coordinates: fractional ? 'Fractional' : 'Cartesian (Å)',
    Atoms: n, Formula: lower(formula(sites.map(s => s.el))),
  };
  if (mode !== 'C') {
    // The DFTB+ input reader ignores the origin record. Keep it visible in the facts.
    const origin = vector(next());
    if (origin.some(Boolean)) facts.Origin = origin.join(', ') + ' Å (ignored by DFTB+)';
    for (let i = 0; i < 3; i++) cell.push(vector(next()));
    inverse(cell); // Reject a singular basis before rendering.
    facts.Cell = cell.map(v => +Math.hypot(...v).toFixed(4)).join(' × ') + ' Å';
  }
  if (next().length) throw new Error('Unexpected records after the GEN geometry.');

  const atoms: Atom[] = sites.map(({ el, xyz }) => {
    const [x, y, z] = fractional ? place(xyz, cell) : xyz;
    if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 1e5) throw new Error('GEN coordinates are too large.');
    return { el, x, y, z };
  });
  const axes = ['x (Å)', 'y (Å)', 'z (Å)'];
  const table: Extract<View, { kind: 'table' }> = { kind: 'table', sheets: [{
    name: 'Sites', header: true, rows: [
      ['Atom', 'Element', ...(fractional ? ['a', 'b', 'c'] : []), ...axes],
      ...atoms.map(({ el, x, y, z }, i) => [sites[i].index, el, ...(fractional ? sites[i].xyz : []), x, y, z]),
    ],
  }] };
  if (cell.length) table.sheets.push({ name: 'Lattice', header: true, rows: [
    ['Vector', ...axes], ...cell.map((v, i) => ['abc'[i], ...v]),
  ] });
  // Draw exactly the listed sites. GEN carries no bond or symmetry records.
  const view: View = cell.length
    ? { kind: 'mesh', up: 'z', meshes: [...solid(atoms, [], { balls: 1.35 }), frame(cell)] }
    : { kind: 'molecule', atoms };
  return { view, facts, also: [{ name: 'Coordinates', view: table }] };
};
export default open;
