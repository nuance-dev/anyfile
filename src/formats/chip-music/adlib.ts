// AdLib and Sound Blaster music: register logs, and the little languages of its trackers.
import { Opl } from './opl.ts'; import { RATE, Stream, type Player, type Tune } from './sound.ts';

const str = (b: Uint8Array, p: number, n: number) => { let s = ''; for (let i = 0; i < n && b[p + i]; i++) s += String.fromCharCode(b[p + i]); return s.trim(); }, CARD = { Sound: 'AdLib' }, bad = () => new Error('This tune is damaged');
/** next() does what is due now and says how many seconds until it wants to be asked again. Less than zero ends the tune. */
class Card implements Player {
  private s = new Stream(Opl.rate); private left = 0; private end = false; private idle = 0; private chips: Opl[]; private next: () => number;
  constructor(chips: Opl[], next: () => number) { this.chips = chips; this.next = next; }
  run(l: Float32Array, r: Float32Array, n: number) {
    const [a, b] = this.chips; for (let w = this.s.want(n); w > 0; w--) { let guard = 0; while (!this.end && this.left <= 0) { const d = this.next(); if (d < 0 || guard++ > 20000) { this.end = true; break; } this.left += d * Opl.rate; } this.left--; if (this.end) this.idle++; if (b) { const x = a.next(), y = b.next(); this.s.push(x, y); } else { const x = a.next(); this.s.push(x, a.right); } } this.s.read(l, r, n);
  }
  over() { return this.end && this.idle > RATE / 2; } voices() { return this.chips.flatMap(c => c.voices()); }
}

export function imf(b: Uint8Array, name = ''): Tune {
  const u = (p: number) => b[p] | b[p + 1] << 8, one = u(0), typed = one > 0 && one % 4 === 0 && one <= b.length, from = typed ? 2 : 0, to = typed ? Math.min(2 + one, b.length) : b.length & ~3; let total = 0, keys = 0, off = 0; const n = to - from >> 2;
  for (let p = from; p + 3 < to; p += 4) { total += u(p + 2); const r = b[p]; if (r >= 0xb0 && r < 0xb9 && b[p + 1] & 32) keys++; if (r > 0xf5 || r > 0xc8 && r < 0xe0 || r > 8 && r < 0x20 || (r & 31) > 0x15 && (r < 0xa0 || r > 0xdf)) off++; }
  if (n < 20 || keys < 4 || off > n * .02 || total < 100) throw new Error('This is not an AdLib tune'); const hz = /\.wlf$/i.test(name) ? 700 : total / 560 > 1200 ? 700 : 560; let title = ''; if (typed && b[to] === 0x1a) title = str(b, to + 1, 255);
  return { title, facts: CARD, length: () => total / hz + .5, fade: 1, play: () => { let p = from; const o = new Opl(); return new Card([o], () => { if (p + 3 >= to) return -1; o.write(b[p], b[p + 1]); p += 4; return u(p - 2) / hz; }); } };
}

export function dro(b: Uint8Array): Tune {
  const v = new DataView(b.buffer, b.byteOffset, b.length), u32 = (p: number) => v.getUint32(p, true); if (b.length < 28 || str(b, 0, 8) !== 'DBRAWOPL') throw bad(); const two = u32(8) === 2, hw = two ? b[20] : b[20], dual = two ? hw === 1 : hw === 2, chips = () => dual ? [new Opl(), new Opl()] : [new Opl(hw > 0)], ms = two ? u32(16) : u32(12);
  const put = (c: Opl[], bank: number, r: number, x: number) => { if (dual) c[bank].write(r, x); else c[0].write(bank << 8 | r, x); }; if (two && b[22]) throw new Error('This recording is packed in a way that cannot be played');
  return { facts: { ...CARD, Program: 'DOSBox' }, length: () => ms / 1000, fade: 1, play: () => {
    const c = chips(); if (two) { const sh = b[23], lg = b[24], k = b[25], map = b.subarray(26, 26 + k); let p = 26 + k; const end = Math.min(b.length - 1, p + u32(12) * 2); return new Card(c, () => { if (p >= end) return -1; const a = b[p], x = b[p + 1]; p += 2; if (a === sh) return (x + 1) / 1000; if (a === lg) return (x + 1) * .256; put(c, a >> 7, map[a & 127] ?? 0, x); return 0; }); }
    let p = b[21] || b[22] || b[23] ? 21 : 24, bank = 0; return new Card(c, () => { if (p >= b.length) return -1; const a = b[p++]; if (a === 0) return (b[p++] + 1) / 1000; if (a === 1) { p += 2; return (b[p - 2] + b[p - 1] * 256 + 1) / 1000; } if (a === 2 || a === 3) { bank = a - 2; return 0; } if (a === 4) { p += 2; put(c, bank, b[p - 2], b[p - 1]); return 0; } put(c, bank, a, b[p++]); return 0; });
  } };
}

/** What Rdos wrote while a game was playing. */
export function rdos(b: Uint8Array): Tune {
  if (str(b, 0, 8) !== 'RAWADATA') throw bad(); return { facts: CARD, play: () => { const o = new Opl(true); let p = 10, clock = b[8] | b[9] << 8, hi = 0; return new Card([o], () => { if (p + 1 >= b.length) return -1; const x = b[p], r = b[p + 1]; p += 2; if (r === 0) return (x || 256) * (clock || 65536) / 1193182; if (r === 2) { if (x === 0) { clock = b[p] | b[p + 1] << 8; p += 2; } else hi = x === 2 ? 256 : 0; return 0; } if (r === 255 && x === 255) return -1; o.write(hi | r, x); return 0; }); } };
}

const OP = [0, 1, 2, 8, 9, 10, 16, 17, 18];
export function cmf(b: Uint8Array): Tune {
  const u = (p: number) => b[p] | b[p + 1] << 8; if (str(b, 0, 4) !== 'CTMF' || b.length < 40) throw bad(); const ins = u(6), mus = u(8), hz = u(12) || 96, txt = (p: number) => p && p < b.length ? str(b, p, 200) : ''; if (mus >= b.length) throw bad(); const count = u(4) > 0x100 ? u(36) : b[36];
  return { title: txt(u(14)), artist: txt(u(16)), facts: { ...CARD, Note: txt(u(18)).replace(/\s+/g, ' ') || undefined }, play: () => {
    const o = new Opl(); let p = mus, run = 0, bd = 0xc0, rhy = false, first = true, age = 0; const chan = Array.from({ length: 16 }, () => ({ i: 0, bend: 0, tr: 0 })), v = Array.from({ length: 9 }, () => ({ c: -1, n: -1, t: 0, i: -1, on: false })), len = () => { let x = 0, c: number; do { c = b[p++] ?? 0; x = x << 7 | c & 127; } while (c & 128 && p < b.length); return x; }; o.write(1, 32); o.write(8, 0); o.write(0xbd, bd);
    const def = [1, 0x11, 0x4f, 0, 0xf1, 0xd2, 0x53, 0x74, 0, 0, 6], load = (i: number, a: number, k: number, half = -1) => { const g = (j: number) => i < count ? b[ins + i * 16 + j] ?? 0 : def[j]; for (const [r, j] of [[0x20, 0], [0x40, 2], [0x60, 4], [0x80, 6], [0xe0, 8]]) { if (half !== 1) o.write(r + OP[a], g(j)); if (half !== 0) o.write(r + (half === 1 ? OP[a] + 3 : OP[a] + 3), g(j + 1)); } if (half < 1) o.write(0xc0 + k, g(10)); };
    const level = (i: number, j: number, vel: number) => { const tl = i < count ? b[ins + i * 16 + j] : def[j], l = vel > 0x7b ? 0 : Math.max(0, Math.min(63, Math.round(37 - Math.sqrt(vel * 16)))); return tl & 0xc0 | Math.min(63, Math.max(l, 0) + (tl & 63) * (l ? .5 : 1)); };
    const tune = (k: number, c: number, n: number, key: number) => { const f = 440 * 2 ** ((n - 69 + chan[c].bend + chan[c].tr) / 12), bl = Math.max(0, Math.min(7, Math.floor(n / 12) - 1)), x = Math.min(1023, Math.round(f * 2 ** (20 - bl) / Opl.rate)); o.write(0xa0 + k, x & 255); o.write(0xb0 + k, key | bl << 2 | x >> 8); };
    const drum = [[6, -1, 16], [7, 1, 8], [8, 0, 4], [8, 1, 2], [7, 0, 1]];
    const on = (c: number, n: number, vel: number) => { if (rhy && c > 10) { const [k, half, m] = drum[c - 11], i = chan[c].i; load(i, k, k, half); o.write(0x40 + OP[k] + (half === 0 ? 0 : 3), level(i, half === 0 ? 2 : 3, vel)); bd &= ~m; o.write(0xbd, bd); tune(k, c, n, 0); bd |= m; o.write(0xbd, bd); return; } const lim = rhy ? 6 : 9; let k = 0, best = Infinity; for (let i = 0; i < lim; i++) { const s = v[i].on ? v[i].t + 1e9 : v[i].t - (v[i].c === c ? 5e8 : 0); if (s < best) { best = s; k = i; } } const s = v[k], i = chan[c].i; if (s.on) o.write(0xb0 + k, 0); load(i, k, k); o.write(0x43 + OP[k], level(i, 3, vel)); Object.assign(s, { c, n, t: ++age, i, on: true }); tune(k, c, n, 32); };
    const off = (c: number, n: number) => { if (rhy && c > 10) { bd &= ~drum[c - 11][2]; o.write(0xbd, bd); return; } for (let k = 0; k < 9; k++) if (v[k].on && v[k].c === c && v[k].n === n) { v[k].on = false; v[k].t = ++age; tune(k, c, n, 0); break; } };
    return new Card([o], () => {
      if (first) { first = false; const d = len(); if (d) return d / hz; } if (p >= b.length) return -1; let s = b[p]; if (s & 128) { p++; if (s < 0xf0) run = s; } else s = run; const c = s & 15; switch (s >> 4) { case 8: off(c, b[p]); p += 2; break; case 9: b[p + 1] ? on(c, b[p], b[p + 1]) : off(c, b[p]); p += 2; break; case 10: p += 2; break; case 11: { const k = b[p], x = b[p + 1]; p += 2; if (k === 0x63) { bd = bd & 63 | (x & 3) << 6; o.write(0xbd, bd); } else if (k === 0x67) { rhy = !!x; bd = bd & 0xc0 | (x ? 32 : 0); o.write(0xbd, bd); } else if (k === 0x68) chan[c].tr = x / 128; else if (k === 0x69) chan[c].tr = -x / 128; break; } case 12: chan[c].i = b[p++]; break; case 13: p++; break; case 14: chan[c].bend = ((b[p] | b[p + 1] << 7) - 8192) / 4096; p += 2; for (let k = 0; k < 9; k++) if (v[k].on && v[k].c === c) tune(k, c, v[k].n, 32); break; case 15: if (s === 0xff) { const t = b[p++]; const n = len(); p += n; if (t === 0x2f) return -1; } else if (s === 0xf0 || s === 0xf7) { const n = len(); p += n; } else if (s === 0xfc) return -1; else if (s === 0xf2) p += 2; else if (s === 0xf3) p++; break; default: return -1; } if (p >= b.length) return -1; return len() / hz;
    });
  } };
}

const HSC = [363, 385, 408, 432, 458, 485, 514, 544, 577, 611, 647, 686];
export function hsc(b: Uint8Array): Tune {
  const pats = (b.length - 1587) / 1152; let top = 0, ends = false; for (let i = 0; i < 51; i++) { const v = b[1536 + i]; if (v === 0xff) { ends = true; break; } if (v > 0xb1) break; if (v < 128) top = Math.max(top, v); } if (b.length < 2739 || pats > 51 || !ends && top >= 50 || top >= Math.ceil(pats)) throw new Error('This is not an AdLib tune');
  const ins = b.slice(0, 1536); for (let i = 0; i < 128; i++) { for (const j of [2, 3]) ins[i * 12 + j] ^= (ins[i * 12 + j] & 64) << 1; ins[i * 12 + 11] >>= 4; }
  return { facts: { ...CARD, Program: 'HSC AdLib Composer' }, play: () => {
    const o = new Opl(); let pos = 0, row = 0, speed = 2, del = 1, bd = 0, fade = 0, drums = false; const ch = Array.from({ length: 9 }, () => ({ i: 0, f: 0, slide: 0, b: 0 })), g = (c: number, j: number) => ins[(ch[c].i & 127) * 12 + j];
    const vol = (c: number, a: number, m: number) => { o.write(0x43 + OP[c], a | g(c, 2) & 0xc0); o.write(0x40 + OP[c], g(c, 8) & 1 ? m | g(c, 3) & 0xc0 : g(c, 3)); }, freq = (c: number, f: number) => { ch[c].b = ch[c].b & ~3 | f >> 8 & 3; o.write(0xa0 + c, f & 255); o.write(0xb0 + c, ch[c].b); };
    const set = (c: number, i: number) => { ch[c].i = i; const p = OP[c]; o.write(0xb0 + c, 0); o.write(0xc0 + c, g(c, 8)); ([[0x23, 0], [0x20, 1], [0x63, 4], [0x60, 5], [0x83, 6], [0x80, 7], [0xe3, 9], [0xe0, 10]]).forEach(([r, j]) => o.write(r + p, g(c, j))); vol(c, g(c, 2) & 63, g(c, 3) & 63); }; o.write(1, 32); o.write(8, 128); for (let i = 0; i < 9; i++) set(i, i);
    return new Card([o], () => {
      if (--del) return 1 / 18.2; if (fade) fade--; let k = b[1536 + pos]; if (k >= 0xb2) { pos = 0; k = b[1536]; } else if (k & 128) { pos = k & 127; row = 0; k = b[1536 + pos]; } let brk = false;
      for (let c = 0; c < 9; c++) { const q = 1587 + k * 1152 + (row * 9 + c) * 2; let n = b[q] ?? 0; const e = b[q + 1] ?? 0, x = e & 15, s = ch[c]; if (n & 128) { set(c, e); continue; } if (n) s.slide = 0;
        switch (e >> 4) { case 0: if (x === 1) brk = true; else if (x === 3) fade = 31; else if (x === 5) drums = true; else if (x === 6) drums = false; break; case 1: case 2: { const d = e & 16 ? x : -x; s.f += d; s.slide += d; if (!n) freq(c, s.f); break; } case 6: o.write(0xc0 + c, g(c, 8) & 1 | x << 1); break; case 10: o.write(0x43 + OP[c], x << 2 | g(c, 2) & 0xc0); break; case 11: if (g(c, 8) & 1) o.write(0x40 + OP[c], x << 2 | g(c, 3) & 0xc0); break; case 12: o.write(0x43 + OP[c], x << 2 | g(c, 2) & 0xc0); if (g(c, 8) & 1) o.write(0x40 + OP[c], x << 2 | g(c, 3) & 0xc0); break; case 13: brk = true; pos = x; break; case 15: speed = x + 1; break; }
        if (fade) vol(c, fade * 2, fade * 2); if (!n) continue; n--; if (n === 0x7e || n / 12 >= 8) { s.b &= ~32; o.write(0xb0 + c, s.b); continue; } const f = HSC[n % 12] + g(c, 11) + s.slide; s.f = f; s.b = (Math.floor(n / 12) & 7) << 2 | (!drums || c < 6 ? 32 : 0); o.write(0xb0 + c, 0); freq(c, f); if (drums && c > 5) { const m = [16, 1, 2][c - 6]; o.write(0xbd, bd &= ~m); bd |= m | 32; o.write(0xbd, bd); } }
      del = speed; if (brk) { row = 0; pos = (pos + 1) % 50; } else if (!(row = row + 1 & 63)) pos = (pos + 1) % 50; return 1 / 18.2;
    });
  } };
}

const RAD = [0x16b, 0x181, 0x198, 0x1b0, 0x1ca, 0x1e5, 0x202, 0x220, 0x241, 0x263, 0x287, 0x2ae];
export function rad(b: Uint8Array): Tune {
  if (str(b, 0, 16) !== 'RAD by REALiTY!!') throw bad(); if (b[16] !== 0x10) throw new Error('This tune was made with a newer Reality AdLib Tracker and cannot be played yet'); const fl = b[17]; let p = 18, words = ''; if (fl & 128) { while (p < b.length && b[p]) { const c = b[p++]; words += c === 1 ? '\n' : c < 32 ? ' '.repeat(c) : String.fromCharCode(c); } p++; }
  const ins: Uint8Array[] = []; while (p < b.length && b[p]) { ins[b[p] & 31] = b.subarray(p + 1, p + 12); p += 12; } p++; const orders = b.subarray(p + 1, p + 1 + b[p]); p += 1 + b[p]; const pats = Array.from({ length: 32 }, (_, i) => b[p + i * 2] | b[p + i * 2 + 1] << 8), hz = fl & 64 ? 18.2 : 50; if (!orders.length) throw bad();
  return { facts: { ...CARD, Program: 'Reality AdLib Tracker', Words: words.replace(/\s+/g, ' ').trim().slice(0, 300) || undefined }, play: () => {
    const o = new Opl(), ch = Array.from({ length: 9 }, () => ({ f: 0, oct: 0, vol: 0, ins: 0, up: 0, vs: 0, to: 0, tos: 0, tone: false, key: 0 })); let at = 0, line = 0, tick = 0, speed = fl & 31 || 6; o.write(1, 32);
    const pitch = (c: number) => { const s = ch[c]; o.write(0xa0 + c, s.f & 255); o.write(0xb0 + c, s.key | s.oct << 2 | s.f >> 8); }, vol = (c: number, x: number) => { const s = ch[c]; s.vol = x = Math.max(0, Math.min(64, x)); const i = ins[s.ins]; o.write(0x43 + OP[c], (i?.[2] ?? 0) & 0xc0 | 63 - Math.min(63, x)); }, slide = (c: number, d: number) => { const s = ch[c]; s.f += d; if (s.f < 0x156) { if (s.oct) { s.oct--; s.f += 0x158; } else s.f = 0x156; } else if (s.f > 0x2ae) { if (s.oct < 7) { s.oct++; s.f -= 0x158; } else s.f = 0x2ae; } pitch(c); };
    const row = (l: number, go: (c: number, n: number, i: number, e: number, x: number) => void) => { let pt = orders[at], hop = 0; while (pt & 128 && hop++ < 50) { at = pt & 127; pt = orders[at] ?? 0; } let q = pats[pt & 31]; if (!q) return; for (let g = 0; g < 64 && q < b.length; g++) { const h = b[q++]; let c: number; do { c = b[q++] ?? 128; const n = b[q++], y = b[q++], e = y & 15, x = e ? b[q++] : 0; if ((h & 63) === l && (c & 15) < 9) go(c & 15, n & 127, n >> 3 & 16 | y >> 4, e, x); } while (!(c & 128)); if (h & 128) break; } };
    return new Card([o], () => {
      if (tick === 0) { let jump = -1; for (const s of ch) { s.up = s.vs = 0; s.tone = false; }
        row(line, (c, n, i, e, x) => { const s = ch[c], k = n & 15; if (e === 3 && k && k < 13) { s.to = (n >> 4) * 0x158 + RAD[k - 1]; s.tos = x; s.tone = true; } else if (k === 15) { s.key = 0; pitch(c); } else if (k && k < 13) { s.key = 0; pitch(c); if (i) { s.ins = i; const d = ins[i]; if (d) { [0x23, 0x20, 0x43, 0x40, 0x63, 0x60, 0x83, 0x80].forEach((r, j) => o.write(r + OP[c], d[j])); o.write(0xc0 + c, d[8]); o.write(0xe3 + OP[c], d[9]); o.write(0xe0 + OP[c], d[10]); s.vol = 63 - (d[2] & 63); } } s.f = RAD[k - 1]; s.oct = n >> 4; s.key = 32; pitch(c); } if (e === 1) s.up = x; else if (e === 2) s.up = -x; else if (e === 3) { if (x) s.tos = x; s.tone = true; } else if (e === 5 || e === 10) { s.vs = x > 50 ? x - 50 : -x; if (e === 5) s.tone = true; } else if (e === 12) vol(c, x); else if (e === 13) jump = x; else if (e === 15) speed = x || 1; });
        if (jump >= 0) { line = Math.min(63, jump) - 1; at++; } if (++line > 63) { line = 0; at++; } if (at >= orders.length) at = 0;
      }
      ch.forEach((s, c) => { if (s.up) slide(c, s.up); if (s.vs) vol(c, s.vol + s.vs); if (s.tone && s.tos) { const now = s.oct * 0x158 + s.f, d = s.to - now; if (d) { if (Math.abs(d) <= s.tos) { s.oct = Math.floor((s.to - 0x16b) / 0x158); s.f = s.to - s.oct * 0x158; pitch(c); } else slide(c, d > 0 ? s.tos : -s.tos); } } }); if (++tick >= speed) tick = 0; return 1 / hz;
    });
  } };
}
