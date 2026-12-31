// Recordings of brains and labs: BrainVision, EEGLAB, Neuroscan, FIF, EGI, Micromed, XDF, SNIRF, BIOPAC.
import { ascii, decodeText, inflate, Reader, Xml } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { bad, day, deal, marks, micro, real, room, signal, when, type Ch, type Mark } from './util.ts';

const plain = (n: string) => !/[\\/]/.test(n);
/* BrainVision: a header, samples and markers in three files. */
const ini = (t: string) => { const o = new Map<string, Map<string, string>>(); let now = new Map<string, string>(); for (const l of t.split(/\r?\n/)) { if (l.startsWith(';')) continue; const s = /^\[(.+)\]\s*$/.exec(l); if (s) { o.set(s[1].toLowerCase(), now = new Map()); if (/^comment$/i.test(s[1])) break; continue; } const i = l.indexOf('='); if (i > 0) now.set(l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()); } return o; };
const vmrk = (t: string) => { const l: { at: number; len: number; kind: string; what: string; date?: string }[] = []; for (const [k, v] of ini(t).get('marker infos') ?? []) { if (!/^mk\d+$/.test(k)) continue; const p = v.split(',').map(s => s.replace(/\\1/g, ',')); if (+p[2] >= 0) l.push({ kind: p[0], what: p[1], at: +p[2] - 1, len: +p[3] || 0, date: p[5] }); } return l; };
export async function brainvision(id: string, f: Input): Promise<Opened> {
  const base = f.name.replace(/\.[^.]*$/, ''); let head = f.bytes, own: string | undefined;
  if (id !== 'brainvision') {
    const h = await f.sibling(base + '.vhdr') ?? await f.sibling(base + '.ahdr');
    if (!h) { if (id === 'brainvision-data') bad('The header of this recording, a .vhdr file with the same name, is not next to it.'); const m = vmrk(decodeText(f.bytes)); if (!m.length) bad('No markers in this file.'); return { view: { kind: 'table', sheets: [{ name: 'Markers', header: true, rows: [['Sample', 'Kind', 'Marker'], ...m.map(x => [x.at + 1, x.kind, x.what])] }] }, facts: { Markers: m.length } }; }
    head = h; own = f.name;
  }
  const h = ini(decodeText(head)), c = h.get('common infos') ?? bad(), bin = h.get('binary infos'), n = +(c.get('numberofchannels') ?? 0), rate = 1e6 / +(c.get('samplinginterval') ?? 0), fix = (s: string) => s.replace(/\$b/g, base).trim(), file = fix(c.get('datafile') ?? base + '.eeg'), names = h.get('channel infos'); if (!(n > 0 && n < 5000) || !(rate > 0 && Number.isFinite(rate))) bad(); if (/frequency/i.test(c.get('datatype') ?? '')) bad('This BrainVision file holds spectra, which are not supported.');
  const data = own && id === 'brainvision-data' ? f.bytes : plain(file) ? await f.sibling(file) : null; if (!data) bad(`The samples of this recording are in ${file}, which is not next to it.`); const b = data!, info = Array.from({ length: n }, (_, i) => { const p = (names?.get(`ch${i + 1}`) ?? '').split(',').map(s => s.replace(/\\1/g, ',')); return { name: p[0] || `Channel ${i + 1}`, k: parseFloat((p[2] ?? '').replace(',', '.')) || 1, unit: micro(p[3] || '\u00b5V') }; });
  let d: Float32Array[], whole = 0; const flip = /vectorized/i.test(c.get('dataorientation') ?? '');
  if (/ascii/i.test(c.get('dataformat') ?? '')) {
    const a = h.get('ascii infos'), comma = a?.get('decimalsymbol') === ',', up = +(a?.get('skiplines') ?? 0), left = +(a?.get('skipcolumns') ?? 0), rows = decodeText(b).split(/\r?\n/).slice(up).filter(l => l.trim()).map(l => l.trim().split(/\s+/).slice(left).map(s => +(comma ? s.replace(',', '.') : s))); d = flip ? rows.slice(0, n).map((r, i) => Float32Array.from(r, v => v * info[i].k)) : info.map((q, i) => Float32Array.from(rows, r => (r[i] ?? NaN) * q.k)); whole = d[0].length / rate;
  } else { const kind = (bin?.get('binaryformat') ?? 'INT_16').toUpperCase(), w = kind === 'IEEE_FLOAT_32' ? 4 : 2, le = !/yes/i.test(bin?.get('usebigendianorder') ?? 'no'), v = new DataView(b.buffer, b.byteOffset, b.byteLength), get = kind === 'IEEE_FLOAT_32' ? (p: number) => v.getFloat32(p * 4, le) : kind === 'UINT_16' ? (p: number) => v.getUint16(p * 2, le) : (p: number) => v.getInt16(p * 2, le), all = Math.floor(b.length / w / n); whole = all / rate; const cnt = Math.floor(room(n * rate, whole) * rate); d = flip ? info.map((q, i) => Float32Array.from({ length: cnt }, (_, j) => get(i * all + j) * q.k)) : deal(cnt, n, get, i => [info[i].k, 0]); }
  let start: number | undefined, mark: Mark[] = []; const mf = fix(c.get('markerfile') ?? ''), m = id === 'brainvision-marks' ? f.bytes : mf && plain(mf) ? await f.sibling(mf) : null;
  if (m) { const l = vmrk(decodeText(m)), t = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d*)/.exec(l.find(x => x.date)?.date ?? ''); if (t) start = when(+t[1], +t[2], +t[3], +t[4], +t[5], +t[6] + +`0.${t[7] || 0}`); mark = l.filter(x => !/^new segment$/i.test(x.kind)).map(x => ({ t: x.at / rate, what: x.what || x.kind, more: x.what ? x.kind : undefined, d: x.len > 1 ? x.len / rate : undefined })); }
  return signal(info.map((q, i) => ({ name: q.name, unit: q.unit, rate, data: d[i] })), { start, whole, also: marks(mark) });
}

/* EEGLAB: a MATLAB file with one struct in it. */
type Mat = { k: 'num'; dims: number[]; a: ArrayLike<number> } | { k: 'text'; s: string } | { k: 'struct'; n: number; f: Map<string, (Mat | null)[]> } | { k: 'cell'; a: (Mat | null)[] };
const SIZE = [0, 1, 1, 2, 2, 4, 4, 4, 0, 8, 0, 0, 8, 8];
function nums(b: Bytes, t: number, le: boolean): ArrayLike<number> { const w = SIZE[t] || bad(), n = Math.floor(b.length / w), v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (t === 7 && le) return new Float32Array(b.slice(0, n * 4).buffer); const o = new Float64Array(n), g = [, (p: number) => v.getInt8(p), (p: number) => v.getUint8(p), (p: number) => v.getInt16(p, le), (p: number) => v.getUint16(p, le), (p: number) => v.getInt32(p, le), (p: number) => v.getUint32(p, le), (p: number) => v.getFloat32(p, le), , (p: number) => v.getFloat64(p, le), , , (p: number) => Number(v.getBigInt64(p, le)), (p: number) => Number(v.getBigUint64(p, le))][t]!; for (let i = 0; i < n; i++) o[i] = g(i * w); return o; }
async function mat5(b: Bytes): Promise<Map<string, Mat>> {
  const le = b[126] === 0x49, out = new Map<string, Mat>(); let count = 0;
  const el = (r: Reader): { t: number; b: Bytes } => { const a = r.u32(); if (a >>> 16) { const x = { t: a & 0xffff, b: r.bytes(a >>> 16) }; r.skip(4 - (a >>> 16)); return x; } const n = r.u32(), x = { t: a, b: r.bytes(n) }; if (a !== 15) r.align(8); return x; };
  const matrix = (d: Bytes, deep: number): { name: string; m: Mat | null } => {
    if (!d.length) return { name: '', m: null }; if (deep > 12 || ++count > 2e6) bad(); const r = new Reader(d.byteOffset % 8 ? d.slice() : d, le), cls = nums(el(r).b, 6, le)[0] & 255, dims = Array.from(nums(el(r).b, 5, le)), name = ascii(el(r).b), n = dims.reduce((a, x) => a * x, 1); if (!(n >= 0)) bad();
    if (cls === 1) { if (n > d.length) bad(); const a: (Mat | null)[] = []; for (let i = 0; i < n; i++) a.push(matrix(el(r).b, deep + 1).m); return { name, m: { k: 'cell', a } }; }
    if (cls === 2) { const w = nums(el(r).b, 5, le)[0], s = el(r).b, names: string[] = []; if (!(w > 0)) bad(); for (let i = 0; i + w <= s.length; i += w) names.push(ascii(s, i, w).split('\0')[0]); if (n * names.length > d.length) bad(); const f = new Map<string, (Mat | null)[]>(names.map(x => [x, []])); for (let i = 0; i < n; i++) for (const x of names) f.get(x)!.push(matrix(el(r).b, deep + 1).m); return { name, m: { k: 'struct', n, f } }; }
    if (cls === 4) { const e = r.left >= 8 ? el(r) : { t: 1, b: new Uint8Array() }; return { name, m: { k: 'text', s: e.t === 16 || e.t === 1 || e.t === 2 ? decodeText(e.b) : String.fromCharCode(...Array.from(nums(e.b, e.t === 17 ? 4 : e.t, le)).slice(0, 1e4)) } }; }
    if (cls >= 6 && cls <= 15) { const e = r.left >= 8 ? el(r) : { t: 9, b: new Uint8Array() }; return { name, m: { k: 'num', dims, a: nums(e.b, e.t, le) } }; } return { name, m: null };
  };
  const r = new Reader(b, le, 128); while (r.left >= 8) { const t = r.u32(), n = r.u32(); let d = r.bytes(Math.min(n, r.left)), k = t; if (t === 15) { d = await inflate(d, 'deflate'); const q = new Reader(d, le); k = q.u32(); const m = q.u32(); d = q.bytes(Math.min(m, q.left)); } else r.align(8); if (k === 14) { const m = matrix(d, 0); if (m.m) out.set(m.name, m.m); } }
  return out;
}
const one = (m?: Mat | null) => m?.k === 'num' && m.a.length ? m.a[0] : undefined, word = (m?: Mat | null) => m?.k === 'text' ? m.s : m?.k === 'num' && m.a.length ? String(m.a[0]) : '';
export async function eeglab(f: Input): Promise<Opened> {
  let n = 0, rate = 0, pts = 0, trials = 1, names: string[] = [], a: ArrayLike<number> | null = null, file = '', mark: Mark[] = [];
  if (f.bytes[0] === 0x89) bad('This dataset is saved in the newer MATLAB form, which is not supported yet.');
  {
    const v = await mat5(f.bytes), e = v.get('EEG'), g = (k: string) => e?.k === 'struct' ? e.f.get(k)?.[0] : v.get(k); n = one(g('nbchan')) ?? 0; rate = one(g('srate')) ?? 0; pts = one(g('pnts')) ?? 0; trials = one(g('trials')) ?? 1; const d = g('data'), l = g('chanlocs'), ev = g('event');
    if (d?.k === 'num') a = d.a; else file = word(d) || word(g('datfile')); if (l?.k === 'struct') names = l.f.get('labels')?.map(word) ?? []; if (ev?.k === 'struct') { const la = ev.f.get('latency'), ty = ev.f.get('type'); for (let i = 0; i < ev.n; i++) { const t = one(la?.[i]); if (t !== undefined) mark.push({ t: (t - 1) / rate, what: word(ty?.[i]) || 'Event' }); } }
  }
  if (!(n > 0 && n < 1e4) || !(rate > 0)) bad(); let flip = false;
  if (!a) { const b = plain(file) && file ? await f.sibling(file) ?? await f.sibling(f.name.replace(/\.set$/i, '.fdt')) : null; if (!b) bad(`The samples of this dataset are in ${file || 'an .fdt file'}, which is not next to it.`); flip = /\.dat$/i.test(file); a = new Float32Array(b!.slice(0, b!.length & ~3).buffer); }
  const total = Math.floor(a!.length / n), cnt = Math.floor(room(n * rate, total / rate) * rate), data = flip ? Array.from({ length: n }, (_, c) => Float32Array.from({ length: cnt }, (_, i) => a![c * total + i])) : deal(cnt, n, i => a![i]);
  return signal(data.map((d, i) => ({ name: names[i] || `Channel ${i + 1}`, unit: '\u00b5V', rate, data: d })), { whole: total / rate, facts: trials > 1 ? { Trials: `${trials} of ${+(pts / rate).toFixed(3)} s, one after another` } : {}, also: marks(mark) });
}

export function cnt(b: Bytes): Opened {
  const r = new Reader(b), n = r.seek(370).u16(), rate = r.seek(376).u16(), told = r.seek(864).u32(), table = r.seek(886).u32(), jump = r.seek(894).i32(), head = 900 + 75 * n; if (!(n > 0 && n < 2000) || !rate || b.length <= head) bad(); const d = /^(\d+)\/(\d+)\/(\d+)$/.exec(r.seek(225).text(10).trim()), t = /^(\d+):(\d+):(\d+)/.exec(r.seek(235).text(12).trim());
  const end = table > head && table <= b.length ? table : b.length, per = told > 0 ? (end - head) / n / told : 2, w = Math.abs(per - 4) < .01 ? 4 : 2, all = Math.floor((end - head) / n / w), cnt = Math.floor(room(n * rate, all / rate) * rate), v = new DataView(b.buffer, b.byteOffset + head), get = w === 4 ? (i: number) => v.getInt32(i * 4, true) : (i: number) => v.getInt16(i * 2, true), blk = jump > w ? Math.floor(jump / w) : 1;
  const ch = Array.from({ length: n }, (_, c): Ch => { const p = 900 + 75 * c, name = r.seek(p).text(10, 'latin1').trim(), zero = r.seek(p + 47).i16(), k = r.seek(p + 59).f32() * r.seek(p + 71).f32() / 204.8, o = new Float32Array(blk > 1 ? cnt - cnt % blk : cnt); for (let i = 0; i < o.length; i++) o[i] = (get(blk > 1 ? (Math.floor(i / blk) * n + c) * blk + i % blk : i * n + c) - zero) * k; return { name, unit: '\u00b5V', rate, data: o }; });
  const mark: Mark[] = []; if (end < b.length - 9) try { r.seek(end); const kind = r.u8(), size = r.i32(); r.skip(4); const each = kind === 1 ? 8 : 19; for (let i = 0; i < Math.min(size, r.b.length) / each && r.left >= each; i++) { const type = r.u16(); r.skip(2); const at = r.i32(); r.skip(each - 8); const s = kind === 3 ? at : (at - head) / n / w; if (type && s >= 0 && s <= all) mark.push({ t: s / rate, what: `Event ${type}` }); } } catch { /* the table is cut */ }
  return signal(ch, { start: d ? when(+d[3] + (+d[3] < 100 ? (+d[3] < 80 ? 2000 : 1900) : 0), +(+d[1] > 12 ? d[2] : d[1]), +(+d[1] > 12 ? d[1] : d[2]), +(t?.[1] ?? 0), +(t?.[2] ?? 0), +(t?.[3] ?? 0)) : undefined, whole: all / rate, also: marks(mark) });
}

/* FIF: tagged blocks, big-endian. */
const FIFU: Record<number, [string, number]> = { 107: ['\u00b5V', 1e6], 112: ['fT', 1e15], 201: ['fT/cm', 1e13] };
export function fif(b: Bytes): Opened {
  const r = new Reader(b, false), info: { kind: number; k: number; range: number; unit: string; name: string }[] = [], bufs: { at: number; size: number; type: number }[] = [], sets: { what: string; bufs: typeof bufs; first: number }[] = []; let rate = 0, start: number | undefined, block: number[] = [], what = '', first = 0, guard = 0; const holes: [number, number][] = [];
  r.seek(0); while (r.left >= 16 && guard++ < 5e6) {
    const kind = r.i32(), whole = r.i32(), type = whole & 0xffff, size = r.i32(), next = r.i32(), p = r.pos; if (size < 0 || size > r.left) break;
    if (kind === 104) block.push(r.i32()); else if (kind === 105) block.pop(); else if (kind === 201 && !rate) rate = r.f32(); else if (kind === 204 && start === undefined && size >= 4) start = r.i32();
    else if (kind === 203 && size >= 96 && info.length < 5000) { r.skip(8); const k = r.i32(), range = r.f32(), cal = r.f32(); r.skip(4 + 48); const unit = r.i32(), mul = r.i32(), u = FIFU[unit]; void mul; info.push({ kind: k, range, k: range * cal * (u && k !== 3 ? u[1] : 1), unit: u && k !== 3 ? u[0] : '', name: r.text(16, 'latin1') }); }
    else if (kind === 206 && block.includes(104)) what = ascii(b, p, size); else if (kind === 208 && block.includes(104)) first = r.i32(); else if (kind === 301) holes.push([bufs.length, r.i32()]); else if (kind === 300) bufs.push({ at: p, size, type }); else if (kind === 302 && block.includes(104) && block.includes(105) && size > 16) sets.push({ what, first, bufs: [{ at: p, size: whole & 0x40000000 ? size - 4 - 4 * r.seek(p + size - 4).i32() : size, type }] });
    if (next > 0) { if (next <= p && next !== p + size) break; r.seek(next); } else if (next === -1) break; else r.seek(p + size);
  }
  const n = info.length; if (!n || !rate) bad('This file holds no recording, only results or positions.'); const v = new DataView(b.buffer, b.byteOffset, b.byteLength), W: Record<number, [number, (p: number) => number]> = { 2: [2, p => v.getInt16(p)], 16: [2, p => v.getInt16(p)], 3: [4, p => v.getInt32(p)], 4: [4, p => v.getFloat32(p)], 5: [8, p => v.getFloat64(p)] }, g = (t: number) => W[t] ?? bad('This recording stores its numbers in a way that is not supported.'), GROUP: Record<number, number> = { 1: 0, 301: 1, 2: 2, 202: 3, 402: 4, 302: 5 }, order = info.map((_, i) => i).sort((x, y) => (GROUP[info[x].kind] ?? 9) - (GROUP[info[y].kind] ?? 9) || x - y);
  if (!bufs.length && sets.length) {   // Averages: channel after channel, already short.
    const views = sets.slice(0, 40).map(s => { const { at, size, type } = s.bufs[0], [w, f] = g(type), long = size / w / n; if (!Number.isInteger(long)) bad(); return { name: s.what || 'Average', ch: order.map((i): Ch => { const d = new Float32Array(long); for (let j = 0; j < long; j++) d[j] = f(at + (i * long + j) * w) * info[i].k / (info[i].range || 1); return { name: info[i].name, unit: info[i].unit, rate, data: d }; }) }; });
    return signal(views[0].ch, { at: sets[0].first / rate, facts: { Recorded: day(real(start)), Averages: views.length, Condition: views[0].name }, also: views.slice(1, 4).map(x => ({ name: x.name, view: { kind: 'signal', channels: x.ch, start: sets[0].first / rate } })) });
  }
  if (!bufs.length) bad('This file holds no recording, only results or positions.');
  let total = 0; const len = bufs.map(x => x.size / g(x.type)[0] / n), pad = new Map<number, number>(); for (const [i, s] of holes) if (i > 0) pad.set(i, (pad.get(i) ?? 0) + s * (len[i] ?? len[i - 1] ?? 0)); len.forEach((l, i) => { total += l + (pad.get(i) ?? 0); }); if (!(total > 0)) bad(); const keep = Math.floor(room(n * rate, total / rate) * rate), out = order.map(() => new Float32Array(keep)); let o = 0;
  bufs.forEach((x, q) => { const z = pad.get(q) ?? 0; if (z) { for (const d of out) d.fill(NaN, o, Math.min(keep, o + z)); o += z; } const [w, f] = g(x.type), l = Math.floor(len[q]); for (let c = 0; c < n; c++) { const i = order[c], k = info[i].k, d = out[c]; for (let j = 0, p = x.at + i * w; j < l && o + j < keep; j++, p += n * w) d[o + j] = f(p) * k; } o += l; });
  return signal(order.map((i, c) => ({ name: info[i].name, unit: info[i].unit, rate, data: out[c] })), { start, whole: total / rate });
}

export function egi(b: Bytes): Opened {
  const r = new Reader(b, false), ver = r.i32(), [y, mo, d, h, mi, s] = Array.from({ length: 6 }, () => r.i16()), ms = r.i32(), rate = r.i16(), n = r.i16(); r.skip(2); const bits = r.i16(), range = r.i16(), k = bits && range ? range / 2 ** bits : 1, start = when(y, mo, d, h, mi, s + ms / 1000), even = !(ver & 1), type = even ? ver : ver - 1, w = [, , 2, , 4, , 8][type] ?? bad(), v = new DataView(b.buffer, b.byteOffset, b.byteLength), get = w === 2 ? (p: number) => v.getInt16(p) : w === 4 ? (p: number) => v.getFloat32(p) : (p: number) => v.getFloat64(p);
  let cnt = 0, segs = 1; if (even) cnt = r.i32(); else { const cats = r.i16(); for (let i = 0; i < cats; i++) r.skip(r.u8()); segs = r.i16(); cnt = r.i32(); } const ne = r.i16(); if (!(n > 0 && ne >= 0 && ne < 5000 && cnt > 0 && segs > 0)) bad(); const codes = Array.from({ length: ne }, () => r.str(4).trim()), pre = even ? 0 : 6, frame = (n + ne) * w, at = r.pos, fit = Math.floor((b.length - at) / frame), all = Math.min(cnt * segs, fit); if (all < 2) bad(); const keep = Math.floor(room(n * rate, all / rate) * rate), pos = (i: number) => at + i * frame + (pre ? (Math.floor(i / cnt) + 1) * pre : 0), last = pos(keep - 1) + frame <= b.length ? keep : keep - 1;
  const ch = Array.from({ length: n }, (_, c): Ch => { const o = new Float32Array(last); for (let i = 0; i < last; i++) o[i] = get(pos(i) + c * w) * k; return { name: `E${c + 1}`, unit: '\u00b5V', rate, data: o }; }), mark: Mark[] = []; for (let e = 0; e < ne; e++) { let was = 0; for (let i = 0; i < last; i++) { const x = get(pos(i) + (n + e) * w); if (x && !was) mark.push({ t: i / rate, what: codes[e] }); was = x; } }
  return signal(ch, { start, whole: all / rate, facts: segs > 1 ? { Parts: segs } : {}, also: marks(mark.sort((a, b) => a.t - b.t)) });
}

const MM: Record<number, string> = { [-1]: 'nV', 0: '\u00b5V', 1: 'mV', 2: 'V', 100: '%', 101: 'beats a minute' };
export function micromed(b: Bytes): Opened {
  const r = new Reader(b), D = b.subarray(128, 134), start = when(1900 + D[2], D[1], D[0], D[3], D[4], D[5]), data = r.seek(138).u32(), n = r.u16(), step = r.u16(), rate = r.u16(), w = r.u16(); if (b[175] < 2 || !(n > 0 && n <= 1024) || !rate || ![1, 2, 4].includes(w) || step < n * w) bad(b[175] < 2 ? 'This Micromed recording is of an older kind that is not supported.' : undefined);
  const zone = (s: string) => { for (let i = 0; i < 15; i++) if (r.seek(176 + i * 16).str(8).trim() === s) return [r.u32(), r.u32()]; return null; }, code = zone('ORDER') ?? bad(), lab = zone('LABCOD') ?? bad(), all = Math.floor((b.length - data) / step); if (all < 2) bad(); const keep = Math.floor(room(n * rate, all / rate) * rate), v = new DataView(b.buffer, b.byteOffset + data);
  const ch = Array.from({ length: n }, (_, c): Ch => { const p = lab[0] + r.seek(code[0] + c * 2).u16() * 128; r.seek(p + 2); const name = r.text(6, 'latin1').trim(), ref = r.text(6, 'latin1').trim(), lo = r.i32(), hi = r.i32(), zero = r.i32(), plo = r.i32(), phi = r.i32(), unit = r.i16(), k = (phi - plo) / (hi - lo + 1), o = new Float32Array(keep); for (let i = 0; i < keep; i++) { const q = i * step + c * w; o[i] = ((w === 2 ? v.getUint16(q, true) : w === 1 ? v.getUint8(q) : v.getUint32(q, true)) - zero) * k; } return { name: name + (ref && ref !== 'G2' ? `\u2212${ref}` : ''), unit: MM[unit] ?? '', rate, data: o }; });
  const mark: Mark[] = [], note = zone('NOTE'); if (note) for (let i = 0; i < note[1] / 44; i++) { const at = r.seek(note[0] + i * 44).u32(), t = r.text(40, 'latin1').trim(); if (!at || !t) break; mark.push({ t: at / rate, what: t }); }
  return signal(ch, { start, whole: all / rate, also: marks(mark) });
}

/* XDF: any number of streams, each with its own clock. */
export function xdf(b: Bytes): Opened {
  interface S { name: string; type: string; n: number; rate: number; fmt: string; labels: string[]; units: string[]; t: number[]; v: number[]; s: string[] ; off: [number, number][] } const streams = new Map<number, S>(), r = new Reader(b, true, 4), vlen = () => { const k = r.u8(); return k === 1 ? r.u8() : k === 4 ? r.u32() : k === 8 ? r.u64() : bad(); }; let room = 24e6, date: string | undefined;
  const get: Record<string, () => number> = { float32: () => r.f32(), double64: () => r.f64(), int8: () => r.i8(), int16: () => r.i16(), int32: () => r.i32(), int64: () => r.i64() };
  try { while (r.left > 3) {
    const len = vlen(), end = r.pos + len; if (end > b.length + 0 && len > 1e9) break; const tag = r.u16();
    if (tag === 1) date = Xml.parse(decodeText(b.subarray(r.pos, end))).find('datetime')?.text;
    else if (tag === 2) { const id = r.u32(), x = Xml.parse(decodeText(b.subarray(r.pos, end))).find('info'), g = (t: string) => x?.one(t)?.text.trim() ?? '', c = x?.find('channels')?.of('channel') ?? []; streams.set(id, { name: g('name'), type: g('type'), n: +g('channel_count') || 1, rate: +g('nominal_srate') || 0, fmt: g('channel_format'), labels: c.map(q => q.one('label')?.text.trim() ?? ''), units: c.map(q => q.one('unit')?.text.trim() ?? ''), t: [], v: [], s: [], off: [] }); }
    else if (tag === 3) { const s = streams.get(r.u32()); if (s) { const f = get[s.fmt], n = vlen(); for (let i = 0; i < n && room > 0; i++) { const has = r.u8(); s.t.push(has ? r.f64() : s.t.length && s.rate ? s.t[s.t.length - 1] + 1 / s.rate : 0); for (let c = 0; c < s.n; c++) { if (f) { s.v.push(f()); room--; } else { const l = vlen(); s.s.push(decodeText(r.bytes(l))); room--; } } } } }
    else if (tag === 4) { const s = streams.get(r.u32()); if (s) s.off.push([r.f64(), r.f64()]); } r.seek(end);
  } } catch (e) { if (![...streams.values()].some(s => s.t.length)) throw e; }
  // Every stream is brought to the clock of the recorder by the offset measured nearest in time.
  const live = [...streams.values()].filter(s => s.t.length); if (!live.length) bad('No samples in this recording.'); for (const s of live) if (s.off.length) { let j = 0; for (let i = 0; i < s.t.length; i++) { while (j + 1 < s.off.length && Math.abs(s.off[j + 1][0] - s.t[i]) <= Math.abs(s.off[j][0] - s.t[i])) j++; s.t[i] += s.off[j][1]; } }
  let t0 = Infinity, t1 = -Infinity; for (const s of live) for (const t of s.t) { if (t < t0) t0 = t; if (t > t1) t1 = t; } if (!(t1 - t0 >= 0 && t1 - t0 < 1e7)) bad(); const ch: Ch[] = [], mark: Mark[] = [], many = live.filter(s => s.v.length).length > 1;
  for (const s of live) {
    if (s.s.length) { s.t.forEach((t, i) => { const w = s.s.slice(i * s.n, i * s.n + s.n).filter(Boolean).join(', '); if (w) mark.push({ t: t - t0, what: w, more: live.length > 2 ? s.name : undefined }); }); continue; }
    const m = Math.min(s.t.length, Math.floor(s.v.length / s.n)), rate = s.rate || Math.min(1000, Math.max(1, m / Math.max(1e-3, s.t[m - 1] - s.t[0]))), size = Math.ceil((s.t[m - 1] - t0) * rate) + 2; if (!(size > 0) || size * s.n > 48e6) bad('This recording is too long to show.');
    for (let c = 0; c < s.n; c++) { const d = new Float32Array(size).fill(NaN); let was = -1; for (let i = 0; i < m; i++) { let k = Math.round((s.t[i] - t0) * rate); if (k <= was && k > was - 3) k = was + 1; if (k < 0 || k >= size) continue; const v = s.v[i * s.n + c]; if (was >= 0 && k - was > 1 && (k - was < 4 || !s.rate)) for (let q = was + 1; q < k; q++) d[q] = d[was]; d[k] = v; was = k; } ch.push({ name: `${many ? s.name + ' ' : ''}${s.labels[c] || (s.n > 1 ? c + 1 : many ? '' : s.name)}`.trim(), unit: micro(s.units[c] ?? ''), rate, data: d }); }
  }
  mark.sort((a, z) => a.t - z.t); const q = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/.exec(date ?? ''); if (!ch.length) return mark.length ? { view: marks(mark)[0].view, facts: { Events: mark.length } } : bad();
  return signal(ch, { start: q ? when(+q[1], +q[2], +q[3], +q[4], +q[5], +q[6]) : undefined, facts: { Streams: streams.size }, also: marks(mark) });
}

/* SNIRF: light through the skull, in HDF5. */
export async function snirf(b: Bytes): Promise<Opened> {
  const { read } = await import('./h5.ts'), h = await read(b), root = h.has('/nirs') ? '/nirs' : '/nirs1', D = h.has(`${root}/data1`) ? `${root}/data1` : `${root}/data`, P = `${root}/probe`, y = h.nums(`${D}/dataTimeSeries`), t = h.nums(`${D}/time`), dims = h.dims(`${D}/dataTimeSeries`); if (!y || !t || dims.length !== 2) return bad('This recording has no samples in it.');
  const [cnt, n] = dims, step = t.length > 2 || cnt === t.length ? (t[t.length - 1] - t[0]) / (t.length - 1) : t[1], unit = h.word(`${root}/metaDataTags/TimeUnit`), rate = 1 / (step * (unit === 'ms' ? .001 : 1)); if (!(rate > 0 && Number.isFinite(rate)) || cnt * n > 48e6 || y.length < cnt * n) bad(); const wl = h.nums(`${P}/wavelengths`), sl = h.words(`${P}/sourceLabels`), dl = h.words(`${P}/detectorLabels`), m = (i: number, k: string) => h.nums(`${D}/measurementList${i + 1}/${k}`)?.[0], ls = h.nums(`${D}/measurementLists/sourceIndex`), ld = h.nums(`${D}/measurementLists/detectorIndex`), lw = h.nums(`${D}/measurementLists/wavelengthIndex`);
  const ch = Array.from({ length: n }, (_, c): Ch & { w: number; s: number } => { const s = m(c, 'sourceIndex') ?? ls?.[c] ?? 0, d = m(c, 'detectorIndex') ?? ld?.[c] ?? 0, w = m(c, 'wavelengthIndex') ?? lw?.[c] ?? 0, lab = h.word(`${D}/measurementList${c + 1}/dataTypeLabel`), o = new Float32Array(cnt); for (let i = 0; i < cnt; i++) o[i] = y[i * n + c]; const pair = s && d ? `${sl[s - 1] || `S${s}`} ${dl[d - 1] || `D${d}`}` : `Channel ${c + 1}`; return { name: `${pair}${/^(HbO|HbR|HbT)$/i.test(lab) ? ' ' + lab : wl?.[w - 1] ? ` ${Math.round(wl[w - 1])} nm` : ''}`, unit: h.word(`${D}/measurementList${c + 1}/dataUnit`), rate, data: o, w, s }; });
  const mark: Mark[] = []; for (let i = 0; i < 100; i++) { const S = `${root}/stim${i || ''}`, d = h.nums(`${S}/data`), q = h.dims(`${S}/data`); if (!d) { if (i > 1) break; continue; } const w = q[1] ?? 3; if (w < 2) continue; for (let k = 0; k < (q[0] ?? 0) && k < 1e5; k++) mark.push({ t: d[k * w] - t[0], d: d[k * w + 1], what: h.word(`${S}/name`) || 'Stimulus' }); } mark.sort((a, z) => a.t - z.t);
  const dt = /^(\d{4})-(\d\d)-(\d\d)/.exec(h.word(`${root}/metaDataTags/MeasurementDate`)), tm = /^(\d\d):(\d\d):(\d\d)/.exec(h.word(`${root}/metaDataTags/MeasurementTime`)), sp = h.nums(`${P}/sourcePos2D`) ?? [], dp = h.nums(`${P}/detectorPos2D`) ?? [];
  const o = signal(ch.map(({ name, unit, rate, data }) => ({ name, unit, rate, data })), { start: dt ? when(+dt[1], +dt[2], +dt[3], +(tm?.[1] ?? 0), +(tm?.[2] ?? 0), +(tm?.[3] ?? 0)) : undefined, also: marks(mark), facts: { Colours: wl ? Array.from(wl).map(x => `${Math.round(x)} nm`).join(', ') : undefined, Sources: sp.length ? sp.length / 2 : undefined, Detectors: dp.length ? dp.length / 2 : undefined } }); return o;
}

/* BIOPAC AcqKnowledge */
export async function biopac(b: Bytes): Promise<Opened> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = v.getInt32(2, true) >= 30 && v.getInt32(2, true) < 400, r = new Reader(b, le), ver = r.seek(2).i32(), four = ver >= 68, head = r.i32(), n = r.i16(), ms = r.seek(16).f64(); if (!(n > 0 && n < 1000) || !(ms > 0) || head < 100 || head > b.length) bad();
  let p = head; if (four && ver >= 108 && head > 2400) { const k = r.seek(2398).i16(); for (let i = 0; i < k && i < 100; i++) { const l = r.seek(p).i32(); if (l < 1) bad(); p += l; } }
  const L = Array.from({ length: n }, () => { const len = r.seek(p).i32(), num = r.i16(), name = r.text(40, 'latin1').trim(), unit = r.seek(p + 68).text(20, 'latin1').trim(), cnt = r.seek(p + 88).i32(), k = r.f64(), o = r.f64(), div = len > 252 || four ? r.seek(p + (four ? 152 : 250)).i16() : 1; if (len < 112 || cnt < 0) bad(); p += len; return { num, name, unit, cnt, k, o, div: div > 0 ? div : 1, size: 0, type: 0 }; });
  const types = (q: number) => { r.seek(q); if (r.left < n * 4) return false; for (const c of L) { c.size = r.u16(); c.type = r.u16(); if (!(c.size === 8 && (c.type === 0 || c.type === 1)) && !(c.size === 2 && c.type === 2)) return false; } return true; };
  const skip = four ? r.seek(p).i32() : r.seek(p).i16(); let at = p + skip; if (!types(at)) { at = p; const end = Math.min(b.length, p + 65536); while (at < end && !types(at)) at++; if (at >= end) bad('This recording is packed in a way that is not supported.'); }
  const need = L.reduce((a, c) => a + c.cnt * c.size, 0), base = 1000 / ms, plainly = at + n * 4; if (plainly + need > b.length + 64) return packed(b, r, L, base, need);
  // Slow channels skip turns: each one appears only when its divider fits.
  const out = L.map(c => new Float32Array(Math.min(c.cnt, 48e6 / n))), got = L.map(() => 0); r.seek(plainly); let left = L.length; const most = Math.max(...L.map(c => c.cnt * c.div));
  for (let i = 0; i < most + 1 && left; i++) { for (let c = 0; c < n; c++) { const q = L[c]; if (i % q.div || got[c] >= q.cnt) continue; if (r.left < q.size) { left = 0; break; } const x = q.size === 8 ? r.f64() : r.i16() * q.k + q.o; if (got[c] < out[c].length) out[c][got[c]] = x; if (++got[c] >= q.cnt) left--; } }
  return signal(L.map((c, i) => ({ name: c.name, unit: micro(c.unit), rate: base / c.div, data: out[i].subarray(0, got[i]) })));
}
/** Newer files may squeeze each channel on its own, all after the notes. */
async function packed(b: Bytes, r: Reader, L: { name: string; unit: string; cnt: number; k: number; o: number; div: number; size: number }[], base: number, need: number): Promise<Opened> {
  if (need > 4e8) bad('This recording is too long to show.'); const out: Ch[] = []; let p = 0;
  for (const c of L) { let ok = false; for (; p + 12 < b.length; p++) { if (b[p] !== 0x78 || ((b[p] << 8 | b[p + 1]) % 31)) continue; const un = r.seek(p - 8).i32(), size = r.i32(); if (un !== c.cnt * c.size || !(size > 0 && p + size <= b.length)) continue; const d = await inflate(b.subarray(p, p + size), 'deflate', un + 16), v = new DataView(d.buffer, d.byteOffset, d.byteLength), a = new Float32Array(Math.floor(d.length / c.size)); for (let i = 0; i < a.length; i++) a[i] = c.size === 8 ? v.getFloat64(i * 8, r.le) : v.getInt16(i * 2, r.le) * c.k + c.o; out.push({ name: c.name, unit: micro(c.unit), rate: base / c.div, data: a }); p += size; ok = true; break; } if (!ok) bad(); }
  return signal(out);
}
