import { Xml, Zip, esc } from '../../core/bytes.ts';
import type { Blobby, Bytes, Opened } from '../../core/types.ts';
import { bind, markup, mimeOf, type Info, type Toc } from './book.ts';
import { words } from './epub.ts';

const unb64 = (s: string) => { const t = atob(s.replace(/[^A-Za-z0-9+/]/g, '')), b = new Uint8Array(t.length); for (let i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b; };
const INLINE: Record<string, string> = { strong: 'b', emphasis: 'i', strikethrough: 's', sub: 'sub', sup: 'sup', code: 'code', style: 'span' };
const href = (x: Xml) => { const k = Object.keys(x.attr).find(a => /(^|:)href$/.test(a)); return k ? x.attr[k] : ''; };
export async function fb2(id: string, bytes: Bytes): Promise<Opened> {
  if (id === 'fbz') { const z = new Zip(bytes), f = z.list().find(e => /\.fb2$/i.test(e.path)); if (!f) throw new Error('There is no book in this archive.'); bytes = await z.read(f.path); }
  const x = Xml.parse(markup(bytes)), root = x.find('FictionBook'); if (!root) throw new Error('This is not a FictionBook.');
  const images: Record<string, Blobby> = {}; for (const b of root.of('binary')) { try { const d = unb64(b.text), t = mimeOf(d); if (t && b.attr.id) images[b.attr.id] = { type: t, data: d }; } catch { /* a broken picture is left out */ } }
  const ti = root.find('title-info') ?? root, name = (a: Xml) => ['first-name', 'middle-name', 'last-name'].map(k => words(a.one(k))).filter(Boolean).join(' ') || words(a.one('nickname')) || '', seq = ti.one('sequence'), pub = root.find('publish-info');
  const info: Info = { title: words(ti.one('book-title')), author: ti.of('author').map(name).filter(Boolean).slice(0, 3).join(', ') || undefined, publisher: words(pub?.one('publisher')), date: words(pub?.one('year')) ?? ti.one('date')?.attr.value ?? words(ti.one('date')), language: words(ti.one('lang')), series: seq?.attr.name && `${seq.attr.name}${seq.attr.number ? ` ${seq.attr.number}` : ''}` };
  const toc: Toc[] = []; let nth = 0;
  const pic = (n: Xml) => { const k = href(n).replace(/^#/, ''); return images[k] ? `<img src="img:${esc(k)}" alt="${esc(n.attr.alt ?? '')}">` : ''; };
  const inl = (n: Xml): string => n.kids.map(k => { if (typeof k === 'string') return esc(k); const t = k.tag.replace(/^.*:/, ''); if (t === 'a') { const h = href(k); return `<a${k.attr.type === 'note' ? ' role="doc-noteref"' : ''}${h ? ` href="${esc(h[0] === '#' ? `#x-${h.slice(1)}` : h)}"` : ''}>${inl(k)}</a>`; } if (t === 'image') return pic(k); const i = INLINE[t]; return i ? `<${i}>${inl(k)}</${i}>` : inl(k); }).join('');
  const kids = (n: Xml, d: number, notes: boolean): string => n.nodes.map(k => {
    const t = k.tag.replace(/^.*:/, ''), at = k.attr.id ? ` id="x-${esc(k.attr.id)}"` : '';
    switch (t) {
      case 'section': return `<section${at}${d === 1 && !notes ? ' class="ch"' : ''}>${kids(k, d + 1, notes)}</section>`;
      case 'title': { const h = `h${Math.min(6, d)}`, ps = k.nodes.filter(p => /p$/.test(p.tag)).map(inl), key = `t${nth++}`; if (notes) return `<p class="nt">${ps.join(' ')}</p>`; if (d > 1) toc.push({ title: words(k) ?? '', href: `#${key}`, depth: d - 2 }); return `<${h} id="${key}">${ps.join('<br>')}</${h}>`; }
      case 'p': return `<p${at}>${inl(k)}</p>`; case 'subtitle': return `<h5 class="st"${at}>${inl(k)}</h5>`; case 'empty-line': return '<div class="el"></div>'; case 'image': { const i = pic(k); return i && `<figure${at}>${i}${k.attr.title ? `<figcaption>${esc(k.attr.title)}</figcaption>` : ''}</figure>`; }
      case 'epigraph': return `<div class="ep"${at}>${kids(k, d, notes)}</div>`; case 'cite': return `<blockquote${at}>${kids(k, d, notes)}</blockquote>`; case 'annotation': return `<div class="an">${kids(k, d, notes)}</div>`; case 'text-author': return `<p class="ta">${inl(k)}</p>`; case 'date': return `<p class="ta">${inl(k)}</p>`;
      case 'poem': return `<div class="po"${at}>${k.nodes.map(s => s.is('title') ? `<p class="pt">${s.nodes.map(inl).join('<br>')}</p>` : kids(Object.assign(new Xml('#'), { kids: [s] }), d, notes)).join('')}</div>`; case 'stanza': return `<div class="sz">${k.nodes.map(v => v.is('v') ? `<p class="v">${inl(v)}</p>` : v.is('title') || v.is('subtitle') ? `<p class="pt">${v.nodes.length ? v.nodes.map(inl).join('<br>') : inl(v)}</p>` : '').join('')}</div>`; case 'v': return `<p class="v">${inl(k)}</p>`;
      case 'table': return `<table${at}>${k.of('tr').map(r => `<tr>${r.nodes.map(c => { const e = c.is('th') ? 'th' : 'td'; return `<${e}${['colspan', 'rowspan', 'align'].map(a => c.attr[a] ? ` ${a}="${esc(c.attr[a])}"` : '').join('')}>${inl(c)}</${e}>`; }).join('')}</tr>`).join('')}</table>`; default: return kids(k, d, notes);
    }
  }).join('\n');
  const ck = ti.one('coverpage')?.find('image'), bodies = root.of('body'), main = bodies.filter((b, i) => !i || !/notes|comments/i.test(b.attr.name ?? '')), rest = bodies.filter(b => !main.includes(b)), lang = info.language?.replace(/[^\w-]/g, '');
  let html = main.map(b => kids(b, 1, false)).join('\n'); const an = ti.one('annotation'); if (an && words(an)) html = `<div class="an">${kids(an, 2, true)}</div>${html}`; if (!main[0]?.one('title')) html = `<h1>${esc(info.title ?? '')}</h1>${info.author ? `<p class="by">${esc(info.author)}</p>` : ''}${html}`;
  if (rest.length) html += `<section class="footnotes">${rest.map(b => kids(b, 1, true)).join('')}</section>`;
  const css = `.ch{margin-top:4em}.st{text-align:center;color:inherit}.el{height:1em}.an{margin:0 0 3.5em;color:color-mix(in srgb,currentColor 62%,transparent);font-size:.92em}.by{text-align:center;color:color-mix(in srgb,currentColor 62%,transparent);margin-bottom:4em}.ep{margin:0 0 1.6em 38%;font-size:.92em;font-style:italic}.ta{text-align:right;text-indent:0!important;font-style:italic}.po{margin:1.2em 0 1.2em 2.4em}.sz{margin-bottom:.9em}.v{text-indent:-1.5em!important;padding-inline-start:1.5em}.pt{text-indent:0!important;font-weight:600;margin:.6em 0}.nt{font-weight:650;text-indent:0!important;margin-top:1em}`;
  return bind({ info, parts: [{ id: 'c0', html, attrs: lang ? ` lang="${lang}"` : '' }], css, images, cover: ck && href(ck).replace(/^#/, ''), toc });
}
