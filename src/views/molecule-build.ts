// The chemistry behind the picture: which atoms are joined, which make a chain, how the chain folds, and how much light reaches each place.
import type { View } from '../core/types.ts';

export type Atoms = Extract<View, { kind: 'molecule' }>['atoms'];
export type RGB = [number, number, number];
const SYM = 'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm'.split(' ');
const COV = [31, 28, 128, 96, 84, 76, 71, 66, 57, 58, 166, 141, 121, 111, 107, 105, 102, 106, 203, 176, 170, 160, 153, 139, 139, 132, 126, 124, 132, 122, 122, 120, 119, 120, 120, 116, 220, 195, 190, 175, 164, 154, 147, 146, 142, 139, 145, 144, 142, 139, 139, 138, 139, 140, 244, 215, 207, 204, 203, 201, 199, 198, 198, 196, 194, 192, 192, 189, 190, 187, 187, 175, 170, 162, 151, 144, 141, 136, 136, 132, 145, 146, 148, 140, 150, 150, 260, 221, 215, 206, 200, 196, 190, 187, 180, 169];
const NAMES = 'Hydrogen Helium Lithium Beryllium Boron Carbon Nitrogen Oxygen Fluorine Neon Sodium Magnesium Aluminium Silicon Phosphorus Sulfur Chlorine Argon Potassium Calcium Scandium Titanium Vanadium Chromium Manganese Iron Cobalt Nickel Copper Zinc Gallium Germanium Arsenic Selenium Bromine Krypton Rubidium Strontium Yttrium Zirconium Niobium Molybdenum Technetium Ruthenium Rhodium Palladium Silver Cadmium Indium Tin Antimony Tellurium Iodine Xenon Caesium Barium Lanthanum Cerium Praseodymium Neodymium Promethium Samarium Europium Gadolinium Terbium Dysprosium Holmium Erbium Thulium Ytterbium Lutetium Hafnium Tantalum Tungsten Rhenium Osmium Iridium Platinum Gold Mercury Thallium Lead Bismuth Polonium Astatine Radon Francium Radium Actinium Thorium Protactinium Uranium Neptunium Plutonium Americium Curium'.split(' ');
const VDW: Record<string, number> = { H: 1.1, He: 1.4, C: 1.7, N: 1.55, O: 1.52, F: 1.47, Ne: 1.54, Si: 2.1, P: 1.8, S: 1.8, Cl: 1.75, Ar: 1.88, Se: 1.9, Br: 1.85, Kr: 2.02, Te: 2.06, I: 1.98, Xe: 2.16, B: 1.92 };
const INK: Record<string, string> = { H: 'eef0f3', C: '4c5059', N: '3d6ee3', O: 'e4484c', F: '62c98a', P: 'f0892b', S: 'f0c034', Cl: '3db56c', Br: 'a5452f', I: '7c4bc0', B: 'eda98d', Si: 'c8ae88', Na: '9a6ce0', Mg: '4fae5c', K: '8f5cd6', Ca: '62b556', Fe: 'd9733a', Cu: 'c8814a', Zn: '7d85b8', Au: 'e8bd3c', Ag: 'c2c7cf', Pt: 'cfd2dc', Al: 'b8b3ba', Ti: 'aab1bc', Mn: '9c7ac7', Co: 'e08aa0', Ni: '54bf6c', Se: 'efa030', Li: 'b07ae6', Cr: '8296c9', Pb: '6b707c', Hg: 'b2b6c6', U: '3f9fd0', Ga: 'c49696', As: 'b985dc', Cd: 'f0d590', Sn: '7f9aa3', W: '3e93cf', Mo: '5bb3b3' };
export const element = (raw: string) => { const s = raw.replace(/[^A-Za-z]/g, ''); let t = s[0] ? s[0].toUpperCase() + s.slice(1, 2).toLowerCase() : ''; if (t === 'D' || t === 'T') t = 'H'; let i = SYM.indexOf(t); if (i < 0) i = SYM.indexOf(t[0]); return i; };
const kind = (z: number) => z >= 56 && z <= 70 ? '5fc0b0' : z >= 88 ? '5aa6c8' : [1, 9, 17, 35, 53, 85].includes(z) ? '86cfe0' : [2, 10, 18, 36, 54, 86].includes(z) ? 'a078dc' : [3, 11, 19, 37, 55, 87].includes(z) ? '74b266' : '8f9ab0';
const hex = (h: string): RGB => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as RGB;
export const look = (z: number, dark: boolean) => { const s = SYM[z] ?? '?'; return { name: NAMES[z] ?? 'Atom', cov: (COV[z] ?? 150) / 100, vdw: VDW[s] ?? (z < 0 ? 1.7 : Math.max(1.6, (COV[z] ?? 150) / 100 + .55)), rgb: hex(s === 'C' && dark ? '8d929d' : INK[s] ?? kind(z)) }; };
const CHAIN = ['3f7ce0', 'ee8252', '31a98d', 'e2a72c', 'c65b8f', '6d63c8', '5ba54d', 'd2575a', '3ba2c3', '9b8062'].map(hex), RUN = ['3462d2', '3d9fc9', '86cbb0', 'f1c776', 'ec8456'].map(hex);
export const chainInk = (i: number) => CHAIN[i % CHAIN.length];
export const alongInk = (t: number): RGB => { const x = Math.max(0, Math.min(.9999, t)) * (RUN.length - 1), i = Math.floor(x), f = x - i; return RUN[i].map((c, k) => c + (RUN[i + 1][k] - c) * f) as RGB; };

/** Points in boxes, for asking who is near. */
export class Grid {
  private start: Int32Array; private list: Int32Array; private o: number[]; private n: number[]; private c: number; readonly p: Float32Array;
  constructor(p: Float32Array, cell: number) {
    this.p = p; const N = p.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.length; i++) { const k = i % 3; if (p[i] < lo[k]) lo[k] = p[i]; if (p[i] > hi[k]) hi[k] = p[i]; }
    const e = hi.map((h, k) => Math.max(1e-3, h - lo[k])); while (e.reduce((a, x) => a * (Math.floor(x / cell) + 1), 1) > Math.max(4096, N * 8)) cell *= 1.3; this.c = cell; this.o = lo; this.n = e.map(x => Math.floor(x / cell) + 1);
    const at = new Int32Array(N), s = this.start = new Int32Array(this.n[0] * this.n[1] * this.n[2] + 1); for (let i = 0; i < N; i++) s[(at[i] = this.box(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])) + 1]++; for (let i = 1; i < s.length; i++) s[i] += s[i - 1]; const w = s.slice(); this.list = new Int32Array(N); for (let i = 0; i < N; i++) this.list[w[at[i]]++] = i;
  }
  private box(x: number, y: number, z: number) { const q = (v: number, k: number) => Math.max(0, Math.min(this.n[k] - 1, Math.floor((v - this.o[k]) / this.c))); return q(x, 0) + this.n[0] * (q(y, 1) + this.n[1] * q(z, 2)); }
  near(x: number, y: number, z: number, r: number, f: (i: number, d2: number, dx: number, dy: number, dz: number) => void) {
    const { p, n, o, c } = this, a = [x, y, z].map((v, k) => Math.max(0, Math.floor((v - r - o[k]) / c))), b = [x, y, z].map((v, k) => Math.min(n[k] - 1, Math.floor((v + r - o[k]) / c))), r2 = r * r;
    for (let k = a[2]; k <= b[2]; k++) for (let j = a[1]; j <= b[1]; j++) { const row = n[0] * (j + n[1] * k); for (let m = this.start[row + a[0]], e = this.start[row + b[0] + 1]; m < e; m++) { const i = this.list[m], dx = p[i * 3] - x, dy = p[i * 3 + 1] - y, dz = p[i * 3 + 2] - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 < r2) f(i, d2, dx, dy, dz); } }
  }
}

/** Joins atoms that stand as close as a bond. Returns pairs. */
export function join(p: Float32Array, z: Int8Array): Uint32Array {
  const N = z.length, cov = Float32Array.from(z, q => (COV[q] ?? 150) / 100), most = cov.reduce((a, b) => Math.max(a, b), 0), out: number[] = []; if (N < 2) return new Uint32Array(); const g = new Grid(p, Math.min(4, most + 1.2)), count = new Uint8Array(N);
  for (let i = 0; i < N; i++) { let best = -1, bd = 9; const h = z[i] === 0; g.near(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], cov[i] + most + .45, (j, d2) => { if (j === i || d2 < .16) return; const d = Math.sqrt(d2), max = cov[i] + cov[j] + .45; if (d > max) return; if (h) { if (d - cov[j] < bd) { bd = d - cov[j]; best = j; } } else if (j > i && z[j] !== 0 && count[i] < 24 && count[j] < 24) { out.push(i, j); count[i]++; count[j]++; } }); if (h && best >= 0 && !(z[best] === 0 && best < i)) out.push(i, best); }
  return Uint32Array.from(out);
}

/** Old models stretch a bond now and then. Inside one residue everything hangs together, so a loose piece is tied where it comes closest. */
export function mend(atoms: Atoms, p: Float32Array, z: Int8Array, poly: Uint8Array, pairs: Uint32Array): Uint32Array {
  const N = atoms.length, up = Int32Array.from({ length: N }, (_, i) => i), top = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, add: number[] = [], res = (i: number) => `${atoms[i].chain}|${atoms[i].res}`; for (let i = 0; i < pairs.length; i += 2) if (atoms[pairs[i]].res === atoms[pairs[i + 1]].res && atoms[pairs[i]].chain === atoms[pairs[i + 1]].chain) up[top(pairs[i])] = top(pairs[i + 1]);
  for (let s = 0; s < N;) { let e = s + 1; const k = res(s); while (e < N && res(e) === k) e++; if (poly[s] && e - s < 80) for (let go = 0; go < 6; go++) { let best = 2.7, a = -1, b = -1; for (let i = s; i < e; i++) if (z[i]) for (let j = i + 1; j < e; j++) if (z[j] && top(i) !== top(j)) { const d = Math.hypot(p[i * 3] - p[j * 3], p[i * 3 + 1] - p[j * 3 + 1], p[i * 3 + 2] - p[j * 3 + 2]); if (d < best && d > .3) { best = d; a = i; b = j; } } if (a < 0) break; add.push(a, b); up[top(a)] = top(b); } s = e; }
  if (!add.length) return pairs; const out = new Uint32Array(pairs.length + add.length); out.set(pairs); out.set(add, pairs.length); return out;
}

/** How crowded each place is, and from which side: four numbers a point, enough for soft light in every corner without tracing a ray. */
export function shade(q: Float32Array, occ: Float32Array, weight: Float32Array | number, R: number): Float32Array {
  const n = q.length / 3, out = new Float32Array(n * 4); if (!occ.length) return out; const g = new Grid(occ, R / 2), w = weight; let a = 0, x = 0, y = 0, z = 0;
  const f = (j: number, d2: number, dx: number, dy: number, dz: number) => { if (d2 < .01) return; const d = Math.sqrt(d2), t = 1 - d / R, k = (typeof w === 'number' ? w : w[j]) * t * t / (d2 + 2); a += k; const l = k / d; x += dx * l; y += dy * l; z += dz * l; };
  for (let i = 0; i < n; i++) { a = x = y = z = 0; g.near(q[i * 3], q[i * 3 + 1], q[i * 3 + 2], R, f); out[i * 4] = x; out[i * 4 + 1] = y; out[i * 4 + 2] = z; out[i * 4 + 3] = a; } return out;
}

/** Crowds seen from afar: everything in a box of the given size becomes one heavy point. */
export function lumps(p: Float32Array, cell: number) { const m = new Map<string, number[]>(); for (let i = 0; i < p.length; i += 3) { const k = `${Math.floor(p[i] / cell)},${Math.floor(p[i + 1] / cell)},${Math.floor(p[i + 2] / cell)}`, q = m.get(k); if (q) { q[0] += p[i]; q[1] += p[i + 1]; q[2] += p[i + 2]; q[3]++; } else m.set(k, [p[i], p[i + 1], p[i + 2], 1]); } const all = [...m.values()]; return { pos: Float32Array.from(all.flatMap(q => [q[0] / q[3], q[1] / q[3], q[2] / q[3]])), weight: Float32Array.from(all, q => q[3]) }; }

const NUCLEIC = /^(D?[ACGTUIN]|R[ACGU][35]?|D[ACGT][35]|A[DM][EP]|PSU|5M[CU]|[1257]M[AG]|OM[CGU]|H2U|YG)$/;
const resName = (r?: string) => (r ?? '').trim().split(/[\s:_-]+/)[0].toUpperCase(), AA: Record<string, string> = { ALA: 'Alanine', ARG: 'Arginine', ASN: 'Asparagine', ASP: 'Aspartate', CYS: 'Cysteine', GLN: 'Glutamine', GLU: 'Glutamate', GLY: 'Glycine', HIS: 'Histidine', ILE: 'Isoleucine', LEU: 'Leucine', LYS: 'Lysine', MET: 'Methionine', PHE: 'Phenylalanine', PRO: 'Proline', SER: 'Serine', THR: 'Threonine', TRP: 'Tryptophan', TYR: 'Tyrosine', VAL: 'Valine', HOH: 'Water', DA: 'Adenine', DC: 'Cytosine', DG: 'Guanine', DT: 'Thymine', A: 'Adenine', C: 'Cytosine', G: 'Guanine', U: 'Uracil', HEM: 'Heme' };
export const resLabel = (r?: string) => { if (!r) return ''; const n = resName(r), no = r.trim().slice(n.length).replace(/^[\s:_-]+/, ''); return `${AA[n] ?? n}${no ? ' ' + no : ''}`; };
export const water = (r?: string) => /^(HOH|WAT|H2O|DOD|SOL|TIP\d?P?|T[34]P)$/.test(resName(r));

export interface Strand { chain: string; ids: number[]; count: number; nucleic: boolean; ss: Uint8Array; pos: Float32Array; side: Float32Array }   // ss: 0 coil, 1 helix, 2 sheet
export interface Fold { strands: Strand[]; chains: string[]; poly: Uint8Array; bases: { atoms: number[]; strand: number; at: number }[] }

/** Finds the chains in a list of atoms and the way they fold. Null when there is nothing worth a ribbon. */
export function fold(atoms: Atoms, p: Float32Array, z: Int8Array): Fold | null {
  const N = atoms.length, chains: string[] = [], strands: Strand[] = [], poly = new Uint8Array(N), bases: Fold['bases'] = [], numbered = atoms.some(a => a.ca && /\d/.test(a.res ?? ''));
  const reps: { i: number; from: number; to: number; nuc: boolean; end?: boolean }[] = [];
  if (numbered || !atoms.some(a => a.ca) && atoms.some(a => /\d/.test(a.res ?? ''))) for (let s = 0; s < N;) { let e = s + 1; while (e < N && atoms[e].res === atoms[s].res && atoms[e].chain === atoms[s].chain) e++; let ca = -1, ph = -1; for (let i = s; i < e; i++) { if (ca < 0 && atoms[i].ca) ca = i; if (ph < 0 && z[i] === 14) ph = i; } const nuc = NUCLEIC.test(resName(atoms[s].res)) && (ca < 0 || z[ca] !== 5 || e - s > 15) && e - s > 8; if (nuc) reps.push({ i: ph >= 0 ? ph : ca >= 0 ? ca : s, from: s, to: e, nuc }); else if (ca >= 0) reps.push({ i: ca, from: s, to: e, nuc: false }); s = e; }
  else { const c: number[] = []; for (let i = 0; i < N; i++) if (atoms[i].ca) c.push(i); c.forEach((i, k) => reps.push({ i, from: k ? Math.max(c[k - 1] + 1, i - 6) : Math.max(0, i - 6), to: Math.min(N, c[k + 1] ?? i + 30), nuc: z[i] === 14 })); }
  if (reps.length < 3) return null;
  let run: typeof reps = []; const d = (a: number, b: number) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  /** A phosphorus opens each base, so the backbone goes on to the oxygen that closes the last one: the first that holds one carbon and no phosphorus. */
  const tail = ({ from, to }: (typeof reps)[0]) => { for (let i = from; i < to && z[i] !== 6; i++) if (z[i] === 7) { let c = 0, ph = 0; for (let j = from; j < to; j++) if (z[j] === 5 && d(i, j) < 1.65) c++; else if (z[j] === 14 && d(i, j) < 1.8) ph++; if (c === 1 && !ph && i > from) return i; } return -1; };
  const flush = () => {
    if (run.length > 2) {
      const count = run.length, last = run[count - 1], close = last.nuc && z[last.i] === 14 ? tail(last) : -1; if (close >= 0) run.push({ ...last, i: close, end: true });
      const n = run.length, ch = atoms[run[0].i].chain ?? '', nuc = run[0].nuc; if (!chains.includes(ch)) chains.push(ch); const pos = new Float32Array(n * 3); run.forEach((r, k) => pos.set(p.subarray(r.i * 3, r.i * 3 + 3), k * 3)); const st: Strand = { chain: ch, ids: run.map(r => r.i), count, nucleic: nuc, ss: new Uint8Array(n), pos, side: new Float32Array(n * 3) };
      if (nuc) run.forEach((r, k) => { if (r.end) return; let f = r.from; while (f < r.to && z[f] !== 6) f++; const b: number[] = []; if (f > r.from) b.push(f - 1); for (let i = f; i < r.to; i++) if (z[i] !== 0) b.push(i); if (b.length > 4) bases.push({ atoms: b, strand: strands.length, at: k }); });
      for (const r of run) if (numbered || nuc) poly.fill(1, r.from, r.to); strands.push(st); peptides(st, run);
    }
    run = [];
  };
  const peptides = (st: Strand, r: typeof run) => { const n = r.length, o = back.length / 12; for (let k = 0; k < n; k++) { const { i, from, to } = r[k]; let nn = -1, c = -1, ox = -1; if (!st.nucleic) { for (let j = from; j < to; j++) { if (z[j] === 6 && nn < 0 && d(i, j) < 1.7) nn = j; if (z[j] === 5 && j !== i && c < 0 && d(i, j) < 1.75) { for (let q = from; q < to; q++) if (z[q] === 7 && d(j, q) < 1.34) { c = j; ox = q; break; } } } } const put = (j: number) => j < 0 ? back.push(NaN, NaN, NaN) : back.push(p[j * 3], p[j * 3 + 1], p[j * 3 + 2]); put(nn); put(i); put(c); put(ox); } where.push(o); }, back: number[] = [], where: number[] = [];
  reps.forEach((r, k) => { const q = reps[k - 1]; if (q && ((atoms[q.i].chain ?? '') !== (atoms[r.i].chain ?? '') || q.nuc !== r.nuc || d(q.i, r.i) > (r.nuc ? 10 : 4.6))) flush(); run.push(r); }); flush();
  if (!strands.length) return null;
  if (!numbered) { const has = new Set<string>(); for (const s of strands) for (const i of s.ids) has.add(`${atoms[i].chain}|${resName(atoms[i].res)}`); for (let i = 0; i < N; i++) if (has.has(`${atoms[i].chain}|${resName(atoms[i].res)}`)) poly[i] = 1; }
  secondary(strands, Float32Array.from(back), where); strands.forEach((s, k) => frames(s, back, where[k])); return { strands, chains, poly, bases };
}

/** Kabsch and Sander's reading: hydrogen bonds along the chain make a helix, between neighbours a sheet. Only alpha carbons: their spacing tells nearly as much. */
function secondary(strands: Strand[], b: Float32Array, where: number[]) {
  const M = b.length / 12, ok = new Uint8Array(M), next = new Int32Array(M).fill(-1), H = new Float32Array(M * 3).fill(NaN), owner = new Int32Array(M); strands.forEach((s, k) => { for (let i = 0; i < s.ids.length; i++) { const m = where[k] + i; owner[m] = k; if (!s.nucleic && Number.isFinite(b[m * 12]) && Number.isFinite(b[m * 12 + 9])) ok[m] = 1; if (i + 1 < s.ids.length) next[m] = m + 1; } });
  const v = (m: number, a: number, k: number) => b[m * 12 + a * 3 + k], full = ok.reduce((a, x) => a + x, 0) > M * .6;
  if (full) {
    for (let m = 0; m < M; m++) { const n = next[m]; if (n < 0 || !ok[m] || !ok[n]) continue; const c = [0, 1, 2].map(k => v(m, 2, k) - v(m, 3, k)), l = Math.hypot(...c) || 1; for (let k = 0; k < 3; k++) H[n * 3 + k] = v(n, 0, k) + c[k] / l; }
    const ca = new Float32Array(M * 3); for (let m = 0; m < M; m++) for (let k = 0; k < 3; k++) ca[m * 3 + k] = v(m, 1, k); const g = new Grid(ca, 5), hb = new Set<number>(), key = (o: number, h: number) => o * M + h, bond = (o: number, h: number) => o >= 0 && h >= 0 && o < M && h < M && hb.has(key(o, h));
    for (let h = 0; h < M; h++) if (ok[h] && Number.isFinite(H[h * 3])) g.near(ca[h * 3], ca[h * 3 + 1], ca[h * 3 + 2], 9, o => { if (o === h || o === h - 1 || !ok[o]) return; const r = (ax: number, hh: boolean) => { let s = 0; for (let k = 0; k < 3; k++) { const q = (hh ? H[h * 3 + k] : v(h, 0, k)) - v(o, ax, k); s += q * q; } return Math.max(.5, Math.sqrt(s)); }; if (27.89 * (1 / r(3, false) + 1 / r(2, true) - 1 / r(3, true) - 1 / r(2, false)) < -.5) hb.add(key(o, h)); });
    const same = (a: number, c: number) => a >= 0 && c < M && owner[a] === owner[c], set = (m: number, t: number) => { const s = strands[owner[m]]; s.ss[m - where[owner[m]]] = t; };
    const sheet = new Uint8Array(M); for (let i = 1; i + 1 < M; i++) if (same(i - 1, i + 1)) g.near(ca[i * 3], ca[i * 3 + 1], ca[i * 3 + 2], 7.5, j => { if (j <= i + 2 || !same(j - 1, j + 1)) return; if (bond(i, j) && bond(j, i) || bond(i - 1, j + 1) && bond(j - 1, i + 1) || bond(i - 1, j) && bond(j, i + 1) || bond(j - 1, i) && bond(i, j + 1)) sheet[i] = sheet[j] = 1; });
    for (let i = 1; i + 1 < M; i++) if (!sheet[i] && sheet[i - 1] && sheet[i + 1] && same(i - 1, i + 1)) sheet[i] = 1; for (let i = 0; i < M; i++) if (sheet[i]) set(i, 2);
    for (const n of [4, 5]) for (let i = 1; i + n < M; i++) if (same(i - 1, i + n) && bond(i, i + n) && bond(i - 1, i + n - 1)) for (let k = i; k < i + n; k++) set(k, 1);
  } else {
    const all = new Float32Array(M * 3), maybe = new Uint8Array(M); strands.forEach((s, k) => all.set(s.pos, where[k] * 3));
    strands.forEach((s, k) => { if (s.nucleic) return; const n = s.ids.length, q = s.pos, d = (i: number, j: number) => j < n ? Math.hypot(q[i * 3] - q[j * 3], q[i * 3 + 1] - q[j * 3 + 1], q[i * 3 + 2] - q[j * 3 + 2]) : NaN, coil = (i: number) => Math.abs(d(i, i + 2) - 5.5) < .45 && Math.abs(d(i, i + 3) - 5.2) < .75; for (let i = 0; i + 3 < n; i++) if (coil(i) && coil(i + 1)) s.ss.fill(1, i + 1, i + 4); else if (Math.abs(d(i, i + 2) - 6.6) < .6 && Math.abs(d(i, i + 3) - 9.9) < 1) for (let j = i; j < i + 4; j++) if (!s.ss[j]) maybe[where[k] + j] = 1; });
    const g = new Grid(all, 5); strands.forEach((s, k) => { for (let i = 0; i < s.ids.length; i++) { const m = where[k] + i; if (!maybe[m] || s.ss[i]) continue; let two = 0; g.near(all[m * 3], all[m * 3 + 1], all[m * 3 + 2], 5.8, j => { if (maybe[j] && Math.abs(j - m) > 3) two++; }); if (two) s.ss[i] = 2; } });   // a sheet needs a neighbour
  }
  for (const s of strands) for (let i = 0; i < s.ss.length;) { let e = i; while (e < s.ss.length && s.ss[e] === s.ss[i]) e++; if (s.ss[i] === 2 && e - i < 3 || s.ss[i] === 1 && e - i < 4) s.ss.fill(0, i, e); i = e; }
}

/** The flat side of the ribbon at every residue, turned as little as possible from one to the next. */
function frames(s: Strand, b: number[], at: number) {
  const n = s.ids.length, p = s.pos, side = s.side, sub = (i: number, j: number) => [0, 1, 2].map(k => p[i * 3 + k] - p[j * 3 + k]), cross = (a: number[], c: number[]) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]]; let was = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1), t = sub(i1, i0), o = (at + i) * 12; let q: number[];
    if (s.ss[i] === 1 && n > 4) { const m = Math.max(1, Math.min(n - 3, s.ss[i - 1] === 1 ? s.ss[i + 1] === 1 ? i : i - 1 : i + 1)), h = (j: number) => [0, 1, 2].map(k => p[j * 3 - 3 + k] + p[j * 3 + 3 + k] - 2 * p[j * 3 + k]); q = cross(h(m), h(m + 1)); }   // along the axis it winds around
    else if (Number.isFinite(b[o + 9]) && Number.isFinite(b[o + 6]) && !s.nucleic) q = [0, 1, 2].map(k => b[o + 9 + k] - b[o + 6 + k]); else { const m = Math.max(1, Math.min(n - 2, i)); q = cross(sub(m, m - 1), sub(m + 1, m)); }
    const tl = t.reduce((a, x) => a + x * x, 0) || 1, k = q.reduce((a, x, j) => a + x * t[j], 0) / tl; q = q.map((x, j) => x - k * t[j]); let l = Math.hypot(...q); if (l < 1e-3) { q = was; l = Math.hypot(...q) || 1; } q = q.map(x => x / l); if (q[0] * was[0] + q[1] * was[1] + q[2] * was[2] < 0) q = q.map(x => -x); side.set(q, i * 3); was = q;
  }
  const soften = (a: Float32Array, only: number, times: number) => { for (let r = 0; r < times; r++) { const c = a.slice(); for (let i = 1; i + 1 < n; i++) if (s.ss[i] === only && (only !== 2 || s.ss[i - 1] === 2 || s.ss[i + 1] === 2)) for (let k = 0; k < 3; k++) a[i * 3 + k] = (c[i * 3 - 3 + k] + 2 * c[i * 3 + k] + c[i * 3 + 3 + k]) / 4; } };
  soften(p, 2, 3); soften(side, 2, 3); soften(side, 1, 2); soften(side, 0, 2); if (s.nucleic) soften(p, 0, 1);
}

/** Centre line of a strand at any place, counted in residues. */
export function along(s: Strand, u: number, out: number[], tan?: number[]) {
  const n = s.ids.length, i = Math.max(0, Math.min(n - 2, Math.floor(u))), t = u - i, p = s.pos, a = Math.max(0, i - 1) * 3, b = i * 3, c = (i + 1) * 3, d = Math.min(n - 1, i + 2) * 3, w = s.ss[i] === 1 ? .9 : .5, y1 = s.ss[i + 1] === 1 ? .9 : .5;   // a helix turns a hundred degrees a step and needs longer arms to stay round
  for (let k = 0; k < 3; k++) { const m = (p[c + k] - p[a + k]) * w, r = (p[d + k] - p[b + k]) * y1, x = p[b + k], y = p[c + k], A = 2 * x - 2 * y + m + r, B = 3 * y - 3 * x - 2 * m - r; out[k] = ((A * t + B) * t + m) * t + x; if (tan) tan[k] = (3 * A * t + 2 * B) * t + m; }
}

export interface Solid { pos: Float32Array; nor: Int8Array; col: Uint8Array; ao: Float32Array; idx: Uint32Array }
/** The ribbon itself: round where the chain wanders, flat where it coils, an arrow where it lies in a sheet. */
export function ribbon(f: Fold, ink: (s: Strand, i: number) => RGB): Solid {
  const all = f.strands.reduce((a, s) => a + s.ids.length, 0), cuts = all > 20000 ? 4 : all > 6000 ? 6 : all > 1500 ? 10 : 14, R = all > 6000 ? 10 : 18, occ = new Float32Array(all * 3); let o = 0; for (const s of f.strands) { occ.set(s.pos, o); o += s.pos.length; }
  const light = shade(occ, occ, 6.5, 15), tip = (s: Strand, r: number) => !s.nucleic && s.ss[r] === 2 && s.ss[r + 1] === 2 && (r + 2 >= s.ids.length || s.ss[r + 2] !== 2);
  let most = 0; for (const s of f.strands) { most += 6 + (s.ids.length - 1) * cuts; for (let i = 0; i < s.ids.length; i++) if (tip(s, i)) most += 3; }
  const pos = new Float32Array(most * R * 3), nor = new Int8Array(most * R * 4), col = new Uint8Array(most * R * 4), ao = new Float32Array(most * R * 4), idx = new Uint32Array(most * R * 6), round = Array.from({ length: R }, (_, k) => [Math.cos(k / R * 2 * Math.PI), Math.sin(k / R * 2 * Math.PI)]); let V = 0, Q = 0; o = 0;
  const SIZE = [[.32, .32, 2], [1.35, .2, 2.6], [1.15, .2, 5]], c = [0, 0, 0], t = [0, 0, 0], smooth = (x: number) => x * x * (3 - 2 * x);
  for (const s of f.strands) {
    const n = s.ids.length, base = o; o += n; let rows = 0; const first = V;
    const ring = (u: number, w: number, h: number, e: number, cap = 0) => {
      along(s, u, c, t); const l = Math.hypot(t[0], t[1], t[2]) || 1, T = [t[0] / l, t[1] / l, t[2] / l], i = Math.max(0, Math.min(n - 2, Math.floor(u))), q = Math.max(0, Math.min(1, u - i)); let S = [0, 1, 2].map(k => s.side[i * 3 + k] * (1 - q) + s.side[i * 3 + 3 + k] * q); const d = S[0] * T[0] + S[1] * T[1] + S[2] * T[2]; S = S.map((x, k) => x - d * T[k]); let m = Math.hypot(...S); if (m < 1e-4) { S = Math.abs(T[0]) < .9 ? [0, T[2], -T[1]] : [-T[2], 0, T[0]]; m = Math.hypot(...S); } S = S.map(x => x / m);
      const U = [T[1] * S[2] - T[2] * S[1], T[2] * S[0] - T[0] * S[2], T[0] * S[1] - T[1] * S[0]], rgb = ink(s, Math.min(n - 1, Math.round(u)));
      const p2 = 2 / e, p3 = 2 - p2, rw = Math.max(w, .01), rh = Math.max(h, .01), A = (base + i) * 4;
      for (let k = 0; k < R; k++, V++) {
        const [ca, sa] = round[k], gx = ca < 0 ? -1 : 1, gy = sa < 0 ? -1 : 1, aa = Math.abs(ca), ab = Math.abs(sa), x = w * gx * aa ** p2, y = h * gy * ab ** p2; let nx = gx * aa ** p3 / rw, ny = gy * ab ** p3 / rh; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
        for (let j = 0; j < 3; j++) { pos[V * 3 + j] = c[j] + S[j] * x + U[j] * y; nor[V * 4 + j] = Math.round(127 * (cap ? T[j] * cap : S[j] * nx + U[j] * ny)); col[V * 4 + j] = rgb[j]; }
        col[V * 4 + 3] = 255; for (let j = 0; j < 4; j++) ao[V * 4 + j] = light[A + j] * (1 - q) + light[A + 4 + j] * q;
      }
      rows++;
    };
    const kinds = s.nucleic ? [[.75, .3, 2.4]] : SIZE, size = (u: number): [number, number, number] => { const r = Math.min(n - 1, Math.floor(u + .5)), at = kinds[s.nucleic ? 0 : s.ss[r]], x = u + .5 - r, q = r ? kinds[s.nucleic ? 0 : s.ss[r - 1]] : at; if (q === at || x >= .5 || at === SIZE[0] && q === SIZE[2]) return at as [number, number, number]; const k = smooth(x * 2); return at.map((v, i) => q[i] + (v - q[i]) * k) as [number, number, number]; };
    const [w0, h0, e0] = size(0); ring(0, .001, .001, e0, -1); ring(0, w0, h0, e0, -1); ring(0, w0, h0, e0);
    for (let j = 1; j < (n - 1) * cuts; j++) { const u = j / cuts, r = Math.floor(u); if (tip(s, r)) { const x = u - r; if (j % cuts === 0) { const [w, h, e] = SIZE[2]; ring(u, w, h, e); ring(u, w, h, e, -1); ring(u, 1.95, h, e, -1); ring(u, 1.95, h, e); } else ring(u, 1.95 + (.3 - 1.95) * x, .2 + .1 * x ** 3, 5 - 3 * x); } else { const last = s.ss[r] === 2 && r > 0 && s.ss[r - 1] === 2 && s.ss[r + 1] !== 2; const [w, h, e] = last ? SIZE[0] : size(u); ring(u, w, h, e); } }
    const [w1, h1, e1] = s.ss[n - 1] === 2 ? SIZE[0] : size(n - 1); ring(n - 1, w1, h1, e1); ring(n - 1, w1, h1, e1, 1); ring(n - 1, .001, .001, e1, 1);
    for (let r = 0; r + 1 < rows; r++) for (let k = 0; k < R; k++) { const a = first + r * R + k, b = first + r * R + (k + 1) % R; idx[Q++] = a; idx[Q++] = b; idx[Q++] = a + R; idx[Q++] = b; idx[Q++] = b + R; idx[Q++] = a + R; }
  }
  return { pos: pos.subarray(0, V * 3), nor: nor.subarray(0, V * 4), col: col.subarray(0, V * 4), ao: ao.subarray(0, V * 4), idx: idx.subarray(0, Q) };
}

/** Turns the longest way of the thing across, the thinnest towards the eye. Three columns of a rotation. */
export function axes(p: Float32Array): number[][] {
  const n = p.length / 3, m = [0, 0, 0], A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; for (let i = 0; i < p.length; i++) m[i % 3] += p[i] / n; for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) A[a][b] += (p[i * 3 + a] - m[a]) * (p[i * 3 + b] - m[b]) / n;
  for (let s = 0; s < 40; s++) { let a = 0, b = 1; if (Math.abs(A[0][2]) > Math.abs(A[a][b])) b = 2; if (Math.abs(A[1][2]) > Math.abs(A[a][b])) { a = 1; b = 2; } if (Math.abs(A[a][b]) < 1e-9) break; const h = .5 * Math.atan2(2 * A[a][b], A[a][a] - A[b][b]), c = Math.cos(h), d = Math.sin(h); for (let k = 0; k < 3; k++) { const x = A[k][a], y = A[k][b]; A[k][a] = c * x + d * y; A[k][b] = -d * x + c * y; } for (let k = 0; k < 3; k++) { const x = A[a][k], y = A[b][k]; A[a][k] = c * x + d * y; A[b][k] = -d * x + c * y; const q = V[k][a], w = V[k][b]; V[k][a] = c * q + d * w; V[k][b] = -d * q + c * w; } }
  const o = [0, 1, 2].sort((a, b) => A[b][b] - A[a][a]), [x, y] = o.map(i => [V[0][i], V[1][i], V[2][i]]); return [x, y, [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]];
}
