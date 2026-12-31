import type { Meta } from '../../core/types.ts';

const utf8 = new TextDecoder();
export default [{
  id: 'inspec-results', name: 'Test results, Chef InSpec', group: 'code', ext: [],
  sniff: head => {
    const s = utf8.decode(head);
    return /^\s*\{/.test(s) && /"profiles"\s*:\s*\[/.test(s) && /"controls"\s*:\s*\[/.test(s)
      && /"results"\s*:\s*\[/.test(s) && /"code_desc"\s*:\s*"/.test(s) && /"status"\s*:\s*"(passed|failed|skipped)"/.test(s);
  },
}] satisfies Meta[];
