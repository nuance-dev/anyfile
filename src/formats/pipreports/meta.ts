import type { Bytes, Meta } from '../../core/types.ts';

// pip writes the version and array key before the (potentially very long) metadata.
function report(head: Bytes, key: RegExp) {
  const s = new TextDecoder().decode(head);
  return /^\s*\{/.test(s) && /"pip_version"\s*:\s*"[^"]+"/.test(s) &&
    /"version"\s*:\s*"1"/.test(s) && key.test(s);
}

export default [
  { id: 'pip-inspect', name: 'Python package inventory (pip inspect)', group: 'table', ext: ['json'],
    sniff: h => report(h, /"installed"\s*:\s*\[/) },
  { id: 'pip-install-report', name: 'Python installation report (pip)', group: 'table', ext: ['json'],
    sniff: h => report(h, /"install"\s*:\s*\[/) },
] satisfies Meta[];
