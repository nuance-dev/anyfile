// Atari ST: its processor, its timers, the YM2149 and the sample player of the later machines.
import { Cpu68k } from './cpu-68k.ts'; import { Ay, Out } from './psg.ts'; import { RATE, type Player, type Tune } from './sound.ts';
import { inflate } from '../../core/bytes.ts';

/** Pack-Ice: a bit stream read from the end to the start. */
export function ice(b: Uint8Array): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.length), size = v.getUint32(8); let s = Math.min(v.getUint32(4), b.length); if (size > 16e6 || s < 13) throw new Error('This tune is damaged'); const o = new Uint8Array(size); let d = size, w = b[--s];
  const bit = () => { let c = w >> 7; w = w << 1 & 255; if (!w) { if (s <= 12) throw new Error('This tune is damaged'); w = b[--s]; c = w >> 7; w = w << 1 & 255 | 1; } return c; }, bits = (n: number) => { let r = 0; while (n-- > 0) r = r << 1 | bit(); return r; };
  for (;;) {
    if (bit()) { let n = 0; if (bit()) { for (const [k, base] of [[2, 1], [2, 4], [3, 7], [8, 14], [15, 269]]) { n = bits(k); if (n !== (1 << k) - 1 || k === 15) { n += base; break; } } } for (; n >= 0 && d > 0; n--) o[--d] = b[--s]; }
    if (d <= 0) return o;
    let i = 3; while (i >= 0 && bit()) i--; const n = bits([10, 2, 1, 0, 0][i + 1]) + [8, 4, 2, 1, 0][i + 1]; let off: number;
    if (!n) off = bit() ? bits(9) + 63 : bits(6) - 1; else { let k = 1; while (k >= 0 && bit()) k--; off = bits([12, 5, 8][k + 1]) + [0x11f, -1, 0x1f][k + 1]; if (off < 0) off -= n; }
    let a = d + 2 + n + off; if (a > size) throw new Error('This tune is damaged'); for (let k = n + 2; k > 0 && d > 0; k--) o[--d] = o[--a];
  }
}

const CPU = 8010613, DIV = [0, 4, 10, 16, 50, 64, 100, 200], IDLE = 0x500, MFP = 2457600;
class Timer { mode = 0; data = 0; cnt = 0; next = Infinity; step = 0; bit: number; constructor(bit: number) { this.bit = bit; } }
class St extends Cpu68k implements Player {
  m = new Uint8Array(0x400000); o = new Out(CPU / 4); ay = new Ay(this.o, true); private sel = 0; private ie = 0; private ip = 0; private is = 0; private mask = 0; private vr = 0x40; private tm = [13, 8, 5, 4].map(b => new Timer(b)); private due = 0; private every: number; private play: number; private heap = 0x300000; private when = 0; private frame = 0; private begun = 0; private look = false;
  private dma = new Uint8Array(64); private dp = 0; private de = 0; private dl = 0; private dr = 0; private dn = Infinity; private dg = .55; private micro = 0;
  constructor(code: Uint8Array, song: number, hz: number, base = 0x10000) {
    super(); if (code.length > 0x2e0000) throw new Error('This tune is too large'); const m = this.m; m.set(code, base); this.every = CPU / hz; this.play = base + 8; const p32 = (a: number, v: number) => { m[a] = v >> 24; m[a + 1] = v >> 16; m[a + 2] = v >> 8; m[a + 3] = v; };
    for (let i = 2; i < 256; i++) p32(i * 4, 0x600); m[0x600] = 0x4e; m[0x601] = 0x73; m[IDLE] = 0x60; m[IDLE + 1] = 0xfe; p32(0x5a0, 0x700); [0x5f4d4348, 0x10000, 0x5f534e44, 3, 0x5f435055, 0, 0, 0].forEach((v, i) => p32(0x700 + i * 4, v)); p32(0x42e, 0x400000); p32(0x4f2, 0x800); m[0x802] = 1; m[0x803] = 0x62;
    this.sup = true; this.im = 3; this.r[15] = 0x2ffff0; this.other = 0x2f0000; this.r[0] = song; this.call(base); const lim = CPU * 12, t0 = performance.now(); for (let i = 0; this.pc !== IDLE && this.t < lim; i++) { this.tick(); if (!(i & 65535) && performance.now() - t0 > 4000) break; } if (this.pc !== IDLE) throw new Error('This tune cannot be played');
    this.im = 3; this.due = this.when = this.t; this.begun = this.t; this.ay.run(this.t / 4); this.o = new Out(CPU / 4); this.zero = this.t; const r = this.ay.r.slice(); this.ay = new Ay(this.o, true); for (let i = 0; i < 14; i++) this.ay.write(0, i, r[i]);
  }
  private zero = 0; private call(a: number) { this.push(IDLE); this.pc = a; }
  private get now() { return (this.t - this.zero) / 4; }
  r8(a: number): number { return a < 0x400000 ? this.m[a] : a >= 0xff8000 ? this.io(a) : 0; } r16(a: number): number { return a < 0x3fffff ? this.m[a] << 8 | this.m[a + 1] : a >= 0xff8000 ? this.io(a) << 8 | this.io(a + 1) : 0; }
  w8(a: number, v: number) { if (a < 0x400000) this.m[a] = v; else if (a >= 0xff8000) this.out(a, v); } w16(a: number, v: number) { if (a < 0x3fffff) { this.m[a] = v >> 8; this.m[a + 1] = v; } else if (a >= 0xff8000) { this.out(a, v >> 8); this.out(a + 1, v & 255); } }
  private io(a: number): number {
    const k = a & 0xffff; if ((k & 0xff00) === 0x8800) return k & 3 ? 0xff : this.ay.r[this.sel & 15]; if (k === 0x8209) return this.t >> 1 & 255; if (k === 0x8207) return this.t >> 9 & 127; if (k >= 0x8900 && k < 0x8940) { const p = this.dp; if (k === 0x8909) return p >> 16 & 255; if (k === 0x890b) return p >> 8 & 255; if (k === 0x890d) return p & 254; return this.dma[k - 0x8900]; }
    if ((k & 0xffc0) === 0xfa00 && k & 1) switch (k & 63) { case 1: return 0xb1; case 7: return this.ie >> 8; case 9: return this.ie & 255; case 11: return this.ip >> 8; case 13: return this.ip & 255; case 15: return this.is >> 8; case 17: return this.is & 255; case 19: return this.mask >> 8; case 21: return this.mask & 255; case 23: return this.vr; case 25: return this.tm[0].mode; case 27: return this.tm[1].mode; case 29: return this.tm[2].mode << 4 | this.tm[3].mode; case 31: return this.left(0); case 33: return this.left(1); case 35: return this.left(2); case 37: return this.left(3); }
    return k === 0xfc00 || k === 0xfc04 ? 2 : k === 0x8260 ? 0 : k === 0x820a ? 2 : 0;
  }
  private left(i: number) { const t = this.tm[i]; return t.step && t.next < Infinity ? Math.max(1, Math.min(t.data || 256, Math.ceil((t.next - this.t) * MFP / CPU / DIV[t.mode & 7]))) & 255 : t.cnt & 255; }
  private start(i: number, mode: number) { const t = this.tm[i]; if (mode === t.mode) return; if (t.mode === 0 || !(mode & 7)) t.cnt = t.mode ? this.left(i) : t.data; const run = mode & 7 && !(mode & 8); t.mode = mode; t.step = run ? DIV[mode & 7] * (t.data || 256) * CPU / MFP : 0; t.next = run ? this.t + DIV[mode & 7] * (t.cnt || 256) * CPU / MFP : Infinity; this.plan(); }
  private set(i: number, v: number) { const t = this.tm[i]; t.data = v; if (!t.mode) t.cnt = v; else if (!(t.mode & 8)) t.step = DIV[t.mode & 7] * (v || 256) * CPU / MFP; }
  private plan() { this.when = Math.min(this.tm[0].next, this.tm[1].next, this.tm[2].next, this.tm[3].next, this.dn); }
  private out(a: number, v: number) {
    const k = a & 0xffff; if ((k & 0xff00) === 0x8800) { if (!(k & 1)) k & 2 ? this.sel < 14 && this.ay.write(this.now, this.sel, v) : this.sel = v & 15; return; }
    if (k >= 0x8900 && k < 0x8940) { const d = this.dma, i = k - 0x8900, was = d[1] & 1; if (i === 0x22 || i === 0x23) { d[i] = v; if (i === 0x23) { const w = d[0x22] << 8 | v; if ((w & 0x7c0) === 0x4c0) { this.micro = Math.max(0, 40 - (w & 63)); this.dg = .55 * 10 ** (-this.micro / 10); } } return; } d[i] = v; if (i === 1) { if (v & 1 && !was) this.dmaStart(); else if (!(v & 1)) { this.dn = Infinity; this.snd(0, 0); this.plan(); } } return; }
    if ((k & 0xffc0) !== 0xfa00 || !(k & 1)) return; const hi = v << 8 | 255, lo = v | 0xff00;
    switch (k & 63) { case 7: this.ie = this.ie & 255 | v << 8; this.ip &= this.ie; break; case 9: this.ie = this.ie & 0xff00 | v; this.ip &= this.ie; break; case 11: this.ip &= hi; break; case 13: this.ip &= lo; break; case 15: this.is &= hi; break; case 17: this.is &= lo; break; case 19: this.mask = this.mask & 255 | v << 8; break; case 21: this.mask = this.mask & 0xff00 | v; break; case 23: this.vr = v; if (!(v & 8)) this.is = 0; break; case 25: this.start(0, v & 15); break; case 27: this.start(1, v & 15); break; case 29: this.start(2, v >> 4 & 7); this.start(3, v & 7); break; case 31: this.set(0, v); break; case 33: this.set(1, v); break; case 35: this.set(2, v); break; case 37: this.set(3, v); break; } this.look = true;
  }
  private dmaStart() { const d = this.dma; this.dp = d[3] << 16 | d[5] << 8 | d[7] & 254; this.de = d[15] << 16 | d[17] << 8 | d[19] & 254; if (this.de <= this.dp) return; this.dn = this.t; this.plan(); }
  private snd(l: number, r: number) { const a = this.now; if (l + r !== this.dl + this.dr) this.o.l.add(a, (l + r - this.dl - this.dr) * .5); this.dl = l; this.dr = r; }
  private feed() {
    const d = this.dma, m = this.m, g = this.dg / 128; if (this.dp >= this.de) { const t = this.tm[0]; if (t.mode === 8 && --t.cnt <= 0) { t.cnt = t.data || 256; this.raise(t.bit); } if (d[1] & 2) { this.dmaStart(); if (this.dp >= this.de) { this.dn = Infinity; return; } } else { d[1] &= ~1; this.dn = Infinity; this.snd(0, 0); return; } }
    if (d[0x21] & 128) { const s = (m[this.dp++] << 24 >> 24) * g; this.snd(s, s); } else { const l = (m[this.dp] << 24 >> 24) * g, r = (m[this.dp + 1] << 24 >> 24) * g; this.dp += 2; this.snd(l, r); } this.dn += 160 * (8 >> (d[0x21] & 3)) ;
  }
  private raise(bit: number) { if (this.ie >> bit & 1) { this.ip |= 1 << bit; this.look = true; } }
  private events() { const t = this.t; for (const k of this.tm) while (k.next <= t) { this.raise(k.bit); k.next += Math.max(8, k.step); } while (this.dn <= t) this.feed(); this.plan(); }
  private tick() {
    if (this.t >= this.when) this.events(); if (this.look && this.im < 6) { const p = this.ip & this.mask; if (!p) this.look = false; else { const b = 31 - Math.clz32(p); if (this.is >> b === 0) { this.ip &= ~(1 << b); if (this.vr & 8) this.is |= 1 << b; this.exception((this.vr & 0xf0) + b, 6); } } } this.step();
  }
  trap(v: number) {
    const m = this.m, g = (v2: number) => (m[v2] << 24 | m[v2 + 1] << 16 | m[v2 + 2] << 8 | m[v2 + 3]); if (v < 32 && v > 11) return false; if (g(v * 4) !== 0x600) return false; const s = this.r[15], fn = m[s] << 8 | m[s + 1];
    if (v === 46) { if (fn === 38) { const f = g(s + 2); this.push(this.pc); this.pc = f; return true; } if (fn === 31) { const i = m[s + 3] & 3, vec = g(s + 8), bit = [13, 8, 5, 4][i], c = m[s + 5], d = m[s + 7]; if (vec !== -1) { this.p32r(((this.vr & 0xf0) + bit) * 4, vec); } this.start(i, 0); this.set(i, d); this.ie |= 1 << bit; this.mask |= 1 << bit; this.start(i, i < 2 ? c & 15 : i === 2 ? c >> 4 & 7 || c & 7 : c & 7); } this.r[0] = 0; return true; }
    if (v === 33) { if (fn === 0x48) { const n = g(s + 2); this.r[0] = this.heap; if (n > 0) this.heap += n + 3 & ~3; if (this.heap > 0x3f0000) this.r[0] = 0; return true; } this.r[0] = 0; return true; } return v >= 32 ? (this.r[0] = 0, true) : true;
  }
  private p32r(a: number, v: number) { this.w16(a, v >>> 16); this.w16(a + 2, v & 65535); }
  run(l: Float32Array, r: Float32Array, n: number) {
    this.frame += n; const end = this.zero + this.frame * CPU / RATE;
    while (this.t < end) {
      if (this.pc === IDLE) { if (this.due <= this.t) { this.due += this.every; if (this.due < this.t) this.due = this.t; const f = (this.t - this.begun) / 40000 | 0; this.p32r(0x4ba, f); this.p32r(0x462, this.t / 160256 | 0); this.call(this.play); } else if (!(this.look && this.ip & this.mask)) this.t = Math.ceil(Math.min(end, this.due, Math.max(this.t + 1, this.when))); }
      if (this.pc !== IDLE || this.look || this.t >= this.when) this.tick();
    }
    this.ay.run(this.now); this.o.read(l, r, n, .3);
  }
  voices() { return this.ay.voices(); }
}

const str = (b: Uint8Array, p: number) => { let s = ''; while (p < b.length && b[p]) s += String.fromCharCode(b[p++]); return s; };
export function sndh(b: Uint8Array): Tune {
  if (/^ice!$/i.test(String.fromCharCode(...b.subarray(0, 4)))) b = ice(b); const tag = (p: number, n: number) => String.fromCharCode(...b.subarray(p, p + n)); if (tag(12, 4) !== 'SNDH') throw new Error('This is not an Atari ST tune');
  let p = 16, title = '', by = '', year = '', hz = 50, songs = 1, first = 1; const names: string[] = [], time: number[] = [], end = Math.min(b.length, 16384), w = (a: number) => b[a] << 8 | b[a + 1];
  while (p < end) {
    const t = tag(p, 4); if (t === 'HDNS') break; const q = p, z = (o = 4) => { const s = str(b, q + o); p = q + o + s.length + 1; return s.trim(); };
    if (t === 'TITL') title = z(); else if (t === 'COMM') by = z(); else if (t === 'YEAR') year = z(); else if (t === 'RIPP' || t === 'CONV') z(); else if (/^##\d\d/.test(t)) { songs = +t.slice(2); p += 4; } else if (/^!#\d\d/.test(t)) { first = +t.slice(2); p += 4; } else if (/^T[ABCD]\d/.test(t) || /^!V\d/.test(t)) hz = parseInt(z(2)) || 50;
    else if (t === 'TIME') { for (let i = 0; i < songs; i++) time.push(w(p + 4 + i * 2)); p += 4 + songs * 2; } else if (t === 'FRMS') { p += p & 1; for (let i = 0; i < songs; i++) time[i] = ((w(p + 4 + i * 4) << 16 | w(p + 6 + i * 4)) >>> 0) / hz; p += 4 + songs * 4; } else if (t === '!#SN') { p += 0; let e = p; for (let i = 0; i < songs; i++) { const a = p + w(p + 4 + i * 2); names.push(str(b, a)); e = Math.max(e, a + names[i].length + 1); } p = e; } else p++;
  }
  songs = Math.max(1, Math.min(songs, 99)); const code = b, rate = Math.max(10, Math.min(hz, 2000));
  return { title, artist: by, songs, first: Math.max(0, Math.min(first, songs) - 1), names: names.length ? names : undefined, facts: { Year: year || undefined, Machine: 'Atari ST' }, length: s => time[s] > 0 ? time[s] : undefined, fade: 2, parts: ['Voice 1', 'Voice 2', 'Voice 3'], play: s => new St(code, s + 1, rate) };
}

export async function sc68(b: Uint8Array): Promise<Tune> {
  if (b[0] === 0x1f && b[1] === 0x8b) b = await inflate(b); const v = new DataView(b.buffer, b.byteOffset, b.length); let p = 0; while (p < 128 && b[p]) p++; p++; let title = '', by = '', album = ''; interface One { name?: string; by?: string; code?: Uint8Array; hz?: number; sec?: number; d0?: number; at?: number; type?: number; needs?: string }
  const all: One[] = []; let cur: One = {};
  while (p + 8 <= b.length) {
    const id = String.fromCharCode(...b.subarray(p, p + 4)), n = v.getUint32(p + 4, true); p += 8; if (id === 'SC68') continue; if (!id.startsWith('SC') || p + n > b.length) break; const s = () => str(b.subarray(p, p + n), 0), u = () => v.getUint32(p, true);
    if (id === 'SCMU') { const was = all[all.length - 1]; cur = { code: was?.code, hz: was?.hz, at: was?.at, by: was?.by, needs: was?.needs }; all.push(cur); } else if (id === 'SCFN') album = s(); else if (id === 'SCMN') cur.name = s(); else if (id === 'SCAN') cur.by = s(); else if (id === 'SCCN') cur.by ||= s(); else if (id === 'SCRE') cur.needs = s(); else if (id === 'SCDA') cur.code = b.subarray(p, p + n); else if (n >= 4) { if (id === 'SCFR') cur.hz = u(); else if (id === 'SCTI') cur.sec = u(); else if (id === 'SCD0') cur.d0 = u(); else if (id === 'SCAT') cur.at = u(); else if (id === 'SCTY') cur.type = u(); } p += n;
  }
  const ok = all.filter(o => o.code && !o.needs && !(o.type! & 4)); if (!ok.length) throw new Error(all.some(o => o.needs || o.type! & 4) ? 'This tune needs a separate player program that is not in the file' : 'This tune is damaged'); title = ok[0].name || album; by = ok[0].by ?? '';
  return { title, artist: by, songs: ok.length, names: ok.map(o => o.name), facts: { Collection: ok.length > 1 ? album : undefined, Machine: 'Atari ST' }, length: s => ok[s].sec || undefined, fade: 2, parts: ['Voice 1', 'Voice 2', 'Voice 3'], play: s => { const o = ok[s]; let c = o.code!; if (String.fromCharCode(...c.subarray(0, 4)) === 'ICE!') c = ice(c); return new St(c, o.d0 ?? s + 1, Math.max(10, Math.min(o.hz || 50, 2000)), o.at || undefined); } };
}
