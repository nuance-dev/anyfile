import type { Cell, Open } from '../../core/types.ts';

const score = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

const open: Open = (id, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('TREC file exceeds 32 MiB');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const run = id === 'trecrun';
  const rows: Cell[][] = [run ? ['Topic', 'Document', 'Rank', 'Score', 'Run', 'Iteration']
    : ['Topic', 'Document', 'Relevance', 'Iteration']];
  const ranges = new Map<string, { count: number; min: number; max: number }>();
  const grades = new Map<string, Map<number, number>>();
  let tag: string | undefined, truncated = false;

  // Keep source order and submitted ranks, even if the scores are tied or unsorted.
  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    if (line.length > 4096 || /[\x00-\x08\x0b-\x1f\x7f]/.test(line)) throw new Error('Invalid TREC line');
    if (!line.trim()) continue;
    if (rows.length > 200_000) { truncated = true; break; }
    const fields = line.trim().split(/[ \t]+/, 7);
    const [topic, iteration, doc, value, rawScore, label] = fields;
    if (run) {
      if (fields.length !== 6 || !/^(Q0|0)$/i.test(iteration) || !/^\d+$/.test(value) || !Number.isSafeInteger(+value)
        || !score.test(rawScore) || !Number.isFinite(+rawScore)) throw new Error('Invalid TREC result');
      tag ??= label;
      if (label !== tag) throw new Error('Expected one run tag per TREC file');
      rows.push([topic, doc, +value, +rawScore, label, iteration]);
      const range = ranges.get(topic) ?? { count: 0, min: +rawScore, max: +rawScore };
      range.count++;
      range.min = Math.min(range.min, +rawScore);
      range.max = Math.max(range.max, +rawScore);
      ranges.set(topic, range);
    } else {
      if (fields.length !== 4 || !/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(+value)) throw new Error('Invalid TREC judgment');
      rows.push([topic, doc, +value, iteration]);
      const counts = grades.get(topic) ?? new Map<number, number>();
      counts.set(+value, (counts.get(+value) ?? 0) + 1);
      grades.set(topic, counts);
    }
  }
  if (rows.length === 1) throw new Error('No TREC records');

  const summary: Cell[][] = [run ? ['Topic', 'Results', 'Highest score', 'Lowest score'] : ['Topic', 'Relevance', 'Judgments']];
  for (const [topic, r] of ranges) summary.push([topic, r.count, r.max, r.min]);
  for (const [topic, counts] of grades) {
    for (const [grade, count] of [...counts].sort(([a], [b]) => b - a)) summary.push([topic, grade, count]);
  }
  return {
    view: { kind: 'table', sheets: [
      { name: run ? 'Results' : 'Judgments', header: true, rows },
      { name: run ? 'By topic' : 'Grade counts', header: true, rows: summary },
    ] },
    facts: { Run: tag, Topics: run ? ranges.size : grades.size, Records: rows.length - 1,
      Preview: truncated ? 'Tables and counts cover only the first 200,000 records' : undefined },
  };
};
export default open;
