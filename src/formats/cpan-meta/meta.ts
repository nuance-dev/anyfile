import type { Meta } from '../../core/types.ts';

export default [{
  id: 'cpan-meta', name: 'Perl distribution (CPAN Meta v2)', ext: ['json'], group: 'config',
  sniff(head, name) {
    // Many unrelated applications use the name META.json.
    if (!head.includes(123)) return false;
    const s = new TextDecoder().decode(head);
    if (!/^\s*\{/.test(s)) return false;
    const spec = /"meta-spec"\s*:\s*\{/.test(s);
    if (head.length >= 65536) {
      // The detector may have only the beginning of a large distribution.
      const named = /(?:^|[\\/])(?:MY)?META\.json$/i.test(name);
      return spec && named || /"dynamic_config"\s*:/.test(s) && (spec || named && /"generated_by"\s*:/.test(s));
    }
    if (!spec) return false;
    try {
      const m = JSON.parse(s);
      return (m['meta-spec']?.version === 2 || m['meta-spec']?.version === '2') &&
        typeof m.generated_by === 'string' && typeof m.release_status === 'string' && 'dynamic_config' in m;
    } catch { return false; }
  },
}] satisfies Meta[];
