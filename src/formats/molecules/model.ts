import type { Json, View } from '../../core/types.ts';
export type Atom = Extract<View, { kind: 'molecule' }>['atoms'][number];
export type Bond = [number, number, number?];
export type V3 = [number, number, number];
/** What every reader here hands over. cell: three edges, in ångström. */
export interface Mol { atoms: Atom[]; bonds?: Bond[]; cell?: V3[]; facts?: Record<string, string | number | undefined>; also?: { name: string; view: View }[]; ribbon?: boolean; lattice?: string }

export const SYM = 'X H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' ');
const KNOWN = new Map(SYM.map((s, i) => [s, i])), MASS = [0, 1.008, 4.003, 6.94, 9.012, 10.81, 12.011, 14.007, 15.999, 18.998, 20.18, 22.99, 24.305, 26.982, 28.085, 30.974, 32.06, 35.45, 39.948, 39.098, 40.078, 44.956, 47.867, 50.942, 51.996, 54.938, 55.845, 58.933, 58.693, 63.546, 65.38, 69.723, 72.63, 74.922, 78.971, 79.904, 83.798, 85.468, 87.62, 88.906, 91.224, 92.906, 95.95, 98, 101.07, 102.91, 106.42, 107.87, 112.41, 114.82, 118.71, 121.76, 127.6, 126.9, 131.29, 132.91, 137.33, 138.91, 140.12, 140.91, 144.24, 145, 150.36, 151.96, 157.25, 158.93, 162.5, 164.93, 167.26, 168.93, 173.05, 174.97, 178.49, 180.95, 183.84, 186.21, 190.23, 192.22, 195.08, 196.97, 200.59, 204.38, 207.2, 208.98];
const COV = [1.5, .31, .28, 1.28, .96, .84, .76, .71, .66, .57, .58, 1.66, 1.41, 1.21, 1.11, 1.07, 1.05, 1.02, 1.06, 2.03, 1.76, 1.7, 1.6, 1.53, 1.39, 1.39, 1.32, 1.26, 1.24, 1.32, 1.22, 1.22, 1.2, 1.19, 1.2, 1.2, 1.16, 2.2, 1.95, 1.9, 1.75, 1.64, 1.54, 1.47, 1.46, 1.42, 1.39, 1.45, 1.44, 1.42, 1.39, 1.39, 1.38, 1.39, 1.4, 2.44, 2.15, 2.07, 2.04, 2.03, 2.01, 1.99, 1.98, 1.98, 1.96, 1.94, 1.92, 1.92, 1.89, 1.9, 1.87, 1.87, 1.75, 1.7, 1.62, 1.51, 1.44, 1.41, 1.36, 1.36, 1.32, 1.45, 1.46, 1.48];
/** "FE" "fe2+" "Fe3" all give "Fe"; an empty string when it is no element. */
export function el(raw: string): string { const m = /^\s*([A-Za-z]{1,2})/.exec(raw); if (!m) return ''; const a = m[1][0].toUpperCase(), t = a + m[1].slice(1).toLowerCase(); if (t === 'D' || t === 'T') return 'H'; return KNOWN.has(t) ? t : KNOWN.has(a) ? a : ''; }
export const number = (e: string) => KNOWN.get(e) ?? 0;
export const byNumber = (n: number) => SYM[n > 0 && n < SYM.length ? n : 0];
export const cov = (e: string) => COV[KNOWN.get(e) ?? 0] ?? 1.5;
export const mass = (n: number) => MASS[n];
/** The element whose weight this is, for files that only keep weights. */
export const byMass = (m: number) => { let b = 0, d = .35; for (let i = 1; i < MASS.length; i++) { const e = Math.abs(MASS[i] - m); if (e < d) { d = e; b = i; } } return b ? SYM[b] : ''; };

const TWO = new Set(['CL', 'BR', 'NA', 'MG', 'ZN', 'FE', 'MN', 'CU', 'CO', 'NI', 'SE', 'LI', 'AL', 'SI', 'CA', 'CD', 'HG', 'AU', 'AG', 'PT', 'PB', 'CS', 'RB', 'BA', 'SR']);
/** An element from an atom's name inside a residue: CA is a carbon in alanine and calcium when it stands alone. */
export function fromName(name: string, res = '', alone = false): string {
  const n = name.replace(/^[\d'"*]+/, '').toUpperCase(), r = res.trim().toUpperCase(); if (!n) return ''; const two = n.slice(0, 2);
  if (alone || r === n || r.replace(/[^A-Z]/g, '') === n.replace(/[^A-Z]/g, '')) { if (/^(SOD|NA)/.test(n)) return 'Na'; if (/^(CLA|CL)/.test(n)) return 'Cl'; if (/^(POT|K)/.test(n)) return 'K'; if (/^CAL/.test(n)) return 'Ca'; if (TWO.has(two)) return el(two); }
  if (/^(CL|BR)/.test(n) && !/^CL[A-Z]/.test(n)) return el(two); if (two === 'SE' && /^(MSE|SEC|CSE)$/.test(r)) return 'Se'; if (/^(FE|ZN|MG|MN)/.test(n) && !AMINO.has(r)) return el(two);
  return el(n[0]);
}
export const AMINO = new Set('ALA ARG ASN ASP CYS GLN GLU GLY HIS ILE LEU LYS MET PHE PRO SER THR TRP TYR VAL MSE SEC PYL HID HIE HIP HSD HSE HSP CYX CYM ASH GLH LYN ACE NME NMA'.split(' '));
const num = (n: number) => n.toLocaleString('en-US');
export { num };

/** "C8H10N4O2", carbon first, then hydrogen, the rest by letter. */
export function formula(els: Iterable<string>): string {
  const m = new Map<string, number>(); for (const e of els) if (e && e !== 'X') m.set(e, (m.get(e) ?? 0) + 1); const k = [...m.keys()].sort((a, b) => m.has('C') && a !== b ? (a === 'C' ? -1 : b === 'C' ? 1 : a === 'H' ? -1 : b === 'H' ? 1 : a < b ? -1 : 1) : a < b ? -1 : 1);
  return k.map(e => e + (m.get(e)! > 1 ? m.get(e) : '')).join('');
}
export const lower = (s: string) => s.replace(/\d/g, d => '₀₁₂₃₄₅₆₇₈₉'[+d]);

/** Fortran writes 1.0D-02 and glues columns; a dot or a question mark is no number. */
export const fl = (s: string | undefined) => { if (!s) return NaN; const v = +s; return v === v ? v : parseFloat(s.replace(/[dD]([+-]?\d)/, 'e$1')); };
/** Cuts at the end of a line without splitting a file of a hundred megabytes in one go. */
export function* lines(s: string, from = 0) { while (from < s.length) { let e = s.indexOf('\n', from); if (e < 0) e = s.length; yield s.charCodeAt(e - 1) === 13 ? s.slice(from, e - 1) : s.slice(from, e); from = e + 1; } }
export const split = (s: string) => s.split(/\r\n|\r|\n/);
export const words = (s: string) => { const t = s.trim(); return t ? t.split(/\s+/) : []; };
export const tidy = (s: string | undefined, n = 90) => { const t = (s ?? '').replace(/\s+/g, ' ').trim(); return !t || t === '?' || t === '.' ? undefined : t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
/** Names in capitals are read as shouting. */
const LOUD = /\b(dna|rna|[mt]rna|hiv(-\d)?|sars|mers|cov|nmr|atp|adp|amp|gtp|gdp|gmp|nadp?h?|fad|nad|coa|usa|ii|iii|iv|vi|vii|viii|ix|mhc|hla|cdk\d?|gfp|crispr|e(?=\. coli)|[a-z]{1,2}\d[a-z]?|[a-z]?\d+[a-z]{1,2}(-[a-z])?)\b/g;
export const calm = (s: string | undefined) => s && s === s.toUpperCase() && /[A-Z]{4}/.test(s) ? s.toLowerCase().replace(LOUD, m => m.toUpperCase()).replace(/^[a-z]|\. [a-z]/g, m => m.toUpperCase()) : s;
/** What programs write when nobody gave a name: numbers, dashes, settings. */
export const title = (s: string | undefined, n?: number) => { const t = tidy(s?.replace(/^\s*[-*=#\s]+|[-*=#\s]+$/g, ''), n); return !t || !/\p{L}{2}/u.test(t) || /^(quickstep|untitled|unknown|title|spacegroup=.*|created by .*|written by .*|generated by .*|no name|none)$/i.test(t) ? undefined : t; };

/** Lengths and angles to three edges, the usual way: a along x, b in the xy plane. */
export function box(a: number, b: number, c: number, al: number, be: number, ga: number): V3[] {
  if (![a, b, c].every(x => x > 0 && x < 1e5) || ![al, be, ga].every(x => x > 1 && x < 179)) throw new Error('This crystal has no usable cell.');
  const r = Math.PI / 180, ca = Math.cos(al * r), cb = Math.cos(be * r), cg = Math.cos(ga * r), sg = Math.sin(ga * r), cy = (ca - cb * cg) / sg, cz = Math.sqrt(Math.max(1e-6, 1 - cb * cb - cy * cy)), z = (x: number) => Math.abs(x) < 1e-9 ? 0 : x;
  return [[a, 0, 0], [z(b * cg), b * sg, 0], [z(c * cb), z(c * cy), c * cz]];
}
export const place = (f: ArrayLike<number>, m: V3[]): V3 => [0, 1, 2].map(k => f[0] * m[0][k] + f[1] * m[1][k] + f[2] * m[2][k]) as V3;
export function inverse(m: V3[]): V3[] {
  const [a, b, c] = m, x = (u: V3, v: V3): V3 => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], p = x(b, c), q = x(c, a), r = x(a, b), d = a[0] * p[0] + a[1] * p[1] + a[2] * p[2]; if (Math.abs(d) < 1e-9) throw new Error('This crystal has no usable cell.');
  return [0, 1, 2].map(k => [p[k] / d, q[k] / d, r[k] / d]) as V3[];
}
export type { Json };
