import { Reader, Xml, Zip, concat, decodeText, esc, inflate } from '../../core/bytes.ts';
import type { Blobby, Bytes, Input, Opened } from '../../core/types.ts';
import { attrsOf, bind, coverHtml, cut, factsOf, markup, mimeOf, prose, relink, restyle, tags, type Info } from './book.ts';
import { infoOf, join, words } from './epub.ts';
import { palmdoc } from './palm.ts';
import { pmlToHtml } from './pml.ts';

/** Psion: 256 words, then one byte for each. */
export function tcr(b: Bytes, name: string): Opened {
  const r = new Reader(b, true, 9), dict: Bytes[] = []; for (let i = 0; i < 256; i++) dict.push(r.bytes(r.u8())); let n = 0; for (let i = r.pos; i < b.length; i++) n += dict[b[i]].length; if (n > 3e8) throw new Error('This book is damaged.'); const out = new Uint8Array(n); n = 0; for (let i = r.pos; i < b.length; i++) { out.set(dict[b[i]], n); n += dict[b[i]].length; }
  const html = prose(decodeText(out)), h = /^<h1>([^<&]{2,80})<\/h1>/.exec(html)?.[1]; return bind({ info: { title: h ?? name.replace(/\.tcr$/i, '') }, parts: [{ id: 'c0', html }], images: {} });
}

/** A page of HTML with its pictures beside it. */
export function page(html: string, find: (name: string) => string | null, extra: { info: Info; images: Record<string, Blobby>; css?: string; cover?: string; audio?: boolean }): Opened {
  html = cut(html, '<!--', '-->'); const bi = html.search(/<body[\s>]/i), css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n'), src = (u: string) => { const k = find(u); return k ? `img:${k}` : null; };
  let t = bi < 0 ? html.replace(/<(head|title|style)\b[\s\S]*?<\/\1>/gi, '') : html.slice(html.indexOf('>', bi) + 1); t = t.replace(/<\/?(body|html)\b[^>]*>/gi, '').replace(/<head\b[\s\S]*?<\/head>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
  return bind({ info: extra.info, parts: [{ id: 'c0', html: relink(t, { id: s => s, src, href: h => /^(https?|mailto):/i.test(h) ? h : h.includes('#') ? '#' + h.split('#')[1] : null }) }], css: restyle(`${extra.css ?? ''}\n${css}`, { scope: '', src }), images: extra.images, cover: extra.cover });
}

export async function rocket(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 0x18); r.seek(r.u32()); const n = r.u32(), files = new Map<string, { at: number; len: number; flag: number }>(), low = (s: string) => { try { s = decodeURIComponent(s); } catch { /* as written */ } return s.toLowerCase(); }; for (let i = 0; i < n && r.left >= 44; i++) { const name = r.text(32), len = r.u32(), at = r.u32(), flag = r.u32(); if (at + len <= b.length) files.set(low(name), { at, len, flag }); }
  const read = async (k: string): Promise<Bytes> => { const f = files.get(k)!, d = b.subarray(f.at, f.at + f.len); if (f.flag & 1) throw new Error('This book is locked.'); if (!(f.flag & 8)) return d; const q = new Reader(d), c = q.u32(); q.u32(); if (c * 4 > q.left) throw new Error('This book is damaged.'); const s: number[] = []; for (let i = 0; i < c; i++) s.push(q.u32()); const out: Bytes[] = []; for (const l of s) out.push(await inflate(q.bytes(Math.min(l, q.left)))); return concat(out); };
  const ik = [...files.keys()].find(k => k.endsWith('.info')), about = new Map<string, string>(); if (ik) for (const l of decodeText(await read(ik)).split('\n')) { const i = l.indexOf('='); if (i > 0) about.set(l.slice(0, i), l.slice(i + 1).trim()); }
  const body = low(about.get('BODY') ?? ''), pages = [...files.keys()].filter(k => /\.html?$/.test(k)), first = files.has(body) ? body : pages[0]; if (!first) throw new Error('This book has no pages.'); let html = new TextDecoder('windows-1252').decode(await read(first)); const images: Record<string, Blobby> = {};
  for (const k of files.keys()) if (!/\.(html?|hidx|info|hkey)$/.test(k)) try { const d = await read(k), t = mimeOf(d); if (t) images[k] = { type: t, data: d }; } catch { /* left out */ }
  // Sounds play where the page first asks for them.
  const heard = new Set<string>(); html = tags(html, (t, a, close) => { if (close || !/^(a|bgsound|embed)$/i.test(t)) return undefined; const x = attrsOf(a), s = Object.entries(x).find(([k]) => /^(href|src)$/i.test(k))?.[1]; if (!s || !images[low(s)]?.type.startsWith('audio')) return undefined; const player = heard.has(s) ? '' : `<audio controls src="${s}"></audio><br>`; heard.add(s); return t.toLowerCase() === 'a' ? `${player}<a>` : player; });
  return page(html, u => { const k = low(u.split('/').pop()!); return images[k] ? k : null; }, { info: { title: about.get('TITLE'), author: about.get('AUTHOR')?.replace(/^([^,;&]+), ([^,;&]+)$/, (m, a, b) => /\b(inc|ltd|llc|co|corp)\b/i.test(b) ? m : `${b} ${a}`), publisher: about.get('PUBLISHER') }, images });
}

export function palm(b: Bytes): Opened {
  const d = palmdoc(b), t = decodeText(d.bytes), sign = /<([^<>\n]{1,12})>\s*$/.exec(t)?.[1], info = { title: d.name }; if (/^\s*(<!doctype|<html|<head|<body)/i.test(t)) return page(t, () => null, { info, images: {} });
  // Bookmarks count bytes, so the text is cut there before it is read.
  const at = [...new Set(d.marks.map(m => m.at).filter(a => a > 0 && a < d.bytes.length))].sort((a, z) => a - z), one = /^utf/.test(charset(d.bytes)), cutAt = one ? [] : at; let last = 0, html = ''; for (const a of [...cutAt, d.bytes.length]) { html += `${last ? `<a id="m${last}"></a>` : ''}${prose(unsign(decodeText(d.bytes.subarray(last, a)), sign).replace(/<TOC[^>]*>|<\/?(HEADER|HRULE|LABEL|LINK|BOOKMARK|TEALPAINT)[^>]*>/g, m => /TEXT="([^"]*)"/.exec(m)?.[1] ?? ''), !last)}`; last = a; }
  return bind({ info, parts: [{ id: 'c0', html }], images: {}, toc: cutAt.length > 2 ? d.marks.filter(m => m.at > 0).map(m => ({ title: m.title, href: `#m${m.at}`, depth: 0 })) : [] });
}
// The last line may name a mark that stands before every chapter.
const unsign = (t: string, m?: string) => m && !/^\/?\w+$/.test(m) ? t.replace(/<[^<>\n]{1,12}>\s*$/, '').split(m).join('') : t;
const charset = (b: Bytes) => { try { const s = new TextDecoder('utf-8', { fatal: true }).decode(b); return s.length < b.length ? 'utf-8' : 'ascii'; } catch { return 'windows-1252'; } };

export async function pml(id: string, i: Input): Promise<Opened> {
  const images: Record<string, Blobby> = {}; let text: string, info: Info = {}; const add = (name: string, b: Bytes | null) => { const t = b && mimeOf(b); if (b && t) images[name] = { type: t, data: b }; };
  if (id === 'pmlz') { const z = new Zip(i.bytes), f = z.list().filter(e => /\.pml$/i.test(e.path)); if (!f.length) throw new Error('There is no book in this archive.'); text = ''; for (const e of f) text += plain(await z.read(e.path)); for (const e of z.list()) if (/\.(png|jpe?g|gif)$/i.test(e.path)) add(e.path.split('/').pop()!, await z.read(e.path)); const o = z.list().find(e => /\.opf$/i.test(e.path)); if (o) info = infoOf(Xml.parse(markup(await z.read(o.path)))); }
  else { text = plain(i.bytes); const dir = i.name.replace(/\.\w+$/, '_img'); for (const m of [...text.matchAll(/\\m="([^"\\/]+)"/g)].slice(0, 300)) if (!images[m[1]]) add(m[1], await i.sibling(`${dir}/${m[1]}`).catch(() => null) ?? await i.sibling(m[1]).catch(() => null)); }
  const say = (k: string) => new RegExp(`${k}="([^"]*)"`).exec(text.slice(0, 4000))?.[1]; info.title ??= say('TITLE'); info.author ??= say('AUTHOR'); info.publisher ??= say('PUBLISHER'); const o = pmlToHtml(text, images);
  return { ...bind({ info, parts: [{ id: 'c0', html: o.html }], css: o.css, images, cover: Object.keys(images).find(k => /^cover\./i.test(k)), toc: o.toc }), also: [{ name: 'Source', view: { kind: 'text', text } }] };
}
const plain = (b: Bytes) => decodeText(b);

export async function htmlz(b: Bytes): Promise<Opened> {
  const z = new Zip(b), f = z.list().find(e => /(^|\/)index\.x?html?$/i.test(e.path)) ?? z.list().find(e => /\.x?html?$/i.test(e.path)); if (!f) throw new Error('There is no book in this archive.'); const dir = f.path.slice(0, f.path.lastIndexOf('/') + 1), images: Record<string, Blobby> = {}; let css = '';
  for (const e of z.list()) if (!e.dir && /\.(png|jpe?g|gif|svg|webp|avif|bmp|ttf|otf|woff2?)$/i.test(e.path)) { const d = await z.read(e.path), t = mimeOf(d); if (t) images[e.path] = { type: t, data: d }; } else if (/\.css$/i.test(e.path)) css += await z.text(e.path);
  const o = z.list().find(e => /\.opf$/i.test(e.path)), opf = o && Xml.parse(markup(await z.read(o.path))), cov = opf?.all('reference').find(r => r.attr.type === 'cover')?.attr.href; return page(markup(await z.read(f.path)), u => { let p = u.split(/[?#]/)[0]; try { p = decodeURIComponent(p); } catch { /* as written */ } p = join(dir, p); return images[p] ? p : null; }, { info: opf ? infoOf(opf) : {}, images, css, cover: cov ?? Object.keys(images).find(k => /(^|\/)cover\.\w+$/i.test(k)) });
}

/** The card a book library keeps beside each book. */
export async function opf(i: Input): Promise<Opened> {
  const x = Xml.parse(markup(i.bytes)), info = infoOf(x), images: Record<string, Blobby> = {}, m = x.find('metadata') ?? x, id = m.all('meta').find(a => a.attr.name === 'cover')?.attr.content, name = x.all('reference').find(r => r.attr.type === 'cover')?.attr.href ?? x.all('item').find(a => a.attr.id === id || /cover-image/.test(a.attr.properties ?? ''))?.attr.href ?? 'cover.jpg';
  const b = await i.sibling(name).catch(() => null), t = b && mimeOf(b); if (b && t?.startsWith('image/')) images.cover = { type: t, data: b }; if (!info.title) throw new Error('This record names no book.');
  const about = words(m.find('description')) ? m.find('description')!.text : '', subj = m.all('subject').map(words).filter(Boolean).slice(0, 8).join(', '), isbn = m.all('identifier').map(words).find(v => v && /^(urn:isbn:)?97[89][\d-]{10,}$/i.test(v))?.replace(/^urn:isbn:/i, '');
  const f = factsOf(info, { Subjects: subj || undefined, ISBN: isbn }), rows = Object.entries(f).filter(([k, v]) => v && !/Title|Author/.test(k)).map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('');
  return { view: { kind: 'doc', images, css: 'h1{margin:.2em 0 .2em}.by{text-align:center;color:color-mix(in srgb,currentColor 62%,transparent);margin-bottom:2.4em}.cv{text-align:center;margin-bottom:2em}.cv img{max-height:22em;width:auto}table{margin-top:2.4em}th{padding-inline-end:2em;font-weight:500;color:color-mix(in srgb,currentColor 62%,transparent)}', html: `${images.cover ? coverHtml('cover').replace('bk-cover', 'cv') : ''}<h1>${esc(info.title)}</h1>${info.author ? `<p class="by">${esc(info.author)}</p>` : ''}<div>${/<\w+[^>]*>/.test(about) ? about : about.split(/\n\s*\n/).map(p => `<p>${esc(p.trim())}</p>`).join('')}</div>${rows ? `<table>${rows}</table>` : ''}` }, facts: f };
}

export function acsm(b: Bytes): Opened {
  const x = Xml.parse(markup(b)), m = x.find('metadata'), t = (k: string) => words(m?.find(k)); if (!m) throw new Error('This ticket names no book.'); const day = (s?: string) => s && /^\d{4}-\d\d-\d\d/.test(s) ? new Date(s).toLocaleDateString('en', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }) : undefined, kind = t('format') ?? '';
  const lines = ([['Author', t('creator')], ['Publisher', t('publisher')], ['Kind', /epub/.test(kind) ? 'EPUB' : /pdf/.test(kind) ? 'PDF' : undefined], ['Language', factsOf({ language: t('language') }).Language as string | undefined], ['Use before', day(words(x.find('expiration')))], ['Loan ends', day(words(x.find('until')))], ['What this is', 'A ticket that Adobe Digital Editions swaps for the book. The book itself is not inside.']] as [string, string | undefined][]).filter((l): l is [string, string] => !!l[1]);
  return { view: { kind: 'cards', cards: [{ title: t('title') ?? 'A book', lines }] }, facts: {} };
}
