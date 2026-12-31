import type { Bytes, Meta } from '../../core/types.ts';

function header(head: Bytes) {
  const end = head.indexOf(10);
  const line = new TextDecoder().decode(end < 0 ? head : head.subarray(0, end));
  if (!line.includes('ATIF-v2.')) return;
  try {
    const row = JSON.parse(line);
    if (row?.type === 'meta' && typeof row.meta?.schema_version === 'string' && /^ATIF-v2\.\d+$/.test(row.meta.schema_version))
      return row.meta.document_type;
  } catch { /* incomplete first line */ }
}

export default [
  { id: 'atif', name: 'ATIF agent trajectories', ext: ['atif.jsonl'], group: 'data', sniff: h => header(h) === 'trajectories' },
  { id: 'atif-events', name: 'ATIF agent events', ext: ['atif-e.jsonl'], group: 'data', sniff: h => header(h) === 'events' },
] satisfies Meta[];
