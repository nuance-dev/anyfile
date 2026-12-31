import type { Input, Open, Opened, View } from '../../core/types.ts';
import { htmlText } from './html.ts';
import { does, live } from './live.ts';
import { page, shown } from './page.ts';

/** A page on its own, with whatever lies next to it. */
async function html({ name, bytes, sibling }: Input): Promise<Opened> {
  const text = htmlText(bytes), deep = '0/'.repeat(24), base = `file:///${deep}${name.split('/').map(encodeURIComponent).join('/').replace(/%2E%2E/gi, '..')}`, dir = new URL('.', base).href.slice(8).split('/').filter(Boolean);
  const near = (u: string) => { const to = u.replace(/^file:\/\/\//, '').replace(/[?#].*$/, '').split('/'); let i = 0; while (i < dir.length && i < to.length - 1 && dir[i] === to[i]) i++; return [...dir.slice(i).map(() => '..'), ...to.slice(i)].map(s => { try { return decodeURIComponent(s); } catch { return s; } }).join('/'); };
  const m = await page(text, base, async u => { if (!u.startsWith('file:///')) return null; const b = await sibling(near(u)); return b && { data: b }; });
  const read = m.bare ? (await import('./reading.ts')).reading(text, m.title) : null, seen = shown(m, text); if (read) { seen.also = [{ name: 'Whole page', view: seen.view }, ...seen.also ?? []]; seen.view = read; }
  const act = does(text); if (act.runs && (act.own || !m.empty)) {   // a saved article with nothing but far scripts is still better read
    const run: View = { kind: 'live', html: await live(text, base, async f => sibling(near(f))) }, source = seen.also?.find(a => a.name === 'Source') ?? { name: 'Source', view: { kind: 'text', text, lang: 'html' } as View };
    if (read && !act.own) seen.also = [{ name: 'Live', view: run }, ...seen.also ?? []].slice(0, 3); else { seen.also = [source]; seen.view = run; }
  }
  return { ...seen, read: async p => { const b = await sibling(p); if (!b) throw new Error('This page is not here.'); return b; }, facts: { Title: m.title || undefined, Pictures: Object.values(m.view.images ?? {}).filter(b => b.type.startsWith('image/')).length || undefined } };
}

const open: Open = async (id, input) => {
  const b = input.bytes;
  switch (id) {
    case 'html': case 'xhtml': return html(input);
    case 'mhtml': return (await import('./mhtml.ts')).mhtml(b);
    case 'webarchive': return (await import('./boxes.ts')).webarchive(b);
    case 'warc': case 'web-arc': { const w = await import('./warc.ts'); return w.showCapture(w.records(await w.gunzip(b))); }
    case 'wacz': return (await import('./boxes.ts')).wacz(b);
    case 'maff': return (await import('./boxes.ts')).maff(b);
    case 'htz': case 'singlefilez': return (await import('./boxes.ts')).zippedPage(b);
    case 'har': return (await import('./boxes.ts')).har(b);
    case 'cdx-index': return (await import('./boxes.ts')).cdx(b);
    case 'zim': return (await import('./zim.ts')).zim(b);
    case 'rss': case 'rss1': case 'atom': case 'json-feed': return (await import('./feeds.ts')).feed(id, b);
    case 'netscape-bookmarks': case 'chrome-bookmarks': case 'firefox-bookmarks': case 'mozlz4': case 'safari-bookmarks': case 'opera-bookmarks': case 'xbel': return (await import('./marks.ts')).marks(id, b);
  }
  return (await import('./small.ts')).small(id, input);
};
export default open;
