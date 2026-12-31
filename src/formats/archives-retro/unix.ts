import type { Bytes, Opened } from '../../core/types.ts';
import { bad, crc32, files, gather, Out, slice, starts, sure, unixDate, until0 } from './kit.ts';
import type { Item } from './kit.ts';

const utf = (b: Bytes) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } };
const latin = (b: Bytes) => new TextDecoder('latin1').decode(b);

export function cpio(b: Bytes): Opened {
  const links = new Map<string, Item[]>(), text = starts(b, '0707'), le = b[0] === 0xc7 && b[1] === 0x71; if (!text && !le && !(b[0] === 0x71 && b[1] === 0xc7)) bad();
  return files(gather(add => {
    for (let at = 0; at + 26 < b.length;) {
      let mode: number, time: number, nl: number, size: number, head: number, pad = 1, key = '', count = 1, sum = -1;
      if (starts(b, '07070', at)) {
        const wide = b[at + 5] !== 55, h = latin(slice(b, at, wide ? 110 : 76)); if (!(wide ? /^07070[12][0-9a-f]{104}$/i : /^[0-7]{76}$/).test(h)) bad();
        if (wide) { const v = (i: number) => parseInt(h.slice(6 + i * 8, 14 + i * 8), 16); mode = v(1); count = v(4); time = v(5); size = v(6); nl = v(11); head = 110; pad = 4; key = [v(0), v(7), v(8)].join(); if (h[5] === '2') sum = v(12); }
        else { const v = (i: number, n: number) => parseInt(h.slice(i, i + n), 8); mode = v(18, 6); time = v(48, 11); nl = v(59, 6); size = v(65, 11); head = 76; }
      } else { const h = slice(b, at, 26), v = (i: number) => le ? h[i] | h[i + 1] << 8 : h[i] << 8 | h[i + 1]; if (v(0) !== 0x71c7) bad(); mode = v(6); time = v(16) * 65536 + v(18); nl = v(20); size = v(22) * 65536 + v(24); head = 26; pad = 2; }
      if (!nl || nl > 65536) bad(); const up = (n: number) => Math.ceil(n / pad) * pad, name = utf(until0(slice(b, at + head, nl))), from = at + (pad === 4 ? up(head + nl) : head + up(nl)); if (name === 'TRAILER!!!') break; at = from + up(size);
      const kind = mode & 0o170000, date = unixDate(time); if (name === '.') continue; if (kind === 0o040000) { add({ path: name, dir: true, date }); continue; } if (kind && kind !== 0o100000 && kind !== 0o120000) continue;
      const it: Item = { path: name, size, date, get: () => { const d = slice(b, from, size); if (sum >= 0 && size) { let s = 0; for (const c of d) s = s + c >>> 0; return sure(d, s === sum); } return d; } }; add(it);
      if (count > 1 && kind === 0o100000 && pad === 4) { const l = links.get(key) ?? []; links.set(key, l); l.push(it); if (size) for (const o of l) if (!o.size) { o.size = size; o.get = it.get; } }
    }
  }));
}

export function ar(b: Bytes): Opened {
  const thin = starts(b, '!<thin>\n'); if (!thin && !starts(b, '!<arch>\n')) bad(); let long: Bytes = b.subarray(0, 0);
  const items = gather(add => { for (let at = 8; at + 60 <= b.length;) {
    if (b[at] === 10) at++; const h = latin(slice(b, at, 60)); if (h.slice(58) !== '`\n') bad(); const size = +h.slice(48, 58).trim(), date = unixDate(+h.slice(16, 28).trim() || 0); if (!Number.isInteger(size)) bad(); let name = h.slice(0, 16).trimEnd(), from = at + 60, n = size; const index = /^\/(SYM64\/)?$|^__\.SYMDEF/.test(name);
    at = from + (thin && !index && name !== '//' ? 0 : size + (size & 1)); if (name === '//') { long = slice(b, from, size); continue; } if (index) continue;
    const bsd = /^#1\/(\d+)$/.exec(name), far = /^\/(\d+)$/.exec(name); if (bsd) { const k = +bsd[1]; if (k > size) bad(); name = utf(until0(slice(b, from, k))); from += k; n -= k; if (/^__\.SYMDEF/.test(name)) continue; } else if (far) { const o = +far[1]; let e = o; while (e < long.length && long[e] !== 10 && long[e] !== 0) e++; name = utf(long.subarray(o, e)); }
    if (from + (thin ? 0 : n) > b.length) bad(); add({ path: name.replace(/\/$/, ''), size: n, date, get: thin ? undefined : () => slice(b, from, n) });
  } });
  return files(items, thin ? { Contents: 'Names only. The files are kept beside it.' } : {});
}

// Files written as text, for mail and newsgroups

const lines = (b: Bytes) => { const out: [number, number][] = []; for (let i = 0; i < b.length;) { let e = b.indexOf(10, i); if (e < 0) e = b.length; out.push([i, e > i && b[e - 1] === 13 ? e - 1 : e]); i = e + 1; if (out.length > 4e6) bad(); } return out; };
const XX = '+-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const code = (s: string) => { const t = new Int16Array(256).fill(-1); [...s].forEach((c, i) => { t[c.charCodeAt(0)] = i; }); return t; };
const UUT = Int16Array.from({ length: 256 }, (_, c) => c >= 32 && c <= 96 ? c - 32 & 63 : -1), XXT = code(XX), BT = code(B64);
/** Every file in a text of uuencode or xxencode blocks. */
function blocks(b: Bytes, xx: boolean): Item[] {
  const ls = lines(b), out: Item[] = [];
  for (let i = 0; i < ls.length; i++) {
    const m = b[ls[i][0]] === 98 && ls[i][1] - ls[i][0] < 1000 ? /^begin(-base64)? [0-7]{3,4} (.+)$/.exec(utf(b.subarray(ls[i][0], ls[i][1]))) : null; if (!m) continue;
    const from = i + 1, t = m[1] ? BT : xx ? XXT : UUT; let end = from, size = 0; const len = (k: number) => ls[k][1] > ls[k][0] ? t[b[ls[k][0]]] : -1;
    if (m[1]) { while (end < ls.length && !starts(b, '====', ls[end][0])) end++; size = -1; } else { while (end < ls.length && !(starts(b, 'end', ls[end][0]) && ls[end][1] - ls[end][0] === 3)) { const n = len(end); if (n > 0) { if (ls[end][1] - ls[end][0] < Math.floor(n * 4 / 3) - 3) bad(); size += n; } end++; } }
    const last = end, get = () => {
      const o = new Out(); for (let k = from; k < last; k++) {
        let [p, e] = ls[k]; if (m[1]) { let v = 0, n = 0; for (; p < e; p++) { const c = BT[b[p]]; if (c < 0) continue; v = (v << 6 | c) & 0xffffff; n += 6; if (n >= 8) { n -= 8; o.put(v >> n & 255); } } continue; }
        const n = len(k); if (n < 1) continue; p++; const at = (q: number) => { if (q >= e) return 0; const c = t[b[q]]; return c < 0 ? bad() : c; };
        for (let g = 0; g < n; g += 3, p += 4) { const v = at(p) << 18 | at(p + 1) << 12 | at(p + 2) << 6 | at(p + 3); o.put(v >> 16); if (g + 1 < n) o.put(v >> 8 & 255); if (g + 2 < n) o.put(v & 255); }
      } return o.done();
    };
    const it: Item = { path: m[2].trim().replace(/^"(.*)"$/, '$1'), get }; if (size >= 0) it.size = size; else it.size = get().length; out.push(it); i = end;
  }
  return out;
}
export const uu = (b: Bytes) => files(blocks(b, false)), xx = (b: Bytes) => files(blocks(b, true));

export function yenc(b: Bytes): Opened {
  const ls = lines(b), out: Item[] = [], field = (s: string, k: string) => new RegExp(` ${k}=([^ ]+)`).exec(s)?.[1]; let part = '';
  const line = (i: number) => utf(b.subarray(ls[i][0], Math.min(ls[i][1], ls[i][0] + 1000)));
  for (let i = 0; i < ls.length; i++) {
    if (!starts(b, '=ybegin ', ls[i][0])) continue; const h = line(i), name = /name=(.*)$/.exec(h)?.[1].trim() || 'file', full = +(field(h, 'size') ?? -1); let size = full, k = i + 1; const no = field(h, 'part');
    if (k < ls.length && starts(b, '=ypart ', ls[k][0])) { const p = line(k++), x = +(field(p, 'begin') ?? 0), y = +(field(p, 'end') ?? -1); size = y - x + 1; } const from = k; while (k < ls.length && !starts(b, '=yend', ls[k][0])) k++; if (!Number.isInteger(size) || size < 0) bad();
    const last = k, tail = k < ls.length ? line(k) : '', crc = parseInt((no ? field(tail, 'pcrc32') : field(tail, 'crc32')) ?? '', 16), whole = no && size < full; if (whole) part = `${no} of ${field(h, 'total') ?? '?'}`;
    out.push({ path: name, size, get: () => { const o = new Out(size); for (let j = from; j < last; j++) for (let [p, e] = ls[j], q = p; q < e; q++) { if (q === p && b[q] === 46 && b[q + 1] === 46) continue; let c = b[q]; if (c === 61) c = b[++q] - 64; o.put(c - 42 & 255); } const d = o.done(size); return sure(d, Number.isNaN(crc) || crc32(d) === crc); } }); i = k;
  }
  return files(out, part ? { Part: part } : {});
}

/** Shell archives are scripts. They are read, never run: only the texts laid out in them are taken. */
export function shar(b: Bytes): Opened {
  const ls = lines(b), out: Item[] = [];
  const word = (s: string) => s.replace(/^["']|["']$/g, '').replace(/\\(.)/g, '$1');
  for (let i = 0; i < ls.length; i++) {
    const [p, e] = ls[i]; if (e - p > 2000 || e - p < 6) continue; const s = utf(b.subarray(p, e)), h = /<<-?\s*(\\?[\w.!@%+-]+|'[^']+'|"[^"]+")/.exec(s); if (!h || /^\s*#/.test(s)) continue;
    const mark = word(h[1]), to = />\s*('[^']+'|"[^"]+"|[^\s'"<>&|;)]+)/.exec(s.replace(h[0], ' ')), strip = /s\/\^(\\?.[^/]{0,8})\/\//.exec(s)?.[1].replace(/\\/g, '') ?? '', un = /uudecode/.test(s); const from = i + 1; let end = from;
    for (; end < ls.length; end++) { const [x, y] = ls[end]; if (y - x === mark.length && starts(b, mark, x)) break; } if (end >= ls.length) bad(); i = end;
    const text = () => { const o = new Out(); for (let k = from; k < end; k++) { let [x, y] = ls[k]; if (strip && starts(b, strip, x)) x += strip.length; while (x < y) o.put(b[x++]); o.put(10); } return o.done(); };
    if (un) { for (const it of blocks(text(), false)) out.push(it); continue; } if (!to || !/^\s*(sed|cat|gsed)\b|\b(sed|cat)\b/.test(s)) continue; const name = word(to[1]); if (/^\/dev\/|^_sh|^\$/.test(name)) continue;
    const body = text(); out.push({ path: name, size: body.length, get: () => body });
  }
  return files(out);
}
