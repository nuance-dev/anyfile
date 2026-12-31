import { ascii, Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened, View } from '../../core/types.ts';
import { linesOf, many, table, unzip, words } from './base.ts';
import { clip, f1, nice, place, say, SOFT, svg } from './draw.ts';
import { coloured, fasta, paint, plain, strong } from './seqs.ts';

interface Read { ref: number; pos: number; end: number; name: string; flag: number; mapq: number; ops: ArrayLike<number>; seq: () => string; md?: () => string | undefined; diff?: [number, string][] }
interface Reads { refs: { name: string; length: number }[]; reads: Read[]; total: number; mapped: number; header: string; cut?: boolean }
const OPS = 'MIDNSHP=X', EATS = [1, 0, 1, 1, 0, 0, 0, 1, 1], TAKES = [1, 1, 0, 0, 1, 0, 0, 1, 1], MOST = 400000;
const span = (ops: ArrayLike<number>) => { let n = 0; for (let i = 0; i < ops.length; i++) if (EATS[ops[i] & 15]) n += ops[i] >>> 4; return n; };
const refsOf = (h: string) => [...h.matchAll(/^@SQ\t(.*)$/gm)].map(m => ({ name: /(?:^|\t)SN:([^\t\r]+)/.exec(m[1])?.[1] ?? '', length: +(/(?:^|\t)LN:(\d+)/.exec(m[1])?.[1] ?? 0) }));

export function sam(text: string): Reads {
  let header = ''; const reads: Read[] = []; let total = 0, mapped = 0; const refs: Reads['refs'] = [], ids = new Map<string, number>();
  for (const l of linesOf(text)) {
    if (l[0] === '@' && /^@[A-Z]{2}\t/.test(l)) { header += l + '\n'; continue; } if (!l) continue; const p = l.split('\t'); if (p.length < 11 || !/^\d+$/.test(p[1])) { if (!total) throw new Error('not SAM'); continue; }
    if (!total) for (const r of refsOf(header)) { ids.set(r.name, refs.length); refs.push(r); } total++; const flag = +p[1], pos = +p[3] - 1; let ref = p[2] === '*' ? -1 : ids.get(p[2]) ?? -2; if (ref === -2) { ref = refs.length; ids.set(p[2], ref); refs.push({ name: p[2], length: 0 }); } if (!(flag & 4) && ref >= 0) mapped++; if (reads.length >= MOST) continue;
    const ops = p[5] === '*' ? [] : [...p[5].matchAll(/(\d+)([MIDNSHP=X])/g)].map(m => (+m[1] << 4 | OPS.indexOf(m[2])) >>> 0), seq = p[9] === '*' ? '' : p[9], md = p.slice(11).find(t => t.startsWith('MD:Z:'))?.slice(5); reads.push({ ref: flag & 4 ? -1 : ref, pos, end: pos + span(ops), name: p[0], flag, mapq: +p[4], ops, seq: () => seq, md: () => md });
  } if (!total && !header) throw new Error('no reads'); return { refs: refs.length ? refs : refsOf(header), reads, total, mapped, header };
}
const NIB = '=ACMGRSVTWYHKDBN';
export async function bam(file: Bytes): Promise<Reads> {
  const { data, cut } = await unzip(file), r = new Reader(data); if (r.str(4) !== 'BAM\x01') throw new Error('not BAM'); const header = r.text(r.u32()), n = r.u32(); if (n > r.left / 8) throw new Error('damaged'); const refs = []; for (let i = 0; i < n; i++) { const name = r.text(r.u32()); refs.push({ name, length: r.u32() }); }
  const reads: Read[] = []; let total = 0, mapped = 0;
  while (r.left >= 36) {
    const size = r.u32(), at = r.pos; if (size < 32 || size > r.left) break; const ref = r.i32(), pos = r.i32(), ln = r.u8(), mapq = r.u8(); r.skip(2); const nc = r.u16(), flag = r.u16(), ls = r.u32(); total++; if (!(flag & 4) && ref >= 0) mapped++;
    const o = at + 32 + ln, so = o + nc * 4, to = so + ((ls + 1) >> 1) + ls; if (to > at + size) break;
    if (reads.length < MOST) {
      const ops = new Uint32Array(nc); for (let i = 0; i < nc; i++) ops[i] = r.v.getUint32(o + i * 4, true);
      reads.push({ ref: flag & 4 || ref >= n ? -1 : ref, pos, end: pos + span(ops), name: ascii(data, at + 32, Math.max(0, ln - 1)), flag, mapq, ops, seq: () => { let s = ''; for (let i = 0; i < ls; i++) { const b = data[so + (i >> 1)]; s += NIB[i & 1 ? b & 15 : b >> 4]; } return s; }, md: () => tag(data, to, at + size, 'MD') });
    } r.seek(at + size);
  } return { refs, reads, total, mapped, header, cut };
}
const SIZE: Record<string, number> = { A: 1, c: 1, C: 1, s: 2, S: 2, i: 4, I: 4, f: 4 };
function tag(b: Bytes, p: number, end: number, want: string): string | undefined {
  while (p + 3 < end) { const k = String.fromCharCode(b[p], b[p + 1]), t = String.fromCharCode(b[p + 2]); p += 3; if (t === 'Z' || t === 'H') { let e = p; while (e < end && b[e]) e++; if (k === want) return ascii(b, p, e - p); p = e + 1; } else if (t === 'B') { const s = SIZE[String.fromCharCode(b[p])], n = b[p + 1] | b[p + 2] << 8 | b[p + 3] << 16 | b[p + 4] << 24; if (!s || n < 0) return; p += 5 + n * s; } else { const s = SIZE[t]; if (!s) return; p += s; } }
}
export async function cram(input: Input): Promise<Reads> {
  const { CramFile } = await import('@gmod/cram'), b = input.bytes, genome = await reference(input);
  const filehandle = { read: async (n: number, at = 0) => b.slice(at, Math.max(at, Math.min(b.length, at + n))), readFile: async () => b.slice(), stat: async () => ({ size: b.length }), close: async () => {} };
  const f = new CramFile({ filehandle: filehandle as never, checkSequenceMD5: false, useSliceWorkerPool: false, ...(genome ? { fetchReferenceSequence: async (_i: number, s: number, e: number, name: string | undefined) => { const g = genome.get(name ?? ''); return g === undefined ? undefined : g.slice(s, e).toUpperCase(); } } : {}) });
  const header = await f.getHeaderText() ?? '', refs = refsOf(header), reads: Read[] = []; let total = 0, mapped = 0, cut = false;
  try {
    const n = await f.containerCount(); outer: for (let i = 1; i < n; i++) {
      const c = await f.getContainerById(i); if (!c) break; const h = await c.getHeader(); if (!h.numRecords) continue;
      for (const at of h.landmarks) {
        const list = await c.getSlice(at).getRecords(() => true); for (const r of list) {
          total++; const flag = r.flags, un = !!(flag & 4) || r.sequenceId < 0; if (!un) mapped++; if (reads.length >= MOST) continue; const ops: number[] = [], diff: [number, string][] = []; let seq = '';
          if (!un) { r.forEachCigarOp((op, len) => { ops.push((len << 4 | op) >>> 0); }); r.forEachMismatch((code, p, _l, s) => { if (code === 88) diff.push([p, s]); }); } try { seq = r.getReadBases() ?? ''; } catch { /* needs the reference */ }
          reads.push({ ref: un ? -1 : r.sequenceId, pos: r.start, end: r.start + span(ops), name: r.readName ?? '', flag, mapq: r.mappingQuality ?? 0, ops, seq: () => seq, diff });
        } if (total > 2e6) { cut = true; break outer; }
      }
    }
  } catch (e) { if (!reads.length) throw e; cut = true; }
  return { refs, reads, total, mapped, header, cut };
}
/** The genome the reads lie on, when it was left next to them. */
async function reference(input: Input): Promise<Map<string, string> | null> { const stem = input.name.replace(/\.[^.]+$/, ''); for (const s of new Set([`${stem}.fa`, `${stem}.fasta`, `${stem.replace(/[-_.](sorted|sort|dedup).*$/, '')}.fa`])) { const b = await input.sibling(s).catch(() => null); if (b && b.length < 3e8) try { return new Map(fasta(words((await unzip(b)).data)).map(x => [x.name, x.seq])); } catch { /* not a genome */ } } return null; }

const PEN: Record<string, string> = { A: '#2ba84a', C: '#2f78ea', G: '#e09a00', T: '#dc4450', U: '#dc4450' }, FWD = '#cdd8ea', REV = '#ecd6da';
interface Pane { from: number; to: number; base: (string | undefined)[]; known: string }
/** What the genome says at each place, from the file next door, the reads' own notes, or what most reads agree on. */
function truth(list: Read[], from: number, to: number, genome: string | undefined): Pane {
  const base: (string | undefined)[] = new Array(to - from); if (genome) { for (let i = from; i < to; i++) base[i - from] = genome[i]?.toUpperCase(); return { from, to, base, known: 'genome file' }; }
  let told = 0; const vote = new Uint32Array((to - from) * 4);
  for (const r of list) {
    const md = r.md?.(), s = md || !r.diff ? r.seq() : ''; if (!s) continue; const wrong = new Map<number, string>(); if (md !== undefined) { let p = r.pos; for (const m of md.matchAll(/(\d+)|\^([A-Z]+)|([A-Z])/gi)) { if (m[1]) p += +m[1]; else if (m[2]) { for (const c of m[2]) wrong.set(p++, c); } else wrong.set(p++, m[3]); } }
    let p = r.pos, q = 0; let bad = md === undefined; if (!bad) for (let i = 0; i < r.ops.length; i++) if ((r.ops[i] & 15) === 3) bad = true;
    for (let i = 0; i < r.ops.length; i++) { const op = r.ops[i] & 15, n = r.ops[i] >>> 4; if (EATS[op] && TAKES[op]) for (let k = 0; k < n; k++) { const x = p + k - from; if (x < 0 || x >= base.length) continue; const c = s[q + k]?.toUpperCase(); if (!bad) { base[x] ??= (wrong.get(p + k) ?? c)?.toUpperCase(); told++; } const v = 'ACGT'.indexOf(c); if (v >= 0) vote[x * 4 + v]++; } if (EATS[op]) p += n; if (TAKES[op]) q += n; }
  }
  if (!told) for (let x = 0; x < base.length; x++) { let t = 0; for (let v = 1; v < 4; v++) if (vote[x * 4 + v] > vote[x * 4 + t]) t = v; if (vote[x * 4 + t]) base[x] = 'ACGT'[t]; } return { from, to, base, known: told ? 'notes in the reads' : 'what most reads say' };
}
interface Drawn { svg: string; w: number; h: number; rows: number; left: number; hot: number }
function pile(list: Read[], pane: Pane, title: string, close: boolean): Drawn {
  const { from, to, base } = pane, n = to - from, bw = close ? 13 : Math.min(9, Math.max(1100 / n, .12)), L = 24, W = Math.max(n * bw, 300) + 2 * L, H = close ? 15 : 7, G = close ? 3 : 1.6, most = close ? 46 : 130, X = (p: number) => L + (Math.max(from, Math.min(to, p)) - from) * bw;
  const sorted = [...list].sort((a, b) => a.pos - b.pos || b.end - a.end), ends: number[] = [], pad = close ? 1 : Math.max(1, 2 / bw); const lane = sorted.map(r => { let l = ends.findIndex(e => e <= r.pos); if (l < 0) { l = ends.length; if (l >= most) return -1; } ends[l] = r.end + pad; return l; });
  const cover = new Uint32Array(n), alt = [new Uint32Array(n), new Uint32Array(n), new Uint32Array(n), new Uint32Array(n)], depthH = close ? 70 : 90, yCov = 62, yRef = yCov + depthH + 6, y0 = yRef + (close ? 24 : 6);
  const fill: Record<string, string> = {}, put = (k: string, d: string) => { fill[k] = (fill[k] ?? '') + d; }, box = (x: number, y: number, w: number, h: number) => `M${f1(x)} ${f1(y)}h${f1(w)}v${f1(h)}h${f1(-w)}z`; let letters = '', left = 0;
  sorted.forEach((r, i) => {
    const y = y0 + lane[i] * (H + G), shown = lane[i] >= 0, c = `${r.flag & 16 ? REV : FWD}${r.mapq === 0 ? ' .5' : ''}`, s = r.diff && !r.seq() ? '' : r.seq().toUpperCase(), diff = new Map(r.diff); if (!shown) left++; let p = r.pos, q = 0; let xs = '', cs = '';
    for (let k = 0; k < r.ops.length; k++) {
      const op = r.ops[k] & 15, m = r.ops[k] >>> 4;
      if (EATS[op] && TAKES[op]) { const a = Math.max(p, from), z = Math.min(p + m, to); if (z > a && shown) put(c, box(X(a), y, X(z) - X(a), H));
        for (let g = a; g < z; g++) { const x = g - from, b = s ? s[q + g - p] : diff.get(g) ?? base[x], v = b ? 'ACGT'.indexOf(b) : -1, odd = s ? !!base[x] && b !== base[x] && b !== '=' && b !== 'N' : diff.has(g); cover[x]++; if (odd && v >= 0) alt[v][x]++; if (!shown) continue; if (odd) put(PEN[b!] ?? '#8b8d96', box(X(g), y, Math.max(bw, .9), H)); if (close && b) { if (odd) letters += say(X(g) + bw / 2, y + 11, b, { size: 11, fill: '#fff', anchor: 'middle', weight: 600 }); else { xs += f1(X(g) + bw / 2) + ' '; cs += b; } } } }
      else if (op === 2 && shown) { const a = Math.max(p, from), z = Math.min(p + m, to); if (z > a) put('#3a3c44', box(X(a), y + H / 2 - .6, X(z) - X(a), 1.2)); } else if (op === 3 && shown) { const a = Math.max(p, from), z = Math.min(p + m, to); if (z > a) put('#b7c3d8', box(X(a), y + H / 2 - .4, X(z) - X(a), .8)); }
      else if (op === 1 && shown && p >= from && p <= to) put('#8a4fd0', box(X(p) - (close ? 1.2 : .7), y - (close ? 1.5 : .6), close ? 2.4 : 1.4, H + (close ? 3 : 1.2)));
      if (EATS[op]) p += m; if (TAKES[op]) q += m;
    } if (cs) letters += `<text x="${xs.trim()}" y="${f1(y + 11)}" font-size="10" fill="#8b93a5" text-anchor="middle">${cs}</text>`;
  });
  let top = 1, hot = -1, heat = 0; for (let x = 0; x < n; x++) { if (cover[x] > top) top = cover[x]; const o = alt[0][x] + alt[1][x] + alt[2][x] + alt[3][x]; if (cover[x] >= 6 && o > cover[x] * .2 && o > heat) { heat = o; hot = x + from; } } if (hot < 0) hot = cover.indexOf(top) + from;
  const cy = (v: number) => yCov + depthH * (1 - v / top); let d = `M${L} ${yCov + depthH}`, was = -1; for (let x = 0; x < n; x++) { if (cover[x] !== was) { d += `${was < 0 ? '' : `H${f1(X(x + from))}`}V${f1(cy(cover[x]))}`; if (was < 0) d = `M${L} ${yCov + depthH}V${f1(cy(cover[x]))}`; was = cover[x]; } } d += `H${f1(X(to))}V${yCov + depthH}Z`;
  let bars = ''; for (let x = 0; x < n; x++) { const o = alt[0][x] + alt[1][x] + alt[2][x] + alt[3][x]; if (cover[x] < 4 || o <= cover[x] * .2) continue; let y = yCov + depthH; for (let v = 0; v < 4; v++) if (alt[v][x]) { const h = depthH * alt[v][x] / top; y -= h; bars += `<path d="${box(X(x + from), y, Math.max(bw, 1), h)}" fill="${PEN['ACGT'[v]]}"/>`; } }
  const step = nice(n, W / 130); let rule = ''; for (let p = Math.ceil((from + 1) / step) * step; p <= to; p += step) rule += `<path d="M${f1(X(p - .5))} ${yCov - 12}v5" stroke="#b9bbc3"/>` + say(X(p - .5), yCov - 17, place(p, step), { size: 11, fill: SOFT, anchor: 'middle' });
  let ref = ''; if (close) for (let x = 0; x < n; x++) if (base[x]) ref += say(X(x + from) + bw / 2, yRef + 13, base[x]!, { size: 12, fill: PEN[base[x]!] ?? SOFT, anchor: 'middle', weight: 600 });
  const h = y0 + ends.length * (H + G) + 24, body = say(L, 24, clip(title, W - 2 * L, 14), { size: 14, weight: 600 }) + rule + `<path d="${d}" fill="#aeb9cd"/>` + bars + say(W - L, 24, `up to ${many(top)} deep`, { size: 11.5, fill: SOFT, anchor: 'end' }) + ref + Object.entries(fill).sort(([a], [b]) => rank(a) - rank(b)).map(([c, p]) => { const [col, o] = c.split(' '); return `<path d="${p}" fill="${col}"${o ? ` opacity="${o}"` : ''}/>`; }).join('') + letters; return { svg: svg(W, h, body), w: W, h, rows: ends.length, left, hot };
}
const rank = (c: string) => c.startsWith(FWD) || c.startsWith(REV) ? 0 : 1;

export async function showReads(all: Reads, input: Input, genome = true): Promise<Opened> {
  const { refs, reads } = all, by = new Map<number, Read[]>(); for (const r of reads) if (r.ref >= 0 && r.pos >= 0 && r.end > r.pos) { const l = by.get(r.ref); if (l) l.push(r); else by.set(r.ref, [r]); }
  const facts: Record<string, string | undefined> = { Reads: many(all.total) + (all.cut ? ' or more' : ''), 'Placed on the genome': all.total ? `${(all.mapped / all.total * 100).toFixed(0)}%` : undefined, Sample: /^@RG\t.*\bSM:([^\t\r\n]+)/m.exec(all.header)?.[1] };
  const cells: Cell[][] = reads.slice(0, 50000).map(r => [r.name, refs[r.ref]?.name ?? null, r.pos >= 0 ? r.pos + 1 : null, r.flag & 4 ? null : r.flag & 16 ? 'Reverse' : 'Forward', r.mapq, Array.from(r.ops, o => (o >>> 4) + OPS[o & 15]).join('') || null, r.seq().slice(0, 400) || null]), list: View = table('Reads', ['Read', 'Sequence', 'Position', 'Direction', 'Certainty', 'Fit', 'Bases'], cells, all.total), also = [...(cells.length ? [{ name: 'Reads', view: list }] : []), ...(all.header ? [{ name: 'Header', view: plain(all.header) }] : [])];
  if (!by.size) { if (!reads.length) { if (all.header) return { view: plain(all.header), facts }; throw new Error('no reads'); } return { view: coloured(reads.slice(0, 5000).map(r => `${strong(r.name)}\n${paint(r.seq(), false)}`).join('\n\n')), facts, also }; }
  const seqs = genome ? await reference(input) : null, tops = [...by].sort((a, b) => b[1].length - a[1].length).slice(0, 5), boards: { x: number; y: number; w: number; h: number; svg: string; name: string }[] = []; let hot: { list: Read[]; at: number; name: string; from: number; to: number } | null = null, known = '';
  for (const [id, rs] of tops) {
    const name = refs[id]?.name ?? `Sequence ${id + 1}`; let lo = Infinity, hi = 0, long = 0; for (const r of rs) { lo = Math.min(lo, r.pos); hi = Math.max(hi, r.end); long = Math.max(long, r.end - r.pos); } let from = lo, to = hi;
    if (hi - lo > 4000) { const len = [...rs].map(r => r.end - r.pos).sort((a, b) => a - b)[rs.length >> 1], w = Math.min(hi - lo, Math.max(1500, Math.min(30000, len * 2))), q = w / 4, bins = new Map<number, number>(); for (const r of rs) { const k = Math.floor((r.pos + r.end) / 2 / q); bins.set(k, (bins.get(k) ?? 0) + 1); } let best = 0, most = -1; for (const k of bins.keys()) { let s = 0; for (let i = 0; i < 4; i++) s += Math.min(bins.get(k + i) ?? 0, 400); if (s > most) { most = s; best = k; } } from = Math.max(0, Math.floor(best * q)); to = Math.ceil(from + w); }
    const near = rs.filter(r => r.end > from && r.pos < to), pane = truth(near.slice(0, 20000), from, to, seqs?.get(name)); known ||= pane.known; const d = pile(near, pane, `${name}   ${many(from + 1)} to ${many(to)}`, to - from <= 110); boards.push({ x: 0, y: 0, w: d.w, h: d.h, svg: d.svg, name: clip(name, 130) }); hot ??= { list: rs, at: d.hot, name, from, to }; if (to - from < hi - lo) facts.Shown ??= 'the busiest stretch of each sequence';
  }
  if (hot) { const from = Math.max(hot.from, hot.at - 45), to = Math.min(hot.to, from + 90), near = hot.list.filter(r => r.end > from && r.pos < to); if (near.length && hot.to - hot.from > 100) { const d = pile(near, truth(near, from, to, seqs?.get(hot.name)), `${hot.name}   ${many(from + 1)} to ${many(to)}`, true); boards.push({ x: 0, y: 0, w: d.w, h: d.h, svg: d.svg, name: 'Close up' }); } }
  facts['Differences from'] = known; return { view: { kind: 'boards', boards: boards.length > 1 ? boards : boards.map(({ name: _, ...b }) => b) }, facts, also };
}
