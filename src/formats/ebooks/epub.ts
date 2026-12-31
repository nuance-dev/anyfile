import { Xml, Zip } from '../../core/bytes.ts';
import type { Bitmap, Blobby, Bytes, Opened, Page } from '../../core/types.ts';
import { attrsOf, base64, bind, classes, cut, locked, markup, mimeOf, relink, restyle, tags, type Info, type Part, type Toc } from './book.ts';

const dir = (p: string) => p.slice(0, p.lastIndexOf('/') + 1), plain = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
export const join = (base: string, rel: string) => { const out: string[] = []; for (const s of (rel[0] === '/' ? rel : base + rel).split('/')) if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); return out.join('/'); };
export const words = (x?: Xml) => x?.text.replace(/\s+/g, ' ').trim() || undefined;

export function infoOf(opf: Xml): Info {
  const m = opf.find('metadata') ?? opf, metas = m.all('meta'), named = (n: string) => metas.find(x => x.attr.name === n)?.attr.content, by = m.all('creator').filter(c => { const r = c.attr['opf:role'] ?? c.attr.role ?? metas.find(x => x.attr.refines === `#${c.attr.id}` && x.attr.property === 'role')?.text; return !r || r.trim() === 'aut'; }).map(words).filter(Boolean);
  const n = named('calibre:series'); return { title: words(m.find('title')), author: [...new Set(by)].slice(0, 3).join(', ') || words(m.find('creator')), publisher: words(m.find('publisher')), date: words(m.all('date').find(d => /publication|original/.test(d.attr['opf:event'] ?? '')) ?? m.find('date')), language: words(m.find('language')), series: n && `${n}${named('calibre:series_index') ? ` ${parseFloat(named('calibre:series_index')!)}` : ''}` };
}

/** Fonts in books are often scrambled with the book's own number, so that they cannot simply be copied out. */
async function unfont(b: Bytes, how: string, uid: string): Promise<Bytes> {
  const out = b.slice(); let key: Uint8Array, n: number;
  if (how.includes('idpf.org')) { key = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(uid.replace(/[\u0020\u0009\u000d\u000a]/g, '')))); n = 1040; } else { const h = uid.replace(/^urn:uuid:/i, '').replace(/-/g, '').slice(0, 32); if (!/^[\da-f]{32}$/i.test(h)) return out; key = Uint8Array.from(h.match(/../g)!, x => parseInt(x, 16)); n = 1024; }
  for (let i = 0; i < n && i < out.length; i++) out[i] ^= key[i % key.length]; return out;
}

export async function epub(id: string, bytes: Bytes): Promise<Opened> {
  const zip = new Zip(bytes), lower = new Map([...zip.entries.keys()].map(k => [k.toLowerCase(), k])), real = (p: string) => zip.has(p) ? p : zip.has(plain(p)) ? plain(p) : lower.get(plain(p).toLowerCase());
  const box = real('META-INF/container.xml'), root = (box && plain(Xml.parse(await zip.text(box)).all('rootfile').find(r => /oebps|^$/.test(r.attr['media-type'] ?? ''))?.attr['full-path'] ?? '')) || [...zip.entries.keys()].find(k => /\.opf$/i.test(k)); if (!root || !real(root)) throw new Error('This book has no list of its pages.');
  const opf = Xml.parse(markup(await zip.read(real(root)!))), base = dir(real(root)!), info = infoOf(opf), man = new Map<string, { path: string; type: string; props: string; id: string }>();
  for (const i of opf.find('manifest')?.all('item') ?? []) man.set(i.attr.id, { id: i.attr.id, path: join(base, plain(i.attr.href ?? '')), type: i.attr['media-type'] ?? '', props: i.attr.properties ?? '' });
  const byPath = new Map([...man.values()].map(m => [m.path, m])), metas = opf.all('meta'), pk = opf.find('package'), uid = words(opf.all('identifier').find(x => x.attr.id === pk?.attr['unique-identifier'])) ?? '';

  const enc = new Map<string, string>(), ef = real('META-INF/encryption.xml'); if (ef) for (const e of Xml.parse(await zip.text(ef)).all('EncryptedData')) { const u = e.find('CipherReference')?.attr.URI; if (u) enc.set(plain(u), e.find('EncryptionMethod')?.attr.Algorithm ?? ''); }
  const shut = (p: string) => { const a = enc.get(p); return a !== undefined && !/idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/.test(a); };
  const load = async (p: string) => { const r = real(p); if (!r || shut(p) || (zip.entries.get(r)!.size > 3e8)) return null; let b: Bytes = await zip.read(r); const a = enc.get(p); if (a) { if (/^(font|image)\//.test(mimeOf(b) ?? '')) return b; b = await unfont(b, a, uid); } return b; };

  const cid = metas.find(m => m.attr.name === 'cover')?.attr.content, cover = [...man.values()].find(m => /\bcover-image\b/.test(m.props)) ?? (cid ? man.get(cid) ?? [...man.values()].find(m => m.path.endsWith(cid)) : undefined) ?? [...man.values()].find(m => /^image\//.test(m.type) && /cover/i.test(m.path)), coverPath = cover && /^image\//.test(cover.type) ? cover.path : undefined;
  const refs = opf.find('spine')?.all('itemref') ?? [], spine = refs.filter(r => man.has(r.attr.idref)).map(r => ({ ...man.get(r.attr.idref)!, linear: r.attr.linear !== 'no', layout: r.attr.properties ?? '' })); if (!spine.length) for (const m of man.values()) if (/html/.test(m.type)) spine.push({ ...m, linear: true, layout: '' }); if (!spine.length) throw new Error('This book has no pages.');
  const images: Record<string, Blobby> = {}; if (spine.some(s => shut(s.path))) { const b = coverPath && await load(coverPath), t = b && mimeOf(b); if (b && t) images[coverPath!] = { type: t, data: b }; return locked(info, images, coverPath); }

  const at = new Map(spine.map((s, i) => [s.path, i])), wanted = new Set<string>(), src = (from: string) => (u: string) => { if (/^[a-z][a-z\d+.-]*:/i.test(u)) return null; const p = real(join(dir(from), plain(u.split(/[?#]/)[0]))); if (!p || p.endsWith('/')) return null; wanted.add(p); return `img:${p.replace(/["\\]/g, '')}`; };
  const href = (from: string, n: number) => (h: string) => {
    if (/^(https?|mailto|tel):/i.test(h)) return h;
    if (/^[a-z][a-z\d+.-]*:/i.test(h)) return null;
    const [path, a] = h.split('#', 2), f = path.split('?', 1)[0], k = f ? at.get(join(dir(from), plain(f))) : n;
    return k === undefined || k < 0 ? null : `#c${k}${a ? `-${plain(a)}` : ''}`;
  };
  // A relative @import can expand the same archive entry once per chapter directory.
  // Charge each read in the flowing document, including nested imports.
  let styleBytes = 32 << 20, omitted = false;
  const sheet = async (path: string, seen = new Set<string>()): Promise<string> => {
    const r = real(path);
    if (!r || seen.has(r) || seen.size > 30) return '';
    seen.add(r);
    if (pre && id !== 'ibooks') return pull(markup(await zip.read(r)), r, seen);
    const entry = zip.entries.get(r)!;
    if (entry.size > styleBytes || (entry.method === 0 && entry.packed > styleBytes)) { omitted = true; return ''; }
    const bytes = await zip.read(r, styleBytes);
    styleBytes -= bytes.length;
    if (styleBytes < 0) { omitted = true; return ''; }
    return pull(markup(bytes), r, seen);
  };
  const pull = async (t: string, from: string, seen: Set<string>) => { t = cut(t, '/*', '*/'); let pre = ''; for (const m of t.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?[^;]*;/gi)) pre += await sheet(join(dir(from), plain(m[1])), seen); return pre + t.replace(/@import[^;]*;/gi, '').replace(/url\(\s*(["']?)(?!data:|#|\w+:)([^"')]+)\1\s*\)/gi, (_, q, u) => `url("/${join(dir(from), plain(u)).replace(/"/g, '')}")`); };

  const read = async (n: number, fixed: boolean) => {
    const s = spine[n], t = cut(markup(await zip.read(real(s.path) ?? s.path)), '<!--', '-->'), svg = /svg/.test(s.type) || /\.svg$/i.test(s.path), bi = t.search(/<body[\s>]/i), head = bi < 0 ? t.slice(0, 20000) : t.slice(0, bi), css: string[] = [], html = attrsOf(/<html\b([^>]*)>/i.exec(head)?.[1] ?? ''); let size: [number, number] | undefined, style = '';
    if (/^image\//.test(s.type) && !svg) return { html: `<img src="${src('')(s.path)}" alt="">`, css, cls: '', attrs: '', size };
    tags(head, (name, a, close) => { if (close) return undefined; const x = attrsOf(a); if (/^link$/i.test(name) && /stylesheet/i.test(x.rel ?? '') && !/alternate/i.test(x.rel) && x.href) css.push(join(dir(s.path), plain(x.href))); if (/^meta$/i.test(name) && x.name === 'viewport') { const w = /width\s*=\s*([\d.]+)/.exec(x.content ?? ''), h = /height\s*=\s*([\d.]+)/.exec(x.content ?? ''); if (w && h) size = [+w[1], +h[1]]; } return undefined; });
    for (const m of head.matchAll(/<\?xml-stylesheet\b([^>]*)\?>/gi)) { const x = attrsOf(m[1]); if (x.href && !/alternate/i.test(x.alternate ?? '') && !/paginated|print|speech/i.test(x.media ?? '') && /css/i.test(x.type ?? 'css')) css.push(join(dir(s.path), plain(x.href))); }
    for (const m of head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) style += m[1].replace(/<!\[CDATA\[|\]\]>/g, '');
    let body = t, attr: Record<string, string> = {}; if (svg) { body = t.slice(Math.max(0, t.search(/<svg[\s>]/i))); const v = /viewBox\s*=\s*["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(body); if (v) size ??= [+v[1], +v[2]]; } else if (bi >= 0) { const e = t.indexOf('>', bi), z = t.lastIndexOf('</body'); attr = attrsOf(t.slice(bi + 5, e)); body = t.slice(e + 1, z > e ? z : undefined); }
    body = body.replace(/<epub:switch[\s\S]*?<epub:default[^>]*>([\s\S]*?)<\/epub:default>[\s\S]*?<\/epub:switch>/gi, '$1'); if (!fixed) body = body.replace(/<svg\b[^>]*>\s*<image\b([^>]*?)\/?>(?:\s*<\/image>)?\s*<\/svg>/gi, (_, a) => { const x = attrsOf(a), u = x['xlink:href'] ?? x.href; return u ? `<img src="${u}" alt="">` : ''; });
    // Apple's books draw boxes around their notes, for a page whose places are not kept here.
    if (id === 'ibooks') body = body.replace(/<svg\b(?:(?!<\/svg>)[\s\S])*<\/svg>/gi, m => /<(image|text)\b/i.test(m) ? m : '');
    body = body.replace(/<math\b[\s\S]*?<\/math>/g, m => m.replace(/>\s+</g, '><').replace(/ alttext="Alternative text not available"/g, ''));
    const dirn = attr.dir ?? html.dir, lang = attr.lang ?? attr['xml:lang'] ?? html.lang ?? html['xml:lang'], pre = `c${n}-`;
    const links = { id: (x: string) => pre + x, href: href(s.path, n), src: src(s.path), keepFixed: fixed }, st = attr.style && fixed ? ` style="${relink(`<i style="${attr.style.replace(/"/g, "'")}">`, links).slice(10, -2)}"` : '';
    return { html: (attr.id ? `<a id="${pre}${attr.id.replace(/["<>]/g, '')}"></a>` : '') + relink(body, links), css, style, cls: `${attr.class ?? ''} ${html.class ?? ''}`.trim(), attrs: `${dirn ? ` dir="${dirn.replace(/\W/g, '')}"` : ''}${lang ? ` lang="${lang.replace(/[^\w-]/g, '')}"` : ''}${st}`, size };
  };

  const opt = real('META-INF/com.apple.ibooks.display-options.xml'), apple = opt ? /name="fixed-layout"\s*>\s*true/i.test(await zip.text(opt)) : false, say = (p: string) => words(metas.find(m => m.attr.property === p || m.attr.name === p)) ?? metas.find(m => m.attr.name === p || m.attr.property === p)?.attr.content;
  const pre = apple || say('rendition:layout') === 'pre-paginated' || say('fixed-layout') === 'true';
  if (pre && id !== 'ibooks') {
    // Every page was laid out by hand and has its own size: picture books, comics.
    const leaves = spine.map((s, i) => ({ s, i })).filter(x => x.s.linear), res = /(\d{2,5})\s*x\s*(\d{2,5})/.exec(say('original-resolution') ?? ''), photo = async (i: number): Promise<Bitmap | null> => { const s = leaves[i]?.s; if (!s || !/^image\//.test(s.type) || /svg/.test(s.type)) return null; const b = await load(s.path); return b ? (await import('../scans-comics/comic.ts')).picture(b, s.path) : null; }, face = await photo(0).catch(() => null), first = (face ? [face.w, face.h] as [number, number] : undefined) ?? (await read(leaves[0]?.i ?? 0, true)).size ?? (res ? [+res[1], +res[2]] as [number, number] : [768, 1024] as [number, number]);
    const page = async (i: number): Promise<Page> => {
      const m = await photo(i); if (m) return { w: first[0], h: first[0] * m.h / m.w, image: m };
      const r = await read(leaves[i].i, true), [w, h] = r.size ?? first, use = new Map<string, string>(); let css = ''; for (const c of r.css) css += restyle(await sheet(c), { scope: '', fixed: true, src: src('') }); if (r.style) css += restyle(await pull(r.style, leaves[i].s.path, new Set()), { scope: '', fixed: true, src: src('') });
      const put = async (t: string) => { for (const m of t.matchAll(/img:([^"'<>]+?)(?=["')])/g)) if (!use.has(m[1])) { const b = await load(m[1].replace(/&amp;/g, '&')), ty = b && mimeOf(b); use.set(m[1], b && ty && b.length < 4e7 ? `data:${ty};base64,${base64(b)}` : 'data:,'); } return t.replace(/img:([^"'<>]+?)(?=["')])/g, (_, k) => use.get(k) ?? 'data:,'); };
      return { w, h, html: `<style>.bk{position:relative;margin:0;width:${w}px;height:${h}px;overflow:hidden}\n${await put(css)}</style><div class="bk ${classes(r.cls)}"${r.attrs}>${await put(r.html)}</div>` };
    };
    return { view: { kind: 'pages', count: leaves.length, size: first }, page, facts: { Title: info.title, Author: info.author, Publisher: info.publisher, Pages: leaves.length } };
  }

  const parts: Part[] = [], texts = new Map<string, { text: string; users: number[] }>(); let lost = 0;
  for (let n = 0; n < spine.length; n++) {
    if (!real(spine[n].path)) { lost++; continue; } let r; try { r = await read(n, false); } catch { lost++; continue; }
    for (const c of new Set(r.css)) {
      if (!texts.has(c)) texts.set(c, { text: await sheet(c).catch(() => ''), users: [] });
      texts.get(c)!.users.push(parts.length);
    }
    if (r.style?.trim()) {
      // The same inline CSS can name different files in different chapter directories.
      const base = /url\(|@import/i.test(r.style) ? dir(spine[n].path) : '';
      const k = `<${base.length}:${base}${r.style}`;
      if (!texts.has(k)) texts.set(k, { text: await pull(r.style, spine[n].path, new Set()), users: [] });
      texts.get(k)!.users.push(parts.length);
    }
    parts.push({ id: `c${n}`, html: r.html, cls: r.cls, attrs: r.attrs });
  }
  if (!parts.length) throw new Error('This book has lost its pages.');
  // A stylesheet that every chapter uses speaks to all; any other keeps to its own chapters.
  let css = '', k = 0; for (const { text: t, users } of texts.values()) { const all = users.length === parts.length, cls = `bk-s${k++}`; if (!t || !users.length) continue; if (!all) for (const i of users) parts[i].cls += ` ${cls}`; css += restyle(id === 'ibooks' ? t.replace(/line-height\s*:\s*0?\.\d+em/gi, 'line-height:1.3').replace(/([{;\s])(?:position|top|left|right|bottom|width|height|transform|z-index|opacity|visibility|text-shadow|box-shadow|background(?:-[a-z]+)?|padding(?:-[a-z]+)?)\s*:[^;}]*/gi, '$1') : t, { scope: all ? '' : `.${cls}`, src: src('') }); }

  const toc: Toc[] = [], nav = [...man.values()].find(m => /\bnav\b/.test(m.props)), ncx = man.get(opf.find('spine')?.attr.toc ?? '') ?? [...man.values()].find(m => /ncx/.test(m.type)); if (coverPath) wanted.add(real(coverPath) ?? coverPath);
  const add = (title: string | undefined, from: string, to: string | undefined, depth: number) => { const h = to && href(from, -1)(to); if (title && h) toc.push({ title, href: h, depth }); };
  if (nav && real(nav.path)) { const x = Xml.parse(markup(await zip.read(real(nav.path)!))), el = x.all('nav').find(v => /\btoc\b/.test(v.attr['epub:type'] ?? '')) ?? x.find('nav'); const list = (o: Xml, d: number) => { for (const li of o.of('li')) { const a = li.one('a'); add(words(a), nav.path, a?.attr.href, d); for (const s of li.of('ol')) list(s, d + 1); } }; for (const o of el?.all('ol').slice(0, 1) ?? []) list(o, 0); }
  if (!toc.length && ncx && real(ncx.path)) { const pts = (o: Xml, d: number) => { for (const p of o.of('navPoint')) { add(words(p.one('navLabel')), ncx.path, p.one('content')?.attr.src, d); pts(p, d + 1); } }; const m = Xml.parse(markup(await zip.read(real(ncx.path)!))).find('navMap'); if (m) pts(m, 0); }

  let sum = 0, big = 0; for (const p of wanted) { const z = zip.entries.get(p); if (!z) continue; if ((sum += z.size) > 6e8) { big++; continue; } const b = await load(p).catch(() => null), t = b && (mimeOf(b) ?? (/^(audio|video)\//.test(byPath.get(p)?.type ?? '') ? byPath.get(p)!.type : null)); if (b && t) images[p.replace(/["\\]/g, '')] = { type: t, data: b }; }
  return bind({ info, parts, css, images, cover: coverPath && (real(coverPath) ?? coverPath), toc, facts: { Styles: omitted ? 'Some styles were too large' : undefined, Missing: lost ? `${lost} ${lost > 1 ? 'chapters' : 'chapter'}` : undefined, 'Left out': big ? `${big} pictures, too large` : undefined } });
}
