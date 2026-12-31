// What Xcode makes of an app's pictures and colours: one catalogue for them all, or the folder entry each one started as.
import type { Blobby, Bytes, Cell, Opened, Page } from '../../core/types.ts';
import { lzfse } from '../packages/apple-pack.ts';
import { also, count, cut, esc, fail, grid, json, list, num, obj, page, row, str, table, tag, text, type Any, type Reader } from './kit.ts';

interface Pic { w: number; h: number; rgba?: Uint8Array; blob?: Blobby }
interface Item { name: string; file: string; kind: string; w: number; h: number; scale: number; dark: boolean; idiom: number; pic?: Pic; colour?: number[]; missing?: boolean }
const le = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength), cstr = (b: Bytes) => { const e = b.indexOf(0); return new TextDecoder().decode(e < 0 ? b : b.subarray(0, e)); };

/** The boxes inside the file, by number, and the few that have a name. */
function store(b: Bytes) {
  const d = le(b), at = d.getUint32(16), vars = d.getUint32(24), n = d.getUint32(at), names = new Map<string, number>();
  const get = (i: number): Bytes => { if (!(i > 0 && i < n)) return b.subarray(0, 0); const p = d.getUint32(at + 4 + 8 * i), l = d.getUint32(at + 8 + 8 * i); return p + l <= b.length ? b.subarray(p, p + l) : b.subarray(0, 0); };
  for (let i = 0, c = Math.min(d.getUint32(vars), 1000), p = vars + 4; i < c; i++) { const l = b[p + 4]; names.set(cstr(b.subarray(p + 5, p + 5 + l)), d.getUint32(p)); p += 5 + l; }
  const pairs = (name: string): [Bytes, Bytes][] => {
    const out: [Bytes, Bytes][] = [], t = get(names.get(name) ?? 0); if (t.length < 12) return out; let i = le(t).getUint32(8), v = get(i); const been = new Set<number>();
    while (v.length >= 20 && le(v).getUint16(0) === 0 && !been.has(i)) { been.add(i); i = le(v).getUint32(12); v = get(i); }
    been.clear(); while (v.length >= 12 && !been.has(i) && out.length < 60000) { been.add(i); const q = le(v), c = q.getUint16(2); for (let k = 0; k < c && 20 + 8 * k <= v.length; k++) out.push([get(q.getUint32(16 + 8 * k)), get(q.getUint32(12 + 8 * k))]); i = q.getUint32(4); if (!i) break; v = get(i); }
    return out;
  };
  return { get, names, pairs };
}

/** Pixels as they lie in memory: blue, green, red, alpha with the alpha worked in, or gray and alpha. */
function paint(raw: Bytes, w: number, h: number, stride: number, gray: boolean): Uint8Array {
  const o = new Uint8Array(w * h * 4), n = gray ? 2 : 4; if (stride < w * n || raw.length < stride * (h - 1) + w * n) throw new Error('short');
  for (let y = 0; y < h; y++) for (let x = 0, p = y * stride, q = y * w * 4; x < w; x++, p += n, q += 4) { const a = raw[p + n - 1], up = (v: number) => a ? Math.min(255, Math.round(v * 255 / a)) : 0; if (gray) o[q] = o[q + 1] = o[q + 2] = up(raw[p]); else { o[q] = up(raw[p + 2]); o[q + 1] = up(raw[p + 1]); o[q + 2] = up(raw[p]); } o[q + 3] = a; }
  return o;
}
function pixels(r: Bytes, w: number, h: number, pf: string): Uint8Array | null {
  const d = le(r), gray = pf === 'GA8 ', n = gray ? 2 : 4; if (!gray && pf !== 'ARGB' || !w || !h || w * h > 6e7) return null; const ver = d.getUint32(4, true), how = d.getUint32(8, true), max = w * h * n * 2 + 65536;
  const parts: Bytes[] = []; if (ver & 1) for (let i = 0, p = 16, c = d.getUint32(12, true); i < c && p + 20 <= r.length; i++) { const l = d.getUint32(p + 16, true); parts.push(r.subarray(p + 20, p + 20 + l)); p += 20 + l; } else parts.push(r.subarray(16));
  if (how === 0 || how === 4) { let q = 0; const out: Bytes[] = []; for (const p of parts) { const x = how ? lzfse(p, max) : p; out.push(x); q += x.length; } const raw = new Uint8Array(q); q = 0; for (const x of out) { raw.set(x, q); q += x.length; } return paint(raw, w, h, Math.floor(raw.length / h), gray); }
  if (how === 8 && !gray && parts.length === 1) { const x = lzfse(parts[0], max), v = le(x), c = v.getUint16(8, true), at = 10 + c * 4; if (v.getUint32(0, true) !== 0xcafef00d) return null; const st = Math.floor((x.length - at) / h), raw = new Uint8Array(w * h * 4); if (st < w) return null; for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { const e = 10 + x[at + y * st + i] * 4, q = (y * w + i) * 4; raw[q] = x[e + 3]; raw[q + 1] = x[e + 2]; raw[q + 2] = x[e + 1]; raw[q + 3] = x[e]; } return paint(raw, w, h, w * 4, false); }
  if (how === 11) {
    const p = r.subarray(32), t = p[4], v = le(p); if (cstr(p.subarray(0, 4)) !== 'dmp2' || v.getUint16(8, true) !== w || v.getUint16(10, true) !== h) return null;
    if (t === 3) return paint(lzfse(p.subarray(16, 16 + v.getUint32(12, true)), max), w, h, w * n, gray);
    if (t === 4) { const c = v.getUint16(12, true), e = v.getUint16(14, true); if (e !== n) return null; const at = 16 + c * e, ix = lzfse(p.subarray(at + 4, at + 4 + v.getUint32(at, true)), max), raw = new Uint8Array(w * h * n); if (ix.length < w * h) return null; for (let i = 0; i < w * h; i++) raw.set(p.subarray(16 + ix[i] * e, 16 + ix[i] * e + e), i * n); return paint(raw, w, h, w * n, gray); }
    }
  return null;
}

const IDIOM = ['', 'iPhone', 'iPad', 'TV', 'Car', 'Watch', 'App Store', 'Mac', 'Vision'];
const hex = (c: number[]) => '#' + c.slice(0, 3).map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase() + (c[3] < .995 ? ` ${Math.round(c[3] * 100)}%` : '');
const css = (c: number[]) => `rgb(${c.slice(0, 3).map(v => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(' ')} / ${+c[3].toFixed(3)})`;

function catalogue(b: Bytes): Opened {
  const s = store(b), kf = s.get(s.names.get('KEYFORMAT') ?? 0), attrs: number[] = []; if (kf.length > 12) for (let i = 0, d = le(kf), n = Math.min(d.getUint32(8, true), 40); i < n && 16 + 4 * i <= kf.length; i++) attrs.push(d.getUint32(12 + 4 * i, true));
  if (!attrs.length) fail('This asset catalog is damaged'); const facets = new Map<number, string>(), looks = new Map<number, string>();
  for (const [k, v] of s.pairs('FACETKEYS')) { const d = le(v); for (let i = 0, n = v.length >= 6 ? d.getUint16(4, true) : 0; i < n && 10 + 4 * i <= v.length; i++) if (d.getUint16(6 + 4 * i, true) === 17) facets.set(d.getUint16(8 + 4 * i, true), cstr(k)); }
  for (const [k, v] of s.pairs('APPEARANCEKEYS')) if (v.length >= 2) looks.set(le(v).getUint16(0, true), cstr(k));
  const all = s.pairs('RENDITIONS'), byKey = new Map<string, Bytes>(), val = (k: Bytes, a: number) => { const i = attrs.indexOf(a); return i < 0 || 2 * i + 2 > k.length ? 0 : le(k).getUint16(2 * i, true); };
  const key = (f: (a: number) => number) => attrs.map(f).join(); for (const [k, v] of all) byKey.set(key(a => val(k, a)), v);
  const packed = new Map<string, Uint8Array | null>(); let room = 2.5e8, hidden = 0;
  const split = (v: Bytes) => { const d = le(v), t = d.getUint32(168, true); return { d, tl: v.subarray(184, 184 + t), body: v.subarray(184 + t, 184 + t + d.getUint32(180, true)), w: d.getUint32(12, true), h: d.getUint32(16, true), pf: String.fromCharCode(v[27], v[26], v[25], v[24]), lay: d.getUint16(36, true), file: cstr(v.subarray(40, 168)) }; };
  const bits = (v: ReturnType<typeof split>): Uint8Array | null => { if ((room -= v.w * v.h * 4) < 0 || cstr(v.body.subarray(0, 4)) !== 'MLEC') return null; try { return pixels(v.body, v.w, v.h, v.pf); } catch { return null; } };
  const items: Item[] = [];
  for (const [k, v] of all) {
    if (v.length < 184 || cstr(v.subarray(0, 4)) !== 'ISTC') continue; const x = split(v), look = looks.get(val(k, 7)) ?? '', it: Item = { name: facets.get(val(k, 17)) ?? x.file, file: x.file, kind: 'Picture', w: x.w, h: x.h, scale: (x.d.getUint32(20, true) || 100) / 100, dark: /Dark/.test(look), idiom: val(k, 15) }, sig = cstr(x.body.subarray(0, 4));
    if (/HighContrast|Tint/i.test(look) || x.lay === 1004) continue;
    if (x.lay === 1009 && sig === 'RLOC') { const d = le(x.body), n = Math.min(d.getUint32(8, true), 5), c: number[] = []; for (let i = 0; i < n && 20 + 8 * i <= x.body.length; i++) c.push(d.getFloat64(12 + 8 * i, true)); it.kind = 'Colour'; it.colour = c.length === 2 ? [c[0], c[0], c[0], c[1]] : c.length === 4 ? c : undefined; if (it.colour) items.push(it); continue; }
    if (x.lay === 1003) {
      let p = 0; const t = le(x.tl); while (p + 8 <= x.tl.length) { const l = t.getUint32(p + 4, true); if (t.getUint32(p, true) === 1010 && l >= 32) { const q = p + 8, ax = t.getUint32(q + 8, true), ay = t.getUint32(q + 12, true), w = t.getUint32(q + 16, true), h = t.getUint32(q + 20, true), m = new Map<number, number>(); for (let i = q + 30; i + 4 <= q + 8 + l && i + 4 <= x.tl.length; i += 4) { const a = t.getUint16(i, true); if (!a) break; m.set(a, t.getUint16(i + 2, true)); }
        const id = key(a => m.get(a) ?? 0), av = byKey.get(id); if (av) { const A = split(av); if (!packed.has(id)) packed.set(id, bits(A)); const src = packed.get(id), top = A.h - ay - h; if (src && ax + w <= A.w && top >= 0 && w * h < 4e7) { const o = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) o.set(src.subarray(((top + y) * A.w + ax) * 4, ((top + y) * A.w + ax + w) * 4), y * w * 4); it.pic = { w, h, rgba: o }; it.w = w; it.h = h; } } } p += 8 + l; }
    } else if (sig === 'MLEC') { const rgba = bits(x); if (rgba) it.pic = { w: x.w, h: x.h, rgba }; } else if (sig === 'DWAR') {
      const d = le(x.body); let raw = x.body.subarray(12, 12 + d.getUint32(8, true)); if (d.getUint32(4, true) === 1) { try { raw = lzfse(raw, 5e7); } catch { continue; } }
      if (x.pf === 'SVG ' || x.pf === 'PDF ') { it.kind = 'Vector'; if (x.pf === 'SVG ') { const r = /<svg\b[^>]*>/.exec(new TextDecoder().decode(raw.subarray(0, 4000)))?.[0] ?? '', vb = /viewBox=["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(r); it.w = num(/\swidth=["']([\d.]+)/.exec(r)?.[1]) || num(vb?.[1], 24); it.h = num(/\sheight=["']([\d.]+)/.exec(r)?.[1]) || num(vb?.[2], 24); it.pic = { w: it.w, h: it.h, blob: { type: 'image/svg+xml', data: raw } }; } }
      else if (raw[0] === 0xff && raw[1] === 0xd8 || x.pf === 'JPEG') it.pic = { w: x.w, h: x.h, blob: { type: 'image/jpeg', data: raw } }; else if (x.pf === 'HEIF') it.pic = undefined; else { it.kind = 'Data'; it.w = it.h = 0; }
    } else continue;
    if (!it.pic && it.kind === 'Picture') hidden++; items.push(it);
  }
  if (!items.length) fail('This asset catalog has nothing to show');
  return show(items, hidden, b);
}

/** Things made to stand on dark ground get one. */
function ground(p: Pic, dark: boolean): Pic {
  if (!p.rgba) return p; let n = 0, light = 0, clear = 0; const a = p.rgba, step = Math.max(4, Math.floor(a.length / 40000) * 4); for (let i = 0; i < a.length; i += step) { if (a[i + 3] < 250) clear++; if (a[i + 3] > 60) { n++; if (a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11 > 205) light++; } }
  if (!clear || !(dark || n && light / n > .85)) return p; const g = dark ? [28, 28, 30] : [120, 122, 128], o = new Uint8Array(a.length); for (let i = 0; i < a.length; i += 4) { const k = a[i + 3] / 255; for (let c = 0; c < 3; c++) o[i + c] = a[i + c] * k + g[c] * (1 - k); o[i + 3] = 255; } return { ...p, rgba: o };
}
function show(items: Item[], hidden: number, b: Bytes): Opened {
  const boards: (Page & { x: number; y: number })[] = [], best = new Map<string, Item>(), colours = new Map<string, Item[]>();
  for (const i of items) { if (i.colour) { const l = colours.get(i.name) ?? []; if (!l.some(o => o.dark === i.dark)) l.push(i); colours.set(i.name, l); continue; } if (!i.pic) continue; const k = `${i.name}\n${i.dark}`, o = best.get(k), size = (x: Item) => x.pic!.blob?.type === 'image/svg+xml' ? 1e9 : x.pic!.w * x.pic!.h; if (!o || size(i) > size(o)) best.set(k, i); }
  let x = 0, y = 0, tall = 0; const wide = Math.max(900, Math.min(2600, Math.sqrt(best.size + colours.size) * 210)), put = (p: Page, w: number) => { if (x && x + w > wide) { x = 0; y += tall + 56; tall = 0; } boards.push({ ...p, x, y }); x += Math.max(w, 128) + 32; tall = Math.max(tall, p.h); };
  for (const [name, l] of [...colours].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))) {
    l.sort((a, b) => +a.dark - +b.dark); const W = 144, H = 96, each = W / l.length, words = l.map((c, i) => { const [r, g, u, a] = c.colour!, on = (r * .3 + g * .59 + u * .11) * a + (c.dark ? .1 : 1) * (1 - a) > .6 ? '#000' : '#fff'; return `<rect x="${i * each}" width="${each}" height="${H}" fill="${c.dark ? '#1c1c1e' : '#fff'}"/><rect x="${i * each}" width="${each}" height="${H}" fill="${css(c.colour!)}"/><text x="${i * each + 10}" y="${H - 11}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="${l.length > 1 ? 10 : 11}" fill="${on}" fill-opacity=".72">${hex(c.colour!)}</text>`; }).join('');
    put({ w: W, h: H, name, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${words}</svg>` }, W);
  }
  if (boards.length) { x = 0; y += tall + 72; tall = 0; }
  const show = [...best.values()].map(i => { let w = i.pic!.w / (i.pic!.blob?.type === 'image/svg+xml' ? 1 : i.scale), h = i.pic!.h * w / i.pic!.w; const k = Math.min(1, 320 / Math.max(w, h)), up = Math.max(1, Math.min(4, 48 / Math.max(w, h))); w *= k * up; h *= k * up; return { i, w, h }; }).sort((a, b) => (Math.ceil(a.h / 60) - Math.ceil(b.h / 60)) || a.i.name.localeCompare(b.i.name, 'en', { numeric: true }) || +a.i.dark - +b.i.dark).slice(0, 1500);
  let was = 0; for (const { i, w, h } of show) { const row = Math.ceil(h / 60); if (was && row > was + 1 && x) { x = 0; y += tall + 56; tall = 0; } was = row; put({ w, h, name: cut(i.name.split('/').pop()!, 22) + (i.dark ? ', dark' : ''), image: ground(i.pic!, i.dark) }, w); }
  const names = new Set(items.map(i => i.name)), rows: Cell[][] = items.map(i => [i.name, i.kind, i.colour ? hex(i.colour) : i.w ? `${Math.round(i.w)} × ${Math.round(i.h)}` : '', i.scale > 1 && !i.colour ? `${i.scale}×` : '', i.dark ? 'Dark' : '', IDIOM[i.idiom] ?? '', i.file]).sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'en', { numeric: true }));
  const t = { kind: 'table' as const, sheets: [table('Everything', ['Name', 'Kind', 'Size', 'Scale', 'Appearance', 'Device', 'File'], rows)] }, facts = { Names: names.size, Colours: colours.size || undefined, Pictures: items.filter(i => i.kind !== 'Colour' && i.kind !== 'Data').length || undefined, 'Not shown': hidden ? count(hidden, 'picture') : undefined }; void b;
  return boards.length ? { view: { kind: 'boards', boards }, facts, also: [{ name: 'List', view: t }] } : { view: t, facts };
}

const TYPE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', webp: 'image/webp', gif: 'image/gif' };
async function entry(input: Parameters<Reader>[1]): Promise<Opened> {
  const t = text(input.bytes), j = obj(json(t)), images: Record<string, Blobby> = {}; if (!j.info || !['images', 'colors', 'symbols', 'layers'].some(k => Array.isArray(j[k]))) fail('This is not an asset catalog entry');
  const look = (v: Any) => list(v.appearances).map((a: Any) => str(a.value)).join(', ').replace(/^./, c => c.toUpperCase()), one = (v: unknown) => { const s = str(v); return /^0x/i.test(s) ? parseInt(s, 16) / 255 : /^\d+$/.test(s) && +s > 1 ? +s / 255 : num(s); };
  let html = ''; const swatches = list(j.colors).map((c: Any) => { const v = obj(c.color), k = obj(v.components); if (!v.components) return v.reference ? `<div class="sw"><i></i><b>${esc(look(c) || 'Any')}</b><span>${esc(v.reference)}</span></div>` : ''; const a = num(k.alpha, 1), rgb = k.white !== undefined ? [one(k.white), one(k.white), one(k.white), a] : [one(k.red), one(k.green), one(k.blue), a]; return `<div class="sw"><i style="background:${css(rgb)}"></i><b>${esc(look(c) || 'Any appearance')}</b><span>${hex(rgb)}</span><span>${esc(str(v['color-space']).replace('display-p3', 'Display P3').replace('srgb', 'sRGB'))}${c.idiom && c.idiom !== 'universal' ? ', ' + esc(c.idiom) : ''}</span></div>`; }).join('');
  if (swatches) html += `<div class="sws">${swatches}</div>`; const rows: string[] = [], pics = list(j.images).concat(list(j.symbols)); let k = 0, got = '';
  for (const i of pics.slice(0, 300)) { const f = str(i.filename), ty = TYPE[f.split('.').pop()!.toLowerCase()]; let mark = ''; if (f && ty && !/[\\/]/.test(f) && k < 60) { const data = await input.sibling(f); if (data?.length) { images[`p${k}`] = { type: ty, data }; mark = `<img src="img:p${k++}" alt="">`; if (!got) got = f; } } rows.push(row([mark, 'pic'], f ? esc(f) : '<span class="sub">empty place</span>', [`${esc([str(i.idiom).replace('universal', 'every device'), str(i.role)].filter(Boolean).join(', '))}`, 'fit'], [esc(str(i.size).replace('x', ' × ')), 'r'], [esc(str(i.scale).replace('x', '×')), 'r'], [look(i) ? tag(look(i)) : '', 'fit'])); }
  if (rows.length) html += grid(rows, ['', 'File', 'For', 'Size', 'Scale', '']); if (j.layers) html += grid(list(j.layers).map((l: Any, i: number) => row(['' + (i + 1), 'fit'], esc(l.filename)))) ;
  return { view: { ...page(html || '<p class="sub">Nothing in this entry yet.</p>', `.sws { display: flex; flex-wrap: wrap; gap: 28px; margin: 1em 0 2em; } .sw { width: 168px; } .sw i { display: block; height: 112px; border-radius: 14px; margin-bottom: .7em; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 12%, transparent); } .sw b, .sw span { display: block; font-size: .87em; } .sw span { color: var(--soft); font-variant-numeric: tabular-nums; } .pic { width: 64px; } .pic img { display: block; max-width: 48px; max-height: 48px; margin: 0; }`), images } as Opened['view'], facts: { Pictures: pics.length || undefined, Colours: list(j.colors).length || undefined, 'Empty places': pics.filter((i: Any) => !i.filename).length || undefined }, also: also(t, 'json') };
}

const read: Reader = (id, input) => {
  if (id === 'asset-set') return entry(input);
  try { return catalogue(input.bytes); } catch (e) { if (e instanceof RangeError) fail('This asset catalog is damaged'); throw e; }
};
export default read;
