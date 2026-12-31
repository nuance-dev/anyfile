import type { Bytes, Meta } from '../../core/types.ts';
const H5 = '89 48 44 46 0D 0A 1A 0A', at = (h: Bytes, p: number, s: string) => { for (let i = 0; i < s.length; i++) if (h[p + i] !== s.charCodeAt(i)) return false; return true; };
const has = (h: Bytes, s: string, n = h.length) => { const c = s.charCodeAt(0); for (let i = h.indexOf(c); i >= 0 && i < n; i = h.indexOf(c, i + 1)) if (at(h, i, s)) return true; return false; }, hdf = (h: Bytes) => [0, 512, 1024, 2048].some(p => h[p] === 0x89 && at(h, p + 1, 'HDF\r\n\x1a\n'));
/** MATLAB 4 has no signature: five small numbers, then the first variable's name. */
const four = (h: Bytes) => { if (h.length < 24) return false; const v = new DataView(h.buffer, h.byteOffset, h.byteLength); return [true, false].some(le => { const [t, m, n, i, l] = [0, 4, 8, 12, 16].map(p => v.getInt32(p, le)); if (!(t >= 0 && t < 2000 && t % 10 < 3 && Math.floor(t / 10) % 10 < 6 && Math.floor(t / 100) % 10 === 0 && Math.floor(t / 1000) === (le ? 0 : 1) && m > 0 && n > 0 && m < 1e8 && n < 1e8 && i >= 0 && i < 2 && l > 1 && l < 65 && h[20 + l - 1] === 0)) return false; for (let k = 0; k < l - 1; k++) { const c = h[20 + k]; if (!(c >= 65 && c <= 90 || c >= 97 && c <= 122 || k && (c >= 48 && c <= 57 || c === 95))) return false; } return true; }); };
/** An Igor wave's header adds up to nothing, which no other file's first bytes do. */
const sum = (v: DataView, n: number, le: boolean) => { let s = 0; for (let i = 0; i + 1 < Math.min(n, v.byteLength); i += 2) s += v.getInt16(i, le); return s; };
export default [
  { id: 'npy', name: 'NumPy array', ext: ['npy'], group: 'science', magic: [{ is: '93 4E 55 4D 50 59' }] },
  { id: 'npz', name: 'NumPy arrays', ext: ['npz'], group: 'science', sniff: h => at(h, 0, 'PK\x03\x04') && has(h.subarray(0, 400), '\x93NUMPY') || at(h, 0, 'PK\x03\x04') && /^[^\0]*\.npy/.test(String.fromCharCode(...h.subarray(30, 200))) },
  { id: 'hdf5', name: 'HDF5 data', ext: ['h5', 'hdf5', 'hdf', 'he5', 'h5py'], group: 'science', magic: [{ is: H5 }, { at: 512, is: H5 }, { at: 1024, is: H5 }, { at: 2048, is: H5 }] },
  { id: 'netcdf', name: 'NetCDF data', ext: ['nc', 'cdf', 'nc3', 'netcdf'], group: 'science', magic: [{ is: '43 44 46 01' }, { is: '43 44 46 02' }, { is: '43 44 46 05' }] },
  { id: 'bag', name: 'Seabed grid', ext: ['bag'], group: 'science', sniff: (h, n) => hdf(h) && (has(h, 'BAG_root') || /\.bag$/i.test(n)) },
  { id: 'netcdf-4', name: 'NetCDF-4 data', ext: ['nc4', 'nc'], group: 'science', sniff: (h, n) => hdf(h) && (/\.(nc4?|cdf)$/i.test(n) || has(h, '_NCProperties') || has(h, '_Netcdf4Dimid')) },
  { id: 'matlab', name: 'MATLAB data', ext: ['mat'], group: 'science', sniff: (h, n) => (at(h, 126, 'IM') && h[125] === 1 || at(h, 126, 'MI') && h[124] === 1) && !/\.fig$/i.test(n) },
  { id: 'matlab-73', name: 'MATLAB 7.3 data', ext: ['mat'], group: 'science', sniff: h => at(h, 0, 'MATLAB 7.3') || hdf(h) && has(h, 'MATLAB_class') },
  { id: 'matlab-4', name: 'MATLAB 4 data', ext: ['mat'], group: 'science', sniff: four },
  { id: 'octave', name: 'Octave data', ext: ['mat', 'oct'], group: 'science', sniff: h => at(h, 0, '# Created by Octave') || at(h, 0, '# name: ') && has(h.subarray(0, 400), '# type: ') },
  { id: 'matlab-figure', name: 'MATLAB figure', ext: ['fig'], group: 'science', sniff: (h, n) => (at(h, 126, 'IM') || at(h, 126, 'MI')) && at(h, 0, 'MATLAB 5.0') && (/\.fig$/i.test(n) || has(h, 'hgS_0')) },
  { id: 'idl-save', name: 'IDL save file', ext: ['sav', 'idl', 'idlsav'], group: 'science', magic: [{ is: '53 52 00 04 00 00 00' }, { is: '53 52 00 06 00 00 00' }] },
  { id: 'igor-wave', name: 'Igor wave', ext: ['ibw', 'bwav'], group: 'science', sniff: h => { const v = new DataView(h.buffer, h.byteOffset, h.byteLength), le = h[0] !== 0, k = v.getInt16(0, le), t = k === 5 ? 80 : k === 2 ? 16 : k === 3 ? 20 : k === 1 ? 8 : 0; if (!t || h.length < t + 60) return false; const y = v.getInt16(t, le) & ~65, w = k === 5 ? 92 : t + 6, n = v.getInt32(k === 5 ? 4 : 2, le); return [0, 2, 4, 8, 16, 32, 128].includes(y) && n >= 100 && (h[w] === 0 || h[w] === 39 || h[w] >= 65 && h[w] < 123) && !(sum(v, [0, 118, 126, 130, 0, 384][k], le) & 0xffff); } },
  { id: 'igor-experiment', name: 'Igor experiment', ext: ['pxp', 'pxt'], group: 'science' },
  { id: 'igor-text', name: 'Igor text', ext: ['itx', 'awav'], group: 'science', sniff: h => at(h, 0, 'IGOR\r') || at(h, 0, 'IGOR\n') },
  { id: 'tdms', name: 'LabVIEW measurement', ext: ['tdms'], group: 'science', magic: [{ is: "'TDSm" }] },
  { id: 'labview-text', name: 'LabVIEW text measurement', ext: ['lvm'], group: 'science', magic: [{ is: "'LabVIEW Measurement" }] },
  { id: 'cern-root', name: 'CERN ROOT data', ext: ['root'], group: 'science', magic: [{ is: '72 6F 6F 74 00' }] },
  { id: 'nasa-cdf', name: 'NASA CDF data', ext: ['cdf'], group: 'science', magic: [{ is: 'CD F3 00 01' }, { is: 'CD F2 60 02' }] },
  { id: 'hdf4', name: 'HDF4 data', ext: ['hdf', 'hdf4', 'h4'], group: 'science', magic: [{ is: '0E 03 13 01' }] },
  { id: 'zarr', name: 'Zarr arrays', ext: ['zarr', 'zarr.zip'], group: 'science', names: ['.zarray', 'zarr.json'], sniff: h => at(h, 0, 'PK\x03\x04') && /^[^\0]{0,120}?(\.zgroup|\.zarray|\.zattrs|\.zmetadata|zarr\.json)/.test(String.fromCharCode(...h.subarray(30, 200))) },
  { id: 'n5', name: 'N5 arrays', ext: ['n5', 'n5.zip'], group: 'science', sniff: h => at(h, 0, 'PK\x03\x04') && /^[^\0]{0,120}?attributes\.json/.test(String.fromCharCode(...h.subarray(30, 200))) },
  { id: 'grads', name: 'GrADS data', ext: ['ctl'], group: 'science', sniff: h => { const s = String.fromCharCode(...h.subarray(0, 6000)); return /^\s*dset\s/im.test(s) && /^\s*xdef\s/im.test(s); } },
  { id: 'asdf', name: 'ASDF data', ext: ['asdf'], group: 'science', magic: [{ is: "'#ASDF " }] },
] satisfies Meta[];
