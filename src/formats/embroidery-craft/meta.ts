import type { Bytes, Meta } from '../../core/types.ts';

const has = (h: Bytes, s: string, max = 4096) => { const c0 = s.charCodeAt(0), e = Math.min(h.length, max) - s.length; next: for (let i = 0; i <= e; i++) { if (h[i] !== c0) continue; for (let j = 1; j < s.length; j++) if (h[i + j] !== s.charCodeAt(j)) continue next; return true; } return false; };
const end = (n: string, ...e: string[]) => { const x = n.toLowerCase(); return e.some(v => x.endsWith('.' + v)); };
const s = (id: string, name: string, ext: string[], magic?: string[], sniff?: Meta['sniff']): Meta => ({ id, name, ext, group: 'design', ...magic && { magic: magic.map(is => ({ is })) }, ...sniff && { sniff } });
/** Tajima punched tape without its header: after a blank leader the third byte of every stitch ends in two set bits. */
const tape = (h: Bytes) => { let i = 0; while (i < 60 && !h[i] && !h[i + 1] && !h[i + 2]) i += 3; if (h.length < i + 12) return false; for (const e = Math.min(h.length - 3, i + 300); i < e; i += 3) if ((h[i + 2] & 3) !== 3) return false; return true; };
const blank = (h: Bytes, n: number) => { for (let i = 0; i < n; i++) if (h[i]) return false; return h.length > n; };

export default [
  s('dst', 'Tajima embroidery', ['dst'], ["'LA:"]),
  s('dsb', 'Barudan embroidery', ['dsb'], ["'LA:"]),
  s('dsz', 'ZSK embroidery', ['dsz'], ["'LA:"]),
  s('tajima-tap', 'Happy embroidery', ['tap'], undefined, (h, n) => end(n, 'tap') && tape(h)),
  s('barudan-u01', 'Barudan FDR embroidery', ['u01']),
  s('exp', 'Melco embroidery', ['exp']),
  s('stx', 'Data Stitch embroidery', ['stx'], ["'STX1."]),
  s('pes', 'Brother embroidery', ['pes'], ["'#PES0"]),
  s('pec', 'Brother embroidery card', ['pec'], ["'#PEC0"]),
  s('jef', 'Janome embroidery', ['jef', 'jef+', 'jpx'], undefined, h => (h[4] === 0x14 || h[4] === 0x0a) && h[8] === 0x32 && h[9] === 0x30 && h[21] >= 0x30 && h[21] <= 0x39 && h[22] === 0),
  s('sew', 'Janome embroidery (SEW)', ['sew']),
  s('janome-clf', 'Janome Digitizer design', ['clf'], ["'Janome CLF"]),
  s('hus', 'Husqvarna Viking embroidery', ['hus'], ['5D FC C8 00']),
  s('vip', 'Pfaff embroidery (VIP)', ['vip'], ['5D FC 90 01']),
  s('vp3', 'Pfaff embroidery', ['vp3'], ["'%vsm%"]),
  s('shv', 'Husqvarna Designer 1 embroidery', ['shv'], ["'This is an SHV format"]),
  s('pcs', 'Pfaff embroidery (PCS)', ['pcs', 'pcd', 'pcq'], undefined, (h, n) => end(n, 'pcs', 'pcd', 'pcq') && h[0] === 0x32 && h[1] < 16 && h[2] <= 16 && !h[3]),
  s('pcm', 'Pfaff embroidery (PCM)', ['pcm']),
  s('xxx', 'Singer embroidery', ['xxx']),
  s('ksm', 'Pfaff professional embroidery', ['ksm']),
  s('toyota-100', 'Toyota embroidery', ['10o']),
  s('toyota-101', 'Toyota embroidery (AD850)', ['101']),
  s('inb', 'Inbro embroidery', ['inb']),
  s('sunstar', 'Sunstar embroidery', ['sst'], undefined, (h, n) => end(n, 'sst') && blank(h, 0x90)),
  s('bro', 'Bits and Volts embroidery', ['bro'], undefined, (h, n) => end(n, 'bro') && h[0] === 0x55 && !h[2]),
  s('elna', 'Elna embroidery', ['emd'], ["'JEMD"]),
  s('tbf', 'Tajima embroidery with thread colours', ['tbf'], undefined, (h, n) => end(n, 'tbf') && has(h, '.0', 8)),
  s('zsk', 'ZSK embroidery (Z)', ['z01', 'z00'], ['F0 01 ?? 00']),
  s('qli', 'Quilting path', ['qli'], ["'#CAD2DMC"]),
  s('wilcom-emb', 'Wilcom embroidery design', ['emb'], undefined, (h, n) => end(n, 'emb') && h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11),
  s('oxs', 'Cross stitch chart', ['oxs'], undefined, h => has(h, '<chart') && (has(h, 'oxsversion', 8192) || has(h, '<palette_item', 16384) || has(h, '<format', 8192))),
  s('wif', 'Weaving draft', ['wif'], undefined, h => has(h, '[WIF]') || has(h, '[wif]')),
  s('fiberworks', 'Fiberworks weaving draft', ['dtx'], ["'@@StartDTX"], h => h[0] === 0x40 && has(h, '@@StartDTX', 64)),
  s('weavepoint', 'WeavePoint weaving draft', ['wpo']),
  s('tempoweave', 'TempoWeave weaving draft', ['twa'], undefined, (h, n) => end(n, 'twa') && h[0] === 0x50 && h[1] === 0x4b),
  s('knitout', 'Knitting machine program', ['k', 'knitout'], ["';!knitout-"]),
  s('theta-rho', 'Sand table track', ['thr']),
  s('lightburn', 'LightBurn laser project', ['lbrn2', 'lbrn'], undefined, h => has(h, '<LightBurnProject')),
  s('ruida', 'Laser cutter job', ['rd']),
  s('scanncut', 'ScanNCut design', ['fcm', 'vcm'], ["'#FCM", "'#VCM"]),
] satisfies Meta[];
