import type { Cell, Opened, View } from '../../core/types.ts';
import { Xml } from '../../core/bytes.ts';
import { byNumber, box, el, fl, formula, lower, num, number, split, tidy, title as tidied, words, type Atom, type Bond } from './model.ts';
import { hidden, scheme, shelf, stack, type GAtom, type GBond, type Graph } from './draw.ts';

const MANY = 1500, OCL = () => import('openchemlib');
type Lib = Awaited<ReturnType<typeof OCL>>;
const sig = (s: string) => { const v = parseInt(s); return Number.isFinite(v) ? v : 0; };

/* MDL files */
// Ketcher uses the V2000 codes. A crossed double bond leaves E/Z unspecified.
function bondStereo(order: number, code: number): GBond['s'] {
  if (order === 2 && code === 3) return 'either';
  if (order === 1) return code === 1 ? 'up' : code === 4 ? 'wavy' : code === 6 ? 'down' : undefined;
}
export function molfile(L: string[], p = 0): { g: Graph; next: number } {
  const name = (L[p] ?? '').trim(), dim = (L[p + 1] ?? '').slice(20, 22).toUpperCase(), c = L[p + 3] ?? '', g: Graph = { atoms: [], bonds: [], name, solid: dim === '3D' };
  if (/V3000/.test(c)) return ctab(L, p + 4, g);
  const n = parseInt(c.slice(0, 3)), m = parseInt(c.slice(3, 6)); if (!Number.isFinite(n) || !Number.isFinite(m) || p + 4 + n > L.length) throw new Error('This molecule is cut short.'); p += 4;
  for (let i = 0; i < n; i++, p++) { const l = L[p], x = parseFloat(l.slice(0, 10)), y = parseFloat(l.slice(10, 20)), z = parseFloat(l.slice(20, 30)), s = l.slice(31, 34).trim() || l.trim().split(/\s+/)[3] || '', q = sig(l.slice(36, 39)), md = sig(l.slice(34, 36)), v = sig(l.slice(48, 51)); if (!Number.isFinite(x + y + z)) throw new Error('This file is damaged.'); g.atoms.push(named(s, { el: '', x, y, z, q: q && q !== 4 ? 4 - q : 0, rad: q === 4 ? 1 : 0, ...(md && !/^[DT]$/.test(s) ? { iso: Math.round(massOf(s)) + md } : {}), ...(v === 15 ? { h: 0 } : {}) })); }
  for (let i = 0; i < m && p < L.length; i++, p++) { const l = L[p], a = parseInt(l.slice(0, 3)) - 1, b = parseInt(l.slice(3, 6)) - 1, o = parseInt(l.slice(6, 9)), s = sig(l.slice(9, 12)); if (g.atoms[a] && g.atoms[b] && a !== b) g.bonds.push({ a, b, o: o >= 5 && o < 9 ? 8 : o || 1, s: bondStereo(o, s) }); }
  let first = true; for (; p < L.length && !/^M {2}END/.test(L[p]) && !/^\$\$\$\$/.test(L[p]); p++) { const l = L[p], k = l.slice(3, 6); if (l.startsWith('A  ')) { const a = g.atoms[parseInt(l.slice(3)) - 1], t = (L[p + 1] ?? '').trim(); if (a && t) a.label = t; p++; continue; } if (!l.startsWith('M  ')) continue; if (/CHG|RAD|ISO|RGP/.test(k)) { if ((k === 'CHG' || k === 'RAD') && first) { first = false; for (const a of g.atoms) { a.q = 0; a.rad = 0; } } const w = words(l.slice(9)).map(Number); for (let i = 0; i + 1 < w.length; i += 2) { const a = g.atoms[w[i] - 1]; if (!a) continue; if (k === 'CHG') a.q = w[i + 1]; else if (k === 'ISO') a.iso = w[i + 1]; else if (k === 'RAD') a.rad = w[i + 1] === 2 ? 1 : 2; else a.label = `R${w[i + 1]}`; } } }
  return { g, next: /^M {2}END/.test(L[p] ?? '') ? p + 1 : p };
}
const WT: Record<string, number> = { H: 1, C: 12, N: 14, O: 16, F: 19, P: 31, S: 32, Cl: 35, Br: 80, I: 127, B: 11, Si: 28 }, massOf = (s: string) => WT[s] ?? 0;
function named(s: string, a: GAtom): GAtom { if (s === 'D' || s === 'T') return { ...a, el: 'H', label: s }; const e = el(s); if (e && e.toLowerCase() === s.toLowerCase()) a.el = e; else { a.el = 'X'; a.label = s === 'A' || s === 'Q' || s === '*' ? s : s.replace(/^R#$/, 'R') || '*'; } return a; }
function ctab(L: string[], p: number, g: Graph): { g: Graph; next: number } {
  const ids = new Map<string, number>(); let on = '', solid = false;
  for (; p < L.length; p++) { let l = L[p]; if (!l.startsWith('M  V30')) { if (/^M {2}END/.test(l)) { p++; break; } if (/^\$/.test(l)) break; continue; } while (l.endsWith('-') && L[p + 1]?.startsWith('M  V30')) l = l.slice(0, -1) + L[++p].slice(7); const w = words(l.slice(7)), b = `${w[0]} ${w[1]}`; if (w[0] === 'BEGIN') { on = w[1]; continue; } if (w[0] === 'END') { on = ''; if (b === 'END CTAB') { p++; break; } continue; }
    const kv = Object.fromEntries(w.filter(x => /^[A-Z]+=/.test(x)).map(x => x.split('=')) as [string, string][]);
    if (on === 'ATOM') { ids.set(w[0], g.atoms.length); const x = fl(w[2]), y = fl(w[3]), z = fl(w[4]); if (!Number.isFinite(x + y + z)) throw new Error('This file is damaged.'); if (Math.abs(z) > .01) solid = true; const a = named(w[1], { el: '', x, y, z, q: sig(kv.CHG), ...(kv.MASS ? { iso: sig(kv.MASS) } : {}), ...(kv.RAD ? { rad: kv.RAD === '2' ? 1 : 2 } : {}) }); if (w[1] === 'R#') a.label = 'R' + (/RGROUPS=\(\d+ (\d+)/.exec(l)?.[1] ?? ''); g.atoms.push(a); }
    else if (on === 'BOND') { const a = ids.get(w[2]), c = ids.get(w[3]), o = sig(w[1]); if (a !== undefined && c !== undefined && a !== c) g.bonds.push({ a, b: c, o: o === 9 ? 9 : o >= 5 ? 8 : o || 1, s: ({ 1: 'up', 2: o === 2 ? 'either' : 'wavy', 3: 'down' } as Record<string, GBond['s']>)[kv.CFG] }); }
  } g.solid ||= solid; return { g, next: p };
}
export function sdf(s: string): { gs: Graph[]; total: number } {
  const L = split(s), gs: Graph[] = []; let p = 0, total = 0; while (p < L.length) { let e = p; while (e < L.length && !L[e].startsWith('$$$$')) e++; if (L.slice(p, e).some(l => l.trim())) { total++; if (gs.length < MANY) try { const { g, next } = molfile(L, p); g.props = {}; for (let i = next; i < e; i++) { const m = /^>.*?<([^>]+)>/.exec(L[i]); if (!m) continue; const v: string[] = []; while (++i < e && L[i].trim()) v.push(L[i]); g.props[m[1]] = v.join('\n'); } gs.push(g); } catch (x) { if (e >= L.length && gs.length) break; if (total === 1) throw x; } } p = e + 1; }
  return { gs, total };
}
export interface Step { left: Graph[]; right: Graph[]; over: Graph[]; name?: string }
export function rxn(L: string[], p = 0): Step & { next: number } {
  while (p < L.length && !L[p].startsWith('$RXN')) p++; if (p >= L.length) throw new Error('There is no reaction in this file.'); const name = (L[p + 1] ?? '').trim(); const v3 = /V3000/.test(L[p]), out: Step = { left: [], right: [], over: [], name }; p += 4;
  if (v3) { let on: Graph[] = out.left; for (; p < L.length; p++) { const w = words(L[p].slice(7)); if (w[0] === 'BEGIN') { if (w[1] === 'REACTANT') on = out.left; else if (w[1] === 'PRODUCT') on = out.right; else if (w[1] === 'AGENT') on = out.over; else if (w[1] === 'CTAB') { const r = ctab(L, p + 1, { atoms: [], bonds: [] }); on.push(r.g); p = r.next - 1; } } if (/^M {2}END/.test(L[p])) { p++; break; } } }
  else { const n = [0, 3, 6].map(i => sig((L[p] ?? '').slice(i, i + 3))); p++; for (let k = 0; k < n[0] + n[1] + n[2]; k++) { while (p < L.length && !L[p].startsWith('$MOL')) p++; if (p >= L.length) throw new Error('This reaction is cut short.'); const r = molfile(L, p + 1); (k < n[0] ? out.left : k < n[0] + n[1] ? out.right : out.over).push(r.g); p = r.next; } } return { ...out, next: p };
}
export function rdfile(s: string): { steps: Step[]; gs: Graph[] } { const L = split(s), steps: Step[] = [], gs: Graph[] = []; for (let p = 0; p < L.length && steps.length + gs.length < 400;) { if (/^\$RXN/.test(L[p])) { const r = rxn(L, p); steps.push(r); p = r.next; } else if (/^\$MFMT/.test(L[p])) { const r = molfile(L, p + 1); gs.push(r.g); p = r.next; } else p++; } if (!steps.length && !gs.length) throw new Error('There is no reaction in this file.'); return { steps, gs }; }

/* Molecules in XML and JSON */
const ORDER: Record<string, number> = { S: 1, D: 2, T: 3, A: 4, 1: 1, 2: 2, 3: 3, '1.5': 4, single: 1, double: 2, triple: 3, aromatic: 4, partial01: 8, hbond: 8 };
export function cmlMolecule(m: Xml): Graph {
  const g: Graph = { atoms: [], bonds: [], name: tidy(m.one('name')?.text ?? m.attr.title ?? m.attr.id) }, ids = new Map<string, number>(), arr = m.one('atomArray') ?? m, B = m.one('bondArray') ?? m, cr = m.one('crystal'); let cell: ReturnType<typeof box> | undefined;
  if (cr) { const v = cr.of('scalar').map(s => +s.text); if (v.length >= 6) try { cell = box(v[0], v[1], v[2], v[3], v[4], v[5]); } catch { /* no cell */ } }
  let rows = arr.of('atom').map(a => a.attr); if (!rows.length && (arr.attr.atomID || arr.attr.elementType)) { const k = Object.keys(arr.attr).filter(k => k !== 'xmlns'), c = k.map(x => words(arr.attr[x])); rows = c[k.indexOf('elementType')]?.map((_, i) => Object.fromEntries(k.map((x, j) => [x === 'atomID' ? 'id' : x, c[j][i]]))) ?? []; }
  for (const a of rows) { ids.set(a.id, g.atoms.length); let x = fl(a.x3), y = fl(a.y3), z = fl(a.z3); if (Number.isFinite(x + y + z)) g.solid = true; else if (a.xFract && cell) { const f = [fl(a.xFract), fl(a.yFract), fl(a.zFract)]; [x, y, z] = [0, 1, 2].map(k => f[0] * cell![0][k] + f[1] * cell![1][k] + f[2] * cell![2][k]); g.solid = true; } else { x = fl(a.x2); y = fl(a.y2); z = 0; } const q = fl(a.formalCharge) || 0; if (!Number.isFinite(x + y)) { x = y = NaN; } const t = named(a.elementType ?? 'X', { el: '', x, y, z, q, ...(a.isotope ? { iso: sig(a.isotope) } : {}) }); if (a.elementType === 'R' && a.sgroupRef) t.label = 'R'; if (a.mrvAlias) t.label = a.mrvAlias; g.atoms.push(t); }
  for (const b of B.of('bond')) { const [p, q] = words(b.attr.atomRefs2 ?? b.attr.atomRefs ?? '').map(i => ids.get(i)); if (p === undefined || q === undefined || p === q) continue; const s = (b.one('bondStereo')?.text ?? '').trim(); g.bonds.push({ a: p, b: q, o: ORDER[b.attr.order] ?? 1, s: s === 'W' ? 'up' : s === 'H' ? 'down' : undefined }); } return g;
}
export function cml(s: string): { gs: Graph[]; steps: Step[] } {
  const x = Xml.parse(s), steps = x.all('reaction').map(r => ({ left: r.all('reactantList').flatMap(l => l.all('molecule').map(cmlMolecule)), right: r.all('productList').flatMap(l => l.all('molecule').map(cmlMolecule)), over: r.all('agentList').flatMap(l => l.all('molecule').map(cmlMolecule)) })).filter(r => r.left.length + r.right.length); if (steps.length) return { gs: [], steps };
  const gs = x.all('molecule').filter(m => m.one('atomArray')).map(cmlMolecule).filter(g => g.atoms.length); if (!gs.length) throw new Error('There are no atoms in this file.'); return { gs, steps };
}
/** Chemical JSON: flat lists, three numbers an atom. */
export function cjson(s: string): Graph {
  const j = JSON.parse(s), n: number[] = j.atoms?.elements?.number ?? [], sy: string[] = j.atoms?.elements?.type ?? [], c: number[] = j.atoms?.coords?.['3d'] ?? [], N = n.length || sy.length; if (!N || c.length < N * 3) throw new Error('There are no atoms in this file.');
  const g: Graph = { atoms: [], bonds: [], name: tidy(j.name), solid: true }; for (let i = 0; i < N; i++) g.atoms.push({ el: n.length ? byNumber(n[i]) : el(sy[i]) || 'X', x: +c[i * 3], y: +c[i * 3 + 1], z: +c[i * 3 + 2] }); const b: number[] = j.bonds?.connections?.index ?? [], o: number[] = j.bonds?.order ?? []; for (let i = 0; i * 2 + 1 < b.length; i++) if (g.atoms[b[i * 2]] && g.atoms[b[i * 2 + 1]]) g.bonds.push({ a: b[i * 2], b: b[i * 2 + 1], o: o[i] || 1 }); return g;
}
/** Ketcher keeps its canvas as a list of nodes, each a molecule or a sign between them. */
export function ket(s: string): Graph[] {
  if (s.length > 16 * 1024 * 1024) throw new Error('This drawing is too large.');
  const j = JSON.parse(s), g: Graph = { atoms: [], bonds: [] };
  for (const n of j.root?.nodes ?? []) {
    const m = n.$ref ? j[n.$ref] : n; if (m?.type !== 'molecule') continue;
    const offset = g.atoms.length, atoms = m.atoms ?? [], bonds = m.bonds ?? [];
    if (!Array.isArray(atoms) || !Array.isArray(bonds)) throw new Error('This molecule is damaged.');
    // Bound the expanded drawing, including repeated references to the same molecule.
    if (offset + atoms.length > 5000 || g.bonds.length + bonds.length > 10000) throw new Error('This drawing is too large.');
    for (const a of atoms) {
      let label = a.label;
      if (label === undefined && a.type === 'rg-label') {
        const ref = a.$refs?.[0] ?? '';
        if (typeof ref !== 'string' || ref.length > 256) throw new Error('Invalid atom label.');
        label = 'R' + ref.replace(/\D/g, '');
      }
      if (label === undefined) label = 'X';
      if (typeof label !== 'string' || label.length > 256 || !label.trim()) throw new Error('Invalid atom label.');
      const q = a.charge ?? 0;
      if (!Number.isInteger(q) || Math.abs(q) > 99) throw new Error('Invalid atom charge.');
      const [x, y] = a.location ?? [];
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) + Math.abs(y) >= 1e6) throw new Error('Invalid atom position.');
      if (a.isotope != null && (!Number.isInteger(a.isotope) || a.isotope < 0 || a.isotope > 999)) throw new Error('Invalid atom isotope.');
      g.atoms.push(named(label, { el: '', x, y, z: 0, q, ...(a.isotope ? { iso: a.isotope } : {}), ...(a.radical ? { rad: a.radical === 2 ? 1 : 2 } : {}) }));
    }
    for (const b of bonds) {
      if (!Array.isArray(b.atoms) || b.atoms.length !== 2) throw new Error('Invalid bond endpoints.');
      const [from, to] = b.atoms, order = b.type;
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= atoms.length || to >= atoms.length || from === to) throw new Error('Invalid bond endpoints.');
      if (!Number.isInteger(order) || order < 1 || order > 10) throw new Error('Invalid bond type.');
      g.bonds.push({ a: offset + from, b: offset + to, o: order === 9 ? 9 : order >= 5 ? 8 : order, s: bondStereo(order, b.stereo) });
    }
  }
  if (!g.atoms.length) throw new Error('There are no molecules in this file.'); return [g];
}
/** Tripos: sections that begin with @<TRIPOS>. */
export function mol2(s: string): { gs: Graph[]; atoms: Atom[][] } {
  const gs: Graph[] = [], all: Atom[][] = []; let on = '', row = 0, ids = new Map<string, number>();
  for (const l of split(s)) { if (l.startsWith('@<TRIPOS>')) { on = l.slice(9).trim(); row = 0; if (on === 'MOLECULE') { gs.push({ atoms: [], bonds: [], solid: true }); all.push([]); ids = new Map(); if (gs.length > MANY) break; } continue; } const g = gs[gs.length - 1]; if (!g || !l.trim() && on !== 'MOLECULE' || l[0] === '#') continue; const w = words(l);
    if (on === 'MOLECULE') { if (!row++) g.name = l.trim() === '*****' ? '' : l.trim(); } else if (on === 'ATOM') { const x = fl(w[2]), y = fl(w[3]), z = fl(w[4]); if (!Number.isFinite(x + y + z)) throw new Error('This file is damaged.'); const e = el((w[5] ?? '').split('.')[0]) || el(w[1].replace(/\d.*/, '')) || 'X'; ids.set(w[0], g.atoms.length); g.atoms.push({ el: e, x, y, z }); const r = /^([A-Za-z]{3}|[A-Z])(\d+)$/.exec(w[7] ?? ''); all[all.length - 1].push({ el: e, x, y, z, res: r ? `${r[1]} ${r[2]}` : w[7], ca: w[1] === 'CA' && e === 'C' }); } else if (on === 'BOND') { const a = ids.get(w[1]), b = ids.get(w[2]); if (a !== undefined && b !== undefined && a !== b) g.bonds.push({ a, b, o: w[3] === 'ar' ? 4 : w[3] === 'am' ? 1 : +w[3] || 1 }); } }
  if (!gs.some(g => g.atoms.length)) throw new Error('There are no atoms in this file.'); return { gs: gs.filter(g => g.atoms.length), atoms: all.filter(a => a.length) };
}
/** Schrödinger: blocks of named columns, the values quoted when they have spaces. */
export function mae(s: string): { gs: Graph[]; atoms: Atom[][] } {
  const re = /#[^#\n]*#|"((?:[^"\\]|\\.)*)"|:::|[^\s"]+/g, T: string[] = []; let m: RegExpExecArray | null; while ((m = re.exec(s))) if (m[0][0] !== '#') T.push(m[1] !== undefined ? '\u0001' + m[1].replace(/\\(.)/g, '$1') : m[0]); const gs: Graph[] = [], all: Atom[][] = []; let p = 0; const bare = (t = '') => t[0] === '\u0001' ? t.slice(1) : t === '<>' ? '' : t;
  while (p < T.length) {
    if (/^[fp]_m_ct$/.test(T[p]) && T[p + 1] === '{') { p += 2; const k: string[] = []; while (p < T.length && T[p] !== ':::') k.push(T[p++]); p++; const v = Object.fromEntries(k.map(x => [x, bare(T[p++])])); gs.push({ atoms: [], bonds: [], name: tidy(v.s_m_title), solid: true }); all.push([]); continue; }
    const h = /^m_(atom|bond)\[(\d+)\]$/.exec(T[p]); if (!h || T[p + 1] !== '{' || !gs.length) { p++; continue; } p += 2; const k: string[] = []; while (p < T.length && T[p] !== ':::') k.push(T[p++]); p++; const g = gs[gs.length - 1], N = +h[2], c = Object.fromEntries(k.map((x, i) => [x, i + 1])); if (p + N * (k.length + 1) > T.length) throw new Error('This file is cut short.');
    for (let i = 0; i < N; i++, p += k.length + 1) { const f = (n: string) => c[n] ? bare(T[p + c[n]]) : ''; if (h[1] === 'atom') { const e = byNumber(+f('i_m_atomic_number')), x = +f('r_m_x_coord'), y = +f('r_m_y_coord'), z = +f('r_m_z_coord'), rn = f('s_m_pdb_residue_name').trim(), no = f('i_m_residue_number'); g.atoms.push({ el: e, x, y, z, q: +f('i_m_formal_charge') || 0 }); all[all.length - 1].push({ el: e, x, y, z, chain: f('s_m_chain_name').trim(), res: rn ? `${rn} ${no}` : undefined, ca: f('s_m_pdb_atom_name').trim() === 'CA' && e === 'C' }); } else { const a = +f('i_m_from') - 1, b = +f('i_m_to') - 1, o = +f('i_m_order'); if (a < b && g.atoms[a] && g.atoms[b]) g.bonds.push({ a, b, o: o || 9 }); } }
  }
  if (!gs.some(g => g.atoms.length)) throw new Error('There are no atoms in this file.'); return { gs, atoms: all };
}

/* From letters to a drawing */
function fromLib(M: any, m: any, name?: string): Graph {
  m.ensureHelperArrays(M.cHelperCIP); const g: Graph = { atoms: [], bonds: [], name }; for (let i = 0; i < m.getAllAtoms(); i++) { const l = m.getAtomLabel(i), q = m.getAtomCharge(i), iso = m.getAtomMass(i), r = m.getAtomRadical(i), a = named(l === '?' ? '*' : l, { el: '', x: m.getAtomX(i), y: -m.getAtomY(i), z: 0, q, ...(iso ? { iso } : {}), ...(r ? { rad: r === M.cAtomRadicalStateD ? 1 : 2 } : {}) }); if (a.el !== 'X' && !a.label) a.h = m.getImplicitHydrogens(i); g.atoms.push(a); }
  for (let i = 0; i < m.getAllBonds(); i++) { const t = m.getBondType(i), a = m.getBondAtom(0, i), b = m.getBondAtom(1, i); g.bonds.push({ a, b, o: t === M.cBondTypeDelocalized ? 4 : t === M.cBondTypeMetalLigand ? 9 : m.getBondOrder(i) || 1, s: t === M.cBondTypeUp ? 'up' : t === M.cBondTypeDown ? 'down' : t === M.cBondTypeCross ? 'either' : undefined }); } return g;
}
export function laid(lib: Lib, smiles: string, name?: string): Graph { const m = lib.Molecule.fromSmiles(smiles); if (!m.getAllAtoms()) throw new Error('empty'); m.inventCoordinates(); return fromLib(lib.Molecule, m, name); }
/** A flat drawing of a molecule that is known in space; hydrogens on carbon stay unsaid. */
export async function flatten(g: Graph): Promise<Graph | null> {
  if (g.atoms.length > 400 || !g.bonds.length || g.atoms.some(a => a.el === 'X')) return null; const { Molecule: M } = await OCL(), f = (v: number) => v.toFixed(4).padStart(10), i3 = (v: number) => String(v).padStart(3);
  const t = ['', '', '', `${i3(g.atoms.length)}${i3(g.bonds.length)}  0  0  0  0  0  0  0  0999 V2000`, ...g.atoms.map(a => `${f(a.x)}${f(a.y)}${f(a.z)} ${a.el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`), ...g.bonds.map(b => `${i3(b.a + 1)}${i3(b.b + 1)}${i3(b.o > 4 ? 1 : b.o)}  0`), ...g.atoms.flatMap((a, i) => a.q ? [`M  CHG  1 ${i3(i + 1)} ${i3(a.q)}`] : []), 'M  END'].join('\n');
  try { const m = M.fromMolfile(t); m.removeExplicitHydrogens(true); m.inventCoordinates(); return fromLib(M, m, g.name); } catch { return null; }
}

/** Atoms that lost their place in a damaged file are left out, unless no atom has one: then the drawing is worked out. */
const sound = (g: Graph): Graph => { const ok = g.atoms.map(a => Number.isFinite(a.x + a.y + a.z) && Math.abs(a.x) + Math.abs(a.y) + Math.abs(a.z) < 1e6); if (ok.every(Boolean) || !ok.some(Boolean)) return g; const at = new Map<number, number>(); ok.forEach((o, i) => { if (o) at.set(i, at.size); }); return { ...g, atoms: g.atoms.filter((_, i) => ok[i]), bonds: g.bonds.filter(b => at.has(b.a) && at.has(b.b)).map(b => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })), note: 'Some atoms have no readable place and are left out' }; };
const solidOf = (g: Graph) => { if (!g.atoms.length) return false; const z = g.atoms.map(a => a.z), deep = Math.max(...z) - Math.min(...z) > .02; return deep || !!g.solid; };
export const view3 = (g: Graph): View => ({ kind: 'molecule', atoms: g.atoms.map(a => ({ el: a.el, x: a.x, y: a.y, z: a.z })), bonds: g.bonds.map(b => [b.a, b.b, b.o > 4 ? 1 : b.o] as Bond) });
const says = (g: Graph) => { const e: string[] = []; for (let i = 0; i < g.atoms.length; i++) { const a = g.atoms[i]; if (a.el === 'X' || a.label && a.label !== 'D') return undefined; e.push(a.el); const s = g.bonds.reduce((t, b) => t + (b.a === i || b.b === i ? (b.o === 4 ? 1.5 : b.o > 4 ? 1 : b.o) : 0), 0), h = a.h ?? (solidOf(g) ? 0 : hidden(a.el, a.q ?? 0, Math.ceil(s - .01), a.rad)); for (let k = 0; k < h; k++) e.push('H'); } return lower(formula(e)); };
const table = (gs: Graph[]): View | null => { const k = [...new Set(gs.flatMap(g => Object.keys(g.props ?? {})))].slice(0, 200); if (!k.length) return null; const v = (s?: string): Cell => s === undefined ? null : /^-?\d{1,15}(\.\d+)?$/.test(s) ? +s : s; return { kind: 'table', sheets: [{ name: 'Data', header: true, rows: [['Name', ...k], ...gs.map(g => [g.name ?? '', ...k.map(x => v(g.props?.[x]))])] }] }; };
/** One molecule in space turns in the hand; a flat one is a drawing; many are laid out side by side. */
export async function present(gs: Graph[], o: { total?: number; facts?: Opened['facts']; atoms?: Atom[][] } = {}): Promise<Opened> {
  gs = gs.filter(g => g.atoms.length); if (!gs.length) throw new Error('There are no molecules in this file.'); gs = gs.map(sound); const also: { name: string; view: View }[] = [], solid = solidOf(gs[0]), one = gs.length === 1, data = table(gs), facts: Opened['facts'] = { ...o.facts, Note: gs.find(g => g.note)?.note }; if (one) { facts.Name = tidied(gs[0].name); facts.Formula = says(gs[0]); } else { facts.Molecules = num(o.total ?? gs.length); if ((o.total ?? 0) > gs.length) facts.Shown = `The first ${num(gs.length)}`; }
  const flat: Graph[] = []; if (solid && !(one && gs[0].atoms.length > 400)) for (const g of gs.slice(0, 600)) { const f = await flatten(g); if (f) flat.push(f); }
  if (solid) { const v = view3(gs[0]); if (o.atoms?.[0]?.some(a => a.ca) && v.kind === 'molecule') { v.atoms = o.atoms[0]; }
    if (one || flat.length < Math.min(gs.length, 600)) { if (flat.length === 1) also.push({ name: 'Drawing', view: { kind: 'boards', boards: shelf(flat) } }); if (data) also.push({ name: 'Data', view: data }); if (!one) facts.Shown = `The first of ${num(gs.length)}`; return { view: v, facts, also }; }
    if (gs.length > 600) facts.Shown = 'The first 600'; also.push({ name: '3D', view: v }); if (data) also.push({ name: 'Data', view: data }); return { view: { kind: 'boards', boards: shelf(flat) }, facts, also }; }
  if (gs.some(g => g.atoms.some(a => !Number.isFinite(a.x + a.y)))) { const { Molecule: M } = await OCL(); void M; const f = await Promise.all(gs.map(g => flatten({ ...g, atoms: g.atoms.map(a => ({ ...a, x: 0, y: 0, z: 0 })) }))); gs = f.filter((g): g is Graph => !!g); if (!gs.length) throw new Error('This file does not say where the atoms are.'); }
  if (data) also.push({ name: 'Data', view: data }); return { view: { kind: 'boards', boards: shelf(gs) }, facts, also };
}
export function reactions(steps: Step[], gs: Graph[] = []): Opened { const has = (g: Graph) => g.atoms.length > 0 && g.atoms.every(a => Number.isFinite(a.x + a.y)), flat = steps.map(s => ({ ...s, left: s.left.map(sound).filter(has), right: s.right.map(sound).filter(has), over: s.over.map(sound).filter(has) })).filter(s => s.left.length + s.right.length); if (!flat.length && !gs.length) throw new Error('There is no reaction in this file.'); if (!flat.length) return { view: { kind: 'boards', boards: shelf(gs) } }; const b = flat.map((s, i) => scheme(s.left, s.right, s.over, s.name || (flat.length > 1 ? `Reaction ${i + 1}` : undefined))); return { view: { kind: 'boards', boards: stack(b) }, facts: { Reactions: flat.length > 1 ? flat.length : undefined } }; }

/** One molecule a line: the letters, then its name. */
export async function smiles(s: string): Promise<Opened> {
  const lib = await OCL(), gs: Graph[] = [], steps: Step[] = [], L = split(s).map(l => l.trim()).filter(l => l && l[0] !== '#'); let bad = 0, total = 0;
  for (const [i, l] of L.entries()) { const m = /^(\S+)(?:[\s,]+(.*))?$/.exec(l)!; if (!i && /^(canonical_?|isomeric_?)?smiles\b/i.test(l)) continue; total++; if (gs.length >= 600) continue; try { const t = m[1].replace(/,$/, ''); if (t.includes('>')) { const p = t.split('>'); if (p.length !== 3) throw 0; const f = (x: string) => x ? [laid(lib, x)] : []; const st = { left: p[0].split('.').flatMap(f), over: p[1].split('.').flatMap(f), right: p[2].split('.').flatMap(f), name: m[2]?.trim() }; steps.push(st); continue; } gs.push(laid(lib, t, tidy(m[2]?.replace(/^\||\|$/g, '')))); } catch { bad++; } }
  if (steps.length && !gs.length) return reactions(steps); if (!gs.length) throw new Error('No molecule could be read from this text.'); const r = await present(gs, { total: total - bad }); if (bad) r.facts!['Not understood'] = `${bad} ${bad === 1 ? 'line' : 'lines'}`; return r;
}
export { OCL, number };
