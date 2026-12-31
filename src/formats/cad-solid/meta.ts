import type { Meta } from '../../core/types.ts';
const latin = new TextDecoder('latin1'), has = (h: Uint8Array, r: RegExp) => r.test(latin.decode(h.subarray(0, 8192)));
export default [
  { id: 'step', name: 'STEP model', ext: ['step', 'stp', 'p21'], group: 'cad', sniff: h => has(h, /^\s*ISO-10303-21\s*;/) && !has(h, /FILE_SCHEMA\s*\(\s*\(\s*'IFC/i) },
  { id: 'stpz', name: 'Compressed STEP model', ext: ['stpz', 'stepz'], group: 'cad', sniff: (h, n) => /\.(stpz|stepz|ste?p\.gz)$/i.test(n) && (h[0] === 0x1f && h[1] === 0x8b || h[0] === 0x50 && h[1] === 0x4b) },
  { id: 'iges', name: 'IGES model', ext: ['igs', 'iges'], group: 'cad', sniff: h => has(h, /^(.{72}[SCF ][ 0]*\d+\s*\r?\n)?.{72}S[ 0]{0,6}1\s*\r?\n/) },
  { id: 'brep', name: 'Open CASCADE shape', ext: ['brep', 'brp'], group: 'cad', sniff: h => has(h, /^\s*(DBRep_DrawableShape|CASCADE Topology V\d|Open CASCADE Topology V\d)/) },
  { id: '3dm', name: 'Rhino model', ext: ['3dm'], group: 'cad', magic: [{ is: "'3D Geometry File Format " }] },
  { id: 'parasolid-binary', name: 'Parasolid model', ext: ['x_b', 'xmt_bin', 'xmp_bin', 'p_b'], group: 'cad', sniff: h => has(h, /PS\0\0[\s\S]{2}: TRANSMIT FILE/) },
  { id: 'parasolid', name: 'Parasolid text model', ext: ['x_t', 'xmt_txt', 'xmp_txt', 'p_t'], group: 'cad', sniff: h => has(h, /T\d+ ?[\r\n]*:? ?: TRANSMIT FILE/) },
  { id: 'sat', name: 'ACIS model', ext: ['sat'], group: 'cad', sniff: h => has(h, /^\s*\d{3,6} \d+ \d+ \d+[^\n]*\n[^\n]*\d+ [^\n]*\n?[^\n]*(ACIS|ASM|\d+\.?\d* \d)/) && has(h, /(^|\n)(-?\d+ )?(body|asmheader|lump|T @)[ -]/) },
  { id: 'sab', name: 'ACIS binary model', ext: ['sab', 'smb', 'smt'], group: 'cad', magic: [{ is: "'ACIS BinaryFile" }, { is: "'ASM BinaryFile" }] },
  { id: 'openscad', name: 'OpenSCAD model', ext: ['scad'], group: 'cad' },
  { id: 'jscad', name: 'JSCAD model', ext: ['jscad'], group: 'cad' },
  { id: 'jt', name: 'JT model', ext: ['jt'], group: 'cad', sniff: h => /^Version \d+\.\d+ [\s\S]{60,}/.test(latin.decode(h.subarray(0, 80))) && h.length > 105 && h[80] < 2 },
] satisfies Meta[];
