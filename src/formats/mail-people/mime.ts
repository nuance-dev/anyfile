// Internet mail, as it travels: headers, parts within parts, and the many ways of writing eight bits in seven.
import { ascii, esc, size } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { b64, base64Size, bytesOf, decode, raw, unb64, unqp, words } from './text.ts';

export interface File { path: string; size: number; data(): Bytes; cid?: string; type?: string }
export interface Letter { from?: string; to?: string; cc?: string; subject?: string; date?: string; html?: string; text?: string; files: File[]; note?: string }
type Head = Map<string, string>;
interface Part { head: Head; body: string; type: string; param: Record<string, string> }

export function heads(s: string): Head { const h: Head = new Map(); for (const l of s.replace(/\r\n?/g, '\n').replace(/\n[ \t]+/g, ' ').split('\n')) { const i = l.indexOf(':'); if (i < 1 || /\s/.test(l.slice(0, i).trim())) continue; const k = l.slice(0, i).trim().toLowerCase(), v = l.slice(i + 1).trim(), was = h.get(k); h.set(k, was && /^(to|cc)$/.test(k) ? `${was}, ${v}` : was ?? v); } return h; }
/** Content-Type and friends, with split and foreign names put back together (RFC 2231). */
function params(v = ''): [string, Record<string, string>] {
  const p: Record<string, string> = {}, parts: Record<string, [number, string, boolean][]> = {}, main = v.split(';')[0].trim().toLowerCase();
  for (const m of v.slice(main.length).matchAll(/;?\s*([\w!#$&+\-^`{}|~.*]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g)) { const k = m[1].toLowerCase(), x = m[2]?.replace(/\\(["\\])/g, '$1') ?? m[3].trim(), s = /^([^*]+)(?:\*(\d+))?(\*)?$/.exec(k); if (s && (s[2] || s[3])) (parts[s[1]] ??= []).push([+(s[2] ?? 0), x, !!s[3]]); else p[k] ??= x; }
  for (const k in parts) { const l = parts[k].sort((a, b) => a[0] - b[0]), cs = l[0][2] ? /^([^']*)'[^']*'/.exec(l[0][1]) : null; let s = ''; l.forEach(([, x, e], i) => { if (!i && cs) x = x.slice(cs[0].length); s += e ? x.replace(/%([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : x; }); p[k] = cs ? decode(raw(s), cs[1]) : s; }
  return [main, p];
}
function part(s: string): Part { const m = /^\r?\n|\r?\n\r?\n|\r\r/.exec(s), at = m ? m.index : s.length, head = heads(s.slice(0, at)), [type, param] = params(head.get('content-type')); return { head, body: m ? s.slice(at + m[0].length) : '', type: type.includes('/') ? type : 'text/plain', param }; }
function split(p: Part): string[] {
  let b = p.param.boundary; if (!b) { const m = /^--([^\r\n]+)\r?\n/m.exec(p.body); if (!m) return []; b = m[1]; } const out: string[] = [], body = '\n' + p.body, mark = `\n--${b}`; let i = body.indexOf(mark);
  while (i >= 0 && out.length < 5000) { let a = i + mark.length; if (body.startsWith('--', a)) break; const nl = body.indexOf('\n', a); if (nl < 0) break; a = nl + 1; i = body.indexOf(mark, nl); out.push(body.slice(a, i < 0 ? undefined : i).replace(/\r$/, '')); } return out;
}
const bytes = (p: Part): Uint8Array => { const e = (p.head.get('content-transfer-encoding') ?? '').toLowerCase(); return e.includes('base64') ? unb64(p.body) : e.includes('quoted') ? unqp(p.body) : /uue/.test(e) ? uu(p.body)[0]?.data() ?? raw(p.body) : raw(p.body); };
const paras = (s: string) => `<div>${esc(s).replace(/\r?\n/g, '<br>')}</div>`;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'text/plain': 'txt', 'text/html': 'html', 'text/calendar': 'ics', 'application/pdf': 'pdf', 'message/rfc822': 'eml', 'text/vcard': 'vcf', 'text/x-vcard': 'vcf', 'application/zip': 'zip', 'text/directory': 'vcf', 'application/ms-tnef': 'dat' };
export const extOf = (type = '') => EXT[type.toLowerCase()] ?? (/^[a-z]+\/(x-)?([a-z\d]{2,5})$/i.exec(type)?.[2] ?? 'bin').toLowerCase();

/** Files written into the text itself, as was done before MIME. */
function uu(s: string): (File & { at: number; end: number })[] {
  const out: (File & { at: number; end: number })[] = [];
  for (const m of s.matchAll(/^begin [0-7]{3,4} (.+?)\r?\n([\s\S]*?)^end\s*$/gm)) { const b: number[] = []; for (const l of m[2].split(/\r?\n/)) { const n = l.charCodeAt(0) - 32 & 63; if (!l || !n) continue; const c = (i: number) => (l.charCodeAt(i) || 32) - 32 & 63; let k = 0; for (let i = 1; k < n; i += 4) { const v = c(i) << 18 | c(i + 1) << 12 | c(i + 2) << 6 | c(i + 3); for (let j = 16; j >= 0 && k < n; j -= 8, k++) b.push(v >> j & 255); } } const d = Uint8Array.from(b); out.push({ path: m[1].trim(), size: d.length, data: () => d, at: m.index, end: m.index + m[0].length }); }
  return out;
}
/** The letter inside an S/MIME envelope that is signed but not locked. */
function signed(b: Bytes): Bytes | null {
  const der = (p: number, end: number, d: number, out: Bytes[]): number => {   // collects octet strings; copes with lengths left open
    while (p < end - 1) { const t = b[p++]; if (!t && !b[p]) return p + 1; let n = b[p++], open = false; if (n === 128) open = true; else if (n > 128) { let k = n & 127; if (k > 4) return end; n = 0; while (k--) n = n * 256 + b[p++]; } const stop = open ? end : Math.min(end, p + n); if (t === 4) out.push(b.subarray(p, stop)); if (t & 32 && d < 12) { const q = der(p, stop, d + 1, out); p = open ? q : stop; } else p = stop; } return p;
  };
  const OID = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01]; let at = -1; for (let i = 0; i < Math.min(b.length - 9, 400) && at < 0; i++) if (OID.every((x, k) => b[i + k] === x)) at = i + 9; if (at < 0 || b[at] !== 0xa0) return null;
  const l = b[at + 1]; let p = at + 2, end = b.length; if (l > 128) { let n = 0; for (let k = l & 127; k--;) n = n * 256 + b[p++]; end = Math.min(end, p + n); } else if (l < 128) end = p + l; const out: Bytes[] = []; der(p, end, 0, out); if (!out.length) return null; const n = out.reduce((a, x) => a + x.length, 0), r = new Uint8Array(n); let k = 0; for (const x of out) { r.set(x, k); k += x.length; } return r;
}

export function parse(b: Bytes): Letter {
  let s = ascii(b[0] === 0xff && b[1] === 0xfe || b[0] === 0xfe && b[1] === 0xff ? bytesOf(decode(b)) : b[0] === 0xef && b[1] === 0xbb ? b.subarray(3) : b).replace(/^(\s*\r?\n)+/, ''); if (/^>?From [^\n]*\n/.test(s)) s = s.slice(s.indexOf('\n') + 1);
  const top = part(s), files: File[] = []; let html = '', text = '', note = '';
  const file = (p: Part, name?: string) => { let d: Bytes | null = null; const cid = p.head.get('content-id')?.replace(/^<|>$/g, ''), n = name || words(params(p.head.get('content-disposition'))[1].filename ?? p.param.name ?? ''), got = () => d ??= bytes(p), e = /base64/i.test(p.head.get('content-transfer-encoding') ?? ''); files.push({ path: n || `${p.type.startsWith('image/') ? 'Picture' : p.type === 'message/rfc822' ? words(heads(p.body.slice(0, 20000)).get('subject') ?? 'Message') : 'File'}.${extOf(p.type)}`, size: e ? base64Size(p.body) : got().length, data: got, cid, type: p.type }); };
  const walk = (p: Part, d: number) => {
    const kind = p.type, disp = (p.head.get('content-disposition') ?? '').toLowerCase(), named = /filename|name\s*=/i.test(`${p.head.get('content-disposition') ?? ''} ${p.head.get('content-type') ?? ''}`);
    if (kind.startsWith('multipart/') && d < 20) {
      const kids = split(p).map(part); if (kids.length) {
        if (kind === 'multipart/alternative') { const best = [...kids].reverse().find(k => /^(text\/html|multipart\/(related|mixed))/.test(k.type)) ?? kids.find(k => k.type.startsWith('multipart/')) ?? kids.find(k => k.type.startsWith('text/')), keep = text; if (best) walk(best, d + 1); for (const k of kids) if (k !== best) { if (/^text\/(plain|enriched)$/.test(k.type)) { if (!text || text === keep) text = keep + decode(bytes(k), k.param.charset); } else if (!/^text\/(html|x-amp)/.test(k.type)) walk(k, d + 1); } return; }
        if (kind === 'multipart/encrypted') note = 'This message is encrypted.'; for (const k of kids) { if (/pgp-signature|pkcs7-signature|pgp-encrypted/.test(k.type)) continue; walk(k, d + 1); } return;
      }
    }
    if (/^application\/(x-)?pkcs7-mime/.test(kind)) { const inner = /enveloped/i.test(p.param['smime-type'] ?? '') ? null : signed(bytes(p)); if (inner && d < 20) return walk(part(ascii(inner)), d + 1); note = 'This message is encrypted.'; return file(p); }
    if (/^text\/(plain|html|enriched)$/.test(kind) && !disp.startsWith('attachment') && !(named && disp.startsWith('inline') && (html || text))) {
      let t = decode(bytes(p), p.param.charset); if (kind === 'text/html') { html += html ? `<hr>${t}` : text ? paras(text) + t : t; return; }
      if (kind === 'text/enriched') t = t.replace(/<(\/?)(bold|italic|underline|fixed|smaller|bigger|center|flushleft|flushright|indent|excerpt|param|color|fontfamily)>/gi, '').replace(/\r?\n(\r?\n)?/g, (_, x) => x ?? ' ');
      if (/flowed/i.test(p.param.format ?? '')) t = flowed(t, /yes/i.test(p.param.delsp ?? '')); const u = uu(t); for (const f of u.reverse()) { t = t.slice(0, f.at) + t.slice(f.end); files.push(f); }
      if (html) html += paras(t); else text += (text ? '\n\n' : '') + t; return;
    }
    if (kind === 'message/delivery-status' || kind === 'text/rfc822-headers') { if (!html) text += `\n\n${p.body}`; return; } file(p);
  };
  walk(top, 0); const h = (k: string) => { const v = top.head.get(k); return v === undefined ? undefined : words(v).trim(); };
  return { from: h('from') ?? h('sender'), to: h('to') ?? h('newsgroups'), cc: h('cc'), subject: h('subject'), date: h('date'), html: html || undefined, text: text || undefined, files, note };
}
function flowed(t: string, del: boolean) { const o: string[] = []; let open = false; for (const l of t.split(/\r?\n/)) { const q = /^>+/.exec(l)?.[0].length ?? 0, x = l.slice(q).replace(/^ /, ''), was = o.at(-1), wq = was === undefined ? 0 : /^>+/.exec(was)?.[0].length ?? 0; if (open && was !== undefined && wq === q && x !== '-- ') o[o.length - 1] = was + x; else o.push((q ? '>'.repeat(q) + ' ' : '') + x); open = l.endsWith(' ') && x !== '-- '; if (open && del) o[o.length - 1] = o[o.length - 1].slice(0, -1); } return o.join('\n'); }

export function show(l: Letter, facts: Opened['facts'] = {}): Opened {
  const names = new Map<string, File>(), by = new Map<string, File>();
  const next = new Map<string, number>();
  for (const f of l.files) {
    const leaf = f.path.split(/[\\/]/).pop()!.trim() || 'File';
    let n = leaf, i = next.get(leaf) ?? 2;
    while (names.has(n)) n = leaf.replace(/(\.[^.]*)?$/, ` ${i++}$1`);
    next.set(leaf, i); names.set(n, f); if (f.cid) by.set(f.cid.toLowerCase(), f);
  }
  if (l.html && names.size) l = { ...l, html: l.html.replace(/(<img\b[^>]{0,2000}?\ssrc\s*=\s*)(?:"([^":\/]{1,200})"|'([^':\/]{1,200})'|([^\s"':\/>]{1,200}))/gi, (m, a: string, x?: string, y?: string, z?: string) => names.has(x ?? y ?? z ?? '') ? `${a}"cid:${x ?? y ?? z}"` : m) };
  const used = (l.html ?? '').toLowerCase(), seen = (f: File, n: string) => !!f.cid && used.includes(`cid:${f.cid.toLowerCase()}`) || used.includes(`cid:${n.toLowerCase()}`), text = l.text ?? (l.html ? undefined : l.note), files = [...names].filter(([n, f]) => !seen(f, n));
  if (!l.from && !l.subject && !l.html && !l.text?.trim() && !l.files.length) throw new Error('This message is empty.');
  return { view: { kind: 'mail', from: l.from, to: l.to, subject: l.subject, date: l.date, html: l.html, text, attachments: files.map(([path, f]) => ({ path, size: f.size })) }, facts: { Copy: l.cc, Attachments: files.length || undefined, Size: files.length ? size(files.reduce((a, [, f]) => a + f.size, 0)) : undefined, Note: l.html || l.text ? l.note || undefined : undefined, ...facts }, read: p => { const f = names.get(p) ?? by.get(p.toLowerCase()) ?? l.files.find(x => x.path === p); if (!f) throw new Error('That file is not in the message.'); return f.data().slice(); } };
}

/** A letter kept in some other form, written out as ordinary mail so it can be opened, dragged out and read anywhere. */
export function write(l: Letter): Uint8Array {
  const w = (s = '') => { s = s.replace(/[\r\n\0]+/g, ' '); return /^[\x20-\x7e]*$/.test(s) ? s : s.replace(/[^\s<>,"]*[^\x20-\x7e][^<>,"]*/g, x => { const r = [...x.trimEnd()], o: string[] = []; for (let i = 0; i < r.length; i += 14) o.push(`=?utf-8?B?${b64(bytesOf(r.slice(i, i + 14).join('')))}?=`); return o.join(' ') + (/\s$/.test(x) ? ' ' : ''); }); }, wrap = (s: string) => s.replace(/.{76}/g, '$&\r\n');
  const B = 'part-7f3a91c2', out = [`From: ${w(l.from)}`, `To: ${w(l.to)}`]; if (l.cc) out.push(`Cc: ${w(l.cc)}`); out.push(`Subject: ${w(l.subject)}`); if (l.date) out.push(`Date: ${w(l.date)}`); out.push('MIME-Version: 1.0'); const body = (t: string, s: string) => `Content-Type: ${t}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(bytesOf(s)))}`, main = l.html ? body('text/html', l.html) : body('text/plain', l.text ?? l.note ?? '');
  if (!l.files.length) return bytesOf(out.join('\r\n') + '\r\n' + main); out.push(`Content-Type: multipart/mixed; boundary="${B}"`, '', `--${B}`, main);
  for (const f of l.files) { const n = f.path.replace(/["\r\n]/g, ''), star = /^[\x20-\x7e]*$/.test(n) ? `filename="${n}"` : `filename*=utf-8''${encodeURIComponent(n)}`; let d: Bytes; try { d = f.data(); } catch { continue; } out.push(`--${B}`, `Content-Type: ${/\.eml$/i.test(n) ? 'application/octet-stream' : f.type || 'application/octet-stream'}`, `Content-Disposition: attachment; ${star}`, ...(f.cid ? [`Content-ID: <${f.cid}>`] : []), 'Content-Transfer-Encoding: base64', '', wrap(b64(d))); }
  return bytesOf([...out, `--${B}--`, ''].join('\r\n'));
}
