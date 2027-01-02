// Interleaf documents in the written-out form: fonts, classes of paragraphs, then the text with its marks. Drawings sit in round brackets.
import type { Blobby, Input, Opened } from '../../core/types.ts';
import { decodeText, esc } from '../../core/bytes.ts';

type Item = { k: string; a: string[]; kids: Item[]; text?: Para[] };
type Bit = { t: string; font: string } | { tab: 1 } | { br: 1 } | { frame: Item; w: number; h: number };
interface Para { cls: string; at: Map<string, string>; bits: Bit[] }
interface Font { face: string; size: number; bold: boolean; italic: boolean }
const CODES: Record<string, string> = { '04': '\u2002', '0a': '\n', '1e': '-', '1f': '–', '7f': '“', a0: '\u00a0' };
const clean = (s: string) => s.replace(/<#([0-9a-f]{2})>/gi, (_, h: string) => CODES[h.toLowerCase()] ?? (parseInt(h, 16) < 32 ? '' : String.fromCharCode(parseInt(h, 16))));
const inches = (s: string | undefined) => { const n = parseFloat(s ?? ''); return !isFinite(n) ? undefined : /cm/i.test(s!) ? n / 2.54 : /mm/i.test(s!) ? n / 25.4 : /point/i.test(s!) ? n / 72 : /pica/i.test(s!) ? n / 6 : n; };
const bare = (s: string) => clean(s.trim().replace(/^"|"$/g, ''));

class Scan {
  i = 0; deep = 0; s: string; constructor(s: string) { this.s = s; }
  /** A mark from "<" to its ">", with the drawing it may hold. */
  mark(): { name: string; at: Map<string, string>; list: string[]; draw?: Item } {
    const { s } = this; let word = '', draw: Item | undefined; const parts: string[] = []; this.i++;
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === '>') { this.i++; break; }
      if (c === '"') { let e = this.i + 1; while (e < s.length && s[e] !== '"') e += s[e] === '\\' ? 2 : 1; word += s.slice(this.i, e + 1); this.i = e + 1; continue; }
      if (c === ',') { parts.push(word); word = ''; this.i++; continue; }
      if (c === '(' && /^\s*V\d+\s*$/.test(parts[parts.length - 1]?.split('=').pop() ?? '')) { draw = this.item(); continue; }
      if (c === '<' && s[this.i + 1] === '#') { const e = s.indexOf('>', this.i); word += s.slice(this.i, e + 1); this.i = e < 0 ? s.length : e + 1; continue; }
      word += c; this.i++;
    }
    parts.push(word); const at = new Map<string, string>(); for (const p of parts.slice(1)) { const q = p.indexOf('='); if (q > 0 && !p.trim().startsWith('"')) at.set(p.slice(0, q).trim(), p.slice(q + 1).replace(/\s+/g, ' ').trim()); }
    return { name: bare(parts[0]), at, list: parts.slice(1).map(p => p.trim()), draw };
  }
  item(): Item {
    const { s } = this, o: Item = { k: '', a: [], kids: [] }; let w = ''; this.i++; if (++this.deep > 200) throw new Error('This file is damaged.');
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === ')') { this.i++; break; }
      if (c === '\\') { const m = /^[0-7]{3}/.exec(s.slice(this.i + 1, this.i + 4)); w += m ? String.fromCharCode(parseInt(m[0], 8)) : s[this.i + 1] ?? ''; this.i += m ? 4 : 2; continue; }
      if (c === '(') { o.kids.push(this.item()); continue; }
      if (c === ',') { o.a.push(w); w = ''; this.i++; continue; }
      if (c === '<') { o.text = this.flow(true); continue; }
      if (c === '\n') { this.i++; while (s[this.i] === ' ') this.i++; continue; }
      if (c === ' ' && !w) { this.i++; continue; } w += c; this.i++;
    }
    o.a.push(w); o.k = o.a.shift() ?? ''; this.deep--; return o;
  }
  /** Paragraphs, until the end of the file or of the box they stand in. */
  flow(box = false): Para[] {
    const { s } = this, out: Para[] = []; let p: Para = { cls: '', at: new Map(), bits: [] }, font = '', buf = '', quiet = 0;
    const put = () => { if (buf && !quiet) p.bits.push({ t: buf, font }); buf = ''; }, end = () => { put(); if (p.bits.length) out.push(p); p = { cls: p.cls, at: p.at, bits: [] }; font = ''; };
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === '\n') { if (s[this.i + 1] === '\n') { if (buf.trim() || p.bits.length) end(); this.i += 2; } else this.i++; continue; }
      if (c !== '<') { buf += c; this.i++; continue; }
      if (s[this.i + 1] === '<') { buf += '<'; this.i += 2; continue; }
      const code = /^<#([0-9a-f]{2})>/i.exec(s.slice(this.i, this.i + 5)); if (code) { const t = clean(code[0]); if (t === '\n') { put(); p.bits.push({ br: 1 }); } else buf += t; this.i += 5; continue; }
      const top = this.i < 2 || s[this.i - 1] === '\n' && (s[this.i - 2] === '\n' || s[this.i - 2] === '>' || s[this.i - 2] === ','), m = this.mark(), n = m.name;
      if (n === 'End Text') { if (box) break; continue; }
      if (/^F\d+(@|$)/.test(n)) { put(); font = n.split('@')[0]; if (font === 'F0') font = ''; }
      else if (n === 'Tab' || n === 'Tab-' || /^Tab\W/.test(n)) { put(); p.bits.push({ tab: 1 }); } else if (n === 'SP') buf = buf.replace(/ ?$/, ' '); else if (n === 'SR' || n === 'FJ') { /* a line that the program ended */ } else if (n === 'HR') { put(); p.bits.push({ br: 1 }); }
      else if (n === 'Autonum') { const v = m.at.get('Value'); if (v) buf += bare(v); } else if (n === 'End Sub') { /* */ } else if (n === '|' || n === 'Index' || n === 'Ref' || n[0] === '!') { /* page marks, the index, settings */ }
      else if (n === 'Frame') { put(); if (m.draw) p.bits.push({ frame: m.draw, w: inches(m.at.get('Width')) ?? 0, h: inches(m.at.get('Height')) ?? 0 }); }
      else if (/(Header|Footer)$/.test(n) && m.at.has('Frame')) { /* the same on every page */ }
      else if (m.at.get('Subcomponent') === 'yes') { /* a part inside the paragraph */ }
      else if (top) { end(); p = { cls: n, at: m.at, bits: [] }; }
    }
    end(); return out;
  }
}

export async function open(input: Input): Promise<Opened> {
  const src = decodeText(input.bytes).replace(/\r\n?/g, '\n'); if (!/^\s*<!OPS, *Version/.test(src)) throw new Error('not an Interleaf document');
  const fonts = new Map<string, Font>(), classes = new Map<string, Map<string, string>>(), version = /^\s*<!OPS, *Version *= *([\d.]+)/.exec(src)![1];
  const sc = new Scan(src), stop = src.indexOf('\n<!End Declarations>'); let body = 0;
  while (sc.i < src.length) { // settings come first, in newer versions with the words that new paragraphs start with
    while (/\s/.test(src[sc.i] ?? '')) sc.i++; if (stop > sc.i) { const e = src.indexOf('\n<!', sc.i - 1); if (e >= 0) sc.i = e + 1; } if (src[sc.i] !== '<' || src[sc.i + 1] !== '!') break; const m = sc.mark(); body = sc.i;
    if (m.name === '!Font Definitions') for (const [k, v] of m.at) { const q = /^(.*?) ([\d.]+)\b(.*)$/.exec(v); fonts.set(k, { face: q?.[1] ?? v, size: q ? +q[2] : 10, bold: /bold/i.test(v), italic: /italic|oblique/i.test(v) }); }
    else if (m.name === '!Class' && m.list[0]) classes.set(bare(m.list[0]), m.at); else if (m.name === '!End Declarations') break;
  }
  sc.i = body; const paras = sc.flow(); if (!paras.length) throw new Error('This document has no text.');
  const images: Record<string, Blobby> = {}; let drawn = 0;
  const css = (k: string) => { const f = fonts.get(k.split('@')[0]); if (!f) return ''; const g = /courier|typewriter|mono/i.test(f.face) ? 'ui-monospace,Menlo,Courier New,monospace' : /helvet|swiss|sans|univers|arial/i.test(f.face) ? 'Helvetica,Arial,sans-serif' : 'Times New Roman,Times,serif'; return `font-family:${g};font-size:${f.size}pt;font-weight:${f.bold ? 700 : 400};font-style:${f.italic ? 'italic' : 'normal'}`; };
  const get = (p: Para, k: string) => p.at.get(k) ?? classes.get(p.cls)?.get(k), words = (p: Para) => p.bits.map(b => 't' in b ? b.t : 'tab' in b ? '\t' : '').join('');
  /** A drawing: lines and words. Edges that the program does not show have a flag. */
  const svg = (f: Item, w: number, h: number) => {
    let o = '', lines = 0, big = w, tall = h; const n = (s: string) => { const v = +s; return isFinite(v) && Math.abs(v) < 200 ? v : 0; }, say = (x: number, y: number, t: string, font: Font | undefined, a = 'start') => { const z = (font?.size ?? 10) / 72; o += `<text x="${x}" y="${y}" font-size="${z}" text-anchor="${a}" font-family="${/helv|swiss/i.test(font?.face ?? '') ? 'Helvetica,Arial,sans-serif' : 'Times New Roman,serif'}"${font?.bold ? ' font-weight="700"' : ''}${font?.italic ? ' font-style="italic"' : ''}>${esc(t)}</text>`; tall = Math.max(tall, y + z / 3); };
    const walk = (i: Item, deep: number) => {
      if (/^v\d/.test(i.k) && i.a.length >= 6) { const [, flag, a, b, c, d, , weight] = i.a; if (!(+flag & 32)) { o += `<line x1="${n(a)}" y1="${n(b)}" x2="${n(c)}" y2="${n(d)}" stroke-width="${Math.max(.008, Math.min(8, +weight || 0) * .012)}"/>`; lines++; big = Math.max(big, n(a), n(c)); tall = Math.max(tall, n(b), n(d)); } }
      else if (/^t\d/.test(i.k) && i.a.length >= 8) { const A = i.k === 't14' ? [...i.a.slice(1, 3), ...i.a.slice(3, 6), '', ...i.a.slice(10)] : i.a, face = A[6].toLowerCase(), t = A.slice(7).join(',').replace(/\u00a0/g, ''), q = /(\d+)([bi]*)$/.exec(face); if (t) say(n(A[2]), n(A[3]), t, { face: /tim/.test(face) ? 'Times' : 'Helvetica', size: q ? +q[1] : 10, bold: /b/.test(q?.[2] ?? ''), italic: /i/.test(q?.[2] ?? '') }, ['start', 'middle', 'end'][+A[4]] ?? 'start'); }
      else if (i.text) { let y = n(i.a[3]); for (const p of i.text) { const font = fonts.get((get(p, 'Font') ?? '').split('@')[0]), side = get(p, 'Alignment'), W = n(i.a[4]); say(n(i.a[2]) + (side === 'Right' ? W : side === 'Center' ? W / 2 : 0), y, words(p), font, side === 'Right' ? 'end' : side === 'Center' ? 'middle' : 'start'); y += (font?.size ?? 10) / 60; } }
      if (deep < 200) for (const k of i.kids) walk(k, deep + 1);
    }; walk(f, 0); return o && big > 0 && tall > 0 ? { code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-.02} ${-.02} ${big + .04} ${tall + .04}" width="${(big + .04) * 96}" height="${(tall + .04) * 96}" fill="none" stroke="#111" stroke-linecap="round"><style>text{fill:#111;stroke:none}</style>${o}</svg>`, lines, wide: big } : undefined;
  };
  const html = (p: Para) => {
    const num = (k: string) => inches(get(p, k)), base = get(p, 'Font') ?? '', left = num('Left Margin') ?? 0, first = num('First Indent') ?? 0, side = get(p, 'Alignment'), size = (fonts.get(base.split('@')[0])?.size ?? 10) / 72;
    const stops = (k: string) => { const o: number[] = []; for (const w of (get(p, k) ?? '').replace(/[a-z]+$/i, '').split('/')) { const m = /^\s*(-?[\d.]+)(?:\*(\d+))?/.exec(w); if (m) for (let i = 1; i <= Math.min(40, +(m[2] ?? 1)); i++) o.push(+m[1] * i); } return o; }, L = stops('Left Tab'), R = stops('Right Tab');
    let out = '', line = '', from = first, len = 0; const text = (b: { t: string; font: string }) => { const t = esc(/^symbol/i.test(fonts.get((b.font || base).split('@')[0])?.face ?? '') ? b.t.replace(/[wno]/g, '•') : b.t); return b.font && b.font !== base && css(b.font) ? `<span style="${css(b.font)}">${t}</span>` : t; };
    for (const b of p.bits) {
      if ('br' in b) { out += line + '<br>'; line = ''; from = 0; len = 0; }
      else if ('tab' in b) { const end = from + len * size * .48, l = Math.min(...L.filter(x => x > end - .05 && x > from + .02)), r = Math.min(...R.filter(x => x > end + .1)); if (r < l && r > 3) { out += line + ' <span style="float:right;margin-left:1em">'; line = ''; const rest = p.bits.slice(p.bits.indexOf(b) + 1); for (const q of rest) { if ('br' in q) break; if ('t' in q) out += text(q); } out += '</span>'; const stop = rest.findIndex(q => 'br' in q); if (stop < 0) break; p = { ...p, bits: rest.slice(stop + 1) }; out += '<br>' + html({ ...p, cls: '', at: new Map([...(classes.get(p.cls) ?? []), ...p.at, ['Left Margin', '0 inches'], ['First Indent', '0 inches']]) }).replace(/^<p[^>]*>|<\/p>$/g, ''); return wrap(out); }
        if (isFinite(l)) { out += `<span style="display:inline-block;min-width:${(l - from).toFixed(3)}in;text-indent:0">${line || '&nbsp;'}</span>`; from = l; } else { out += line + '\u2003'; from = end + .3; } line = ''; len = 0; }
      else if ('frame' in b) { const d = svg(b.frame, b.w, b.h); if (d) { const k = 'd' + drawn++; images[k] = { type: 'image/svg+xml', data: new TextEncoder().encode(d.code) }; line += `<img src="img:${k}" alt="" style="max-width:100%;vertical-align:middle">`; len = 0; } }
      else { line += text(b); len += b.t.length; }
    }
    out += line; return wrap(out);
    function wrap(x: string) { const big = fonts.get(base.split('@')[0]); return `<p style="margin:${Math.min(.8, num('Top Margin') ?? 0)}in 0 ${Math.max(num('Bottom Margin') ?? .08, 0)}in ${Math.max(0, left)}in;text-indent:${left + first < 0 ? 0 : first}in;text-align:${side === 'Right' ? 'right' : side === 'Center' ? 'center' : 'left'};${css(base)};line-height:${big && big.size > 14 ? 1.2 : 1.35}">${x}</p>`; }
  };
  const list = paras.map(html), title = paras.find(p => /title|^section$|head/i.test(p.cls) && words(p).trim());
  return { view: { kind: 'doc', html: list.join('\n'), images }, facts: { Title: title ? words(title).trim().slice(0, 120) : undefined, Made: `Interleaf ${version}`, Paragraphs: paras.length, Drawings: drawn ? `${drawn}, as lines and words` : undefined, Numbers: /<Autonum,(?![^>]*Value)/.test(src) ? 'some are worked out by the program and are not in the file' : undefined } };
}
