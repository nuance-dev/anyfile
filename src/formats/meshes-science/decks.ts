// Input files of structural programs: Abaqus, Nastran, Ansys, LS-DYNA, Radioss, and the I-deas universal file.
import type { Bytes, Input } from '../../core/types.ts';
import { Deck, ORDER } from './deck.ts';
import { fail, plate, Scan, solid } from './grid.ts';

type Sib = Input['sibling'];
const N = (s: string | undefined) => { const t = (s ?? '').trim(); if (!t) return 0; const v = Number(t); return v === v ? v : Number(t.replace(/d/i, 'e').replace(/([\d.])([-+]\d+)$/, '$1e$2')); };
const cut = (l: string, w: number) => { const o: string[] = []; for (let i = 0; i < l.length && o.length < 40; i += w) o.push(l.slice(i, i + w)); return o; };
const lines = function* (b: Bytes) { const s = new Scan(b); while (s.p < s.e) yield s.line(); };
const file = (s: string) => s.trim().replace(/^['"]|['"]$/g, '').replace(/\\/g, '/');

/** How many points a cell has and what it is, from the name Abaqus gives it. */
function abaqusType(t: string): [number, number] {
  t = t.toUpperCase(); let m: RegExpMatchArray | null; if (/^(MASS|ROTARY|SPRING1|DASHPOT1)/.test(t)) return [1, 1];
  if ((m = t.match(/^(?:D?C|DCC|F|AC|G|Q|EC|EMC|CCL|COH|PC|GK)3D(\d+)/)) || (m = t.match(/^(?:CSS|SC)(\d+)/))) { const n = +m[1]; return [solid(n) || (n === 14 ? 0 : 0), n]; }
  if (/^STRI65/.test(t)) return [22, 6]; if ((m = t.match(/^(?:D?S|STRI|M3D|R3D|SFM3D|DS|SAX|DSAX|CPS|CPE|CPEG|CAX|CGAX|DC2D|DCAX|AC2D|ACAX|WARP2D|GKPS|GKPE|GKAX|DCOUP3D|F2D|FAX|EC2D)(\d+)/))) { const n = +(m[1].length > 1 && !/^(CPS|CPE|CAX|DC2D)1/.test(t) ? m[1][0] : m[1]); return /^SAX|^DSAX/.test(t) ? [n === 1 ? 3 : 21, n + 1] : [plate(n), n]; }
  if ((m = t.match(/^(?:B|PIPE|ELBOW|FRAME)[23](\d)/))) return m[1] === '2' ? [21, 3] : [3, 2]; if ((m = t.match(/^(?:D?C?C?T[23]D|DC1D|R2D|RB[23]D|CONN[23]D|T[23]D)(\d)/))) return m[1] === '3' ? [21, 3] : [3, 2]; if (/^(SPRING|DASHPOT|GAP|JOINT)/.test(t)) return [3, 2]; return [0, 0];
}
export async function abaqus(b: Bytes, sibling: Sib): Promise<Deck[]> {
  interface Part { nodes: [number, number, number, number][]; cells: { t: number; n: number[]; set: string; id: number }[] }
  const parts = new Map<string, Part>(), root: Part = { nodes: [], cells: [] }, placed: { part: string; name: string; at: number[][] }[] = []; let cur = root, mode = '', type: [number, number] = [0, 0], set = '', open: number[] = [], inst: typeof placed[0] | null = null, gen = 0;
  const run = async (b: Bytes, deep: number) => {
    for (const raw of lines(b)) {
      if (raw.startsWith('**') || !raw.trim()) continue;
      if (raw[0] === '*') {
        const w = raw.slice(1).split(',').map(s => s.trim()), k = w[0].toUpperCase().replace(/\s+/g, ' '), opt = (n: string) => { const f = w.find(x => x.toUpperCase().replace(/\s/g, '').startsWith(n + '=')); return f ? file(f.slice(f.indexOf('=') + 1)) : ''; }; mode = ''; open = [];
        if (k === 'NODE') mode = 'node'; else if (k === 'ELEMENT') { mode = 'cell'; type = abaqusType(opt('TYPE')); set = opt('ELSET') || opt('TYPE').toUpperCase(); }
        else if (k === 'PART') { cur = { nodes: [], cells: [] }; parts.set(opt('NAME').toUpperCase(), cur); } else if (k === 'END PART') cur = root;
        else if (k === 'INSTANCE') { inst = { part: opt('PART').toUpperCase(), name: opt('NAME'), at: [] }; placed.push(inst); cur = { nodes: [], cells: [] }; mode = 'place'; } else if (k === 'END INSTANCE') { if (cur.nodes.length) parts.set(inst!.part = `#${gen++}`, cur); cur = root; inst = null; }
        else if (k === 'INCLUDE' && deep < 4) { const d = await sibling(opt('INPUT')); if (d) await run(d, deep + 1); }
        continue;
      }
      if (mode === 'node') { const v = raw.split(','); if (v.length > 1) cur.nodes.push([N(v[0]), N(v[1]), N(v[2]), N(v[3])]); }
      else if (mode === 'cell') { for (const x of raw.split(',')) if (x.trim()) open.push(+x); if (type[1] && open.length > type[1] || !type[1] && !raw.trim().endsWith(',')) { const n = open.slice(1, type[1] ? type[1] + 1 : undefined); if (n.some(v => v !== v)) fail('Part of this file is damaged.'); if (type[0]) cur.cells.push({ t: type[0], n, set, id: open[0] }); open = []; } }
      else if (mode === 'place' && inst) inst.at.push(raw.split(',').map(N));
    }
  }; await run(b, 0);
  const make = (p: Part, name: string | undefined, at: number[][]) => {
    const d = new Deck(); d.g.name = name; const [t = [0, 0, 0], r] = at; let R: ((x: number, y: number, z: number) => number[]) | null = null;
    if (r && r.length >= 7) { const a = r.slice(0, 3), u = [r[3] - r[0], r[4] - r[1], r[5] - r[2]], l = Math.hypot(...u) || 1, [ux, uy, uz] = u.map(v => v / l), c = Math.cos(r[6] * Math.PI / 180), s = Math.sin(r[6] * Math.PI / 180); R = (x, y, z) => { x -= a[0]; y -= a[1]; z -= a[2]; const k = (ux * x + uy * y + uz * z) * (1 - c); return [a[0] + x * c + (uy * z - uz * y) * s + ux * k, a[1] + y * c + (uz * x - ux * z) * s + uy * k, a[2] + z * c + (ux * y - uy * x) * s + uz * k]; }; }
    for (const [id, x, y, z] of p.nodes) { let q = [x + (t[0] || 0), y + (t[1] || 0), z + (t[2] || 0)]; if (R) q = R(q[0], q[1], q[2]); d.point(id, q[0], q[1], q[2]); } for (const c of p.cells) d.cell(c.t, c.n, d.named(name && placed.length > 1 ? name : c.set), c.id); return d;
  };
  const out = root.nodes.length ? [make(root, undefined, [])] : []; for (const i of placed) { const p = parts.get(i.part); if (p?.nodes.length) out.push(make(p, i.name || undefined, i.at)); } if (!placed.length) for (const [n, p] of parts) if (p.nodes.length) out.push(make(p, n, []));
  // One numbering for the colours of all parts.
  const names = new Map<string, number>(); for (const d of out) { const to = new Map<number, number>(); for (const [k, n] of d.names) { if (!names.has(n)) names.set(n, names.size + 1); to.set(k, names.get(n)!); } for (let i = 0; i < d.part.n; i++) d.part.a[i] = to.get(d.part.a[i]) ?? 0; d.names = new Map([...names].map(([n, k]) => [k, n])); } return out.length ? out : fail('There is no mesh in this file.');
}

const NAS: Record<string, [number, number]> = { CQUAD4: [2, 4], CQUADR: [2, 4], CQUAD8: [2, 8], CTRIA3: [2, 3], CTRIAR: [2, 3], CTRIA6: [2, 6], CTETRA: [3, 10], CHEXA: [3, 20], CPENTA: [3, 15], CPYRAM: [3, 13], CPYRA: [3, 13], CBAR: [1, 2], CBEAM: [1, 2], CROD: [1, 2], CTUBE: [1, 2], CBEND: [1, 2], CBUSH: [1, 2], CVISC: [1, 2], CGAP: [1, 2], CSHEAR: [2, 4], CQUAD: [2, 8], CTRIAX6: [4, 6], CHEX8: [3, 8], CHEX20: [3, 20], CHEXA1: [3, 8], CHEXA2: [3, 8], CTRIA1: [2, 3], CTRIA2: [2, 3], CQUAD1: [2, 4], CQUAD2: [2, 4], CTRIAX: [2, 6], CTRAX3: [2, 3], CTRAX6: [2, 6], CQUADX: [2, 8], CQUADX4: [2, 4], CQUADX8: [2, 8], CPLSTN3: [2, 3], CPLSTN4: [2, 4], CPLSTS3: [2, 3], CPLSTS4: [2, 4] };
export async function nastran(b: Bytes, sibling: Sib): Promise<Deck> {
  const d = new Deck(), grids = new Map<number, [number, number, number, number]>(), systems = new Map<number, { t: string; r: number; p: number[]; g?: boolean }>(), panels: string[][] = []; let card: string[] = [];
  const flush = () => {
    const c = card; card = []; if (!c.length) return; const k = c[0];
    if (k === 'GRID') grids.set(N(c[1]), [N(c[2]), N(c[3]), N(c[4]), N(c[5])]); else if (/^CORD2[RCS]$/.test(k)) systems.set(N(c[1]), { t: k[5], r: N(c[2]), p: c.slice(3, 12).map(N) }); else if (/^CORD1[RCS]$/.test(k)) { systems.set(N(c[1]), { t: k[5], r: 0, p: c.slice(2, 5).map(N), g: true }); if (N(c[5])) systems.set(N(c[5]), { t: k[5], r: 0, p: c.slice(6, 9).map(N), g: true }); }
    else if (k === 'CAERO1') panels.push(c); else if (k === 'CONROD') d.cell(3, [N(c[2]), N(c[3])], -1, N(c[1])); else if (k === 'PLOTEL') d.cell(3, [N(c[2]), N(c[3])], -1);
    else if (NAS[k]) {
      const [dim, max] = NAS[k], id = N(c[1]), pid = N(c[2]) || id; let n = c.slice(3, 3 + max).map(N); if (dim === 1) { if (n[0] && n[1]) d.cell(3, n.slice(0, 2), pid, id); return; } if (dim === 4) return d.cell(22, n, pid, id, ORDER.tri6turn);
      const base = dim === 2 ? k.includes('TRI') || /3$/.test(k) ? 3 : 4 : k === 'CTETRA' ? 4 : k.startsWith('CHEX') ? 8 : k === 'CPENTA' ? 6 : 5, full = dim === 2 ? base * 2 : base === 4 ? 10 : base === 8 ? 20 : base === 6 ? 15 : 13; const whole = n.length >= full && n.slice(0, full).every(v => v > 0); n = n.slice(0, whole ? full : base); d.cell(dim === 2 ? plate(n.length) : solid(n.length), n, pid, id, whole ? base === 8 ? ORDER.hex20up : base === 6 ? ORDER.wedge15up : undefined : undefined);
    }
  };
  const run = async (b: Bytes, deep: number) => {
    let bulk = !/^\s*BEGIN\s+BULK/im.test(new TextDecoder('latin1').decode(b.subarray(0, 2e5)));
    for (let l of lines(b)) {
      const c = l.indexOf('$'); if (c >= 0) l = l.slice(0, c); if (!l.trim()) continue; if (/^\s*INCLUDE\b/i.test(l) && deep < 4) { flush(); const s = await sibling(file(l.trim().slice(7))).catch(() => null); if (s) await run(s, deep + 1); continue; } if (/^\s*BEGIN\s+(BULK|SUPER|AUX)/i.test(l)) { bulk = true; continue; } if (!bulk) continue; if (/^ENDDATA/i.test(l)) break; if (l.includes('\t')) l = l.replace(/\t/g, (_, i: number) => ' '.repeat(8 - i % 8));
      const more = /^[ +*,]/.test(l); let f: string[]; if (l.includes(',')) { f = l.split(',').map(s => s.trim()); if (f.length > 9) f.length = 9; while (f.length < 9) f.push(''); f[0] = f[0].replace(/\*$/, ''); } else { const star = /^.{0,7}\*/.test(l.slice(0, 8)); f = [l.slice(0, 8)]; const w = star ? 16 : 8, n = star ? 4 : 8; for (let i = 0; i < n; i++) f.push(l.slice(8 + i * w, 8 + (i + 1) * w).trim()); f[0] = f[0].replace('*', ''); }
      if (more) { if (card.length) { if (card.length < 400) card.push(...f.slice(1)); } } else { flush(); card = [f[0].trim().toUpperCase(), ...f.slice(1)]; }
    } flush();
  }; await run(b, 0);
  const frames = new Map<number, { o: number[]; a: number[][] } | null>(), place = (cs: number, x: number, y: number, z: number, deep = 0): number[] => {
    const s = systems.get(cs); if (!cs || !s || deep > 9) return [x, y, z]; let f = frames.get(cs); if (f === undefined) { frames.set(cs, null); const q = s.g ? s.p.map(i => { const g = grids.get(i); return g ? place(g[0], g[1], g[2], g[3], deep + 1) : [0, 0, 0]; }) : [0, 3, 6].map(i => place(s.r, s.p[i] ?? 0, s.p[i + 1] ?? 0, s.p[i + 2] ?? 0, deep + 1)), sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]), unit = (a: number[]) => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], k = unit(sub(q[1], q[0])), j = unit(cross(k, sub(q[2], q[0]))); f = { o: q[0], a: [cross(j, k), j, k] }; frames.set(cs, f); }
    if (!f) return [x, y, z]; const R = Math.PI / 180; if (s.t === 'C') [x, y] = [x * Math.cos(y * R), x * Math.sin(y * R)]; else if (s.t === 'S') [x, y, z] = [x * Math.sin(y * R) * Math.cos(z * R), x * Math.sin(y * R) * Math.sin(z * R), x * Math.cos(y * R)]; return [0, 1, 2].map(i => f.o[i] + f.a[0][i] * x + f.a[1][i] * y + f.a[2][i] * z);
  };
  for (const [id, g] of grids) { const p = place(g[0], g[1], g[2], g[3]); d.point(id, p[0], p[1], p[2]); }
  let free = 1e9; for (const c of panels) { const cs = N(c[3]), a = place(cs, N(c[9]), N(c[10]), N(c[11])), e = place(cs, N(c[13]), N(c[14]), N(c[15])), ca = N(c[12]), ce = N(c[16]), ns = Math.min(200, Math.max(1, N(c[4]) || 4)), nc = Math.min(200, Math.max(1, N(c[5]) || 4)), f = free; for (let i = 0; i <= ns; i++) for (let j = 0; j <= nc; j++) { const u = i / ns, v = j / nc; d.point(free++, a[0] + (e[0] - a[0]) * u + (ca + (ce - ca) * u) * v, a[1] + (e[1] - a[1]) * u, a[2] + (e[2] - a[2]) * u); } for (let i = 0; i < ns; i++) for (let j = 0; j < nc; j++) { const p = f + i * (nc + 1) + j; d.cell(9, [p, p + 1, p + nc + 2, p + nc + 1], d.g.cells ? -2 : N(c[1])); } }
  return d.xyz.n ? d : fail('There is no mesh in this file.');
}

const SOLIDS = new Set([5, 45, 46, 62, 64, 65, 69, 70, 72, 73, 80, 87, 90, 92, 95, 96, 97, 98, 107, 117, 119, 120, 122, 123, 147, 148, 164, 168, 185, 186, 187, 190, 215, 216, 217, 220, 221, 226, 227, 231, 232, 236, 237, 239, 240, 278, 279, 285, 291]), LINES = new Set([1, 3, 4, 8, 9, 10, 11, 12, 14, 16, 17, 18, 20, 23, 24, 31, 32, 33, 34, 37, 38, 39, 40, 44, 54, 59, 60, 61, 68, 160, 161, 165, 167, 178, 180, 184, 188, 189, 208, 209, 214, 288, 289, 290]), HIDE = new Set([169, 170, 171, 172, 173, 174, 175, 176, 177, 179, 200]);
export function ansys(b: Bytes): Deck {
  const d = new Deck(), s = new Scan(b), kinds = new Map<number, number>(), comp: string[] = [];
  const widths = (f: string) => { const m = f.match(/\((\d+)i(\d+)(?:,\s*(\d+)[ge](\d+))?/i); return m ? { n: +m[1], w: +m[2], fw: +(m[4] ?? 20) } : { n: 3, w: 8, fw: 16 }; };
  while (s.p < s.e) {
    const l = s.line(), k = l.slice(0, 8).trim().toUpperCase();
    if (/^ET ?,/.test(k)) { const w = l.split(','); kinds.set(N(w[1]), +(w[2] ?? '').replace(/^\D+/, '')); } else if (k.startsWith('CMBLOCK')) comp.push(l.split(',')[1]?.trim() ?? '');
    else if (k === 'ETBLOCK,') { s.line(); for (let r = s.line(); r.trim() && !/^\s*-1/.test(r); r = s.line()) { const w = r.trim().split(/\s+/); kinds.set(+w[0], +w[1]); if (s.p >= s.e) break; } }
    else if (k.startsWith('NBLOCK')) { const f = widths(s.line()); while (s.p < s.e) { const r = s.line(); if (/^\s*-1|^\s*N\s*,/i.test(r) || !r.trim()) break; const id = +r.slice(0, f.w), o = f.n * f.w; if (!(id > 0)) break; d.point(id, N(r.slice(o, o + f.fw)), N(r.slice(o + f.fw, o + 2 * f.fw)), N(r.slice(o + 2 * f.fw, o + 3 * f.fw))); } }
    else if (k.startsWith('EBLOCK')) {
      const full = /solid/i.test(l.split(',')[2] ?? ''), f = widths(s.line()); while (s.p < s.e) {
        const r = s.line(); if (/^\s*-1/.test(r) || !r.trim()) break; const v = cut(r, f.w).filter(x => x.trim()).map(Number); if (v.some(x => x !== x)) break; let n: number[], id: number, type: number, sect: number; if (full) { const c = v[8]; n = v.slice(11); if (n.length < c && c <= 20) n.push(...cut(s.line(), f.w).filter(x => x.trim()).map(Number)); n = n.slice(0, c || n.length); id = v[10]; type = kinds.get(v[1]) ?? 0; sect = v[1] * 1000 + v[0]; } else { id = v[0]; sect = v[1]; type = kinds.get(v[1]) ?? 0; n = v.slice(5); }
        if (HIDE.has(type)) continue; const solidish = SOLIDS.has(type) || !type && (n.length === 8 && full || n.length >= 10);
        if (n.length < 2) d.cell(1, n, sect, id); else if (LINES.has(type) || n.length === 2) d.cell(3, n.slice(0, 2), sect, id); else if (solidish) { if (n.length === 10) d.cell(24, n, sect, id); else if (n.length === 4) d.cell(10, n, sect, id); else if (n.length === 20 && new Set(n).size === 20) d.cell(25, n, sect, id); else d.brick(n.slice(0, 8), sect, id); }
        else { const c = n.length >= 4 ? n.slice(0, 4) : n; if (n.length === 6) d.cell(22, n, sect, id); else if (n.length === 8 && new Set(n).size === 8) d.cell(23, n, sect, id); else d.shell(c, sect, id); }
      }
    } else if (/^N ?,\s*\d/.test(k)) { const w = l.split(','); d.point(N(w[1]), N(w[2]), N(w[3]), N(w[4])); } else if (/^EN ?,\s*\d/.test(k)) { const n = l.split(',').slice(2).map(N).filter(v => v > 0); if (n.length === 8) d.brick(n, 1, N(l.split(',')[1])); else if (n.length > 2) d.shell(n.slice(0, 4), 1, N(l.split(',')[1])); else d.cell(3, n, 1); }
  }
  return d.xyz.n ? d : fail('There is no mesh in this file.');
}

export async function dyna(b: Bytes, sibling: Sib): Promise<Deck> {
  const d = new Deck();
  const run = async (b: Bytes, deep: number) => {
    let key = '', row = 0, long = false, title = '', hold: string[] = [];
    for (const l of lines(b)) {
      if (l[0] === '$' || !l.trim()) { if (l[0] !== '$' && key === 'PART' && row === 0) row = 1; continue; } if (l[0] === '*') { key = l.slice(1).trim().split(/[\s,]/)[0].toUpperCase(); row = 0; hold = []; if (/^KEYWORD.*LONG\s*=\s*Y/i.test(l.slice(1))) long = true; if (key.endsWith('+')) key = key.slice(0, -1); continue; }
      const cells = (w: number[]) => { if (l.includes(',')) return l.split(','); let p = 0; return w.map(n => l.slice(p, p += long ? 20 : n)); }, i8 = (n: number) => cells(Array(n).fill(8)).map(N);
      if (key === 'NODE') { const v = cells([8, 16, 16, 16]); if (N(v[0]) > 0) d.point(N(v[0]), N(v[1]), N(v[2]), N(v[3])); }
      else if (key.startsWith('ELEMENT_SOLID')) { const v = i8(10); if (row === 0) { if (v.slice(2).some(x => x > 0)) d.brick(tetra(v.slice(2)), v[1], v[0]); else { hold = [String(v[0]), String(v[1])]; row = 1; } } else { const n = i8(10).filter(x => x > 0); if (n.length === 10 && new Set(n).size === 10) d.cell(24, n, +hold[1], +hold[0]); else d.brick(tetra(n.slice(0, 8)), +hold[1], +hold[0]); row = 0; } }
      else if (key.startsWith('ELEMENT_SHELL') || key.startsWith('ELEMENT_TSHELL')) { const extra = /THICKNESS|BETA|MCID|OFFSET|DOF/.test(key); if (extra && row) { row = 0; continue; } const v = i8(10), t = key.startsWith('ELEMENT_T'); if (t) d.brick(v.slice(2), v[1], v[0]); else { const n = v.slice(2, 6); d.shell(n[3] ? n : [n[0], n[1], n[2], n[2]], v[1], v[0]); } if (extra) row = 1; }
      else if (/^ELEMENT_(BEAM|DISCRETE|SEATBELT)$/.test(key)) { const v = i8(4); if (v[2] && v[3]) d.cell(3, v.slice(2, 4), v[1], v[0]); }
      else if (/^PART(_|$)/.test(key) && !/PART_MOVE|COMPOSITE/.test(key)) { if (row % 2 === 0) title = l.trim(); else { const id = N(cells([10])[0]); if (id) d.names.set(id, title || `Part ${id}`); } if (key === 'PART') row++; else if (row < 2) row++; }
      else if (/^INCLUDE(_|$)/.test(key) && deep < 4 && !/PATH/.test(key)) { const s = await sibling(file(l)).catch(() => null); if (s) await run(s, deep + 1); }
    }
  }; await run(b, 0); return d.xyz.n ? d : fail('There is no mesh in this file.');
}
const tetra = (n: number[]) => { const m = n.filter(v => v > 0); return m.length === 4 ? [...m, m[3], m[3], m[3], m[3]] : m.length === 6 ? [m[0], m[1], m[2], m[3], m[4], m[4], m[5], m[5]] : m; };

export function radioss(b: Bytes): Deck {
  const d = new Deck(); let key = '', pid = 0, row = 0;
  for (const l of lines(b)) {
    if (l[0] === '#' || !l.trim()) continue; if (l[0] === '/') { const w = l.slice(1).trim().split('/'); key = w[0].toUpperCase(); pid = +(w[1] ?? 0) || 0; row = 0; continue; } const v = cut(l, 10).map(N);
    if (key === 'NODE') d.point(+l.slice(0, 10), N(l.slice(10, 30)), N(l.slice(30, 50)), N(l.slice(50, 70))); else if (key === 'PART') { if (row++ === 0) d.names.set(pid, l.trim()); } else if (key === 'SHELL') d.shell(v.slice(1, 5), pid, v[0]); else if (key === 'SH3N') d.cell(5, v.slice(1, 4), pid, v[0]); else if (key === 'BRICK') d.brick(v.slice(1, 9), pid, v[0]); else if (key === 'TETRA4') d.cell(10, v.slice(1, 5), pid, v[0]); else if (key === 'PENTA6') d.cell(13, v.slice(1, 7), pid, v[0]); else if (/^(BEAM|TRUSS|SPRING)$/.test(key)) d.cell(3, v.slice(1, 3), pid, v[0]);
    else if (key === 'TETRA10') { if (row++ % 2 === 0) d.g.name = String(v[0]); else d.cell(24, v.slice(0, 10), pid); }
  }
  d.g.name = undefined; return d.xyz.n ? d : fail('There is no mesh in this file.');
}

const FE: Record<number, [number, number[]?]> = { 41: [5], 51: [5], 61: [5], 71: [5], 74: [5], 81: [5], 91: [5], 42: [22, ORDER.tri6turn], 52: [22, ORDER.tri6turn], 62: [22, ORDER.tri6turn], 72: [22, ORDER.tri6turn], 82: [22, ORDER.tri6turn], 92: [22, ORDER.tri6turn], 44: [9], 54: [9], 64: [9], 75: [9], 84: [9], 94: [9], 45: [23, ORDER.quad8turn], 55: [23, ORDER.quad8turn], 65: [23, ORDER.quad8turn], 85: [23, ORDER.quad8turn], 95: [23, ORDER.quad8turn], 111: [10], 112: [13], 113: [26, ORDER.wedge15turn], 114: [13], 115: [12], 116: [25, ORDER.hex20turn], 118: [24, ORDER.tet10turn], 104: [12], 101: [13] };
export function unv(b: Bytes): Deck {
  const d = new Deck(), s = new Scan(b), results: { name: string; n: number; ids: number[]; v: number[]; cell: boolean }[] = []; const end = (l: string) => /^\s*-1\s*$/.test(l);
  const groups = new Map<number, string>(), member = new Map<number, number>();
  while (s.p < s.e) {
    if (!end(s.line())) continue; const id = parseInt(s.line()); const ints = (l: string) => l.trim().split(/\s+/).map(Number);
    if (id === 2411 || id === 781 || id === 15) for (let l = s.line(); !end(l) && s.p < s.e; l = s.line()) { const h = ints(l); if (id === 15) { d.point(h[0], h[4], h[5], h[6]); continue; } const p = s.line().trim().split(/\s+/).map(N); d.point(h[0], p[0], p[1], p[2]); }
    else if (id === 2412 || id === 780) for (let l = s.line(); !end(l) && s.p < s.e; l = s.line()) { const h = ints(l), t = h[1], k = id === 780 ? h[7] : h[5], beam = t >= 11 && t <= 32 || t === 121 || t === 122; if (beam) s.line(); const n: number[] = []; if (!(k > 0 && k < 100)) fail('Part of this file is damaged.'); while (n.length < k && s.p < s.e) n.push(...ints(s.line())); if (beam) d.cell(n.length === 3 ? 21 : 3, n.length === 3 ? [n[0], n[2], n[1]] : n, h[2], h[0]); else if (FE[t]) d.cell(FE[t][0], n, h[2], h[0], FE[t][1]); }
    else if (id === 2414 || id === 55 || id === 57) {
      let cell = false, name = '', h: number[]; if (id === 2414) { s.line(); name = s.line().trim(); cell = parseInt(s.line()) !== 1; for (let i = 0; i < 5; i++) s.line(); h = ints(s.line()); for (let i = 0; i < 4; i++) s.line(); } else { name = s.line().trim(); for (let i = 0; i < 4; i++) s.line(); h = ints(s.line()); s.line(); s.line(); }
      const n = h[5] ?? 1, r = { name: name === 'NONE' ? 'Result' : name, n, ids: [] as number[], v: [] as number[], cell }; if (id !== 57 && !(cell && id === 2414 && false) && n > 0 && n < 100) for (let l = s.line(); !end(l) && s.p < s.e; l = s.line()) { r.ids.push(ints(l)[0]); const v: number[] = []; while (v.length < n && s.p < s.e) v.push(...s.line().trim().split(/\s+/).map(N)); r.v.push(...v.slice(0, n)); } if (r.ids.length) results.push(r); 
    } else if (id === 2467 || id === 2477 || id === 2435 || id === 2452) { for (let l = s.line(); !end(l) && s.p < s.e; l = s.line()) { const h = ints(l), n = h[7], name = s.line().trim(); groups.set(h[0], name); let k = 0; while (k < n && s.p < s.e) { const v = ints(s.line()); for (let i = 0; i + 3 < v.length + 0 || i + 1 < v.length; i += 4) { if (v[i] === 8) member.set(v[i + 1], h[0]); k++; } } } }
    else while (s.p < s.e && !end(s.line()));
  }
  if (member.size && groups.size > 1) { for (const [e, g] of member) { const c = d.cells.get(e); if (c >= 0) d.part.a[c] = g; } d.names = groups; }
  for (const r of results.slice(-8)) (r.cell ? d.g.cd : d.g.pd).push(d.values(r.name, r.n === 6 && !/stress|strain/i.test(r.name) ? 6 : r.n, r.ids, r.v, r.cell)); for (const f of d.g.pd) if (f.n === 6 && !/stress|strain/i.test(f.name)) { const m = f.a.length / 6, a = new Float64Array(m * 3); for (let i = 0; i < m; i++) for (let j = 0; j < 3; j++) a[i * 3 + j] = f.a[i * 6 + j]; f.a = a; f.n = 3; }
  return d.xyz.n ? d : fail('There is no mesh in this file.');
}
