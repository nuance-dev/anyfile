import type { Meta } from '../../core/types.ts';

export default [{
  id: 'netex', name: 'NeTEx timetable', ext: ['xml'], group: 'map',
  sniff: head => {
    const s = new TextDecoder().decode(head);
    if (!s.includes('PublicationDelivery')) return false;
    let i = 0;
    for (;;) {
      while (i < s.length && /\s/.test(s[i])) i++;
      const end = s.startsWith('<?', i) ? '?>' : s.startsWith('<!--', i) ? '-->' : '';
      if (!end) break;
      i = s.indexOf(end, i + 2);
      if (i < 0) return false;
      i += end.length;
    }
    const root = /^<([\w.-]+:)?PublicationDelivery\s[^>]*>/.exec(s.slice(i));
    if (!root) return false;
    const ns = /\sxmlns(:[\w.-]+)?\s*=\s*["']http:\/\/www\.netex\.org\.uk\/netex["']/.exec(root[0]);
    return !!ns && (ns[1]?.slice(1) ?? '') === (root[1]?.slice(0, -1) ?? '');
  },
}] satisfies Meta[];
