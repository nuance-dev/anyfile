// What a capture holds: addresses, each with what was answered there. Pages find their parts here, and links lead to the other pages.
import { concat, esc, inflate } from '../../core/bytes.ts';
import type { Bytes, Entry, Opened } from '../../core/types.ts';
import { htmlText } from './html.ts';
import { page, relink, shown, typeOf, type Get, type Part } from './page.ts';

export interface Item { url: string; type: string; size?: number; date?: number; status?: number; path: string; body(): Promise<Bytes> | Bytes }
const bare = (u: string) => u.replace(/#.*$/, '').replace(/^https?:\/\/(www\.)?/i, '//').replace(/^(\/\/[^/?]+)$/, '$1/');
const EXT: Record<string, string> = { 'text/html': 'html', 'application/xhtml+xml': 'xhtml', 'text/css': 'css', 'text/javascript': 'js', 'application/javascript': 'js', 'application/x-javascript': 'js', 'application/json': 'json', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'image/avif': 'avif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'font/woff2': 'woff2', 'font/woff': 'woff', 'text/plain': 'txt', 'text/xml': 'xml', 'application/xml': 'xml', 'application/pdf': 'pdf', 'application/rss+xml': 'rss', 'application/atom+xml': 'atom', 'video/mp4': 'mp4' };
export const isHtml = (t: string) => /html/i.test(t);
/** From one place to another, the way links are written. */
const way = (from: string, to: string) => { const a = from.split('/').slice(0, -1), b = to.split('/'); let i = 0; while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++; return [...a.slice(i).map(() => '..'), ...b.slice(i)].map(encodeURIComponent).join('/'); };
export const tidy = (p: string) => { const out: string[] = []; for (const s of p.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return out.join('/'); };

export class Store {
  items: Item[] = []; private byUrl = new Map<string, Item>(); private byPath = new Map<string, Item>();
  add(i: Omit<Item, 'path'> & { path?: string }) {
    const key = bare(i.url), had = this.byUrl.get(key); if (had && ((had.status ?? 200) < 300 || (i.status ?? 200) >= 300)) return had; let path = i.path ?? this.name(i.url, i.type), n = 1; const m = /^(.*?)(\.\w{1,6})?$/s.exec(path)!; while (this.byPath.has(path)) path = `${m[1]}-${++n}${m[2] ?? ''}`;
    const it: Item = { ...i, path }; this.byUrl.set(key, it); this.byPath.set(path, it); if (had) { this.byPath.delete(had.path); this.items[this.items.indexOf(had)] = it; } else this.items.push(it); return it;
  }
  private name(url: string, type: string) {
    let host = '', p = url, q = ''; const m = /^[a-z][\w+.-]*:\/\/([^/?#]*)([^?#]*)(\?[^#]*)?/i.exec(url); if (m) { host = m[1].replace(/^[^@]*@/, '').replace(/:(80|443)$/, ''); p = m[2] || '/'; q = m[3] ?? ''; } else p = url.replace(/^\w+:/, '');
    try { p = decodeURIComponent(p); } catch { /* as written */ } if (p.endsWith('/')) p += 'index'; const e = EXT[type.split(';')[0].trim().toLowerCase()], has = /\.\w{1,6}$/.test(p); if (q.length > 1) { const s = q.slice(1).replace(/[^\w.-]+/g, '_').slice(0, 60); p = has ? p.replace(/(\.\w+)$/, `_${s}$1`) : `${p}_${s}`; } if (e && (!has || (e === 'html' && !/\.x?html?$/i.test(p)))) p += `.${e}`;
    return tidy(`${host}/${p}`.replace(/[\x00-\x1f?#%\\:*"<>|]/g, '_'));
  }
  find(url: string) { const k = bare(url); return this.byUrl.get(k) ?? this.byUrl.get(k.replace(/%7E/gi, '~')) ?? (k.endsWith('/') ? undefined : this.byUrl.get(`${k}/`)) ?? (/\/index\.html?$/i.test(k) ? this.byUrl.get(k.replace(/index\.html?$/i, '')) : undefined) ?? (/[?]/.test(k) && !/html/.test(this.byUrl.get(k.split('?')[0])?.type ?? 'html') ? this.byUrl.get(k.split('?')[0]) : undefined); }
  get: Get = async (url): Promise<Part | null> => { const i = this.find(url); return i && (i.status ?? 200) < 400 ? { data: await i.body(), type: i.type } : null; };
  entries(): Entry[] { return this.items.map(i => ({ path: i.path, size: i.size, date: i.date })); }
  read = async (path: string): Promise<Bytes> => {
    let p = tidy(path), i = this.byPath.get(p); if (!i) { try { p = tidy(decodeURIComponent(path)); } catch { /* as written */ } i = this.byPath.get(p); } if (!i) throw new Error('This page is not part of the capture.'); const b = await i.body(), html = isHtml(i.type), css = /css/.test(i.type); if (!html && !css) return b;
    return new TextEncoder().encode((html ? '\ufeff' : '') + relink(htmlText(b, i.type), css, i.url, this.to(i.url, i.path)));
  };
  private to = (url: string, path: string) => (full: string, kind: 'link' | 'asset', hash: string) => { const i = this.find(full); if (!i) return kind === 'link' && /^https?:/i.test(full) ? full : null; return i.url === url && hash ? hash : way(path, i.path) + hash; };
  /** The page someone would have seen first. */
  async first(): Promise<Item | undefined> { const pages = this.items.filter(i => isHtml(i.type) && (i.status ?? 200) < 300); for (const p of pages.slice(0, 40)) { const b = await p.body(); if (b.length > 400 && !/http-equiv=["']?refresh/i.test(htmlText(b.subarray(0, 1500), p.type))) return p; } return pages[0]; }
  async show(main: Item | undefined, facts: Opened['facts'] = {}, get: Get = this.get): Promise<Opened> {
    const files = { kind: 'files' as const, entries: this.entries() }, read = this.read; if (!this.items.length) throw new Error('Nothing was saved in this capture.');
    if (!main) return { view: files, read, facts };
    const raw = htmlText(await main.body(), main.type), text = isHtml(main.type) ? raw : `<pre>${esc(raw)}</pre>`, m = await page(relink(text, false, main.url, (u, k, h) => k === 'link' ? this.to(main.url, '')(u, k, h) : null), main.url, get);
    return { ...shown(m, text, this.items.length > 1 ? [{ name: 'Files', view: files }] : []), read, facts: { Title: m.title || undefined, Address: /^https?:/.test(main.url) ? main.url : undefined, ...facts, Files: this.items.length > 1 ? this.items.length : undefined } };
  }
}

/** What a server sent, unwrapped: chunks, then compression. */
export async function unpack(b: Bytes, head: Map<string, string>): Promise<Bytes> {
  if (/chunked/i.test(head.get('transfer-encoding') ?? '')) {
    const out: Bytes[] = []; let p = 0, ok = true; while (p < b.length) { let e = p; while (e < b.length && e < p + 40 && b[e] !== 10) e++; const n = parseInt(String.fromCharCode(...b.subarray(p, e)), 16); if (!(n >= 0) || b[e] !== 10) { ok = p > 0; break; } if (!n) break; out.push(b.subarray(e + 1, e + 1 + n)); p = e + 1 + n; if (b[p] === 13) p++; if (b[p] === 10) p++; } if (ok) b = concat(out);
  }
  for (const c of (head.get('content-encoding') ?? '').toLowerCase().split(',').map(s => s.trim()).reverse()) {
    if (/gzip/.test(c) && b[0] === 0x1f && b[1] === 0x8b) b = await inflate(b, 'gzip', 2e8); else if (c === 'deflate') b = await inflate(b, 'deflate', 2e8).catch(() => inflate(b, 'deflate-raw', 2e8)).catch(() => b);
    else if (c === 'br') { const { decompress } = await import('brotli/decompress.js'); try { b = decompress(b as Uint8Array); } catch { /* some captures keep the header after unpacking */ } }
    else if (c === 'zstd' && b[0] === 0x28 && b[1] === 0xb5) b = (await import('fzstd')).decompress(b as Uint8Array);
  }
  return b;
}
export { typeOf };
