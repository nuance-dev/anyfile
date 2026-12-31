import type { Meta } from '../../core/types.ts';

export default [{
  id: 'google-sheets', name: 'Google Sheets grid (JSON)', ext: ['json'], group: 'table',
  sniff: head => {
    const s = new TextDecoder().decode(head);
    return /^\s*\{/.test(s) && /"sheets"\s*:\s*\[/.test(s) && /"data"\s*:\s*\[/.test(s)
      && /"rowData"\s*:\s*\[/.test(s) && /"values"\s*:\s*\[/.test(s)
      && /"(?:effectiveValue|userEnteredValue|formattedValue)"\s*:/.test(s);
  },
}] satisfies Meta[];
