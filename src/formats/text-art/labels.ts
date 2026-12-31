import { inflate } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { CP437 } from './glyphs.ts';
import { bars, code128, mono, sans, Sheet, tiles, words, type Bars } from './sheet.ts';

const latin = (b: Bytes) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const raw = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
const say = (s: string, dos = false) => { if (!/[\x80-\xff]/.test(s)) return s; try { return new TextDecoder('utf-8', { fatal: true }).decode(raw(s)); } catch { return dos ? [...s].map(c => c > '\x7f' ? CP437[c.charCodeAt(0)] : c).join('') : new TextDecoder('windows-1252').decode(raw(s)); } };
const int = (s: string | undefined, d = 0) => { const n = parseFloat(s ?? ''); return Number.isFinite(n) ? Math.max(-32000, Math.min(32000, n)) : d; };
const TURN: Record<string, number> = { N: 0, R: 1, I: 2, B: 3 };
const LIMIT = 200;

/** A label is as large as it says, or as what is on it, and is shown the way its words read. */
function finish(s: Sheet, w: number, h: number): Page {
  const pad = Math.max(16, Math.min(40, Number.isFinite(s.l) ? s.l : 24)), W = w && s.r <= w * 1.02 ? w : s.r > 600 && s.r <= 812 ? 812 : s.r + pad, H = h && s.b <= h * 1.02 && s.b > h * .3 ? h : s.b > 1000 && s.b <= 1218 ? 1218 : s.b + pad; return s.page(W, H, .5, '', s.down > s.up);
}
const done = (pages: Page[], what: string, more: Opened['facts'] = {}): Opened => { if (!pages.length) throw new Error('There is no label in this file'); pages.forEach((p, i) => p.name = `${what} ${i + 1}`); return { view: { kind: 'pages', pages }, facts: { [pages.length > 1 ? what + 's' : 'Size']: pages.length > 1 ? pages.length : `${Math.round(pages[0].w * 2 / 8)} x ${Math.round(pages[0].h * 2 / 8)} mm`, ...more } }; };

/* Zebra */
const CELLS: Record<string, [number, number, number]> = { A: [9, 5, 1], B: [11, 7, 2], C: [18, 10, 2], D: [18, 10, 2], E: [28, 15, 5], F: [26, 13, 3], G: [60, 40, 8], H: [21, 13, 6], P: [20, 18, 0], Q: [28, 24, 0], R: [35, 31, 0], S: [40, 35, 0], T: [48, 42, 0], U: [59, 53, 0], V: [80, 71, 0] };
interface Type { f: string; h: number; w: number }
const face = (t: Type) => {
  const c = /[A-H]/.test(t.f) ? CELLS[t.f] : null; if (c) { const m = Math.max(1, Math.round((t.h || c[0]) / c[0])), n = Math.max(1, t.w ? Math.round(t.w / c[1]) : t.h ? m : 1), h = c[0] * m, step = (c[1] + c[2]) * n; return { h, base: h * .78, wide: (s: string) => [...s].length * step, draw: (s: string, x: number, y: number) => words(/B/.test(t.f) ? s.toUpperCase() : s, x, y + h * .78, [...s].length * step - c[2] * n * .4, { size: h * 1.12, mono: true, bold: t.f !== 'A' }) }; }
  const d = CELLS[t.f], h = t.h || t.w || d?.[0] || 15, w = t.w || h; return { h, base: h * .77, wide: (s: string) => sans(s) * w * .8, draw: (s: string, x: number, y: number) => words(s, x, y + h * .77, sans(s) * w * .8, { size: h, bold: true }) };
};
const hex = (s: string) => { const o = new Uint8Array(s.length >> 1); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16); return o; };
async function graphic(d: string, stride: number, total: number): Promise<Uint8Array> {
  const z = /^\s*:(B64|Z64):([A-Za-z0-9+/=\s]*)/.exec(d); if (z) { const t = raw(atob(z[2].replace(/\s/g, ''))); return z[1] === 'Z64' ? inflate(t, 'deflate', 1 << 26) : t; }
  if (!(stride > 0) || total > 2e7) throw new Error('picture too large'); let line = '', n = 0, last = '0'.repeat(stride * 2); const rows: string[] = [], full = stride * 2, max = Math.min(40000, Math.ceil(total / stride) || 40000), push = () => { rows.push(last = line); line = ''; };
  for (const c of d) { if (rows.length >= max) break; if (c >= 'G' && c <= 'Y') n += c.charCodeAt(0) - 70; else if (c >= 'g' && c <= 'z') n += (c.charCodeAt(0) - 102) * 20; else if (/[0-9A-Fa-f]/.test(c)) { line += c.repeat(Math.min(n || 1, 1e5)); n = 0; while (line.length >= full) { const rest = line.slice(full); line = line.slice(0, full); push(); line = rest; if (rows.length >= max) break; } } else if (c === ',' || c === '!') { line = line.padEnd(full, c === ',' ? '0' : 'F'); push(); n = 0; } else if (c === ':') { line = last; push(); } }
  if (line && rows.length < max) { line = line.padEnd(full, '0'); push(); } return hex(rows.join(''));
}
/** Code 128 as typed on a label: the alphabet stays put, and > switches it. */
function typed(s: string): { codes: number[]; plain: string } | null {
  let set = 'B', plain = '', i = 0; const codes: number[] = []; const m = /^>([9:;])/.exec(s); if (m) { set = m[1] === '9' ? 'A' : m[1] === ';' ? 'C' : 'B'; i = 2; } codes.push({ A: 103, B: 104, C: 105 }[set]!);
  for (; i < s.length; i++) { let c = s[i]; if (c === '>' && i + 1 < s.length) { const k = s[++i]; if (k === '5') { if (set !== 'C') codes.push(99); set = 'C'; continue; } if (k === '6') { if (set !== 'B') codes.push(100); set = 'B'; continue; } if (k === '7') { if (set !== 'A') codes.push(101); set = 'A'; continue; } if (k === '8') { codes.push(102); continue; } if (k === '<') c = '^'; else if (k === '0') c = '>'; else if (k === '=') c = '~'; else continue; }
    if (set === 'C') { const p = s.substr(i, 2); if (!/^\d\d$/.test(p)) { if (/\d/.test(c)) { codes.push(100, c.charCodeAt(0) - 32); set = 'B'; plain += c; } continue; } codes.push(+p); plain += p; i++; } else { const k = c.charCodeAt(0); if (k > 127) return null; codes.push(set === 'A' ? k < 32 ? k + 64 : k < 96 ? k - 32 : k - 32 : k - 32 < 0 ? 0 : k - 32); plain += c; } } return { codes, plain };
}
const smart = (s: string): { kind: string; text: string; more: object } => ({ kind: 'code128', text: s.replace(/\^/g, '^094').replace(/>8/g, '^FNC1').replace(/>[:;95670]/g, ''), more: { parsefnc: true, parse: true } });
interface Code { t: string; p: string[]; o: number }
function drawCode(k: Code, d: string, by: { w: number; r: number; h: number }): { c: Bars; text: boolean; above: boolean } | null {
  const p = k.p, on = (s: string | undefined, def: string) => (s || def).toUpperCase() === 'Y', u = by.w, flat = (kind: string, text: string, h: string | undefined, f: string | undefined, g: string | undefined, def = 'Y', more: object = {}, wide = by.r) => { const c = bars(kind, text, u, int(h, by.h) || by.h, wide, more); return { c, text: on(f, def), above: on(g, 'N') }; }, dig = d.replace(/\D/g, '');
  switch (k.t) {
    case 'C': { const mode = (p[4] || 'N').toUpperCase(); if (mode === 'N') { const t = typed(d); if (t) { const q = code128(t.codes), r = flat(q.kind, q.text, p[0], p[1], p[2], 'Y', q.more); r.c.plain = t.plain; return r; } } const q = mode === 'D' && d.includes('(') ? { kind: 'gs1-128', text: d.replace(/>8/g, ''), more: { dontlint: true } } : mode === 'U' ? { kind: 'code128', text: '^FNC1' + dig.padStart(19, '0').slice(0, 19) + check(dig.padStart(19, '0').slice(0, 19)), more: { parsefnc: true } } : mode === 'D' ? smart('>8' + d) : smart(d), r = flat(q.kind, q.text, p[0], p[1], p[2], 'Y', q.more); r.c.plain = d.replace(/>./g, ''); return r; }
    case '3': case 'L': { const r = flat('code39', d.toUpperCase(), k.t === 'L' ? p[0] : p[1], k.t === 'L' ? 'Y' : p[2], k.t === 'L' ? p[1] : p[3], 'Y', { includecheck: on(p[0], 'N') }); r.c.plain = `*${d}*`; return r; }
    case '2': return flat('interleaved2of5', dig.length & 1 ? '0' + dig : dig, p[0], p[1], p[2], 'Y', {});
    case 'I': case 'J': return flat('industrial2of5', dig, p[0], p[1], p[2]);
    case 'A': return flat('code93', d, p[0], p[1], p[2], 'Y', { includecheck: true });
    case '1': return flat('code11', d, p[1], p[2], p[3]);
    case 'K': return flat('rationalizedCodabar', (/^[A-D]/i.test(d) ? '' : p[4] || 'A') + d + (/[A-D]$/i.test(d) ? '' : p[5] || 'A'), p[1], p[2], p[3]);
    case 'M': return flat('msi', dig, p[1], p[2], p[3]); case 'P': return flat('plessey', d, p[1], p[2], p[3]);
    case 'E': { const s = dig.padStart(12, '0').slice(0, 12); return flat('ean13', s + check(s), p[0], p[1], p[2]); }
    case '8': { const s = dig.padStart(7, '0').slice(0, 7); return flat('ean8', s + check(s), p[0], p[1], p[2]); }
    case 'U': { const s = dig.padStart(11, '0').slice(0, 11); return flat('upca', s + check(s), p[0], p[1], p[2]); }
    case '9': return flat('upce', (dig.length > 7 ? dig.slice(0, 7) : dig.length === 6 ? '0' + dig : dig.padStart(7, '0')), p[0], p[1], p[2]);
    case 'S': return flat(dig.length > 2 ? 'ean5' : 'ean2', dig.padStart(dig.length > 2 ? 5 : 2, '0'), p[0], p[1], p[2]);
    case 'Z': case '5': { const t = int(p[3]), kind = k.t === '5' ? 'planet' : t === 3 ? 'onecode' : t === 1 ? 'planet' : 'postnet'; return { c: tiles(kind, dig, u * 1.6, int(p[0], by.h) || by.h), text: on(p[1], 'N'), above: false }; }
    case 'Q': { const m = /^([HQML])([AM]),?(?:[NAB]\d{0,4})?/i.exec(d); return { c: tiles('qrcode', bin(m ? d.slice(m[0].length) : d.replace(/^,+/, '')), int(p[1], 3) || 3, undefined, { eclevel: m?.[1].toUpperCase() ?? 'Q', binarytext: true }), text: false, above: false }; }
    case 'X': return { c: tiles('datamatrix', d.replace(/_1/g, '^FNC1').replace(/_d(\d{3})/g, (_, n) => String.fromCharCode(+n)), int(p[0]) || Math.max(1, by.h / 20), undefined, { parsefnc: true, ...int(p[2]) && int(p[3]) ? { version: `${int(p[3])}x${int(p[2])}` } : {}, dontlint: true }), text: false, above: false };
    case '7': return { c: tiles('pdf417', d, u, int(p[0]) || Math.max(u * 3, by.h / 10), { ...int(p[1]) ? { eclevel: int(p[1]) } : {}, ...int(p[2]) ? { columns: int(p[2]) } : {} }), text: false, above: false };
    case 'F': return { c: tiles('micropdf417', d, u, int(p[0]) || u * 2), text: false, above: false };
    case 'O': case '0': return { c: tiles('azteccode', d, int(p[0], 3) || 3, undefined, {}), text: false, above: false };
    case 'D': { const mode = int(p[0], 2), m = /^(\d{3})(\d{3})([0-9A-Z ]{4,9}?)(?=\[|$|\x1d)([^]*)$/.exec(d), rest = m?.[4] ?? ''; try { if (m && mode < 4) { const zip = m[3].trim(), q = `[)>\x1e01\x1d96${mode === 2 ? zip.padEnd(9, '0') : zip.slice(0, 6)}\x1d${m[2]}\x1d${m[1]}\x1d${rest.replace(/^\[\)>\x1e01\x1d\d\d/, '')}`; return { c: tiles('maxicode', q, 7, undefined, { mode }), text: false, above: false }; } } catch { /* drawn as plain data */ } return { c: tiles('maxicode', d.slice(0, 80), 7, undefined, { mode: 4 }), text: false, above: false }; }
    case 'R': return { c: tiles(['', 'databaromni', 'databartruncated', 'databarstacked', 'databarstackedomni', 'databarlimited', 'databarexpanded'][int(p[0], 1)] || 'databaromni', '(01)' + dig.padStart(13, '0').slice(0, 13) + check(dig.padStart(13, '0').slice(0, 13)), int(p[1], 2) || 2, 60), text: false, above: false };
  } return null;
}
const check = (s: string) => { let n = 0; for (let i = 0; i < s.length; i++) n += +s[s.length - 1 - i] * (i & 1 ? 1 : 3); return String((10 - n % 10) % 10); };
const bin = (s: string) => s;

function under(s: Sheet, x: number, y: number, turn: number, c: Bars, text: boolean, above: boolean, unit: number, foot: boolean, flip: boolean, right = false) {
  const th = text ? Math.max(12, unit * 9) : 0, gap = text ? unit * 2 : 0, H = c.h + th + gap, tw = Math.min(c.w, c.plain.length * th * .78), body = `<g transform="translate(0 ${above ? th + gap : 0})">${c.svg}</g>${text ? words(c.plain, (c.w - tw) / 2, above ? th * .85 : c.h + gap + th * .85, tw, { size: th * 1.15, mono: true }) : ''}`;
  if (foot) s.pin(x, y, turn, right ? c.w : 0, c.h + (above ? th + gap : 0), c.w, H, body, flip); else s.put(right ? x - (turn & 1 ? H : c.w) : x, y - (above ? th + gap : 0), c.w, H, turn, body, flip);
}

export async function zpl(b: Bytes): Promise<Opened> {
  const src = latin(b); if (!/\^XA/i.test(src) && !/~DG/i.test(src)) throw new Error('There is no label in this file');
  let hat = '^', tilde = '~', comma = ','; const pages: Page[] = [], pics = new Map<string, { w: number; h: number; url: string }>(), forms = new Map<string, string>(); const seen: string[] = [];
  const name = (s: string) => s.trim().toUpperCase().replace(/^[A-Z]:/, '').replace(/\.[A-Z]+$/, '');
  let s = new Sheet(), W = 0, L = 0, flipAll = false, home = [0, 0], by = { w: 2, r: 3, h: 10 }, base: Type = { f: 'A', h: 0, w: 0 }, way = 0, steps = 0, saving = '';
  const run = async (t: string, fields: Map<string, string>, depth: number): Promise<void> => {
    let x = 0, y = 0, foot = false, right = false, type: Type | null = null, turn = way, code: Code | null = null, data: string | null = null, block: number[] | null = null, just = 'L', hx = '', flip = false, slot = '', sign = 0, i = 0;
    const flush = async () => {
      if (slot && data === null) data = fields.get(slot) ?? null; if (data !== null && data !== '') {
        const [ox, oy] = [x + home[0], y + home[1]], inv = flip || flipAll; let d = hx ? data.replace(new RegExp(hx.replace(/[^\w]/g, '\\$&') + '([0-9A-Fa-f]{2})', 'g'), (_, h) => String.fromCharCode(parseInt(h, 16))) : data; d = say(d);
        if (sign) { const f = base.h || 30; s.pin(ox, oy, 0, 0, foot ? f * .8 : 0, f, f, words({ A: '®', B: '©', C: '™', D: 'UL', E: 'CSA' }[d[0]] ?? d[0], 0, sign * .8, sign * .8, { size: sign }), inv); }
        else if (code) { try { const k = drawCode(code, d, by); if (k) { if (k.text || code.t !== 'Q') seen.push(d); under(s, ox, oy + (code.t === 'Q' && !foot ? 10 : 0), code.o, k.c, k.text, k.above, by.w, foot, inv, right); } } catch { /* data the code cannot hold leaves a gap, as on the printer */ } }
        else {
          const f = face(type ?? base), o = turn; if (block) { const [w, max, gap, hang] = block, lines = wrap(d, w, f.wide, hang), many = lines.slice(0, Math.max(1, max)), step = f.h + gap, H = step * (many.length - 1) + f.h; let body = ''; many.forEach((q, n) => { const wide = f.wide(q.s), pad = n && hang ? hang : 0; body += just === 'J' && !q.end && q.s.includes(' ') ? spread(q.s, w - pad, f, pad, n * step) : f.draw(q.s, just === 'C' ? (w - wide) / 2 : just === 'R' ? w - wide : pad, n * step); }); if (foot) s.pin(ox, oy, o, 0, f.base + step * (Math.max(1, max) - 1), w, H, body, inv); else s.put(ox, oy, w, H, o, body, inv); }
          else { const one = d.replace(/[\r\n]+/g, ''), w = f.wide(one); if (foot) s.pin(ox, oy, o, right ? w : 0, f.base, w, f.h, f.draw(one, 0, 0), inv); else s.put(right ? ox - w : ox, oy, w, f.h, o, f.draw(one, 0, 0), inv); }
        }
      } data = null; code = null; block = null; hx = ''; flip = false; type = null; turn = way; slot = ''; sign = 0; foot = false; right = false; x = y = 0; };
    const shape = (w: number, h: number, body: string) => { s.pin(x + home[0], y + home[1], 0, 0, foot ? h : 0, w, h, body, flip || flipAll); };
    while (i < t.length) {
      if (++steps > 400000) throw new Error('This label never ends'); const c = t[i]; if (c !== hat && c !== tilde) { i++; continue; } let cmd = t.substr(i + 1, 2).toUpperCase(); let a = i + 3; if (cmd[0] === 'A' && c === hat) { cmd = 'A'; a = i + 2; }
      let e = a; if (cmd === 'GF' && c === hat) { const m = /^\s*[Bb]\s*,(\d+),\d+,\d+,/.exec(t.substr(a, 60)); if (m) e = a + m[0].length + +m[1]; } while (e < t.length && !(t[e] === hat || (t[e] === tilde && /[A-Z]/i.test(t[e + 1] ?? '')))) e++; const body = t.slice(a, e), p = body.replace(/[\r\n]+/g, '').split(comma).map(q => q.trim()); i = e;
      if (c === tilde) { if (cmd === 'DG' || cmd === 'DY') { const v = body.split(comma); if (cmd === 'DG') { const n = +v[1], w = +v[2]; if (n > 0 && w > 0) { const g = await graphic(v.slice(3).join(comma), w, n), h = Math.floor(Math.min(n, g.length) / w); if (h) pics.set(name(v[0]), { w: w * 8, h, url: await mono(w * 8, h, g, w) }); } } else if (/^G$/i.test(v[2] ?? '')) { const w = +v[4], g = await graphic(v.slice(5).join(comma), w, +v[3]), h = Math.floor(g.length / w); if (h > 0) pics.set(name(v[0]), { w: w * 8, h, url: await mono(w * 8, h, g, w) }); } } if (cmd === 'CC') { hat = body[0] ?? hat; } if (cmd === 'CT') { tilde = body[0] ?? tilde; i = Math.max(i, a + 1); } if (cmd === 'CD') comma = body[0] ?? comma; continue; }
      switch (cmd) {
        case 'XA': break;
        case 'XZ': await flush(); saving = ''; if (!depth) { if (s.out.length && pages.length < LIMIT) pages.push(finish(s, W, L)); s = new Sheet(); flipAll = false; } break;
        case 'CC': hat = t[a] ?? hat; i = a + 1; break; case 'CT': tilde = t[a] ?? tilde; i = a + 1; break; case 'CD': comma = t[a] ?? comma; i = a + 1; break;
        case 'PW': W = int(p[0]); break; case 'LL': L = int(p[0]); break; case 'LH': home = [int(p[0]), int(p[1])]; break; case 'LR': flipAll = /^Y/i.test(p[0]); break;
        case 'FO': case 'FT': if (data !== null) await flush(); x = int(p[0]); y = int(p[1]); foot = cmd === 'FT'; right = p[2] === '1'; break;
        case 'FW': way = TURN[p[0]?.toUpperCase()] ?? 0; turn = way; break; case 'CF': base = { f: (p[0] || base.f).toUpperCase(), h: int(p[1]), w: int(p[2]) }; break;
        case 'A': { const f = body[0]?.toUpperCase() ?? '0', q = body.slice(1).replace(/[\r\n]+/g, '').split(comma); type = { f: f === '@' ? '0' : f, h: int(q[1], base.h), w: int(q[2], 0) }; turn = TURN[q[0]?.trim().toUpperCase()] ?? way; code = null; break; }
        case 'BY': by = { w: int(p[0], by.w) || by.w, r: int(p[1], by.r) || by.r, h: int(p[2], by.h) || by.h }; break;
        case 'FB': block = [int(p[0]), int(p[1], 1) || 1, int(p[2]), int(p[4])]; just = (p[3] || 'L').toUpperCase(); break; case 'TB': block = [int(p[1]), Math.max(1, Math.floor(int(p[2]) / (face(type ?? base).h || 1))), 0, 0]; just = 'L'; break;
        case 'FH': hx = body[0] && !/\s/.test(body[0]) ? body[0] : '_'; break; case 'FR': flip = true; break;
        case 'FD': case 'FV': data = body.replace(/[\r\n]+$/, ''); if (slot) fields.set(slot, data); break; case 'SN': data = p[0]; break; case 'FN': slot = p[0].replace(/\D.*$/, ''); break; case 'FS': await flush(); break;
        case 'GS': sign = int(p[1], 30) || 30; break;
        case 'GB': { const th = int(p[2], 1) || 1, w = Math.max(int(p[0], th), th), h = Math.max(int(p[1], th), th), rr = int(p[4]) / 16 * Math.min(w, h), q = new Sheet(); q.box(0, 0, w, h, th, rr, /^W/i.test(p[3] ?? '')); shape(w, h, q.out[0]); break; }
        case 'GC': case 'GE': { const w = int(p[0], 3), h = cmd === 'GC' ? w : int(p[1], 3), th = Math.min(int(p[cmd === 'GC' ? 1 : 2], 1) || 1, Math.min(w, h) / 2), col = /^W/i.test(p[cmd === 'GC' ? 2 : 3] ?? '') ? '#fff' : '#000'; shape(w, h, `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${(w - th) / 2}" ry="${(h - th) / 2}" fill="none" stroke="${col}" stroke-width="${th}"/>`); break; }
        case 'GD': { const w = int(p[0], 3), h = int(p[1], 3), th = int(p[2], 1), up = !/^L/i.test(p[4] ?? ''); shape(w + th, h, `<path d="${up ? `M0 ${h}L${w} 0h${th}L${th} ${h}z` : `M0 0L${w} ${h}h${th}L${th} 0z`}" fill="${/^W/i.test(p[3] ?? '') ? '#fff' : '#000'}"/>`); break; }
        case 'GF': { const m = /^\s*([ABC])\s*,(\d+),(\d+),(\d+),/i.exec(body.slice(0, 80)); if (m) { const w = +m[4], rest = body.slice(m[0].length); if (w > 0) { const g = /B/i.test(m[1]) ? raw(rest.slice(0, +m[2])) : await graphic(rest, w, +m[3]), h = Math.floor(g.length / w); if (h) shape(w * 8, h, `<image width="${w * 8}" height="${h}" href="${await mono(w * 8, h, g, w)}"/>`); } } break; }
        case 'XG': case 'IM': { const q = pics.get(name(p[0])); if (q) { const mx = int(p[1], 1) || 1, my = int(p[2], 1) || 1; shape(q.w * mx, q.h * my, `<image width="${q.w * mx}" height="${q.h * my}" preserveAspectRatio="none" href="${q.url}"/>`); } break; }
        case 'DF': { const end = t.indexOf(hat + 'XZ', i); saving = name(p[0]); forms.set(saving, t.slice(i, end < 0 ? t.length : end)); i = end < 0 ? t.length : end; break; }
        case 'XF': { const f = forms.get(name(p[0])); if (f && depth < 3) { const later = t.slice(i, (t.indexOf(hat + 'XZ', i) + 1 || t.length + 1) - 1), vals = new Map<string, string>(); for (const m of later.matchAll(/\^FN(\d+)[^^]*\^FD([^^]*)/g)) vals.set(m[1], m[2].replace(/[\r\n]+$/, '')); await run(f, vals, depth + 1); i += later.length; } break; }
        default: if (cmd[0] === 'B' && cmd !== 'BY' && cmd[1]) code = cmd[1] === 'D' ? { t: 'D', p, o: 0 } : { t: cmd[1], p: p.slice(1), o: TURN[p[0]?.toUpperCase()] ?? way };
      }
    } await flush();
  };
  await run(src, new Map(), 0); if (s.out.length) pages.push(finish(s, W, L));
  if (!pages.length && pics.size) for (const q of pics.values()) { const g = new Sheet(); g.put(20, 20, q.w, q.h, 0, `<image width="${q.w}" height="${q.h}" href="${q.url}"/>`); pages.push(finish(g, 0, 0)); }
  return done(pages, 'Label', { Code: seen[0] && seen[0].length < 60 ? seen[0].replace(/>[:;0-9]/g, '').replace(/[\x00-\x1f]/g, ' ') : undefined });
}
function wrap(d: string, w: number, wide: (s: string) => number, hang: number): { s: string; end: boolean }[] {
  const out: { s: string; end: boolean }[] = []; for (const para of d.replace(/[\r\n]+/g, '').split('\\&')) { let line = ''; for (const word of para.split(/(?<= )/)) { const room = w - (out.length ? hang : 0); if (line && wide((line + word).trimEnd()) > room) { out.push({ s: line.trimEnd(), end: false }); line = ''; } line += word; while (wide(line.trimEnd()) > room && line.length > 1) { let n = line.length - 1; while (n > 1 && wide(line.slice(0, n)) > room) n--; out.push({ s: line.slice(0, n), end: false }); line = line.slice(n); if (out.length > 2000) return out; } } out.push({ s: line.trimEnd(), end: true }); } return out;
}
const spread = (s: string, w: number, f: ReturnType<typeof face>, x: number, y: number) => { const q = s.split(/ +/), used = q.reduce((n, k) => n + f.wide(k), 0), gap = (w - used) / Math.max(1, q.length - 1); let o = ''; for (const k of q) { o += f.draw(k, x, y); x += f.wide(k) + gap; } return o; };

/* The other label languages share a cell font and the same barcodes. */
const cell = (s: Sheet, t: string, x: number, y: number, turn: number, w: number, h: number, corner: boolean, flip = false, bold = true, align = 0) => { const n = [...t].length, W = n * w, body = (flip ? `<rect width="${W}" height="${h}" fill="#000"/>` : '') + words(t, w * .04, h * .78, W - w * .12, { size: h * 1.02, mono: true, bold, fill: flip ? '#fff' : undefined }), ax = align === 2 ? W / 2 : align === 3 ? W : 0; if (corner) s.pin(x, y, turn, ax, 0, W, h, body); else s.put(x, y, W, h, turn, body); };
const KIND: Record<string, string> = { '3': 'code39', '3C': 'code39', '9': 'code93', '0': 'code128', '1': 'code128', '1A': 'code128', '1B': 'code128', '1C': 'code128', '1E': 'gs1-128', K: 'rationalizedCodabar', E80: 'ean8', E30: 'ean13', '2': 'interleaved2of5', '2C': 'interleaved2of5', '2D': 'interleaved2of5', UA0: 'upca', UE0: 'upce', P: 'postnet', M: 'msi' };
const NAMED: [RegExp, string][] = [[/^(UCC|EAN)?-?128M?$|^EAN128|^CODE128/i, 'code128'], [/^39|^CODE39/i, 'code39'], [/^93|^CODE93/i, 'code93'], [/^EAN-?13/i, 'ean13'], [/^EAN-?8/i, 'ean8'], [/^UPC-?A/i, 'upca'], [/^UPC-?E/i, 'upce'], [/^CODA/i, 'rationalizedCodabar'], [/^25|^I2OF5|^ITF/i, 'interleaved2of5'], [/^MSI/i, 'msi'], [/^POST/i, 'postnet'], [/^CODE11|^11$/i, 'code11']];
function linear(s: Sheet, kind: string, d: string, x: number, y: number, turn: number, unit: number, wide: number, h: number, text: boolean, corner: boolean, align = 0) {
  const dig = d.replace(/\D/g, ''), t = kind === 'ean13' ? dig.slice(0, 12) : kind === 'ean8' ? dig.slice(0, 7) : kind === 'upca' ? dig.slice(0, 11) : kind === 'interleaved2of5' ? dig.length & 1 ? '0' + dig : dig : kind === 'rationalizedCodabar' ? (/^[A-D]/i.test(d) ? d.toUpperCase() : `A${d}A`) : kind === 'code39' ? d.toUpperCase() : kind === 'gs1-128' ? d : d;
  try { const c = bars(kind, t, Math.max(1, unit), h, wide / Math.max(1, unit) || 2.5, kind === 'gs1-128' ? { dontlint: true } : {}); c.plain = d; const th = text ? 22 : 0, body = c.svg + (text ? words(d, Math.max(0, (c.w - d.length * 13) / 2), h + 20, Math.min(c.w, d.length * 13), { size: 21, mono: true, bold: true }) : ''), ax = align === 2 ? c.w / 2 : align === 3 ? c.w : 0; if (corner) s.pin(x, y, turn, ax, 0, c.w, h + th, body); else s.put(x, y, c.w, h + th, turn, body); } catch { /* left blank, as on the printer */ }
}
const square = (s: Sheet, kind: string, d: string, x: number, y: number, turn: number, unit: number, tall = unit, more: object = {}) => { try { const c = tiles(kind, d, unit, tall, more); s.pin(x, y, turn, 0, 0, c.w, c.h, c.svg); } catch { /* left blank */ } };
const lines = (t: string) => t.split(/\r\n|\r|\n/);
const quoted = (l: string) => { const m = /"((?:\\.|[^"\\])*)"?[^"]*$/.exec(l); return m ? m[1].replace(/\\(["\\])/g, '$1') : ''; };

export async function epl(b: Bytes): Promise<Opened> {
  const t = latin(b), pages: Page[] = []; let s = new Sheet(), W = 0, H = 0, ox = 0, oy = 0, i = 0, known = 0, form = ''; const forms = new Map<string, string[]>(), FONT: Record<string, [number, number]> = { 1: [8, 12], 2: [10, 16], 3: [12, 20], 4: [14, 24], 5: [32, 48] };
  const step = async (l: string, at: number): Promise<number> => {
    const q = /^([A-Z][A-Z]?)(.*)$/i.exec(l.trim()); if (!q) return 0; let op = q[1], rest = q[2]; if (op.length > 1 && !/^(LO|LE|LW|LS|GW|GG|GM|FS|FE|FR|FK|ZT|ZB|OD|JF|JB|EI|TS|TD|LT|PA|eR)$/.test(op)) { rest = op[1] + rest; op = op[0]; } const p = rest.split(','), n = p.map(v => int(v)), txt = say(quoted(l).replace(/V\d\d/g, ''), true); if (/^(A|B|b|LO|LE|LW|LS|GW|X|N|q|Q|P)$/.test(op)) known++;
    switch (op) {
      case 'N': if (!forms.has(form)) s = new Sheet(); break; case 'q': W = n[0]; break; case 'Q': H = n[0]; break; case 'R': ox = n[0]; oy = n[1] || 0; break;
      case 'A': { const f = FONT[p[3]?.trim()] ?? [14, 24]; cell(s, txt, n[0] + ox, n[1] + oy, n[2] & 3, (f[0] + 2 * +(f[0] < 16)) * (n[4] || 1), (f[1] + 2) * (n[5] || 1), true, /^\s*R/.test(p[6] ?? '')); break; }
      case 'B': { const k = KIND[p[3]?.trim().toUpperCase()]; if (k) linear(s, k, txt, n[0] + ox, n[1] + oy, n[2] & 3, n[4] || 2, n[5] || 4, n[6] || 50, /^\s*B/.test(p[7] ?? ''), true); break; }
      case 'b': { const k = { Q: 'qrcode', D: 'datamatrix', P: 'pdf417', M: 'maxicode', A: 'azteccode' }[p[2]?.trim()[0]?.toUpperCase() ?? '']; const u = +(/(?:^|,)s(\d+)/.exec(rest)?.[1] ?? /(?:^|,)h(\d+)/.exec(rest)?.[1] ?? /(?:^|,)x(\d+)/.exec(rest)?.[1] ?? 0) || (k === 'maxicode' ? 7 : 3); if (k) square(s, k, txt, n[0] + ox, n[1] + oy, 0, Math.min(40, u), k === 'pdf417' ? +(/(?:^|,)y(\d+)/.exec(rest)?.[1] ?? 9) : Math.min(40, u), k === 'maxicode' ? { mode: 4 } : {}); break; }
      case 'LO': case 'LE': case 'LW': s.box(n[0] + ox, n[1] + oy, n[2], n[3], 1e5, 0, op === 'LW', op === 'LE'); break; case 'LS': s.line(n[0] + ox, n[1] + oy, n[3] + ox, n[4] + oy, n[2] || 1); break;
      case 'X': s.box(Math.min(n[0], n[3]) + ox, Math.min(n[1], n[4]) + oy, Math.abs(n[3] - n[0]), Math.abs(n[4] - n[1]), n[2] || 1); break;
      case 'GW': { const m = /GW\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,|\r?\n)/.exec(t.slice(at, at + 60)); if (m && m.index < 4) { const w = +m[3], h = +m[4], from = at + m.index + m[0].length; if (w * h > 0 && from + w * h <= t.length) { const g = raw(t.substr(from, w * h)); for (let k = 0; k < g.length; k++) g[k] ^= 255; s.put(+m[1] + ox, +m[2] + oy, w * 8, h, 0, `<image width="${w * 8}" height="${h}" href="${await mono(w * 8, h, g, w)}"/>`); return from + w * h; } } break; }
      case 'FS': form = quoted(l); forms.set(form, []); break; case 'FE': form = ''; break; case 'FR': for (const k of forms.get(quoted(l)) ?? []) if (!/^\s*(FR|FS)/.test(k)) await step(k, -1); break;
      case 'P': case 'PA': if (s.out.length && pages.length < LIMIT) pages.push(finish(s, W, H)); break;
    } return 0;
  };
  while (i < t.length) { let e = i; while (e < t.length && t[e] !== '\n' && t[e] !== '\r') e++; const l = t.slice(i, e); if (form && !/^\s*FE/.test(l)) { forms.get(form)!.push(l); i = e + 1; continue; } i = (l.length < 5000 && await step(l, i)) || e + 1; }
  if (known < 2) throw new Error('There is no label in this file'); if (!pages.length && s.out.length) pages.push(finish(s, W, H)); return done(pages, 'Label');
}

export async function tspl(b: Bytes): Promise<Opened> {
  const t = latin(b), pages: Page[] = [], FONT: Record<string, [number, number]> = { 1: [8, 12], 2: [12, 20], 3: [16, 24], 4: [24, 32], 5: [32, 48], 6: [14, 19], 7: [21, 27], 8: [14, 25] }; let s = new Sheet(), W = 0, H = 0, i = 0, known = 0, ox = 0, oy = 0;
  const mm = (v: string) => /mm/i.test(v) ? parseFloat(v) * 8 : /dot/i.test(v) ? parseFloat(v) : parseFloat(v) * 203;
  while (i < t.length) {
    let e = i; while (e < t.length && t[e] !== '\n' && t[e] !== '\r') e++; const l = t.slice(i, Math.min(e, i + 8000)).trim(), m = /^([A-Z0-9]+)\b\s*(.*)$/i.exec(l), at = i; i = e + 1; if (!m) continue; const op = m[1].toUpperCase(), rest = m[2], cut = rest.indexOf('"') < 0 ? rest : rest, p: string[] = []; for (const q of cut.matchAll(/"((?:\\.|[^"\\])*)"|[^,"]+/g)) p.push(q[1] !== undefined ? '"' + q[1].replace(/\\\[(["R L])\]|\\(["\\])/g, (_, a, c) => a === '"' ? '"' : a ? '\n' : c) : q[0].trim()); const n = p.map(v => int(v)), last = say((p.filter(v => v[0] === '"').at(-1) ?? '"').slice(1)); known++;
    switch (op) {
      case 'SIZE': W = mm(p[0]) || 0; H = mm(p[1] ?? p[0]) || 0; break; case 'CLS': s = new Sheet(); break; case 'DIRECTION': break; case 'REFERENCE': ox = n[0]; oy = n[1] || 0; break;
      case 'TEXT': case 'BLOCK': { const k = op === 'BLOCK' ? 2 : 0, id = (p[2 + k] ?? '').replace('"', ''), f = FONT[id], turn = (n[3 + k] / 90 | 0) & 3, mx = n[4 + k] || 1, my = n[5 + k] || 1, h = f ? f[1] * my : (my > 3 ? my : my * 10) * 203 / 72, w = f ? f[0] * mx : 0, al = op === 'TEXT' && p.length > 7 ? n[6] : 0, rows = last.split('\n'); let y = 0; const wide = (q: string) => f ? q.length * w : sans(q) * h * .85; for (const r of op === 'BLOCK' ? wrap(rows.join('\\&'), n[2], wide, 0).map(q => q.s) : rows) { if (f) cell(s, r, n[0] + ox, n[1] + oy + y, turn, w, h, true, false, false, al); else s.pin(n[0] + ox, n[1] + oy + y, turn, al === 2 ? wide(r) / 2 : al === 3 ? wide(r) : 0, 0, wide(r), h, words(r, 0, h * .78, wide(r), { size: h, bold: true })); y += h; } break; }
      case 'BARCODE': { const k = NAMED.find(v => v[0].test((p[2] ?? '').replace('"', '')))?.[1]; if (k) linear(s, k, last, n[0] + ox, n[1] + oy, (n[5] / 90 | 0) & 3, n[6] || 2, n[7] || 4, n[3] || 50, n[4] > 0, true, p.length > 9 ? n[8] : 0); break; }
      case 'QRCODE': square(s, 'qrcode', last.replace(/^[AN](?=.)|^B\d{4}/, v => v.length > 1 ? '' : /M/i.test(p[4]) ? '' : v), n[0] + ox, n[1] + oy, (n[5] / 90 | 0) & 3, n[3] || 4, n[3] || 4, { eclevel: p[2] || 'M' }); break;
      case 'DMATRIX': { const u = +(/x(\d+)/i.exec(rest.replace(/".*$/, ''))?.[1] ?? 4); square(s, 'datamatrix', last, n[0] + ox, n[1] + oy, 0, Math.min(40, u)); break; }
      case 'PDF417': { const h = rest.replace(/".*$/, ''), u = +(/,W(\d+)/i.exec(h)?.[1] ?? 2), v = +(/,H(\d+)/i.exec(h)?.[1] ?? 8); square(s, 'pdf417', last, n[0] + ox, n[1] + oy, (n[4] / 90 | 0) & 3, Math.min(20, u), Math.min(60, v)); break; }
      case 'AZTEC': square(s, 'azteccode', last, n[0] + ox, n[1] + oy, 0, n[3] || 4); break;
      case 'BAR': s.box(n[0] + ox, n[1] + oy, n[2], n[3], 1e5); break; case 'ERASE': s.box(n[0] + ox, n[1] + oy, n[2], n[3], 1e5, 0, true); break; case 'REVERSE': s.put(n[0] + ox, n[1] + oy, n[2], n[3], 0, `<rect width="${n[2]}" height="${n[3]}"/>`, true); break;
      case 'BOX': s.box(n[0] + ox, n[1] + oy, n[2] - n[0], n[3] - n[1], n[4] || 1, n[5] || 0); break; case 'DIAGONAL': s.line(n[0] + ox, n[1] + oy, n[2] + ox, n[3] + oy, n[4] || 1); break;
      case 'CIRCLE': case 'ELLIPSE': { const w = n[2], h = op === 'CIRCLE' ? w : n[3], th = n[op === 'CIRCLE' ? 3 : 4] || 1; s.put(n[0] + ox, n[1] + oy, w, h, 0, `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${Math.max(0, w - th) / 2}" ry="${Math.max(0, h - th) / 2}" fill="none" stroke="#000" stroke-width="${th}"/>`); break; }
      case 'BITMAP': { const k = /BITMAP\s+(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d)\s*,/i.exec(t.slice(at, at + 80)); if (k) { const w = +k[3], h = +k[4], from = at + k.index + k[0].length; if (w * h > 0 && from + w * h <= t.length) { const g = raw(t.substr(from, w * h)); for (let v = 0; v < g.length; v++) g[v] ^= 255; s.put(+k[1] + ox, +k[2] + oy, w * 8, h, 0, `<image width="${w * 8}" height="${h}" href="${await mono(w * 8, h, g, w)}"/>`); i = from + w * h; } } break; }
      case 'PRINT': if (s.out.length && pages.length < LIMIT) pages.push(finish(s, W, H)); break;
      default: known--;
    }
  }
  if (known < 2) throw new Error('There is no label in this file'); if (!pages.length && s.out.length) pages.push(finish(s, W, H)); return done(pages, 'Label');
}

export async function cpcl(b: Bytes): Promise<Opened> {
  const t = latin(b), pages: Page[] = [], FONT: Record<string, [number, number][]> = { 0: [[8, 9], [16, 9], [8, 18], [16, 18], [32, 18], [16, 36], [32, 36]], 1: [[16, 48]], 2: [[20, 12], [20, 24]], 4: [[24, 47], [48, 47], [24, 94], [48, 94], [36, 60], [36, 90], [72, 90], [72, 120]], 5: [[12, 24], [12, 48], [24, 23], [24, 46]], 6: [[28, 27]], 7: [[12, 24], [12, 48]] };
  let s = new Sheet(), W = 0, H = 0, live = false, al = 0, mx = 1, my = 1, human = false, i = 0; const place = (x: number, w: number) => al === 1 ? x + Math.max(0, (W || 576) - x - w) / 2 : al === 2 ? (W || 576) - x - w : x;
  while (i < t.length) {
    let e = i; while (e < t.length && t[e] !== '\n' && t[e] !== '\r') e++; const l = t.slice(i, e), at = i; i = e + 1; const v = l.trim().split(/\s+/), op = (v[0] ?? '').toUpperCase(), n = v.slice(1).map(q => int(q));
    if (op === '!' && /^!\s+(\d|U)/i.test(l)) { if (/U/i.test(v[1])) continue; live = true; s = new Sheet(); H = n[3]; W = 0; al = 0; mx = my = 1; human = false; continue; } if (!live) continue;
    const from = (k: number) => { let p = 0; for (let j = 0; j < k; j++) { while (l[p] === ' ' || l[p] === '\t') p++; while (p < l.length && l[p] !== ' ' && l[p] !== '\t') p++; } return say(l.slice(p + 1)); };
    switch (op) {
      case 'PAGE-WIDTH': case 'PW': W = n[0]; break; case 'CENTER': al = 1; break; case 'LEFT': al = 0; break; case 'RIGHT': al = 2; break; case 'SETMAG': mx = Math.min(16, n[0] || 1); my = Math.min(16, n[1] || 1); break; case 'BARCODE-TEXT': human = !/OFF/i.test(v[1] ?? ''); break;
      case 'TEXT': case 'T': case 'TEXT90': case 'T90': case 'VT': case 'VTEXT': case 'TEXT180': case 'T180': case 'TEXT270': case 'T270': { const f = FONT[v[1]] ?? FONT[7], c = f[Math.min(f.length - 1, Math.max(0, n[1]))], d = from(5), turn = /90|^V/.test(op) ? 3 : /180/.test(op) ? 2 : /270/.test(op) ? 1 : 0, w = c[0] * mx, h = c[1] * my; cell(s, d, turn ? n[2] : place(n[2], d.length * w), n[3], turn, w, h, true, false, +v[1] === 4 || mx > 1); break; }
      case 'BARCODE': case 'B': case 'VBARCODE': case 'VB': { if (/^QR/i.test(v[1] ?? '')) { const u = +(/\bU\s+(\d+)/i.exec(l)?.[1] ?? 6); let d = '', g = 0; while (i < t.length && g++ < 100) { let q = i; while (q < t.length && t[q] !== '\n' && t[q] !== '\r') q++; const r = t.slice(i, q); i = q + 1; if (/^\s*ENDQR/i.test(r)) break; d += r; } const k = /^([HQML])?[AM]?,?/i.exec(d), qd = d.slice(k?.[0].length ?? 0); try { const c = tiles('qrcode', say(qd), Math.min(32, u), undefined, { eclevel: k?.[1]?.toUpperCase() ?? 'M' }); s.put(place(int(v[2]), c.w), int(v[3]), c.w, c.h, 0, c.svg); } catch { /* left blank */ } break; } const k = NAMED.find(q => q[0].test(v[1] ?? ''))?.[1], d = from(7); if (k) { const unit = n[1] || 1, g = new Sheet(); linear(g, k, d, 0, 0, 0, unit, unit * 2.5, n[3] || 50, human, true); if (g.out[0]) { const turn = op[0] === 'V' ? 3 : 0; s.pin(turn ? n[4] : place(n[4], g.r), n[5], turn, 0, 0, g.r, g.b, g.out[0]); } } break; }
      case 'BOX': s.box(n[0], n[1], n[2] - n[0], n[3] - n[1], n[4] || 1); break;
      case 'LINE': case 'L': if (n[1] === n[3]) s.box(Math.min(n[0], n[2]), n[1], Math.abs(n[2] - n[0]), n[4] || 1, 1e5); else if (n[0] === n[2]) s.box(n[0], Math.min(n[1], n[3]), n[4] || 1, Math.abs(n[3] - n[1]), 1e5); else s.line(n[0], n[1], n[2], n[3], n[4] || 1); break;
      case 'INVERSE-LINE': case 'IL': { const down = n[0] === n[2], w = down ? n[4] : Math.abs(n[2] - n[0]), h = down ? Math.abs(n[3] - n[1]) : n[4]; s.put(Math.min(n[0], n[2]), Math.min(n[1], n[3]), w, h, 0, `<rect width="${w}" height="${h}"/>`, true); break; }
      case 'EG': case 'EXPANDED-GRAPHICS': { const w = n[0], h = n[1], g = hex(v.slice(5).join('').replace(/[^0-9a-f]/gi, '')); if (w * h > 0 && w * h < 4e6) { const x = place(n[2], w * 8); s.put(x, n[3], w * 8, h, 0, `<image width="${w * 8}" height="${h}" href="${await mono(w * 8, h, g, w)}"/>`); } break; }
      case 'CG': case 'COMPRESSED-GRAPHICS': { const m = /^\s*\S+\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+) /.exec(t.slice(at, at + 80)); if (m) { const w = +m[1], h = +m[2], f = at + m[0].length; if (w * h > 0 && f + w * h <= t.length) { s.put(place(+m[3], w * 8), +m[4], w * 8, h, 0, `<image width="${w * 8}" height="${h}" href="${await mono(w * 8, h, raw(t.substr(f, w * h)), w)}"/>`); i = f + w * h; } } break; }
      case 'PRINT': if (s.out.length && pages.length < LIMIT) pages.push(finish(s, W, H)); live = false; break;
    }
  }
  if (live && s.out.length) pages.push(finish(s, W, H)); return done(pages, 'Label');
}
