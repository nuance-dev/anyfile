// Word processors that wrote their marks into plain text: Text602 and Ami Pro.
import { ascii } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { all, keyb, latin2, win } from './code.ts';
import { Flow, type Ink, type Para } from './flow.ts';

export function t602(b: Bytes): Opened {
  let p = 0, code = keyb, right = 75, left = 0; const out = new Flow(), edge: { [k: string]: string } = {}, z = b.indexOf(26), end = z < 0 ? b.length : z; if (b.indexOf(0) >= 0 && b.indexOf(0) < end) throw new Error('not Text602');
  while (p < end && b[p] === 0x40) { let e = b.indexOf(10, p); if (e < 0) e = end; const l = all(b.subarray(p, e), code).replace(/\r$/, ''), k = l.slice(1, 3), v = l.slice(4); if (k === 'CT') { if (v.trim() === '1') code = latin2; } else if (k === 'LM') left = parseInt(v) || 0; else if (k === 'RM') right = parseInt(v) || 75; else if (k === 'HE' || k === 'FO') edge[k] = v; p = e + 1; }
  const say = (f: Flow, t: Bytes) => { let run = ''; const flush = () => { if (run) { f.text(run); run = ''; } }, flip = (k: keyof Ink, v: unknown = true) => { flush(); f.set({ [k]: f.ink[k] ? undefined : v }); }; for (const c of t) { if (c >= 32 && c !== 0xad && c !== 0xfe) run += code(c); else if (c === 0xad) run += '\u00ad'; else if (c === 9) run += '\t'; else if (c === 2) flip('b'); else if (c === 4) flip('i'); else if (c === 0x13) flip('u'); else if (c === 0x0f) flip('b'); else if (c === 0x14) flip('pos', 'super'); else if (c === 0x16) flip('pos', 'sub'); else if (c === 0x10 || c === 0x1d) flip('size', c === 0x10 ? 14 : 20); } flush(); };
  if (edge.HE?.trim()) { const h = new Flow(out); h.text(edge.HE).end(); out.aside(h, 'top'); }
  let start = p; for (let i = p; i <= end; i++) { const c = i < end ? b[i] : 10; if (c !== 10 && c !== 12) continue; if (i === end && start >= end) break; let e = i; while (e > start && (b[e - 1] === 13 || b[e - 1] === 0x8d)) e--; const line = b.subarray(start, e); start = i + 1; if (line[0] === 46 && line.length > 1) { const d = ascii(line).toUpperCase(); if (/^\.(PA|\.)/.test(d)) { if (d.startsWith('.PA')) out.rule('page'); continue; } if (/^\.(HE|FO|PN|LH|LM|RM|TM|BM|PL|CP|CT|OP|EP|AP|IP|PI|PO|MT|MB)\b/.test(d)) continue; } say(out, line); out.end(); if (c === 12) out.rule('page'); }
  if (edge.FO?.trim()) { const h = new Flow(out); h.text(edge.FO).end(); out.aside(h, 'end'); } return out.view({ mono: true, width: Math.min(132, Math.max(right, 60) + Math.min(left, 10)) });
}

interface Look { ink: Ink; para: Para; num?: string }
const colour = (v: number) => `#${[v & 255, v >> 8 & 255, v >> 16 & 255].map(x => x.toString(16).padStart(2, '0')).join('')}`;
export function amipro(b: Bytes): Opened {
  const src = all(b, win).replace(/\r\n?/g, '\n'); if (!/^\s*\[ver\]/.test(src)) throw new Error('not Ami Pro'); const cut = src.indexOf('\n[edoc]'), head = cut < 0 ? src : src.slice(0, cut), looks = new Map<string, Look>(), out = new Flow(), counts = new Map<string, number>();
  const chunks = head.split(/^(?=\s*\[tag\])/m).slice(1); for (const c of chunks) {
    const l = c.split(/^\s*\[(?:lay|elay)\]/m)[0].split('\n').map(x => x.trim()), sec = (n: string) => { const i = l.indexOf(`[${n}]`); if (i < 0) return []; const o: string[] = []; for (let k = i + 1; k < l.length && !/^\[\w+\]$/.test(l[k]); k++) o.push(l[k]); return o; }, f = sec('fnt'), a = sec('algn').map(Number), s = sec('spc').map(Number), sp = sec('spec'), flag = +f[3] || 0, al = a[0] || 0, name = l[1] ?? '';
    looks.set(name, { ink: { font: f[0], size: +f[1] / 20 || 12, color: colour(+f[2] || 0), b: !!(flag & 1), i: !!(flag & 2), u: flag & 64 ? 'double' : !!(flag & 12), caps: !!(flag & 16) }, para: { align: al & 2 ? 'right' : al & 4 ? 'center' : al & 8 ? 'justify' : 'left', left: ((a[2] || 0) + (a[4] || 0)) / 20, first: ((a[3] || 0) - (a[4] || 0)) / 20, right: (a[5] || 0) / 20, line: s[0] & 2 ? 1.5 : s[0] & 4 ? 2 : 1, before: (s[3] || 0) / 20, after: (s[4] || 0) / 20, h: heading(name) }, num: sp[1] === '1' && sp[2] ? sp[2] : undefined });
  }
  const lines = src.slice(cut + 8).split('\n'), body: string[] = []; for (const l of lines) { if (/^\[(Embedded|embedded|Lotus|graph)/.test(l) || l === '>') break; body.push(l); }
  const plain = looks.get('Body Text') ?? { ink: { size: 12 }, para: {} };
  const para = (t: string, f: Flow, base: Look, name: string) => {
    let look = base, p: Para = { ...look.para }, at = 0; const own = /^@([^@\n]+)@/.exec(t); if (own && looks.has(own[1])) { look = looks.get(own[1])!; name = own[1]; p = { ...look.para }; at = own[0].length; } f.ink = { ...look.ink };
    const say = (x: string) => f.text(x.replace(/@@/g, '@')), re = /<<|<([^>]*)>/g; re.lastIndex = at; let m: RegExpExecArray | null; while ((m = re.exec(t))) { say(t.slice(at, m.index)); at = re.lastIndex; if (m[0] === '<<') { f.text('<'); continue; } const c = m[1];
      if (c === ';') f.text('>'); else if (c === '[') f.text('['); else if (c[0] === '/' && c.length === 2) f.text(win(c.charCodeAt(1) + 64 & 255)); else if (c[0] === '\\' && c.length === 2) f.text(win(c.charCodeAt(1) + 128 & 255));
      else if (c[0] === '+' || c[0] === '-') { const on = c[0] === '+'; switch (c[1]) { case '!': f.set({ b: on }); break; case '"': f.set({ i: on }); break; case '#': case '$': f.set({ u: on }); break; case ')': f.set({ u: on ? 'double' : false }); break; case '&': f.set({ pos: on ? 'super' : undefined }); break; case "'": f.set({ pos: on ? 'sub' : undefined }); break; case '%': f.set({ s: on }); break; case '@': if (on) p.align = 'left'; break; case 'A': if (on) p.align = 'right'; break; case 'B': if (on) p.align = 'center'; break; case 'C': if (on) p.align = 'justify'; break; } }
      else if (c[0] === ':') { if (c[1] === 'f') { const v = c.slice(2).split(','); if (!c.slice(2)) f.set({ size: look.ink.size, font: look.ink.font, color: look.ink.color }); else f.set({ size: +v[0] / 20 || look.ink.size, font: v[1]?.slice(1) || look.ink.font, color: v.length > 4 && v[2] !== '' ? colour(+v[2] | +v[3] << 8 | +v[4] << 16) : f.ink.color }); } else if (c[1] === 'I') { const v = c.slice(2).split(',').map(Number); p.left = ((v[0] || 0) + (v[2] || 0)) / 20; p.first = ((v[1] || 0) - (v[2] || 0)) / 20; p.right = (v[3] || 0) / 20; } else if (c[1] === 'S') p.line = c.includes('-2') ? 1.5 : c.includes('-3') ? 2 : 1; else if (c === ':p ') f.text(''); }
      else if (/^\*\d/.test(c)) f.text('•');
    } say(t.slice(at)); if (look.num) { const n = (counts.get(name) ?? 0) + 1; counts.set(name, n); const k = look.num.replace(/<\*:>/, String(n)).replace(/<\*[^>]*>/, '•').trim(); if (f.open) p.mark = k; } else if (p.h) counts.clear(); f.end(p);
  };
  // a blank line ends a paragraph; line ends inside one are only the file's own width
  let held = ''; const flush = (f: Flow) => { para(held, f, plain, 'Body Text'); held = ''; }; let some = false; for (const l of body) { if (l === '') { if (some) flush(out); else out.end({ ...plain.para }); some = false; } else { const st = /^@([^@\n]+)@/.exec(l); if (some && st && looks.has(st[1])) flush(out); held += l; some = true; } } if (some) flush(out);
  const page = /^\s*\[rght\]\s*\n\s*\d+\s*\n\s*(\d+)\s*\n\s*\d+\s*\n\s*(\d+)\s*\n\s*(\d+)/m.exec(head); return out.view({ width: page ? (+page[1] - 2880) / 20 : undefined });
}
const heading = (n: string) => { const m = /^(?:(sub)?(?:head(?:ing|er|line)?|titel|title)|überschrift)\s*(\d)?$/i.exec(n.trim()); return m ? Math.min(6, +(m[2] ?? (m[1] ? 2 : 1))) : undefined; };
