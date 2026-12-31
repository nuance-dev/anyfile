import { draw, mix, need, tag, u16, beside, type Decode, type Dot } from './pix.ts';
import type { Bytes } from '../../core/types.ts';
/** GTIA makes 256 colours: a hue in the high half, a brightness in the low half. Angles follow the colour carrier. */
export const GTIA = (() => {
  const c = (v: number) => Math.round(255 * Math.max(0, Math.min(1, v)) ** .95);
  return Array.from({ length: 256 }, (_, i) => { const h = i >> 4, y = .02 + .98 * (i & 15) / 15, a = (-17 + (h - 1) * 24.6) * Math.PI / 180, s = h ? .27 : 0, u = s * Math.cos(a), v = s * Math.sin(a), Y = h ? .1 + y * .85 : y; return c(Y + .956 * u + .621 * v) << 16 | c(Y - .272 * u - .647 * v) << 8 | c(Y - 1.106 * u + 1.703 * v); });
})();
/** Everything below is measured in hi-res dots, 320 to a line, 40 bytes. */
const gr8 = (b: Bytes, o: number, back: number, lum: number): Dot => (x, y) => GTIA[b[o + y * 40 + (x >> 3)] >> 7 - (x & 7) & 1 ? back & 0xf0 | lum & 15 : back];
const gr15 = (b: Bytes, o: number, c: (y: number) => ArrayLike<number>): Dot => (x, y) => GTIA[c(y)[b[o + y * 40 + (x >> 3)] >> 6 - (x & 6) & 3]];
const nib = (b: Bytes, o: number, x: number, y: number) => { if (x < 0) return 0; const v = b[o + y * 40 + (x >> 3)]; return x & 4 ? v & 15 : v >> 4; };
const gr9 = (b: Bytes, o: number, hue = 0): Dot => (x, y) => GTIA[hue & 0xf0 | nib(b, o, x, y)];
const gr11 = (b: Bytes, o: number, lum = 6): Dot => (x, y) => { const h = nib(b, o, x, y); return GTIA[h ? h << 4 | lum : 0]; };
/** Nine registers; this mode sits half a dot to the right of the others. */
const gr10 = (b: Bytes, o: number, c: ArrayLike<number>, shift = 2): Dot => (x, y) => { const v = nib(b, o, x - shift, y); return GTIA[c[v < 9 ? v : v & 4 ? v & 7 : 8]]; };
const GREY10 = [0, 0, 2, 4, 6, 8, 10, 12, 14], INP = [0, 4, 8, 12];
const pic = (d: Dot, h = 192, tall = 1) => draw(320, h, d, 1, tall);
const four = (b: Bytes, o: number) => [b[o + 3], b[o], b[o + 1], b[o + 2]];

/** Runs and copies with six or fourteen bit lengths. */
function pack(b: Bytes, p: number, size: number): [Uint8Array, number] {
  const out = new Uint8Array(size); let o = 0; while (o < size && p < b.length) { const c = b[p++]; let n = c & 63; if (c & 64) n = n << 8 | b[p++]; if (!n) throw new Error('damaged'); if (c & 128) out.fill(b[p++], o, o += n); else { out.set(b.subarray(p, Math.min(b.length, p + Math.min(n, size - o))), o); p += n; o += n; } } return [out.subarray(0, o), p];
}
/** Champions' Interlace: four blocks, runs and copies counted from one, stored in columns; the first picture is split into even and odd lines. */
function cci(b: Bytes): Uint8Array {
  const out = new Uint8Array(16384), want = [3840, 3840, 7680, 1024], raw: Uint8Array[] = []; let p = 8;
  for (const size of want) { const end = p + 2 + u16(b, p), o = new Uint8Array(size); let n = 0; p += 4; while (p < end && p < b.length && n < size) { const c = b[p++], k = (c & 127) + 1; if (c & 128) o.fill(b[p++], n, n += k); else { o.set(b.subarray(p, Math.min(b.length, p + Math.min(k, size - n))), n); p += k; n += k; } } raw.push(o); p = end; }
  for (let x = 0; x < 40; x++) for (let y = 0; y < 192; y++) { out[y * 40 + x] = raw[y & 1][x * 96 + (y >> 1)]; out[7680 + y * 40 + x] = raw[2][x * 192 + y]; } out.set(raw[3], 15360); return out;
}

export const atari: Record<string, Decode> = {
  'atari-gr8': b => { need(b, 7680); const c = b.length === 7682 ? [b[7680], b[7681]] : [0, 14]; return pic(gr8(b, 0, c[0], c[1])); },
  'atari-gr7': b => { need(b, 3844); const c = four(b, 3840); return pic(gr15(b, 0, () => c), 96, 2); },
  'atari-gr9': b => { need(b, 7680); return pic(gr9(b, 0)); },
  'atari-gr10': b => { need(b, 7689); return pic(gr10(b, 0, b.subarray(7680, 7689), 0)); },
  'atari-gr11': b => { need(b, 7680); return pic(gr11(b, 0)); },
  'atari-rap': b => { need(b, 7681); return pic(gr9(b, 0, b[7680])); },
  'atari-mic': b => { need(b, 7680); const h = b.length >= 9600 ? 240 : 192, c = b.length >= h * 40 + 4 ? four(b, h * 40) : INP; return pic(gr15(b, 0, () => c), h); },
  'atari-kss': b => { need(b, 6404); const c = four(b, 6400); return pic(gr15(b, 0, () => c), 160); },
  'atari-graphics': b => { const m = b[0], c = b.subarray(1, 10); need(b, 7690); if (m === 8) return pic(gr8(b, 10, c[6], c[5])); if (m === 9) return pic(gr9(b, 10, c[8])); if (m === 10) return pic(gr10(b, 10, c, 0)); if (m === 11) return pic(gr11(b, 10, c[8] & 15 || 6)); if (m !== 15) throw new Error('unknown mode'); const k = [c[8], c[4], c[5], c[6]]; return pic(gr15(b, 10, () => k)); },
  'atari-apac': b => { need(b, 7680); return draw(80, 96, (x, y) => GTIA[nib(b, 0, x * 4, y * 2) << 4 | nib(b, 0, x * 4, y * 2 + 1)], 4, 2); },
  'atari-256': b => { need(b, 7680); return draw(80, 96, (x, y) => GTIA[nib(b, 0, x * 4, y) << 4 | nib(b, 3840, x * 4, y)], 4, 2); },
  'atari-hip': b => {
    let a = 0, z = 8000, c: ArrayLike<number> = GREY10; if (b[0] === 255 && b[1] === 255 && b.length >= 16012) { a = 6; z = 8012; } else if (b.length >= 16009) c = b.subarray(16000, 16009); need(b, z + 8000); const nine = (o: number) => { let n = 0; for (let i = o; i < o + 8000; i++) if (b[i] > 0x8f || (b[i] & 15) > 8) n++; return n; }; if (nine(z) > nine(a)) [a, z] = [z, a];   // either field may come first; only one of them can hold values above eight
    return pic(mix(gr10(b, z, c), gr9(b, a)), 200);
  },
  'atari-rip': b => {
    if (!tag(b, 'RIP')) throw new Error('not RIP'); if (b[9 - 1]) throw new Error('packed RIP'); const at = b[10] << 8 | b[11], h = b[14] << 8 | b[15]; let c = 0; for (let i = 17; i < at; i++) if (tag(b, 'CM:', i)) c = i + 3; if (!c || h > 240 || !h) throw new Error('bad RIP'); const n = 40 * h; need(b, at + 2 * n); const k = b.subarray(c, c + 9);
    if (b[7] === 0x20) return pic(mix(gr10(b, at, k), gr9(b, at + n)), h); throw new Error('another RIP mode');
  },
  'atari-tip': b => { if (!tag(b, 'TIP')) throw new Error('not TIP'); const w = b[5], h = b[6], row = w >> 2, s = row * h; if (!s) throw new Error('empty'); need(b, 9 + 3 * s); const g = (o: number, x: number, y: number) => { if (x < 0) return 0; const v = b[9 + o * s + y * row + (x >> 3)]; return x >> 2 & 1 ? v & 15 : v >> 4; }; return draw(w * 2, h, (x, y) => { const v9 = g(0, x, y), v10 = Math.min(8, g(1, x - 2, y)) * 2, hue = g(2, x, y); return GTIA[hue << 4 | Math.min(15, v9 + v10 >> 1)]; }, 1, 2); },
  'atari-cin': b => {
    if (tag(b, 'CIN 1.2 ')) b = cci(b); const h = b.length === 16004 ? 200 : 192, n = 40 * h; need(b, 2 * n); const row = [0, 0, 0, 0], c = (y: number) => { if (b.length === 16004) return b.subarray(16000); if (b.length >= 16384) { for (let i = 0; i < 4; i++) row[i] = b[15360 + i * 256 + y]; return row; } return INP; };
    return pic(mix(gr15(b, 0, c), gr11(b, n)), h);
  },
  'atari-vzi': b => { need(b, 16000); return pic(mix(gr9(b, 0), gr9(b, 8000)), 200); },
  'atari-inp': b => { need(b, 16004); const c = [b[16000], b[16001], b[16002], b[16003]]; return pic(mix(gr15(b, 0, () => c), gr15(b, 8000, () => c)), 200); },
  'atari-int95': b => { if (!tag(b, 'INT95a')) throw new Error('not INT95a'); const w = b[6], h = b[7]; if (w !== 40 || !h || h > 240) throw new Error('bad size'); need(b, 18 + 80 * h); const c = b.subarray(10, 14), d = b.subarray(14, 18); return pic(mix(gr15(b, 18, () => c), gr15(b, 18 + 40 * h, () => d)), h); },
  'atari-mcp': b => { need(b, 16008); const c = four(b, 16000), d = four(b, 16004); return pic(mix(gr15(b, 0, () => c), gr15(b, 8000, () => d)), 200); },
  'atari-mcpp': b => { need(b, 8008); const c = four(b, 8000), d = four(b, 8004); return pic(mix(gr15(b, 0, () => c), gr15(b, 4000, () => d)), 100, 2); },
  'atari-hpm': b => { need(b, 19203); const c = [b[19200], b[19201], b[19202], b[19202]], ink = gr8(b, 0, 0, 14), under = gr15(b, 9600, () => c); return pic((x, y) => ink(x, y) || under(x, y), 240); },
  'atari-koala': b => {
    if (b[0] !== 0xff || b[1] !== 0x80 || b[2] !== 0xc9 || b[3] !== 0xc7) throw new Error('not Micro Illustrator'); const type = b[7], c = [b[17], b[13], b[14], b[15]]; let p = b[4] + 1; const o = new Uint8Array(7680);
    if (type === 0) { o.set(b.subarray(p, p + 7680)); return pic(gr15(o, 0, () => c)); } let n = 0; const put = (v: number) => { if (n < 7680) { const k = n++; if (type === 2) o[k] = v; else { const col = Math.floor(k / 192), r = k % 192; o[(r < 96 ? r * 2 : (r - 96) * 2 + 1) * 40 + col] = v; } } };
    while (p < b.length && n < 7680) { const k = b[p++]; let m = k & 127; if (!m) { m = b[p] << 8 | b[p + 1]; p += 2; } if (!m) break; if (k & 128) while (m-- && p < b.length) put(b[p++]); else { const v = b[p++]; while (m--) put(v); } }
    return pic(gr15(o, 0, () => c));
  },
  'atari-xlpaint': b => {
    if (tag(b, 'XLPB')) { need(b, 15372); const c = four(b, 15364), d = four(b, 15368); return pic(mix(gr15(b, 4, y => y & 1 ? d : c), gr15(b, 7684, y => y & 1 ? c : d))); } if (tag(b, 'XLPM')) throw new Error('packed screens'); const [o, end] = pack(b, 4, 16000), h = end >= b.length && o.length === 16000 ? 200 : 192;
    const c = b.subarray(0, 4), f = [0, h].map(z => { const p = new Uint8Array(40 * h); for (let x = 0; x < 40; x++) for (let y = 0; y < h; y++) p[y * 40 + x] = o[x * h * 2 + z + y]; return p; });   // the two fields take turns, column by column
    return pic(mix(gr15(f[0], 0, () => c), gr15(f[1], 0, () => c)), h);
  },
  'atari-funwithart': b => {
    if (b[0] !== 254 || b[1] !== 254) throw new Error('not Fun with Art'); need(b, 7958); const rows: number[][] = []; let now = [b[2], b[3], b[4], b[5]], y = 0, p = 7960, next: number[] | null = null;
    // The display list marks lines that end in an interrupt; the interrupts are small programs at the end that load new colours.
    for (let l = 9; l < 220 && y < 192; l++) { const op = b[l]; if (op === 0x41) break; if ((op & 15) !== 14) continue; if (next) { now = next; next = null; } rows[y++] = now; if (op & 128 && b[p] === 0x48) { next = [...now]; let v = 0; for (p += 3; p < b.length && b[p] !== 0x20;) { if (b[p] === 0xa9) { v = b[p + 1]; p += 2; } else if (b[p] === 0x8d) { if (b[p + 2] === 0xd0) { const r = [1, 2, 3, -1, 0][b[p + 1] - 0x16]; if (r >= 0) next[r] = v; } p += 3; } else break; } p += 3; } if (op & 64) l += 2; }
    if (y < 192) throw new Error('damaged'); const at = new Uint8Array(7680); at.set(b.subarray(262, 262 + 4080)); at.set(b.subarray(262 + 4096, 262 + 7696), 4080); return pic(gr15(at, 0, r => rows[r]));
  },
  'atari-technicolor': async (b, i) => { const other = await beside(i, i.ext === 'lum' ? 'col' : 'lum'), l = i.ext === 'lum' ? b : other, c = i.ext === 'lum' ? other : b; if (!l) throw new Error('the brightness file is missing'); need(l, 4766); if (!c) return draw(80, 119, (x, y) => GTIA[nib(l, 6, x * 4, y)], 4, 2, { Color: 'In a second file (.col) that is not here' }); need(c, 4766); return draw(80, 119, (x, y) => GTIA[nib(c, 6, x * 4, y) << 4 | nib(l, 6, x * 4, y)], 4, 2); },
};
