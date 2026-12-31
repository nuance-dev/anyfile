import type { Meta } from '../../core/types.ts';

// Styles and single-tool presets use the same list of adjustments.
export default [{
  id: 'capture-one-style', name: 'Capture One style or preset', group: 'image', ext: ['costyle', 'copreset'],
  sniff: h => {
    const s = new TextDecoder().decode(h.subarray(0, 4096));
    return /^\s*(?:<\?xml\s[^>]*\?>\s*)?<SL\s[^>]*\bEngine\s*=\s*["']\d+["'][^>]*>/.test(s)
      && /<E\s[^>]*\bK\s*=\s*["'][A-Za-z]/.test(s);
  },
}] satisfies Meta[];
