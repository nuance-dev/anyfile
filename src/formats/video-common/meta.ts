import type { Bytes, Meta } from '../../core/types.ts';
const at = (h: Bytes, p: number, s: string) => { for (let i = 0; i < s.length; i++) if (h[p + i] !== s.charCodeAt(i)) return false; return true; };
const brand = (h: Bytes) => at(h, 4, 'ftyp') ? String.fromCharCode(...h.subarray(8, 12)) : '';
const ext = (n: string, ...e: string[]) => e.includes(n.toLowerCase().split('.').pop() ?? '');
const has = (h: Bytes, s: string, to = 4096) => { const n = Math.min(to, h.length - s.length), c = s.charCodeAt(0); for (let i = 0; i <= n; i++) if (h[i] === c && at(h, i, s)) return true; return false; };
const ebml = (h: Bytes, type: string) => h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3 && has(h, type, 80);
const every = (h: Bytes, from: number, step: number) => { let n = 0; for (let p = from; p < h.length && n < 20; p += step, n++) if (h[p] !== 0x47) return false; return n > 2; };
const nal = (h: Bytes) => h[0] || h[1] ? -1 : h[2] === 1 ? h[3] : !h[2] && h[3] === 1 ? h[4] : -1;
/** Sound files share these wrappers and have names of their own. */
const sound = (n: string) => ext(n, 'mka', 'weba', 'm4a', 'm4b', 'm4r', 'wma', 'ra', 'ram', 'oga', 'ogg', 'opus', 'spx');
export default ([
  { id: 'mp4', name: 'MPEG-4 film', ext: ['mp4', 'mp4v', 'mpg4', 'insv', 'lrv', 'ismv', 'cmfv', 'm4s', 'hdmov'], group: 'video', sniff: (h, n) => !sound(n) && /^(iso[m\d]|mp4\d|mp7\d|avc\d|av01|hvc1|dash|msdh|cmf|mmp4|MSNV|XAVC|ND[SXC]|piff|M4VP|FACE|KDDI|dby1)/.test(brand(h)) },
  { id: 'm4v', name: 'iTunes film', ext: ['m4v'], group: 'video', sniff: h => /^M4V[ H]/.test(brand(h)) },
  { id: 'mov', name: 'QuickTime film', ext: ['mov', 'qt', 'moov'], group: 'video', sniff: (h, n) => brand(h) === 'qt  ' || at(h, 4, 'moov') || (ext(n, 'mov', 'qt') && ['mdat', 'wide', 'free', 'skip', 'pnot'].some(t => at(h, 4, t))) },
  { id: '3gp', name: 'Phone film (3GP)', ext: ['3gp', '3gpp', 'k3g'], group: 'video', sniff: h => /^3g[eghprs]/.test(brand(h)) },
  { id: '3g2', name: 'Phone film (3G2)', ext: ['3g2', '3gp2', 'skm'], group: 'video', sniff: h => /^3g2/.test(brand(h)) },
  { id: 'f4v', name: 'Flash film (F4V)', ext: ['f4v', 'f4p'], group: 'video', sniff: h => /^(F4V|F4P|f4v)/.test(brand(h)) },
  { id: 'webm', name: 'WebM film', ext: ['webm'], group: 'video', sniff: (h, n) => !sound(n) && ebml(h, 'webm') },
  { id: 'mkv', name: 'Matroska film', ext: ['mkv', 'mk3d'], group: 'video', sniff: (h, n) => !sound(n) && ebml(h, 'matroska') },
  { id: 'avi', name: 'AVI film', ext: ['avi', 'divx', 'xvid', 'vfw'], group: 'video', magic: [{ is: '52 49 46 46 ?? ?? ?? ?? 41 56 49 20' }, { is: '52 49 46 46 ?? ?? ?? ?? 41 56 49 58' }] },
  { id: 'ogv', name: 'Ogg film', ext: ['ogv', 'ogx'], group: 'video', sniff: h => at(h, 0, 'OggS') && (has(h, '\x80theora') || has(h, 'BBCD')) },
  { id: 'ogm', name: 'Ogg Media film', ext: ['ogm'], group: 'video', sniff: h => at(h, 0, 'OggS') && has(h, '\x01video\0\0\0') },
  { id: 'mpeg', name: 'MPEG film', ext: ['mpg', 'mpeg', 'mpe', 'm2p', 'ps', 'mod', 'evo', 'mp2v'], group: 'video', magic: [{ is: '00 00 01 BA' }] },
  { id: 'vob', name: 'DVD film', ext: ['vob'], group: 'video', sniff: (h, n) => ext(n, 'vob') && nal(h) === 0xba },
  { id: 'video-cd', name: 'Video CD film', ext: ['dat'], group: 'video', magic: [{ is: '52 49 46 46 ?? ?? ?? ?? 43 44 58 41' }] },
  { id: 'm2v', name: 'MPEG picture stream', ext: ['m2v', 'm1v', 'mpv'], group: 'video', magic: [{ is: '00 00 01 B3' }] },
  { id: 'm4e', name: 'MPEG-4 picture stream', ext: ['m4e', 'cmp4', 'mpeg4'], group: 'video', magic: [{ is: '00 00 01 B0' }] },
  { id: 'mpegts', name: 'Broadcast stream (MPEG-TS)', ext: ['ts', 'tp', 'trp', 'm2t', 'mpegts', 'tsv', 'tsa'], group: 'video', sniff: h => every(h, 0, 188) },
  { id: 'm2ts', name: 'Blu-ray and AVCHD film', ext: ['m2ts', 'mts', 'tod', 'bdav'], group: 'video', sniff: h => every(h, 4, 192) },
  { id: 'flv', name: 'Flash film (FLV)', ext: ['flv', 'kux'], group: 'video', magic: [{ is: '46 4C 56 01' }, { is: '4B 44 4B' }] },
  { id: 'wmv', name: 'Windows Media film', ext: ['wmv', 'asf', 'wm'], group: 'video', sniff: (h, n) => !sound(n) && h[0] === 0x30 && h[1] === 0x26 && h[2] === 0xb2 && h[3] === 0x75 && has(h, '\xc0\xef\x19\xbc\x4d\x5b\xcf\x11\xa8\xfd', 65536) },
  { id: 'dvr-ms', name: 'Recorded television (DVR-MS)', ext: ['dvr-ms'], group: 'video', sniff: (h, n) => ext(n, 'dvr-ms') && h[0] === 0x30 && h[1] === 0x26 && h[2] === 0xb2 && h[3] === 0x75 },
  { id: 'wtv', name: 'Recorded television (WTV)', ext: ['wtv'], group: 'video', magic: [{ is: 'B7 D8 00 20 37 49 DA 11 A6 4E 00 07 E9 5E AD 8D' }] },
  { id: 'realmedia', name: 'RealMedia film', ext: ['rm', 'rmvb', 'rv'], group: 'video', sniff: (h, n) => !sound(n) && at(h, 0, '.RMF') },
  { id: 'dv', name: 'DV camcorder tape', ext: ['dv', 'dif'], group: 'video', magic: [{ is: '1F 07 00 3F' }, { is: '1F 07 00 BF' }] },
  { id: 'mxf', name: 'Broadcast master (MXF)', ext: ['mxf'], group: 'video', magic: [{ is: '06 0E 2B 34 02 05 01 01 0D 01 02' }] },
  { id: 'gxf', name: 'Broadcast master (GXF)', ext: ['gxf'], group: 'video', magic: [{ is: '00 00 00 00 01 BC 00 00' }] },
  { id: 'nut', name: 'NUT film', ext: ['nut'], group: 'video', magic: [{ is: "'nut/multimedia container" }] },
  { id: 'nsv', name: 'Nullsoft streaming film', ext: ['nsv'], group: 'video', magic: [{ is: "'NSVf" }, { is: "'NSVs" }] },
  { id: 'pva', name: 'Recorded television (PVA)', ext: ['pva'], group: 'video', magic: [{ is: '41 56 01 ?? 55' }, { is: '41 56 02 ?? 55' }] },
  { id: 'dav', name: 'Security camera recording', ext: ['dav'], group: 'video', magic: [{ is: "'DHAV" }] },
  { id: 'y4m', name: 'Uncompressed film (Y4M)', ext: ['y4m'], group: 'video', magic: [{ is: "'YUV4MPEG2" }] },
  { id: 'yuv', name: 'Raw YUV film', ext: ['yuv', 'i420', 'yv12', 'nv12', 'uyvy', 'yuy2'], group: 'video' },
  { id: 'ivf', name: 'Bare VP8, VP9 or AV1 film', ext: ['ivf'], group: 'video', magic: [{ is: "'DKIF" }] },
  { id: 'obu', name: 'AV1 stream', ext: ['obu', 'av1'], group: 'video', magic: [{ is: '12 00 0A' }] },
  { id: 'h264', name: 'H.264 stream', ext: ['h264', '264', 'avc', 'x264', 'jvt', '26l', 'jsv'], group: 'video', sniff: h => { const t = nal(h); return t >= 0 && t < 128 && t > 31 && (t & 31) === 7; } },
  { id: 'h265', name: 'H.265 stream', ext: ['h265', '265', 'hevc', 'x265'], group: 'video', sniff: h => nal(h) === 0x40 && (h[2] === 1 ? h[4] : h[5]) === 1 },
  { id: 'h263', name: 'H.263 stream', ext: ['h263', '263'], group: 'video' },
  { id: 'h261', name: 'H.261 stream', ext: ['h261', '261'], group: 'video' },
  { id: 'vc1', name: 'VC-1 stream', ext: ['vc1', 'rcv'], group: 'video', magic: [{ is: '00 00 01 0F' }] },
  { id: 'dirac', name: 'Dirac film', ext: ['drc', 'dirac', 'vc2'], group: 'video', magic: [{ is: "'BBCD" }] },
  { id: 'mjpeg', name: 'Motion JPEG film', ext: ['mjpeg', 'mjpg'], group: 'video', sniff: (h, n) => ext(n, 'mjpeg', 'mjpg') && h[0] === 0xff && h[1] === 0xd8 },
  { id: 'braw', name: 'Blackmagic RAW film', ext: ['braw'], group: 'video', sniff: (h, n) => ext(n, 'braw') && ['ftyp', 'wide', 'mdat', 'moov', 'free', 'skip'].some(t => at(h, 4, t)) },
  { id: 'hls', name: 'Streaming playlist (HLS)', ext: ['m3u8'], group: 'video', sniff: h => at(h, h[0] === 0xef ? 3 : 0, '#EXTM3U') && has(h, '#EXT-X-', 8192) },
] satisfies Meta[] as Meta[]).map(m => /^(hls|yuv|video-cd)$/.test(m.id) ? m : { ...m, far: true });
