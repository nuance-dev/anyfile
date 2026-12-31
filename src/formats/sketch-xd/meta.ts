import type { Meta } from '../../core/types.ts';
const has = (h: Uint8Array, ...w: string[]) => { const s = new TextDecoder('latin1').decode(h); return w.every(x => s.includes(x)); };
const zip = (h: Uint8Array) => h[0] === 0x50 && h[1] === 0x4b;
export default [
  { id: 'sketch', name: 'Sketch document', ext: ['sketch', 'sketchtool'], group: 'design', sniff: h => zip(h) && (has(h, 'document.json', 'pages/') || has(h, 'document.json', 'user.json') || has(h, 'document.json', 'meta.json')) },
  { id: 'sketch-3', name: 'Sketch 3 document', ext: ['sketch'], group: 'design', sniff: h => has(h.subarray(0, 16), 'SQLite format 3') && has(h, 'payload', 'metadata') },
  { id: 'xd', name: 'Adobe XD document', ext: ['xd', 'xdt'], group: 'design', sniff: h => zip(h) && has(h.subarray(0, 200), 'application/vnd.adobe.sparkler') },
  { id: 'invision', name: 'InVision Studio design', ext: ['studio'], group: 'design', sniff: h => zip(h) && has(h, 'metadata.json', 'snapshot.json') },
  { id: 'penpot', name: 'Penpot design', ext: ['penpot'], group: 'design', sniff: h => zip(h) && (has(h, 'files/', '/pages/') || has(h, 'penpot/export-files')) },
  { id: 'balsamiq', name: 'Balsamiq project', ext: ['bmpr'], group: 'design', sniff: h => has(h.subarray(0, 16), 'SQLite format 3') && has(h, 'RESOURCES', 'BRANCHES', 'BRANCHID') },
  { id: 'balsamiq-mockup', name: 'Balsamiq mockup', ext: ['bmml'], group: 'design', sniff: h => /<mockup\b[^>]*(measuredW|version)=/.test(new TextDecoder('latin1').decode(h.subarray(0, 2000))) },
  { id: 'pencil', name: 'Pencil drawing', ext: ['epgz', 'ep', 'epz'], group: 'design', sniff: h => has(h.subarray(0, 600), '<Document', 'evolus.vn/Namespace/Pencil') },
] satisfies Meta[];
