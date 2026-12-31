import type { Meta } from '../../core/types.ts';

export default [{
  id: 'qt-designer', name: 'Qt Designer form', ext: ['ui'], group: 'design',
  sniff: h => {
    const s = new TextDecoder().decode(h.subarray(0, 8192));
    return /^\s*(?:<\?xml\s[^?]*\?>\s*)?<ui\s[^>]*\bversion\s*=\s*["']4\.0["']/.test(s)
      && s.includes('<class>') && /<widget\s[^>]*\bclass\s*=/.test(s);
  },
}] satisfies Meta[];
