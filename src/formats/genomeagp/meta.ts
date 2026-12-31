import type { Meta } from '../../core/types.ts';

export default [{
  id: 'genomeagp', name: 'Genome assembly layout (AGP)', ext: ['agp'], group: 'science',
  // Atari Graphics Studio also uses .agp. AGP headers are optional.
  sniff: head => {
    const text = new TextDecoder().decode(head.subarray(0, 8192));
    if (/^##agp-version[ \t]+2\.[01]\s/.test(text)) return true;
    const first = text.match(/^[^#\r\n][^\r\n]*/m)?.[0];
    return !!first && /^\S+\t1\t\d+\t1\t(?:[ADFGOPW]\t\S+\t\d+\t\d+\t(?:[+?0-]|na)|[NU]\t\d+\t\w+\t(?:yes|no)\t[\w;-]+)$/.test(first);
  },
}] satisfies Meta[];
