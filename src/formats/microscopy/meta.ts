import type { Meta } from '../../core/types.ts';
type B = Uint8Array<ArrayBufferLike>;
const has = (h: B, s: string, to = 65536) => { const n = Math.min(h.length - s.length, to), a = s.charCodeAt(0); for (let i = h.indexOf(a); i >= 0 && i <= n; i = h.indexOf(a, i + 1)) { let k = 1; while (k < s.length && h[i + k] === s.charCodeAt(k)) k++; if (k === s.length) return true; } return false; };
const v = (h: B) => new DataView(h.buffer, h.byteOffset, h.byteLength), ends = (n: string, ...e: string[]) => e.some(x => n.toLowerCase().endsWith(`.${x}`));
const tif = [{ is: '49 49 2A 00' }, { is: '4D 4D 00 2A' }, { is: '49 49 2B 00 08 00 00 00' }, { is: '4D 4D 00 2B 00 08 00 00' }], ole = [{ is: 'D0 CF 11 E0 A1 B1 1A E1' }], h5 = [{ is: '89 48 44 46 0D 0A 1A 0A' }];
/** Four small whole numbers in a row, in either order, as density maps begin. */
const spider = (h: B) => { if (h.length < 1024) return false; const d = v(h); return [true, false].some(le => { const g = (i: number) => d.getFloat32((i - 1) * 4, le); return [1, 3].includes(g(5)) && g(2) > 0 && g(12) > 0 && Number.isInteger(g(2)) && Number.isInteger(g(12)) && g(22) > 255 && g(22) === g(13) * g(12) * 4; }); };
const wave = (h: B) => { if (h.length < 384 || h[0] !== 5 || h[1] !== 0) return false; const d = v(h), [w, k, n] = [132, 136, 140].map(o => d.getInt32(o, true)); return w >= 16 && k >= 16 && w < 65536 && k < 65536 && n > 1 && n < 40; };
export default [
  { id: 'czi', name: 'Zeiss microscope image', ext: ['czi'], group: 'science', magic: [{ is: "'ZISRAWFILE" }] },
  { id: 'zvi', name: 'Zeiss AxioVision image', ext: ['zvi'], group: 'science', magic: ole },
  { id: 'lsm', name: 'Zeiss confocal image', ext: ['lsm'], group: 'science', magic: tif },
  { id: 'lif', name: 'Leica microscope images', ext: ['lif'], group: 'science', magic: [{ is: '70 00 00 00 ?? ?? ?? ?? 2A ?? ?? ?? ?? 3C 00' }] },
  { id: 'nd2', name: 'Nikon microscope image', ext: ['nd2'], group: 'science', magic: [{ is: 'DA CE BE 0A' }], sniff: (h, n) => ends(n, 'nd2') && h[4] === 0x6a && h[5] === 0x50 },
  { id: 'oib', name: 'Olympus FluoView image', ext: ['oib'], group: 'science', magic: ole },
  { id: 'oif', name: 'Olympus FluoView image folder', ext: ['oif', 'tif'], group: 'science', sniff: (h, n) => ends(n, 'oif') && h[0] === 0xff && h[1] === 0xfe || h[0] === 0x49 && h[1] === 0x49 && /(^|[\\/])s_C\d{3}([LZT]\d{3})*\.tif$/i.test(n) },
  { id: 'vsi', name: 'Olympus cellSens slide', ext: ['vsi'], group: 'science', magic: tif },
  { id: 'cellsens-ets', name: 'Olympus slide tiles', ext: ['ets'], group: 'science', magic: [{ is: "'SIS\0" }] },
  { id: 'stk', name: 'MetaMorph stack', ext: ['stk'], group: 'science', magic: tif },
  { id: 'ome-tiff', name: 'OME-TIFF microscope image', ext: ['ome.tif', 'ome.tiff', 'ome.tf2', 'ome.tf8', 'ome.btf'], group: 'science', magic: tif, sniff: (h, n) => (h[0] === 0x49 || h[0] === 0x4d) && has(h, '<OME') && has(h, '<Pixels') && !ends(n, 'jpg') },
  { id: 'ome-xml', name: 'OME-XML microscope image', ext: ['ome', 'ome.xml'], group: 'science', sniff: h => h[0] !== 0x49 && h[0] !== 0x4d && has(h, '<OME', 2000) && has(h, '<Pixels') },
  { id: 'imaris', name: 'Imaris 3D image', ext: ['ims'], group: 'science', magic: h5, sniff: h => h[0] === 0x89 && has(h, 'DataSetInfo') },
  { id: 'svs', name: 'Aperio whole slide', ext: ['svs'], group: 'medical', magic: tif },
  { id: 'ndpi', name: 'Hamamatsu whole slide', ext: ['ndpi'], group: 'medical', magic: tif },
  { id: 'leica-scn', name: 'Leica whole slide', ext: ['scn'], group: 'medical', magic: tif },
  { id: 'mrc', name: 'Electron density map', ext: ['mrc', 'map', 'ccp4', 'mrcs', 'rec', 'st', 'ali', 'map.gz', 'mrc.gz', 'ccp4.gz'], group: 'science', magic: [{ at: 208, is: "'MAP " }], sniff: (h, n) => h[0] === 0x1f && h[1] === 0x8b && /\.(map|mrc|ccp4)\.gz$/i.test(n) },
  { id: 'dm3', name: 'DigitalMicrograph image', ext: ['dm3'], group: 'science', magic: [{ is: '00 00 00 03 ?? ?? ?? ?? 00 00 00 01' }, { is: '00 00 00 03 ?? ?? ?? ?? 00 00 00 00' }] },
  { id: 'dm4', name: 'DigitalMicrograph 4 image', ext: ['dm4'], group: 'science', magic: [{ is: '00 00 00 04 00 00 00 ?? ?? ?? ?? ?? 00 00 00 01' }, { is: '00 00 00 04 00 00 00 ?? ?? ?? ?? ?? 00 00 00 00' }] },
  { id: 'tia-ser', name: 'FEI TIA image series', ext: ['ser'], group: 'science', magic: [{ is: '49 49 97 01' }] },
  { id: 'emd', name: 'Electron microscopy dataset', ext: ['emd'], group: 'science', magic: h5, sniff: h => h[0] === 0x89 && (has(h, 'emd_group_type') || has(h, 'Velox')) },
  { id: 'em', name: 'Tomography volume', ext: ['em'], group: 'science', sniff: (h, n) => { if (!ends(n, 'em') || h.length < 512 || h[0] > 6 || h[1] || h[2] || ![1, 2, 4, 5, 9].includes(h[3])) return false; const d = v(h), le = ![0, 3, 4, 5].includes(h[0]); return [4, 8, 12].every(o => { const k = d.getInt32(o, le); return k > 0 && k < 65536; }); } },
  { id: 'spider', name: 'SPIDER volume', ext: ['spi', 'spider'], group: 'science', sniff: spider },
  { id: 'imagic-em', name: 'IMAGIC images', ext: ['hed', 'img'], group: 'science', sniff: (h, n) => ends(n, 'hed') && ['REAL', 'INTG', 'PACK', 'LONG'].some(k => has(h.subarray(56, 61), k)) },
  { id: 'nanoscope', name: 'Bruker NanoScope scan', ext: ['spm', '000', '001', '002', '003', '004', '005', 'pfc'], group: 'science', magic: [{ is: "'\\*File list" }] },
  { id: 'gwyddion', name: 'Gwyddion surface', ext: ['gwy'], group: 'science', magic: [{ is: "'GWYP" }] },
  { id: 'nanonis', name: 'Nanonis tunnelling scan', ext: ['sxm'], group: 'science', magic: [{ is: "':NANONIS_VERSION:" }] },
  { id: 'asylum', name: 'Asylum force microscope scan', ext: ['ibw'], group: 'science', magic: [{ is: `05 00${' ??'.repeat(88)} 01 00` }], sniff: wave },
  { id: 'nanosurf', name: 'Nanosurf scan', ext: ['nid'], group: 'science', magic: [{ is: "'[DataSet]" }] },
  { id: 'jpk', name: 'JPK force microscope scan', ext: ['jpk'], group: 'science', magic: tif },
  { id: 'wsxm', name: 'WSxM tunnelling scan', ext: ['stp', 'top'], group: 'science', magic: [{ is: "'WSxM file copyright" }] },
  { id: 'digital-surf', name: 'Digital Surf surface', ext: ['sur', 'pro'], group: 'science', magic: [{ is: "'DIGITAL SURF" }, { is: "'DSCOMPRESSED" }] },
  { id: 'x3p', name: 'X3P surface scan', ext: ['x3p'], group: 'science', sniff: (h, n) => h[0] === 0x50 && h[1] === 0x4b && (ends(n, 'x3p') || has(h, 'main.xml') && has(h, 'bindata/')) },
  { id: 'bcr', name: 'BCR surface', ext: ['bcr', 'bcrf'], group: 'science', magic: [{ is: "'fileformat = bcr" }, { is: "'fileformat=bcr" }, { is: '66 00 69 00 6C 00 65 00 66 00 6F 00 72 00 6D 00 61 00 74 00' }] },
] satisfies Meta[];
