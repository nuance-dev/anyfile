import type { Meta } from '../../core/types.ts';

export default [{
  id: 'moodlexml', name: 'Moodle XML question bank', ext: ['xml'], group: 'document',
  sniff(head) {
    const s = new TextDecoder().decode(head.subarray(0, 16384)).replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    return /^\s*(?:<\?xml\s[^?]*\?>\s*)?(?:<!DOCTYPE\s[^[\]>]*>\s*)?<quiz\s*>/.test(s)
      && /<question\s+type\s*=\s*["'](?:multichoice|shortanswer|truefalse|matching|numerical|essay|description|category)["']\s*>/.test(s)
      && /<(?:questiontext|category)(?:\s|>)/.test(s);
  },
}] satisfies Meta[];
