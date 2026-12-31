import type { Meta } from '../../core/types.ts';

export default [{
  id: 'nuspec', name: 'NuGet package manifest', ext: ['nuspec'], group: 'config',
  sniff(head) {
    const encoding = head[0] === 0xff && head[1] === 0xfe ? 'utf-16le' : head[0] === 0xfe && head[1] === 0xff ? 'utf-16be' : 'utf-8';
    const text = new TextDecoder(encoding).decode(head);
    if (!text.includes('<package')) return false;
    const root = /<[a-zA-Z_][^<>]*>/.exec(text)?.[0];
    return !!root && /^<package[\s>]/.test(root) && /<metadata[\s>]/.test(text)
      && (root.includes('/nuspec.xsd') || /<id[\s>]/.test(text) && /<version[\s>]/.test(text) && /<authors[\s>]/.test(text) && /<description[\s>]/.test(text));
  },
}] satisfies Meta[];
