import type { Meta } from '../../core/types.ts';
type H = Uint8Array;
const at = (h: H, i: number, s: string) => { for (let k = 0; k < s.length; k++) if (h[i + k] !== s.charCodeAt(k)) return false; return true; };
const has = (h: H, s: string, end = h.length) => { const a = s.charCodeAt(0); for (let i = h.indexOf(a); i >= 0 && i < end; i = h.indexOf(a, i + 1)) if (at(h, i, s)) return true; return false; };
const wpc = (h: H, major: (v: number) => boolean, type = 10) => h[0] === 0xff && at(h, 1, 'WPC') && h[9] === type && major(h[10]);
const zip = (h: H) => h[0] === 0x50 && h[1] === 0x4b, gz = (h: H) => h[0] === 0x1f && h[1] === 0x8b, xml = (h: H) => { let i = h[0] === 0xef ? 3 : 0; while (h[i] < 33) i++; return h[i] === 0x3c; };
/** WordPerfect 4 has no header: page and line marks (0C, 0D, 0A), paired codes from C0 up, and text with no zeros around it. */
const utf = (h: H) => { try { new TextDecoder('utf-8', { fatal: true }).decode(h, { stream: true }); return true; } catch { return false; } };
const four = (h: H) => { let pair = 0, odd = 0, look = 0, text = 0; const n = Math.min(h.length, 16384); for (let i = 0; i < n; i++) { const c = h[i]; if (c >= 32 && c < 127 || c === 10 || c === 13) text++; else if (c >= 0xc0 && c < 0xff) { let j = i + 1; while (j < i + 260 && j < h.length && h[j] !== c) j++; if (h[j] === c) { pair++; i = j; } else odd++; } else if (c >= 0x92 && c <= 0x9d) look++; else if (c < 8) odd++; } return text > 40 && pair + look > 2 && odd * 12 < pair + look + text / 20 && text > (pair + look) * 2; };
/** WordStar sets the top bit on the last letter of each word and on line ends it made itself. */
const star = (h: H) => { if (h[0] === 0x1d && h[1] === 0x7d && h[2] === 0) return true; let soft = 0, end = 0, high = 0, bad = 0, dot = 0; const n = Math.min(h.length, 16384); for (let i = 0; i < n; i++) { const c = h[i]; if (c === 0x1a) break; if (c === 0x8d && h[i + 1] === 10) soft++; else if (c === 10) { end++; if (h[i + 1] === 46 && (h[i + 2] | 32) > 96 && (h[i + 3] | 32) > 96) dot++; } else if ((c & 127) > 32 && c > 128) high++; else if (!c) bad++; } return !bad && (soft > 2 && soft * 6 > end || h[0] === 46 && dot > 1 && soft > 0) && (high > soft || soft > 4); };
const sprint = (h: H) => { let n = 0; for (let i = 0; i + 8 < h.length && i < 20000; i++) if (h[i] === 0x0f && /^[A-Z]{3}/.test(String.fromCharCode(h[i + 1], h[i + 2], h[i + 3])) || h[i] === 11 && h[i + 1] === 32) n++; return n > 1 && !has(h, '\0\0\0\0\0\0\0\0', 512); };
export default [
  { id: 'wordperfect', name: 'WordPerfect document', ext: ['wpd', 'wp6', 'wpt', 'wp'], group: 'document', sniff: h => wpc(h, v => v > 1) },
  { id: 'wordperfect-5', name: 'WordPerfect 5 document', ext: ['wp5', 'wp', 'wp51', 'wp50'], group: 'document', sniff: h => wpc(h, v => v < 2) },
  { id: 'wordperfect-4', name: 'WordPerfect 4 document', ext: ['wp4', 'wp42'], group: 'document', sniff: (h, n) => /\.wp[45]?$|\.wp42$/i.test(n) && h[0] !== 0xff && four(h) || (h[0] > 0xbf && h[0] !== 0xff || h[0] === 0x9d) && !utf(h) && four(h) },
  { id: 'wordperfect-mac', name: 'WordPerfect for Mac document', ext: ['wpm'], group: 'document', sniff: h => wpc(h, () => true, 0x2c) },
  { id: 'wordstar', name: 'WordStar document', ext: ['ws', 'wsd', 'ws3', 'ws4', 'ws5', 'ws6', 'ws7'], group: 'document', sniff: star },
  { id: 'wordstar-2000', name: 'WordStar 2000 document', ext: ['ws2'], group: 'document', magic: [{ is: '7F 20 57 53 32 30 30 30' }] },
  { id: 'multimate', name: 'MultiMate document', ext: ['dox', 'mm'], group: 'document', sniff: h => { for (let i = 1024; i + 5 < h.length && i < 8192; i += 1024) if (h[i + 2] === 0xff && h[i + 4] === 0xb3) return true; return false; } },
  { id: 'displaywrite', name: 'DisplayWrite document', ext: ['rft', 'dca'], group: 'document', magic: [{ is: '00 05 E1 03 00' }] },
  { id: 'ami-pro', name: 'Ami Pro document', ext: ['sam', 'smm'], group: 'document', magic: [{ is: "'[ver]" }] },
  { id: 'samna-word', name: 'Samna Word document', ext: ['sam', 'smn'], group: 'document', magic: [{ is: '1A 53 00 00 03 00' }] },
  { id: 'word-pro', name: 'Word Pro document', ext: ['lwp', 'mwp'], group: 'document', magic: [{ is: "'WordPro" }, { at: 16, is: "'LWP7" }] },
  { id: 'lotus-manuscript', name: 'Lotus Manuscript document', ext: ['mr'], group: 'document', magic: [{ is: "'*R2" }, { is: "'MR1001" }] },
  { id: 'pfs-write', name: 'PFS Write document', ext: ['pfs', 'pf'], group: 'document', magic: [{ is: '42 00 06 00 06 00' }], sniff: h => h[0] === 0x42 && !h[1] && !h[3] && !h[5] && h[2] < 60 && h[4] < 60 && h[12] > 30 && h[12] < 100 && !h[13] && h[14] === 1 && !h[15] && h[16] < 80 && !h[17] },
  { id: 'first-choice', name: 'First Choice document', ext: ['fc'], group: 'document', magic: [{ at: 9, is: "'GERBILD" }], sniff: h => at(h, 9, 'GERBILD') },
  { id: 'q-and-a-write', name: 'Q&A Write document', ext: ['qw', 'qa'], group: 'document', magic: [{ is: "'TBWP" }], sniff: h => at(h, 0, 'TBWP') },
  { id: 'sprint', name: 'Sprint document', ext: ['spr'], group: 'document', sniff: (h, n) => /\.spr$/i.test(n) && sprint(h) },
  { id: 'volkswriter', name: 'Volkswriter document', ext: ['vw'], group: 'document', sniff: h => h[0] === 46 && h[1] === 46 && has(h, '..LAYOUT', 400) },
  { id: 'ceowrite', name: 'CEOwrite document', ext: ['cw'], group: 'document', sniff: h => has(h, '.body-size', 4000) },
  { id: 'wps-plus', name: 'WPS-PLUS document', ext: ['dx'], group: 'document', sniff: h => h[0] === 0x74 && h[1] === 0 && has(h, '"_ _ _ _"', 64) },
  { id: 'wang-iwp', name: 'Wang IWP document', ext: ['iwp'], group: 'document', sniff: h => { if (h[0] || h.length < 768 || h[256] !== 0x0b) return false; for (let i = 0; i < 256; i++) if (h[i]) return false; for (let i = 256; i < h.length; i += 256) if (h[i] === 0x86 && h[i + 1] > 47 && h[i + 1] < 58) return true; return false; } },
  { id: 'wordmarc', name: 'WordMARC document', ext: ['wm'], group: 'document', magic: [{ is: '01 BD 1B 00 11 01' }] },
  { id: 'pc-type', name: 'PC-Type document', ext: ['pct'], group: 'document', sniff: h => has(h, '\xe0PC-Type+\xe0', 2048) },
  { id: 'st-writer', name: 'ST Writer document', ext: ['stw'], group: 'document', magic: [{ is: "'Do Run Run STWRITER" }], sniff: h => at(h, 0, 'Do Run Run STWRITER') },
  { id: 'deskmate', name: 'DeskMate document', ext: ['dmt'], group: 'document', magic: [{ is: '0D 44 4F 43 00' }] },
  { id: 'quill', name: 'Quill document', ext: ['qdf'], group: 'document', magic: [{ is: '00 14 76 72 6D 31 71 64 66 30' }, { is: '14 00 76 72 6D 31 71 64 66 30' }] },
  { id: 'appleworks-2', name: 'AppleWorks document', ext: ['awp'], group: 'document', sniff: h => h[4] === 0x4f && h[5] === 61 && h.subarray(5, 30).every(c => c === 61 || c === 124 || c === 60 || c === 62 || c === 94 || c === 46) },
  { id: 'macwrite', name: 'MacWrite document', ext: ['mcwrite', 'mwrite'], group: 'document', sniff: h => { const n = (i: number) => h[i] << 8 | h[i + 1], o = h[1] === 3 ? 4 : 2; return !h[0] && (h[1] === 3 || h[1] === 6) && n(o) > 0 && n(o) < 8000 && n(o + 2) < 200 && n(o + 4) < 200 && !h[o + 6] && !h[o + 8] && h.length > 300; } },
  { id: 'clarisworks', name: 'ClarisWorks document', ext: ['cwk', 'cws'], group: 'document', magic: [{ at: 4, is: "'BOBO" }], sniff: h => at(h, 4, 'BOBO') && h[0] > 0 && h[0] < 7 },
  { id: 'abiword', name: 'AbiWord document', ext: ['abw', 'zabw', 'awt'], group: 'document', sniff: (h, n) => xml(h) && (has(h, '<abiword', 4000) || has(h, '<awml', 4000)) || gz(h) && /\.(zabw|abw|awt)$/i.test(n) },
  { id: 'kword', name: 'KWord document', ext: ['kwd', 'kwt'], group: 'document', sniff: (h, n) => (zip(h) || gz(h)) && (/\.kw[dt]$/i.test(n) || has(h, 'application/x-kword', 200)) || xml(h) && has(h, '<DOC', 1000) && has(h, 'kword', 2000) },
  { id: 'uof', name: 'Uniform Office document', ext: ['uot', 'uof', 'uos', 'uop'], group: 'document', sniff: h => xml(h) && (has(h, '<uof:UOF', 4000) || has(h, 'schemas.uof.org', 4000)) || zip(h) && has(h, 'uof.xml') },
  { id: 'hwp', name: 'Hangul document', ext: ['hwp', 'hwt'], group: 'document', sniff: h => h[0] === 0xd0 && h[1] === 0xcf && (has(h, 'H\0W\0P\0 \0D\0o\0c') || has(h, 'HWP Document File') || has(h, 'H\0w\0p\0S\0u\0m\0m\0a')) },
  { id: 'hwp-3', name: 'Hangul 3 document', ext: ['hwp'], group: 'document', magic: [{ is: "'HWP Document File V" }] },
  { id: 'hwpx', name: 'Hangul open document', ext: ['hwpx'], group: 'document', sniff: h => zip(h) && (has(h, 'application/hwp+zip', 200) || has(h, 'Contents/section0.xml')) },
  { id: 'text602', name: 'Text602 document', ext: ['602'], group: 'document', magic: [{ is: "'@CT " }, { is: "'@LM " }] },
] satisfies Meta[];
