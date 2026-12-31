// Genes down, samples across, a colour for what each change does: how cancer studies are read at a glance.
import type { View } from '../../core/types.ts';
import { many } from './base.ts';
import { clip, f1, say, SOFT, svg } from './draw.ts';

const KIND: [string, string, RegExp][] = [['Stops the protein early', '#23262e', /nonsense/i], ['Shifts the reading frame', '#d4455a', /frame_shift|frameshift/i], ['Breaks a splice site', '#e8912d', /splice/i], ['Adds or drops residues', '#8a4fd0', /in_frame|inframe/i], ['Changes one residue', '#2f8f5b', /missense/i], ['Start or stop lost', '#0f8fa3', /nonstop|translation_start|start_|stop_lost/i], ['Other', '#7f8694', /./]];
const QUIET = /^(silent|synonymous\w*|intron|igr|rna|lincrna|(3|5)'?_?(utr|flank))/i;

/** Changes that leave the protein alone are left out, as studies do. Null when too little is left to be worth a picture. */
export function oncoplot(list: { gene: string; sample: string; type: string }[]): View | null {
  const by = new Map<string, Map<string, number>>(), load = new Map<string, number>(), samples = new Set<string>();
  for (const { gene, sample, type } of list) {
    if (!sample) return null; samples.add(sample); if (!gene || gene === 'Unknown' || QUIET.test(type)) continue; load.set(sample, (load.get(sample) ?? 0) + 1);
    const k = KIND.findIndex(x => x[2].test(type || '-')), m = by.get(gene) ?? new Map<string, number>(); by.set(gene, m); m.set(sample, Math.min(m.get(sample) ?? 99, k));
  }
  const genes = [...by].sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1)).slice(0, 30); if (genes.length < 2 || samples.size < 5 || samples.size > 4000) return null;
  // The staircase: samples with the first gene come first, and among them those with the second.
  const order = [...samples].sort((a, b) => { for (const [, m] of genes) { const d = (m.get(a) ?? 99) - (m.get(b) ?? 99); if (d) return m.has(a) !== m.has(b) ? (m.has(a) ? -1 : 1) : d; } return (load.get(b) ?? 0) - (load.get(a) ?? 0); });
  const n = order.length, cw = Math.max(.25, Math.min(30, 960 / n)), gap = cw > 6 ? 2 : cw > 3 ? .6 : 0, L = 40 + Math.min(150, Math.max(...genes.map(g => g[0].length * 8.2))), row = 26, W = Math.max(640, L + n * cw + 90), top = 96, most = Math.max(...load.values(), 1), body: string[] = [], put = KIND.map(() => ''), bar = order.map((s, i) => { const h = 62 * Math.sqrt((load.get(s) ?? 0) / most); return h ? `M${f1(L + i * cw)} ${top}v${f1(-h)}h${f1(cw - gap)}V${top}z` : ''; }).join('');
  body.push(say(L - 12, top - 4, 'Changes', { size: 11, fill: SOFT, anchor: 'end' }), `<path d="${bar}" fill="#aab4c6"/>`); const y0 = top + 10; let none = '';
  genes.forEach(([g, m], j) => { const y = y0 + j * row; body.push(say(L - 12, y + 16, clip(g, L - 24, 13), { size: 13, anchor: 'end', italic: true }), say(L + n * cw + 10, y + 16, `${Math.round(m.size / n * 100)}%`, { size: 12, fill: SOFT })); if (gap) order.forEach((s, i) => { const k = m.get(s), d = `M${f1(L + i * cw)} ${y}h${f1(cw - gap)}v${row - 4}h${f1(gap - cw)}z`; if (k === undefined) none += d; else put[k] += d; }); else { none += `M${L} ${y}h${f1(n * cw)}v${row - 4}h${f1(-n * cw)}z`; order.forEach((s, i) => { const k = m.get(s); if (k !== undefined) put[k] += `M${f1(L + i * cw)} ${y}h${f1(Math.max(.6, cw))}v${row - 4}h${f1(-Math.max(.6, cw))}z`; }); } });
  body.push(`<path d="${none}" fill="#eef0f4"/>`, ...put.map((d, k) => d ? `<path d="${d}" fill="${KIND[k][1]}"/>` : '')); let x = L, y = y0 + genes.length * row + 26;
  KIND.forEach(([name, color], k) => { if (!put[k]) return; const w = name.length * 6.3 + 38; if (x > L && x + w > W - 20) { x = L; y += 22; } body.push(`<rect x="${f1(x)}" y="${y - 10}" width="12" height="12" rx="2.5" fill="${color}"/>`, say(x + 18, y, name, { size: 12, fill: SOFT })); x += w; });
  body.push(say(L, y + 26, `${many(n)} samples across`, { size: 12, fill: SOFT })); const H = y + 50; return { kind: 'boards', boards: [{ x: 0, y: 0, w: W, h: H, svg: svg(W, H, body.join('')) }] };
}
