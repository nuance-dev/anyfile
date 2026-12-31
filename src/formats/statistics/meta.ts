import type { Meta } from '../../core/types.ts';
const text = (h: Uint8Array, from = 0, to = h.length) => { let s = ''; for (const c of h.subarray(from, to)) s += String.fromCharCode(c); return s; };
const zip = (h: Uint8Array, test: RegExp) => h[0] === 0x50 && h[1] === 0x4b && test.test(text(h));
const seal = (h: Uint8Array) => h.length > 170 && [0xc2, 0xea, 0x81].every((x, i) => h[12 + i] === x);
export default [
  { id: 'sas7bdat', name: 'SAS data set', ext: ['sas7bdat', 'sd7', 'sd2'], group: 'table', sniff: (h, n) => seal(h) && !/cat$/i.test(n) },
  { id: 'sas7bcat', name: 'SAS format catalog', ext: ['sas7bcat', 'sc7', 'sc2'], group: 'data', sniff: (h, n) => seal(h) && /cat$/i.test(n) },
  { id: 'sas-xpt', name: 'SAS transport file', ext: ['xpt', 'xport', 'v5xpt', 'v8xpt', 'cpt', 'stx'], group: 'table', magic: [{ is: "'HEADER RECORD*******LIB" }, { is: "'**COMPRESSED** **COMPRESSED**" }] },
  { id: 'spss-sav', name: 'SPSS data', ext: ['sav', 'sys'], group: 'table', magic: [{ is: "'$FL2" }] },
  { id: 'zsav', name: 'SPSS compressed data', ext: ['zsav'], group: 'table', magic: [{ is: "'$FL3" }] },
  { id: 'spss-por', name: 'SPSS portable data', ext: ['por'], group: 'table', sniff: h => /SPSSPORT/.test(text(h, 400, 520).replace(/[\r\n]/g, '')) },
  { id: 'spss-spv', name: 'SPSS output', ext: ['spv', 'spo'], group: 'document', sniff: h => zip(h, /PK\x03\x04[\s\S]{26}(outputViewer\d+|\d{11,}_light(Table|Notes|Warning)?Data\.bin)/) },
  { id: 'spss-syntax', name: 'SPSS syntax', ext: ['sps', 'spsx'], group: 'code', sniff: (h, n) => /\.spsx?$/i.test(n) && !/[\0-\x08]/.test(text(h, 0, 2000)) && /^\s*(\*|\/\*|[A-Z][A-Z ]{2,})/im.test(text(h)) },
  { id: 'stata-dta', name: 'Stata data', ext: ['dta', 'dtas'], group: 'table', magic: [{ is: "'<stata_dta>" }], sniff: (h, n) => h[0] >= 0x66 && h[0] <= 0x73 && h[1] <= 2 && (h[2] === 1 || h[0] < 0x69) && h[3] <= 1 && /\.dta$/i.test(n) },
  { id: 'smcl', name: 'Stata log', ext: ['smcl', 'sthlp', 'hlp'], group: 'document', magic: [{ is: "'{smcl}" }] },
  { id: 'rdata', name: 'R workspace', ext: ['rdata', 'rda', 'rdata.gz'], group: 'data', magic: [{ is: "'RDX2\n" }, { is: "'RDX3\n" }, { is: "'RDA2\n" }, { is: "'RDA3\n" }, { is: "'RDB2\n" }, { is: "'RDB3\n" }], sniff: (h, n) => /\.rda(ta)?$/i.test(n) && (h[0] === 0x1f || h[0] === 0x42 || h[0] === 0xfd || h[0] === 0x28) },
  { id: 'rds', name: 'R object', ext: ['rds'], group: 'data', sniff: (h, n) => /\.rds$/i.test(n) && (h[0] === 0x1f || h[0] === 0x42 || h[0] === 0xfd || h[0] === 0x28 || ((h[0] === 0x58 || h[0] === 0x41) && h[1] === 10)) },
  { id: 'jmp', name: 'JMP data table', ext: ['jmp'], group: 'table', magic: [{ is: 'FF FF 00 00 07 00' }] },
  { id: 'jamovi', name: 'jamovi project', ext: ['omv', 'omt'], group: 'document', sniff: h => zip(h, /PK\x03\x04[\s\S]{26}(\d\d [\w-]+\/analysis|meta(?!data|[.-]))/) },
  { id: 'jasp', name: 'JASP project', ext: ['jasp'], group: 'document', sniff: h => zip(h, /PK\x03\x04[\s\S]{26}(internal\.sqlite|analyses\.json)/) },
  { id: 'prism', name: 'Prism project', ext: ['prism'], group: 'table', sniff: h => zip(h, /PK\x03\x04[\s\S]{26}(misc\/used_fonts\.bin|data\/sets\/[0-9A-F]{8}-)/) },
  { id: 'pzfx', name: 'Prism project', ext: ['pzfx', 'pzf', 'pzm'], group: 'table', sniff: h => /<GraphPadPrismFile/.test(text(h, 0, 2000)) },
  { id: 'origin', name: 'Origin project', ext: ['opj', 'opju', 'ogw', 'ogwu', 'oggu'], group: 'science', magic: [{ is: "'CPYA " }, { is: "'CPYUA " }] },
  { id: 'statistica', name: 'Statistica data', ext: ['sta'], group: 'table', magic: [{ is: '80 06 00' }] },
  { id: 'eviews', name: 'EViews workfile', ext: ['wf1'], group: 'table', magic: [{ is: "'New MicroTSP Workfile" }, { is: "'EViews File V01" }] },
  { id: 'gretl', name: 'Gretl data', ext: ['gdt'], group: 'table', sniff: (h, n) => /<gretldata/.test(text(h, 0, 2000)) || (h[0] === 0x1f && /\.gdt$/i.test(n)) },
  { id: 'epidata-epx', name: 'EpiData project', ext: ['epx', 'epz'], group: 'table', sniff: h => /<EpiData[\s>]/i.test(text(h, 0, 2000)) },
  { id: 'epidata-rec', name: 'EpiData records', ext: ['rec'], group: 'table', sniff: (h, n) => /\.rec$/i.test(n) && /^\d+ 1( |\r?\n)/.test(text(h, 0, 60)) },
  { id: 'minitab-mtp', name: 'Minitab portable worksheet', ext: ['mtp'], group: 'table', magic: [{ is: "'Minitab Portable Worksheet" }] },
] satisfies Meta[];
