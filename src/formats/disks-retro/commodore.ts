import type { Bytes, Opened, View } from '../../core/types.ts';
import { commodore, petName, petscii } from './basic.ts';
import { mos } from './cpu.ts';
import { clean, date, fail, join, latin, says, shades, show, sound, surface, text, u16, u32, w16, w32, type Disk, type F } from './lib.ts';

/** Pictures often said what they were in their names; everything else gets the letters the drive listed it with. */
const named = (n: string, k: string) => clean(n) + (new RegExp(`\\.(${k}|koa|kla|ocp|art|aas|dd|ddl|drz|drl|fli|afl|cdu|pic|sid|mus)$`, 'i').test(n) ? '' : `.${k}`);
const EXT = ['del', 'seq', 'prg', 'usr', 'rel', 'cbm', 'dir'];
interface Shape { tracks: number; per: (t: number) => number; dir: [number, number]; head: [number, number]; name: number; id: number; bam: () => number; machine: string }
const p41 = (t: number) => t < 18 ? 21 : t < 25 ? 19 : t < 31 ? 18 : 17, p80 = (t: number) => t < 40 ? 29 : t < 54 ? 27 : t < 65 ? 25 : 23;
/** Which drive wrote it, told by the length: nothing in the file says so. Extra bytes are one error code per sector. */
function shape(b: Bytes): Shape {
  const n = b.length, at = (...x: number[]) => x.some(s => n === s * 256 || n === s * 257);
  if (at(683, 768, 802)) return { tracks: n < 190000 ? 35 : n < 200000 ? 40 : 42, per: p41, dir: [18, 1], head: [18, 0], name: 0x90, id: 0xa2, bam: () => 0, machine: '1541' };
  if (at(1366)) return { tracks: 70, per: t => p41(t > 35 ? t - 35 : t), dir: [18, 1], head: [18, 0], name: 0x90, id: 0xa2, bam: () => 0, machine: '1571' };
  if (at(3200, 3240)) return { tracks: n > 825000 ? 81 : 80, per: () => 40, dir: [40, 3], head: [40, 0], name: 4, id: 0x16, bam: () => 0, machine: '1581' };
  if (at(2083)) return { tracks: 77, per: p80, dir: [39, 1], head: [39, 0], name: 6, id: 0x18, bam: () => 0, machine: '8050' };
  if (at(4166)) return { tracks: 154, per: t => p80(t > 77 ? t - 77 : t), dir: [39, 1], head: [39, 0], name: 6, id: 0x18, bam: () => 0, machine: '8250' };
  return fail();
}
export function cbmDisk(b: Bytes): Disk & { machine: string } {
  const g = shape(b), start: number[] = [0, 0]; for (let t = 1; t <= g.tracks; t++) start[t + 1] = start[t] + g.per(t); const total = start[g.tracks + 1];
  const sec = (t: number, s: number) => t < 1 || t > g.tracks || s >= g.per(t) ? undefined : b.subarray((start[t] + s) * 256, (start[t] + s + 1) * 256);
  const chain = (t: number, s: number, max = total) => { const out: Bytes[] = []; for (let i = 0; t && i < max; i++) { const x = sec(t, s); if (!x || x.length < 256) break; if (!x[0]) { out.push(x.subarray(2, Math.max(2, x[1] + 1))); break; } out.push(x.subarray(2)); t = x[0]; s = x[1]; } return join(out); };
  const head = sec(...g.head)!, files: F[] = [], lines: string[] = [], quote = (n: string, w: number) => `"${n}"`.padEnd(w); let used = 0, odd = 0, seen = 0;
  const title = petName(head, g.name, 16), id = petName(head, g.id, 5), art = (d: Bytes, a: number, n: number) => { let e = a + n; while (e > a && d[e - 1] === 0xa0) e--; const x = d.subarray(a, e), mixed = petName(d, a, n) !== [...x].map(c => petscii(c)).join(''); return mixed ? petName(d, a, n) : [...x].map(c => petscii(c)).join('').replace(/\{[^}]*\}/g, ''); };
  lines.push(`0    ${quote(art(head, g.name, 16), 18)} ${id}`);
  let [t, s] = g.dir; for (let i = 0; t && i < 400; i++) { const d = sec(t, s); if (!d || d.length < 256) break; for (let e = 0; e < 256; e += 32) {
    const type = d[e + 2] & 15; if (!d[e + 2] && !d[e + 3]) continue; const blocks = u16(d, e + 30), name = petName(d, e + 5, 16), k = EXT[type]; if (!k) { odd++; continue; } seen++; used += blocks; lines.push(`${String(blocks).padEnd(4)} ${quote(art(d, e + 5, 16), 18)}${d[e + 2] & 128 ? ' ' : '*'}${k.toUpperCase()}${d[e + 2] & 64 ? '<' : ''}`);
    if (!d[e + 2] || (type === 0 && !blocks)) continue; const ft = d[e + 3], fs = d[e + 4], geos = d[e + 24], when = geos ? date(1900 + d[e + 25], d[e + 26], d[e + 27], d[e + 28], d[e + 29]) : undefined; let got: Bytes | undefined;
    if (!sec(ft, fs)) { odd++; continue; }
    const read = () => got ??= k === 'cbm' ? b.subarray((start[ft] + fs) * 256, (start[ft] + fs + blocks) * 256) : d[e + 23] === 1 && geos ? records(chain(ft, fs)) : chain(ft, fs);
    files.push({ path: named(name, geos ? 'cvt' : k), get size() { return read().length; }, read, date: when } as F); }
    [t, s] = [d[0], d[1]]; }
  /** GEOS keeps some files as a list of up to 127 pieces. */
  function records(x: Bytes) { const o: Bytes[] = []; for (let i = 0; i + 1 < x.length && (x[i] || x[i + 1]); i += 2) if (x[i]) o.push(chain(x[i], x[i + 1])); return join(o); }
  if (odd > 8 && odd > seen || (!seen && !(head[0] === g.dir[0] || head[2] === 0x41 || head[2] === 0x44 || head[2] === 0x43))) fail('This disk has no list of files');
  const room = g.machine === '1541' ? 664 : g.machine === '1571' ? 1328 : g.machine === '1581' ? 3160 : g.machine === '8050' ? 2052 : 4133, free = Math.max(0, room - used); lines.push(`${free} BLOCKS FREE.`);
  return { files, label: title, free: free * 254, machine: g.machine, also: [{ name: 'Directory', view: { kind: 'text', text: lines.join('\n') } }] };
}
const disc = (b: Bytes): View => { let g: Shape; try { g = shape(b); } catch { g = { tracks: 35, per: p41 } as Shape; } const out: Uint8Array[] = []; let p = 0; for (let t = 1; t <= g.tracks; t++) { const n = g.per(t) * 256; out.push(shades(b.subarray(p, p + n))); p += n; } const half = g.machine === '1571' ? 35 : g.machine === '8250' ? 77 : 0; return surface(half ? [out.slice(0, half), out.slice(half)] : [out]); };
/** Files when there are files; otherwise what is on the surface. */
function either(b: Bytes, face: View, facts: Opened['facts']): Opened { try { const d = cbmDisk(b); return show(d, { ...facts, Drive: `Commodore ${d.machine}` }, [{ name: 'Surface', view: face }]); } catch { return { view: face, facts: { ...facts, Files: 'None listed' } }; } }

const GCR = new Int8Array(32).fill(-1); [10, 11, 18, 19, 14, 15, 22, 23, 9, 25, 26, 27, 13, 29, 30, 21].forEach((c, i) => GCR[c] = i);
/** Sectors from the bits a 1541 head reads: ten ones, then a header or a block of data. */
export function gcrTrack(bits: (i: number) => number, n: number, into: Uint8Array, start: number[], per: (t: number) => number): number {
  let ones = 0, found = 0, want = -1, trk = 0; const byte = (p: number) => { let v = 0; for (let i = 0; i < 10; i++) v = v << 1 | bits((p + i) % n); const a = GCR[v >> 5], c = GCR[v & 31]; return a < 0 || c < 0 ? -1 : a << 4 | c; };
  for (let i = 0; i < n * 2 + 4000 && i < n * 2.2; i++) { if (bits(i % n)) { ones++; continue; } if (ones >= 10) { const p = i - 0, mark = byte(p - 0 >= 0 ? p : p + n); const q = mark === 8 || mark === 7 ? p : p - 1; const m = byte((q + n) % n);
      if (m === 8) { const chk = byte(q + 10), s = byte(q + 20), t = byte(q + 30), i2 = byte(q + 40), i1 = byte(q + 50); if ((s ^ t ^ i2 ^ i1) === chk && t > 0 && t < 71 && s < per(t)) { want = s; trk = t; } else want = -1; }
      else if (m === 7 && want >= 0) { const at = (start[trk] + want) * 256; if (at + 256 <= into.length) { let sum = 0; for (let k = 0; k < 256; k++) { const v = byte(q + 10 + k * 10); into[at + k] = v < 0 ? 0 : v; sum ^= v; } if (sum === byte(q + 2570)) found++; } want = -1; } } ones = 0; }
  return found;
}
export const starts = (tracks: number, per: (t: number) => number) => { const s = [0, 0]; for (let t = 1; t <= tracks; t++) s[t + 1] = s[t] + per(t); return s; };
function g64(b: Bytes): Opened {
  const two = says(b, 'GCR-1571'), tracks: (Bytes | undefined)[] = []; if (!two && !says(b, 'GCR-1541')) fail(); const n = Math.min(168, b[9]); for (let i = 0; i < n; i++) { const o = u32(b, 12 + i * 4); if (o && o + 2 < b.length) { const l = u16(b, o); tracks[i] = b.subarray(o + 2, Math.min(b.length, o + 2 + l)); } }
  return fromGcr(tracks, two);
}
function fromGcr(tracks: (Bytes | undefined)[], two: boolean): Opened {
  const per = (t: number) => p41(t > 35 && two ? t - 35 : t), start = starts(two ? 70 : 42, per), out = new Uint8Array(two ? 349696 : 174848); let found = 0; for (const x of tracks) if (x && x.length > 500) found += gcrTrack(i => x[i >> 3] >> (7 - (i & 7)) & 1, x.length * 8, out, start, per);
  const whole = tracks.filter((_, i) => i % 2 === 0), sides = two ? [whole.slice(0, 42), whole.slice(42)] : [whole], face = surface(sides.map(s => Array.from({ length: 40 }, (_, i) => s[i] ? flux(s[i]!) : undefined))); if (!found && !tracks.some(Boolean)) fail();
  const o = found > 17 ? either(out, face, {}) : { view: face, facts: {} }; const lost = (two ? 1366 : 683) - found; return { ...o, facts: { ...o.facts, ...(lost > 0 ? { Unreadable: `${Math.min(lost, two ? 1366 : 683)} blocks` } : {}) } };
}
/** How often the magnetism turns, around one track. */
export const flux = (b: Bytes, n = 1800) => { const o = new Uint8Array(n); for (let i = 0; i < n; i++) { const a = i * b.length / n | 0, e = Math.max(a + 1, (i + 1) * b.length / n | 0); let c = 0; for (let j = a; j < e; j++) { let v = b[j]; while (v) { c++; v &= v - 1; } } const d = c / (e - a) / 8; o[i] = Math.max(10, Math.min(255, 30 + 340 * (d - .1))); } return o; };
function nib(b: Bytes): Opened { if (!says(b, 'MNIB-1541-RAW')) fail(); const t: Bytes[] = []; for (let i = 0; i < 120 && b[16 + i * 2]; i++) { const x = b.subarray(256 + i * 8192, 256 + (i + 1) * 8192), k = b[16 + i * 2] - 2; if (x.length === 8192 && k >= 0 && k < 84) t[k] = x; } return fromGcr(Array.from({ length: 84 }, (_, i) => t[i]), false); }

export function program(b: Bytes, facts: Opened['facts'] = {}): Opened {
  const l = commodore(b), org = u16(b, 0), code = (from: number): View => ({ kind: 'text', text: mos(b.subarray(2), org, from, 20000) }), f = { ...facts, 'Loads at': `$${org.toString(16).toUpperCase().padStart(4, '0')}` };
  if (l) return { view: { kind: 'text', text: l.list }, facts: { ...facts, ...(l.what ? { Computer: l.what } : {}) }, ...(b.length - l.end > 24 ? { also: [{ name: 'Machine code', view: code(l.end - 2) }] } : {}) };
  if (b.length < 4 || b.length > 65538) fail('This is not a Commodore program'); const x = b.subarray(2), t = plain(x); if (t) return { view: { kind: 'text', text: t }, facts: f }; return { view: code(0), facts: f };
}
/** Letters rather than code: mostly printable, broken into lines. */
function plain(b: Bytes): string | undefined { let ok = 0, cr = 0; for (const c of b) { if (c === 13) cr++; if (c === 13 || (c >= 32 && c < 0x5e) || (c > 0xc0 && c < 0xdb) || c === 0xa0) ok++; } if (b.length < 8 || ok / b.length < .93 || !cr) return; const mixed = b.some(c => c > 0xc0 && c < 0xdb), lowers = b.some(c => c > 0x60 && c < 0x7b); return lowers ? latin(b).replace(/\r\n?/g, '\n') : [...b].map(c => c === 13 ? '\n' : petscii(c, mixed)).join(''); }

function t64(b: Bytes): Opened {
  if (!says(b, 'C64') || b.length < 96) fail(); const n = Math.min(u16(b, 34) || 1, 1000, (b.length - 64) / 32 | 0), e: { a: number; at: number; s: number; n: number; name: string }[] = [];
  for (let i = 0; i < n; i++) { const p = 64 + i * 32; if (!b[p]) continue; const at = u32(b, p + 8); if (at < 64 || at >= b.length) continue; e.push({ a: p, at, s: u16(b, p + 2), n: u16(b, p + 4) - u16(b, p + 2), name: latin(b, p + 16, 16) }); }
  if (!e.length) fail('This tape is empty'); const ends = [...e.map(x => x.at), b.length].sort((x, y) => x - y);
  const files = e.map(x => { const room = ends.find(v => v > x.at)! - x.at, size = x.n > 0 && x.n <= room ? x.n : room; return { path: `${clean(ascii(x.name))}.prg`, size: size + 2, read: () => join([new Uint8Array([x.s & 255, x.s >> 8]), b.subarray(x.at, x.at + size)]) }; });
  return show({ files, label: ascii(latin(b, 40, 24)) });
}
const ascii = (s: string) => petName(new Uint8Array([...s].map(c => c.charCodeAt(0))), 0, s.length);
function p00(b: Bytes): Opened { if (!says(b, 'C64File')) fail(); const name = petName(b, 8, 16), x = b.subarray(26); const o = program(x); return { ...o, facts: { Name: name, ...o.facts } }; }

/** Tapes as the computer hears them: short, medium and long waves in pairs. */
function tap(b: Bytes): Opened {
  if (!says(b, 'C64-TAPE-RAW') && !says(b, 'C16-TAPE-RAW')) fail(); const v = b[12], wide = b[12] > 1 ? 2 : 1, clock = b[13] === 1 || b[13] === 2 ? 1108405 : 985248, end = Math.min(b.length, 20 + (u32(b, 16) || b.length)), p: number[] = [];
  for (let i = 20; i < end; i++) { if (b[i]) p.push(b[i] * 8); else if (v) { p.push(b[i + 1] | b[i + 2] << 8 | b[i + 3] << 16); i += 3; } else p.push(20000); }
  if (wide === 2) { const q: number[] = []; for (let i = 0; i + 1 < p.length; i += 2) q.push(p[i] + p[i + 1]); p.length = 0; for (const x of q) p.push(x); }
  const files: F[] = []; if (says(b, 'C64')) { const kind = (x: number) => x > 240 && x < 432 ? 0 : x >= 432 && x < 592 ? 1 : x >= 592 && x < 800 ? 2 : 3, blocks: Uint8Array[] = []; let cur: number[] = [];
    const flush = () => { if (cur.length > 10 && (cur[0] & 0x7f) === 9 && cur[8] % 128 === 1) blocks.push(new Uint8Array(cur)); cur = []; };
    for (let i = 0; i + 20 <= p.length;) { if (kind(p[i]) === 2 && kind(p[i + 1]) === 1) { let x = 0, ok = true, par = 1; for (let k = 0; k < 9; k++) { const m = kind(p[i + 2 + k * 2]), n = kind(p[i + 3 + k * 2]), bit = m === 0 && n === 1 ? 0 : m === 1 && n === 0 ? 1 : -1; if (bit < 0) { ok = false; break; } if (k < 8) { x |= bit << k; par ^= bit; } else if (par !== bit) ok = false; } if (ok) { cur.push(x); i += 20; continue; } i += 2; } else { if (kind(p[i]) === 2 && kind(p[i + 1]) === 0) { flush(); i += 2; continue; } if (cur.length && kind(p[i]) === 0 && kind(p[i + 1]) === 0 && kind(p[i + 2]) === 0) flush(); i++; } } flush();
    let head: Uint8Array | undefined; for (const x of blocks) { if (x[0] !== 0x89) continue; const d = x.subarray(9, x.length - 1); if (d.length === 192 && (d[0] === 1 || d[0] === 3 || d[0] === 4)) { head = d; if (d[0] === 4) continue; } else if (head && head[0] !== 4) { const h = head; files.push({ path: `${clean(petName(h, 5, 16))}.prg`, size: d.length + 2, read: () => join([h.subarray(1, 3), d]) }); head = undefined; } } }
  const s = sound(function* () { for (const x of p) { yield x / clock / 2; yield x / clock / 2; } }()), secs = p.reduce((a, x) => a + x, 0) / clock, facts = { Length: `${secs / 60 | 0} min ${Math.round(secs % 60)} s` };
  if (!s) fail('This tape is empty'); if (!files.length) return { view: s!, facts }; return show({ files }, facts, [{ name: 'Sound', view: s! }]);
}
const CARTS: Record<number, string> = { 0: 'Plain cartridge', 1: 'Action Replay', 3: 'Final Cartridge III', 4: "Simons' BASIC", 5: 'Ocean', 7: 'Fun Play', 8: 'Super Games', 10: 'Epyx FastLoad', 15: 'C64 Game System', 19: 'Magic Desk', 32: 'EasyFlash', 60: 'GMod2' };
function crt(b: Bytes): Opened {
  if (!/^(C64|C128|VIC20|CBM2|PLUS4) CARTRIDGE/.test(latin(b, 0, 16))) fail(); let p = Math.max(0x20, w32(b, 16)); const files: F[] = [], parts: string[] = []; const name = latin(b, 32, 32).replace(/\0.*$/s, '').trim();
  while (p + 16 <= b.length && says(b, 'CHIP', p)) { const n = w32(b, p + 4), bank = w16(b, p + 10), org = w16(b, p + 12), size = Math.min(w16(b, p + 14), b.length - p - 16), d = b.subarray(p + 16, p + 16 + size); files.push({ path: `Bank ${String(bank).padStart(2, '0')} at ${org.toString(16).toUpperCase()}.bin`, size, read: () => d }); if (parts.length < 4) parts.push(mos(d, org, 0, 9000)); if (n < 16) break; p += n; }
  if (!files.length) fail('This cartridge is empty'); const facts = { Name: name || undefined, Cartridge: CARTS[w16(b, 22)], Size: `${files.reduce((a, f) => a + f.size, 0) / 1024} KB` }, code: View = { kind: 'text', text: parts.join('\n\n') };
  return files.length === 1 ? { view: code, facts } : show({ files }, facts, [{ name: 'Machine code', view: code }]);
}
function lynx(b: Bytes): Opened {
  const head = latin(b, 0, 400), m = /\r? *(\d+) +\*?LYNX[^\r]*\r *(\d+) *\r/.exec(head); if (!m) return fail(); let p = m.index + m[0].length, at = +m[1] * 254; const files: F[] = [], line = () => { const s = p; while (p < b.length && b[p] !== 13) p++; return b.subarray(s, p++); }, num = () => parseInt(latin(line()).trim(), 10) || 0;
  for (let i = 0; i < +m[2] && i < 500; i++) { const n = line(), blocks = num(), t = latin(line()).trim()[0], rec = t === 'R' ? num() : 0; let last = 0; const save = p, l = latin(line()).trim(); if (/^\d+$/.test(l)) last = +l; else p = save; const size = Math.max(0, (blocks - 1) * 254 + (last ? last - 1 : 254)), a = at; at += blocks * 254; if (a > b.length || !blocks) continue; files.push({ path: named(petName(n, 0, n.length), ({ P: 'prg', S: 'seq', U: 'usr', R: 'rel' } as Record<string, string>)[t] ?? 'prg'), size: Math.min(size, b.length - a), read: () => b.subarray(a, a + size) }); }
  if (!files.length) fail(); return show({ files });
}
export function seq(b: Bytes): Opened { const t = plain(b); if (!t) return fail('This is not a Commodore text'); return { view: { kind: 'text', text: t, wrap: true } }; }

export function openCommodore(id: string, b: Bytes): Opened {
  switch (id) { case 'd64': case 'd71': case 'd81': case 'd80': case 'd82': { const g = shape(b); return either(b, disc(b), { Drive: `Commodore ${g.machine}` }); } case 'g64': return g64(b); case 'c64-nib': return nib(b); case 't64': return t64(b); case 'p00': return p00(b); case 'c64-tap': return tap(b); case 'crt': return crt(b); case 'lynx-c64': return lynx(b); case 'c64-seq': return seq(b); default: return program(b); }
}
