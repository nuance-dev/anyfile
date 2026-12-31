// ISO base media files: HEIF, AVIF, JPEG 2000 and JPEG XL all store boxes.
import { ascii, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export interface Box { type: string; at: number; end: number; b: Bytes }
export function boxes(b: Bytes, at = 0, end = b.length): Box[] {
  const r = new Reader(b, false, at), out: Box[] = []; let p = at;
  while (p + 8 <= end && out.length < 20000) { let n = r.seek(p).u32(), h = 8; const type = r.str(4); if (n === 1 && p + 16 <= end) { n = r.u64(); h = 16; } if (n === 0) n = end - p; if (n < h) break; out.push({ type, at: p + h, end: Math.min(end, p + n), b }); p += n; }
  return out;
}
export const kids = (x: Box, skip = 0) => boxes(x.b, x.at + skip, x.end);
export const get = (l: Box[], type: string) => l.find(x => x.type === type);
export const body = (x: Box) => x.b.subarray(x.at, x.end);
export const read = (x: Box) => new Reader(body(x), false);

export interface Item { id: number; type: string; hidden?: boolean; mime?: string; props: Box[]; spans: [number, number][]; idat: boolean }
/** Pictures stored as items, with their properties and who refers to whom. */
export function items(b: Bytes) {
  const meta = get(boxes(b), 'meta'); if (!meta) return null; const top = kids(meta, 4), all = new Map<number, Item>(), refs: { type: string; from: number; to: number[] }[] = []; let primary = 0;
  const pitm = get(top, 'pitm'); if (pitm) { const r = read(pitm), v = r.u32() >>> 24; primary = v ? r.u32() : r.u16(); }
  const iinf = get(top, 'iinf'); if (iinf) { const v = b[iinf.at]; for (const x of kids(iinf, v ? 8 : 6)) if (x.type === 'infe') { const r = read(x), h = r.u32(), f = h >>> 24; if (f < 2) continue; const id = f === 2 ? r.u16() : r.u32(); r.skip(2); const type = r.str(4); r.cstr(); all.set(id, { id, type, hidden: !!(h & 1), mime: type === 'mime' ? r.cstr() : undefined, props: [], spans: [], idat: false }); } }
  const iloc = get(top, 'iloc'); if (iloc) {
    const r = read(iloc), v = r.u32() >>> 24, s = r.u16(), N = (k: number) => k === 8 ? r.u64() : k === 4 ? r.u32() : 0, so = s >> 12, sl = s >> 8 & 15, sb = s >> 4 & 15, si = v ? s & 15 : 0; let n = v < 2 ? r.u16() : r.u32();
    while (n-- > 0 && r.left > 5) { const id = v < 2 ? r.u16() : r.u32(), way = v ? r.u16() & 15 : 0; r.skip(2); const base = N(sb), it = all.get(id); let e = r.u16(); while (e-- > 0) { N(si); const o = N(so) + base, l = N(sl); it?.spans.push([o, l]); } if (it) it.idat = way === 1; }
  }
  const iprp = get(top, 'iprp'); if (iprp) { const k = kids(iprp), ipco = get(k, 'ipco'), list = ipco ? kids(ipco) : []; for (const x of k) if (x.type === 'ipma') { const r = read(x), h = r.u32(), v = h >>> 24; let n = r.u32(); while (n-- > 0 && r.left > 2) { const it = all.get(v < 1 ? r.u16() : r.u32()); let a = r.u8(); while (a-- > 0) { const i = h & 1 ? r.u16() & 0x7fff : r.u8() & 0x7f; if (it && list[i - 1]) it.props.push(list[i - 1]); } } } }
  const iref = get(top, 'iref'); if (iref) { const w = b[iref.at] > 0; for (const x of kids(iref, 4)) { const r = read(x), id = () => w ? r.u32() : r.u16(), from = id(); let n = r.u16(); const to: number[] = []; while (n-- > 0) to.push(id()); refs.push({ type: x.type, from, to }); } }
  const idat = get(top, 'idat'), data = (it: Item): Bytes => { const src = it.idat ? idat ? body(idat) : new Uint8Array() : b, p = it.spans.map(([o, l]) => src.subarray(o, l ? o + l : undefined)); if (p.length === 1) return p[0]; const o = new Uint8Array(p.reduce((a, x) => a + x.length, 0)); let n = 0; for (const x of p) { o.set(x, n); n += x.length; } return o; };
  return { all, refs, primary, data, size: (it: Item): [number, number] => { const p = get(it.props, 'ispe'); if (!p) return [0, 0]; const r = read(p).skip(4); return [r.u32(), r.u32()]; }, exif: () => { const e = [...all.values()].find(i => i.type === 'Exif'); if (!e) return null; const d = data(e); return d.length > 8 ? d.subarray(4 + new Reader(d, false).u32()) : null; } };
}

export interface Track { kind: string; codec: string; entry: Box; w: number; h: number; scale: number; frames: { data: Bytes; ms: number }[]; aux: boolean }
/** Moving pictures: every sample of every track, in order. */
export function tracks(b: Bytes, most = 5000): Track[] {
  const moov = get(boxes(b), 'moov'), out: Track[] = []; if (!moov) return out;
  for (const t of kids(moov)) {
    if (t.type !== 'trak') continue; const mdia = get(kids(t), 'mdia'); if (!mdia) continue; const md = kids(mdia), hdlr = get(md, 'hdlr'), mdhd = get(md, 'mdhd'), minf = get(md, 'minf'), stbl = minf && get(kids(minf), 'stbl'); if (!hdlr || !mdhd || !stbl) continue;
    const kind = ascii(b, hdlr.at + 8, 4), h = read(mdhd), scale = (h.u32() >>> 24 ? h.skip(16) : h.skip(8)).u32() || 1000, s = kids(stbl), at = (k: string) => { const x = get(s, k); return x ? read(x).skip(4) : null; }, stsd = get(s, 'stsd'), entry = stsd && kids(stsd, 8)[0]; if (!entry) continue;
    const stsz = at('stsz'), stts = at('stts'), stsc = at('stsc'), co = at('stco') ?? at('co64'), wide = !get(s, 'stco'); if (!stsz || !stts || !stsc || !co) continue;
    const one = stsz.u32(), n = Math.min(stsz.u32(), most), sizes = Array.from({ length: n }, () => one || stsz.u32()), ms: number[] = []; let k = stts.u32(); while (k-- > 0 && ms.length < n && stts.left >= 8) { let c = stts.u32(); const d = stts.u32() * 1000 / scale; while (c-- > 0 && ms.length < n) ms.push(d); }
    const runs: [number, number][] = []; k = stsc.u32(); while (k-- > 0 && stsc.left >= 12) { runs.push([stsc.u32(), stsc.u32()]); stsc.skip(4); } const chunks = co.u32(), frames: Track['frames'] = []; let i = 0, run = 0;
    for (let c = 1; c <= chunks && i < n; c++) { while (runs[run + 1] && runs[run + 1][0] <= c) run++; let p = wide ? co.u64() : co.u32(); for (let j = 0; j < (runs[run]?.[1] ?? 1) && i < n; j++, i++) { if (p + sizes[i] > b.length) { i = n; break; } frames.push({ data: b.subarray(p, p + sizes[i]), ms: ms[i] ?? 100 }); p += sizes[i]; } }
    const v = kind === 'pict' || kind === 'vide' || kind === 'auxv' ? read(entry).seek(24) : null; out.push({ kind, codec: entry.type, entry, w: v?.u16() ?? 0, h: v?.u16() ?? 0, scale, frames, aux: kind === 'auxv' });
  }
  return out;
}
