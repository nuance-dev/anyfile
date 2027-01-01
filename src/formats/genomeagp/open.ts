import type { Open, View } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

// NCBI AGP 1.1 and 2.x. The older gap lines name no evidence. Both object and component coordinates are 1-based, inclusive.
type Part = {
  start: number; end: number; number: number; type: string;
  label: string; range: string; orientation: string; linkage: string; evidence: string;
};
const positive = (s: string) => /^\d+$/.test(s) && Number.isSafeInteger(+s) && +s > 0;
const fmt = new Intl.NumberFormat('en-US').format;
const span = (start: number, end: number) => `${fmt(start)}–${fmt(end)}`;
const evidence = new Set(['paired-ends', 'align_genus', 'align_xgenus', 'align_trnscpt', 'within_clone',
  'clone_contig', 'map', 'pcr', 'proximity_ligation', 'strobe', 'unspecified']);

function validLinkage(gap: string, linked: string, proof: string) {
  if (!proof) return /^(yes|no)$/.test(linked) && /^(scaffold|fragment|clone|contig|centromere|short_arm|heterochromatin|telomere|repeat|split_finished)$/.test(gap);
  if (linked === 'no') return /^(contig|centromere|short_arm|heterochromatin|telomere|repeat)$/.test(gap) && proof === 'na';
  return linked === 'yes' && /^(scaffold|repeat|contamination)$/.test(gap) && proof.split(';').every(e => evidence.has(e));
}

function parse(fields: string[], previous?: Part): Part {
  const [, a, b, n, type, x, y, z, last] = fields;
  const start = +a, end = +b, number = +n, length = end - start + 1;
  if (![a, b].every(positive) || !/^\d{1,15}$/.test(n) || length < 1 || start !== (previous?.end ?? 0) + 1 || number <= (previous?.number ?? -1))
    throw new Error('Invalid AGP coordinates or part order');

  if (type === 'N' || type === 'U') {
    if (!positive(x) || +x !== length || (type === 'U' && length !== 100) || !validLinkage(y, z, last))
      throw new Error('Invalid AGP gap');
    return { start, end, number, type, label: y, range: '', orientation: '', linkage: z, evidence: last };
  }
  if (!/^[ADFGOPW]$/.test(type) || !positive(y) || !positive(z) || +z - +y + 1 !== length || !/^([+?0-]|na)$/.test(last))
    throw new Error('Invalid AGP component');
  return { start, end, number, type, label: x, range: span(+y, +z), orientation: last, linkage: '', evidence: '' };
}

const css = `
h3 { display:flex; align-items:baseline; justify-content:space-between; gap:1em; overflow-wrap:anywhere }
h3 small { white-space:nowrap; font-weight:400 }
.track { display:flex; height:25px; border-radius:5px; overflow:hidden }
.track span { text-align:center; overflow:hidden; white-space:nowrap; font:600 13px/25px system-ui; color:white; box-shadow:inset 1px 0 #ffffff88 }
.forward { background:#167766 }
.reverse { background:#4955a1 }
.other { background:#68737e }
.gap { background:#f4bf75 }
.unknown { background:repeating-linear-gradient(120deg,#e29840 0 3px,#ffdea8 3px 6px) }
.key { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:7px }
table { width:100%; font-variant-numeric:tabular-nums }
td, th { text-align:left }
`;

function layout(name: string, parts: Part[]) {
  const size = parts[parts.length - 1].end;
  let bars = '', rows = '';
  for (const p of parts) {
    const width = (p.end - p.start + 1) / size * 100;
    const color = p.type === 'U' ? 'unknown' : p.type === 'N' ? 'gap' :
      p.orientation === '+' ? 'forward' : p.orientation === '-' ? 'reverse' : 'other';
    const label = p.linkage ? `${p.label} gap` : esc(p.label);
    const detail = p.linkage ? (p.linkage === 'yes' ? esc(p.evidence) || 'Linked' : 'Unlinked') :
      `${p.range} (${p.orientation})`;
    bars += `<span class="${color}" style="width:${width}%" title="${label}">${width >= 8 && !p.linkage ? p.number : ''}</span>`;
    rows += `<tr><td><i class="key ${color}"></i>${p.number}</td><td>${span(p.start, p.end)}</td>
      <td>${label}${p.type === 'U' ? ' (unknown length)' : ''}</td><td>${detail}</td></tr>`;
  }
  return `<h3>${esc(name)} <small>${fmt(size)} bp</small></h3><div class="track">${bars}</div>
    <table><thead><tr><th>Part</th><th>Position</th><th>Component or gap</th><th>Source or linkage</th></tr></thead><tbody>${rows}</tbody></table>`;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('AGP file exceeds 16 MiB');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const objects = new Map<string, Part[]>();
  let count = 0, gaps = 0, current = '';
  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    if (line.startsWith('#')) continue;
    if (line.length > 4096 || ++count > 100000) throw new Error('AGP layout is too large');
    const fields = line.split('\t');
    if (fields.length === 8) fields.push('');
    if (fields.length !== 9 || fields.some((s, i) => !s && i < 8 || /[\s\x00-\x1f]/.test(s))) throw new Error('Invalid AGP fields');
    const name = fields[0];
    if (name !== current && objects.has(name)) throw new Error('Noncontiguous AGP object');
    current = name;
    const parts = objects.get(name) ?? [];
    const part = parse(fields, parts.at(-1));
    if (part.linkage) gaps++;
    parts.push(part);
    objects.set(name, parts);
  }
  if (!count) throw new Error('No AGP parts');

  const table: View = { kind: 'table', sheets: [{ name: 'Parts', header: true, rows: [
    ['Object', 'Part', 'Start', 'End', 'Length (bp)', 'Type', 'Component or gap type', 'Component span', 'Orientation', 'Linked', 'Evidence'],
    ...Array.from(objects, ([name, parts]) => parts.map(p =>
      [name, p.number, p.start, p.end, p.type === 'U' ? 'Unknown' : p.end - p.start + 1,
        p.type, p.label, p.range, p.orientation, p.linkage, p.evidence])).flat(),
  ] }] };
  const facts = { Objects: objects.size, Components: count - gaps, Gaps: gaps };
  // Keep large files in the virtualised table instead of building an unbounded document.
  if (count > 1000) return { view: table, facts: { ...facts, Layout: 'Table only above 1,000 parts' } };
  const html = Array.from(objects, ([name, parts]) => layout(name, parts)).join('');
  return { view: { kind: 'doc', html, css }, facts, also: [{ name: 'Parts', view: table }] };
};

export default open;
