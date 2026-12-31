import type { Bytes, Meta } from '../../core/types.ts';
// These machines wrote memory straight to disk, so most files have no signature: the exact length, the address a C64 file loads at and the name have to agree.
const end = (n: string) => n.toLowerCase().split('.').pop()!;
const ext = (n: string, e: string[]) => e.includes(end(n));
const at = (h: Bytes, a: number) => h[0] === (a & 255) && h[1] === a >> 8;
type Sniff = NonNullable<Meta['sniff']>;
/** Right length and a known extension. */
const size = (e: string[], ...n: number[]): Sniff => (h, name) => n.includes(h.length) && ext(name, e);
/** Right length and load address: enough even without an extension. */
const load = (a: number, ...n: number[]): Sniff => h => at(h, a) && n.includes(h.length);
const either = (...f: Sniff[]): Sniff => (h, n) => f.some(g => g(h, n));
/** Packed: known extension and load address, shorter than the plain file. */
const packed = (e: string[], a: number, max: number): Sniff => (h, n) => ext(n, e) && at(h, a) && h.length > 100 && h.length < max;
const says = (s: string, p: number, e: string[] = []): Sniff => (h, n) => (!e.length || ext(n, e)) && [...s].every((c, i) => h[p + i] === c.charCodeAt(0));
const m = (id: string, name: string, e: string[], sniff?: Sniff, magic?: Meta['magic']): Meta => ({ id, name, ext: e, group: 'image', ...(sniff ? { sniff } : {}), ...(magic ? { magic } : {}) });
const c64 = (id: string, name: string, e: string[], sniff: Sniff) => m(id, `${name} picture (Commodore 64)`, e, sniff);
const atari = (id: string, name: string, e: string[], sniff?: Sniff, magic?: Meta['magic']) => m(id, `${name} (Atari 8-bit)`, e, sniff, magic);
const zx = (id: string, name: string, e: string[], ...n: number[]) => m(id, `${name} (ZX Spectrum)`, e, size(e, ...n));
const screen = (e: string[]): Sniff => (h, n) => ext(n, e) && (h[0] === 0xfe || h[0] === 0xfd) && h[1] === 0 && h[2] === 0 && h.length > 2000;
const amsdos = (h: Bytes) => { let s = 0; for (let i = 0; i < 67; i++) s += h[i]; return s > 0 && h.length > 128 && s === (h[67] | h[68] << 8); };
const gs = (h: Bytes) => { const w = h[0] | h[1] << 8, l = h[2] | h[3] << 8; return w > 0 && l > 0 && w <= 512 && l <= 256; };
const shape = (bits: number, d: string): Sniff => (h, n) => ext(n, ['gl' + d]) && gs(h) && Math.abs(h.length - 4 - Math.ceil((h[0] | h[1] << 8) * (h[2] | h[3] << 8) * bits / 8)) < 3;

export default [
  c64('koala', 'KoalaPainter', ['koa', 'kla', 'koala', 'gg', 'gig'], either(load(0x6000, 10003), packed(['gg', 'koa', 'kla'], 0x6000, 10000))),
  c64('run-paint', 'RUN Paint', ['rpm'], size(['rpm'], 10003, 10006)),
  c64('advanced-art-studio', 'Advanced Art Studio', ['ocp', 'mpic', 'aas', 'art'], load(0x2000, 10018)),
  c64('art-studio', 'OCP Art Studio', ['aas', 'art', 'ocp'], load(0x2000, 9009, 9002)),
  c64('doodle', 'Doodle!', ['dd', 'jj', 'ddl'], either((h, n) => ext(n, ['dd', 'ddl']) && [9026, 9218].includes(h.length), load(0x5c00, 9026, 9218), packed(['jj'], 0x5c00, 9218))),
  c64('drazpaint', 'DrazPaint', ['drz', 'drp'], either(size(['drz', 'drp'], 10051), says('DRAZPAINT', 2))),
  c64('drazlace', 'Drazlace', ['drl', 'dlp'], either(size(['drl', 'dlp'], 18242), says('DRAZLACE', 2))),
  c64('hi-eddi', 'Hi-Eddi', ['hed'], either(size(['hed'], 9218), load(0x2000, 9218), load(0x4000, 9218))),
  c64('image-system', 'Image System multicolor', ['ism'], size(['ism'], 10218)),
  c64('image-system-hires', 'Image System hi-res', ['ish'], size(['ish'], 9194)),
  c64('hi-pic', 'Hi-Pic Creator', ['hpc'], size(['hpc'], 9003)),
  c64('interpaint', 'InterPaint multicolor', ['ipt'], size(['ipt'], 10003)),
  c64('interpaint-hires', 'InterPaint hi-res', ['iph'], size(['iph'], 9002)),
  c64('face-painter', 'Face Painter', ['fcp', 'fpt'], either(size(['fcp', 'fpt'], 10004), load(0x4000, 10004))),
  c64('blazing-paddles', 'Blazing Paddles', ['bpl', 'pi', 'bp'], either(size(['bpl', 'bp', 'pi'], 10242), load(0xa000, 10242))),
  c64('artist-64', 'Artist 64', ['a64'], size(['a64'], 10242)),
  c64('rainbow-painter', 'Rainbow Painter', ['rp'], size(['rp'], 10242)),
  c64('cdu-paint', 'CDU-Paint', ['cdu'], load(0x7eef, 10277)),
  c64('vidcom', 'Vidcom 64', ['vid'], load(0x5800, 10050)),
  c64('saracen', 'Saracen Paint', ['sar'], load(0x7800, 10018, 10219)),
  c64('micro-illustrator', 'Micro Illustrator', ['mil'], load(0x18dc, 10022)),
  c64('cheese', 'Cheese', ['che'], load(0x8000, 20482)),
  c64('true-paint', 'True Paint', ['mci'], load(0x9c00, 19434)),
  c64('c64-bitmap', 'Plain hi-res', ['hbm', 'mon', 'fgs', 'gih'], size(['hbm', 'mon', 'fgs', 'gih'], 8002, 8194)),
  c64('centauri-logo', 'Centauri Logo Editor', ['cle', 'cen'], size(['cle', 'cen'], 8194)),
  c64('fli-graph', 'FLI Graph', ['fli', 'bml', 'fgr'], (h, n) => (at(h, 0x3c00) || at(h, 0x3b00)) && [17409, 17474, 17218, 17665, 17666].includes(h.length) && !!n),
  c64('afli', 'AFLI-Editor', ['afl', 'afli'], size(['afl', 'afli'], 16385, 16386)),
  c64('hires-fli-designer', 'Hires FLI Designer', ['hfc'], size(['hfc'], 16386)),
  c64('bfli', 'Big FLI', ['bfli', 'bfl'], load(0x3bff, 33795)),
  c64('ffli', 'Flickering FLI', ['ffli', 'ffl'], load(0x3aff, 26115)),
  c64('flip-paint', 'FLI Profi', ['fpr', 'flp'], load(0x3780, 18370)),
  c64('eci', 'ECI Graphic Editor', ['eci', 'ecp'], either(size(['eci'], 32770), packed(['ecp'], 0x4000, 32770))),
  c64('pixel-perfect', 'Pixel Perfect', ['pp', 'ppp'], load(0x3c00, 33602)),
  c64('gunpaint', 'Gunpaint', ['gun', 'ifl'], load(0x4000, 33603)),
  c64('funpaint', 'FunPaint', ['fun', 'fp2'], says('FUNPAINT', 2)),
  c64('ihe-interlace', 'Interlace Hires Editor', ['ihe'], load(0x2000, 16194)),
  c64('godot', 'GoDot', ['4bt', '4bit'], says('GOD0', 0)),
  c64('printfox', 'Printfox', ['gb', 'bs'], (h, n) => h[0] === 0x47 && ext(n, ['gb']) || h[0] === 0x42 && ext(n, ['bs'])),
  c64('starpainter', 'StarPainter', ['gr', 'cs'], (h, n) => ext(n, ['gr', 'cs']) && h[0] > 0 && h[1] > 0 && h.length === h[0] * h[1] * 8 + 2),
  m('charpad', 'CharPad map (Commodore 64)', ['ctm'], says('CTM\x05', 0)),
  m('vbm', 'BASIC 8 picture (Commodore 128)', ['vbm', 'bm'], (h, n) => says('BM\xcb\x02', 0)(h, n) || says('BM\x82\x02', 0)(h, n)),
  m('plus4-botticelli', 'Botticelli picture (Commodore Plus/4)', ['p4i'], (h, n) => h.length === 10050 && (ext(n, ['p4i']) || at(h, 0x7800) || at(h, 0x1800))),
  m('minipaint', 'MiniPaint picture (VIC-20)', ['mg', 'minipaint'], load(0x10f1, 4097)), m('best-paint', 'BestPaint picture (VIC-20)', ['bp'], load(0x1100, 4083)),

  zx('zx-screen', 'Screen', ['scr'], 6912), zx('zx-mono', 'Screen without color', ['scr'], 6144), zx('zx-ifl', 'Screen with 8×2 color', ['ifl'], 9216), zx('zx-multicolor', 'Screen with 8×1 color', ['mlt', 'mc'], 12288),
  zx('zx-ulaplus', 'ULAplus screen', ['scr'], 6976), zx('zx-gigascreen', 'Gigascreen', ['img'], 13824), zx('zx-tricolor', 'Tricolor picture', ['3'], 18432), zx('zx-border', 'Screen with border', ['bsc'], 11136), zx('zx-bmc4', 'Multicolor screen with border', ['bmc4'], 11904),
  zx('zx-attributes', 'Attribute picture', ['atr'], 768), zx('zx-stellar', 'Stellar picture', ['stl'], 3072), zx('zx-hobeta', 'TR-DOS screen', ['$c'], 6929),
  m('zx-multiartist', 'MultiArtist picture (ZX Spectrum)', ['mg8', 'mg4', 'mg2'], says('MGH', 0)), m('zx-chr', 'CHR$ picture (ZX Spectrum)', ['ch$'], says('chr$', 0)), m('zxp', 'ZX-Paintbrush picture', ['zxp'], says('ZX-Paintbrush', 0)),
  m('zx-next', 'Layer 2 picture (ZX Spectrum Next)', ['nxi'], size(['nxi'], 49664)), m('radastan', 'Radastan picture (ZX-Uno)', ['rad'], size(['rad'], 6160)), m('sxg', 'Speccy eXtended Graphic', ['sxg'], says('\x7fSXG', 0)),
  m('timex-color', 'Hi-color screen (Timex)', ['scr'], size(['scr'], 12288)), m('timex-hires', 'Hi-res screen (Timex)', ['scr'], size(['scr'], 12289)), m('timex-gigascreen', 'Hi-res Gigascreen (Timex)', ['hrg'], size(['hrg'], 24578)),
  m('sam-mode1', 'Mode 1 screen (SAM Coupé)', ['ss1'], (h, n) => ext(n, ['ss1']) && h.length > 6927), m('sam-mode2', 'Mode 2 screen (SAM Coupé)', ['ss2'], (h, n) => ext(n, ['ss2']) && h.length > 14351), m('sam-mode3', 'Mode 3 screen (SAM Coupé)', ['ss3'], (h, n) => ext(n, ['ss3']) && h.length > 24591), m('sam-mode4', 'Mode 4 screen (SAM Coupé)', ['ss4', 'scs4'], (h, n) => ext(n, ['ss4', 'scs4']) && h.length > 24591),
  m('sam-interlace', 'Interlaced screen (SAM Coupé)', ['lce'], (h, n) => ext(n, ['lce']) && h.length > 49183), m('sam-ssx', 'SSX screen (SAM Coupé)', ['ssx'], (h, n) => ext(n, ['ssx']) && [6928, 12304, 24580, 24592, 65536].includes(h.length)),

  m('cpc-screen', 'OCP Art Studio screen (Amstrad CPC)', ['scr'], (h, n) => ext(n, ['scr']) && (h.length === 16384 || h.length === 16336 || amsdos(h) || says('MJH', 0)(h, n))), m('cpc-window', 'OCP Art Studio window (Amstrad CPC)', ['win'], (h, n) => ext(n, ['win']) && h.length < 16600),
  m('cpc-palette', 'OCP Art Studio palette (Amstrad CPC)', ['pal'], (h, n) => { const o = h.length === 367 && amsdos(h) ? 128 : 0; return ext(n, ['pal']) && h.length === 239 + o && h[o] < 3 && Array.from({ length: 16 }, (_, i) => h[o + 3 + i * 12]).every(v => v >= 0x40 && v < 0x60); }),
  ...[0, 1, 2, 4, 5].map(i => m('bbc-mode' + i, `Mode ${i} screen (BBC Micro)`, ['bb' + i], size(['bb' + i], i < 3 ? 20480 : 10240))),
  m('trs80-hires', 'Hi-res screen (TRS-80)', ['hr'], size(['hr'], 19200, 19328)), m('coco-max', 'CoCoMax picture (Tandy Color Computer)', ['max', 'p41', 'pix', 'grf'], (h, n) => ext(n, ['max', 'p41', 'pix', 'grf']) && h[0] === 0 && h[1] === 0x18 && h[3] === 0x0e && h.length >= 6149), m('coco-p11', 'Four-color picture (Tandy Color Computer)', ['p11'], (h, n) => ext(n, ['p11']) && h[0] === 0 && h[1] === 0x0c && h.length >= 3077),
  m('bk-screen', 'Screen (Elektronika BK)', ['bks'], size(['bks'], 16384, 16385, 32768, 32770)),

  ...([['2', 'Screen 2'], ['3', 'Screen 3'], ['5', 'Screen 5'], ['6', 'Screen 6'], ['7', 'Screen 7'], ['8', 'Screen 8'], ['10', 'Screen 10'], ['12', 'Screen 12']] as const).map(([d, name]) => { const e = [d === '10' ? 'sca' : d === '12' ? 'scc' : 'sc' + d, ...(/[5-8]/.test(d) ? ['sr' + d] : []), ...(d === '10' ? ['s10'] : d === '12' ? ['s12', 'srs'] : d === '8' ? ['pic'] : [])]; return m('msx-sc' + d, `${name} (MSX)`, e, screen(e)); }),
  m('msx-palette', 'Graph Saurus palette (MSX)', ['pl5', 'pl6', 'pl7'], (h, n) => ext(n, ['pl5', 'pl6', 'pl7']) && [256, 257].includes(h.length) && h.subarray(0, 256).every((v, i) => !(v & (i & 1 ? 0xf8 : 0x88)))),
  m('saurus-5', 'Graph Saurus shape, screen 5 (MSX)', ['gl5'], shape(4, '5')), m('saurus-6', 'Graph Saurus shape, screen 6 (MSX)', ['gl6'], shape(2, '6')), m('saurus-7', 'Graph Saurus shape, screen 7 (MSX)', ['gl7'], shape(4, '7')), m('saurus-8', 'Graph Saurus shape, screen 8 (MSX)', ['gl8'], shape(8, '8')),
  m('g9b', 'GFX9000 picture (MSX)', ['g9b'], says('G9B', 0)),

  m('apple-hires', 'Hi-res picture (Apple II)', ['hgr'], size(['hgr'], 8192, 8184)), m('apple-double', 'Double hi-res picture (Apple II)', ['dhgr', 'dhr'], size(['dhgr', 'dhr'], 16384)), m('apple-super', 'Super hi-res screen (Apple IIGS)', ['shr'], size(['shr'], 32768)), m('apple-3200', '3200-color picture (Apple IIGS)', ['3200', '3201'], (h, n) => ext(n, ['3200', '3201']) && (h.length === 38400 || says('\xc1\xd0\xd0\0', 0)(h, n))),
  m('apple-preferred', 'Preferred Format picture (Apple IIGS)', ['shr', 'pnt', 'apf'], says('\x04MAIN', 4)), m('apple-paintworks', 'Paintworks picture (Apple IIGS)', ['pnt'], (h, n) => ext(n, ['pnt']) && h.length > 0x222 && [1, 3, 5, 7, 9, 11, 13, 15].every(i => h[i] < 16)), m('print-shop-gs', 'Print Shop GS graphic (Apple IIGS)', ['psgs'], (h, n) => h.length === 1716 && (ext(n, ['psgs']) || !/\.(txt|bin|dat|jpg|png)$/i.test(n) && h.subarray(0, 11).every(v => !v || v === 255))),

  atari('atari-gr8', 'Graphics 8 screen', ['gr8'], size(['gr8'], 7680, 7682)), atari('atari-gr7', 'Graphics 7 screen', ['gr7'], size(['gr7'], 3844)), atari('atari-gr9', 'Graphics 9 screen', ['gr9', 'pi9'], (h, n) => h.length >= 7680 && h.length <= 7936 && ext(n, ['gr9', 'pi9'])), atari('atari-gr10', 'Graphics 10 screen', ['g10'], size(['g10'], 7689)), atari('atari-gr11', 'Graphics 11 screen', ['g11'], size(['g11'], 7680)),
  atari('atari-mic', 'Micro-Painter picture', ['mic'], size(['mic'], 7680, 7684, 9604)), atari('atari-koala', 'Micro Illustrator picture', ['pic'], undefined, [{ is: 'FF 80 C9 C7' }]), atari('atari-graphics', 'Atari Graphics Studio picture', ['agp'], (h, n) => ext(n, ['agp']) && h.length === 7690 && [8, 9, 10, 11, 15].includes(h[0])),
  atari('atari-apac', '256-color APAC picture', ['apc'], size(['apc'], 7680, 7720)), atari('atari-256', '256-color picture', ['256', 'ap2'], size(['256', 'ap2'], 7680)), atari('atari-hip', 'Hard Interlace Picture', ['hip'], size(['hip'], 16000, 16009, 16012)), atari('atari-rip', 'Rocky Interlace Picture', ['rip'], says('RIP1.', 0)), atari('atari-tip', 'Taquart Interlace Picture', ['tip'], says('TIP\x01', 0)), atari('atari-cin', "Champions' Interlace picture", ['cin', 'cci'], either(size(['cin'], 15360, 16004, 16384), says('CIN 1.', 0))),
  atari('atari-inp', 'Interlaced picture', ['inp'], size(['inp'], 16004, 16052)), atari('atari-int95', 'INT95a picture', ['int'], says('INT95a', 0)), atari('atari-mcp', 'McPainter picture', ['mcp'], size(['mcp'], 16008)), atari('atari-mcpp', 'Paradox picture', ['mcpp'], size(['mcpp'], 8008)), atari('atari-hpm', 'Hi-res and players picture', ['hpm'], size(['hpm'], 19203)), atari('atari-xlpaint', 'XL-Paint picture', ['xlp'], (h, n) => says('XLPB', 0)(h, n) || ext(n, ['xlp']) && h.length > 40), atari('atari-funwithart', 'Fun with Art picture', ['fwa'], (h, n) => ext(n, ['fwa']) && h[0] === 254 && h[1] === 254),
  atari('atari-technicolor', 'Technicolor Dream picture', ['lum', 'col'], size(['lum', 'col'], 4766)), atari('atari-rap', 'Rapid Paint picture', ['rap'], size(['rap'], 7681)), atari('atari-kss', 'KSS-Paint picture', ['kss'], size(['kss'], 6404)), atari('ghg', 'Gephard Hires picture', ['ghg'], (h, n) => ext(n, ['ghg']) && h[2] > 0 && h.length === 3 + ((h[0] | h[1] << 8) + 7 >> 3) * h[2]),
  atari('atari-vzi', 'Interlaced gray picture', ['vzi'], size(['vzi'], 16000)),
  m('oric-hires', 'Hi-res screen (Oric)', ['hrs', 'tap'], (h, n) => { let p = 0; while (h[p] === 0x16) p++; return p > 1 && ext(n, ['hrs', 'tap']) && h[p] === 0x24 && h[p + 7] === 0xa0 && h[p + 8] === 0 && h.length > 7990 && h.length < 8200; }),
  m('maki-mag', 'MAG picture (NEC PC-98)', ['mag', 'max'], says('MAKI02', 0)), m('pi', 'Pi picture (NEC PC-98)', ['pi'], says('Pi', 0, ['pi'])), m('pic-x68000', 'PIC picture (Sharp X68000)', ['pic'], (h, n) => says('PIC', 0)(h, n) && h.indexOf(26) > 0 && h.indexOf(26) < 4096),
] satisfies Meta[];
