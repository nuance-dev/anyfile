import { box, cov, el, fl, formula, inverse, lower, number, place, tidy, title as tidied, type Atom, type Bond, type Mol, type V3 } from './model.ts';
import type { Cif } from './cif.ts';
import { frame, solid, type Arrow } from './solid.ts';

export interface Site { el: string; f: V3; m?: V3; w?: number }   // f: fractions of the cell; m: magnetic moment along its edges; w: how often the place is taken
export interface Op { r: number[]; t: V3; flip?: number }
const METAL = (e: string) => { const n = number(e); return !(n <= 2 || n >= 5 && n <= 10 || n >= 14 && n <= 18 || n >= 32 && n <= 36 || n >= 51 && n <= 54 || n === 85 || n === 86); };
const wrap = (x: number) => { const y = x - Math.floor(x); return y > 1 - 1e-5 ? 0 : y; }, add = (a: V3, b: ArrayLike<number>): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], key = (a: ArrayLike<number>) => `${a[0]},${a[1]},${a[2]}`;
export const SAME: Op = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

/** "-x+1/2, y, z" and the like. */
export function op(s: string): Op | null {
  const p = s.toLowerCase().replace(/['"\s]/g, '').split(','); if (p.length < 3) return null; const r: number[] = [], t: number[] = [];
  for (let i = 0; i < 3; i++) { const row = [0, 0, 0]; let sum = 0; for (const m of p[i].matchAll(/([+-]?)(?:(\d*\.?\d+)(?:\/(\d+))?\*?)?([xyz])?/g)) { if (!m[0] || m[0] === '+' || m[0] === '-') continue; const v = (m[1] === '-' ? -1 : 1) * (m[2] ? +m[2] / (m[3] ? +m[3] : 1) : 1); if (m[4]) row['xyz'.indexOf(m[4])] += v; else sum += v; } r.push(...row); t.push(sum); }
  return r.every(Number.isFinite) && t.every(Number.isFinite) && r.some(Boolean) ? { r, t: t as V3, flip: p[3] ? (+p[3] < 0 ? -1 : 1) : undefined } : null;
}
const apply = (o: Op, f: V3): V3 => [0, 1, 2].map(k => o.r[k * 3] * f[0] + o.r[k * 3 + 1] * f[1] + o.r[k * 3 + 2] * f[2] + o.t[k]) as V3;
const det = (r: number[]) => r[0] * (r[4] * r[8] - r[5] * r[7]) - r[1] * (r[3] * r[8] - r[5] * r[6]) + r[2] * (r[3] * r[7] - r[4] * r[6]);

/** Pairs of atoms near enough to be joined, across the walls of the cell too. */
function links(at: { el: string; f: V3 }[], cell: V3[]): [number, number, V3][] {
  const n = at.length, out: [number, number, V3][] = [], c = at.map(a => cov(a.el)), metal = at.map(a => METAL(a.el)), most = Math.max(...c) * 2 + .4, inv = inverse(cell), reach = [0, 1, 2].map(k => Math.hypot(inv[0][k], inv[1][k], inv[2][k]) * most), bins = reach.map(r => Math.max(1, Math.min(40, Math.floor(1 / r)))), far = reach.map((r, k) => bins[k] > 2 ? 1 : Math.min(6, Math.ceil(r))), grid = new Map<string, number[]>(), salt = metal.some(m => !m);
  const bin = (f: V3) => f.map((x, k) => Math.min(bins[k] - 1, Math.floor(x * bins[k]))) as V3; at.forEach((a, i) => { const k = key(bin(a.f)); const g = grid.get(k); g ? g.push(i) : grid.set(k, [i]); });
  const test = (i: number, j: number, s: V3) => { if (j < i || i === j && !s[0] && !s[1] && !s[2]) return; if (at[i].el === 'H' && at[j].el === 'H') return; if (salt && metal[i] && metal[j]) return; const d = place([at[j].f[0] + s[0] - at[i].f[0], at[j].f[1] + s[1] - at[i].f[1], at[j].f[2] + s[2] - at[i].f[2]], cell), l = Math.hypot(...d); if (l > .4 && l < c[i] + c[j] + (at[i].el === 'H' || at[j].el === 'H' ? .25 : .4)) out.push([i, j, s]); };
  for (let i = 0; i < n; i++) { const b = bin(at[i].f), span = bins.map((m, k) => m > 2 ? [-1, 0, 1] : Array.from({ length: m }, (_, q) => q - b[k]));
    for (const x of span[0]) for (const y of span[1]) for (const z of span[2]) { const q = [b[0] + x, b[1] + y, b[2] + z], s0 = q.map((v, k) => Math.floor(v / bins[k])) as V3, g = grid.get(key(q.map((v, k) => v - s0[k] * bins[k]))); if (!g) continue;
      const S: V3[] = []; const ax = [0, 1, 2].map(k => bins[k] > 2 ? [s0[k]] : Array.from({ length: far[k] * 2 + 1 }, (_, i) => i - far[k])); for (const u of ax[0]) for (const v of ax[1]) for (const w of ax[2]) S.push([u, v, w]); for (const j of g) for (const s of S) test(i, j, s); }
    if (out.length > 400000) break; }
  return out;
}

/** The atoms of one full cell, from the ones the file lists and the symmetry it names. */
function fill(sites: Site[], ops: Op[], cell: V3[]) {
  const all: (Site & { from: number; mix?: Map<string, number> })[] = [], grid = new Map<string, number[]>(), len = cell.map(v => Math.hypot(...v)), G = len.map(l => Math.max(1, Math.floor(l / .6))), limit = 60000;
  sites.forEach((s, from) => { for (const o of ops) {
    if (all.length >= limit) return; const f = apply(o, s.f).map(wrap) as V3, b = f.map((x, k) => Math.floor(x * G[k])); let hit = -1;
    for (let x = -1; x < 2 && hit < 0; x++) for (let y = -1; y < 2 && hit < 0; y++) for (let z = -1; z < 2 && hit < 0; z++) for (const j of grid.get(key([(b[0] + x + G[0]) % G[0], (b[1] + y + G[1]) % G[1], (b[2] + z + G[2]) % G[2]])) ?? []) { const d = place([0, 1, 2].map(k => { const e = all[j].f[k] - f[k]; return e - Math.round(e); }), cell); if (Math.hypot(...d) < (all[j].from === from ? .3 : .15)) { hit = j; break; } }
    if (hit >= 0) { const h = all[hit]; if (h.from !== from) { h.mix ??= new Map([[h.el, h.w ?? 1]]); if (!h.mix.has(s.el)) h.mix.set(s.el, s.w ?? 1); } if ((s.w ?? 1) > (all[hit].w ?? 1)) { all[hit].el = s.el; all[hit].w = s.w; } continue; }
    let m = s.m; if (m) { const k = det(o.r) * (o.flip ?? 1), e = m.map((x, i) => x / len[i]) as V3; m = [0, 1, 2].map(i => (o.r[i * 3] * e[0] + o.r[i * 3 + 1] * e[1] + o.r[i * 3 + 2] * e[2]) * k * len[i]) as V3; }
    const k = key(b), g = grid.get(k); g ? g.push(all.length) : grid.set(k, [all.length]); all.push({ el: s.el, f, m, w: s.w, from });
  } }); return all;
}

/** Turns a crystal into something to look at: whole molecules when it is made of molecules, otherwise its cell with the walls, and a block of the lattice beside it. */
export function crystal(sites: Site[], cell: V3[], ops: Op[] = [SAME], more: { facts?: Mol['facts']; asIs?: boolean } = {}): Mol {
  sites = sites.filter(s => s.f.every(Number.isFinite) && s.el); if (!sites.length) throw new Error('There are no atoms in this file.');
  { const [a, b, c] = cell, v = Math.abs(a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])), l = cell.map(e => Math.hypot(...e)); if (!(v > 2) || v < l[0] * l[1] * l[2] * .02 || Math.max(...l) > 5000) throw new Error('This crystal has no usable cell.'); } if (ops.length > 2000) ops = ops.slice(0, 2000);
  const all = fill(sites, ops, cell), n = all.length, bonds = n < 20000 ? links(all, cell) : [], near: [number, V3][][] = all.map(() => []); for (const [a, b, s] of bonds) { near[a].push([b, s]); near[b].push([a, [-s[0], -s[1], -s[2]]]); }
  // Walk each piece; one that comes back to itself in another cell has no end.
  const shift: (V3 | undefined)[] = new Array(n), piece = new Int32Array(n).fill(-1), pieces: number[][] = []; let endless = 0;
  for (let i = 0; i < n; i++) { if (piece[i] >= 0) continue; const q = [i], id = pieces.length; let open = false; piece[i] = id; shift[i] = [0, 0, 0]; for (let k = 0; k < q.length; k++) for (const [b, s] of near[q[k]]) { const t = add(shift[q[k]]!, s); if (piece[b] < 0) { piece[b] = id; shift[b] = t; q.push(b); } else if (key(t) !== key(shift[b]!)) open = true; } if (open) endless += q.length; pieces.push(q); }
  const molecular = !endless && n > 3 && pieces.some(p => p.length > 2) && all.some(a => a.el === 'C' || a.el === 'H' || a.el === 'N'), at = (i: number, s: V3): Atom => { const p = place(add(all[i].f, s), cell); return { el: all[i].el, x: p[0], y: p[1], z: p[2] }; };
  const inside: { i: number; s: V3 }[] = [];
  if (molecular) for (const p of pieces) { const c = [0, 1, 2].map(k => -Math.floor(p.reduce((a, i) => a + all[i].f[k] + shift[i]![k], 0) / p.length + 1e-6)) as V3; for (const i of p) inside.push({ i, s: add(shift[i]!, c) }); }
  else { const e = n < 3000 ? .012 : 0; all.forEach((a, i) => { const o = [0, 1, 2].map(k => [0, ...(a.f[k] < e ? [1] : []), ...(a.f[k] > 1 - e ? [-1] : [])]); for (const x of o[0]) for (const y of o[1]) for (const z of o[2]) inside.push({ i, s: [x, y, z] }); }); }
  const join = (list: { i: number; s: V3 }[]): Bond[] => { const where = new Map(list.map((a, k) => [a.i + '|' + key(a.s), k])), out: Bond[] = []; list.forEach((a, k) => { for (const [b, s] of near[a.i]) { const j = where.get(b + '|' + key(add(a.s, s))); if (j !== undefined && j > k) out.push([k, j]); } }); return out; };
  const inCell = inside.map(a => at(a.i, a.s)), cellBonds = join(inside), arrows: Arrow[] = []; for (const [k, a] of inside.entries()) { const m = all[a.i].m; if (m && Math.hypot(...m) > .01) { const v = place(m.map((x, j) => x / Math.hypot(...cell[j])), cell), l = Math.hypot(...v); if (l > .01) arrows.push({ at: [inCell[k].x, inCell[k].y, inCell[k].z], to: v.map(x => x / l) as V3, size: l }); } }
  const top = arrows.reduce((a, x) => Math.max(a, x.size), 0); for (const a of arrows) a.size /= top;
  let list = inside; const many = [1, 1, 1];
  if (molecular) { const own = new Set<number>(); all.forEach((a, i) => own.add(a.from)); const took = new Set<number>(), out: typeof inside = []; for (const s of own) { const first = all.findIndex(a => a.from === s); const p = piece[first]; if (took.has(p)) continue; const kinds = new Set(pieces[p].map(i => all[i].from)); if ([...took].some(q => pieces[q].length === pieces[p].length && pieces[q].some(i => kinds.has(all[i].from)))) continue; took.add(p); for (const x of inside) if (piece[x.i] === p) out.push(x); } list = out; }
  else if (n <= 60) {   // a lattice reads as one only when it repeats
    const L = cell.map(v => Math.hypot(...v)), goal = Math.max(9, Math.max(...L)); for (let k = 0; k < 3; k++) many[k] = Math.max(1, Math.min(6, Math.round(goal / L[k]))); while (many[0] * many[1] * many[2] * n > 900) { const k = many.indexOf(Math.max(...many)); if (many[k] < 2) break; many[k]--; }
    const e = .012; list = []; all.forEach((a, i) => { for (let x = 0; x <= many[0]; x++) for (let y = 0; y <= many[1]; y++) for (let z = 0; z <= many[2]; z++) if (a.f[0] + x <= many[0] + e && a.f[1] + y <= many[1] + e && a.f[2] + z <= many[2] + e) list.push({ i, s: [x, y, z] }); });
    const has = new Set(list.map(a => a.i + '|' + key(a.s))), held = list.filter(a => !near[a.i].length || near[a.i].some(([b, s]) => has.has(b + '|' + key(add(a.s, s))))); if (held.length) list = held;   // corners whose neighbours all lie outside
  }
  const atoms = list.map(a => at(a.i, a.s)), found = join(list), L = cell.map(v => Math.hypot(...v)); const mesh = { kind: 'mesh' as const, meshes: [...solid(inCell, cellBonds, { arrows, balls: molecular ? 1 : 1.35 }), frame(cell)], up: 'z' as const };
  const sum = new Map<string, number>(); for (const a of all) for (const [k, v] of a.mix ?? [[a.el, a.w ?? 1]] as [string, number][]) sum.set(k, (sum.get(k) ?? 0) + v);
  const m: Mol = { atoms, bonds: found, cell, lattice: molecular || n < 4 && list !== inside ? undefined : list === inside ? 'Atoms' : 'Crystal', facts: { ...more.facts, Formula: more.facts?.Formula ?? (lower(ratio(sum) ?? '') || undefined), Cell: `${L.map(l => +l.toFixed(2)).join(' × ')} Å`, 'Atoms in the cell': n, ...(all.some(a => (a.w ?? 1) < .99) ? { Note: 'Places shared by several atoms show the most common one' } : {}) } };
  if (inCell.length < 12000) m.also = [{ name: 'Cell', view: mesh }]; return m;
}
const PULL: Record<string, number> = { Cs: .8, Rb: .82, K: .82, Ba: .89, Na: .93, Sr: .95, Li: .98, Ca: 1, Mg: 1.31, Be: 1.57, Al: 1.61, Ti: 1.54, Mn: 1.55, Zn: 1.65, Fe: 1.83, Co: 1.88, Cu: 1.9, Si: 1.9, Ni: 1.91, Ag: 1.93, Sn: 1.96, Ge: 2.01, B: 2.04, As: 2.18, P: 2.19, H: 2.2, Se: 2.55, C: 2.55, S: 2.58, I: 2.66, Br: 2.96, N: 3.04, Cl: 3.16, O: 3.44, F: 3.98 }, gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
/** The simplest whole-number formula, the metal first and oxygen or the halogen last. Shared places count by their share. */
function ratio(m: Map<string, number>, whole = true): string | undefined {
  const v = [...m].map(([k, x]) => [k, Math.round(x)] as [string, number]); if (!v.length || v.some(([k, x]) => k === 'X' || !k || x < 1 || Math.abs(x - m.get(k)!) > .06)) return; if (m.has('C') && m.has('H') && !whole) return formula(v.flatMap(([k, x]) => new Array(x).fill(k)));
  const d = v.map(q => q[1]).reduce(gcd); if (m.has('C') && m.has('H')) return formula(v.flatMap(([k, x]) => new Array(x / d).fill(k))); return v.sort((a, b) => (PULL[a[0]] ?? 1.5) - (PULL[b[0]] ?? 1.5)).map(([k, x]) => k + (x / d > 1 ? x / d : '')).join('');
}
const given = (f: string) => { const m = new Map<string, number>(); for (const q of f.matchAll(/([A-Z][a-z]?)([\d.]*)/g)) m.set(q[1], (m.get(q[1]) ?? 0) + (q[2] ? +q[2] : 1)); return [...m.values()].every(x => Number.isInteger(x) && x > 0 && x < 5000) ? ratio(m, false) : undefined; };

const val = (s: unknown) => parseFloat(String(s ?? '').replace(/\(.*$/, ''));
export function smallCif(c: { name: string; data: Cif; blocks: number }): Mol {
  const d = c.data, o = d.get(''), pick = (...k: string[]) => { for (const n of k) { const v = o?.col('_' + n) ?? (() => { const i = n.indexOf('.'); return i > 0 ? d.get(n.slice(0, i))?.col(n.slice(i + 1)) : undefined; })(); if (v?.length) return v; } };
  const x = pick('atom_site_fract_x', 'atom_site.fract_x'), y = pick('atom_site_fract_y', 'atom_site.fract_y'), z = pick('atom_site_fract_z', 'atom_site.fract_z'), sy = pick('atom_site_type_symbol', 'atom_site.type_symbol'), la = pick('atom_site_label', 'atom_site.label'), wt = pick('atom_site_occupancy', 'atom_site.occupancy'), dg = pick('atom_site_disorder_group', 'atom_site.disorder_group');
  const q = ['length_a', 'length_b', 'length_c', 'angle_alpha', 'angle_beta', 'angle_gamma'].map(k => val(pick('cell_' + k, 'cell.' + k)?.[0])); if (!x || !y || !z) throw new Error('This file describes a crystal but lists no atoms.'); const cell = box(q[0], q[1], q[2], q[3] || 90, q[4] || 90, q[5] || 90);
  const mag = pick('space_group_symop_magn_operation_xyz', 'space_group_symop_magn_operation.xyz', 'space_group_symop.magn_operation_xyz', 'space_group_magn_symop_operation_xyz'), cen = mag && pick('space_group_symop_magn_centering_xyz', 'space_group_symop_magn_centering.xyz', 'space_group_symop.magn_centering_xyz'), sym = mag ?? pick('symmetry_equiv_pos_as_xyz', 'space_group_symop_operation_xyz', 'space_group_symop.operation_xyz', 'symmetry_equiv.pos_as_xyz');
  let ops = Array.from(sym ?? [], s => op(String(s))).filter(Boolean) as Op[]; if (cen?.length) { const C = Array.from(cen, s => op(String(s))).filter(Boolean) as Op[]; ops = C.flatMap(c => ops.map(p => ({ r: p.r, t: add(p.t, c.t), flip: (p.flip ?? 1) * (c.flip ?? 1) }))); }
  const ml = pick('atom_site_moment_label', 'atom_site_moment.label'), mx = ['x', 'y', 'z'].map(k => pick('atom_site_moment_crystalaxis_' + k, 'atom_site_moment.crystalaxis_' + k)), mo = new Map<string, V3>(); if (ml && mx.every(Boolean)) Array.from(ml).forEach((l, i) => mo.set(String(l), mx.map(m => val(m![i]) || 0) as V3));
  const name = String(pick('symmetry_space_group_name_h-m', 'space_group_name_h-m_alt', 'space_group.name_h-m_alt', 'space_group_magn_name_bns', 'space_group_magn.name_bns', 'parent_space_group.name_h-m_alt')?.[0] ?? '').replace(/\s+/g, ' ').trim(), unknown = !ops.length && name && !/^P ?1$/.test(name); if (!ops.length) ops = [SAME];
  const sites: Site[] = Array.from(x, (_, i) => { const l = String(la?.[i] ?? ''), g = String(dg?.[i] ?? '.'), e = el(String(sy?.[i] ?? '')) || el(/^[A-Za-z]+/.exec(l)?.[0] ?? ''); return g === '.' || g === '?' || g === '1' || g === 'A' || g === '-1' ? { el: e, f: [val(x[i]), val(y[i]), val(z[i])] as V3, m: mo.get(l), w: Number.isFinite(val(wt?.[i])) ? val(wt?.[i]) : 1 } : { el: '', f: [0, 0, 0] as V3 }; });
  const ph = String(pick('pd_phase_name')?.[0] ?? '').trim(), f = String(pick('chemical_formula_sum', 'chemical_formula.sum')?.[0] ?? (/^([A-Z][a-z]?\d*\s*){2,}$/.test(ph) && /\d/.test(ph) ? ph : '')).replace(/\s+/g, ''), nm = [pick('chemical_name_mineral')?.[0], pick('chemical_name_common')?.[0], pick('chemical_name_systematic')?.[0]].map(v => tidy(String(v ?? ''))).find(Boolean);
  const m = crystal(sites, cell, ops, { facts: { Name: nm, Formula: f && f !== '?' ? lower(given(f) ?? f) : undefined, 'Space group': name && name !== '?' ? name : undefined } }); if (unknown) m.facts!.Note = 'Its symmetry is not written out, so only the listed atoms are shown'; if (mo.size && m.also) m.also[0].name = 'Magnetism'; return m;
}

/** VASP: a cell, how many of each element, then places. CHGCAR and LOCPOT go on with a grid after the atoms. */
export function poscar(L: string[], file: string): { m: Mol; next: number; cell: V3[]; atoms: Atom[] } {
  let scale = fl(L[1]); const cell = [2, 3, 4].map(i => (L[i] ?? '').trim().split(/\s+/).slice(0, 3).map(fl) as V3); if (!Number.isFinite(scale) || cell.some(v => v.length < 3 || !v.every(Number.isFinite))) throw new Error('This crystal has no usable cell.');
  if (scale < 0) { const [a, b, c] = cell, v = Math.abs(a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])); scale = Math.cbrt(-scale / v); } for (const v of cell) for (let k = 0; k < 3; k++) v[k] *= scale;
  let p = 5, names: string[] = []; const w = (i: number) => (L[i] ?? '').trim().split(/\s+/); if (!/^\d/.test(w(5)[0])) { names = w(5).map(s => el(s.replace(/[_/].*$/, ''))); p = 6; } else { const t = w(0).map(s => el(/^([A-Z][a-z]?)[\d.]*$/.test(s) ? s : '')); if (t.length === w(5).length && t.every(Boolean)) names = t; }
  const count = w(p).map(Number).filter(Number.isInteger); p++; if (!count.length || count.reduce((a, b) => a + b, 0) > 200000) throw new Error('This file is damaged.'); if (/^s/i.test(L[p]?.trim() ?? '')) p++; const cart = /^[ck]/i.test(L[p]?.trim() ?? ''); p++; const sites: Site[] = [], inv = inverse(cell), nameless = !names.length; let missing = false;
  count.forEach((n, i) => { for (let k = 0; k < n; k++, p++) { const v = w(p), f = v.slice(0, 3).map(fl) as V3; if (v.length < 3 || !f.every(Number.isFinite)) { missing = true; return; } const e = names[i] || el(/^[A-Za-z]/.test(v[3] ?? '') && !/^[TF]$/.test(v[3]) ? v[3] : /^[A-Za-z]/.test(v[6] ?? '') ? v[6] : '') || 'X'; sites.push({ el: e, f: cart ? place(f.map(x => x * scale), inv.map(r => r) as V3[]) : f }); } });
  if (!sites.length || missing && sites.length < count.reduce((a, b) => a + b, 0)) throw new Error('The list of atoms in this file is cut short.'); void file;
  const m = crystal(sites.map(s => ({ ...s, f: s.f.map(wrap) as V3 })), cell); if (nameless && sites.every(s => s.el === 'X')) m.facts!.Note = 'The file does not say which elements these are'; return { m, next: p, cell, atoms: sites.map(s => { const q = place(s.f, cell); return { el: s.el, x: q[0], y: q[1], z: q[2] }; }) };
}

const CENTRE: Record<string, V3[]> = { 1: [[0, 0, 0]], 2: [[0, 0, 0], [.5, .5, .5]], 3: [[0, 0, 0], [2 / 3, 1 / 3, 1 / 3], [1 / 3, 2 / 3, 2 / 3]], 4: [[0, 0, 0], [0, .5, .5], [.5, 0, .5], [.5, .5, 0]], 5: [[0, 0, 0], [0, .5, .5]], 6: [[0, 0, 0], [.5, 0, .5]], 7: [[0, 0, 0], [.5, .5, 0]] };
const SHELX = new Set('ACTA AFIX ANIS ANSC ANSR BASF BIND BLOC BOND BUMP CELL CGLS CHIV CONF CONN DAMP DANG DEFS DELU DFIX DISP EADP END EQIV ESEL EXTI EXYZ FEND FLAT FMAP FRAG FREE FVAR GRID HFIX HKLF HTAB ISOR LATT LAUE LIST LS MERG MORE MOVE MPLA NCSY NEUT OMIT PART PATT PLAN PRIG REM RESI RIGU RTAB SADI SAME SFAC SHEL SIMU SIZE SPEC STIR SUMP SWAT SYMM TEMP TEXP TITL TWIN TWST UNIT VECT WGHT WIGL WPDB XNPD ZERR ABIN CHAN'.split(' '));
export function shelx(s: string): Mol {
  const L = s.replace(/=\s*\r?\n\s+/g, ' ').split(/\r?\n/), sf: string[] = [], sites: Site[] = []; let cell: V3[] | undefined, latt = 1, title = '', part = 0; const ops: Op[] = [SAME], free: number[] = [1];
  const real = (t: string) => { const v = fl(t); return Math.abs(v) > 5 && Math.abs(v) < 15 ? v - 10 * Math.sign(v) : v; };
  for (const l of L) {
    const w = l.trim().split(/\s+/), k = w[0]?.toUpperCase().split('_')[0]; if (!k) continue; if (k === 'HKLF' || k === 'END') break;
    if (k === 'TITL') title = l.slice(5); else if (k === 'CELL') { const v = w.slice(2, 8).map(fl); cell = box(v[0], v[1], v[2], v[3], v[4], v[5]); } else if (k === 'LATT') latt = parseInt(w[1]) || 1; else if (k === 'SYMM') { const o = op(l.trim().slice(4)); if (o) ops.push(o); } else if (k === 'SFAC') { const e = w.slice(1).filter(x => /^\$?[A-Za-z]/.test(x)); for (const x of e) sf.push(el(x.replace('$', ''))); } else if (k === 'PART') part = parseInt(w[1]) || 0; else if (k === 'FVAR') { if (free.length === 1 && free[0] === 1) free.length = 0; free.push(...w.slice(1).map(fl)); }
    else if (!SHELX.has(k) && !/^[+(]/.test(k) && w.length >= 5 && /^\d+$/.test(w[1]) && !/^Q\d/.test(k) && Math.abs(part) < 2) { const f = w.slice(2, 5).map(real) as V3; let oc = w[5] ? fl(w[5]) : 1; if (Math.abs(oc) > 15) { const i = Math.floor(Math.abs(oc) / 10), v = free[i - 1] ?? 1; oc = oc > 0 ? v : 1 - v; } else if (oc > 5) oc -= 10; sites.push({ el: sf[+w[1] - 1] ?? '', f, w: part ? oc : 1 }); }
  }
  if (!cell) throw new Error('This crystal has no usable cell.'); const c = CENTRE[Math.abs(latt)] ?? CENTRE[1]; let all = c.flatMap(t => ops.map(o => ({ r: o.r, t: add(o.t, t) }))); if (latt > 0) all = [...all, ...all.map(o => ({ r: o.r.map(x => -x), t: o.t.map(x => -x) as V3 }))]; return crystal(sites, cell, all, { facts: { Title: tidied(title) } });
}
export { wrap };
