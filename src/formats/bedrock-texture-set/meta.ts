import type { Meta } from '../../core/types.ts';

export default [{
  id: 'bedrock-texture-set', name: 'Minecraft Bedrock texture set', group: 'game', ext: ['texture_set.json'],
  sniff(head) {
    const s = new TextDecoder().decode(head);
    if (!/^\s*\{/.test(s) || !s.includes('"minecraft:texture_set"')) return false;
    try {
      const root = JSON.parse(s), layers = root['minecraft:texture_set'];
      return typeof root.format_version === 'string' && !!layers && Object.hasOwn(layers, 'color');
    } catch { return false; }
  }
}] satisfies Meta[];
