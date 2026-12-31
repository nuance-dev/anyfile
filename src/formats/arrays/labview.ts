import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { bound, NAMES, nums, type Arr, type Attrs, type Data, type Nums, type Tree } from './model.ts';

const T: Record<number, string> = { 1: 'i1', 2: 'i2', 3: 'i4', 4: 'i8', 5: 'u1', 6: 'u2', 7: 'u4', 8: 'u8', 9: 'f4', 10: 'f8', 0x19: 'f4', 0x1a: 'f8', 0x21: 'u1' };
interface Raw { t: number; n: number; w: number; total: number }
interface Chan { path: string; attrs: Attrs; raw?: Raw; parts: { at: number; n: number; w: number; step: number; le: boolean; t: number }[] }
const clock = (s: number) => new Date((s - 2082844800) * 1000);
/** Written while measuring: segment after segment, each saying only what changed since the one before. */
export function tdms(b: Bytes): { tree: Tree; waves: { path: string; name: string; dt: number; start: number }[] } {
  const all = new Map<string, Chan>(); let at = 0, order: Chan[] = [], daq = false;
  while (at + 28 <= b.length) {
    const h = new Reader(b, true, at); if (h.str(4) !== 'TDSm') { if (!at) throw new Error('not TDMS'); break; } const toc = h.u32(), le = !(toc & 64); h.skip(4); const next = h.u64(), data = h.u64(), end = next > 1e18 || at + 28 + next > b.length ? b.length : at + 28 + next, r = new Reader(b.subarray(0, end), le, at + 28), raw0 = at + 28 + data;
    if (toc & 2) {
      const str = () => { const n = r.u32(); return r.text(n); }, n = r.u32(); if (toc & 4) order = []; if (n > r.left) throw new Error('damaged');
      for (let i = 0; i < n; i++) {
        const path = str(); let c = all.get(path); if (!c) all.set(path, c = { path, attrs: {}, parts: [] }); const k = r.u32();
        if (k === 0xffffffff) c.raw = undefined; else if (k === 0x1269 || k === 0x1369 || k === 0x126a) { daq = true; c.raw = undefined; r.skip(8); r.skip(8); const s = r.u32(); r.skip(s * (k === 0x1369 ? 17 : 20)); r.skip(r.u32() * 4); } else if (k) { const t = r.u32(); r.skip(4); const n = r.u64(), total = t === 0x20 ? r.u64() : 0; c.raw = { t, n, w: t === 0x44 ? 16 : t === 0x08000c ? 8 : t === 0x10000d ? 16 : t === 0x20 ? 0 : +(T[t]?.[1] ?? 0), total }; if (!c.raw.w && t !== 0x20) throw new Error('unknown numbers'); }
        if (c.raw && !order.includes(c)) order.push(c);
        const p = r.u32(); if (p > r.left) throw new Error('damaged'); for (let j = 0; j < p; j++) { const name = str(), t = r.u32(); if (t === 0x20) c.attrs[name] = str(); else if (t === 0x44) { const f = le ? r.u64() : 0, s = r.i64(); if (!le) r.skip(8); const d = clock(s + f / 2 ** 64); c.attrs[name] = Number.isNaN(+d) ? null : d.toISOString().replace('T', ' ').replace('.000Z', '').replace('Z', ''); } else if (T[t]) { const v = nums(r.bytes(+T[t][1]), T[t], le)[0]; c.attrs[name] = t === 0x21 ? !!v : typeof v === 'bigint' ? Number(v) : v; } else throw new Error('damaged'); }
      }
    }
    if (toc & 8 && !(toc & 128)) {
      const live = order.filter(c => c.raw), size = live.reduce((a, c) => a + (c.raw!.t === 0x20 ? c.raw!.total : c.raw!.n * c.raw!.w), 0), room = end - raw0, times = size ? Math.max(1, Math.min(1e6, Math.floor(room / size))) : 0; let p = raw0;
      if (toc & 32) { const row = live.reduce((a, c) => a + c.raw!.w, 0); let o = 0; for (const c of live) { c.parts.push({ at: raw0 + o, n: row ? Math.min(c.raw!.n * times, Math.floor(room / row)) : 0, w: c.raw!.w, step: row, le, t: c.raw!.t }); o += c.raw!.w; } }
      else for (let q = 0; q < times; q++) for (const c of live) { const x = c.raw!; c.parts.push({ at: p, n: x.n, w: x.t === 0x20 ? x.total : x.w, step: 0, le, t: x.t }); p += x.t === 0x20 ? x.total : x.n * x.w; }
    }
    if (end <= at) break; at = end;
  }
  const arrays: Arr[] = [], groups: string[] = [], names = (p: string) => [...p.matchAll(/'((?:[^']|'')*)'/g)].map(m => m[1].replace(/''/g, "'").replace(/\//g, '\u2215')), waves: ReturnType<typeof tdms>['waves'] = [], units = (c: Chan) => typeof c.attrs.unit_string === 'string' ? c.attrs.unit_string || undefined : typeof c.attrs.NI_UnitDescription === 'string' ? c.attrs.NI_UnitDescription || undefined : undefined; let attrs: Attrs = {};
  for (const c of all.values()) {
    const nm = names(c.path); if (!nm.length) { attrs = c.attrs; continue; } if (nm.length === 1) { groups.push(nm[0]); continue; } const n = c.parts.reduce((a, p) => a + p.n, 0), t = c.parts[0]?.t ?? 10, path = nm.join('/'), w = c.parts[0]?.w ?? 8;
    const load = (a: number, e: number): Data => { let k = 0; const text: string[] = [], chunks: Bytes[] = []; for (const p of c.parts) { const x = Math.max(a, k) - k, y = Math.min(e, k + p.n) - k; k += p.n; if (y <= x) continue; if (p.t === 0x20) { const r = new Reader(b, p.le, p.at), ends = Array.from({ length: p.n }, () => r.u32()), z = r.pos; for (let i = x; i < y; i++) text.push(new TextDecoder().decode(b.subarray(z + (i ? ends[i - 1] : 0), z + ends[i]))); continue; } if (p.step) { const o = new Uint8Array((y - x) * p.w); for (let i = x; i < y; i++) o.set(b.subarray(p.at + i * p.step, p.at + i * p.step + p.w), (i - x) * p.w); chunks.push(o); } else chunks.push(b.subarray(p.at + x * p.w, p.at + y * p.w)); }
      if (t === 0x20) return { k: 'text', a: text }; const size = chunks.reduce((a, x) => a + x.length, 0), o = new Uint8Array(bound(size)); let q = 0; for (const x of chunks) { o.set(x, q); q += x.length; } const le = c.parts[0]?.le ?? true; if (t === 0x44) { const r = new Reader(o, le), m = Math.floor(o.length / 16); return { k: 'text', a: Array.from({ length: m }, () => { const f = le ? r.u64() : 0, s = r.i64(); if (!le) r.skip(8); const d = clock(s + f / 2 ** 64); return Number.isNaN(+d) ? '' : d.toISOString().replace('T', ' ').replace('Z', ''); }) }; } if (t === 0x08000c || t === 0x10000d) return { k: 'num', cx: true, a: nums(o, t === 0x08000c ? 'f4' : 'f8', le) }; return { k: 'num', a: nums(o, T[t], le), bool: t === 0x21 }; };
    const dt = Number(c.attrs.wf_increment), off = Number(c.attrs.wf_start_offset ?? 0) || 0; if (dt > 0 && n > 1 && T[t]) waves.push({ path, name: nm[1], dt, start: typeof c.attrs.wf_start_time === 'string' ? Date.parse(c.attrs.wf_start_time.replace(' ', 'T') + 'Z') / 1000 : 0 });
    arrays.push({ path, shape: [n], type: t === 0x20 ? 'text' : t === 0x44 ? 'dates' : t > 255 ? 'complex numbers' : t === 0x21 ? 'true or false' : NAMES[T[t]], size: n * w, attrs: c.attrs, unit: units(c), axes: dt > 0 ? () => [{ name: 'Time', unit: 's', at: Float64Array.from({ length: n }, (_, i) => off + i * dt) }] : undefined, load });
  }
  if (daq && !arrays.some(a => a.shape[0])) throw new Error('Holds raw readings from the hardware, which only LabVIEW can scale.'); return { tree: { arrays, groups, attrs }, waves };
}
/** Channels that ran at a steady rate are shown running, one lane each. */
export async function lanes(t: Tree, waves: ReturnType<typeof tdms>['waves'], show: (t: Tree) => Promise<Opened>): Promise<Opened> {
  const o = await show(t), long = waves.filter(w => t.arrays.find(a => a.path === w.path)!.shape[0] > 30).slice(0, 24); if (long.length < 1) return o; const channels = [], start = long[0].start;
  for (const w of long) { const a = t.arrays.find(a => a.path === w.path)!, d = await a.load(0, a.shape[0]) as { a: Nums }; channels.push({ name: w.name, unit: a.unit, rate: 1 / w.dt, data: d.a instanceof Float32Array ? d.a : Float32Array.from(d.a as Float64Array, Number) }); }
  const s = Math.max(...channels.map(c => c.data.length / c.rate)); return { ...o, view: { kind: 'signal', channels, start: start > 0 ? start : undefined }, facts: { Channels: channels.length, Length: s >= 1 ? `${+s.toPrecision(4)} s` : `${+(s * 1000).toPrecision(4)} ms`, Rate: `${+channels[0].rate.toPrecision(6)} per second`, ...o.facts, Name: undefined, Shape: undefined, Values: undefined, Unit: undefined, About: undefined }, also: (o.also ?? []).filter(a => a.name !== 'Numbers') };
}
/** The text form of the same thing. */
export function lvm(s: string): { tree: Tree; waves: ReturnType<typeof tdms>['waves'] } {
  const l = s.split(/\r\n|\r|\n/), head: Attrs = {}, sep = /Separator\s+Comma/i.test(s.slice(0, 2000)) ? ',' : '\t', dec = /Decimal_Separator\s*,/.test(s.slice(0, 2000)), N = (x: string | undefined) => x === undefined || !x.trim() ? NaN : +(dec ? x.replace(',', '.') : x), arrays: Arr[] = [], waves: ReturnType<typeof tdms>['waves'] = []; let i = 0, h = 0, seg = 0, meta: Record<string, string[]> = {};
  for (; i < l.length; i++) { const c = l[i].split(sep); if (/^\*\*\*End_of_Header\*\*\*/i.test(c[0])) { h++; if (h === 1) { Object.assign(head, Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, v.length > 1 ? v : v[0] ?? '']))); meta = {}; continue; }
    const names = (l[++i] ?? '').split(sep), n = Math.max(1, +(meta.Channels?.[0] ?? head.Channels ?? names.length - 1) || 1), multi = /multi/i.test(String(head.X_Columns)), no = /^no/i.test(String(head.X_Columns)), rows: string[][] = []; while (i + 1 < l.length && l[i + 1].trim() && !/^\*\*\*|^Channels/.test(l[i + 1])) rows.push(l[++i].split(sep)); seg++;
    for (let k = 0; k < n; k++) { const col = multi ? k * 2 + 1 : k + 1, name = (names[col] || `Channel ${k + 1}`).replace(/\//g, '\u2215'), y = Float64Array.from(rows, r => N(r[col])), dt = N(meta.Delta_X?.[k]), x0 = N(meta.X0?.[k]) || 0, x = no || !Number.isFinite(N(rows[0]?.[multi ? k * 2 : 0])) ? Float64Array.from(y, (_, j) => x0 + j * (dt || 1)) : Float64Array.from(rows, r => N(r[multi ? k * 2 : 0])), path = seg > 1 || l.slice(i).some(q => /End_of_Header/.test(q)) ? `Part ${seg}/${name}` : name, xu = meta.X_Dimension?.[k] ?? 'Time', unit = meta.Y_Unit_Label?.[k]?.trim(); let e = y.length; while (e && Number.isNaN(y[e - 1])) e--; if (!e) continue;
      if (dt > 0 && /time/i.test(xu)) waves.push({ path, name, dt, start: 0 }); arrays.push({ path, shape: [e], type: 'float64', size: e * 8, unit, axes: () => [{ name: xu, unit: meta.X_Unit_Label?.[k]?.trim() || (/time/i.test(xu) ? 's' : undefined), at: x.subarray(0, e) }], load: (a, b) => ({ k: 'num', a: y.slice(a, Math.min(b, e)) }) }); }
    meta = {}; continue; } if (c[0].trim()) meta[c[0].trim()] = c.slice(1).filter((x, j, q) => x !== '' || j < q.length - 1); }
  if (!arrays.length) throw new Error('Nothing inside.'); return { tree: { arrays, attrs: head }, waves };
}
