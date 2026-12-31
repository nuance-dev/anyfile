import type { Meta } from '../../core/types.ts';

export default [
  { id: 'otlptraces', group: 'system', name: 'OpenTelemetry traces (OTLP JSON)', ext: ['json', 'jsonl'],
    sniff: h => {
      const s = new TextDecoder().decode(h);
      return /^\s*\{\s*"resourceSpans"\s*:\s*\[/.test(s) && /"scopeSpans"\s*:\s*\[/.test(s) && /"spans"\s*:\s*\[/.test(s);
    } },
  { id: 'otlplogs', group: 'table', name: 'OpenTelemetry logs (OTLP JSON)', ext: ['jsonl', 'json'],
    sniff: h => {
      const s = new TextDecoder().decode(h);
      return /^\s*\{\s*"resourceLogs"\s*:\s*\[/.test(s) && /"scopeLogs"\s*:\s*\[/.test(s) && /"logRecords"\s*:\s*\[/.test(s);
    } },
] satisfies Meta[];
