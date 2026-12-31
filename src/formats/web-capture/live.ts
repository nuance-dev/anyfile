// A page that does things, ready to run on its own: what lies next to it is put inside it. What is on the internet stays there.
import type { Bytes } from '../../core/types.ts';
import { attr, cssUrls, Edit, htmlText, quote, tags } from './html.ts';
import { join, typeOf } from './page.ts';

type Near = (full: string) => Promise<Bytes | null>;
const MOST = 80e6, DOES = /^(button|input|select|textarea|dialog|canvas|video|audio|iframe|object|embed|menu)$/;
const base64 = (b: Bytes) => { const p: string[] = []; for (let i = 0; i < b.length; i += 24573) p.push(btoa(String.fromCharCode(...b.subarray(i, i + 24573)))); return p.join(''); };
const data = (type: string, b: Bytes | string) => `data:${type}${typeof b === 'string' ? ';charset=utf-8' : ''};base64,${base64(typeof b === 'string' ? new TextEncoder().encode(b) : b)}`;

/** Does it do anything? A page that only says something is better read than run. */
export function does(html: string): { runs: boolean; own: boolean } {
  let runs = false, own = false; tags(html, t => {
    if (t.close) return; if (t.name === 'script') { if (/json|template|^text\/(?!javascript)/i.test(attr(t, 'type') ?? '')) return; runs = true; const src = attr(t, 'src'); if (src ? !/^(https?:)?\/\//i.test(src) : t.rawTo - t.to > 20) own = true; return; }
    if (DOES.test(t.name) && attr(t, 'type') !== 'hidden' || t.attrs.some(a => /^on[a-z]+$/.test(a.name))) runs = own = true; }); return { runs, own };
}

export async function live(html: string, base: string, near: Near): Promise<{ html: string; near: string[] }> {
  const asked = new Map<string, Promise<string | null>>(), used = new Set<string>(); let weight = 0;
  const local = (u: string, at: string) => { const f = join(u, at); return f?.startsWith('file:') ? f : null; }, load = async (f: string) => { const b = await near(f).catch(() => null); if (!b || (weight += b.length) >= MOST) return null; used.add(decodeURIComponent(f.replace(/[?#].*$/, '').split('/').pop()!)); return b; };
  const once = (k: string, make: () => Promise<string | null>) => { let p = asked.get(k); if (!p) asked.set(k, p = make().catch(() => null)); return p; };
  const swapped = async (s: string, re: RegExp, by: (...m: string[]) => Promise<string>) => { const jobs: Promise<string>[] = []; s.replace(re, (...m) => { jobs.push(by(...m as string[])); return ''; }); const done = await Promise.all(jobs); let i = 0; return s.replace(re, () => done[i++]); };
  const css = async (t: string, at: string, deep = 0): Promise<string> => { const found = new Map<string, string>(), jobs: Promise<unknown>[] = []; let i = 0; const key = (p: Promise<string | null>, u: string) => { const k = `\u0001${deep}:${i++}\u0002`; jobs.push(p.then(r => found.set(k, r ?? u))); return k; }; const s = cssUrls(t, u => { const f = local(u, at); return f ? key(deep < 5 && /\.css([?#]|$)/i.test(f) ? sheet(f, deep + 1) : file(f), u) : u; }); await Promise.all(jobs); return i ? s.replace(new RegExp(`\u0001${deep}:\\d+\u0002`, 'g'), k => found.get(k) ?? '') : s; };
  const sheet = (f: string, deep = 0) => once(`css ${f}`, async () => { const b = await load(f); return b && data('text/css', await css(htmlText(b), f, deep)); });
  const file = (f: string) => once(f, async () => { const b = await load(f); return b && data(typeOf(b, '', f), b); });
  /** A script that asks for others next to it gets them inside it. Two that ask for each other cannot be helped this way. */
  const parts = (code: string, at: string, deep = 0): Promise<string> => swapped(code, /(\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.{0,2}\/[^"'\n]+)\2/g, async (all, how, q, u) => { const f = local(u, at), r = f && deep < 12 && await module(f, deep + 1); return r ? `${how}${q}${r}${q}` : all; });
  const module = (f: string, deep: number) => once(`mod ${deep} ${f}`, async () => { const b = await load(f); return b && data('text/javascript', await parts(htmlText(b), f, deep)); });
  const set: { from: number; to: number; by: Promise<string> }[] = [], swap = (from: number, to: number, by: Promise<string>) => set.push({ from, to, by });
  tags(html, t => {
    if (t.close) return; const mod = attr(t, 'type') === 'module', rel = attr(t, 'rel') ?? '', here = base;
    if (t.name === 'base') { const h = attr(t, 'href'); if (h) base = join(h, base) ?? base; return; }
    if (t.name === 'style') return void swap(t.to, t.rawTo, css(html.slice(t.to, t.rawTo), here)); if (t.name === 'script' && mod && attr(t, 'src') === undefined) return void swap(t.to, t.rawTo, parts(html.slice(t.to, t.rawTo), here));
    for (const a of t.attrs) {
      if (a.name === 'style' && /url\(/i.test(a.value)) swap(a.from, a.to, css(a.value, here).then(quote));
      else if (/^(src|poster|background|data)$/.test(a.name) || a.name === 'href' && (t.name === 'link' || t.name === 'image' || t.name === 'use') || a.name === 'xlink:href' && t.name !== 'a') {
        if (!a.value || a.value[0] === '#' || a.to <= a.from) continue; const f = local(a.value, here); if (!f) continue;
        swap(a.from, a.to, (t.name === 'script' ? mod ? module(f, 0) : once(`js ${f}`, async () => { const b = await load(f); return b && data('text/javascript', htmlText(b)); }) : t.name === 'link' && /stylesheet/i.test(rel) ? sheet(f) : file(f)).then(r => quote(r ?? a.value)));
      } else if (a.name === 'srcset') swap(a.from, a.to, swapped(a.value, /([^\s,][^\s]*)(\s+[\d.]+[wx])?/g, async (all, u, d) => { const f = local(u, here), r = f && await file(f); return r ? r + (d ?? '') : all; }).then(quote));
    }
  });
  set.sort((a, b) => a.from - b.from); const e = new Edit(html); for (const s of set) e.cut(s.from, s.to, await s.by); return { html: e.done(), near: [...used] };
}
