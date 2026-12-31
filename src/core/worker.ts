// Files are read here, away from the window: a broken or hostile file can only break this worker, never the app.
import { detect, looksText } from './detect.ts';
import { decodeText, size as human } from './bytes.ts';
import { far, lines } from './far.ts';
import { checked, page } from './possible.ts';
import { all, load } from './registry.ts';
import type { Bytes, Far, Input, Meta, Opened } from './types.ts';

/** The page's rules do not reach into a worker, and some libraries fetch what a file asks for. Only our own parts may be fetched. */
const ours = (u: unknown) => { const x = new URL(String((u as Request)?.url ?? u), location.href); return x.protocol === 'blob:' || x.protocol === 'data:' || (x.protocol === location.protocol && x.host === location.host); };
const scope = self as unknown as Record<string, unknown>, get = self.fetch.bind(self), ask = self.XMLHttpRequest?.prototype.open;
self.fetch = async (u, o) => { if (!ours(u)) throw new TypeError('not from here'); return get(u, o); };
if (ask) self.XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...a: unknown[]) { if (!ours(a[1])) throw new TypeError('not from here'); return (ask as (...a: unknown[]) => void).apply(this, a); };
for (const k of ['WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport']) if (k in scope) scope[k] = undefined;

let live: Opened | null = null; const asks = new Map<number, (b: Bytes | null) => void>(); let n = 0;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
const buffers = (v: unknown, seen = new Set<ArrayBufferLike>(), d = 0): Set<ArrayBufferLike> => { if (d > 6 || !v || typeof v !== 'object') return seen; if (ArrayBuffer.isView(v)) { if (v.buffer instanceof ArrayBuffer && v.byteLength > 65536 && v.byteLength === v.buffer.byteLength) seen.add(v.buffer); return seen; } const o = v as Record<string, unknown>; for (const k in o) buffers(o[k], seen, d + 1); return seen; };

declare const FileReaderSync: new () => { readAsArrayBuffer(b: Blob): ArrayBuffer };
/** Where a big file is: chosen in the browser, or on the disk behind the app, which answers the same address only for files it was given. */
export interface Place { size: number; file?: File; url?: string }
function reach({ size, file, url }: Place): Far {
  if (file) { const r = new FileReaderSync(); return far(size, (at, n) => new Uint8Array(r.readAsArrayBuffer(file.slice(at, at + n))), true); }
  return far(size, (at, n) => { const x = new XMLHttpRequest(); (ask as (...a: unknown[]) => void).call(x, 'GET', `${url}&at=${at}&n=${n}`, false); x.responseType = 'arraybuffer'; x.send(); if (x.status !== 200) throw new Error('This file could not be read.'); return new Uint8Array(x.response as ArrayBuffer); });
}
/** More than this never fits in one piece. */
const MOST = 2 ** 31 - 1, TEXT = 2 ** 26;

async function open(name: string, bytes: Bytes, first?: string, password?: string, place?: Place) {
  const input: Input = { name, password, bytes, far: place && reach(place), ext: name.toLowerCase().split('.').pop() ?? '', sibling: s => new Promise(r => { asks.set(++n, r); post({ ask: n, name: s }); }) };
  let found = detect(all, name, bytes.subarray(0, 65536)); if (first) found = found.sort((a, b) => +(b.meta.id === first) - +(a.meta.id === first));
  let why = ''; const kept = bytes.buffer, big = input.far, plain = !!big && looksText(bytes), can = (f?: { meta: Meta }) => f?.meta.far === 'lines' ? plain : !!f?.meta.far; if (big && !can(found[0]) && big.size <= MOST) return post({ whole: true });
  const some = plain && found.some(f => f.meta.far === 'lines') ? lines(big!, TEXT) : null, shown = { Shown: some && !some.all ? `the first ${human(some.bytes.length)}` : undefined };
  for (const f of found.slice(0, 6)) {
    const part = big && f.meta.far === 'lines'; if (big && !can(f)) { why ||= `${f.meta.name}: too big`; continue; }
    try { const o = await (await load(f.family))(f.meta.id, part ? { ...input, bytes: some!.bytes, far: undefined } : input); if (!o?.view) continue; checked(o); live = o; const t = [...buffers(o.view)].filter(b => b !== kept) as ArrayBuffer[]; return post({ ok: true, id: f.meta.id, format: f.meta.name, group: f.meta.group, view: o.view, facts: Object.fromEntries(Object.entries({ ...part ? shown : {}, ...o.facts }).filter(([, v]) => v !== undefined && v !== '')), also: o.also, can: { read: !!o.read, page: !!o.page, film: !!o.film, edit: !!o.edit } }, t); }
    catch (e) { why ||= `${f.meta.name}: ${(e as Error).message}`; }
  }
  if (big && big.size <= MOST) return post({ whole: true });
  if (big && looksText(bytes)) { const l = lines(big, TEXT); return post({ ok: true, id: 'text', format: found[0]?.meta.group === 'code' ? found[0].meta.name : 'Text', group: 'code', view: { kind: 'text', text: decodeText(l.bytes) }, facts: { Shown: `the first ${human(l.bytes.length)}` }, can: {} }); }
  if (looksText(bytes)) return post({ ok: true, id: 'text', format: 'Text', group: 'code', view: { kind: 'text', text: decodeText(bytes) }, facts: {}, why, can: {} });
  // Readers for specialised contents get first try. If all fail, a .zip
  // tells us about the container, not which of those contents was inside.
  const possible = found.find(f => f.meta.wrapper && f.meta.ext.includes(input.ext)) ?? found[0];
  const note = big ? 'This file is too large to preview here.' : possible ? `Could not read this file as “${possible.meta.name}”.` : 'Muestro does not recognize this format.';
  post({ ok: true, id: 'unknown', format: 'Unknown', group: 'other', view: { kind: 'hex', note }, facts: big ? { Shown: `the first ${human(bytes.length)}` } : {}, why, can: {} });
}

self.onmessage ??= async ({ data: m }) => {
  if (m.open) return open(m.name, m.bytes, m.first, m.password, m.far).catch(e => post({ ok: false, why: String(e) }));
  if (m.answer) { asks.get(m.answer)?.(m.bytes); asks.delete(m.answer); return; }
  if (m.call) { try { const r: any = await (m.fn === 'edit' ? (live!.edit as unknown as Record<string, (...a: unknown[]) => unknown>)[m.arg[0]](...m.arg.slice(1)) : m.fn === 'read' ? live!.read!(m.arg) : m.fn === 'film' ? live!.film!(m.arg) : live!.page!(m.arg)); if (m.fn === 'page' && r) page(r); post({ call: m.call, r }, m.fn === 'film' ? [r.data.buffer] : []); } catch (e) { post({ call: m.call, e: (e as Error).message }); } }
};
