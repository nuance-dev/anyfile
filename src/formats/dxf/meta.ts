import type { Bytes, Meta } from '../../core/types.ts';
const latin = new TextDecoder('latin1'), zip = (h: Bytes) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3 && h[3] === 4, has = (h: Bytes, s: string) => latin.decode(h.subarray(0, 8192)).includes(s);
export default [
  { id: 'dxf', name: 'AutoCAD exchange drawing', ext: ['dxf'], group: 'cad', magic: [{ is: "'AutoCAD Binary DXF" }], sniff: h => /^(\xef\xbb\xbf)?(\s*999\r?\n[^\n]*\n)*\s*0\r?\n\s*SECTION\s*\r?\n\s*2\r?\n/.test(String.fromCharCode(...h.subarray(0, 600))) },
  { id: 'jww', name: 'Jw_cad drawing', ext: ['jww'], group: 'cad', magic: [{ is: "'JwwData." }] },
  { id: 'jwc', name: 'Jw_cad drawing for DOS', ext: ['jwc'], group: 'cad', magic: [{ is: "'jw_cad(c)data" }] },
  { id: 'jws', name: 'Jw_cad symbol', ext: ['jws'], group: 'cad', magic: [{ is: "'JwsData." }] },
  { id: 'jwk', name: 'Jw_cad symbol for DOS', ext: ['jwk'], group: 'cad', magic: [{ is: "'jw_cad(c)sym" }] },
  { id: 'dwf', name: 'Design Web Format', ext: ['dwf', 'w2d'], group: 'cad', magic: [{ is: "'(DWF V" }, { is: "'(W2D V" }] },
  { id: 'dwfx', name: 'Design Web Format XPS', ext: ['dwfx'], group: 'cad', sniff: (h, n) => zip(h) && (/\.dwfx$/i.test(n) || has(h, 'DWFDocumentSequence.dwfseq')) },
  { id: 'dgn', name: 'MicroStation design', ext: ['dgn'], group: 'cad', magic: [{ is: '08 09 FE 02' }, { is: 'C8 09 FE 02' }] },
  { id: 'dgn-cells', name: 'MicroStation cell library', ext: ['cel'], group: 'cad', magic: [{ is: '08 05 17 00' }] },
  { id: 'sld', name: 'AutoCAD slide', ext: ['sld'], group: 'cad', magic: [{ is: "'AutoCAD Slide\r\n" }] },
  { id: 'slb', name: 'AutoCAD slide library', ext: ['slb'], group: 'cad', magic: [{ is: "'AutoCAD Slide Library" }] },
  { id: 'dxb', name: 'AutoCAD binary drawing exchange', ext: ['dxb'], group: 'cad', magic: [{ is: "'AutoCAD DXB 1.0" }] },
  { id: 'shx', name: 'AutoCAD shapes and stroke font', ext: ['shx'], group: 'font', magic: [{ is: "'AutoCAD-86 shapes" }, { is: "'AutoCAD-86 unifont" }, { is: "'AutoCAD-86 bigfont" }] },
  { id: 'shp-source', name: 'AutoCAD shape source', ext: ['shp'], group: 'font', sniff: (h, n) => /\.shp$/i.test(n) && (h[0] === 0x2a || h[0] === 0x3b) && /(^|\n)\*[^\n,]{1,20},[^\n,]{1,20},/.test(latin.decode(h.subarray(0, 8192))) },
  { id: 'hershey', name: 'Hershey stroke font', ext: ['jhf'], group: 'font' },
  { id: 'lff', name: 'LibreCAD stroke font', ext: ['lff'], group: 'font', sniff: h => /^# Format: +LibreCAD Font/.test(latin.decode(h.subarray(0, 40))) },
  { id: 'lin', name: 'AutoCAD line types', ext: ['lin'], group: 'cad' },
  { id: 'hatch-pattern', name: 'AutoCAD hatch patterns', ext: ['pat'], group: 'cad' },
  { id: 'plot-styles', name: 'AutoCAD plot styles by colour', ext: ['ctb'], group: 'cad', magic: [{ is: "'PIAFILEVERSION_2.0,CTB" }] },
  { id: 'stb', name: 'AutoCAD named plot styles', ext: ['stb'], group: 'cad', magic: [{ is: "'PIAFILEVERSION_2.0,STB" }] },
] satisfies Meta[];
