import type { Meta } from '../../core/types.ts';

const head = (h: Uint8Array) => new TextDecoder().decode(h.subarray(0, 4096));

export default [
  { id: 's1-safe', name: 'Sentinel-1 SAFE footprints', ext: ['safe'], group: 'map',
    sniff: h => /<(?:[\w.-]+:)?XFDU\s[^>]*\/safe\/sentinel-1\.0\/sentinel-1\/sar\//.test(head(h)) },
  { id: 's1-grid', name: 'Sentinel-1 SAR geolocation grid', ext: ['xml'], group: 'map',
    sniff: h => {
      const s = head(h);
      return /<product(?:\s[^>]*)?>\s*<adsHeader>/.test(s) && /<missionId>S1[A-D]<\/missionId>/.test(s) && /<productType>(GRD|SLC)<\/productType>/.test(s);
    } },
] satisfies Meta[];
