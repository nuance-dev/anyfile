// WARC and its elder ARC: records one after the other, each a request, an answer or a note.
import { concat } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { isHtml, Store, typeOf, unpack } from './store.ts';

const latin = new TextDecoder('latin1'), utf = new TextDecoder();
const headers = (s: string) => { const m = new Map<string, string>(); for (const l of s.split(/\r?\n(?![ \t])/)) { const c = l.indexOf(':'); if (c > 0) m.set(l.slice(0, c).trim().toLowerCase(), l.slice(c + 1).trim()); } return m; };
/** Where the blank line after the header is, and where the rest begins. */
const gap = (b: Bytes, p: number, max = 65536): [number, number] | null => { const e = Math.min(b.length, p + max); for (let i = p; i < e; i++) if (b[i] === 10) { if (b[i + 1] === 10) return [i, i + 2]; if (b[i + 1] === 13 && b[i + 2] === 10) return [i, i + 3]; } return null; };
export const day = (s = '') => { const c = /^(\d{4})(\d\d)(\d\d)(\d\d)?(\d\d)?(\d\d)?/.exec(s); const t = c ? Date.UTC(+c[1], +c[2] - 1, +c[3], +(c[4] ?? 0), +(c[5] ?? 0), +(c[6] ?? 0)) : Date.parse(s); return Number.isFinite(t) ? t : undefined; };
export const when = (t?: number) => t === undefined ? undefined : new Date(t).toISOString().slice(0, 16).replace('T', ' ');

/** These files are many small gzip files in a row. */
export async function gunzip(b: Bytes, max = 1.5e9): Promise<Bytes> {
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b; const { Gunzip } = await import('fflate'), out: Uint8Array[] = []; let n = 0;
  try { const g = new Gunzip(c => { out.push(c); if ((n += c.length) > max) throw new Error('too big'); }); for (let i = 0; i < b.length; i += 1 << 20) g.push(b.subarray(i, i + (1 << 20)) as Uint8Array, i + (1 << 20) >= b.length); } catch (e) { if (!n) throw e; } return concat(out);
}

interface Http { status: number; head: Map<string, string>; body: Bytes }
function http(b: Bytes): Http | null { if (latin.decode(b.subarray(0, 5)) !== 'HTTP/') return null; const g = gap(b, 0, 1 << 20); if (!g) return null; const h = latin.decode(b.subarray(0, g[0])); return { status: +(/^HTTP\/\S+\s+(\d+)/.exec(h)?.[1] ?? 0), head: headers(h), body: b.subarray(g[1]) }; }

export interface Capture { store: Store; date?: number; pages: { url: string; title?: string }[]; software?: string; kinds: Map<string, number> }
export function records(b: Bytes, into?: Capture): Capture {
  const c: Capture = into ?? { store: new Store(), pages: [], kinds: new Map() }, put = (url: string, date: number | undefined, h: Http) => {
    if (!/^[a-z]/i.test(url)) return; const type = h.head.get('content-type') ?? ''; if ((h.status >= 300 && h.status < 400) || h.status === 204 || !h.body.length) return; c.date = Math.min(c.date ?? Infinity, date ?? Infinity); if (c.date === Infinity) c.date = undefined;
    let done: Promise<Bytes> | undefined; const plain = !h.head.get('content-encoding') && !h.head.get('transfer-encoding'); c.store.add({ url, type: type || (plain ? typeOf(h.body, '', url) : ''), status: h.status, date, size: plain ? h.body.length : undefined, body: () => done ??= unpack(h.body, h.head) });
  };
  let p = 0, bad = 0; const n = b.length;
  while (p < n && bad < 1000) {
    while (p < n && (b[p] === 10 || b[p] === 13)) p++; if (p >= n) break;
    if (latin.decode(b.subarray(p, p + 5)) === 'WARC/') {
      const g = gap(b, p); if (!g) break; const h = headers(utf.decode(b.subarray(p, g[0]))), len = +(h.get('content-length') ?? NaN); if (!(len >= 0)) { bad++; p = g[1]; continue; }
      const body = b.subarray(g[1], Math.min(n, g[1] + len)), kind = h.get('warc-type') ?? '', url = (h.get('warc-target-uri') ?? '').replace(/^<|>$/g, ''), date = day(h.get('warc-date')); c.kinds.set(kind, (c.kinds.get(kind) ?? 0) + 1); p = g[1] + len;
      if (kind === 'warcinfo') { const i = headers(utf.decode(body)); c.software ??= i.get('software')?.split(/[;(]/)[0].trim(); const j = i.get('json-metadata'); if (j) try { const v = JSON.parse(j) as { pages?: { url: string; title?: string }[] }; if (Array.isArray(v.pages)) c.pages.push(...v.pages.filter(x => typeof x?.url === 'string')); } catch { /* a note, not the capture */ } }
      else if (kind === 'response') { const r = http(body); if (r) put(url, date, r); else if (body.length) put(url, date, { status: 200, head: new Map([['content-type', h.get('content-type') ?? '']]), body }); }
      else if (kind === 'resource' || kind === 'conversion') put(url, date, { status: 200, head: new Map([['content-type', h.get('content-type') ?? '']]), body });
      continue;
    }
    // ARC: one line with address, IP, date, type and length, then the answer.
    let e = p; while (e < n && e < p + 8192 && b[e] !== 10) e++; const f = latin.decode(b.subarray(p, e)).trim().split(' '), len = +f[f.length - 1]; if (f.length < 5 || !(len >= 0) || !/^[a-z][\w+.-]*:/i.test(f[0])) { bad++; p = e + 1; continue; }
    const body = b.subarray(e + 1, Math.min(n, e + 1 + len)); p = e + 1 + len; if (f[0].startsWith('filedesc:')) { continue; } c.kinds.set('response', (c.kinds.get('response') ?? 0) + 1); put(f[0], day(f[2]), http(body) ?? { status: 200, head: new Map([['content-type', f[3]]]), body });
  }
  return c;
}
export async function showCapture(c: Capture): Promise<Opened> {
  let main; for (const p of c.pages) { const i = c.store.find(p.url); if (i && isHtml(i.type)) { main = i; break; } } main ??= await c.store.first();
  return c.store.show(main, { Captured: when(main?.date ?? c.date), Pages: c.store.items.filter(i => isHtml(i.type)).length || undefined, 'Made with': c.software });
}
