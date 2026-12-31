import type { Meta } from '../../core/types.ts';
const cfb = (h: Uint8Array) => h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11 && h[3] === 0xe0, latin = new TextDecoder('latin1');
/** The mark every SolidWorks member has, with half-byte swapped names behind it. */
const sw = (h: Uint8Array) => !cfb(h) && h[4] === 0 && h[5] === 0 && h[6] === 0 && h[7] === 4 && h[12] === 0x14 && h[13] === 0 && h[14] === 6 && h[15] === 0 && h[16] === 8;
export default [
  { id: 'sldprt', name: 'SolidWorks part', ext: ['sldprt', 'prtdot'], group: 'cad', sniff: (h, n) => sw(h) && !/\.(sldasm|asmdot|slddrw|drwdot)$/i.test(n) || cfb(h) && /\.(sldprt|prtdot)$/i.test(n) },
  { id: 'sldasm', name: 'SolidWorks assembly', ext: ['sldasm', 'asmdot'], group: 'cad', sniff: (h, n) => (sw(h) || cfb(h)) && /\.(sldasm|asmdot)$/i.test(n) },
  { id: 'slddrw', name: 'SolidWorks drawing', ext: ['slddrw', 'drwdot'], group: 'cad', sniff: (h, n) => (sw(h) || cfb(h)) && /\.(slddrw|drwdot)$/i.test(n) },
  { id: 'catpart', name: 'CATIA part', ext: ['catpart'], group: 'cad', sniff: (h, n) => /^V5_CFV2\0/.test(String.fromCharCode(...h.subarray(0, 8))) && !/\.(cgr|catproduct|catdrawing|catshape)$/i.test(n) },
  { id: 'creo-prt', name: 'Creo part', ext: ['prt'], group: 'cad', magic: [{ is: "'#UGC:2 PART" }, { is: "'#UGC:2" }] },
  { id: 'f3d', name: 'Fusion design', ext: ['f3d', 'f3z'], group: 'cad', sniff: (h, n) => h[0] === 0x50 && h[1] === 0x4b && /\.f3[dz]$/i.test(n) },
  { id: 'ipt', name: 'Inventor part', ext: ['ipt'], group: 'cad', sniff: (h, n) => cfb(h) && /\.ipt$/i.test(n) },
  { id: 'iam', name: 'Inventor assembly', ext: ['iam'], group: 'cad', sniff: (h, n) => cfb(h) && /\.iam$/i.test(n) },
  { id: 'skp', name: 'SketchUp model', ext: ['skp', 'skb'], group: 'cad', magic: [{ is: 'FF FE FF 0E 53 00 6B 00 65 00 74 00 63 00 68 00' }] },
  { id: 'fcstd', name: 'FreeCAD document', ext: ['fcstd', 'fcstd1', 'fcbak'], group: 'cad', sniff: (h, n) => h[0] === 0x50 && h[1] === 0x4b && (/\.(fcstd1?|fcbak)$/i.test(n) || latin.decode(h.subarray(30, 42)) === 'Document.xml') },
  { id: 'nx-prt', name: 'Siemens NX part', ext: ['prt'], group: 'cad', sniff: (h, n) => latin.decode(h.subarray(0, 8)) === 'SPLMSSTR' || cfb(h) && /\.prt$/i.test(n) },
  { id: 'rvt', name: 'Revit project', ext: ['rvt', 'rte'], group: 'cad', sniff: (h, n) => cfb(h) && /\.rv?te?$/i.test(n) },
  { id: 'rfa', name: 'Revit family', ext: ['rfa', 'rft'], group: 'cad', sniff: (h, n) => cfb(h) && /\.rf[at]$/i.test(n) },
  { id: 'vwx', name: 'Vectorworks drawing', ext: ['vwx', 'sta'], group: 'cad', sniff: h => / VW\d\d?\.\d/.test(latin.decode(h.subarray(0, 48))) && latin.decode(h.subarray(0, 120)).includes('VectorWorks') },
  { id: 'ironcad', name: 'IronCAD scene', ext: ['ics'], group: 'cad', sniff: (h, n) => cfb(h) && /\.ics$/i.test(n) },
  { id: 'archicad-gsm', name: 'ArchiCAD object', ext: ['gsm'], group: 'cad', sniff: h => latin.decode(h.subarray(40, 44)) === 'MYSG' },
] satisfies Meta[];
