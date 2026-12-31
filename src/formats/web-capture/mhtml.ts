// A page posted as a letter: MIME parts, each with the address it came from.
import type { Bytes, Opened } from '../../core/types.ts';
import { join } from './page.ts';
import { isHtml, Store, type Item } from './store.ts';
import { when } from './warc.ts';

interface Mime { head: Map<string, string>; type: string; body: Bytes }
const latin = new TextDecoder('latin1');
const param = (s: string, k: string) => new RegExp(`(?:^|;)\\s*${k}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(s)?.slice(1).find(x => x !== undefined);
const word = (s: string) => s.replace(/\?=\s+=\?/g, '?==?').replace(/=\?([\w-]+)\?([bq])\?([^?]*)\?=/gi, (m, c, e, t) => { try { const b = e.toLowerCase() === 'b' ? Uint8Array.from(atob(t), x => x.charCodeAt(0)) : quoted(Uint8Array.from(t.replace(/_/g, ' '), (x: string) => x.charCodeAt(0))); return new TextDecoder(c).decode(b); } catch { return m; } });
const hex = (c: number) => c >= 48 && c < 58 ? c - 48 : c >= 65 && c < 71 ? c - 55 : c >= 97 && c < 103 ? c - 87 : -1;
export function quoted(b: Bytes): Uint8Array { const o = new Uint8Array(b.length); let n = 0; for (let i = 0; i < b.length; i++) { if (b[i] !== 61) { o[n++] = b[i]; continue; } let j = i + 1; while (b[j] === 32 || b[j] === 9) j++; if (b[j] === 13 && b[j + 1] === 10) { i = j + 1; continue; } if (b[j] === 10) { i = j; continue; } const h = hex(b[i + 1]), l = hex(b[i + 2]); if (h < 0 || l < 0) o[n++] = 61; else { o[n++] = h * 16 + l; i += 2; } } return o.slice(0, n); }
const B64 = new Int8Array(256).fill(-1); [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => { B64[c.charCodeAt(0)] = i; }); B64[45] = 62; B64[95] = 63;
export function base64(b: Bytes): Uint8Array { const o = new Uint8Array(Math.ceil(b.length * 3 / 4) + 3); let n = 0, v = 0, k = 0; for (let i = 0; i < b.length; i++) { const c = B64[b[i]]; if (c < 0) continue; v = v << 6 | c; if (++k === 4) { o[n++] = v >> 16; o[n++] = v >> 8; o[n++] = v; v = k = 0; } } if (k > 1) { v <<= 6 * (4 - k); o[n++] = v >> 16; if (k > 2) o[n++] = v >> 8; } return o.slice(0, n); }
const seek = (b: Bytes, s: Uint8Array, from: number) => { for (let i = b.indexOf(s[0], from); i >= 0 && i + s.length <= b.length; i = b.indexOf(s[0], i + 1)) { let k = 1; while (k < s.length && b[i + k] === s[k]) k++; if (k === s.length) return i; } return -1; };

function split(b: Bytes, out: Mime[], depth = 0) {
  let p = 0; while (b[p] === 10 || b[p] === 13) p++; let e = -1, s = -1; for (let i = p; i < Math.min(b.length, p + 262144); i++) if (b[i] === 10) { if (b[i + 1] === 10) { e = i; s = i + 2; break; } if (b[i + 1] === 13 && b[i + 2] === 10) { e = i; s = i + 3; break; } } if (e < 0) return;
  const head = new Map<string, string>(); for (const l of latin.decode(b.subarray(p, e)).split(/\r?\n(?![ \t])/)) { const c = l.indexOf(':'); if (c > 0) head.set(l.slice(0, c).trim().toLowerCase(), l.slice(c + 1).replace(/\r?\n[ \t]+/g, ' ').trim()); }
  const type = head.get('content-type') ?? 'text/plain', edge = /^multipart\//i.test(type) && param(type, 'boundary'); let body = b.subarray(s);
  if (edge) { out.push({ head, type, body: new Uint8Array() }); if (depth > 6) return; const mark = new TextEncoder().encode(`--${edge}`); let at = seek(body, mark, 0); while (at >= 0 && out.length < 20000) { const from = at + mark.length; if (body[from] === 45 && body[from + 1] === 45) break; let nl = body.indexOf(10, from); if (nl < 0) break; let next = from; do next = seek(body, mark, next); while (next > 0 && body[next - 1] !== 10 && ++next); let end = next < 0 ? body.length : next; if (next > 0 && body[end - 1] === 10) end--; if (body[end - 1] === 13) end--; split(body.subarray(nl + 1, Math.max(nl + 1, end)), out, depth + 1); at = next; } return; }
  const enc = (head.get('content-transfer-encoding') ?? '').toLowerCase(); if (enc === 'base64') body = base64(body); else if (enc === 'quoted-printable') body = quoted(body); out.push({ head, type, body });
}

export async function mhtml(b: Bytes): Promise<Opened> {
  const parts: Mime[] = []; split(b, parts); const top = parts[0]; if (!top) throw new Error('This saved page is damaged.');
  const id = (s = '') => s.trim().replace(/^<|>$/g, ''), start = param(top.type, 'start'), body = parts.filter(p => p.body.length), main = (start && body.find(p => id(p.head.get('content-id')) === id(start))) || body.find(p => isHtml(p.type)) || body.find(p => /^text\/plain/.test(p.type)); if (!main) throw new Error('There is no page in this file.');
  const store = new Store(), ids = new Map<string, Mime>(), home = main.head.get('content-location') ?? top.head.get('content-location') ?? 'file:///page.html', base = join(home, 'file:///page.html')!;
  let first: Item | undefined; body.forEach((p, i) => { const cid = id(p.head.get('content-id')); if (cid) ids.set(cid, p); const u = p === main ? base : join(p.head.get('content-location') ?? (cid ? `cid:${cid}` : `part-${i + 1}`), base)!; const it = store.add({ url: u, type: p.type, size: p.body.length, body: () => p.body }); if (p === main) first = it; });
  const get = async (u: string) => { if (/^cid:/i.test(u)) { let k = u.slice(4); try { k = decodeURIComponent(k); } catch { /* as written */ } const p = ids.get(k) ?? ids.get(u.slice(4)); if (p) return { data: p.body, type: p.type, url: join(p.head.get('content-location') ?? '', base) ?? base }; } return store.get(u); };
  const from = top.head.get('snapshot-content-location') ?? home, o = await store.show(first, {}, get);
  return { ...o, facts: { Title: o.facts?.Title ?? (word(top.head.get('subject') ?? '') || undefined), Address: /^https?:/i.test(from) ? from : undefined, Saved: when(Date.parse(top.head.get('date') ?? '') || undefined), Files: o.facts?.Files } };
}
