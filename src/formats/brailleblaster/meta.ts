import type { Bytes, Meta } from '../../core/types.ts';

export const namespace = 'http://brailleblaster.org/ns/bb';

// Blackbox flight logs also use .bbx. Look only at the XML root.
function bbx(head: Bytes) {
  const s = new TextDecoder().decode(head.subarray(0, 4096));
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    const end = s.startsWith('<?', i) ? '?>' : s.startsWith('<!--', i) ? '-->' : '';
    if (!end) break;
    i = s.indexOf(end, i + 2);
    if (i < 0) return false;
    i += end.length;
  }
  const root = /^<bbdoc\s[^>]*>/.exec(s.slice(i))?.[0];
  return !!root && /\sxmlns\s*=\s*["']http:\/\/brailleblaster\.org\/ns\/bb["']/.test(root);
}

// Look for the locator as a ZIP member name, not a mention in some text.
function bbz(h: Bytes) {
  if (h[0] !== 80 || h[1] !== 75 || h[2] !== 3 || h[3] !== 4) return false;
  for (let i = 0; i + 42 <= h.length; i++) {
    if (h[i] === 80 && h[i + 1] === 75 && h[i + 2] === 3 && h[i + 3] === 4 &&
        h[i + 26] === 12 && !h[i + 27] && new TextDecoder().decode(h.subarray(i + 30, i + 42)) === 'bbx_location') return true;
  }
  return false;
}

export default [
  { id: 'bbx', name: 'BrailleBlaster document', ext: ['bbx'], group: 'document', sniff: bbx },
  { id: 'bbz', name: 'BrailleBlaster project', ext: ['bbz'], group: 'document', sniff: bbz },
] satisfies Meta[];
