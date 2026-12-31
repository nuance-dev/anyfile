import type { Meta } from '../../core/types.ts';

export default [{
  id: 'aia', name: 'MIT App Inventor project', ext: ['aia'], group: 'code',
  sniff(head) {
    if (head[0] !== 80 || head[1] !== 75 || head[2] !== 3 || head[3] !== 4) return false;
    // Read local entry names only. Assets may precede the manifest.
    const end = Math.min(head.length, 65536);
    for (let i = 0; i + 30 < end; i++) {
      if (head[i] !== 80 || head[i+1] !== 75 || head[i+2] !== 3 || head[i+3] !== 4) continue;
      const n = head[i+26] + 256 * head[i+27];
      if (n < 20 || n > 512 || i + 30 + n > end) continue;
      const path = new TextDecoder().decode(head.subarray(i + 30, i + 30 + n));
      if (path === 'youngandroidproject/project.properties' || /^src\/appinventor\/[^/]+\/[^/]+\/Screen1\.(scm|bky)$/.test(path)) return true;
    }
    return false;
  },
}] satisfies Meta[];
