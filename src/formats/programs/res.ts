import { Reader, ascii, esc, size } from '../../core/bytes.ts';
import type { Bitmap, Bytes } from '../../core/types.ts';
import { Bag, utf8 } from './cpu.ts';

// What Windows programs carry with them: icons, pictures, dialogs, menus, texts. The same for 16 and 32 bit files and for .res.
export interface Res { type: number | string; name: number | string; lang: number; data: Bytes; wide: boolean }
const u16 = new TextDecoder('utf-16le'), ansi = new TextDecoder('windows-1252');
const LANG: Record<number, string> = { 1: 'Arabic', 2: 'Bulgarian', 3: 'Catalan', 4: 'Chinese', 5: 'Czech', 6: 'Danish', 7: 'German', 8: 'Greek', 9: 'English', 10: 'Spanish', 11: 'Finnish', 12: 'French', 13: 'Hebrew', 14: 'Hungarian', 15: 'Icelandic', 16: 'Italian', 17: 'Japanese', 18: 'Korean', 19: 'Dutch', 20: 'Norwegian', 21: 'Polish', 22: 'Portuguese', 24: 'Romanian', 25: 'Russian', 26: 'Croatian', 27: 'Slovak', 28: 'Albanian', 29: 'Swedish', 30: 'Thai', 31: 'Turkish', 32: 'Urdu', 33: 'Indonesian', 34: 'Ukrainian', 35: 'Belarusian', 36: 'Slovenian', 37: 'Estonian', 38: 'Latvian', 39: 'Lithuanian', 41: 'Persian', 42: 'Vietnamese', 45: 'Basque', 54: 'Afrikaans', 57: 'Hindi', 62: 'Malay', 86: 'Galician' };
export const language = (n: number) => LANG[n & 0x3ff];

/** DIB, as in .bmp and .ico without their file headers, to pixels. */
export function dib(b: Bytes, icon = false): { w: number; h: number; rgba: Uint8Array } | undefined {
  const r = new Reader(b), hs = r.u32(); let w: number, h: number, bpp: number, comp = 0, used = 0, step = 4; if (hs === 12) { w = r.u16(); h = r.u16(); r.skip(2); bpp = r.u16(); step = 3; } else { w = r.i32(); h = r.i32(); r.skip(2); bpp = r.u16(); comp = r.u32(); r.skip(12); used = r.u32(); }
  const up = h > 0; h = Math.abs(h); if (icon) h >>= 1; if (!(w > 0 && h > 0 && w <= 4096 && h <= 4096) || ![1, 4, 8, 16, 24, 32].includes(bpp) || comp && !(comp === 3 && bpp >= 16)) return;
  let p = hs; if (comp === 3 && hs === 40) p += 12; const pal = p; if (bpp <= 8) p += (used || 1 << bpp) * step; const row = (w * bpp + 31 >> 5) * 4, mrow = (w + 31 >> 5) * 4, mask = p + row * h, out = new Uint8Array(w * h * 4); if (p + row * h > b.length + 4) return; let clear = true;
  for (let y = 0; y < h; y++) for (let x = 0, q = p + (up ? h - 1 - y : y) * row, o = y * w * 4; x < w; x++, o += 4) {
    if (bpp <= 8) { const c = pal + (b[q + (x * bpp >> 3)] >> 8 - bpp - (x * bpp & 7) & (1 << bpp) - 1) * step; out[o] = b[c + 2]; out[o + 1] = b[c + 1]; out[o + 2] = b[c]; }
    else if (bpp === 16) { const c = b[q + x * 2] | b[q + x * 2 + 1] << 8, six = comp === 3 && b[pal + 5] === 7; out[o] = (six ? c >> 11 : c >> 10 & 31) * 255 / 31; out[o + 1] = six ? (c >> 5 & 63) * 255 / 63 : (c >> 5 & 31) * 255 / 31; out[o + 2] = (c & 31) * 255 / 31; }
    else { const c = q + x * (bpp >> 3); out[o] = b[c + 2]; out[o + 1] = b[c + 1]; out[o + 2] = b[c]; if (bpp === 32) { out[o + 3] = b[c + 3]; if (b[c + 3]) clear = false; } }
    if (bpp !== 32) out[o + 3] = icon && (b[mask + (h - 1 - y) * mrow + (x >> 3)] >> 7 - (x & 7) & 1) ? 0 : 255;
  }
  if (bpp === 32 && clear) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[(y * w + x) * 4 + 3] = icon && (b[mask + (h - 1 - y) * mrow + (x >> 3)] >> 7 - (x & 7) & 1) ? 0 : 255;
  return { w, h, rgba: out };
}
const isPng = (b: Bytes) => b[0] === 0x89 && b[1] === 0x50;
const picture = (b: Bytes, icon: boolean): Bitmap | undefined => { if (isPng(b)) { const r = new Reader(b, false, 16); return { w: r.u32(), h: r.u32(), blob: { type: 'image/png', data: b.slice() } }; } try { return dib(b, icon); } catch { return; } };
const bmp = (b: Bytes) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), hs = v.getUint32(0, true), bpp = v.getUint16(hs === 12 ? 10 : 14, true), used = hs === 12 ? 0 : v.getUint32(32, true), off = 14 + hs + (hs === 40 && v.getUint32(16, true) === 3 ? 12 : 0) + (bpp <= 8 ? (used || 1 << bpp) * (hs === 12 ? 3 : 4) : 0), o = new Uint8Array(14 + b.length), d = new DataView(o.buffer); o[0] = 66; o[1] = 77; d.setUint32(2, o.length, true); d.setUint32(10, off, true); o.set(b, 14); return o; };

/** The .ico or .cur a group resource describes, put back together, and its best picture. */
function group(g: Res, all: Res[], cursor: boolean): { file: Uint8Array; best?: Bitmap } | undefined {
  const r = new Reader(g.data); r.skip(4); const n = Math.min(r.u16(), 64), parts: { head: Uint8Array; data: Bytes; hot: number[] }[] = [];
  for (let i = 0; i < n && r.left >= 14; i++) { const head = r.bytes(12).slice(), id = r.u16(), x = all.find(a => a.type === (cursor ? 1 : 3) && a.name === id && a.lang === g.lang) ?? all.find(a => a.type === (cursor ? 1 : 3) && a.name === id); if (x) parts.push(cursor ? { head, data: x.data.subarray(4), hot: [x.data[0], x.data[1], x.data[2], x.data[3]] } : { head, data: x.data, hot: [] }); }
  if (!parts.length) return; const out = new Uint8Array(6 + parts.reduce((a, p) => a + 16 + p.data.length, 0)), d = new DataView(out.buffer); d.setUint16(2, cursor ? 2 : 1, true); d.setUint16(4, parts.length, true); let at = 6 + 16 * parts.length;
  parts.forEach((p, i) => { const e = 6 + i * 16; out.set(p.head.subarray(0, 8), e); if (cursor) { out[e] = p.head[0]; out[e + 1] = p.head[2] >> 1; out[e + 2] = out[e + 3] = 0; out.set(p.hot, e + 4); } d.setUint32(e + 8, p.data.length, true); d.setUint32(e + 12, at, true); out.set(p.data, at); at += p.data.length; });
  let best: Bitmap | undefined; for (const p of [...parts].sort((a, b) => ((b.head[0] || 256) - (a.head[0] || 256)) || b.data.length - a.data.length)) if (best = picture(p.data, true)) break; return { file: out, best };
}

export type Version = Record<string, string>;
/** Version block: a tree of (length, value length, name, value, children). */
export function version(b: Bytes, wide: boolean): Version {
  const out: Version = {}, r = new Reader(b), key = () => { if (!wide) { let s = ''; for (let c; (c = r.u8());) s += String.fromCharCode(c); return s; } let s = ''; for (let c; (c = r.u16());) s += String.fromCharCode(c); return s; };
  const walk = (end: number, depth: number, path: string) => { while (r.pos + 6 < end && depth < 5) { const from = r.pos, len = r.u16(), vl = r.u16(), text = wide ? r.u16() : 1; if (len < 6) break; const stop = Math.min(end, from + len), k = key(); r.align(4);
    if (depth === 0 && vl >= 52) { const p = r.pos; r.skip(8); const a = r.u32(), c = r.u32(); out['#'] = `${a >>> 16}.${a & 65535}.${c >>> 16}.${c & 65535}`; r.skip(16); out['#type'] = String(r.seek(p + 36).u32()); r.seek(p + vl); r.align(4); }
    else if (depth === 3 && path === 'StringFileInfo' && vl && text) { const raw = b.subarray(r.pos, Math.min(stop, wide ? r.pos + vl * 2 : r.pos + vl)); const s = (wide ? u16 : ansi).decode(raw).split('\0')[0].trim(); if (s && !out[k]) out[k] = s; r.seek(stop); }
    if (r.pos < stop && depth < 3) walk(stop, depth + 1, depth === 1 ? k : path); r.seek(stop); r.align(4); } };
  try { walk(b.length, 0, ''); } catch { /* keep what was read */ } return out;
}

const str = (r: Reader, wide: boolean) => { let s = ''; if (wide) for (let c; (c = r.u16());) s += String.fromCharCode(c); else { const b: number[] = []; for (let c; (c = r.u8());) b.push(c); s = ansi.decode(new Uint8Array(b)); } return s; };
const nameOr = (r: Reader, wide: boolean): string | number => { const p = r.pos, c = wide ? r.u16() : r.u8(); if (!c) return ''; if (c === (wide ? 0xffff : 0xff)) return r.u16(); r.seek(p); return str(r, wide); };
const ATOM: Record<number, string> = { 0x80: 'button', 0x81: 'edit', 0x82: 'static', 0x83: 'listbox', 0x84: 'scrollbar', 0x85: 'combobox' };
export interface Dialog { w: number; h: number; title: string; svg: string }

/** A dialog drawn the way Windows would. Dialog units are 1.5 by 1.625 pixels with the usual font. */
export function dialog(b: Bytes, wide: boolean, icons: Map<number | string, string>): Dialog {
  const r = new Reader(b); let ex = false, style = r.u32(); if (wide && style >>> 16 === 0xffff) { ex = true; r.skip(8); style = r.u32(); } else if (wide) r.skip(4);
  const n = wide ? r.u16() : r.u8(), pos = () => [r.i16(), r.i16(), r.i16(), r.i16()]; const [, , dw, dh] = pos(); if (n > 400 || dw <= 0 || dh <= 0 || dw > 2000 || dh > 2000) throw new Error('not a dialog'); const menu = nameOr(r, wide); nameOr(r, wide); const title = str(r, wide); let pt = 8; if (style & 0x40) { pt = r.u16(); if (ex) r.skip(4); str(r, wide); }
  const X = 1.5, Y = 1.625, F = Math.round(Math.max(7, Math.min(14, pt || 8)) * 1.36 * 10) / 10, cap = (style & 0xc00000) === 0xc00000, W = Math.round(dw * X), H = Math.round(dh * Y), top = cap ? 30 : 0, bar = menu ? 0 : 0; let id = 0;
  const amp = (s: string) => { const i = s.search(/&[^&]/); const t = s.replace(/&(.)/g, '$1'); return i < 0 ? esc(t) : `${esc(t.slice(0, i))}<tspan text-decoration="underline">${esc(t[i])}</tspan>${esc(t.slice(i + 1))}`; };
  const put = (x: number, y: number, s: string, a = 'start', c = '#000') => `<text x="${x}" y="${y}" text-anchor="${a}" fill="${c}">${s}</text>`, box = (x: number, y: number, w: number, h: number, f: string, s: string, rx = 0) => `<rect x="${x + .5}" y="${y + .5}" width="${Math.max(0, w - 1)}" height="${Math.max(0, h - 1)}" rx="${rx}" fill="${f}" stroke="${s}"/>`;
  const wrap = (s: string, w: number, lines: number) => { const out: string[] = [], per = Math.max(4, w / (F * .5)); for (const para of s.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) { let l = ''; for (const x of para.split(' ')) { if (l && l.length + x.length + 1 > per) { out.push(l); l = x; } else l = l ? `${l} ${x}` : x; } out.push(l); } return out.slice(0, Math.max(1, lines)); };
  const back: string[] = [], front: string[] = [];
  for (let i = 0; i < n && r.left > 12; i++) {
    if (wide) r.align(4); let st: number; if (ex) { r.skip(8); st = r.u32(); } else { st = wide ? r.u32() : 0; if (wide) r.skip(4); } let [x, y, w, h] = pos(); id = ex ? r.u32() : r.u16(); if (!wide) st = r.u32();
    let cls: string | number; if (wide) cls = nameOr(r, true); else { const c = r.u8(); if (c & 0x80) cls = c; else { r.pos--; cls = str(r, false); } } const text = nameOr(r, wide), extra = wide ? r.u16() : r.u8(); r.skip(extra);
    if (!(st & 0x10000000)) continue; x = Math.round(x * X); y = Math.round(y * Y) + top; w = Math.round(w * X); h = Math.round(h * Y); const c = (typeof cls === 'number' ? ATOM[cls] ?? '' : cls).toLowerCase(), t = typeof text === 'string' ? text : '', grey = st & 0x8000000 ? '#8a8a8a' : '#000', mid = y + h / 2 + F * .35, kind = st & 15;
    if (c === 'button') {
      if (kind === 7) back.push(box(x, y + F * .5, w, h - F * .5, 'none', '#c8c8c8', 2), t ? `<rect x="${x + 7}" y="${y}" width="${t.length * F * .5 + 5}" height="${F + 2}" fill="#f0f0f0"/>` + put(x + 10, y + F * .85, amp(t), 'start', grey) : '');
      else if ([2, 3, 5, 6, 4, 9].includes(kind) && !(st & 0x1000)) { const round = kind === 4 || kind === 9, m = y + Math.min(h / 2, h / 2); front.push(round ? `<circle cx="${x + 7}" cy="${m}" r="6" fill="#fff" stroke="#767676"/>` : box(x, m - 6.5, 13, 13, '#fff', '#767676', 1), ...wrap(t, w - 18, Math.floor(h / (F * 1.2)) || 1).map((l, j, a) => put(x + 18, m + F * .35 + (j - (a.length - 1) / 2) * F * 1.2, amp(l), 'start', grey))); }
      else front.push(box(x, y, w, h, '#e1e1e1', kind === 1 ? '#0067c0' : '#adadad', 2), put(x + w / 2, mid, amp(t), 'middle', grey));
    } else if (c === 'edit' || c === 'listbox' || /^(sys(listview|treeview)32|richedit|msctls_hotkey)/.test(c)) front.push(box(x, y, w, h, st & 0x8000000 ? '#f0f0f0' : '#fff', '#7a7a7a'), t ? wrap(t, w - 8, Math.floor(h / (F * 1.25)) || 1).map((l, j) => put(x + 4, h < F * 2 ? mid : y + F * 1.1 + j * F * 1.25, esc(l))).join('') : '');
    else if (c === 'combobox') { const simple = (st & 3) === 1, ch = simple ? h : Math.min(h, 21); front.push(box(x, y, w, ch, (st & 3) === 3 ? '#e1e1e1' : '#fff', '#adadad'), simple ? '' : `<path d="M${x + w - 14} ${y + ch / 2 - 2}l4 4 4-4" fill="none" stroke="#444"/>`); }
    else if (c === 'static') {
      if (kind === 3) { const u = icons.get(typeof text === 'number' ? text : text.toUpperCase()); if (u) front.push(`<image x="${x}" y="${y}" width="32" height="32" href="${u}"/>`); }
      else if (kind >= 4 && kind <= 9) back.push(kind < 7 ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${['#000', '#808080', '#fff'][kind - 4]}"/>` : box(x, y, w, h, 'none', ['#000', '#808080', '#fff'][kind - 7]));
      else if (kind >= 16 && kind <= 18) back.push(kind === 18 ? box(x, y, w, h, 'none', '#c8c8c8') : `<rect x="${x}" y="${y}" width="${kind === 16 ? w : 1}" height="${kind === 16 ? 1 : h}" fill="#c0c0c0"/>`);
      else if (kind <= 2 || kind === 11 || kind === 12) front.push(...(kind === 11 || kind === 12 ? [t] : wrap(t, w + 6, Math.floor((h + 3) / (F * 1.2)) || 1)).map((l, j) => put(kind === 1 ? x + w / 2 : kind === 2 ? x + w : x, y + F * .95 + j * F * 1.22, st & 0x80 ? esc(l) : amp(l), kind === 1 ? 'middle' : kind === 2 ? 'end' : 'start', grey)));
    } else if (c === 'scrollbar') front.push(box(x, y, w, h, '#e8e8e8', '#d0d0d0'));
    else if (c === 'msctls_progress32') front.push(box(x, y, w, h, '#e6e6e6', '#bcbcbc'));
    else if (c === 'msctls_trackbar32') front.push(`<rect x="${x + 6}" y="${y + h / 2 - 2}" width="${Math.max(0, w - 12)}" height="4" fill="#e0e0e0" stroke="#c0c0c0"/><rect x="${x + 6}" y="${y + h / 2 - 9}" width="9" height="18" rx="2" fill="#0067c0"/>`);
    else if (c === 'systabcontrol32') back.push(box(x, y + 21, w, h - 21, '#fff', '#dcdcdc'), box(x, y, 56, 22, '#fff', '#dcdcdc'));
    else if (c === 'msctls_updown32') front.push(box(x, y, Math.max(w, 12), h, '#f0f0f0', '#adadad'));
    else if (c === 'syslink') front.push(put(x, y + F * .95, esc(t.replace(/<[^>]*>/g, '')), 'start', '#0066cc'));
    else if (w > 2 && h > 2) back.push(box(x, y, w, h, 'none', '#d6d6d6'));
  }
  const all = H + top + bar;
  return { w: W, h: all, title, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${all}" viewBox="0 0 ${W} ${all}" font-family="'Segoe UI',Tahoma,system-ui,sans-serif" font-size="${F}"><rect width="${W}" height="${all}" fill="#f0f0f0"/>${cap ? `<rect width="${W}" height="30" fill="#fff"/><text x="10" y="19.5" font-size="12" fill="#000">${esc(title)}</text><path d="M${W - 24} 10.5l9 9m0-9l-9 9" stroke="#222" fill="none"/>` : ''}${back.join('')}${front.join('')}</svg>` };
}

function menu(b: Bytes, wide: boolean): string {
  const r = new Reader(b), v = r.u16(), skip = r.u16(), out: string[] = []; const clean = (s: string) => s.replace(/&(.)/g, '$1').replace(/\t/g, '    ');
  if (v === 1) { r.skip(skip); const walk = (d: number) => { for (let i = 0; i < 2000 && r.left > 12; i++) { r.align(4); const type = r.u32(); r.skip(8); const f = r.u16(), s = str(r, true); r.align(4); out.push('    '.repeat(d) + (type & 0x800 || !s ? '────────' : clean(s))); if (f & 1 && d < 12) { r.skip(4); walk(d + 1); } if (f & 0x80) return; } }; walk(0); }
  else { const walk = (d: number) => { for (let i = 0; i < 2000 && r.left > 2; i++) { const f = r.u16(); if (!(f & 16)) r.skip(2); const s = str(r, wide); out.push('    '.repeat(d) + (s ? clean(s) : '────────')); if (f & 16 && d < 12) walk(d + 1); if (f & 0x80) return; } }; walk(0); }
  return out.join('\n');
}
const table = (all: Res[]) => all.filter(x => typeof x.name === 'number').sort((a, b) => a.lang - b.lang || Number(a.name) - Number(b.name)).flatMap(x => { const r = new Reader(x.data), out: string[] = []; try { for (let i = 0; i < 16; i++) { const n = x.wide ? r.u16() : r.u8(); if (n) { const b = r.bytes(x.wide ? n * 2 : n); out.push(`${(Number(x.name) - 1) * 16 + i}\t${(x.wide ? u16 : ansi).decode(b).replace(/\0+$/, '').replace(/\r?\n/g, ' ')}`); } } } catch { /* keep what was read */ } return out; });
function messages(b: Bytes) { const r = new Reader(b), n = Math.min(r.u32(), 4096), out: string[] = []; for (let i = 0; i < n; i++) { r.seek(4 + i * 12); const lo = r.u32(), hi = r.u32(); r.seek(r.u32()); for (let id = lo; id <= hi && out.length < 60000 && r.left > 4; id++) { const l = r.u16(), w = r.u16(); if (l < 4) break; out.push(`${id >>> 0}\t${(w ? u16 : ansi).decode(r.bytes(l - 4)).replace(/\0+$/, '').trim().replace(/\r?\n/g, ' ')}`); } } return out; }

const extOf = (b: Bytes, type: string | number): string => {
  const h = ascii(b, 0, Math.min(16, b.length)); if (isPng(b)) return 'png'; if (h.startsWith('GIF8')) return 'gif'; if (b[0] === 0xff && b[1] === 0xd8) return 'jpg'; if (h.startsWith('RIFF')) return ({ 'WAVE': 'wav', 'AVI ': 'avi', 'ACON': 'ani', 'WEBP': 'webp' } as Record<string, string>)[h.slice(8, 12)] ?? 'riff';
  if (h.startsWith('MZ')) return 'exe'; if (h.startsWith('MSCF')) return 'cab'; if (h.startsWith('PK')) return 'zip'; if (h.startsWith('MSFT') || h.startsWith('SLTG')) return 'tlb'; if (h.startsWith('TPF0')) return 'dfm'; if (h.startsWith('%PDF')) return 'pdf'; if (h.startsWith('{\\rtf')) return 'rtf'; if (h.startsWith('BM')) return 'bmp'; if (h.startsWith('OggS')) return 'ogg'; if (h.startsWith('MThd')) return 'mid'; if (h.startsWith('ID3')) return 'mp3'; if (h.startsWith('7z\xbc\xaf')) return '7z'; if (/^(\xef\xbb\xbf)?\s*<\?xml/.test(h)) return 'xml'; if (/^(\xef\xbb\xbf)?\s*<(!doc|html|svg)/i.test(h)) return /svg/i.test(h) ? 'svg' : 'html';
  if (typeof type === 'string') { const t = type.toLowerCase(); if (/^(xml|html|css|js|txt|json|wav|png|gif|jpg|jpeg|rtf|avi|ttf|otf|lua|glsl|hlsl|csv|ini)$/.test(t)) return t; if (t === 'registry') return 'rgs'; }
  let bad = 0; const n = Math.min(b.length, 2000); for (let i = 0; i < n; i++) if (b[i] < 9 || b[i] > 13 && b[i] < 32) bad++; return n && !bad ? 'txt' : 'bin';
};
const NAMES: Record<number, string> = { 7: 'Fonts', 8: 'Fonts', 10: 'Data', 17: 'Dialog extras', 19: 'Data', 20: 'Data', 21: 'Cursors', 22: 'Icons', 23: 'Pages', 240: 'Dialog extras', 241: 'Toolbars' };

export interface Carried { bag: Bag; icon?: Bitmap; version?: Version; dialogs: Dialog[]; count: number }
/** Everything the resources hold, as files with their own names and kinds. */
export function carry(all: Res[], bag = new Bag()): Carried {
  const out: Carried = { bag, dialogs: [], count: all.length }, langs = new Map<string, number>(); for (const x of all) { const k = `${x.type}/${x.name}`; langs.set(k, (langs.get(k) ?? 0) + 1); }
  const label = (x: Res) => { const many = (langs.get(`${x.type}/${x.name}`) ?? 0) > 1, l = many ? language(x.lang) : undefined; return String(x.name).replace(/[/\\]/g, '_') + (l ? ` (${l})` : ''); }, of = (t: number | string) => all.filter(x => x.type === t); const uris = new Map<number | string, string>();
  const groups = of(14).sort((a, b) => typeof a.name !== typeof b.name ? (typeof a.name === 'string' ? -1 : 1) : a.name < b.name ? -1 : 1);
  for (const g of groups) try { const i = group(g, all, false); if (!i) continue; bag.add(`Icons/${label(g)}.ico`, i.file); out.icon ??= i.best; if (uris.size < 24 && i.file.length < 2e5) { let s = ''; for (const c of i.file) s += String.fromCharCode(c); uris.set(typeof g.name === 'string' ? g.name.toUpperCase() : g.name, `data:image/x-icon;base64,${btoa(s)}`); } } catch { /* a damaged icon */ }
  for (const g of of(12)) try { const i = group(g, all, true); if (i) bag.add(`Cursors/${label(g)}.cur`, i.file); } catch { /* a damaged cursor */ }
  for (const x of of(2)) try { bag.add(`Pictures/${label(x)}.bmp`, bmp(x.data)); } catch { /* a damaged picture */ }
  for (const x of of(5)) try { const d = dialog(x.data, x.wide, uris); if (out.dialogs.length < 400) out.dialogs.push(d); bag.add(`Windows/${label(x)}.svg`, utf8(d.svg)); } catch { /* another layout */ }
  for (const x of of(4)) try { bag.add(`Menus/${label(x)}.txt`, utf8(menu(x.data, x.wide))); } catch { /* another layout */ }
  const st = of(6), sl = [...new Set(st.map(x => x.lang))]; for (const l of sl) { const t = table(st.filter(x => x.lang === l)); if (t.length) bag.add(`Texts${sl.length > 1 ? ` (${language(l) ?? l})` : ''}.tsv`, utf8(t.join('\n'))); }
  for (const x of of(11)) try { bag.add(`Messages/${label(x)}.tsv`, utf8(messages(x.data).join('\n'))); } catch { /* damaged */ }
  for (const x of of(24)) bag.add(`Manifest${x.name === 1 || x.name === 2 ? '' : ` ${label(x)}`}.xml`, x.data);
  for (const x of of(16)) out.version ??= version(x.data, x.wide);
  if (out.version) { const v = Object.entries(out.version).filter(([k]) => k[0] !== '#'); if (v.length) bag.add('Version.tsv', utf8(v.map(([k, s]) => `${k}\t${s}`).join('\n'))); }
  const done = new Set<number | string>([1, 2, 3, 4, 5, 6, 9, 11, 12, 14, 15, 16, 24]); for (const x of all) if (!done.has(x.type) && x.data.length) { const e = extOf(x.data, x.type); bag.add(`${typeof x.type === 'string' ? x.type.replace(/[/\\]/g, '_') : NAMES[x.type] ?? `Type ${x.type}`}/${label(x)}.${e}`, x.data); }
  return out;
}

/** Dialogs on one canvas, in rows. */
export function wall(d: Dialog[]) {
  const total = d.reduce((a, x) => a + (x.w + 40) * (x.h + 60), 0), width = Math.max(700, Math.sqrt(total * 1.6)); let x = 0, y = 0, row = 0;
  return { kind: 'boards' as const, boards: d.map(k => { if (x && x + k.w > width) { x = 0; y += row + 64; row = 0; } const b = { x, y, w: k.w, h: k.h, svg: k.svg, name: k.title || undefined }; x += k.w + 44; row = Math.max(row, k.h); return b; }) };
}

/** Name cards: what a program says about itself. */
export const about = (v: Version | undefined): [string, string][] => { if (!v) return []; const f = v.FileVersion ?? v['#'], p = v.ProductVersion, l: [string, string][] = []; const put = (k: string, s?: string) => { if (s?.trim()) l.push([k, s.trim()]); }; if (v.FileDescription && v.ProductName && v.FileDescription !== v.ProductName) put('Description', v.FileDescription); put('Version', p && /\d/.test(p) ? p.replace(/, ?/g, '.') : f?.replace(/, ?/g, '.')); put('Company', v.CompanyName); put('Copyright', v.LegalCopyright?.replace(/\(c\)/gi, '©').replace(/© ?©/, '©')); put('Comments', v.Comments); return l; };
export { size };

/** 32-bit .res: headers and data in a row. 16-bit .res: the older shape. */
export function resFile(b: Bytes): Res[] {
  const out: Res[] = [], r = new Reader(b); const wide = b[0] === 0 && b[4] === 0x20;
  if (wide) { while (r.left >= 16 && out.length < 20000) { const from = r.pos, n = r.u32(), h = r.u32(); if (h < 16 || h > 4096) break; const type = nameOr(r, true) , name = nameOr(r, true); r.align(4); r.skip(6); const lang = r.u16(); r.seek(from + h); if (n || type) out.push({ type, name, lang, data: r.bytes(n), wide: true }); r.align(4); } }
  else while (r.left >= 10 && out.length < 20000) { const type = nameOr(r, false), name = nameOr(r, false); r.skip(2); const n = r.u32(); if (n > r.left) break; out.push({ type, name, lang: 0, data: r.bytes(n), wide: false }); }
  if (!out.some(x => x.data.length)) throw new Error('nothing inside'); return out;
}
