import type { Meta } from '../../core/types.ts';

export default [{
  id: 'matsim-schedule', name: 'MATSim transit schedule', ext: ['xml', 'xml.gz'], group: 'table',
  sniff: (head, name) => {
    if (head[0] === 0x1f && head[1] === 0x8b) return /transit[_-]?schedule\.xml\.gz$/i.test(name);
    const xml = new TextDecoder().decode(head);
    let at = 0;
    while (at < xml.length) {
      while (/\s/.test(xml[at])) at++;
      const end = xml.startsWith('<!--', at) ? '-->' : xml.startsWith('<?', at) ? '?>' : xml.startsWith('<!DOCTYPE', at) ? '>' : '';
      if (!end) break;
      const next = xml.indexOf(end, at + 2);
      if (next < 0) return false;
      at = next + end.length;
    }
    return /^<transitSchedule[\s>]/.test(xml.slice(at));
  },
}] satisfies Meta[];
