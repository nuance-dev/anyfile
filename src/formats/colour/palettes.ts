// Palettes and swatch books, one small reader each.
import { decodeText, Reader, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { color10, hsb, labRgb, swop } from '../photoshop/color.ts';
import { base, hsl, palette, type Group, type RGB, type Swatch } from './draw.ts';

const one = (list: Swatch[], cols?: number): Group[] => [{ list, cols }], from = (h: string): RGB => { h = h.replace(/^#|^0x/i, ''); if (h.length < 6) h = [...h].map(c => c + c).join(''); const n = parseInt(h.slice(-6), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
const grey = (v: number): RGB => [v * 255, v * 255, v * 255], unit = (v: number[]): RGB => [v[0] * 255, v[1] * 255, v[2] * 255], u16be = new TextDecoder('utf-16be');
const xyzRgb = (x: number, y: number, z: number): RGB => { const f = (t: number) => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116, a = f(x / 0.9642), b = f(y), c = f(z / 0.8249); return labRgb(116 * b - 16, 500 * (a - b), 200 * (b - c)); };
/** Values between 0 and 1 in the space a file names. */
function mixed(model: string, v: number[]): RGB | null { model = model.toUpperCase(); if (v.some(x => !Number.isFinite(x))) return null; if (/^S?RGB/.test(model) && v.length >= 3) return unit(v); if (model === 'CMYK' && v.length >= 4) return swop(v); if (model === 'CMY' && v.length >= 3) return swop([...v.slice(0, 3), 0]); if ((model === 'HSV' || model === 'HSB') && v.length >= 3) return hsb(v[0] * 360, v[1], v[2]); return null; }

const readers: Record<string, (b: Bytes, name: string) => Opened | Promise<Opened>> = {
  'adobe-swatches': (b, name) => {
    const r = new Reader(b, false, 4); r.skip(4); const n = r.u32(), top: Group = { list: [] }, groups = [top]; let now = top, inks = 0;
    for (let i = 0; i < n && r.left >= 6; i++) {
      const type = r.u16(), end = r.pos + 4 + r.u32(), str = () => { const k = r.u16(); return u16be.decode(r.bytes(k * 2)).replace(/\0.*$/s, ''); };
      if (type === 0xc001) groups.push(now = { name: str(), list: [] }); else if (type === 0xc002) now = groups.length > 1 ? (groups.push({ list: [] }), groups[groups.length - 1]) : top;
      else if (type === 1) { const nm = str(), m = r.str(4).trim(), k = m === 'CMYK' ? 4 : m === 'Gray' ? 1 : 3, v = Array.from({ length: k }, () => r.f32()), c = m === 'Gray' ? grey(v[0]) : m === 'LAB' || m === 'Lab' ? labRgb(v[0] * 100, v[1], v[2]) : mixed(m, v); if (m === 'CMYK') inks++; if (c) now.list.push({ name: /^(\s*|#?[\da-f]{6}|R=\d+ G=\d+ B=\d+|RGB \d.*)$/i.test(nm) ? undefined : nm, rgb: c }); }
      r.seek(Math.min(b.length, end));
    }
    return palette(groups, base(name), { 'Printing inks': inks || undefined });
  },
  'photoshop-swatches': (b, name) => {
    const r = new Reader(b, false); let best: Swatch[] = [];
    while (r.left >= 4) { const v = r.u16(), n = r.u16(), list: Swatch[] = []; if (v < 1 || v > 2 || !n) break; for (let i = 0; i < n && r.left >= 10; i++) { const p = r.pos, s = b[p] << 8 | b[p + 1]; r.skip(10); const c = s === 9 ? swop([2, 4, 6, 8].map(k => (b[p + k] << 8 | b[p + k + 1]) / 10000)) : color10(b, p, swop); let nm: string | undefined; if (v === 2) { const l = r.u32(); nm = u16be.decode(r.bytes(Math.min(l * 2, r.left))).replace(/\0.*$/s, ''); } if (c) list.push({ rgb: c, name: nm || undefined }); } best = list; }
    return palette(one(best), base(name));
  },
  'photoshop-colour-book': (b, name) => {
    const r = new Reader(b, false, 8), str = () => { const n = r.u32(); return u16be.decode(r.bytes(n * 2)).replace(/^"|"$/g, '').replace(/^\$\$\$[^=]*=/, '').replace(/\^R/g, '\u00ae').replace(/\^C/g, '\u00a9'); };
    const title = str(), pre = str(), post = str(); str(); const n = r.u16(), page = r.u16(); r.skip(2); const space = r.u16(), list: Swatch[] = [];
    for (let i = 0; i < n && r.left > 10; i++) { const nm = str(); r.skip(6); const v = [...r.bytes(space === 2 ? 4 : 3)], c = space === 0 ? v as RGB : space === 2 ? swop(v.map(x => 1 - x / 255)) : space === 7 ? labRgb(v[0] / 2.55, v[1] - 128, v[2] - 128) : null; if (!c) throw new Error('This colour book counts its colours in a way we do not know.'); if (nm.trim()) list.push({ name: `${pre}${nm}${post}`.trim(), rgb: c }); }
    return palette([{ name: title || undefined, list }], title || base(name), { 'Colours on a page': page || undefined });
  },
  'colour-table': (b, name) => {
    let n = 256, clear = -1; if (b.length >= 772) { const c = b[768] << 8 | b[769], t = b[770] << 8 | b[771]; if (c && c <= 256) n = c; if (t < n) clear = t; } else { while (n > 1 && !b[n * 3 - 1] && !b[n * 3 - 2] && !b[n * 3 - 3]) n--; if (n > 16) n = 256; }
    return palette(one(Array.from({ length: n }, (_, i) => ({ rgb: [b[i * 3], b[i * 3 + 1], b[i * 3 + 2]] as RGB, a: i === clear ? 0 : 1 })), n > 96 ? 16 : undefined), base(name));
  },
  'gimp-palette': (b, name) => {
    const list: Swatch[] = [], t = decodeText(b); for (const m of t.matchAll(/^[ \t]*(\d+)[ \t]+(\d+)[ \t]+(\d+)(?:[ \t]+(.*?))?[ \t]*\r?$/gm)) { if (+m[1] > 255 || +m[2] > 255 || +m[3] > 255) continue; const s = m[4]?.trim(); list.push({ rgb: [+m[1], +m[2], +m[3]], name: s && !/^(untitled|#?[\da-f]{6}|index \d+|\(?\d+[ ,]+\d+[ ,]+\d+\)?)$/i.test(s) ? s : undefined }); }
    const title = /^Name:[ \t]*(.+?)\s*$/m.exec(t)?.[1]; return palette(one(list, +(/^Columns:\s*(\d+)/m.exec(t)?.[1] ?? 0) || undefined), title || base(name));
  },
  'riff-palette': (b, name) => {
    const r = new Reader(b, true, 12); while (r.left >= 8) { const id = r.str(4), n = r.u32(), end = r.pos + n + (n & 1); if (id === 'data') { r.skip(2); const k = Math.min(r.u16(), r.left >> 2); return palette(one(Array.from({ length: k }, () => { const c = r.bytes(4); return { rgb: [c[0], c[1], c[2]] as RGB }; })), base(name)); } r.seek(end); } throw new Error('This palette has no colours in it.');
  },
  'jasc-palette': (b, name) => palette(one(decodeText(b).split(/\r\n?|\n/).slice(3).map(l => l.trim().split(/\s+/).map(Number)).filter(v => v.length >= 3 && v.every(x => x >= 0 && x <= 255)).map(v => ({ rgb: [v[0], v[1], v[2]] as RGB, a: v[3] === undefined ? 1 : v[3] / 255 }))), base(name)),
  'apple-colours': (b, name) => {
    const o = plist(b), all = o.$objects as unknown[], top = o.$top as Record<string, unknown>; if (!Array.isArray(all) || !top) throw new Error('This colour list is of a kind we cannot read yet.');
    const at = (x: unknown): any => x instanceof Uid ? all[x.n] : x, root = at(top.root) ?? top, items = (x: unknown): any[] => { const a = at(x); return (Array.isArray(a) ? a : a?.['NS.objects'] ?? []).map(at); }, cs = items(root.NSColors ?? root['NSColorListColors']), ks = items(root.NSKeys ?? root['NSColorListKeys']), txt = (d: unknown) => d instanceof Uint8Array ? decodeText(d).replace(/\0/g, '').trim().split(/\s+/).map(Number) : null;
    const see = (c: any, deep = 0): Swatch | null => { if (!c || deep > 3) return null; const s = c.NSColorSpace, rgb = txt(c.NSRGB), k = txt(c.NSCMYK), w = txt(c.NSWhite), v = rgb ? unit(rgb) : k ? swop(k) : w ? grey(w[0]) : null; if (v) return { rgb: v, a: (rgb ? rgb[3] : k ? k[4] : w![1]) ?? 1 }; return s === 6 ? see(at(c.NSColor), deep + 1) : null; };
    return palette(one(cs.flatMap((c, i) => { const s = see(c); return s ? [{ ...s, name: typeof ks[i] === 'string' ? ks[i] : undefined }] : []; })), base(name));
  },
  'office-colours': (b, name) => palette(one(Xml.parse(decodeText(b)).all('color').filter(c => c.attr['draw:color']).map(c => ({ rgb: from(c.attr['draw:color']), name: c.attr['draw:name'] }))), base(name)),
  'sketch-palette': (b, name) => {
    const j = JSON.parse(decodeText(b)), pick = (c: any): Swatch => typeof c === 'string' ? { rgb: from(c) } : { rgb: unit([c.red, c.green, c.blue]), a: c.alpha ?? 1, name: c.name || undefined }, got = (j.colors ?? []).filter((c: any) => c && (typeof c === 'string' || typeof c.red === 'number')).map(pick); return palette(one(got), base(name));
  },
  'krita-palette': async (b, name) => {
    const z = new Zip(b), set = Xml.parse(await z.text('colorset.xml')).find('ColorSet'); if (!set) throw new Error('This palette has no colours in it.');
    const read = (n: Xml): (Swatch & { r: number; c: number })[] => n.of('ColorSetEntry').flatMap(e => { let rgb: RGB | null = null; const q = (x: Xml, ...k: string[]) => k.map(a => +(x.attr[a] ?? 0)); for (const x of e.nodes) { const t = x.tag; if (t === 'RGB' || t === 'sRGB') rgb = unit(q(x, 'r', 'g', 'b')); else if (t === 'CMYK') rgb = swop(q(x, 'c', 'm', 'y', 'k')); else if (t === 'Lab') { const [L, a, bb] = q(x, 'L', 'a', 'b'); rgb = labRgb(L * 100, a * 255 - 128, bb * 255 - 128); } else if (t === 'Gray') rgb = grey(q(x, 'g')[0]); else if (t === 'XYZ') rgb = xyzRgb(...q(x, 'x', 'y', 'z') as RGB); } const p = e.one('Position'); return rgb ? [{ rgb, name: e.attr.name && !/^\d+$/.test(e.attr.name) ? e.attr.name : undefined, r: +(p?.attr.row ?? 0), c: +(p?.attr.column ?? 0) }] : []; }).sort((x, y) => x.r - y.r || x.c - y.c);
    return palette([{ list: read(set), cols: +(set.attr.columns ?? 0) || undefined }, ...set.of('Group').map(g => ({ name: g.attr.name, list: read(g) }))], set.attr.name || base(name), { Note: set.attr.comment || undefined });
  },
  swatchbook: async (b, name) => {
    const x = Xml.parse(await new Zip(b).text('swatchbook.xml')), mats = new Map<string, Swatch>(), titleOf = (n: Xml) => { const m = n.one('metadata'), t = m?.of('title') ?? []; return (t.find(q => !q.attr['xml:lang']) ?? t[0])?.text.trim(); };
    for (const c of x.find('materials')?.nodes ?? []) { const id = c.one('metadata')?.one('identifier')?.text ?? c.attr.id; for (const v of c.of('values')) { const n = v.text.trim().split(/\s+/).map(Number), m = (v.attr.model ?? '').toUpperCase(), rgb = m === 'GRAY' ? grey(1 - n[0]) : m === 'LAB' ? labRgb(n[0], n[1], n[2]) : m === 'XYZ' ? xyzRgb(n[0] / 100, n[1] / 100, n[2] / 100) : m === 'HSL' ? hsl(n[0] * 360, n[1], n[2]) : mixed(m, n); if (rgb && id) { mats.set(id, { rgb, name: titleOf(c) || id }); break; } } }
    const groups: Group[] = [{ list: [] }], walk = (n: Xml, g: Group) => { for (const k of n.nodes) { if (k.is('swatch')) { const s = mats.get(k.attr.material ?? k.attr.id ?? k.text.trim()); if (s) g.list.push(s); } else if (k.is('group')) { const q: Group = { name: titleOf(k), list: [] }; groups.push(q); walk(k, q); } } }, book = x.find('book'); if (book) walk(book, groups[0]);
    const t = titleOf(x.find('SwatchBook') ?? x); return palette(groups.some(g => g.list.length) ? groups : one([...mats.values()]), t || base(name));
  },
  'scribus-colours': (b, name) => {
    const x = Xml.parse(decodeText(b)).find('SCRIBUSCOLORS'); return palette(one((x?.all('COLOR') ?? []).flatMap(c => { const a = c.attr, n = (...k: string[]) => k.map(q => +(a[q] ?? 0)); let rgb: RGB | null = null; if (a.RGB) rgb = from(a.RGB); else if (a.CMYK) rgb = swop([1, 3, 5, 7].map(i => parseInt(a.CMYK.slice(i, i + 2), 16) / 255)); else if (a.SPACE === 'RGB') rgb = n('R', 'G', 'B') as RGB; else if (a.SPACE === 'CMYK') rgb = swop(n('C', 'M', 'Y', 'K').map(v => v / 100)); else if (/lab/i.test(a.SPACE ?? '')) { const v = n('L', 'A', 'B'); rgb = labRgb(v[0], v[1], v[2]); } return rgb ? [{ rgb, name: a.NAME?.trim() }] : []; })), x?.attr.Name || base(name));
  },
  'corel-palette': (b, name) => {
    const x = Xml.parse(decodeText(b)), p = x.find('palette'), look = (c: Xml): RGB | null => { const m = (c.attr.cs ?? '').toUpperCase(), v = (c.attr.tints ?? '').split(',').map(Number); return m === 'LAB' && v.length > 2 ? labRgb(v[0] * 100, v[1] * 255 - 128, v[2] * 255 - 128) : m === 'GRAY' ? grey(v[0]) : mixed(m, v); }, spots = new Map<string, RGB>(); for (const c of x.find('colorspaces')?.of('cs') ?? []) { const q = c.of('color').map(look).find(Boolean); if (q) spots.set(c.attr.name, q); }
    const get = (n: Xml) => n.of('color').flatMap(c => { const k = look(c) ?? spots.get(c.attr.cs ?? ''); return k ? [{ rgb: k, name: c.attr.name || (spots.has(c.attr.cs ?? '') ? c.attr.cs : undefined) }] : []; }), set = p?.one('colors'), pages = set?.of('page') ?? [];
    return palette(pages.length ? pages.map(g => ({ name: pages.length > 1 ? g.attr.name : undefined, list: get(g) })) : one(set ? get(set) : []), p?.attr.name || base(name));
  },
  'autocad-colour-book': (b, name) => {
    const x = Xml.parse(decodeText(b)), title = x.find('bookName')?.text.trim(), entry = (n: Xml): Swatch[] => n.of('colorEntry').flatMap(e => { const v = ['red', 'green', 'blue'].map(k => parseInt(e.find(k)?.text ?? '')); return v.some(q => !(q >= 0 && q <= 255)) ? [] : [{ rgb: v as RGB, name: e.one('colorName')?.text.trim() }]; });
    return palette([{ name: title, list: x.all('colorPage').flatMap(entry) }], title || base(name));
  },
  'office-theme-colours': (b, name) => {
    const x = Xml.parse(decodeText(b)).find('clrScheme'); if (!x) throw new Error('This theme has no colours in it.'); const read = (k: string) => { const c = x.one(k)?.nodes[0]; return c ? from(c.attr.lastClr ?? c.attr.val ?? '000000') : null; }, KEYS = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'], NAMES = ['Background', 'Text', 'Background 2', 'Text 2', 'Accent 1', 'Accent 2', 'Accent 3', 'Accent 4', 'Accent 5', 'Accent 6'];
    const cols = KEYS.map((k, i) => ({ name: NAMES[i], rgb: read(k) })).filter((c): c is { name: string; rgb: RGB } => !!c.rgb), list: Swatch[] = cols.map(c => ({ ...c }));
    for (let i = 0; i < 5; i++) for (const c of cols) { const [h, s, l] = toHsl(c.rgb), t = l > 0.999 ? [-5, -15, -25, -35, -50] : l > 0.8 ? [-10, -25, -50, -75, -90] : l > 0.2 ? [80, 60, 40, -25, -50] : l > 0.001 ? [90, 75, 50, 25, 10] : [50, 35, 25, 15, 5], k = t[i] / 100; list.push({ rgb: hsl(h, s, k > 0 ? l * (1 - k) + k : l * (1 + k)), name: k > 0 ? `${t[i]}% lighter` : `${-t[i]}% darker` }); }
    const link = ['hlink', 'folHlink'].flatMap((k, i) => { const c = read(k); return c ? [{ rgb: c, name: ['Link', 'Visited link'][i] }] : []; }); return table(cols.length, list, link, x.attr.name || base(name), base(name));
  },
  cxf: (b, name) => {
    const x = Xml.parse(decodeText(b)), list = x.all('Object').flatMap(o => { const v = o.one('ColorValues') ?? o, n = (e: Xml, ...k: string[]) => k.map(q => +(e.one(q)?.text ?? NaN)), s = v.find('ColorSRGB') ?? v.find('ColorRGB'), l = v.find('ColorCIELab'), z = v.find('ColorCIEXYZ'), k = v.find('ColorCMYK'); let rgb: RGB | null = null; if (l) rgb = labRgb(...n(l, 'L', 'A', 'B') as RGB); else if (s) { const q = n(s, 'R', 'G', 'B') as RGB, m = +(s.attr.MaxRange ?? 255); rgb = q.map(a => a / m * 255) as RGB; } else if (z) rgb = xyzRgb(...n(z, 'X', 'Y', 'Z').map(a => a / 100) as RGB); else if (k) rgb = swop(n(k, 'Cyan', 'Magenta', 'Yellow', 'Black').map(a => a / 100)); return rgb && rgb.every(Number.isFinite) ? [{ rgb, name: o.attr.Name || o.attr.Id }] : []; });
    if (!list.length) throw new Error('This file holds measurements but no finished colours.'); return palette(one(list), x.find('Description')?.text.trim() || base(name));
  },
  cgats: (b, name) => cgats(decodeText(b), name),
  'fractint-map': (b, name) => palette(one([...decodeText(b).matchAll(/^[ \t]*(\d+)[ \t,]+(\d+)[ \t,]+(\d+)/gm)].slice(0, 256).map(m => ({ rgb: [+m[1], +m[2], +m[3]].map(v => Math.min(255, v)) as RGB }))), base(name)),
  'raster-colours': (b, name) => palette(one([...decodeText(b).matchAll(/^[ \t]*(-?[\d.]+)[ \t]+(\d+)[ \t]+(\d+)[ \t]+(\d+)(?:[ \t]+(.*?))?[ \t]*\r?$/gm)].map(m => ({ rgb: [+m[2], +m[3], +m[4]] as RGB, name: m[5]?.trim() && !/^\d+$/.test(m[5]) ? m[5].trim() : `Value ${m[1]}` }))), base(name)),
};

/** The grid Office shows: the theme on top, its lighter and darker shades beneath. */
function table(cols: number, list: Swatch[], link: Swatch[], title: string, name: string): Opened {
  const S = 92, G = 12; let s = `<text x="36" y="58" font-family="Inter,system-ui,sans-serif" font-size="22" font-weight="600" fill="#1c1c1e">${title.replace(/[&<>]/g, '')}</text>`; const cell = (c: Swatch, x: number, y: number, h: number, r: number) => { const f = `#${c.rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`; return `<rect x="${x}" y="${y}" width="${S}" height="${h}" rx="${r}" fill="${f}"/>${Math.min(...c.rgb) > 225 ? `<rect x="${x + .5}" y="${y + .5}" width="${S - 1}" height="${h - 1}" rx="${r}" fill="none" stroke="#000" stroke-opacity=".12"/>` : ''}`; };
  list.slice(0, cols).forEach((c, i) => { const x = 36 + i * (S + G); s += cell(c, x, 84, S, 14) + `<text x="${x + S / 2}" y="${84 + S + 19}" font-family="Inter,system-ui,sans-serif" font-size="11.5" fill="#6e6e73" text-anchor="middle">${c.name}</text>`; });
  list.slice(cols).forEach((c, i) => { s += cell(c, 36 + i % cols * (S + G), 222 + Math.floor(i / cols) * 52, 44, 10); }); link.forEach((c, i) => { s += `<text x="${38 + i * 130}" y="516" font-family="Inter,system-ui,sans-serif" font-size="16" text-decoration="underline" fill="#${c.rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}">${c.name}</text>`; });
  const w = cols * (S + G) + 60, h = 548; return { view: { kind: 'boards', background: '#ffffff', boards: [{ x: 0, y: 0, w, h, name, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/>${s}</svg>` }] }, facts: { Colours: cols + link.length } };
}

function toHsl([r, g, b]: RGB): RGB { r /= 255; g /= 255; b /= 255; const a = Math.max(r, g, b), z = Math.min(r, g, b), d = a - z, l = (a + z) / 2; return [d ? (a === r ? ((g - b) / d + 6) % 6 : a === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 : 0, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l]; }

/** Measured charts: a table of patches. Drawn as the chart when the patches are named like seats (A1, B12). */
function cgats(t: string, name: string): Opened {
  const fm = /BEGIN_DATA_FORMAT\s+([\s\S]*?)END_DATA_FORMAT/.exec(t), dm = /BEGIN_DATA\s*?[\r\n]([\s\S]*?)END_DATA(?!_)/.exec(t); if (!fm || !dm) throw new Error('This chart has no measurements in it.'); const f = fm[1].trim().split(/\s+/), ix = (k: string) => f.indexOf(k), cell = /"([^"]*)"|(\S+)/g, all: string[] = []; for (const m of dm[1].matchAll(cell)) { all.push(m[1] ?? m[2]); if (all.length > 2e6) break; }
  const has = (...k: string[]) => k.every(q => ix(q) >= 0), rows: string[][] = []; for (let i = 0; i + f.length <= all.length; i += f.length) rows.push(all.slice(i, i + f.length)); const get = (r: string[], ...k: string[]) => k.map(q => +r[ix(q)].replace(',', '.')); let big = 0; if (has('RGB_R')) for (const r of rows) big = Math.max(big, ...get(r, 'RGB_R', 'RGB_G', 'RGB_B')); const top = big > 100.5 ? 255 : 100;
  const how = has('LAB_L', 'LAB_A', 'LAB_B') ? (r: string[]) => labRgb(...get(r, 'LAB_L', 'LAB_A', 'LAB_B') as RGB) : has('XYZ_X', 'XYZ_Y', 'XYZ_Z') ? (r: string[]) => xyzRgb(...get(r, 'XYZ_X', 'XYZ_Y', 'XYZ_Z').map(v => v / 100) as RGB) : has('RGB_R', 'RGB_G', 'RGB_B') ? (r: string[]) => get(r, 'RGB_R', 'RGB_G', 'RGB_B').map(v => v / top * 255) as RGB : has('CMYK_C', 'CMYK_M', 'CMYK_Y', 'CMYK_K') ? (r: string[]) => swop(get(r, 'CMYK_C', 'CMYK_M', 'CMYK_Y', 'CMYK_K').map(v => v / 100)) : null; if (!how) throw new Error('This file holds measurements but no finished colours.');
  const id = [ix('SAMPLE_LOC'), ix('SAMPLE_NAME'), ix('SAMPLE_ID')].filter(i => i >= 0), list = rows.map(r => ({ rgb: how(r), id: id.map(i => r[i]).find(s => /^[A-Z]{1,2}\d{1,3}$/i.test(s)) ?? r[id[0] ?? 0] })).filter(s => s.rgb.every(Number.isFinite)); if (!list.length) throw new Error('This chart has no measurements in it.');
  const about = /^\s*DESCRIPTOR\s+"([^"]+)"/m.exec(t)?.[1], facts = { Patches: list.length, Chart: about }, seats = list.map(s => /^([A-Z]{1,2})(\d{1,3})$/i.exec(s.id)); if (list.length > 5 && seats.every(Boolean)) {
    const num = (s: string) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0), letters = [...new Set(seats.map(m => num(m![1])))].sort((a, b) => a - b), ds = [...new Set(seats.map(m => +m![2]))].sort((a, b) => a - b), wideWay = ds.length >= letters.length, cols = wideWay ? ds.length : letters.length, rowsN = wideWay ? letters.length : ds.length, S = 76, w = cols * S + 72, h = rowsN * S + 72; let s = `<rect width="${w}" height="${h}" fill="#26262a"/>`;
    list.forEach((c, i) => { const m = seats[i]!, a = letters.indexOf(num(m[1])), d = ds.indexOf(+m[2]), x = 36 + (wideWay ? d : a) * S, y = 36 + (wideWay ? a : d) * S, v = c.rgb.map(q => Math.round(Math.max(0, Math.min(255, q)))); s += `<rect x="${x + 3}" y="${y + 3}" width="${S - 6}" height="${S - 6}" rx="5" fill="rgb(${v})"/><text x="${x + 10}" y="${y + 20}" font-family="Inter,system-ui,sans-serif" font-size="10" fill="${v[0] * .3 + v[1] * .59 + v[2] * .11 > 140 ? '#000' : '#fff'}" fill-opacity=".45">${m[0].toUpperCase()}</text>`; });
    return { view: { kind: 'boards', background: '#26262a', boards: [{ x: 0, y: 0, w, h, name: base(name), svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>` }] }, facts };
  }
  return palette(one(list.map(({ rgb }) => ({ rgb }))), base(name), { Colours: undefined, ...facts });
}

/* Apple's binary property lists, as far as a colour list needs them */
class Uid { n: number; constructor(n: number) { this.n = n; } }
function plist(b: Bytes): Record<string, unknown> {
  if (b.length < 40 || String.fromCharCode(...b.subarray(0, 6)) !== 'bplist') throw new Error('This colour list is of a kind we cannot read yet.'); const r = new Reader(b, false, b.length - 26), os = r.u8(), rs = r.u8(), n = r.u64(), top = r.u64(), tab = r.u64(), int = (k: number) => { let v = 0; for (let i = 0; i < k; i++) v = v * 256 + r.u8(); return v; }; if (n * os > b.length) throw new Error('damaged list'); let left = 2e6;
  const get = (i: number, deep: number): unknown => {
    if (deep > 40 || i >= n || !left--) throw new Error('damaged list'); r.seek(tab + i * os); r.seek(int(os)); const m = r.u8(), t = m >> 4; let k = m & 15; if (t === 0) return k === 8 ? false : k === 9 ? true : null; if (t === 1) return int(1 << k); if (t === 2) return k === 2 ? r.f32() : r.f64(); if (t === 3) return r.f64(); if (t === 8) return new Uid(int(k + 1)); if (k === 15) k = int(1 << (r.u8() & 15)); if (t === 4) return r.bytes(k); if (t === 5) return r.str(k); if (t === 6) return u16be.decode(r.bytes(k * 2));
    if (t === 10 || t === 12) { if (k * rs > r.left) throw new Error('damaged list'); return Array.from({ length: k }, () => int(rs)).map(q => get(q, deep + 1)); } if (t === 13) { if (k * rs * 2 > r.left) throw new Error('damaged list'); const ks = Array.from({ length: k }, () => int(rs)), vs = Array.from({ length: k }, () => int(rs)), o: Record<string, unknown> = {}; ks.forEach((q, j) => { o[String(get(q, deep + 1))] = get(vs[j], deep + 1); }); return o; } throw new Error('damaged list');
  };
  return get(top, 0) as Record<string, unknown>;
}

export const open = (id: string, i: Input) => readers[id]?.(i.bytes, i.name);
