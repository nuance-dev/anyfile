import type { Meta } from '../../core/types.ts';

// Both suffixes occur on unrelated files. A version alone also matches other simulators.
export default [{
  id: 'omnet-results', name: 'OMNeT++ simulation results', group: 'science', ext: ['sca', 'vec'],
  sniff: h => {
    if (![118, 35, 239, 32, 9, 10, 13].includes(h[0])) return false;
    const text = new TextDecoder().decode(h.subarray(0, 65536));
    let version = false, run = false;
    for (const [line] of text.matchAll(/[^\r\n]+/g)) {
      const s = line.trim();
      if (!s || s.startsWith('#')) continue;
      if (!version) { if (!/^version[ \t]+[23]$/.test(s)) return false; version = true; }
      else if (!run) { if (!/^run[ \t]+\S/.test(s)) return false; run = true; }
      else if (/^(scalar|statistic|vector[ \t]+\d+)[ \t]+\S/.test(s)) return true;
    }
    return false;
  },
}] satisfies Meta[];
