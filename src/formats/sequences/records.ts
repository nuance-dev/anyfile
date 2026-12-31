import { Reader, Xml } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened, View } from '../../core/types.ts';
import { bases, day, linesOf, many, table } from './base.ts';
import { ring, tint, track, type Mark } from './draw.ts';
import { gc, plain, protein, sheet } from './seqs.ts';

export interface Record_ { name: string; title: string; organism?: string; length: number; circular: boolean; protein: boolean; seq: string; marks: Mark[]; date?: string }

/** complement(join(1..5,<7..>9)) and friends. Pieces that lie in another record are left out. */
export function where(s: string): { parts: [number, number][]; strand: number } | null {
  const minus = (s.match(/complement\(/g) ?? []).length, parts: [number, number][] = [], re = /([A-Za-z][\w.]*:)?[<>]?(\d+)(?:(?:\.\.|\.|\^)[<>]?(\d+))?/g; let m; const bare = s.replace(/\b(complement|join|order|bond|one-of|gap)\b/g, ' ');
  while ((m = re.exec(bare)) && parts.length < 5000) { if (m[1]) continue; const a = +m[2], b = +(m[3] ?? m[2]); if (b >= a) parts.push([a - 1, b]); } if (!parts.length) return null; return { parts, strand: minus ? -1 : 1 };
}
const NAME = ['label', 'gene', 'product', 'locus_tag', 'standard_name', 'bound_moiety', 'regulatory_class', 'mobile_element_type', 'rpt_family', 'site_type', 'region_name', 'note', 'function'];
interface Raw { type: string; loc: string; q: Map<string, string> }
function mark(r: Raw, length: number, circular: boolean, aa: boolean): Mark | null {
  const l = where(r.loc); if (!l) return null; let { parts } = l; if (parts.some(p => p[1] > length * 1.0001 + 1)) return null; const key = NAME.find(k => r.q.has(k)), name = (key ? r.q.get(key)! : r.type.replace(/_/g, ' ')).replace(/[\s\\]+/g, ' ').split(';')[0].trim();
  const color = /color: *(#[\da-f]{6})/i.exec(r.q.get('note') ?? '')?.[1] ?? (/^#[\da-f]{6}$/i.test(r.q.get('ApEinfo_fwdcolor') ?? '') ? r.q.get('ApEinfo_fwdcolor') : undefined);
  const fwd = [...parts]; if (circular && fwd.length > 1) { const o = l.strand < 0 && fwd[0][0] > fwd[1][0] && fwd.at(-1)![0] !== 0 ? fwd.reverse() : fwd, cut = o.findIndex((p, i) => i > 0 && p[0] === 0 && o[i - 1][1] === length); if (cut > 0) return { from: o[0][0], to: length + o.at(-1)![1], strand: l.strand, type: r.type, name, color }; }
  parts = [...parts].sort((a, b) => a[0] - b[0]); const from = parts[0][0], to = Math.max(...parts.map(p => p[1])); return { from, to, ...(parts.length > 1 ? { parts } : {}), strand: aa ? 0 : l.strand, type: r.type, name, color };
}
/** A gene and its protein lie on the same spot and say the same: one of them is enough. */
function tidy(m: Mark[]): Mark[] { const has = new Set(m.filter(x => /^(CDS|tRNA|rRNA|ncRNA|tmRNA|misc_RNA)$/.test(x.type)).map(x => `${x.from} ${x.to}`)), cds = m.filter(x => x.type === 'CDS'), list = m.filter(x => !/^(source|gap|assembly_gap)$/.test(x.type) && !(x.type === 'gene' && (has.has(`${x.from} ${x.to}`) || cds.some(c => c.from >= x.from && c.to <= x.to && c.name === x.name)))); return list.filter((x, i) => !(x.type === 'primer_bind' && list.some((o, j) => j < i && o.from === x.from && o.to === x.to && o.name === x.name))); }

/** GenBank, EMBL and their protein cousins: the same feature table under different line starts. */
export function flat(text: string, embl: boolean): Record_[] {
  const out: Record_[] = []; let cur: (Record_ & { raw: Raw[] }) | null = null, zone = '', seq: string[] = [], raw: Raw | null = null, q = '', at = 0;
  const end = () => { if (cur) { cur.seq = seq.join(''); if (cur.seq.length) cur.length = cur.seq.length; const c = cur; if (/\bBP\b|\bbp\b/.test(c.title) === false && c.seq && !c.protein) c.protein = protein([c.seq]); c.title = c.title.replace(/^\u0001.*?\u0001/, '').trim(); if (c.length || c.raw.length) { c.marks = tidy(c.raw.map(r => mark(r, c.length, c.circular, c.protein)).filter((m): m is Mark => !!m)); out.push(c); } } cur = null; seq = []; raw = null; q = ''; zone = ''; };
  const feature = (l: string) => { const key = l.slice(5, 21).trim(), v = l.slice(21).trim(); if (key && l[5] !== ' ') { raw = { type: key, loc: v, q: new Map() }; q = ''; cur!.raw.push(raw); return; } if (!raw) return; const m = /^\/([\w-]+)(?:=(.*))?$/.exec(v); if (m && !(q && !closed(raw.q.get(q)!))) { q = m[1]; if (!raw.q.has(q)) raw.q.set(q, m[2] ?? ''); else q = ''; } else if (q) raw.q.set(q, raw.q.get(q)! + (q === 'translation' ? '' : ' ') + v); else if (!raw.q.size) raw.loc += v; };
  const closed = (s: string) => s[0] !== '"' || s.length > 1 && s.endsWith('"');
  for (const l of linesOf(text)) {
    if (++at > 6e6) break;
    if (l.startsWith('//')) { end(); continue; }
    if (embl ? l.startsWith('ID   ') : l.startsWith('LOCUS ')) {
      end(); const p = l.slice(embl ? 5 : 12).trim().split(/[\s;]+/), n = /(\d+)\s+(bp|aa|BP|AA)\b/.exec(l); cur = { name: p[0], title: '', length: n ? +n[1] : 0, circular: /\bcircular\b/i.test(l), protein: /\baa\b/i.test(n?.[2] ?? ''), seq: '', marks: [], raw: [], date: /\d\d-[A-Z]{3}-\d{4}/.exec(l)?.[0] }; continue;
    }
    if (!cur) continue;
    if (embl) { const k = l.slice(0, 2); if (k === 'DE') cur.title += ' ' + l.slice(5).trim(); else if (k === 'OS') cur.organism ??= l.slice(5).trim(); else if (k === 'FT') feature(l); else if (k === 'SQ') zone = 'seq'; else if (zone === 'seq') seq.push(l.replace(/[\s\d]/g, '')); }
    else { if (/^[A-Z]/.test(l)) { zone = /^\w+/.exec(l)![0]; if (zone === 'DEFINITION') cur.title = l.slice(12).trim(); continue; } if (zone === 'DEFINITION') cur.title += ' ' + l.trim(); else if (zone === 'FEATURES') feature(l); else if (zone === 'ORIGIN') seq.push(l.replace(/[\s\d]/g, '')); else if (/^ {2}ORGANISM/.test(l)) cur.organism = l.slice(12).trim(); }
  }
  end(); for (const r of out) for (const m of r.marks) m.name = m.name.replace(/^"|"$/g, ''); if (!out.length) throw new Error('no record'); return out;
}
export function swiss(text: string): Record_[] {
  const out: Record_[] = []; for (const e of text.split(/^\/\/.*$/m)) {
    const id = /^ID {3}(\S+).*?(\d+) AA/m.exec(e); if (!id) continue; const length = +id[2], marks: Mark[] = [], lines = [...linesOf(e)]; let cur: Mark | null = null;
    for (const l of lines) { if (!l.startsWith('FT')) continue; let m; if ((m = /^FT {3}(\w+)\s+(?:\S+:)?[<?]?(\d+)(?:(?:\.\.|\s+)[>?]?(\d+))?(?:\s+(.*))?$/.exec(l))) { const to = +(m[3] ?? m[2]); cur = to <= length && +m[2] <= to ? { from: +m[2] - 1, to, strand: 0, type: m[1], name: (m[4] ?? '').replace(/\.$/, '') } : null; if (cur) marks.push(cur); } else if (cur && (m = /^FT\s+\/note="?([^"]*)/.exec(l))) cur.name = m[1]; }
    const seq = e.slice(e.search(/^SQ /m)).split('\n').slice(1).join('').replace(/[\s\d]/g, ''), de = /^DE {3}(?:RecName: Full=|SubName: Full=)?([^;{]*)/m.exec(e)?.[1].trim() ?? '';
    out.push({ name: id[1], title: de, organism: /^OS {3}(.*?)\.?$/m.exec(e)?.[1], length, circular: false, protein: true, seq, marks });
  } if (!out.length) throw new Error('no entry'); return out;
}
const PLAIN: Record<string, string> = { CHAIN: 'Chain', DOMAIN: 'Domain', REGION: 'Region', MOTIF: 'Motif', REPEAT: 'Repeat', TRANSMEM: 'Transmembrane', TOPO_DOM: 'Side of membrane', SIGNAL: 'Signal', TRANSIT: 'Transit', PROPEP: 'Propeptide', PEPTIDE: 'Peptide', ZN_FING: 'Zinc finger', COILED: 'Coiled coil', COMPBIAS: 'Composition', ACT_SITE: 'Active site', BINDING: 'Binding', METAL: 'Metal', SITE: 'Site', MOD_RES: 'Modified', LIPID: 'Lipid', CARBOHYD: 'Sugar', DISULFID: 'Disulfide bond', CROSSLNK: 'Cross-link', VAR_SEQ: 'Other version', VARIANT: 'Variant', MUTAGEN: 'Tested change', CONFLICT: 'Conflict', HELIX: 'Helix', STRAND: 'Strand', TURN: 'Turn', NON_TER: 'End', INIT_MET: 'Start', DNA_BIND: 'DNA binding', NP_BIND: 'Nucleotide', CA_BIND: 'Calcium' };

export function snapgene(b: Bytes): Record_ {
  const r = new Reader(b, false); let seq = '', circular = false, aa = false, title = ''; const marks: Mark[] = [], T = new TextDecoder();
  while (r.left >= 5) {
    const type = r.u8(), n = r.u32(); if (n > r.left) { if (seq) break; throw new Error('cut short'); } const d = r.bytes(n);
    if (type === 0 || type === 21 || type === 32) { circular = !!(d[0] & 1) && type === 0; aa = type === 21; seq = new TextDecoder('latin1').decode(d.subarray(1)); }
    else if (type === 10) for (const f of Xml.parse(T.decode(d)).all('Feature')) {
      const parts: [number, number][] = []; let color: string | undefined; for (const s of f.of('Segment')) { const m = /^(\d+)-(\d+)$/.exec(s.attr.range ?? ''); if (m && s.attr.type !== 'gap') parts.push([+m[1] - 1, +m[2]]); color ??= s.attr.color; } if (!parts.length) continue; const wrap = parts.length > 1 && parts[0][0] > parts.at(-1)![0], from = parts[0][0], to = parts.at(-1)![1] + (wrap || to_(parts) ? seq.length : 0);
      marks.push({ from, to, ...(parts.length > 1 && !wrap && !circular ? { parts } : {}), strand: f.attr.directionality === '1' ? 1 : f.attr.directionality === '2' ? -1 : 0, type: f.attr.type ?? '', name: f.attr.name ?? '', color });
    } else if (type === 5) for (const p of Xml.parse(T.decode(d)).all('Primer')) { const s = p.one('BindingSite'), m = /^(\d+)-(\d+)$/.exec(s?.attr.location ?? ''); if (m) marks.push({ from: +m[1], to: +m[2] + 1, strand: s!.attr.boundStrand === '1' ? -1 : 1, type: 'primer_bind', name: p.attr.name ?? '' }); }
    else if (type === 6) title = Xml.parse(T.decode(d)).find('Description')?.text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() ?? '';
  }
  if (!seq) throw new Error('no sequence'); return { name: '', title, length: seq.length, circular, protein: aa, seq, marks: marks.filter(m => m.from >= 0 && m.from < seq.length && m.to <= 2 * seq.length) };
}
const to_ = (p: [number, number][]) => p.length === 1 && p[0][1] < p[0][0];
export function xdna(b: Bytes): Record_ {
  const r = new Reader(b, false), version = r.u8(), type = r.u8(), topology = r.u8(); if (version || type > 4 || topology > 1) throw new Error('not a DNA Strider file'); r.seek(28); const n = r.u32(); r.seek(96); const note = r.u32(); r.seek(112);
  if (n > r.left) throw new Error('cut short'); const seq = r.str(n), title = note <= r.left ? r.str(note).replace(/\r/g, ' ').trim() : ''; if (!/^[A-Za-z*.-]*$/.test(seq)) throw new Error('not a sequence'); const marks: Mark[] = [], p = () => r.str(r.u8());
  try { if (r.left > 1) { r.u8(); for (let i = 0; i < 2; i++) { const k = Math.abs(+p()); if (k) r.skip(k); } for (let k = r.u8(); k > 0; k--) { const name = p(); p(); const t = p() || 'misc_feature'; let a = +p(), z = +p(); const fwd = r.u8(); r.skip(3); const c = p().split(',').map(Number); if (z < a) [a, z] = [z, a]; if (a >= 1 && z <= n) marks.push({ from: a - 1, to: z, strand: fwd ? 1 : -1, type: t, name, color: c.length === 3 && c.every(v => v >= 0 && v < 256) ? '#' + c.map(v => v.toString(16).padStart(2, '0')).join('') : undefined }); } } } catch { /* older files end before the features */ }
  return { name: '', title, length: n, circular: topology === 1, protein: type === 4, seq, marks };
}

export function showRecords(all: Record_[], file: string, source?: string, rows = false): Opened {
  const stem = file.replace(/\.(gz|bgz)$/i, '').replace(/\.[^.]+$/, ''), one = all[0], drawn = all.filter(r => r.marks.length && r.length), also: { name: string; view: View }[] = []; let left = 0;
  const unit = one.protein ? 'amino acids' : 'bases', facts: Record<string, string | undefined> = all.length > 1 ? { Records: many(all.length) } : { Name: one.title || undefined, Organism: one.organism, Length: bases(one.length, unit), Shape: one.protein ? undefined : one.circular ? 'Circular' : 'Linear', 'G and C': one.protein || !one.seq ? undefined : gc([one.seq]), Date: day(one.date) };
  const cells: Cell[][] = []; for (const r of all) for (const m of r.marks) if (cells.length < 2e5) cells.push([...(all.length > 1 ? [r.name] : []), m.name, m.type, m.from + 1, (m.to - 1) % r.length + 1, m.strand > 0 ? 'Forward' : m.strand < 0 ? 'Reverse' : null]);
  const withSeq = all.filter(r => r.seq); if (withSeq.length === 1 && withSeq[0].seq.length < 2e7) also.push({ name: 'Sequence', view: sheet(withSeq[0].seq, withSeq[0].protein) }); if (cells.length) also.push({ name: 'Features', view: table('Features', [...(all.length > 1 ? ['Record'] : []), 'Name', 'Type', 'From', 'To', 'Direction'], cells) }); if (source !== undefined) also.push({ name: 'Source', view: plain(source) });
  if (!drawn.length) { const s = also.shift(); if (!withSeq.length) { if (source !== undefined) return { view: plain(source), facts }; throw new Error('nothing to show'); } if (withSeq.length > 1) return { view: plain(source ?? withSeq.map(r => `${r.name}\n${r.seq}`).join('\n\n')), facts }; return { view: s!.view, facts, also }; }
  let y = 0; const boards = drawn.slice(0, 60).map(r => {
    const name = r.name || stem, count = r.marks.length, d = r.circular && !r.protein ? ring(r.marks, r.length, name) : track(rows ? r.marks.map(m => ({ ...m, color: m.color ?? tint(m.type), type: PLAIN[m.type] ?? m.type })).sort((a, b) => order(a.type) - order(b.type)) : r.marks, 0, r.length, { w: rows || r.protein ? 1200 : count > 120 ? 2400 : count > 40 ? 1700 : 1200, title: r.title || name, note: [r.title ? name : '', r.organism, `${many(r.length)} ${r.protein ? 'amino acids' : 'bases'}`].filter(Boolean).join('   '), rows: rows || r.protein }); if ('left' in d) left += d.left as number;
    const b = { x: 0, y, w: d.w, h: d.h, svg: d.svg, ...(drawn.length > 1 ? { name } : {}) }; if (drawn.length > 8) y += d.h + 60; return b;
  });
  if (left) facts.Hidden = `${many(left)} overlapping features`; if (drawn.length > 60) facts.Shown = 'the first 60 records'; return { view: { kind: 'boards', boards }, facts, also };
}
const ROWS = Object.values(PLAIN), order = (t: string) => { const i = ROWS.indexOf(t); return i < 0 ? 99 : i; };
