// Plays AHX and HivelyTracker songs. The synth follows the HivelyTracker replayer, copyright 2006-2018 its author, BSD 3-Clause (notice in scripts/licences/ported.txt).
import type { Bytes, Opened } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';
import { Roll, hex, noteName, sheet } from './roll.ts';

const BLOCK = 0xfc + 0xfc + 0x80 * 0x1f + 0x80 + 3 * 0x280, TRI = BLOCK * 31, SAW = TRI + 0xfc, SQR = SAW + 0xfc, NOISE = SQR + 0x80 * 0x20, HIGH = NOISE + 0x780, LONG = 0x280 << 16, RATE = 44100;
const OFFS = [0, 4, 12, 28, 60, 124], VIB = [0, 24, 49, 74, 97, 120, 141, 161, 180, 197, 212, 224, 235, 244, 250, 253, 255, 253, 250, 244, 235, 224, 212, 197, 180, 161, 141, 120, 97, 74, 49, 24]; for (let i = 0; i < 32; i++) VIB.push(-VIB[i]);
const PERIOD = [0, 3424, 3232, 3048, 2880, 2712, 2560, 2416, 2280, 2152, 2032, 1920, 1812, 1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016, 960, 906, 856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453, 428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226, 214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113];
const PANL = Array.from({ length: 256 }, (_, i) => i === 255 ? 0 : Math.trunc(Math.sin(Math.PI / 2 + i * Math.PI / 512) * 255)), PANR = Array.from({ length: 256 }, (_, i) => Math.trunc(Math.sin(i * Math.PI / 512) * 255));

let table: Int8Array | null = null;
function waves(): Int8Array {
  if (table) return table; const w = new Int8Array(HIGH + BLOCK * 31); let p = TRI;
  for (let len = 4; len <= 0x80; len *= 2) { const q = len >> 2, d = 128 / q; let v = 0; const s = p; for (let i = 0; i < q; i++, v += d) w[p++] = v; w[p++] = 0x7f; v = 128; if (q !== 1) for (let i = 0; i < q - 1; i++) { v -= d; w[p++] = v; } for (let i = 0; i < q * 2; i++) { const c = w[s + i]; w[p++] = c === 0x7f ? -128 : -c; } }
  for (let len = 4; len <= 0x80; len *= 2) { const add = Math.trunc(256 / (len - 1)); for (let i = 0; i < len; i++) w[p++] = -128 + add * i; }
  for (let i = 1; i <= 0x20; i++) { for (let j = 0; j < (0x40 - i) * 2; j++) w[p++] = -128; for (let j = 0; j < i * 2; j++) w[p++] = 0x7f; }
  let a = 0x41595321; for (let i = 0; i < 0x780; i++) { w[p++] = a & 0x100 ? 0x7f : a; a = (a >>> 5) | (a << 27); a = (a & ~0xff) | ((a & 0xff) ^ 0x9a); let bx = a & 0xffff; a = (a << 2) | (a >>> 30); let ax = a & 0xffff; bx = (bx + ax) & 0xffff; ax ^= bx; a = (a & ~0xffff) | ax; a = (a >>> 3) | (a << 29); }
  // Every wave again, through 31 settings of a low and a high pass filter.
  const lens = [4, 8, 16, 32, 64, 128, 4, 8, 16, 32, 64, 128, ...new Array(32).fill(128), 0x780], clip = (x: number) => x > 127 ? 127 : x < -128 ? -128 : x; let lo = 0, hi = HIGH;
  for (let k = 0; k < 31; k++) { const f = (8 + k * 3) * 1.25 / 100; let s = TRI; for (const len of lens) { let mid = 0, low = 0; for (let pass = 0; pass < 2; pass++) for (let i = 0; i < len; i++) { const high = clip(w[s + i] - mid - low); mid = clip(mid + high * f); low = clip(low + mid * f); if (pass) { w[lo++] = low; w[hi++] = high; } } s += len; } }
  return table = w;
}

interface Perf { fx: number[]; par: number[]; wave: number; fixed: number; note: number }
interface Ins { name: string; vol: number; wl: number; fSpeed: number; env: number[]; fLow: number; fHigh: number; vDelay: number; vDepth: number; vSpeed: number; cut: number; cutRel: number; sLow: number; sHigh: number; sSpeed: number; speed: number; list: Perf[] }
interface Tune { hvl: boolean; version: number; name: string; ins: (Ins | null)[]; channels: number; pos: { track: number; tr: number }[][]; restart: number; mult: number; rows: number; tracks: Uint8Array[]; songs: number; gain: number; pan: number }

function read(b: Bytes): Tune {
  const hvl = b[0] === 0x48, r = new Reader(b, false, 4), version = b[3]; if (version > (hvl ? 1 : 2)) throw new Error('This song is from a newer tracker'); let at = r.u16(); const flags = r.u16(), posn = flags & 0xfff, x = r.u16(), rows = r.u8(), trkn = r.u8(), insn = r.u8(), songs = r.u8(), channels = hvl ? (x >> 10) + 4 : 4, gain = hvl ? (r.u8() << 8) / 100 | 0 : 194, pan = hvl ? Math.min(4, r.u8()) : 2;
  if (!posn || posn > 1000 || !rows || rows > 64 || insn > 64 || channels > 16) throw new Error('This song is damaged'); r.skip(songs * 2);
  const pos = Array.from({ length: posn }, () => Array.from({ length: channels }, () => ({ track: r.u8(), tr: r.i8() }))), tracks: Uint8Array[] = Array.from({ length: 256 }, () => new Uint8Array(rows * 6));
  for (let i = flags & 0x8000 ? 1 : 0; i <= trkn; i++) for (let j = 0; j < rows; j++) { const o = j * 6, t = tracks[i]; if (hvl) { const n = r.u8(); if (n === 0x3f) continue; t[o] = n; t[o + 1] = r.u8(); const f = r.u8(); t[o + 2] = f >> 4; t[o + 3] = r.u8(); t[o + 4] = f & 15; t[o + 5] = r.u8(); } else { const p = r.u8(), q = r.u8(); t[o] = p >> 2; t[o + 1] = (p & 3) << 4 | q >> 4; t[o + 2] = q & 15; t[o + 3] = r.u8(); } if (t[o] > 60) t[o] = 0; }
  const label = () => { if (at >= b.length) return ''; let e = b.indexOf(0, at); if (e < 0) e = b.length; let s = ''; for (let i = at; i < Math.min(e, at + 128); i++) s += String.fromCharCode(b[i]); at = e + 1; return s; }, name = label(), ins: (Ins | null)[] = [null];
  for (let i = 1; i <= insn; i++) {
    const h = r.bytes(22), list: Perf[] = []; for (let j = 0; j < h[21]; j++) {
      if (hvl) { const q = r.bytes(5); list.push({ fx: [q[0] & 15, q[1] >> 3 & 15], wave: q[1] & 7, fixed: q[2] >> 6 & 1, note: q[2] & 63, par: [q[3], q[4]] }); }
      else { const q = r.bytes(4), up = (n: number) => n === 6 ? 12 : n === 7 ? 15 : n, k = up(q[0] >> 5 & 7), l = up(q[0] >> 2 & 7), par = [q[2], q[3]]; if (!version) { if (l === 4) par[0] &= 15; if (k === 4) par[1] &= 15; } list.push({ fx: [l, k], wave: q[0] << 1 & 6 | q[1] >> 7, fixed: q[1] >> 6 & 1, note: q[1] & 63, par }); }
    }
    ins.push({ name: label(), vol: h[0], wl: Math.min(5, h[1] & 7), fSpeed: h[1] >> 3 & 31 | h[12] >> 2 & 32, env: [h[2], h[3], h[4], h[5], h[6], h[7], h[8]], fLow: h[12] & 127, vDelay: h[13], cut: h[14] >> 4 & 7, cutRel: h[14] >> 7, vDepth: h[14] & 15, vSpeed: h[15], sLow: h[16], sHigh: h[17], sSpeed: h[18], fHigh: h[19] & 63, speed: h[20], list });
  }
  return { hvl, version, name, ins, channels, pos, restart: Math.min(posn - 1, hvl ? x & 0x3ff : x), mult: (flags >> 13 & 3) + 1, rows, tracks, songs, gain, pan };
}

class Voice {
  track = 0; next = 0; tr = 0; over = 1000; adsr = 0; aF = 0; aV = 0; dF = 0; dV = 0; sF = 0; rF = 0; rV = 0; ins: Ins | null = null; at = 0; delta = 1; iPer = 0; tPer = 0; vPer = 0; wl = 0; max = 0; sub = 0; newWave = false; wave = 0; plant = false; vol = 0; plantSq = false; ignSq = false; fixed = 0; up = 0; down = 0; cut = 0; cutRel = 0; cutRelF = 0;
  slide = false; slSpeed = 0; slPer = 0; slLim = 0; slWith = false; pSpeed = 0; pPer = 0; pOn = false; vDelay = 0; vSpeed = 0; vCur = 0; vDepth = 0; sqOn = 0; sqInit = 0; sqWait = 0; sqLo = 0; sqHi = 0; sqPos = 0; sqSign = 0; sqIn = false; fOn = 0; fInit = 0; fWait = 0; fSpeed = 0; fHi = 0; fLo = 0; fPos = 0; fSign = 0; fIn = false; ignF = 0;
  cur = 0; pf = 0; wait = 0; list: Perf[] | null = null; src: Int8Array = EMPTY; srcAt = 0; delayOn = false; cutOn = false; delayWait = 0; cutWait = 0; aPer = 0x71; aVol = 0; rnd = 0x280; sq = new Int8Array(0x80); buf = new Int8Array(0x282); pan = 128; setPan = 128; master = 0x40;
  ring = false; rAt = 0; rDelta = 1; rPlant = false; rBase = 0; rPer = 0x71; rNew = false; rWave = 0; rFixed = false; rSrc = -1; rBuf = new Int8Array(0x282); heard = -1; insNo = 0;
}
const EMPTY = new Int8Array(0x282), div = (a: number, b: number) => Math.trunc(a / b);

export function hively(bytes: Bytes): Opened {
  const ht = read(bytes), W = waves(), V = Array.from({ length: ht.channels }, () => new Voice()), left = [128, 96, 64, 32, 0][ht.pan], right = [128, 160, 193, 225, 255][ht.pan]; V.forEach((v, i) => { v.pan = v.setPan = i % 4 === 1 || i % 4 === 2 ? right : left; });
  let tempo = 6, posNr = 0, noteNr = 0, posJump = 0, jumpNote = 0, brk = false, waitF = 0, getNew = true, ended = false;
  const cmd1 = (v: Voice, fx: number, p: number) => {
    if (fx === 0) { if ((p & 15) > 0 && (p & 15) <= 9) posJump = p & 15; }
    else if (fx === 5 || fx === 10) { v.down = p & 15; v.up = p >> 4; }
    else if (fx === 7) v.pan = v.setPan = (p > 127 ? p - 256 : p) + 128;
    else if (fx === 11) { posJump = posJump * 100 + (p & 15) + (p >> 4) * 10; brk = true; if (posJump <= posNr) ended = true; }
    else if (fx === 13) { posJump = posNr + 1; jumpNote = (p & 15) + (p >> 4) * 10; brk = true; if (jumpNote > ht.rows) jumpNote = 0; }
    else if (fx === 14 && p >> 4 === 12) { if ((p & 15) < tempo && (v.cutWait = p & 15)) { v.cutOn = true; v.cutRel = 0; } }
    else if (fx === 15) { tempo = p; if (!p) ended = true; }
  };
  const cmd2 = (v: Voice, fx: number, p: number, note: number) => {
    if (fx === 9) { v.sqPos = p >> (5 - v.wl); v.ignSq = true; }
    else if (fx === 3 || fx === 5) { if (fx === 3 && p) v.slSpeed = p; if (note) { const d = PERIOD[v.tPer] - PERIOD[note]; if (d + v.slPer) v.slLim = -d; } v.slide = v.slWith = true; return 0; }
    return note;
  };
  const cmd3 = (v: Voice, fx: number, p: number) => {
    if (fx === 1 || fx === 2) { v.slSpeed = fx === 1 ? -p : p; v.slide = true; v.slWith = false; }
    else if (fx === 4) { if (p === 0 || p === 0x40 || p > 0x7f) return; if (p < 0x40) v.ignF = p; else v.fPos = p - 0x40; }
    else if (fx === 12) { if (p <= 0x40) v.max = p; else if ((p -= 0x50) >= 0) { if (p <= 0x40) for (const o of V) o.master = p; else if ((p -= 0x50) >= 0 && p <= 0x40) v.master = p; } }
    else if (fx === 14) { const n = p & 15, k = p >> 4; if (k === 1) { v.slPer -= n; v.plant = true; } else if (k === 2) { v.slPer += n; v.plant = true; } else if (k === 4) v.vDepth = n; else if (k === 10) v.max = Math.min(0x40, v.max + n); else if (k === 11) v.max = Math.max(0, v.max - n); else if (k === 15 && ht.version >= 1 && n === 1) v.over = v.tr; }
  };
  const step = (v: Voice, i: number) => {
    v.up = v.down = 0; const t = ht.tracks[ht.pos[posNr][i].track], o = noteNr * 6; let note = t[o]; const ins = t[o + 1], f = t[o + 2], fp = t[o + 3], g = t[o + 4], gp = t[o + 5]; let done = false;
    const late = (fx: number, p: number) => { if (fx !== 14 || p >> 4 !== 13) return false; if (v.delayOn) { v.delayOn = false; done = true; return false; } if ((p & 15) < tempo && (v.delayWait = p & 15)) { v.delayOn = true; return true; } return false; };
    if (late(f, fp) || (!done && late(g, gp))) return; if (note) v.over = 1000; cmd1(v, f, fp); cmd1(v, g, gp); const I = ins ? ht.ins[ins] : null;
    if (I) {
      v.insNo = ins; v.pan = v.setPan; v.slSpeed = v.slPer = v.slLim = 0; v.sub = 0x40; v.adsr = 0; v.ins = I; v.at = 0; const e = I.env; v.aF = e[0]; v.aV = v.aF ? div(e[1] * 256, v.aF) : e[1] * 256; v.dF = e[2]; v.dV = v.dF ? div((e[3] - e[1]) * 256, v.dF) : e[3] * 256; v.sF = e[4]; v.rF = e[5]; v.rV = v.rF ? div((e[6] - e[3]) * 256, v.rF) : e[6] * 256;
      v.wl = I.wl; v.max = I.vol; v.vCur = 0; v.vDelay = I.vDelay; v.vDepth = I.vDepth; v.vSpeed = I.vSpeed; v.vPer = 0; v.cutRel = I.cutRel; v.cut = I.cut; v.ignSq = v.sqIn = false; v.sqWait = v.sqOn = 0; const a = I.sLow >> (5 - v.wl), b = I.sHigh >> (5 - v.wl); v.sqLo = Math.min(a, b); v.sqHi = Math.max(a, b);
      v.ignF = v.fWait = v.fOn = 0; v.fIn = false; v.fSpeed = I.fSpeed; v.fLo = Math.min(I.fLow, I.fHigh); v.fHi = Math.max(I.fLow, I.fHigh); v.fPos = 32; v.wait = v.cur = 0; v.pf = I.speed; v.list = I.list; v.ring = false; v.rSrc = -1; v.rAt = 0; v.rPlant = v.rNew = false;
    }
    v.slide = false; note = cmd2(v, f, fp, note); note = cmd2(v, g, gp, note); if (note) { v.tPer = note; v.plant = true; } cmd3(v, f, fp); cmd3(v, g, gp); if (note && I) v.heard = 1;
  };
  const perf = (v: Voice, fx: number, p: number) => {
    if (fx === 0) { if (p > 0 && p < 0x40) { if (v.ignF) { v.fPos = v.ignF; v.ignF = 0; } else v.fPos = p; v.newWave = true; } }
    else if (fx === 1 || fx === 2) { v.pSpeed = fx === 1 ? p : -p; v.pOn = true; }
    else if (fx === 3) { if (!v.ignSq) v.sqPos = p >> (5 - v.wl); else v.ignSq = false; }
    else if (fx === 4) { if (!p || p & 15) { v.sqInit = v.sqOn ^= 1; v.sqSign = (p & 15) === 15 ? -1 : 1; } if (p & 0xf0) { v.fInit = v.fOn ^= 1; v.fSign = (p & 0xf0) === 0xf0 ? -1 : 1; } }
    else if (fx === 5) v.cur = p;
    else if (fx === 7 || fx === 8) { if (p >= 1 && p <= 0x3c) { v.rBase = p; v.rFixed = true; } else if (p >= 0x81 && p <= 0xbc) { v.rBase = p - 0x80; v.rFixed = false; } else { v.rBase = 0; v.rFixed = v.rNew = v.ring = false; v.rSrc = -1; return; } v.rWave = fx - 7; v.rNew = v.rPlant = true; }
    else if (fx === 9) v.pan = (p > 127 ? p - 256 : p) + 128;
    else if (fx === 12) { if (p <= 0x40) v.max = p; else if ((p -= 0x50) >= 0) { if (p <= 0x40) v.sub = p; else if ((p -= 0x50) >= 0 && p <= 0x40) v.master = p; } }
    else if (fx === 15) v.pf = v.wait = p;
  };
  const pitch = (v: Voice, base: number, fixed: boolean) => { let n = base; if (!fixed) n += (v.over !== 1000 ? v.over : v.tr) + v.tPer - 1; let p = PERIOD[Math.max(0, Math.min(60, n))]; if (!fixed) p += v.slPer; return Math.max(0x71, Math.min(0xd60, p + v.pPer + v.vPer)); };
  const frame = (v: Voice, i: number) => {
    if (v.delayOn) { if (v.delayWait <= 0) step(v, i); else v.delayWait--; }
    if (v.cut) { const n = noteNr + 1 < ht.rows ? ht.tracks[v.track][(noteNr + 1) * 6 + 1] : ht.tracks[v.next][1]; if (n) { const d = Math.max(0, tempo - v.cut); if (!v.cutOn) { v.cutOn = true; v.cutWait = d; v.cutRelF = tempo - d; } else v.cut = 0; } }
    if (v.cutOn) { if (v.cutWait <= 0) { v.cutOn = false; if (v.cutRel && v.ins && v.cutRelF) { v.rV = div(-(v.adsr - (v.ins.env[6] << 8)), v.cutRelF); v.rF = v.cutRelF; v.aF = v.dF = v.sF = 0; } else v.max = 0; } else v.cutWait--; }
    const e = v.ins?.env ?? [0, 0, 0, 0, 0, 0, 0]; if (v.aF) { v.adsr += v.aV; if (--v.aF <= 0) v.adsr = e[1] << 8; } else if (v.dF) { v.adsr += v.dV; if (--v.dF <= 0) v.adsr = e[3] << 8; } else if (v.sF) v.sF--; else if (v.rF) { v.adsr += v.rV; if (--v.rF <= 0) v.adsr = e[6] << 8; }
    v.max = Math.max(0, Math.min(0x40, v.max + v.up - v.down));
    if (v.slide) { if (v.slWith) { const d = v.slPer - v.slLim, s = d > 0 ? -v.slSpeed : v.slSpeed; if (d) { v.slPer = ((d + s) ^ d) >= 0 ? v.slPer + s : v.slLim; v.plant = true; } } else { v.slPer += v.slSpeed; v.plant = true; } }
    if (v.vDepth) { if (v.vDelay <= 0) { v.vPer = VIB[v.vCur] * v.vDepth >> 7; v.plant = true; v.vCur = v.vCur + v.vSpeed & 63; } else v.vDelay--; }
    if (v.list) {
      if (v.ins && v.cur < v.list.length) { const over = v.wait === 128; v.wait--; if (over || (v.wait << 24 >> 24) <= 0) { const q = v.list[v.cur++]; v.wait = v.pf; if (q.wave) { v.wave = Math.min(3, q.wave - 1); v.newWave = true; v.pSpeed = v.pPer = 0; } v.pOn = false; perf(v, q.fx[0], q.par[0]); perf(v, q.fx[1], q.par[1]); if (q.note) { v.iPer = q.note; v.plant = true; v.fixed = q.fixed; } } }
      else if (v.wait) v.wait--; else v.pSpeed = 0;
    }
    if (v.pOn) { v.pPer -= v.pSpeed; if (v.pPer) v.plant = true; }
    if (v.wave === 2 && v.sqOn && --v.sqWait <= 0) { let d = v.sqPos; if (v.sqInit) { v.sqInit = 0; if (d <= v.sqLo) { v.sqIn = true; v.sqSign = 1; } else if (d >= v.sqHi) { v.sqIn = true; v.sqSign = -1; } } if (v.sqLo === d || v.sqHi === d) { if (v.sqIn) v.sqIn = false; else v.sqSign = -v.sqSign; } d += v.sqSign; v.sqPos = d; v.plantSq = true; v.sqWait = v.ins?.sSpeed ?? 1; }
    if (v.fOn && --v.fWait <= 0) { let d = v.fPos; if (v.fInit) { v.fInit = 0; if (d <= v.fLo) { v.fIn = true; v.fSign = 1; } else if (d >= v.fHi) { v.fIn = true; v.fSign = -1; } } for (let k = v.fSpeed < 4 ? 5 - v.fSpeed : 1; k > 0; k--) { if (v.fLo === d || v.fHi === d) { if (v.fIn) v.fIn = false; else v.fSign = -v.fSign; } d += v.fSign; } v.fPos = Math.max(1, Math.min(63, d)); v.newWave = true; v.fWait = Math.max(1, v.fSpeed - 3); }
    const shift = (Math.max(1, Math.min(63, v.fPos || 32)) - 32) * BLOCK;
    if (v.wave === 2 || v.plantSq) { let x = v.sqPos << (5 - v.wl), p = SQR + shift; if (x > 0x20) x = 0x40 - x; if (x > 0) p += (x - 1) << 7; const d = 32 >> v.wl; for (let k = 0; k < 4 << v.wl; k++, p += d) v.sq[k] = W[p]; v.newWave = true; v.wave = 2; v.plantSq = false; }
    if (v.wave === 3) v.newWave = true; if (v.rNew) v.rSrc = (v.rWave ? SAW : TRI) + OFFS[v.wl];
    if (v.newWave) { if (v.wave === 2) { v.src = v.sq; v.srcAt = 0; } else { v.src = W; v.srcAt = shift + (v.wave === 3 ? NOISE + (v.rnd & 0x4ff & ~1) : (v.wave ? SAW : TRI) + OFFS[v.wl]); if (v.wave === 3) { v.rnd = v.rnd + 2239384 | 0; v.rnd = (((v.rnd >> 8 | v.rnd << 24) + 782323 | 0) ^ 75) - 6735 | 0; } } }
    if (v.rSrc >= 0) v.rPer = pitch(v, v.rBase, v.rFixed); v.aPer = pitch(v, v.iPer, !!v.fixed); v.aVol = ((((v.adsr >> 8) * v.max >> 6) * v.sub >> 6) * v.master) >> 6;
  };
  const speed = (per: number) => { let d = Math.trunc(3546897 * 65536 / per / RATE); if (d > LONG) d -= LONG; return d || 1; }, loop = (to: Int8Array, from: Int8Array, at: number, n: number) => { for (let i = 0; i < 0x280; i++) to[i] = from[at + i % n]; to[0x280] = to[0]; };
  const sound = (v: Voice) => { v.vol = v.aVol; if (v.plant) { v.plant = false; v.delta = speed(v.aPer); } if (v.newWave) loop(v.buf, v.src, v.srcAt, v.wave === 3 ? 0x280 : 4 << v.wl); if (v.rPlant) { v.rPlant = false; v.rDelta = speed(v.rPer); } if (v.rNew) { loop(v.rBuf, W, v.rSrc, 4 << v.wl); v.ring = true; } };

  const roll = new Roll(), per = Math.floor(RATE / 50 / ht.mult), MOST = Math.floor(600 * RATE / per); let L = new Float32Array(per * 6000), R = new Float32Array(per * 6000), n = 0, ticks = 0; const order: number[] = [];
  while (!ended && ticks++ < MOST) {
    if (!waitF) { if (getNew) { if (!order.includes(posNr)) order.push(posNr); const nx = posNr + 1 === ht.pos.length ? 0 : posNr + 1; V.forEach((v, i) => { v.track = ht.pos[posNr][i].track; v.tr = ht.pos[posNr][i].tr; v.next = ht.pos[nx][i].track; }); getNew = false; } V.forEach(step); waitF = tempo || 1; }
    V.forEach(frame);
    if (--waitF === 0) { if (!brk && ++noteNr >= ht.rows) { posJump = posNr + 1; jumpNote = 0; brk = true; } if (brk) { brk = false; posNr = posJump; noteNr = jumpNote >= ht.rows ? 0 : jumpNote; if (posNr >= ht.pos.length) { ended = true; posNr = ht.restart; } jumpNote = posJump = 0; getNew = true; } }
    if (n + per > L.length) { const a = new Float32Array(L.length * 2), b = new Float32Array(L.length * 2); a.set(L); b.set(R); L = a; R = b; }
    const t = n / RATE; V.forEach((v, i) => {
      sound(v); if (v.heard >= 0 && v.heard-- === 0) { const f = 3546897 / v.aPer / (4 << v.wl); roll.on(i, Math.max(0, t - per / RATE), Math.round(69 + 12 * Math.log2(f / 440)), v.vol / 64, v.insNo, v.ins?.name.trim() || `Instrument ${v.insNo}`, v.wave === 3); } else if (v.heard < 0 && !v.vol) roll.off(i, t);
      const pl = PANL[v.pan] * v.vol / 128, pr = PANR[v.pan] * v.vol / 128, g = ht.gain / 256 / 32768; let p = v.at, q = v.rAt; const s = v.buf, d = v.delta, z = v.rBuf, rd = v.rDelta;
      if (v.vol || v.ring) for (let k = n; k < n + per; k++) { if (p >= LONG) p -= LONG; let a = s[p >> 16]; if (v.ring) { if (q >= LONG) q -= LONG; a = a * z[q >> 16] >> 7; q += rd; } a *= g; L[k] += a * pl; R[k] += a * pr; p += d; } else p = (p + d * per) % LONG;
      v.at = p; v.rAt = q;
    });
    n += per;
  }
  const left_ = L.slice(0, n), right_ = R.slice(0, n); let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(left_[i]), Math.abs(right_[i])); if (top > 1) for (const c of [left_, right_]) for (let i = 0; i < n; i++) c[i] /= top; if (!n) throw new Error('This song is empty');
  const also: Opened['also'] = [], notes = top ? roll.view(n / RATE) : null; if (notes) also.push({ name: 'Notes', view: notes });
  const fx = (a: number, b: number) => a || b ? hex(a, 1) + hex(b) : '...', pat = sheet(ht.pos.length, () => ht.rows, V.map((_, i) => `Channel ${i + 1}`), (o, c, r) => { const { track, tr } = ht.pos[o][c], t = ht.tracks[track], k = r * 6, m = t[k] ? t[k] + tr + 23 : -1; return `${m < 0 ? '---' : noteName(m)} ${t[k + 1] ? hex(t[k + 1]) : '..'} ${fx(t[k + 2], t[k + 3])}${ht.hvl ? ` ${fx(t[k + 4], t[k + 5])}` : ''}`; }, o => `Position ${o + 1}`); if (pat) also.push({ name: 'Patterns', view: pat });
  const names = ht.ins.slice(1).map((x, i) => `${String(i + 1).padStart(2, '0')}  ${x!.name}`), words = names.some(s => s.length > 4) ? names.join('\n').replace(/(\n\d+ +)+$/, '') : ''; if (words) also.push({ name: 'Words', view: { kind: 'text', text: words + '\n', wrap: true } });
  return { view: { kind: 'audio', rate: RATE, channels: [left_, right_], title: ht.name.trim() || undefined }, also, facts: { Channels: ht.channels, Instruments: ht.ins.length - 1, Songs: ht.songs ? `${ht.songs + 1}, this is the first` : undefined, Plays: ended ? undefined : 'The first ten minutes' } };
}
