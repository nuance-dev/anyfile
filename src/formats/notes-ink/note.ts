// Typed notes from every app end up here: a title, a quiet line of dates and tags, and the text.
import { esc } from '../../core/bytes.ts';
import type { Blobby, Bytes, Opened, View } from '../../core/types.ts';
import { mime } from './ink.ts';

export interface Note { title?: string; date?: number | string; tags?: string[]; html: string; from?: string; place?: string }
export type Images = Record<string, Blobby>;
const CSS = `.doc{font-family:var(--sans);font-size:16px;line-height:1.62;max-width:41em}.note+.note{margin-top:3.2em;padding-top:2.6em;border-top:1px solid color-mix(in srgb,currentColor 14%,transparent)}.note>h1:first-child,.note>h2:first-child,.note>.note-from+h1,.note>.note-from+h2{margin-top:0}.note-meta{opacity:.55;font-size:.84em;margin:-.5em 0 1.4em}.note-tag+.note-tag,.note-day+.note-tag{margin-left:.9em}.note-from{opacity:.55;font-size:.84em;margin:0 0 .3em}.note ul.todo,.note li.todo{list-style:none}.note li.todo{margin-left:-1.35em}.note .box{display:inline-block;width:1.35em;opacity:.7}.note .done{opacity:.5;text-decoration:line-through}.note mark{background:#ffe58a;color:#1d1d1f;border-radius:2px;padding:0 .12em}.note .ln{margin:.25em 0}.note li small{color:#8a8a8e;margin-left:.4em}.note img{max-width:100%;height:auto;margin:.35em 0}.note .file{display:inline-block;padding:.35em .7em;border-radius:8px;background:color-mix(in srgb,currentColor 6%,transparent);font-size:.9em}.note .wiki{color:color-mix(in srgb,currentColor 60%,#0a6cff)}`;

export const day = (d?: number | string | Date | null) => { if (d === undefined || d === null || d === '') return ''; const x = new Date(typeof d === 'number' && d < 1e11 ? d * 1000 : d); return Number.isNaN(+x) ? '' : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); };
export const box = (done: boolean) => `<span class="box">${done ? '☑' : '☐'}</span>`;
export const plain = (s: string) => s.replace(/\r\n?/g, '\n').split(/\n{2,}/).map(p => p.trim() ? `<p>${links(esc(p)).replace(/\n/g, '<br>')}</p>` : '').join('');
export const links = (s: string) => s.replace(/\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g, u => `<a href="${u}">${u}</a>`);
export const attached = (name: string) => `<p><span class="file">${esc(name)}</span></p>`;

/** Opens as one flowing text, longest libraries cut with a word about it. */
export function doc(notes: Note[], images: Images = {}, facts: Opened['facts'] = {}, one?: string): Opened {
  if (!notes.length) throw new Error('no notes'); let html = '', n = 0, last: string | undefined; const many = notes.length > 1;
  for (const t of notes) { if (html.length > 12e6) break; n++; const d = day(t.date), tags = (t.tags ?? []).filter(Boolean), head = t.title?.trim(), dupe = head && new RegExp(`^\\s*<h[12][^>]*>\\s*${esc(head).replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')}\\s*</h[12]>`).test(t.html); const from = t.from && t.from !== last ? `<p class="note-from">${esc(t.from)}</p>` : ''; last = t.from ?? last;
    const meta = d || t.place || tags.length ? `<p class="note-meta">${d && `<span class="note-day">${d}</span>`}${t.place ? `<span class="note-tag">${esc(t.place)}</span>` : ''}${tags.map(g => `<span class="note-tag">#${esc(g.replace(/^#/, ''))}</span>`).join('')}</p>` : '', m = dupe || !head ? /^\s*<h[12][^>]*>[\s\S]*?<\/h[12]>/.exec(t.html)?.[0] ?? '' : ''; html += `<section class="note">${from}${m ? m : head ? `<h1>${esc(head)}</h1>` : ''}${meta}${t.html.slice(m.length)}</section>`; }
  const used: Images = {}; for (const m of html.matchAll(/src="img:([^"]+)"/g)) { const k = m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"'); if (images[k]) used[k] = images[k]; }
  const view: View = { kind: 'doc', html, css: CSS, images: used }; return { view, facts: { [one ?? 'Notes']: many ? notes.length : undefined, Shown: n < notes.length ? `The first ${n}` : undefined, ...facts } };
}

/** Points every picture at bytes we hold; pictures we do not have leave their name. */
export function pictures(html: string, get: (src: string) => string | null): string {
  return html.replace(/<img\b[^>]*>/gi, t => { const s = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(t), src = (s?.[1] ?? s?.[2] ?? s?.[3] ?? '').replace(/&amp;/g, '&'); if (/^data:image\//i.test(src)) return t; const k = src && get(src), w = /\bwidth\s*=\s*["']?(\d+)/i.exec(t)?.[1], alt = /\balt\s*=\s*"([^"]*)"/i.exec(t)?.[1] ?? ''; return k ? `<img src="img:${esc(k)}"${w && +w < 3000 ? ` width="${w}"` : ''} alt="${alt}">` : /^https?:/.test(src) ? `<a href="${esc(src)}">${alt || 'Picture on the web'}</a>` : ''; });
}
export const keep = (images: Images, key: string, b: Bytes) => { const t = mime(b); if (!t.startsWith('image/')) return false; images[key] = { type: t, data: b }; return true; };

/** Markdown the way note apps write it: wiki links, marks, tasks, front matter. get finds a picture by its path. */
export async function markdown(s: string, get: (src: string) => string | null = () => null): Promise<{ html: string; title?: string; tags: string[]; date?: string }> {
  const { Marked } = await import('marked'); let tags: string[] = [], title: string | undefined, date: string | undefined; s = s.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const f = /^---\n([\s\S]*?)\n(?:---|\.\.\.)\s*(?:\n|$)/.exec(s); if (f) { s = s.slice(f[0].length); title = /^title:\s*["']?(.*?)["']?\s*$/m.exec(f[1])?.[1]; date = /^(?:date|created|created_at|updated):\s*["']?(\d{4}-\d\d-\d\d)/m.exec(f[1])?.[1]; const g = /^tags?:[ \t]*(.*)((?:\n[ \t]*-[ \t].*)*)/m.exec(f[1]); if (g) tags = [...g[1].replace(/[[\]"']/g, '').split(/[,\s]+/), ...g[2].split('\n').map(x => x.replace(/^\s*-\s*/, '').replace(/["']/g, ''))].filter(Boolean); }
  const code: string[] = []; s = s.replace(/(^|\n)(```|~~~)[\s\S]*?\n\2(?=\n|$)|`[^`\n]+`/g, m => (code.push(m), `\ue000${code.length - 1}\ue001`));
  s = s.replace(/!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_, p: string, w?: string) => { const k = get(p.trim()); return k ? `<img src="img:${esc(k)}"${/^\d+$/.test(w ?? '') ? ` width="${w}"` : ''}>` : `<span class="file">${esc(p)}</span>`; })
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, p: string, t?: string) => `<span class="wiki">${esc(t ?? p.replace(/#\^?/, ' › '))}</span>`).replace(/==(?=\S)([^=\n]+?)==/g, '<mark>$1</mark>').replace(/%%[\s\S]*?%%/g, '').replace(/^> \[!(\w+)\][-+]?[ \t]*(.*)$/gm, (_, k: string, t: string) => `> **${t || k[0].toUpperCase() + k.slice(1).toLowerCase()}**  `);
  s = s.replace(/\ue000(\d+)\ue001/g, (_, i) => code[+i]);
  let html = new Marked({ gfm: true, breaks: true, async: false }).parse(s) as string;
  html = html.replace(/<li>(\s*(?:<p>)?\s*)<input([^>]*)type="checkbox"([^>]*)>\s*/g, (_, p: string, a: string, b: string) => `<li class="todo">${p}${box(/checked/.test(a + b))}`).replace(/<input[^>]*>/g, '');
  html = pictures(html.replace(/<img src="img:/g, '<img data-ok src="img:'), src => { if (src.startsWith('img:')) return src.slice(4); let p = src.replace(/^<|>$/g, ''); try { p = decodeURIComponent(p); } catch { /* as written */ } return get(p); }); return { html, title, tags, date };
}
