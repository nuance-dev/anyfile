import type { Meta } from '../../core/types.ts';

export default [{
  id: 'cdisc-odm', name: 'Clinical study (CDISC ODM)', group: 'medical', ext: ['odm.xml'],
  sniff: head => {
    const s = new TextDecoder().decode(head.subarray(0, 8192));
    const root = /<([\w.-]+:)?ODM\s[^<>]*>/.exec(s)?.[0];
    return !!root && /\sxmlns(?::[\w.-]+)?\s*=\s*["']http:\/\/www\.cdisc\.org\/ns\/odm\/v1\.[23]["']/.test(root)
      && /\sFileType\s*=\s*["']Snapshot["']/.test(root);
  },
}] satisfies Meta[];
