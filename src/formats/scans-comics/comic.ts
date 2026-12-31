// Comics: pictures in a box, in the order a person would count them, and what the box says about the story.
import { ascii, decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Bitmap, Blobby, Bytes, Opened, Page } from '../../core/types.ts';
import { packing, unpack } from './unpack.ts';

const PLAIN: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml' };
const OTHER: Record<string, string> = { jxl: 'jxl', jp2: 'jp2', heic: 'heic', heif: 'heif', tif: 'tiff', tiff: 'tiff' };
const extOf = (p: string) => p.toLowerCase().split('.').pop()!, base = (p: string) => p.split('/').pop()!;
const isPicture = (p: string) => (extOf(p) in PLAIN || extOf(p) in OTHER) && !/(^|\/)(__macosx\/|\._|\.)/i.test(p);
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** 2 before 10, folder by folder. */
export const natural = (a: string, b: string) => { const x = a.split('/'), y = b.split('/'); for (let i = 0; i < Math.min(x.length, y.length); i++) { const c = order.compare(x[i], y[i]); if (c) return c; } return x.length - y.length || (a < b ? -1 : 1); };

/** What the bytes are, whatever the name says. */
function kindOf(b: Bytes, name: string) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg'; if (ascii(b, 1, 3) === 'PNG') return 'png'; if (ascii(b, 0, 4) === 'GIF8') return 'gif'; if (ascii(b, 0, 2) === 'BM') return 'bmp'; if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (ascii(b, 4, 4) === 'ftyp') return /avi[fs]/.test(ascii(b, 8, 24)) ? 'avif' : 'heic'; if ((b[0] === 0xff && b[1] === 0x0a) || ascii(b, 4, 4) === 'JXL ') return 'jxl'; if (ascii(b, 4, 4) === 'jP  ') return 'jp2'; if (/^(II\*\0|MM\0\*)/.test(ascii(b, 0, 4))) return 'tif'; return extOf(name);
}
/** Width and height, read from the first bytes. */
function measure(b: Bytes, kind: string): [number, number] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    if (kind === 'png') return [v.getUint32(16), v.getUint32(20)]; if (kind === 'gif') return [v.getUint16(6, true), v.getUint16(8, true)]; if (kind === 'bmp') return [v.getInt32(18, true), Math.abs(v.getInt32(22, true))];
    if (kind === 'webp') { const t = ascii(b, 12, 4); if (t === 'VP8X') return [(v.getUint32(24, true) & 0xffffff) + 1, (v.getUint32(26, true) >>> 8) + 1]; if (t === 'VP8L') { const n = v.getUint32(21, true); return [(n & 16383) + 1, (n >>> 14 & 16383) + 1]; } return [v.getUint16(26, true) & 16383, v.getUint16(28, true) & 16383]; }
    if (kind === 'jpg') for (let p = 2, turned = false; p + 9 < b.length;) { if (b[p] !== 255) { p++; continue; } const m = b[p + 1]; if (m === 255) { p++; continue; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { const h = v.getUint16(p + 5), w = v.getUint16(p + 7); return turned ? [h, w] : [w, h]; } if (m === 0xda) return null; if (m === 0xe1 && ascii(b, p + 4, 4) === 'Exif') turned = turn(v, p + 10) > 4; p += m === 0xd8 || m === 1 || (m >= 0xd0 && m < 0xd8) ? 2 : 2 + v.getUint16(p + 2); }
    if (kind === 'avif') for (let p = 0; p < Math.min(b.length - 16, 4096); p++) if (b[p] === 0x69 && ascii(b, p, 4) === 'ispe') return [v.getUint32(p + 8), v.getUint32(p + 12)];
    if (kind === 'svg') { const m = ascii(b, 0, 4096).match(/viewBox\s*=\s*["'][-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/); if (m) return [+m[1], +m[2]]; }
  } catch { /* cut off */ } return null;
}
const turn = (v: DataView, t: number) => { try { const le = v.getUint8(t) === 73, at = t + v.getUint32(t + 4, le), n = v.getUint16(at, le); for (let i = 0; i < n; i++) if (v.getUint16(at + 2 + i * 12, le) === 0x112) return v.getUint16(at + 10 + i * 12, le); } catch { /* no turn */ } return 1; };

export async function picture(b: Bytes, name: string): Promise<Bitmap> {
  if (b.length < 16) throw new Error('This page is empty'); const kind = kindOf(b, name);
  if (kind in OTHER) { const open = (kind === 'tif' || kind === 'tiff' ? await import('../image-film/open.ts') : await import('../image-modern/open.ts')).default, o = await open(OTHER[kind], { name, ext: kind, bytes: b, sibling: async () => null }), v = o.view.kind === 'image' ? o.view : o.view.kind === 'pages' && o.page ? (await o.page(0)).image : undefined; if (v && (v.rgba || v.blob)) return { w: v.w, h: v.h, rgba: v.rgba, blob: v.blob }; throw new Error('This page could not be read'); }
  if (!(kind in PLAIN)) throw new Error('This page is not a picture'); const s = measure(b, kind); if (!s || !(s[0] > 0) || !(s[1] > 0)) throw new Error('This page is damaged'); return { w: s[0], h: s[1], blob: { type: PLAIN[kind], data: b } satisfies Blobby };
}

interface Leaf { name?: string; key: string; read(): Promise<Bytes>; over?(w: number, h: number): string }
interface Story { leaves: Leaf[]; facts: Record<string, string | undefined> }

/** All pages are as wide as each other, as in a bound book. */
async function book({ leaves, facts }: Story): Promise<Opened> {
  if (!leaves.length) throw new Error('There are no pages in this comic'); const W = 800; let shape: [number, number] = [W, 1200], why: unknown, ok = false;
  const page = async (i: number): Promise<Page> => { const l = leaves[i], m = await picture(await l.read(), l.key), h = W * m.h / m.w, svg = l.over?.(m.w, m.h); return { w: W, h, image: m, ...(svg ? { svg } : {}), ...(l.name ? { name: l.name } : {}) }; };
  for (let i = 0; i < Math.min(5, leaves.length) && !ok; i++) try { const p = await page(i); shape = [p.w, p.h]; ok = true; } catch (e) { why ??= e; } if (!ok) throw why;
  return { view: { kind: 'pages', count: leaves.length, size: shape }, page, facts: { ...facts, Pages: leaves.length } };
}

/** ComicInfo.xml, which most comic programs write. */
function told(xml: string): { facts: Story['facts']; marks: Map<number, string> } {
  const x = Xml.parse(xml), root = x.find('ComicInfo'), get = (t: string) => root?.one(t)?.text.trim() || undefined, series = get('Series'), n = get('Number'), marks = new Map<number, string>(); for (const p of root?.all('Page') ?? []) if (p.attr.Bookmark) marks.set(+p.attr.Image, p.attr.Bookmark);
  const y = get('Year'), rtl = get('Manga') === 'YesAndRightToLeft'; return { marks, facts: { Title: get('Title'), Series: series && (n ? `${series}, no. ${n}` : series), Writer: get('Writer'), Artist: get('Penciller'), Publisher: get('Publisher'), Year: y && +y > 0 ? y : undefined, Reads: rtl ? 'Right to left' : undefined } };
}

export async function comic(b: Bytes): Promise<Opened> { return book(await story(b)); }
async function story(b: Bytes): Promise<Story> {
  const box = await unpack(b), files = box.files, text = async (p: string) => decodeText(await box.read(p));
  const plan = files.find(f => /\.acbf$/i.test(f.path) && !base(f.path).startsWith('.')); if (plan) try { const s = acbf(await text(plan.path), async p => { const f = files.find(f => f.path === p) ?? files.find(f => base(f.path) === base(p)); if (!f) throw new Error('This page is missing'); return box.read(f.path); }); if (s.leaves.length) return s; } catch { /* the pictures are still there */ }
  const pics = files.filter(f => isPicture(f.path)).sort((a, b) => natural(a.path, b.path)); let facts: Story['facts'] = {}, marks = new Map<number, string>();
  const info = files.find(f => base(f.path).toLowerCase() === 'comicinfo.xml'); if (info) try { ({ facts, marks } = told(await text(info.path))); } catch { /* the pictures matter more */ }
  return { facts, leaves: pics.map((f, i) => ({ key: f.path, name: marks.get(i), read: () => box.read(f.path) })) };
}

/** A box of comics with a list of them: "file.cbz:Title" on each line. */
export async function collection(b: Bytes): Promise<Opened> {
  const box = await unpack(b), at = box.files.find(f => base(f.path).toLowerCase() === 'comics.txt'), leaves: Leaf[] = [], titles: string[] = []; let why: unknown;
  const rows = at ? decodeText(await box.read(at.path)).split(/\r?\n/).map(l => { const i = l.indexOf(':'); return i < 0 ? [l.trim(), ''] : [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }).filter(r => r[0]) : box.files.filter(f => /\.cb[z7rta]$/i.test(f.path)).map(f => f.path).sort(natural).map(p => [p, '']);
  for (const [file, title] of rows.slice(0, 500)) { const f = box.files.find(f => f.path === file) ?? box.files.find(f => base(f.path) === base(file)); if (!f) continue; try { const s = await story(await box.read(f.path)), t = title || s.facts.Title || base(file).replace(/\.\w+$/, ''); s.leaves.forEach((l, i) => leaves.push(i ? l : { ...l, name: t })); if (s.leaves.length) titles.push(t); } catch (e) { why ??= e; } }
  if (!leaves.length && why) throw why; return book({ leaves, facts: { Comics: titles.length > 6 ? `${titles.length}` : titles.join(', ') || undefined } });
}

/* ACBF: a comic told in XML, with its words kept apart from the drawings */
const hue = (c: string | undefined) => c && /^#[\da-f]{3,8}$/i.test(c) ? c : '';
function layer(n: Xml, seen: boolean) {
  const paper = hue(n.attr.bgcolor) || '#fff'; return (w: number, h: number) => {
    const out: string[] = []; for (const a of n.of('text-area').slice(0, 500)) {
      const p = (a.attr.points ?? '').trim().split(/\s+/).map(q => q.split(',').map(Number)).filter(q => q.length === 2 && q.every(Number.isFinite)); if (p.length < 3) continue; const xs = p.map(q => q[0]), ys = p.map(q => q[1]), x = Math.min(...xs), y = Math.min(...ys), W = Math.max(...xs) - x, H = Math.max(...ys) - y, lines = a.of('p').map(p => p.text.replace(/\s+/g, ' ').trim()).filter(Boolean), len = lines.join(' ').length; if (!len || W < 2 || H < 2) continue;
      const word = Math.max(...lines.join(' ').split(' ').map(s => s.length)), px = Math.max(4, Math.min(h / 28, Math.sqrt(W * H * .8 / (len * .6 * 1.2)), W * .92 / (word * .62), H * .8 / (lines.length * 1.15))), dark = a.attr.inverted === 'true', turn = +(a.attr['text-rotation'] ?? 0) || 0;
      if (seen && a.attr.transparent !== 'true') out.push(`<polygon points="${p.map(q => q.join(',')).join(' ')}" fill="${hue(a.attr.bgcolor) || paper}"/>`);
      out.push(`<foreignObject x="${x}" y="${y}" width="${W}" height="${H}"${turn ? ` transform="rotate(${turn} ${x + W / 2} ${y + H / 2})"` : ''}><div style="height:100%;display:grid;align-content:center;text-align:center;overflow-wrap:break-word;font:500 ${px}px/1.15 'Comic Neue','Comic Sans MS','Chalkboard SE',sans-serif;color:${seen ? dark ? '#fff' : '#111' : 'transparent'}">${lines.map(l => `<div>${esc(l)}</div>`).join('')}</div></foreignObject>`);
    } return out.length ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${out.join('')}</svg>` : '';
  };
}
/** Forgiving: a cut-off picture still shows its top. */
const base64 = (s: string) => { s = s.replace(/[^A-Za-z\d+/]/g, ''); return atob(s.length % 4 === 1 ? s.slice(0, -1) : s); };
export function acbf(s: string, near?: (p: string) => Promise<Bytes>): Story {
  // Pictures are kept as text of many megabytes. They are lifted out before the rest is read.
  const store = new Map<string, string>(); s = s.replace(/<(?:\w+:)?binary\b([^>]*)>([^<]*)(?:<\/(?:\w+:)?binary\s*>|$)/g, (_, a: string, d: string) => { const id = a.match(/\bid\s*=\s*["']([^"']*)/)?.[1]; if (id) store.set(id, d); return ''; });
  const x = Xml.parse(s).find('ACBF'); if (!x) throw new Error('This comic is damaged or empty'); const info = x.find('book-info'), pub = x.find('publish-info'), pick = (l: Xml[] | undefined) => (l?.find(n => /^en/i.test(n.attr.lang ?? '')) ?? l?.[0]);
  const read = async (href: string): Promise<Bytes> => { let id = href.replace(/^#/, ''); try { id = decodeURIComponent(id); } catch { /* as written */ } const d = store.get(id) ?? store.get(href.slice(1)); if (d !== undefined) { const t = base64(d), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; } if (href[0] !== '#' && !/^\w+:/.test(href) && near) return near(id.replace(/^\.?\//, '')); throw new Error('This page is kept in a file that is not here'); };
  // A language marked show="false" is already drawn in the picture: its words are only there to be found.
  const langs = info?.one('languages')?.of('text-layer') ?? [], drawn = langs.find(l => /^false$/i.test(l.attr.show ?? '')), lang = drawn ?? pick(langs), want = lang?.attr.lang;
  const leaf = (n: Xml | undefined): Leaf[] => { const href = n?.one('image')?.attr.href; if (!n || !href) return []; const ls = n.of('text-layer'), t = ls.find(l => l.attr.lang === want) ?? (drawn ? undefined : pick(ls)); return [{ key: href, name: pick(n.of('title'))?.text.trim() || undefined, read: () => read(href), over: t && layer(t, !drawn) }]; };
  const cover = info?.one('coverpage'), first = leaf(cover), rest = (x.find('body')?.of('page') ?? []).flatMap(leaf), leaves = rest.length && first[0]?.key === rest[0].key ? rest : [...first, ...rest];
  const people = info?.of('author').map(a => ['first-name', 'middle-name', 'last-name'].map(t => a.one(t)?.text.trim()).filter(Boolean).join(' ') || a.one('nickname')?.text.trim()).filter(Boolean), sq = info?.one('sequence'), date = pub?.one('publish-date');
  return { leaves, facts: { Title: pick(info?.of('book-title'))?.text.trim() || undefined, Series: sq?.attr.title ? `${sq.attr.title}${sq.text.trim() ? `, no. ${sq.text.trim()}` : ''}` : undefined, By: people?.length ? [...new Set(people)].join(', ') : undefined, Publisher: pub?.one('publisher')?.text.trim() || undefined, Year: (date?.attr.value ?? date?.text)?.match(/\d{4}/)?.[0] } };
}
export const acbfFile = (b: Bytes) => packing(b) ? comic(b) : book(acbf(decodeText(b)));
