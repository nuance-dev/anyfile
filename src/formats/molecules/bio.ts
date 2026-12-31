import { Reader, Xml } from '../../core/bytes.ts';
import { AMINO, box, byNumber, calm, el, fl, fromName, lines, num, tidy, type Atom, type Bond, type Mol } from './model.ts';
import { unpack, type Cif } from './cif.ts';

const LIMIT = 300000;
/** Above a few hundred thousand atoms one point a residue tells the same shape. */
function lighten(m: Mol): Mol {
  if (m.atoms.length <= LIMIT) return m; const n = m.atoms.length, k = m.atoms.filter(a => a.ca || a.el === 'P'); if (k.length < n / 60) return m;
  return { ...m, atoms: k, bonds: undefined, ribbon: false, facts: { ...m.facts, Shown: 'One point for each residue' } };
}
const chains = (a: Atom[]) => { const s = new Set<string>(); for (const x of a) if (x.ca || x.el === 'P') s.add(x.chain ?? ''); return s.size || undefined; };
const METHOD: Record<string, string> = { 'X-RAY DIFFRACTION': 'X-ray diffraction', 'ELECTRON MICROSCOPY': 'Electron microscopy', 'SOLUTION NMR': 'NMR in solution', 'SOLID-STATE NMR': 'Solid-state NMR', 'NEUTRON DIFFRACTION': 'Neutron diffraction', 'ELECTRON CRYSTALLOGRAPHY': 'Electron diffraction', 'THEORETICAL MODEL': 'Predicted' };
const method = (s?: string) => { const t = tidy(s); return t && (METHOD[t.toUpperCase().split(';')[0].trim()] ?? calm(t)); };

export function pdb(s: string, kind: 'pdb' | 'pdbqt' | 'pqr'): Mol {
  const atoms: Atom[] = [], at = new Map<number, number>(), links: Bond[] = []; let models = 0, title = '', how = '', res = '', done = false, ligand = kind === 'pdbqt', stacked = false; const alt = new Map<string, string>(), seen = new Set<string>();
  for (const l of lines(s)) {
    const r = l.slice(0, 6);
    if (r === 'ATOM  ' || r === 'HETATM' || kind === 'pqr' && /^(ATOM|HETATM)/.test(l)) {
      if (done) continue; let name: string, rn: string, ch: string, no: string, x: number, y: number, z: number, e = '', serial = 0, a = ' ';
      if (kind === 'pqr') { const w = l.trim().split(/\s+/), n = w.length; if (n < 9) continue; serial = +w[1]; name = w[2]; rn = w[3]; [x, y, z] = [w[n - 5], w[n - 4], w[n - 3]].map(Number); no = w[n - 6]; ch = n > 10 ? w[4] : ''; if (!Number.isFinite(x + y + z)) { x = +l.slice(30, 38); y = +l.slice(38, 46); z = +l.slice(46, 54); } }
      else { serial = parseInt(l.slice(6, 11)); name = l.slice(12, 16); a = l[16] ?? ' '; rn = l.slice(17, 21).trim(); ch = l[21]?.trim() || l.slice(72, 76).trim(); no = l.slice(22, 27).trim(); x = parseFloat(l.slice(30, 38)); y = parseFloat(l.slice(38, 46)); z = parseFloat(l.slice(46, 54)); }
      if (!Number.isFinite(x + y + z)) continue; const nm = name.trim(), key = `${ch}|${no}|${rn}`;
      if (a !== ' ') { const k = `${ch}|${no}`, w = alt.get(k); if (w === undefined) alt.set(k, a); else if (w !== a) continue; }
      if (kind === 'pdbqt') { const t = l.slice(77).trim(); e = t === 'A' || t === 'G' || t === 'J' || t === 'Q' ? 'C' : /^(HD|HS|H)$/.test(t) ? 'H' : /^(NA|NS|N)$/.test(t) ? 'N' : /^(OA|OS|W|O)$/.test(t) ? 'O' : t === 'SA' ? 'S' : el(t); } else if (kind === 'pdb') { const t = l.slice(76, 78).trim(); if (t && !/\d/.test(t)) e = el(t); }
      if (!e) e = kind === 'pqr' || name[0] === ' ' || /^\d/.test(name) || AMINO.has(rn) || nm.length > 3 ? fromName(nm, rn) : (el(name.slice(0, 2)).length === 2 ? el(name.slice(0, 2)) : fromName(nm, rn));
      if (!e || e === 'X') { if (/^(EP|LP|M|MW|Du)/i.test(nm)) continue; e = fromName(nm, rn); } if (Number.isFinite(serial)) at.set(serial, atoms.length); if (AMINO.has(rn)) ligand = false;
      atoms.push({ el: e || 'X', x, y, z, chain: ch, res: no ? `${rn} ${no}` : rn, ca: nm === 'CA' && e === 'C' }); if (atoms.length > 1.2e7) throw new Error('Too many atoms to draw.'); void key;
    } else if (r === 'MODEL ') { models++; if (atoms.length) done = true; } else if (r === 'ENDMDL') { if (!models) models = 1; done = true; }
    else if (r === 'TITLE ' && !done) title += l.slice(10, 80); else if (r === 'EXPDTA') how ||= l.slice(10, 80); else if (l.startsWith('REMARK   2 RESOLUTION.')) res = l.slice(22, 31).trim();
    else if (r === 'CONECT') { const a = at.get(parseInt(l.slice(6, 11))); if (a !== undefined) for (let p = 11; p < 31; p += 5) { const t = l.slice(p, p + 5).trim(); if (!t) break; const b = at.get(+t); if (b === undefined || b === a) continue; const k = a < b ? `${a},${b}` : `${b},${a}`; if (a < b && !seen.has(k)) { seen.add(k); links.push([a, b, 1]); } else if (a < b) { const q = links.find(q => q[0] === a && q[1] === b)!; if (!q[2] || q[2] < 3) { q[2] = (q[2] ?? 1) + 1; stacked = true; } } } }
  }
  if (!atoms.length) throw new Error('There are no atoms in this file.'); void ligand; void stacked;
  // Written-out bonds count only when they cover everything: most files list just the unusual ones.
  const heavy = atoms.length, joined = new Set<number>(); for (const [a, b] of links) { joined.add(a); joined.add(b); } const full = links.length && joined.size > heavy * .95 && heavy < 2000 && !atoms.some(a => a.ca);
  return lighten({ atoms, bonds: full ? links : undefined, facts: { Title: calm(tidy(title)), Atoms: num(atoms.length), Chains: chains(atoms), [kind === 'pdbqt' ? 'Poses' : 'Models']: models > 1 ? models : undefined, Method: method(how), Resolution: +res ? `${+res} Å` : undefined } });
}

export function mmcif(c: { name: string; data: Cif }): Mol {
  const d = c.data, t = d.get('atom_site'), one = (cat: string, f: string) => { const v = d.get(cat)?.col(f)?.[0]; return v === undefined ? undefined : tidy(String(v)); };
  if (!t || !t.col('cartn_x')) return component(c);
  const X = t.col('cartn_x')!, Y = t.col('cartn_y')!, Z = t.col('cartn_z')!, E = t.col('type_symbol'), A = t.col('label_atom_id') ?? t.col('auth_atom_id'), AC = t.col('auth_asym_id') ?? t.col('label_asym_id'), R = t.col('auth_comp_id') ?? t.col('label_comp_id'), S = t.col('auth_seq_id') ?? t.col('label_seq_id'), I = t.col('pdbx_pdb_ins_code'), L = t.col('label_alt_id'), M = t.col('pdbx_pdb_model_num');
  const atoms: Atom[] = [], n = X.length, first = M?.[0], alt = new Map<string, string>(), models = new Set<string | number>(), empty = (v: unknown) => v === undefined || v === '' || v === '.' || v === '?'; let was = '', wasKey = '';
  if (n > 1.2e7) throw new Error('Too many atoms to draw.');
  for (let i = 0; i < n; i++) {
    if (M && M[i] !== first) { models.add(M[i]); continue; } const x = +X[i], y = +Y[i], z = +Z[i]; if (!Number.isFinite(x + y + z)) continue; const ch = AC ? String(AC[i]) : '', rn = R ? String(R[i]) : '', no = S && !empty(S[i]) ? `${S[i]}${I && !empty(I[i]) ? I[i] : ''}` : '';
    if (L && !empty(L[i])) { const k = `${ch}|${no}`, a = String(L[i]), w = alt.get(k); if (w === undefined) alt.set(k, a); else if (w !== a) continue; }
    const key = rn + ' ' + no; if (key !== wasKey) { wasKey = key; was = no ? key : rn; } const nm = A ? String(A[i]) : '', e = (E && !empty(E[i]) ? el(String(E[i])) : '') || fromName(nm, rn) || 'X'; atoms.push({ el: e, x, y, z, chain: ch, res: was, ca: nm === 'CA' && e === 'C' });
  }
  if (!atoms.length) throw new Error('There are no atoms in this file.'); const r = +(one('refine', 'ls_d_res_high') ?? '') || +(one('em_3d_reconstruction', 'resolution') ?? '');
  return lighten({ atoms, facts: { Title: calm(one('struct', 'title')), Atoms: num(atoms.length), Chains: chains(atoms), Models: models.size ? models.size + 1 : undefined, Method: method(one('exptl', 'method')), Resolution: r ? `${+r.toFixed(2)} Å` : undefined } });
}

/** One building block from the chemical dictionary: its atoms, and bonds with their order. */
function component({ data }: { data: Cif }): Mol {
  const a = data.get('chem_comp_atom'), b = data.get('chem_comp_bond'); if (!a) throw new Error('There are no atoms in this file.');
  const sets = [['pdbx_model_cartn_x_ideal', 'pdbx_model_cartn_y_ideal', 'pdbx_model_cartn_z_ideal'], ['model_cartn_x', 'model_cartn_y', 'model_cartn_z'], ['x', 'y', 'z']].map(s => s.map(k => a.col(k))).filter(s => s.every(Boolean)) as ArrayLike<string | number>[][], whole = sets.filter(s => s.every(c => Array.from(c).every(v => v !== '' && Number.isFinite(+v)))); if (!whole.length) throw new Error('This file names atoms but does not say where they are.');
  const id = a.col('atom_id')!, sy = a.col('type_symbol')!, at = new Map(Array.from(id, (v, i) => [String(v), i])), p0 = b?.col('atom_id_1'), q0 = b?.col('atom_id_2');
  // The tidied places are the nicer ones, but now and then an atom in them has flown off.
  const far = (s: ArrayLike<string | number>[]) => p0 && q0 ? Array.from(p0, (v, i) => { const x = at.get(String(v)), y = at.get(String(q0[i])); return x === undefined || y === undefined ? 0 : Math.hypot(...s.map(c => +c[x] - +c[y])); }).reduce((m, d) => Math.max(m, d), 0) : 0, ok = whole.find(s => far(s) < 3.2) ?? whole[0];
  const first = a.col('comp_id'), atoms = Array.from(id, (_, i) => ({ el: el(String(sy[i])) || 'X', x: +ok[0][i], y: +ok[1][i], z: +ok[2][i] })).filter((_, i) => !first || first[i] === first[0]), O: Record<string, number> = { sing: 1, doub: 2, trip: 3, arom: 4, delo: 4, single: 1, double: 2, triple: 3, aromatic: 4, deloc: 4 };
  const bonds: Bond[] = []; if (b) { const p = b.col('atom_id_1')!, q = b.col('atom_id_2')!, o = b.col('value_order') ?? b.col('type'); for (let i = 0; i < b.n; i++) { const x = at.get(String(p[i])), y = at.get(String(q[i])); if (x !== undefined && y !== undefined && x < atoms.length && y < atoms.length) bonds.push([x, y, O[String(o?.[i] ?? '').toLowerCase()] ?? 1]); } }
  return { atoms, bonds: bonds.length ? bonds : undefined, facts: { Name: calm(tidy(String(data.get('chem_comp')?.col('name')?.[0] ?? ''))) } };
}

export function mmtf(b: Uint8Array): Mol {
  const f = unpack(b), get = (k: string): ArrayLike<any> | undefined => f[k] === undefined ? undefined : f[k] instanceof Uint8Array ? column(f[k]) : f[k], X = get('xCoordList'), Y = get('yCoordList'), Z = get('zCoordList'), T = get('groupTypeList'), G = f.groupList as any[], id = get('groupIdList'), ins = get('insCodeList'), alt = get('altLocList'), cn = get('chainNameList') ?? get('chainIdList');
  if (!X || !Y || !Z || !T || !Array.isArray(G) || !cn) throw new Error('There are no atoms in this file.'); const atoms: Atom[] = [], per = f.groupsPerChain as number[], cpm = (f.chainsPerModel as number[]) ?? [per.length]; let g = 0, i = 0;
  for (let c = 0; c < Math.min(cpm[0], per.length); c++) for (let k = 0; k < per[c] && g < T.length; k++, g++) { const t = G[T[g]]; if (!t) throw new Error('This file is damaged.'); const res = `${t.groupName} ${id?.[g] ?? ''}${ins?.[g] ?? ''}`; let first = ''; for (let a = 0; a < t.atomNameList.length; a++, i++) { const l = alt?.[i] || ''; if (l) { first ||= l; if (l !== first) continue; } const x = X[i], y = Y[i], z = Z[i]; if (x === undefined || !Number.isFinite(x + y + z)) continue; const nm = t.atomNameList[a], e = el(t.elementList?.[a] ?? '') || fromName(nm, t.groupName) || 'X'; atoms.push({ el: e, x, y, z, chain: cn[c], res, ca: nm === 'CA' && e === 'C' }); } }
  if (!atoms.length) throw new Error('There are no atoms in this file.');
  return lighten({ atoms, facts: { Title: calm(tidy(f.title)), Atoms: num(atoms.length), Chains: chains(atoms), Models: cpm.length > 1 ? cpm.length : undefined, Method: method(f.experimentalMethods?.[0]), Resolution: f.resolution ? `${+(+f.resolution).toFixed(2)} Å` : undefined } });
}
function column(b: Uint8Array): ArrayLike<any> {
  const r = new Reader(b, false), kind = r.i32(), n = r.i32(), q = r.i32(), left = r.left; if (n < 0 || n > 6e7) throw new Error('This file is damaged.');
  const ints = (w: 1 | 2 | 4, m = left / w | 0) => { const o = new Int32Array(m); for (let i = 0; i < m; i++) o[i] = w === 1 ? r.i8() : w === 2 ? r.i16() : r.i32(); return o; }, run = (x: Int32Array) => { const o = new Int32Array(n); let p = 0; for (let i = 0; i + 1 < x.length; i += 2) { const e = Math.min(n, p + Math.max(0, x[i + 1])); o.fill(x[i], p, e); p = e; } return o; }, delta = (x: Int32Array) => { for (let i = 1; i < x.length; i++) x[i] += x[i - 1]; return x; }, whole = (x: Int32Array, hi: number) => { const o = new Int32Array(n); let k = 0; for (let i = 0; i < n && k < x.length; i++) { let a = 0; while (x[k] === hi || x[k] === -hi - 1) a += x[k++]; o[i] = a + (x[k++] ?? 0); } return o; }, div = (x: Int32Array) => Float32Array.from(x, v => v / q);
  switch (kind) { case 1: return Float32Array.from({ length: Math.min(n, left >> 2) }, () => r.f32()); case 2: return ints(1); case 3: return ints(2); case 4: return ints(4); case 5: return Array.from({ length: Math.min(n, left / Math.max(1, q) | 0) }, () => r.text(q)); case 6: return Array.from(run(ints(4)), c => c ? String.fromCharCode(c) : ''); case 7: return run(ints(4)); case 8: return delta(run(ints(4))); case 9: return div(run(ints(4))); case 10: return div(delta(whole(ints(2), 32767))); case 11: return div(ints(2)); case 12: return div(whole(ints(2), 32767)); case 13: return div(whole(ints(1), 127)); case 14: return whole(ints(2), 32767); case 15: return whole(ints(1), 127); }
  throw new Error('This file is packed in a way that is not known.');
}

/** The same archive written as XML. */
export function pdbml(s: string): Mol {
  const atoms: Atom[] = [], cut = s.indexOf(':atom_siteCategory>'), end = s.indexOf(':atom_siteCategory>', cut + 9), re = /<(?:\w+:)?atom_site id="[^"]*">([\s\S]*?)<\/(?:\w+:)?atom_site>/g; if (cut < 0) throw new Error('There are no atoms in this file.'); re.lastIndex = cut; let m: RegExpExecArray | null, first = '', more = new Set<string>(); const alt = new Map<string, string>();
  while ((m = re.exec(s)) && (end < 0 || m.index < end)) { const f: Record<string, string> = {}; for (const x of m[1].matchAll(/<(?:\w+:)?(\w+)>([^<]*)</g)) f[x[1]] = x[2]; const md = f.pdbx_PDB_model_num ?? ''; first ||= md; if (md !== first) { more.add(md); continue; } const ch = f.auth_asym_id ?? f.label_asym_id ?? '', rn = f.auth_comp_id ?? f.label_comp_id ?? '', no = (f.auth_seq_id ?? '') + (f.pdbx_PDB_ins_code ?? ''); if (f.label_alt_id) { const k = `${ch}|${no}`, w = alt.get(k); if (w === undefined) alt.set(k, f.label_alt_id); else if (w !== f.label_alt_id) continue; } const nm = f.label_atom_id ?? f.auth_atom_id ?? '', e = el(f.type_symbol ?? '') || fromName(nm, rn) || 'X', x = fl(f.Cartn_x), y = fl(f.Cartn_y), z = fl(f.Cartn_z); if (Number.isFinite(x + y + z)) atoms.push({ el: e, x, y, z, chain: ch, res: `${rn} ${no}`, ca: nm === 'CA' && e === 'C' }); }
  if (!atoms.length) throw new Error('There are no atoms in this file.'); const t = /<(?:\w+:)?struct entry_id[^>]*>[\s\S]*?<(?:\w+:)?title>([^<]*)</.exec(s); return lighten({ atoms, facts: { Title: calm(tidy(t ? Xml.parse(`<a>${t[1]}</a>`).text : '')), Atoms: num(atoms.length), Chains: chains(atoms), Models: more.size ? more.size + 1 : undefined } });
}
export { byNumber, box };
