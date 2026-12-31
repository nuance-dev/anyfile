import type { Bytes, Cell, Input, Open } from '../../core/types.ts';

const maxSamples = 4096;

// Split one bounded line at a time, including for the optional sample file.
function* records(bytes: Bytes) {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('PLINK table exceeds 32 MiB');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw new Error('Invalid PLINK text');
  for (let start = 0; start < text.length;) {
    const next = text.indexOf('\n', start), end = next < 0 ? text.length : next;
    if (end - start > 262144) throw new Error('PLINK line too long');
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (line.includes('\r')) throw new Error('Invalid carriage return');
    // One extra field reveals overflow even at the maximum TPED width.
    if (line && !line.startsWith('#')) yield line.split(/[ \t]+/, 4 + 2 * maxSamples + 1);
  }
}

async function sampleNames(input: Input, count: number) {
  if (!/^[^/\\]+\.tped$/i.test(input.name)) return;
  try {
    const file = await input.sibling(input.name.slice(0, -4) + 'tfam');
    if (!file || file.length > 2 * 1024 * 1024) return;
    const names: string[] = [];
    for (const fields of records(file)) {
      if (fields.length !== 6 || names.length >= count) return;
      names.push(fields[0] + ' / ' + fields[1]);
    }
    if (names.length === count) return names;
  } catch { /* A damaged or inaccessible companion cannot identify the columns. */ }
}

function decimal(s: string) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s) || !Number.isFinite(+s)) throw new Error('Invalid PLINK number');
  return +s;
}

const open: Open = async (id, input) => {
  const dosage = id === 'plink-traw', lines = records(input.bytes);
  const first = lines.next().value;
  if (!first) throw new Error('Empty PLINK table');
  if (dosage && first.slice(0, 6).join(' ') !== 'CHR SNP (C)M POS COUNTED ALT') throw new Error('Invalid TRAW header');
  const samples = dosage ? first.length - 6 : (first.length - 4) / 2;
  if (!Number.isInteger(samples) || samples < 1 || samples > maxSamples) throw new Error('Expected 1 to 4096 samples');
  const labels = dosage ? first.slice(6) : await sampleNames(input, samples);
  const columns = ['Chromosome', 'Variant', 'Map (M or cM)', 'Position (bp)'];
  if (dosage) columns.push('Counted', 'Other alleles');
  const names = labels ?? Array.from({ length: samples }, (_, i) => 'Sample ' + (i + 1));
  const rows: Cell[][] = [[...columns, ...names]];
  const summary: Cell[][] = [[...columns, 'Called', 'Missing', ...(dosage ? ['Mean dosage'] : ['Homozygous', 'Heterozygous'])]];
  // Keep the preview to one million calls and report any cutoff.
  const limit = Math.min(100000, Math.floor(1000000 / samples));
  let truncated = false;
  for (let fields = dosage ? lines.next().value : first; fields; fields = lines.next().value) {
    if (rows.length > limit) { truncated = true; break; }
    if (fields.length !== first.length) throw new Error('Unequal PLINK row widths');
    const [chr, variant, map, bp] = fields;
    if (!/^-?\d+$/.test(bp) || !Number.isSafeInteger(+bp)) throw new Error('Invalid base-pair position');
    const row: Cell[] = [chr, variant, decimal(map), +bp];
    if (dosage) row.push(fields[4], fields[5]);
    const stats = row.slice();
    let called = 0, sum = 0, het = 0;
    for (let i = 0; i < samples; i++) {
      if (dosage) {
        const raw = fields[6 + i];
        if (raw === 'NA') { row.push('—'); continue; }
        const value = decimal(raw);
        if (value < 0 || value > 2) throw new Error('Dosage outside 0 to 2');
        row.push(value);
        sum += value;
      } else {
        const a = fields[4 + 2 * i], b = fields[5 + 2 * i];
        if (a === '0' && b === '0') { row.push('—'); continue; }
        if (a === '0' || b === '0') throw new Error('Incomplete TPED call');
        row.push(a + '/' + b);
        if (a !== b) het++;
      }
      called++;
    }
    rows.push(row);
    stats.push(called, samples - called);
    if (dosage) stats.push(called ? sum / called : null);
    else stats.push(called - het, het);
    summary.push(stats);
  }
  if (rows.length === 1) throw new Error('No PLINK variants');
  return {
    view: { kind: 'table', sheets: [
      { name: dosage ? 'Dosages' : 'Genotypes', rows, header: true },
      { name: 'Variant summary', rows: summary, header: true },
    ] },
    facts: {
      Samples: samples, Variants: truncated ? 'First ' + limit + ' shown' : rows.length - 1,
      'Missing calls': '—', 'Sample names': labels ? undefined : 'Numbered in file order. No matching .tfam available.',
    },
  };
};

export default open;
