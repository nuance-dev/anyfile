// The rich text Outlook keeps beside a letter: packed, and often with the original HTML folded inside.
import { ascii, esc } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { decode, page, raw } from './text.ts';

const SEED = '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';
export function unpack(b: Bytes): string {
  if (b.length < 16) return ''; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), size = v.getUint32(4, true), kind = v.getUint32(8, true); if (kind === 0x414c454d) return ascii(b, 16, Math.min(size, b.length - 16)); if (kind !== 0x75465a4c) return ascii(b, 0, 5) === '{\\rtf' ? ascii(b) : ''; if (size > 2e8) throw new Error('damaged');
  const dic = new Uint8Array(4096); dic.set(raw(SEED)); let w = SEED.length, p = 16, n = 0; const out = new Uint8Array(Math.min(size, b.length * 20));
  scan: while (p < b.length && n < out.length) { const f = b[p++]; for (let i = 0; i < 8 && p < b.length; i++) { if (f >> i & 1) { const x = b[p] << 8 | b[p + 1]; p += 2; let o = x >> 4, l = (x & 15) + 2; if (o === (w & 4095)) break scan; while (l-- && n < out.length) { const c = dic[o++ & 4095]; out[n++] = c; dic[w++ & 4095] = c; } } else { const c = b[p++]; if (n < out.length) out[n++] = c; dic[w++ & 4095] = c; } } } return ascii(out, 0, n);
}

const SETS: Record<number, string> = { 128: 'shift_jis', 129: 'euc-kr', 134: 'gbk', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250', 0: 'windows-1252' };
const SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'listtable', 'listoverridetable', 'generator', 'themedata', 'xmlnstbl', 'fldinst', 'pntext', 'rsidtbl', 'mmathPr', 'datastore', 'latentstyles', 'colorschememapping']), SYM: Record<string, string> = { tab: '\t', emdash: '\u2014', endash: '\u2013', lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201c', rdblquote: '\u201d', bullet: '\u2022', emspace: '\u2003', enspace: '\u2002' };
interface S { skip: boolean; tag: boolean; off: boolean; f: number; uc: number; b: boolean; i: boolean; u: boolean; s: number; c: number; al: string; dest: string }

export function rtf(src: string): { html?: string; text?: string } {
  const folded = /\\fromhtml1\b/.test(src.slice(0, 2000)), simple = /\\fromtext\b/.test(src.slice(0, 2000)), fonts = new Map<number, string>(), colours: string[] = []; let cp = page(+(/\\ansicpg(\d+)/.exec(src)?.[1] ?? 1252)) || 'windows-1252', rgb = [0, 0, 0];
  const st: S[] = [{ skip: false, tag: false, off: false, f: 0, uc: 1, b: false, i: false, u: false, s: 0, c: 0, al: '', dest: '' }]; let s = st[0], out = '', hex: number[] = [], eat = 0, line = '', align = '', star = false, bullet = '';
  const put = (t: string) => { if (s.skip || s.off && !s.tag || !t) return; if (folded) { out += s.tag ? t : esc(t).replace(/&#39;/g, "'").replace(/\u00a0/g, '&nbsp;'); return; } if (simple) { out += t; return; } align = s.al; const css = [s.b && 'font-weight:bold', s.i && 'font-style:italic', s.u && 'text-decoration:underline', s.s && s.s !== 20 && s.s !== 24 && s.s !== 22 && `font-size:${Math.min(s.s / 2, 72)}pt`, s.c && colours[s.c] && colours[s.c] !== '#000000' && `color:${colours[s.c]}`].filter(Boolean).join(';'), e = esc(t).replace(/\t/g, '&emsp;'); line += css ? `<span style="${css}">${e}</span>` : e; };
  const flush = () => { if (hex.length) { const h = hex; hex = []; put(decode(Uint8Array.from(h), fonts.get(s.f) ?? cp)); } }, brk = (hard: boolean) => { if (s.skip || s.off && !s.tag) return; if (folded || simple) { out += '\n'; return; } if (!hard) { line += '<br>'; return; } out += `<p style="margin:0${align ? `;text-align:${align}` : ''}">${bullet}${line || '<br>'}</p>`; line = bullet = ''; };
  const re = /\\([a-z]+)(-?\d+)? ?|\\'([\da-f]{2})|\\([^a-z])|([{}])|([^\\{}]+)/gi; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m[3]) { if (eat) { eat--; continue; } hex.push(parseInt(m[3], 16)); continue; }
    if (m[6]) { let t = m[6].replace(/[\r\n]/g, ''); if (eat) { const k = Math.min(eat, t.length); t = t.slice(k); eat -= k; } if (!t) continue; if (s.dest === 'colortbl') { for (const c of t) if (c === ';') { colours.push('#' + rgb.map(x => x.toString(16).padStart(2, '0')).join('')); rgb = [0, 0, 0]; } continue; } if (hex.length && s.f >= 0 && /^(shift_jis|gbk|big5|euc-kr)$/.test(fonts.get(s.f) ?? cp)) { hex.push(t.charCodeAt(0)); t = t.slice(1); } flush(); put(/[\x80-\xff]/.test(t) ? decode(raw(t), cp) : t); continue; }
    flush(); if (m[5]) { eat = 0; star = false; if (m[5] === '{') { if (st.length > 2000) throw new Error('damaged'); st.push(s = { ...s }); } else if (st.length > 1) { st.pop(); s = st[st.length - 1]; } continue; }
    if (m[4]) { const c = m[4]; if (c === '*') star = true; else if (c === '~') put('\u00a0'); else if (c === '_') put('\u2011'); else if (c === '\\' || c === '{' || c === '}') put(c); else if (c === '\n' || c === '\r') brk(true); continue; }
    const w = m[1], n = m[2] === undefined ? undefined : +m[2], on = n !== 0;
    if (star || SKIP.has(w)) { if (w === 'htmltag') { s.tag = true; s.skip = false; } else if (w !== 'mhtmltag' || true) { s.skip = true; s.tag = false; s.dest = w; } star = false; continue; }
    switch (w) {
      case 'htmlrtf': s.off = on; break; case 'par': brk(true); break; case 'line': brk(false); break; case 'ansicpg': cp = page(n) || cp; break;
      case 'f': s.f = n ?? 0; break; case 'fcharset': if (s.dest === 'fonttbl' && n && SETS[n]) fonts.set(s.f, SETS[n]); break; case 'uc': s.uc = n ?? 1; break; case 'u': if (n === undefined) break; put(String.fromCharCode(n & 0xffff)); eat = s.uc; break;
      case 'red': rgb[0] = n! & 255; break; case 'green': rgb[1] = n! & 255; break; case 'blue': rgb[2] = n! & 255; break;
      case 'b': s.b = on; break; case 'i': s.i = on; break; case 'ul': s.u = on; break; case 'ulnone': s.u = false; break; case 'fs': s.s = n ?? 0; break; case 'cf': s.c = n ?? 0; break; case 'plain': Object.assign(s, { b: false, i: false, u: false, s: 0, c: 0 }); break;
      case 'pard': s.al = ''; break; case 'qc': s.al = 'center'; break; case 'qr': s.al = 'right'; break; case 'qj': case 'ql': s.al = ''; break; case 'bin': re.lastIndex += Math.max(0, Math.min(n ?? 0, src.length)); break; case 'pnlvlblt': bullet = '\u2022 '; break;
      default: if (SYM[w]) put(SYM[w]);
    }
  }
  flush(); if (!folded && !simple && line) brk(true); out = out.trim(); return folded ? { html: out } : simple ? { text: out } : /[^\s]/.test(out.replace(/<[^>]*>/g, '')) ? { html: out } : {};
}
