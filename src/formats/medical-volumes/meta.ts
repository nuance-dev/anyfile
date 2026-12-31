import type { Bytes, Meta } from '../../core/types.ts';
const at = (h: Bytes, p: number, s: string) => { for (let i = 0; i < s.length; i++) if (h[p + i] !== s.charCodeAt(i)) return false; return true; };
const has = (h: Bytes, s: string, n = 4096) => { const e = Math.min(h.length, n) - s.length; for (let p = 0; p <= e; p++) if (h[p] === s.charCodeAt(0) && at(h, p, s)) return true; return false; };
const gz = (h: Bytes, name: string, re: RegExp) => h[0] === 0x1f && h[1] === 0x8b && re.test(name);
const INDEX = '1.2.840.10008.1.3.10';
/** Older DICOM starts straight with its fields: group 2 or 8, a small element, a sane length. */
const bare = (h: Bytes) => { if (h.length < 64 || at(h, 128, 'DICM')) return false; const le = h[1] === 0, g = le ? h[0] : h[1], e = le ? h[2] | h[3] << 8 : h[2] << 8 | h[3]; if (g !== 8 && g !== 2 || (le ? h[1] : h[0]) !== 0 || e > 0x60) return false; if (/^(UL|UI|CS|SH|LO|DA|TM|OB)$/.test(String.fromCharCode(h[4], h[5]))) return true; const n = le ? h[4] | h[5] << 8 | h[6] << 16 | h[7] << 24 : h[4] << 24 | h[5] << 16 | h[6] << 8 | h[7]; if (n < 0 || n > 128) return false; const p = 8 + n; return h.length > p + 8 && (le ? h[p] | h[p + 1] << 8 : h[p] << 8 | h[p + 1]) === g && (le ? h[p + 2] | h[p + 3] << 8 : h[p + 2] << 8 | h[p + 3]) > e; };
const i32 = (h: Bytes, p: number, le: boolean) => le ? h[p] | h[p + 1] << 8 | h[p + 2] << 16 | h[p + 3] << 24 : h[p] << 24 | h[p + 1] << 16 | h[p + 2] << 8 | h[p + 3];
const SIDE = /^[lr]h\./i;
export default [
  { id: 'dicom', name: 'DICOM medical scan', ext: ['dcm', 'dicom', 'dic', 'ima', 'acr'], group: 'medical', magic: [{ at: 128, is: "'DICM" }], sniff: h => (at(h, 128, 'DICM') && !has(h, INDEX, 1024)) || bare(h) },
  { id: 'dicomdir', name: 'DICOM disc index', ext: ['dicomdir'], group: 'medical', names: ['DICOMDIR'], sniff: h => at(h, 128, 'DICM') && has(h, INDEX, 1024) },
  { id: 'nifti', name: 'NIfTI brain scan', ext: ['nii', 'nii.gz'], group: 'medical', magic: [{ at: 344, is: '6E 2B 31 00' }, { at: 344, is: '6E 69 31 00' }], sniff: (h, n) => at(h, 344, 'n+1\0') || at(h, 344, 'ni1\0') || gz(h, n, /\.nii\.gz$/i) },
  { id: 'nifti2', name: 'NIfTI-2 brain scan', ext: ['nii'], group: 'medical', magic: [{ at: 4, is: '6E 2B 32 00 0D 0A 1A 0A' }, { at: 4, is: '6E 69 32 00 0D 0A 1A 0A' }], sniff: h => at(h, 4, 'n+2\0') || at(h, 4, 'ni2\0') },
  { id: 'analyze', name: 'Analyze 7.5 scan', ext: ['hdr', 'img', 'hdr.gz', 'img.gz'], group: 'medical', sniff: h => h.length >= 348 && h.length < 2000 && (i32(h, 0, true) === 348 || i32(h, 0, false) === 348) && !at(h, 344, 'ni1') && !at(h, 344, 'n+1') },
  { id: 'nrrd', name: 'NRRD scan', ext: ['nrrd', 'nhdr'], group: 'medical', magic: [{ is: "'NRRD000" }] },
  { id: 'metaimage', name: 'MetaImage scan', ext: ['mha', 'mhd'], group: 'medical', sniff: h => has(h, 'ElementDataFile', 8192) && has(h, 'DimSize', 8192) },
  { id: 'minc', name: 'MINC brain scan', ext: ['mnc', 'mnc.gz'], group: 'medical', sniff: h => at(h, 0, 'CDF') && has(h, 'MINC standard variable', 65536) },
  { id: 'minc2', name: 'MINC 2 brain scan', ext: ['mnc'], group: 'medical', sniff: (h, n) => at(h, 1, 'HDF\r\n') && (/\.mnc2?$/i.test(n) || has(h, 'minc-2.0', 65536)) },
  { id: 'mgh', name: 'FreeSurfer volume', ext: ['mgz', 'mgh', 'mgh.gz'], group: 'medical', sniff: (h, n) => gz(h, n, /\.mgz$|\.mgh\.gz$/i) || /\.mgh$/i.test(n) && i32(h, 0, false) === 1 },
  { id: 'mif', name: 'MRtrix image', ext: ['mif', 'mih', 'mif.gz'], group: 'medical', magic: [{ is: "'mrtrix image" }], sniff: (h, n) => gz(h, n, /\.mif\.gz$/i) },
  { id: 'afni', name: 'AFNI brain scan', ext: ['head', 'brik', 'brik.gz'], group: 'medical', sniff: (h, n) => has(h, 'DATASET_DIMENSIONS', 65536) && has(h, '-attribute', 4096) || gz(h, n, /\.brik\.gz$/i) },
  { id: 'parrec', name: 'Philips scan', ext: ['par', 'rec'], group: 'medical', sniff: h => has(h, '# === DATA DESCRIPTION FILE') },
  { id: 'ecat', name: 'ECAT PET scan', ext: ['v', 'ecat'], group: 'medical', magic: [{ is: "'MATRIX7" }] },
  { id: 'interfile', name: 'Interfile nuclear scan', ext: ['hv', 'h33', 'i33', 'hs'], group: 'medical', sniff: h => /^\s*!?\s*interfile\s*:=/i.test(String.fromCharCode(...h.subarray(0, 64))) },
  { id: 'gipl', name: 'GIPL scan', ext: ['gipl', 'gipl.gz'], group: 'medical', magic: [{ at: 252, is: '2A E3 89 B8' }, { at: 252, is: 'EF FF E9 B0' }] },
  { id: 'vff', name: 'Sun VFF volume', ext: ['vff'], group: 'medical', magic: [{ is: "'ncaa" }] },
  { id: 'vmr', name: 'BrainVoyager volume', ext: ['vmr'], group: 'medical' },
  { id: 'v16', name: 'BrainVoyager 16-bit volume', ext: ['v16'], group: 'medical' },
  { id: 'isq', name: 'Scanco micro-CT scan', ext: ['isq', 'rsq'], group: 'medical', magic: [{ is: "'CTDATA-HEADER_V1" }] },
  { id: 'inrimage', name: 'Inrimage volume', ext: ['inr', 'inr.gz'], group: 'medical', magic: [{ is: "'#INRIMAGE-4#{" }], sniff: (h, n) => gz(h, n, /\.inr\.gz$/i) },
  { id: 'dsistudio', name: 'DSI Studio fibre map', ext: ['fib.gz', 'src.gz', 'fz', 'sz'], group: 'medical', sniff: (h, n) => gz(h, n, /\.(fib|src)\.gz$|\.(fz|sz)$/i) },
  { id: 'trk', name: 'TrackVis brain fibres', ext: ['trk', 'trk.gz'], group: 'medical', magic: [{ is: '54 52 41 43 4B 00' }], sniff: (h, n) => gz(h, n, /\.trk\.gz$/i) },
  { id: 'tck', name: 'MRtrix brain fibres', ext: ['tck'], group: 'medical', magic: [{ is: "'mrtrix tracks" }] },
  { id: 'trx', name: 'TRX brain fibres', ext: ['trx'], group: 'medical', sniff: h => at(h, 0, 'PK') && (has(h, 'positions.3.float', 65536) || has(h, 'NB_STREAMLINES', 65536) || has(h, 'header.json', 200) && has(h, 'VOXEL_TO_RASMM', 65536)) },
  { id: 'tt', name: 'DSI Studio brain fibres', ext: ['tt.gz', 'tt'], group: 'medical', sniff: (h, n) => gz(h, n, /\.tt\.gz$/i) },
  { id: 'gifti', name: 'GIFTI brain surface', ext: ['gii', 'gii.gz'], group: 'medical', sniff: (h, n) => has(h, '<GIFTI', 4096) || gz(h, n, /\.gii\.gz$/i) },
  { id: 'freesurfer-surface', name: 'FreeSurfer brain surface', ext: ['pial', 'white', 'inflated', 'smoothwm', 'sphere', 'orig', 'midthickness'], group: 'medical', magic: [{ is: 'FF FF FE 63 72 65 61 74 65 64' }], sniff: (h, n) => h[0] === 255 && h[1] === 255 && h[2] >= 253 && /\.(pial|white|inflated|smoothwm|sphere(\.reg)?|orig|midthickness|nofix)$/i.test(n) },
  { id: 'freesurfer-values', name: 'FreeSurfer surface values', ext: ['curv', 'sulc', 'thickness', 'avg_curv'], group: 'medical', sniff: (h, n) => h[0] === 255 && h[1] === 255 && h[2] === 255 && (SIDE.test(n) || /\.(curv|sulc|thickness|avg_curv)$/i.test(n)) && !/\.(pial|white|inflated|smoothwm|sphere(\.reg)?|orig|midthickness)$/i.test(n) },
  { id: 'freesurfer-annot', name: 'FreeSurfer brain regions', ext: ['annot'], group: 'medical', sniff: (h, n) => /\.annot$/i.test(n) && h[0] === 0 },
  { id: 'mz3', name: 'Surf Ice brain surface', ext: ['mz3'], group: 'medical', sniff: (h, n) => /\.mz3$/i.test(n) && (h[0] === 0x1f || h[0] === 0x4d) },
  { id: 'brainvoyager-srf', name: 'BrainVoyager surface', ext: ['srf', 'srf.gz'], group: 'medical', sniff: (h, n) => gz(h, n, /\.srf\.gz$/i) || /\.srf$/i.test(n) && h[3] === 0x40 && i32(h, 4, true) === 0 },
] satisfies Meta[];
