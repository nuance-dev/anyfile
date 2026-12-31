import type { Opened, View } from '../../core/types.ts';
import { bases, linesOf, many } from './base.ts';

export interface Seq { name: string; note?: string; seq: string }
export interface Aligned { rows: Seq[]; extra?: { name: string; seq: string }[]; title?: string }
const E = '\x1b[', OFF = `${E}0m`, BOLD = `${E}1m`, DIM = `${E}2m`;
export const strong = (s: string) => BOLD + s + OFF, quiet = (s: string) => DIM + s + OFF;

/* Letters by what they are: four bases, or amino acids by their chemistry. */
type Look = { code: string; rgb: [number, number, number] };
const look = (code: number, r: number, g: number, b: number): Look => ({ code: `${E}0;${code}m`, rgb: [r, g, b] });
const green = look(32, 190, 232, 198), blue = look(34, 192, 215, 250), amber = look(33, 251, 226, 164), red = look(31, 248, 194, 198), pink = look(35, 233, 200, 240), teal = look(36, 184, 230, 234), sand = look(33, 251, 214, 180), straw = look(33, 243, 233, 158);
const NT: Record<string, Look> = { A: green, C: blue, G: amber, T: red, U: red };
const AA: Record<string, Look> = {}; for (const [s, l] of [['AVILMC', blue], ['FWYH', teal], ['KR', red], ['DE', pink], ['STNQ', green], ['G', sand], ['P', straw]] as const) for (const c of s) AA[c] = l;
export const protein = (seqs: Iterable<string>) => { let n = 0, nt = 0; for (const s of seqs) { for (let i = 0; i < s.length && n < 6000; i++) { const c = s.charCodeAt(i) & 0xdf; if (c < 65 || c > 90) continue; n++; if (c === 65 || c === 67 || c === 71 || c === 84 || c === 85 || c === 78) nt++; } if (n >= 6000) break; } return n > 0 && nt / n < .85; };
const lookUp = (aa: boolean) => { const t: (Look | undefined)[] = []; for (const [k, v] of Object.entries(aa ? AA : NT)) { t[k.charCodeAt(0)] = v; t[k.toLowerCase().charCodeAt(0)] = v; } return t; };
const SETS = [lookUp(false), lookUp(true)];
export function paint(s: string, aa: boolean, tiles = false): string {
  // Ink is set once and only the tile changes, which keeps a line of 80 residues under the 2000 characters the text view draws whole.
  const t = SETS[+aa]; let out = tiles ? `${E}0;38;2;28;30;38m` : '', from = 0, cur: Look | undefined | null = null;
  for (let i = 0; i <= s.length; i++) { const l = i < s.length ? t[s.charCodeAt(i)] : null; if (l === cur && i < s.length) continue; if (i > from) out += (cur ? tiles ? `${E}22;48;2;${cur.rgb.join(';')}m` : cur.code : tiles ? `${E}2;49m` : OFF + DIM) + s.slice(from, i); from = i; cur = l; }
  return out + OFF;
}
const CAP = 2.5e6;   // letters that get a colour; beyond this the text itself is what counts

export function fasta(text: string): Seq[] {
  const out: Seq[] = []; let name = '', note = '', parts: string[] = [], on = false; const push = () => { if (on) out.push({ name, note, seq: parts.join('') }); };
  for (const l of linesOf(text)) { if (l[0] === '>') { push(); on = true; parts = []; const m = /^>\s*(\S*)\s*(.*)$/.exec(l)!; name = m[1]; note = m[2]; } else if (l[0] !== ';' && (on || l.trim())) { on = true; parts.push(l.replace(/\s+/g, '')); } }
  push(); if (!out.length) throw new Error('no sequences'); return out;
}
export const plain = (text: string): View => ({ kind: 'text', text, lang: 'text', wrap: false });
export const coloured = (text: string): View => ({ kind: 'text', text, lang: 'ansi', wrap: false });

/** A long sequence in numbered lines of ten by six, the way records print it. */
export function sheet(s: string, aa = protein([s])): View {
  const w = Math.max(String(s.length).length, 4), out: string[] = [], colour = s.length < CAP; for (let i = 0; i < s.length; i += 60) { let l = `${colour ? DIM : ''}${String(i + 1).padStart(w)}${colour ? OFF : ''}  `; for (let k = i; k < Math.min(i + 60, s.length); k += 10) { const p = s.slice(k, Math.min(k + 10, i + 60)); l += (colour ? paint(p, aa) : p) + ' '; } out.push(l); }
  return colour ? coloured(out.join('\n')) : plain(out.join('\n'));
}
export function showFasta(text: string, name: string): Opened {
  const all = fasta(text), n = all.reduce((a, s) => a + s.seq.length, 0), aa = protein(all.map(s => s.seq)), same = all.length > 1 && all.every(s => s.seq.length === all[0].seq.length) && all[0].seq.length > 0;
  if (same && (all.some(s => /[-.]/.test(s.seq)) || /\.(a2m|a3m|afa|mfa|afasta)/i.test(name))) return showAligned([{ rows: all }]);
  if (/\.a3m/i.test(name) || all.length > 1 && all.some(s => /[a-z]/.test(s.seq)) && all.some(s => /-/.test(s.seq)) && all.every(s => s.seq.replace(/[a-z.]/g, '').length === all[0].seq.replace(/[a-z.]/g, '').length)) return showAligned([{ rows: all.map(s => ({ ...s, seq: s.seq.replace(/[a-z.]/g, '') })) }], { Hidden: 'letters the first sequence does not have' });
  const facts = { Sequences: many(all.length), Length: bases(n, aa ? 'amino acids' : 'bases'), ...(aa || n > 5e7 ? {} : { 'G and C': gc(all.map(s => s.seq)) }) };
  if (n > CAP) return { view: plain(text), facts };
  const out: string[] = []; for (const s of all) { if (out.length) out.push(''); out.push(strong(s.name || 'Sequence') + (s.note ? ' ' + quiet(s.note) : '')); for (let i = 0; i < s.seq.length; i += 80) out.push(paint(s.seq.slice(i, i + 80), aa)); }
  return { view: coloured(out.join('\n')), facts, also: [{ name: 'Source', view: plain(text) }] };
}
export function gc(seqs: string[]) { let g = 0, n = 0; for (const s of seqs) for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i) & 0xdf; if (c === 71 || c === 67) { g++; n++; } else if (c === 65 || c === 84 || c === 85) n++; } return n ? `${(g / n * 100).toFixed(1)}%` : undefined; }

const BARS = '▁▂▃▄▅▆▇█';
export function showFastq(text: string, cut = false): Opened {
  const reads: { name: string; seq: string; q: string }[] = []; const it = linesOf(text); let n = 0, total = 0, low = 255, sum = 0, high = 0;
  for (let r = it.next(); !r.done; r = it.next()) {
    if (!r.value) continue; if (r.value[0] !== '@') { if (!total) throw new Error('not FASTQ'); break; } const name = r.value.slice(1); let seq = '', q = '', l = it.next(); while (!l.done && l.value[0] !== '+') { seq += l.value; l = it.next(); } if (l.done) break;
    while (q.length < seq.length) { l = it.next(); if (l.done) break; q += l.value; } if (q.length !== seq.length) { if (!total) throw new Error('reads and qualities differ in length'); break; } if (!seq.length) it.next();
    total++; n += seq.length; if (total <= 5000) for (let i = 0; i < q.length; i++) { const c = q.charCodeAt(i); if (c < low) low = c; if (c > high) high = c; } if (reads.length < 20000 && n < 3e6) reads.push({ name, seq, q });
  }
  if (!total) throw new Error('no reads'); const base = low < 59 ? 33 : high > 74 ? 64 : 33, out: string[] = [], counts: number[] = [], sums: number[] = []; let good = 0, seen = 0;
  for (const r of reads) {
    if (out.length) out.push(''); out.push(strong(r.name)); for (let i = 0; i < r.seq.length; i += 100) {
      out.push(paint(r.seq.slice(i, i + 100), false)); let bars = '', was = ''; for (let k = i; k < Math.min(i + 100, r.q.length); k++) { const v = r.q.charCodeAt(k) - base, c = v >= 28 ? `${E}0;32m` : v >= 20 ? `${E}0;33m` : `${E}0;31m`; if (c !== was) bars += was = c; bars += BARS[Math.max(0, Math.min(7, Math.floor(v / 5.2)))]; } out.push(bars + OFF);
    }
    for (let i = 0; i < r.q.length; i++) { const v = r.q.charCodeAt(i) - base; seen++; sum += v; if (v >= 30) good++; if (i < 5000) { counts[i] = (counts[i] ?? 0) + 1; sums[i] = (sums[i] ?? 0) + v; } }
  }
  const x = Float64Array.from(counts, (_, i) => i + 1), y = Float64Array.from(counts, (c, i) => sums[i] / c);
  return { view: coloured(out.join('\n')), facts: { Reads: many(total) + (cut ? ' or more' : ''), Bases: many(n), 'Average quality': seen ? (sum / seen).toFixed(1) : undefined, 'Good bases': seen ? `${(good / seen * 100).toFixed(0)}%` : undefined, ...(reads.length < total ? { Shown: `the first ${many(reads.length)} reads` } : {}) }, also: [...(x.length > 1 ? [{ name: 'Quality', view: { kind: 'chart' as const, series: [{ x, y }], x: 'Position in read', y: 'Average quality' } }] : []), ...(text.length < 5e7 ? [{ name: 'Source', view: plain(text) }] : [])] };
}

/** Sequences on top of each other, in blocks, every residue on a tile of its colour. */
export function showAligned(sets: Aligned[], more: Record<string, string> = {}, source?: string): Opened {
  const out: string[] = []; sets = sets.filter(s => s.rows.length); if (!sets.length) throw new Error('no sequences'); const cells = sets.reduce((a, s) => a + s.rows.length * s.rows[0].seq.length, 0), tint = cells < 1.2e6; let aa = false, sameCols = 0, cols = 0;
  for (const set of sets) {
    const len = Math.max(...set.rows.map(r => r.seq.length)), w = Math.min(30, Math.max(...[...set.rows, ...set.extra ?? []].map(r => r.name.length), 4)), short = (s: string) => (s.length > w ? s.slice(0, w - 1) + '…' : s).padEnd(w); aa = protein(set.rows.map(r => r.seq)); cols += len; if (!len) continue;
    const at = set.rows.map(() => 0), num = String(len).length, keep = set.rows.length > 1 && set.rows.length * len < 2e7 ? conserved(set.rows, len) : null; if (keep) for (const k of keep) if (k === 1) sameCols++;
    if (set.title) out.push(strong(set.title));
    for (let i = 0; i < len; i += 80) {
      const wide = Math.min(80, len - i); let rule = ''; for (let k = i; k < i + wide; k += 10) rule += (k + 10 <= i + wide ? String(k + 10) : '').padStart(Math.min(10, i + wide - k)); out.push(' '.repeat(w + 2) + (tint ? quiet(rule) : rule));
      set.rows.forEach((r, j) => { const p = r.seq.slice(i, i + 80); let c = 0; for (let k = 0; k < p.length; k++) { const x = p.charCodeAt(k) & 0xdf; if (x >= 65 && x <= 90) c++; } at[j] += c; out.push(tint ? `${short(r.name)}  ${paint(p, aa, true)} ${quiet(String(at[j]).padStart(num))}` : `${short(r.name)}  ${p.padEnd(80)} ${at[j]}`); });
      for (const x of set.extra ?? []) out.push(tint ? quiet(`${short(x.name)}  ${x.seq.slice(i, i + 80)}`) : `${short(x.name)}  ${x.seq.slice(i, i + 80)}`);
      if (keep) { const b = [...keep.subarray(i, i + 80)].map(v => v < .3 ? ' ' : BARS[Math.min(7, Math.floor(v * 8))]).join(''); out.push(tint ? `${' '.repeat(w)}  ${E}0;34m${b}${OFF}` : `${' '.repeat(w)}  ${b}`); }
      out.push('');
    }
  }
  const one = sets.length === 1 ? sets[0] : null, map = one && one.rows.length >= 6 ? overview(one.rows, aa) : null;
  return { view: (tint ? coloured : plain)(out.join('\n').trimEnd()), facts: { Sequences: many(Math.max(...sets.map(s => s.rows.length))), ...(sets.length > 1 ? { Alignments: many(sets.length) } : {}), Columns: many(cols), ...(sameCols ? { 'Fully the same': `${many(sameCols)} columns` } : {}), ...more }, also: [...(map ? [{ name: 'Overview', view: map }] : []), ...(source !== undefined ? [{ name: 'Source', view: plain(source) }] : [])] };
}
function conserved(rows: Seq[], len: number) { const out = new Float32Array(len), c = new Uint32Array(26); for (let i = 0; i < len; i++) { c.fill(0); let top = 0; for (const r of rows) { const x = (r.seq.charCodeAt(i) & 0xdf) - 65; if (x >= 0 && x < 26 && ++c[x] > top) top = c[x]; } out[i] = top > 1 ? top / rows.length : 0; } return out; }
function overview(rows: Seq[], aa: boolean): View | null {
  const w = Math.max(...rows.map(r => r.seq.length)), h = rows.length; if (w * h > 3e7 || w > 16000 || h > 16000) return null; const rgba = new Uint8Array(w * h * 4).fill(255), t = SETS[+aa];
  rows.forEach((r, y) => { for (let x = 0; x < r.seq.length; x++) { const ch = r.seq.charCodeAt(x), l = t[ch], o = (y * w + x) * 4, k = (ch & 0xdf) >= 65 && (ch & 0xdf) <= 90; const c = l ? l.rgb.map(v => 255 - (255 - v) * 1.9) : k ? [205, 207, 212] : [250, 250, 251]; for (let i = 0; i < 3; i++) rgba[o + i] = Math.max(0, c[i]); } });
  return { kind: 'image', w, h, rgba, pixelated: true };
}

/* Alignment files */
/** Interleaved blocks of "name residues", which Clustal, GCG and Stockholm all are. */
export function clustal(text: string): Aligned {
  const by = new Map<string, string[]>(); let first = true;
  for (const l of linesOf(text)) { if (first) { if (l.trim()) first = false; continue; } const m = /^(\S+)\s+([A-Za-z*.?-]+(?:\s[A-Za-z*.?-]+)*)(?:\s+\d+)?\s*$/.exec(l); if (!m || !/[A-Za-z-]/.test(m[2])) continue; const p = by.get(m[1]); if (p) p.push(m[2].replace(/\s/g, '')); else by.set(m[1], [m[2].replace(/\s/g, '')]); }
  return { rows: [...by].map(([name, p]) => ({ name, seq: p.join('') })) };
}
export function msf(text: string): Aligned {
  const names = [...text.matchAll(/^\s*Name:\s*(\S+)/gm)].map(m => m[1]), by = new Map(names.map(n => [n, [] as string[]])), at = text.search(/^\/\//m); if (at < 0 || !names.length) throw new Error('no alignment');
  for (const l of linesOf(text.slice(at + 2))) { const m = /^\s*(\S+)\s+(.+)$/.exec(l), p = m && by.get(m[1]); if (p) p.push(m![2].replace(/\s/g, '')); } const rows = [...by].map(([name, p]) => ({ name, seq: p.join('').replace(/[.~]/g, '-') })); const len = Math.max(...rows.map(r => r.seq.length)); return { rows: rows.map(r => ({ ...r, seq: r.seq.padEnd(len, '-') })) };
}
export function stockholm(text: string): { sets: Aligned[]; title?: string; trees: string[] } {
  const sets: Aligned[] = [], trees: string[] = []; let by = new Map<string, string[]>(), gc = new Map<string, string[]>(), id = '', de = '', nh = ''; let title: string | undefined;
  const end = () => { if (by.size) { sets.push({ rows: [...by].map(([name, p]) => ({ name, seq: p.join('').replace(/\./g, '-') })), extra: [...gc].map(([name, p]) => ({ name: name === 'SS_cons' ? 'structure' : name === 'RF' ? 'reference' : name.replace(/_/g, ' '), seq: p.join('') })), title: [id, de].filter(Boolean).join('  ') || undefined }); title ??= de || id || undefined; if (nh) trees.push(nh); } by = new Map(); gc = new Map(); id = de = nh = ''; };
  const add = (m: Map<string, string[]>, k: string, v: string) => { const p = m.get(k); if (p) p.push(v); else m.set(k, [v]); };
  for (const l of linesOf(text)) { if (l.startsWith('//')) { end(); continue; } let m; if (l[0] === '#') { if ((m = /^#=GF\s+(\S+)\s+(.*)$/.exec(l))) { if (m[1] === 'ID') id = m[2].trim(); if (m[1] === 'DE') de = m[2].trim(); if (m[1] === 'NH') nh += m[2]; } else if ((m = /^#=GC\s+(\S+)\s+(\S+)/.exec(l))) add(gc, m[1], m[2]); continue; } if ((m = /^(\S+)\s+(\S+)\s*$/.exec(l))) add(by, m[1], m[2]); }
  end(); return { sets, title, trees };
}
export function phylip(text: string): Aligned {
  const lines = [...linesOf(text)].filter(l => l.trim()), m = /^\s*(\d+)\s+(\d+)/.exec(lines[0] ?? ''); if (!m) throw new Error('no size line'); const n = +m[1], len = +m[2]; if (!n || !len || n > lines.length) throw new Error('not an alignment');
  const letters = (s: string) => s.replace(/[\s\d]/g, ''), split = (l: string): [string, string] => { const r = /^(\S+)\s+(\S.*)$/.exec(l); if (r && !(l.length > 10 && /^.{10}\S/.test(l) && r[1].length > 10)) { const strict = l.slice(0, 10).trim(); if (/^\S+ +\S+ *$/.test(l.slice(0, 10)) && letters(l.slice(10)).length % 10 === 0 && letters(r[2]).length % 10 !== 0) return [strict, letters(l.slice(10))]; return [r[1], letters(r[2])]; } return [l.slice(0, 10).trim(), letters(l.slice(10))]; };
  const whole = (rows: Seq[]) => rows.length === n && rows.every(r => r.seq.length === len);
  const inter = () => { const rows = lines.slice(1, n + 1).map(l => { const [name, seq] = split(l); return { name, seq }; }); for (let i = n + 1; i < lines.length; i++) rows[(i - 1) % n].seq += letters(lines[i]); return rows; };
  const seq = () => { const rows: Seq[] = []; let i = 1; while (i < lines.length && rows.length < n) { const [name, s] = split(lines[i++]); const r = { name, seq: s }; while (r.seq.length < len && i < lines.length) r.seq += letters(lines[i++]); rows.push(r); } return rows; };
  for (const f of [inter, seq]) { const r = f(); if (whole(r)) return { rows: r }; } throw new Error('the sequences do not have the promised length');
}
export function distances(text: string): { names: string[]; d: number[][] } | null {
  const t = text.trim().split(/\s*\n\s*/), n = +t[0]; if (!Number.isInteger(n) || n < 2 || n > 5000) return null; const names: string[] = [], d: number[][] = []; let row: number[] | null = null;
  for (const l of t.slice(1)) { const p = l.split(/\s+/); if (!row || /[A-Za-z]/.test(p[0]) && row.length) { names.push(p.shift()!); d.push(row = []); } for (const v of p) { if (!Number.isFinite(+v)) return null; row.push(+v); } } if (names.length !== n) return null;
  const square = d.every(r => r.length === n), low = d.every((r, i) => r.length === i || r.length === i + 1); if (!square && !low) return null; return { names, d: d.map((r, i) => names.map((_, j) => square ? r[j] : i === j ? 0 : i > j ? r[j] : d[j][i])) };
}
/** Blocks of a multiple genome alignment. */
export function mafBlocks(text: string): Aligned[] {
  const out: Aligned[] = []; let cur: Aligned | null = null, n = 0; const end = () => { if (cur?.rows.length) out.push(cur); cur = null; };
  for (const l of linesOf(text)) { if (l[0] === 'a' && /^a(\s|$)/.test(l)) { end(); if (n > 1.2e6 || out.length > 4000) break; const s = /score=(\S+)/.exec(l); cur = { rows: [], title: s ? `Score ${many(Math.round(+s[1]))}` : 'Alignment' }; } else if (l[0] === 's' && cur) { const p = l.trim().split(/\s+/); if (p.length >= 7) { cur.rows.push({ name: p[1], seq: p[6] }); n += p[6].length; if (cur.rows.length === 1) cur.title = `${p[1]}  ${many(+p[2] + 1)} to ${many(+p[2] + +p[3])}`; } } else if (!l.trim()) end(); }
  end(); return out;
}
export function axt(text: string): Aligned[] {
  const out: Aligned[] = [], L = [...linesOf(text)].filter(l => l && l[0] !== '#'); for (let i = 0; i + 2 < L.length && out.length < 4000; i += 3) { const p = L[i].split(/\s+/); if (p.length < 8) break; out.push({ title: `${p[1]}  ${many(+p[2])} to ${many(+p[3])}   and   ${p[4]}  ${many(+p[5])} to ${many(+p[6])}${p[7] === '-' ? ', reversed' : ''}`, rows: [{ name: p[1], seq: L[i + 1] }, { name: p[4], seq: L[i + 2] }] }); } if (!out.length) throw new Error('no alignments'); return out;
}
