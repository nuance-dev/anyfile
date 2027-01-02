import type { Bytes, Meta } from '../../core/types.ts';
const text = (b: Bytes, max = 4096) => { let s = ''; for (let i = 0; i < Math.min(b.length, max); i += 1024) s += String.fromCharCode(...b.subarray(i, Math.min(i + 1024, max))); return s; };
const zip = (b: Bytes) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3, starts = (b: Bytes, s: string) => { let i = b[0] === 0xef ? 3 : 0; while (b[i] <= 32) i++; for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) return false; return true; };
export default [
  { id: 'swf', name: 'Flash movie', ext: ['swf', 'spl', 'swt'], group: 'video', magic: [{ is: "'FWS" }, { is: "'CWS" }, { is: "'ZWS" }] },
  { id: 'gfx', name: 'Scaleform screen', ext: ['gfx'], group: 'game', sniff: b => (b[0] === 0x47 || b[0] === 0x43) && b[1] === 0x46 && b[2] === 0x58 && b[3] > 4 && b[3] < 40 && b[7] === 0 },
  { id: 'swc', name: 'Flash component library', ext: ['swc'], group: 'code', sniff: b => zip(b) && /catalog\.xml|library\.swf/.test(text(b)) },
  { id: 'fla', name: 'Flash and Animate project', ext: ['fla'], group: 'video', sniff: b => zip(b) && /LIBRARY\/|DOMDocument\.xml/.test(text(b)) },
  { id: 'xfl', name: 'Animate project folder', ext: ['xfl'], group: 'video', names: ['DOMDocument.xml'], sniff: b => /^(\ufeff|\xef\xbb\xbf)?PROXY-CS\d/.test(text(b, 64)) || starts(b, '<DOMDocument ') },
  { id: 'xap', name: 'Silverlight app', ext: ['xap'], group: 'web', sniff: b => zip(b) && /AppManifest\.xaml/i.test(text(b, 65536)) },
  { id: 'synfig', name: 'Synfig animation', ext: ['sif', 'sifz', 'sfg'], group: 'video', sniff: (b, n) => b[0] === 0x1f && b[1] === 0x8b && /\.sifz$/i.test(n) || zip(b) && /project\.sifz?/.test(text(b)) || (starts(b, '<?xml') || starts(b, '<canvas')) && /<canvas\s[^>]{0,400}(view-box|xres|begin-time)=/.test(text(b)) },
  { id: 'pencil2d', name: 'Pencil2D animation', ext: ['pclx', 'pcl'], group: 'video', sniff: b => zip(b) ? /palette\.xml/.test(text(b, 65536)) && /main\.xml/.test(text(b, 65536)) : /<!DOCTYPE PencilDocument>/.test(text(b, 300)) },
  { id: 'pli', name: 'OpenToonz vector level', ext: ['pli'], group: 'video', magic: [{ is: "'PLIM" }, { is: "'MILP" }] },
  { id: 'tlv', name: 'OpenToonz raster level', ext: ['tlv'], group: 'video', magic: [{ is: "'TLV1" }] },
  { id: 'tnz', name: 'OpenToonz scene', ext: ['tnz'], group: 'video', sniff: b => starts(b, '<tnz ') || starts(b, '<tnz>') },
  { id: 'xdts', name: 'Digital time sheet', ext: ['xdts', 'tdts'], group: 'video', magic: [{ is: "'exchangeDigitalTimeSheet" }, { is: "'toeiDigitalTimeSheet" }] },
  { id: 'flipnote', name: 'Flipnote', ext: ['ppm'], group: 'video', magic: [{ is: "'PARA" }] },
  { id: 'an8', name: 'Anim8or model', ext: ['an8'], group: '3d', sniff: b => /^(\/\*[^*]*\*\/|\s)*header\s*\{\s*version\s*\{/.test(text(b, 1024)) },
  { id: 'captivate', name: 'Captivate project', ext: ['cptx'], group: 'document', sniff: b => zip(b) && /^(info\.cpi|objects\/objects\.cpo|text\.cptd)/.test(text(b.subarray(30), 24)) },
] satisfies Meta[];
