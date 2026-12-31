// FL Studio: one long row of numbered events. The number's top two bits say how long the event is.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { drumOf } from './daw.ts';
import { arrange, bpm, draw, looped, type Clip, type Note, type Song, type Track } from './song.ts';

interface Pattern { name?: string; color?: string; notes: { ch: number; n: Note }[]; len: number }
interface Channel { name?: string; color?: string; kind: number; path?: string }
interface Plan { name?: string; items?: Bytes; marks: { t: number; name: string }[]; lanes: { name?: string; color?: string; on: boolean }[] }
const paint = (v: number) => { const c = '#' + [v & 255, v >> 8 & 255, v >> 16 & 255].map(x => x.toString(16).padStart(2, '0')).join(''); return /^#(485156|5c656a)$/.test(c) ? undefined : c; };

export function flp(b: Bytes, preset: boolean): Opened {
  const r = new Reader(b); if (r.str(4) !== 'FLhd') throw new Error('This is not an FL Studio file.'); r.skip(4); const format = r.u16(); r.u16(); const ppq = r.u16() || 96; if (r.str(4) !== 'FLdt') throw new Error('This is not an FL Studio file.'); const end = Math.min(b.length, r.u32() + r.pos);
  let wide = false, version = '', tempo = 0, num = 4, den = 4, title = '', author = '', pat = 0, ch: Channel | null = null, plan: Plan | null = null, mark = 0; const pats = new Map<number, Pattern>(), chans: Channel[] = [], plans: Plan[] = [], first: Plan = { marks: [], lanes: [] }, P = (i: number) => { let p = pats.get(i); if (!p) pats.set(i, p = { notes: [], len: 0 }); return p; }, plugs: string[] = [];
  const text = (u: Bytes) => (wide ? new TextDecoder('utf-16le') : new TextDecoder('windows-1252')).decode(u).replace(/\0[\s\S]*$/, '').trim();
  while (r.pos < end) {
    const id = r.u8(); if (id < 192) { const v = id < 64 ? r.u8() : id < 128 ? r.u16() : r.u32();
      if (id === 64) { if (!plan) chans[v] = ch = { kind: 0 }; } else if (id === 21 && ch) ch.kind = v; else if (id === 128 && ch) ch.color = paint(v); else if (id === 65) pat = v; else if (id === 150) P(pat).color = paint(v); else if (id === 156) tempo = v / 1000; else if (id === 66) tempo ||= v; else if (id === 17) num = v || 4; else if (id === 18) den = v || 4; else if (id === 99) { plans.push(plan = { marks: [], lanes: [] }); ch = null; } else if (id === 148) mark = v; continue; }
    const n = r.varint(), d = r.bytes(Math.min(n, end - r.pos));
    if (id === 199) { version = new TextDecoder().decode(d).replace(/\0.*$/s, ''); wide = parseFloat(version) >= 11.5; } else if (id === 194) title = text(d); else if (id === 207) author = text(d); else if (id === 193) P(pat).name = text(d); else if ((id === 203 || id === 192) && ch) { if (id === 203 || !ch.name) ch.name = text(d); } else if (id === 201) { const s = text(d); if (s) plugs.push(s); } else if (id === 196 && ch) ch.path = text(d); else if (id === 241 && plan) plan.name = text(d);
    else if (id === 224) { const p = P(pat); for (let i = 0; i + 24 <= d.length && p.notes.length < 200000; i += 24) { const q = new Reader(d, true, i), t = q.u32() / ppq, _ = q.u16(), c = q.u16(), l = q.u32() / ppq, key = q.u16(); p.notes.push({ ch: c, n: { t, d: l || .2, n: key & 127, v: d[i + 21] / 127 } }); p.len = Math.max(p.len, t + (l || .2)); } }
    else if (id === 233) { const p = plan ?? first; p.items = d; ch = null; } else if (id === 205) { const p = plan ?? (first.items ? first : null); if (p && mark >>> 24 === 0) p.marks.push({ t: mark / ppq, name: text(d) }); }
    else if (id === 238 && plan && d.length >= 13) plan.lanes.push({ color: paint(d[4] | d[5] << 8 | d[6] << 16), on: d[12] !== 0 }); else if (id === 239 && plan?.lanes.length) plan.lanes[plan.lanes.length - 1].name = text(d);
  }
  if (!plans.length) plans.push(first); const bar = num * 4 / den, major = parseFloat(version), facts = { Title: title || undefined, Author: author || undefined, Tempo: bpm(tempo), 'Made with': version ? `FL Studio ${version.split('.').slice(0, 2).join('.')}` : undefined }, isDrum = (c: number) => drumOf(`${chans[c]?.name ?? ''} ${chans[c]?.path?.split(/[\\/]/).pop() ?? ''}`);
  const loud = (p: Pattern): Note[] => { const d = p.notes.length > 0 && p.notes.every(x => isDrum(x.ch) !== undefined); return p.notes.map(x => d ? { ...x.n, n: isDrum(x.ch)! } : x.n); };
  const song = (p: Plan): Song => {
    const size = major >= 21 && (p.items?.length ?? 0) % 60 === 0 ? 60 : 32, lanes = new Map<number, Track>(), max = major && major < 12.9 ? 198 : 499, d = p.items ?? new Uint8Array();
    for (let i = 0; i + size <= d.length && i < size * 50000; i += size) {
      const q = new Reader(d, true, i), t = q.u32() / ppq, base = q.u16(), at = q.u16(), len = q.u32() / ppq, lane = max - q.u16(), flags = q.seek(i + 18).u16(), from = q.seek(i + 24).i32(), pt = at > base; if (lane < 0 || lane > 500 || !(len > 0)) continue;
      let tr = lanes.get(lane); if (!tr) lanes.set(lane, tr = { name: p.lanes[lane]?.name || `Track ${lane + 1}`, color: p.lanes[lane]?.color, off: p.lanes[lane]?.on === false, clips: [] }); const m = pt ? pats.get(at - base) : undefined, c = pt ? undefined : chans[at], k: Clip = { t, d: len, off: !!(flags & 0x2000), name: pt ? m?.name || `Pattern ${at - base}` : c?.name || 'Clip', color: m?.color ?? c?.color };
      if (m?.notes.length) { k.notes = looped(loud(m), len, from > 0 ? from / ppq : 0, [0, Math.max(bar, Math.ceil(m.len / bar - 1e-6) * bar)]); tr.drum = m.notes.every(x => isDrum(x.ch) !== undefined); } tr.clips.push(k);
    }
    return { tracks: [...lanes].sort((a, z) => a[0] - z[0]).map(l => l[1]), unit: 'beats', bar, tempo: tempo || 120, marks: p.marks.filter(m => m.name.trim()) };
  };
  const songs = plans.map(p => ({ name: p.name || 'Arrangement', s: song(p) })).filter(x => x.s.tracks.length);
  // Nothing placed yet: the patterns are the work, one row for each instrument, in the order they were made.
  if (!songs.length) { const rows = new Map<number, Track>(); let at = 0; for (const [i, p] of [...pats].sort((a, z) => a[0] - z[0])) { if (!p.notes.length) continue; const len = Math.max(bar, Math.ceil(p.len / bar - 1e-6) * bar), by = new Map<number, Note[]>(); for (const x of p.notes) by.set(x.ch, (by.get(x.ch) ?? []).concat(x.n)); for (const [c, ns] of by) { let t = rows.get(c); if (!t) rows.set(c, t = { name: chans[c]?.name || `Channel ${c + 1}`, color: chans[c]?.color, clips: [], drum: isDrum(c) !== undefined }); t.clips.push({ t: at, d: len, name: p.name || `Pattern ${i}`, color: p.color, notes: t.drum ? ns.map(n => ({ ...n, n: isDrum(c)! })) : ns }); } at += len; } if (rows.size) return arrange({ tracks: [...rows].sort((a, z) => a[0] - z[0]).map(x => x[1]), unit: 'beats', bar, tempo: tempo || 120 }, { ...facts, Channels: chans.length }); }
  if (songs.length) { const o = arrange(songs[0].s, facts, songs.slice(1, 3).map(x => ({ name: x.name, view: { kind: 'boards' as const, boards: [{ x: 0, y: 0, ...draw(x.s) }], background: '#fff' } }))); return o; }
  const list = chans.filter(Boolean); if (!list.length && !plugs.length) throw new Error(preset ? 'Nothing in this preset can be shown.' : 'This project is empty.');
  const KIND = ['Sampler', '', 'Plugin', 'Layer', 'Audio clip', 'Automation'];
  if (preset && list.length === 1) { const c = list[0], lines: [string, string][] = [['Kind', KIND[c.kind] || 'Instrument']]; if (plugs[0] && plugs[0] !== c.name) lines.push(['Instrument', plugs[0]]); if (c.path) lines.push(['Sound', c.path.split(/[\\/]/).pop()!]); return { view: { kind: 'cards', cards: [{ title: c.name || plugs[0] || 'Preset', lines }] }, facts }; }
  return { view: { kind: 'table', sheets: [{ name: format === 0 ? 'Channels' : 'Preset', header: true, rows: [['Name', 'Kind', 'Sound'], ...(list.length ? list.map((c, i) => [c.name || plugs[i] || `Channel ${i + 1}`, KIND[c.kind] || 'Instrument', c.path?.split(/[\\/]/).pop() ?? '']) : plugs.map(p => [p, 'Plugin', '']))] }] }, facts };
}
