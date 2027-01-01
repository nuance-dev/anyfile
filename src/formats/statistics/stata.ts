import { Reader, ascii, esc } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened } from '../../core/types.ts';
import { DAY_MS, decoder, framed, guess, room, stamp, type Var } from './frame.ts';

const E60 = Date.UTC(1960, 0, 1);
/** Stata counts in the unit the format names: days, weeks, months, or thousandths of a second from 1960. */
function shown(f: string): ((v: number) => Cell) | null {
  const m = /^%-?t?([dcCwmqhy])(.*)$/.exec(f); if (!m || !(f.includes('t') || m[1] === 'd')) return null; const [, k, rest] = m, year = (v: number, n: number) => 1960 + Math.floor(v / n), part = (v: number, n: number) => ((v % n) + n) % n;
  if (k === 'y') return v => v; if (k === 'w') return v => `${year(v, 52)}w${part(v, 52) + 1}`; if (k === 'q') return v => `${year(v, 4)}q${part(v, 4) + 1}`; if (k === 'h') return v => `${year(v, 2)}h${part(v, 2) + 1}`; if (k === 'm' && !rest) return v => `${year(v, 12)}m${part(v, 12) + 1}`;
  let pat = ''; for (const t of rest.match(/CC|YY|NN|nn|DD|dd|HH|hh|MM|SS|\.s+|Month|Mon|am|AM|![\s\S]|[\s\S]/g) ?? []) pat += ({ CC: '\u0001', YY: '\u0002', NN: 'MM', nn: 'M', DD: 'dd', dd: 'd', HH: 'HH', hh: 'hh', MM: 'mm', SS: 'ss', '.s': '.SSS', '.ss': '.SSS', '.sss': '.SSS', Mon: 'MMM', Month: 'MMMM', am: 'aa', AM: 'aa', _: ' ', C: '\u0001', Y: '\u0002', y: '\u0002', N: 'MM', n: 'M', D: 'dd', d: 'd', m: 'MMM', M: 'MMMM' } as Record<string, string>)[t] ?? (/[A-Za-z]/.test(t) && t[0] !== '!' ? '\u0003' : t.replace('!', ''));
  pat = pat.replace('\u0001\u0002', 'yyyy').replace('\u0002', 'yy'); if (/[\u0001-\u0003]/.test(pat)) pat = '';
  if (k === 'm') { const p = pat || 'yyyy-MM'; return v => stamp(Date.UTC(year(v, 12), part(v, 12), 1), p) ?? v; }
  const day = k === 'd', p = pat || (day ? 'ddMMMyyyy' : 'ddMMMyyyy HH:mm:ss'); return v => { const s = stamp(E60 + (day ? Math.floor(v) * DAY_MS : v), p); return s === null ? v : pat ? s : s.toLowerCase(); };
}

export function dta(b: Bytes): Opened {
  const modern = b[0] === 0x3c, mark = (t: string, from = 0) => { const n = t.length; for (let i = from, e = Math.min(b.length - n, from + 4096); i <= e; i++) { let k = 0; while (k < n && b[i + k] === t.charCodeAt(k)) k++; if (k === n) return i + n; } throw new Error('This Stata file is damaged.'); };
  const v = modern ? +ascii(b, mark('<release>'), 3) : b[0], le = modern ? ascii(b, mark('<byteorder>'), 3) === 'LSF' : b[1] === 2 || !b[1] && b[5] < 8, r = new Reader(b, le); if (!(v >= 102 && v <= 121)) throw new Error('not Stata');
  const nameLen = v >= 118 ? 129 : v >= 110 ? 33 : 9, fmtLen = v >= 118 ? 57 : v >= 114 ? 49 : v >= 105 ? 12 : 7, labLen = v >= 118 ? 321 : v >= 108 ? 81 : 32; let k = 0, n = 0, title: Bytes, when = '';
  const z = (len: number) => { const x = r.bytes(len), e = x.indexOf(0); return e < 0 ? x : x.subarray(0, e); }, at: number[] = [];
  if (modern) {
    r.seek(mark('<K>')); k = v === 119 || v === 121 ? r.u32() : r.u16(); r.seek(mark('<N>')); n = v >= 118 ? r.u64() : r.u32(); r.seek(mark('<label>')); title = r.bytes(v >= 118 ? r.u16() : r.u8()); r.seek(mark('<timestamp>', r.pos)); when = r.str(r.u8());
    r.seek(mark('<map>', r.pos)); for (let i = 0; i < 14; i++) at.push(r.u64());
  } else { r.seek(4); k = r.u16(); n = v >= 103 ? r.u32() : r.u16(); title = z(v >= 108 ? 81 : 32); if (v >= 105) when = ascii(z(18)); }
  if (!k && !n) throw new Error('This Stata file is empty.'); if (k > b.length || n > b.length) throw new Error('This Stata file is damaged.');
  if (modern) r.seek(at[2] + 16); const types: { t: string; w: number }[] = [];
  for (let i = 0; i < k; i++) { const c = modern ? r.u16() : r.u8(); types.push(modern ? c === 32768 ? { t: 'L', w: 8 } : c <= 2045 ? { t: 's', w: c } : ({ 65526: { t: 'd', w: 8 }, 65527: { t: 'f', w: 4 }, 65528: { t: 'l', w: 4 }, 65529: { t: 'i', w: 2 }, 65530: { t: 'b', w: 1 } } as Record<number, { t: string; w: number }>)[c] : v >= 111 ? c <= 244 ? { t: 's', w: c } : ({ 251: { t: 'b', w: 1 }, 252: { t: 'i', w: 2 }, 253: { t: 'l', w: 4 }, 254: { t: 'f', w: 4 }, 255: { t: 'd', w: 8 } } as Record<number, { t: string; w: number }>)[c] : c > 127 ? { t: 's', w: c - 127 } : ({ 98: { t: 'b', w: 1 }, 105: { t: 'i', w: 2 }, 108: { t: 'l', w: 4 }, 102: { t: 'f', w: 4 }, 100: { t: 'd', w: 8 } } as Record<number, { t: string; w: number }>)[c]); if (!types[i]) throw new Error('This Stata file is damaged.'); }
  if (modern) r.seek(at[3] + 10); const names = types.map(() => z(nameLen)); if (modern) r.seek(at[4] + 10); else r.skip(2 * (k + 1)); if (modern) r.seek(at[5] + 9); const fmts = types.map(() => ascii(z(fmtLen))); if (modern) r.seek(at[6] + 19); const sets = types.map(() => z(nameLen)); if (modern) r.skip(37); const labels = types.map(() => z(labLen));
  if (modern) r.seek(at[9] + 6); else if (v >= 105) for (;;) { const t = r.u8(), len = v >= 110 ? r.u32() : r.u16(); if (!t && !len) break; if (!t || len > r.left) throw new Error('This Stata file is damaged.'); r.skip(len); }

  const start = r.pos, wide = types.reduce((a, t) => a + t.w, 0), have = Math.min(n, Math.floor((b.length - start) / Math.max(1, wide))), read = room(have, k), text = decoder(v >= 118 ? 'utf-8' : guess([...names, ...labels, title, b.subarray(start, start + Math.min(have * wide, 4e6))]));
  const strl = new Map<string, Bytes>(); if (modern && types.some(t => t.t === 'L')) try { r.seek(at[10] + 7); while (r.left > 20 && ascii(b, r.pos, 3) === 'GSO') { r.skip(3); const a = r.u32(), o = v >= 118 ? r.u64() : r.u32(), t = r.u8(), len = r.u32(), x = r.bytes(len); strl.set(`${a}/${o}`, t === 130 ? x.subarray(0, Math.max(0, len - 1)) : x); } } catch { /* what was there is kept */ }
  const codes = new Map<string, Map<Cell, string>>();
  try {
    r.seek(modern ? at[11] + 14 : start + n * wide);
    while (r.left > 8) {
      if (modern) { if (ascii(b, r.pos, 5) !== '<lbl>') break; r.skip(5); }
      if (v < 106) { const len = r.u16(), nm = text(z(9)); r.skip(1); const m = new Map<Cell, string>(), q = Math.floor(len / 10), vals = Array.from({ length: q }, () => r.i16()); for (const x of vals) m.set(x, text(z(8))); codes.set(nm, m); continue; }
      const len = r.u32(), nm = text(z(nameLen)); r.skip(3); const p = r.pos, c = r.u32(), tl = r.u32(); if (c * 8 + 8 + tl > len + 8 || c * 8 > r.left) break; const off = Array.from({ length: c }, () => r.u32()), val = Array.from({ length: c }, () => r.i32()), T = r.pos, m = new Map<Cell, string>(); val.forEach((x, i) => { let e = T + off[i]; while (e < T + tl && b[e]) e++; m.set(x > 0x7fffffe4 ? x === 0x7fffffe5 ? '.' : `.${String.fromCharCode(96 + x - 0x7fffffe5)}` : x, text(b.subarray(T + off[i], e))); }); codes.set(nm, m); r.seek(p + len + (modern ? 6 : 0));
    }
  } catch { /* labels are cut off: show the codes */ }
  const d = r.v, now = v >= 113, miss = (x: number, top: number): Cell => x === top ? null : `.${String.fromCharCode(96 + x - top)}`; let o = start;
  const vars = types.map((t, i): Var => {
    const values: Cell[] = [], say = t.t === 's' || t.t === 'L' ? null : shown(fmts[i]), at0 = o; o += t.w; let q = at0;
    for (let j = 0; j < read; j++, q += wide) {
      let x: Cell = null;
      if (t.t === 's') { let e = q; while (e < q + t.w && b[e]) e++; x = e > q ? text(b.subarray(q, e)) : null; }
      else if (t.t === 'L') { const g = v === 117 ? `${d.getUint32(q, le)}/${d.getUint32(q + 4, le)}` : (() => { const s = v === 119 || v === 121 ? 3 : 2; let a = 0, c = 0; for (let y = 0; y < 8; y++) { const w = le ? b[q + (y < s ? s - 1 - y : 7 + s - y)] : b[q + y]; if (y < s) a = a * 256 + w; else c = c * 256 + w; } return `${a}/${c}`; })(), s = strl.get(g); x = s?.length ? text(s) : null; }
      else if (t.t === 'b') { const y = d.getInt8(q); x = now ? y > 100 ? miss(y, 101) : y : y === 127 ? null : y; } else if (t.t === 'i') { const y = d.getInt16(q, le); x = now ? y > 32740 ? miss(y, 32741) : y : y === 32767 ? null : y; } else if (t.t === 'l') { const y = d.getInt32(q, le); x = now ? y > 2147483620 ? miss(y, 2147483621) : y : y === 2147483647 ? null : y; }
      else if (t.t === 'f') { const y = d.getFloat32(q, le); x = y !== y ? null : y >= 2 ** 127 ? now ? miss((d.getUint32(q, le) - 0x7f000000) / 0x800, 0) : null : +y.toPrecision(7); } else { const y = d.getFloat64(q, le); x = y !== y ? null : y >= 2 ** 1023 || y >= 2 ** 333 && y === 2 ** 333 ? now ? miss((d.getUint32(q + (le ? 4 : 0), le) - 0x7fe00000) / 0x100, 0) : null : y; }
      values.push(say && typeof x === 'number' ? say(x) : x);
    }
    const set = text(sets[i]);
    return { name: text(names[i]), label: text(labels[i]), type: { b: 'byte', i: 'int', l: 'long', f: 'float', d: 'double', s: `str${t.w}`, L: 'strL' }[t.t], format: fmts[i], codes: codes.get(set), values };
  });
  return framed([{ name: 'Data', vars, n: have < n ? have : n, read }], { Title: text(title) || undefined, Saved: when.trim() || undefined, Note: have < n ? 'The end of this file is missing' : undefined });
}

/* Stata's own markup, as in its Results window and help pages. */
const TAGS: Record<string, string> = { bf: 'b', it: 'i', ul: 'u', sf: 'span', res: 'b', result: 'b', input: 'b', inp: 'b', cmd: 'b', hi: 'b', hilite: 'b', opt: 'b', err: 'em', error: 'em', txt: 'span', text: 'span', com: 'b' };
export function smcl(b: Bytes): Opened {
  const src = decoder(guess([b]))(b).replace(/\r\n?/g, '\n'), help = /\{(?:title|marker|synopt|viewer)/.test(src), out: string[] = []; let mode = 'txt', col = 0, line = '', close = 0;
  const put = (s: string) => { line += esc(s); col += [...s].length; }, tone = (m: string) => { if (close) { line += '</span>'; close = 0; } mode = m; if (m !== 'txt') { line += `<span class="${m}">`; close = 1; } }, flush = () => { if (close) line += '</span>'; out.push(line); line = close ? `<span class="${mode}">` : ''; col = 0; };
  const arg = (s: string) => { const i = s.indexOf(':'); return i < 0 ? [s, null] as const : [s.slice(0, i), s.slice(i + 1)] as const; };
  const run = (s: string, depth = 0): void => {
    for (let i = 0; i < s.length;) {
      const c = s[i]; if (c === '\n') { flush(); i++; continue; } if (c !== '{') { let e = i; while (e < s.length && s[e] !== '{' && s[e] !== '\n') e++; put(s.slice(i, e)); i = e; continue; }
      let e = i + 1, lv = 1; while (e < s.length && lv) { if (s[e] === '{') lv++; else if (s[e] === '}') lv--; e++; } if (lv) { put(s.slice(i)); return; } const body = s.slice(i + 1, e - 1); i = e;
      const [h, t] = arg(body), w = h.trim().split(/\s+/), k = w[0]; if (depth > 20) { put(t ?? ''); continue; }
      if (k === '*' || k === 'smcl' || k === 'marker' || k === 'viewerjumpto' || k === 'viewerdialog' || k === 'vieweralsosee' || k === 'findalias') { if (s[i] === '\n' && !line) i++; } else if (k === '.-' ) put('-'.repeat(78)); else if (k === 'hline') { const n = +w[1] || (t ? +t : 0) || Math.max(0, 78 - col); put('\u2500'.repeat(Math.min(n, 400))); } else if (k === 'c') put(({ '|': '\u2502', '-': '\u2500', '+': '\u253c', 'TT': '\u252c', 'BT': '\u2534', 'LT': '\u251c', 'RT': '\u2524', 'TLC': '\u250c', 'TRC': '\u2510', 'BLC': '\u2514', 'BRC': '\u2518', '-(': '{', ')-': '}', 'S|': '$', "'g": '`' } as Record<string, string>)[w[1]] ?? (/^(0x|\d)/.test(w[1] ?? '') ? String.fromCharCode(Number(w[1])) : ''));
      else if (k === 'char') put(String.fromCharCode(Number(w[1]) || 32)); else if (k === 'space') put(' '.repeat(Math.min(400, +w[1] || 1))); else if (k === 'col') put(' '.repeat(Math.max(0, Math.min(400, +w[1] - 1 - col)))); else if (/^(right|center|centre|ralign|lalign)$/.test(k) || /^(ralign|lalign|center) \d+$/.test(h)) { const n = +w[1] || 78, x = t ?? '', len = x.replace(/\{[^{}:]*:?|\}/g, '').length, pad = Math.max(0, n - (k === 'ralign' ? 0 : w[1] ? 0 : col) - len), l = k === 'lalign' ? 0 : k.startsWith('cent') ? pad >> 1 : pad; put(' '.repeat(l)); run(x, depth + 1); if (k !== 'right' && w[1]) put(' '.repeat(pad - l)); }
      else if (k === 'dup') { const n = Math.min(400, +w[1] || 0); for (let j = 0; j < n; j++) run(t ?? '', depth + 1); } else if (k === 'title') { line += '<h2>'; run(t ?? '', depth + 1); line += '</h2>'; } else if (k === 'break' ) flush(); else if (k in TAGS && t !== null) { const cls = /^(res|result|input|inp|err|error|cmd|hi|hilite|com)$/.test(k) ? ` class="${/^err/.test(k) ? 'err' : /^(inp|com)/.test(k) ? 'com' : 'res'}"` : ''; line += `<${TAGS[k]}${cls}>`; run(t, depth + 1); line += `</${TAGS[k]}>`; }
      else if (k in TAGS) tone(/^err/.test(k) ? 'err' : /^(com|inp|input|cmd)$/.test(k) ? 'com' : /^(res|result|hi)$/.test(k) ? 'res' : 'txt'); else if (k === 'reset') tone('txt'); else if (/^(p_end|p|pstd|psee|phang2?|pmore2?|pin2?|synoptset|synopthdr|synoptline|p2col.*|p2line|p_end)$/.test(k)) { if (k === 'synoptline' || k === 'p2line') put('\u2500'.repeat(78)); if (t) run(t, depth + 1); }
      else if (/^(cmdab|opth|synopt|help|helpb|browse|stata|view|search|net|ado|manhelp|manlink|bind|newvar|varname|varlist|depvar|indepvars|dtype|ifin|weight|it|dlgtab|vieweralsosee|update|matacmd|mansection)$/.test(k)) { if (k === 'dlgtab') { line += '<h3>'; run(t ?? '', depth + 1); line += '</h3>'; } else run((t ?? w.slice(1).join(' ').replace(/^"|"$/g, '') ) || (w.length > 1 ? w.slice(1).join(' ') : k === 'ifin' ? '[if] [in]' : k), depth + 1); } else if (t !== null) run(t, depth + 1);
    }
  };
  run(src); if (line) flush(); while (out.length && !out[0].replace(/<[^>]*>/g, '').trim()) out.shift();
  const html = `<pre>${out.join('\n')}</pre>`; return { view: { kind: 'doc', html, css: 'pre{font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre;overflow-x:auto;margin:0;background:none;padding:0}.com{font-weight:600}.res{font-weight:600}.err{color:#c0392b;font-style:normal}h2,h3{display:inline;font-size:1.15em;margin:0}' }, facts: { Kind: help ? 'Help page' : 'Log' }, also: [{ name: 'Source', view: { kind: 'text', text: src } }] };
}
