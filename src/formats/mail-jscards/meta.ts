import type { Bytes, Meta } from '../../core/types.ts';

// Neither RFC registers a filename extension. Check the root of a complete
// document so a nested example or a JSON-LD Event doesn't win over JSON.
function matches(head: Bytes, card: boolean) {
  const s = new TextDecoder().decode(head);
  if (!/^\s*\{/.test(s) || !s.includes('"@type"') || !s.includes('"uid"')) return false;
  try {
    const o = JSON.parse(s);
    return typeof o.uid === 'string' && (card
      ? o['@type'] === 'Card' && o.version === '1.0'
      : (o['@type'] === 'Event' || o['@type'] === 'Task' || o['@type'] === 'Group') && typeof o.updated === 'string');
  } catch {
    // A large calendar may extend past the detector's 64 KiB window.
    return head.length === 65536 && (card
      ? /"@type"\s*:\s*"Card"/.test(s) && /"version"\s*:\s*"1\.0"/.test(s)
      : /"@type"\s*:\s*"(Event|Task|Group)"/.test(s) && /"updated"\s*:/.test(s));
  }
}

export default [
  { id: 'jscontact', name: 'JSContact card', ext: ['json'], group: 'mail', sniff: b => matches(b, true) },
  { id: 'jscalendar', name: 'JSCalendar', ext: ['json'], group: 'mail', sniff: b => matches(b, false) },
] satisfies Meta[];
