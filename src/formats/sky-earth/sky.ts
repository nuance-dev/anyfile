// Telescope pictures and films, catalogues, and satellites on their way round the Earth.
import { when } from './sheet.ts';
import { Reader, Xml, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened, View } from '../../core/types.ts';
import { BAYER, mosaic, sky, threeColours } from './fits.ts';
import { colour, quantiles, reduce } from './paint.ts';

const f64 = (s: string) => Uint8Array.from(atob(s.replace(/\s+/g, '')), c => c.charCodeAt(0));
function lz4(b: Bytes, size: number): Uint8Array {
  const out = new Uint8Array(size); let p = 0, o = 0;
  while (p < b.length && o < size) { const t = b[p++]; let l = t >> 4, c; if (l === 15) do { c = b[p++]; l += c; } while (c === 255); if (p + l > b.length || o + l > size) throw new Error('picture is damaged'); out.set(b.subarray(p, p + l), o); p += l; o += l; if (p >= b.length) break; const d = b[p] | b[p + 1] << 8; p += 2; if (!d || d > o) throw new Error('picture is damaged'); l = t & 15; if (l === 15) do { c = b[p++]; l += c; } while (c === 255); l += 4; for (let i = 0; i < l && o < size; i++, o++) out[o] = out[o - d]; }
  return out;
}

export async function xisf(b: Bytes): Promise<Opened> {
  const n = new Reader(b, true, 8).u32(), x = Xml.parse(decodeText(b.subarray(16, 16 + n))), all = x.all('Image').filter(i => i.attr.geometry); if (!all.length) throw new Error('no picture inside');
  const m = all[0], g = m.attr.geometry.split(':').map(Number), ch = g.length > 2 ? g[g.length - 1] : 1, [w, h] = g, fmt = m.attr.sampleFormat, z = ({ UInt8: 1, UInt16: 2, UInt32: 4, Float32: 4, Float64: 8 } as Record<string, number>)[fmt], count = w * h * ch; if (!z || !(count > 0 && count < 3e8)) throw new Error('this kind of picture cannot be read');
  const loc = m.attr.location?.split(':') ?? [], raw = loc[0] === 'attachment' ? b.subarray(+loc[1], +loc[1] + +loc[2]) : loc[0] === 'inline' || loc[0] === 'embedded' ? f64((m.one('Data') ?? m).text) : null; if (!raw?.length) throw new Error('the picture is in another file');
  const cs = m.attr.compression ?? m.one('Data')?.attr.compression; let d: Bytes = raw;
  if (cs) { const [kind, size, item] = cs.split(':'), full = +size; if (!(full > 0 && full < 3e9)) throw new Error('picture is damaged'); d = kind.startsWith('zlib') ? await inflate(raw, 'deflate', full) : kind.startsWith('lz4') ? lz4(raw, full) : kind.startsWith('zstd') ? (await import('fzstd')).decompress(raw as Uint8Array) : raw; if (/\+sh$/.test(kind)) { const s = +item || z, k = Math.floor(d.length / s), o = new Uint8Array(d.length); for (let j = 0, p = 0; j < s; j++) for (let i = 0; i < k; i++) o[i * s + j] = d[p++]; d = o; } }
  if (d.length < count * z) throw new Error('picture is cut short'); const v = new DataView(d.buffer, d.byteOffset), le = m.attr.byteOrder !== 'big', f = new Float32Array(count); for (let i = 0; i < count; i++) f[i] = z === 1 ? d[i] : z === 2 ? v.getUint16(i * 2, le) : fmt === 'UInt32' ? v.getUint32(i * 4, le) : z === 4 ? v.getFloat32(i * 4, le) : v.getFloat64(i * 8, le);
  const wh = w * h, normal = /normal/i.test(m.attr.pixelStorage ?? ''), plane = (c: number) => { if (!normal) return f.subarray(c * wh, (c + 1) * wh); const o = new Float32Array(wh); for (let i = 0; i < wh; i++) o[i] = f[i * ch + c]; return o; };
  // A finished picture is already bright; a raw stack lives in the lowest hundredth and has to be lifted.
  const top = fmt[0] === 'F' ? 1 : 2 ** (z * 8) - 1, linear = quantiles(f, [.5])[0] < top * .08, cfa = BAYER[m.one('ColorFilterArray')?.attr.pattern ?? ''], sets = cfa && ch === 1 ? mosaic(w, h, f, cfa) : ch >= 3 ? [plane(0), plane(1), plane(2)] : [plane(0)];
  let p = linear ? sets.length > 1 ? threeColours(w, h, sets, false) : sky(w, h, sets[0], false) : colour(w, h, sets[0], 0, top); if (!linear && sets.length > 1) for (let i = 0; i < wh; i++) { p.rgba[i * 4 + 1] = sets[1][i] / top * 255; p.rgba[i * 4 + 2] = sets[2][i] / top * 255; }
  const key = (k: string) => m.all('FITSKeyword').find(q => q.attr.name === k)?.attr.value?.replace(/^'|'$/g, '').trim() || undefined; return { view: { kind: 'image', w, h, rgba: p.rgba }, facts: { Object: key('OBJECT'), Telescope: key('TELESCOP'), Instrument: key('INSTRUME'), Dimensions: `${w} × ${h}`, Pictures: all.length > 1 ? all.length : undefined } };
}

/** SER: frames from a camera on a telescope. */
export function ser(b: Bytes): Opened {
  const r = new Reader(b, true, 14); r.skip(4); const kind = r.i32(); r.skip(4); const w = r.i32(), h = r.i32(), depth = r.i32(), count = r.i32(), who = [r.text(40, 'latin1'), r.text(40, 'latin1'), r.text(40, 'latin1')].map(s => s.trim()), planes = kind >= 100 ? 3 : 1, z = depth > 8 ? 2 : 1, size = w * h * planes * z; if (!(w > 0 && h > 0 && w * h < 2e8 && depth > 0 && depth <= 16)) throw new Error('bad size');
  const have = Math.min(count, Math.floor((b.length - 178) / size)); if (have < 1) throw new Error('no frames'); const f = Math.max(1, Math.ceil(Math.max(w, h) / 1100)), W = Math.floor(w / f), H = Math.floor(h / f), show = Math.max(1, Math.min(have, 600, Math.floor(2.4e8 / (W * H * 4)))), cfa = ({ 8: 'RGGB', 9: 'GRBG', 10: 'GBRG', 11: 'BGGR' } as Record<number, string>)[kind], v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // Programs disagree on what the byte order flag means. The true order is the one that gives a smooth picture.
  let le = true; if (z === 2) { const rough = (l: boolean) => { let s = 0; for (let i = 0; i + planes < Math.min(size / 2, 200000); i++) s += Math.abs(v.getUint16(178 + i * 2, l) - v.getUint16(178 + (i + planes * (cfa ? 2 : 1)) * 2, l)); return s; }; le = rough(true) <= rough(false); }
  const read = (i: number) => { const at = 178 + i * size, o = new Float32Array(w * h * planes); for (let k = 0; k < o.length; k++) o[k] = z === 1 ? b[at + k] : v.getUint16(at + k * 2, le); return o; };
  const first = read(0), [lo, hi0] = quantiles(first, [.002, 1]), full = 2 ** depth - 1, hi = hi0 < full * .55 ? hi0 * 1.05 : full, low = lo < full * .1 ? lo : 0, frames: { rgba: Uint8ClampedArray; ms: number }[] = []; let ms = 40;
  const stamps = 178 + size * count; if (b.length >= stamps + 8 * count && count > 1) { const t = (Number(v.getBigInt64(stamps + 8 * (count - 1), true)) - Number(v.getBigInt64(stamps, true))) / 1e4 / (count - 1); if (t > 1 && t < 5000) ms = t * have / show; } ms = Math.max(20, Math.min(ms, 400));
  for (let i = 0; i < show; i++) { const d = i ? read(Math.floor(i * have / show)) : first, part = (c: number) => { const o = new Float32Array(w * h); for (let k = 0; k < o.length; k++) o[k] = d[k * planes + c]; return o; }, sets = cfa ? mosaic(w, h, d, BAYER[cfa]) : planes === 3 ? kind === 101 ? [part(2), part(1), part(0)] : [part(0), part(1), part(2)] : [d], ps = sets.map(q => { const s = f > 1 ? reduce(w, h, q, f) : { d: q }; return colour(W, H, s.d, low, hi); }), a = ps[0].rgba; if (ps[1]) for (let k = 0; k < a.length; k += 4) { a[k + 1] = ps[1].rgba[k]; a[k + 2] = ps[2].rgba[k]; } frames.push({ rgba: a, ms }); }
  return { view: frames.length > 1 ? { kind: 'image', w: W, h: H, frames } : { kind: 'image', w: W, h: H, rgba: frames[0].rgba }, facts: { Frames: count, Dimensions: `${w} × ${h}`, Depth: `${depth} bit`, Observer: who[0] || undefined, Camera: who[1] || undefined, Telescope: who[2] || undefined, Note: have < count ? 'The end of the film is missing' : undefined } };
}

export async function votable(b: Bytes): Promise<Opened> {
  const x = Xml.parse(decodeText(b)), sheets: { name: string; rows: Cell[][]; header: boolean }[] = [];
  for (const t of x.all('TABLE')) {
    const told = (f: Xml) => { const d = f.one('DESCRIPTION')?.text.trim().replace(/\s+/g, ' '); return d && d.length <= 32 ? d : undefined; }, fs = t.of('FIELD'), num = fs.map(f => /^(short|int|long|float|double|unsignedByte)$/.test(f.attr.datatype) && (!f.attr.arraysize || f.attr.arraysize === '1')), head = fs.map(f => (told(f) ?? f.attr.name ?? f.attr.ID ?? '') + (f.attr.unit ? ` (${f.attr.unit})` : '')), rows: Cell[][] = [head], d = t.one('DATA'), td = d?.one('TABLEDATA'), bin = d?.one('BINARY2') ?? d?.one('BINARY');
    if (td) for (const tr of td.nodes) rows.push(tr.nodes.map((c, i) => { const s = c.text.trim(); return num[i] ? s && !/^nan$/i.test(s) && Number.isFinite(+s) ? Number.isSafeInteger(+s) || !/^-?\d+$/.test(s) ? +s : s : null : s; }));
    else if (bin) { const st = bin.one('STREAM'); if (!st || st.attr.href) continue; const r = new Reader(f64(st.text), false), two = bin.is('BINARY2'), Z: Record<string, number> = { char: 1, unicodeChar: 2, unsignedByte: 1, boolean: 1, short: 2, int: 4, long: 8, float: 4, double: 8, floatComplex: 8, doubleComplex: 16, bit: 1 };
      while (r.left > 0 && rows.length < 1e6) { const nul = two ? r.bytes(Math.ceil(fs.length / 8)) : null; rows.push(fs.map((f, i): Cell => { const a = f.attr.arraysize, T = f.attr.datatype, star = a?.includes('*'), len = star ? r.u32() : a ? a.split('x').reduce((p, q) => p * +q, 1) : 1, end = r.pos + (T === 'bit' ? Math.ceil(len / 8) : len * Z[T]); if (end > r.b.length || !(end >= r.pos)) throw new Error('table is cut short'); let v: Cell = null;
        if (T === 'char') v = r.text(len).trim(); else if (T === 'unicodeChar') v = new TextDecoder('utf-16be').decode(r.bytes(len * 2)); else if (T === 'boolean') v = /[Tt1]/.test(r.str(1)); else if (T !== 'bit') { const l: Cell[] = []; for (let k = 0; k < Math.min(len, 6); k++) { if (T === 'long') { const q = r.v.getBigInt64(r.pos); r.skip(8); l.push(Number.isSafeInteger(Number(q)) ? Number(q) : String(q)); } else { const q = T === 'unsignedByte' ? r.u8() : T === 'short' ? r.i16() : T === 'int' ? r.i32() : T.startsWith('float') ? +r.f32().toPrecision(7) : r.f64(); l.push(Number.isFinite(q) ? q : null); } } v = len === 1 ? l[0] : l.join(', ') + (len > 6 ? ', …' : ''); }
        r.seek(end); return nul && nul[i >> 3] & 128 >> (i & 7) ? null : v; })); } } else if (!fs.length) continue;
    sheets.push({ name: t.attr.name || `Table ${sheets.length + 1}`, rows, header: true });
  }
  if (!sheets.length) throw new Error('no table inside'); return { view: { kind: 'table', sheets }, facts: { Rows: sheets.reduce((a, s) => a + s.rows.length - 1, 0), Columns: sheets[0].rows[0].length } };
}

export async function tle(inp: Input): Promise<Opened> {
  const S = await import('satellite.js'), l = decodeText(inp.bytes).split(/\r?\n/).map(s => s.trimEnd()), sats: { name: string; rec: ReturnType<typeof S.twoline2satrec>; at: number; min: number; inc: number }[] = [];
  for (let i = 0; i + 1 < l.length; i++) if (/^1 [\dA-Z ]{5}/.test(l[i]) && l[i + 1].startsWith('2 ')) { const rec = S.twoline2satrec(l[i], l[i + 1]); if (rec.error) continue; const name = i && !/^[12] /.test(l[i - 1]) ? l[i - 1].replace(/^0 /, '').trim() : ''; sats.push({ name: name || `Satellite ${+l[i].slice(2, 7) || l[i].slice(2, 7)}`, rec, at: (rec.jdsatepoch - 2440587.5) * 86400000, min: 2 * Math.PI / rec.no, inc: rec.inclo * 180 / Math.PI }); i++; }
  if (!sats.length) throw new Error('no satellites inside'); const now = Math.max(...sats.map(s => s.at)), where = (s: typeof sats[0], t: number) => { const d = new Date(t), q = S.propagate(s.rec, d)?.position; if (!q || typeof q === 'boolean') return null; const g = S.eciToGeodetic(q, S.gstime(d)); return [g.longitude * 180 / Math.PI, g.latitude * 180 / Math.PI, g.height]; };
  const features: Extract<View, { kind: 'map' }>['features'] = [], tone = ['#e8590c', '#1971c2', '#2f9e44', '#9c36b5', '#e03131', '#0c8599']; let done = 0; const seen = new Set<string>();
  for (const s of sats.slice(0, 20000)) { const p = where(s, now); if (!p) continue; const same = `${s.inc.toFixed(2)} ${s.min.toFixed(2)} ${(p[0] / 2).toFixed(0)}`, color = tone[done % 6];
    if (done < 6 && !seen.has(same)) { seen.add(same); done++; const parts: number[][][] = [[]]; for (let k = -30; k <= 150; k++) { const q = where(s, now + s.min * 60000 * k / 150); if (!q) continue; const c = parts[parts.length - 1], a = c[c.length - 1]; if (a && Math.abs(q[0] - a[0]) > 180) { const e = q[0] > a[0] ? -180 : 180, u = (e - a[0]) / (q[0] + (e > 0 ? 360 : -360) - a[0]), y = a[1] + (q[1] - a[1]) * u; c.push([e, y]); parts.push([[-e, y], [q[0], q[1]]]); } else c.push([q[0], q[1]]); } features.push({ type: 'line', coords: parts, name: s.name, color }); features.push({ type: 'point', coords: [[[p[0], p[1]]]], name: s.name, color, props: about(s, p) }); }
    else features.push({ type: 'point', coords: [[[p[0], p[1]]]], name: s.name, color: '#5c6670', props: about(s, p) }); }
  function about(s: typeof sats[0], p: number[]): Record<string, Cell> { return { Height: `${Math.round(p[2]).toLocaleString('en')} km`, 'One orbit': s.min < 200 ? `${s.min.toFixed(1)} min` : `${(s.min / 60).toFixed(1)} h`, Tilt: `${s.inc.toFixed(1)}°` }; }
  if (!features.length) throw new Error('no orbit could be worked out'); return { view: { kind: 'map', features }, facts: { Satellites: sats.length, 'Shown as of': when(now) }, also: [{ name: 'Text', view: { kind: 'text', text: decodeText(inp.bytes) } }] };
}
