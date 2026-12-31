// The letters of a pen plotter: one thin line, no fill. Shapes: Hershey simplex, drawn at the U.S. National Bureau of Standards, free to use.
import { type M, type Path, type Sheet, at, move, mul, SANS } from './draw.ts';
const ROMAN = `JZ
MWRFRT RRYQZR[SZRY
JZNFNM RVFVM
H]SBLb RYBRb RLOZO RKUYU
H\\PBP_ RTBT_ RYIWGTFPFMGKIKKLMMNOOUQWRXSYUYXWZT[P[MZKX
F^[FI[ RNFPHPJOLMMKMIKIIJGLFNFPGSHVHYG[F RWTUUTWTYV[X[ZZ[X[VYTWT
E_\\O\\N[MZMYNXPVUTXRZP[L[JZIYHWHUISJRQNRMSKSIRGPFNGMIMKNNPQUXWZY[[[\\Z\\Y
MWRHQGRFSGSIRKQL
KYVBTDRGPKOPOTPYR]T\`Vb
KYNBPDRGTKUPUTTYR]P\`Nb
JZRLRX RMOWU RWOMU
E_RIR[ RIR[R
NVSWRXQWRVSWSYQ[
E_IR[R
NVRVQWRXSWRV
G][BIb
H\\QFNGLJKOKRLWNZQ[S[VZXWYRYOXJVGSFQF
H\\NJPISFS[
H\\LKLJMHNGPFTFVGWHXJXLWNUQK[Y[
H\\MFXFRNUNWOXPYSYUXXVZS[P[MZLYKW
H\\UFKTZT RUFU[
H\\WFMFLOMNPMSMVNXPYSYUXXVZS[P[MZLYKW
H\\XIWGTFRFOGMJLOLTMXOZR[S[VZXXYUYTXQVOSNRNOOMQLT
H\\YFO[ RKFYF
H\\PFMGLILKMMONSOVPXRYTYWXYWZT[P[MZLYKWKTLRNPQOUNWMXKXIWGTFPF
H\\XMWPURRSQSNRLPKMKLLINGQFRFUGWIXMXRWWUZR[P[MZLX
NVROQPRQSPRO RRVQWRXSWRV
NVROQPRQSPRO RSWRXQWRVSWSYQ[
F^ZIJRZ[
E_IO[O RIU[U
F^JIZRJ[
I[LKLJMHNGPFTFVGWHXJXLWNVORQRT RRYQZR[SZRY
E\`WNVLTKQKOLNMMPMSNUPVSVUUVS RQKOMNPNSOUPV RWKVSVUXVZV\\T]Q]O\\L[JYHWGTFQFNGLHJJILHOHRIUJWLYNZQ[T[WZYYZX RXKWSWUXV
I[RFJ[ RRFZ[ RMTWT
G\\KFK[ RKFTFWGXHYJYLXNWOTP RKPTPWQXRYTYWXYWZT[K[
H]ZKYIWGUFQFOGMILKKNKSLVMXOZQ[U[WZYXZV
G\\KFK[ RKFRFUGWIXKYNYSXVWXUZR[K[
H[LFL[ RLFYF RLPTP RL[Y[
HZLFL[ RLFYF RLPTP
H]ZKYIWGUFQFOGMILKKNKSLVMXOZQ[U[WZYXZVZS RUSZS
G]KFK[ RYFY[ RKPYP
NVRFR[
JZVFVVUYTZR[P[NZMYLVLT
G\\KFK[ RYFKT RPOY[
HYLFL[ RL[X[
F^JFJ[ RJFR[ RZFR[ RZFZ[
G]KFK[ RKFY[ RYFY[
G]PFNGLIKKJNJSKVLXNZP[T[VZXXYVZSZNYKXIVGTFPF
G\\KFK[ RKFTFWGXHYJYMXOWPTQKQ
G]PFNGLIKKJNJSKVLXNZP[T[VZXXYVZSZNYKXIVGTFPF RSWY]
G\\KFK[ RKFTFWGXHYJYLXNWOTPKP RRPY[
H\\YIWGTFPFMGKIKKLMMNOOUQWRXSYUYXWZT[P[MZKX
JZRFR[ RKFYF
G]KFKULXNZQ[S[VZXXYUYF
I[JFR[ RZFR[
F^HFM[ RRFM[ RRFW[ R\\FW[
H\\KFY[ RYFK[
I[JFRPR[ RZFRP
H\\YFK[ RKFYF RK[Y[
KYOBOb RPBPb ROBVB RObVb
KYKFY^
KYTBTb RUBUb RNBUB RNbUb
JZRDJR RRDZR
I[Ib[b
NVSKQMQORPSORNQO
I\\XMX[ RXPVNTMQMONMPLSLUMXOZQ[T[VZXX
H[LFL[ RLPNNPMSMUNWPXSXUWXUZS[P[NZLX
I[XPVNTMQMONMPLSLUMXOZQ[T[VZXX
I\\XFX[ RXPVNTMQMONMPLSLUMXOZQ[T[VZXX
I[LSXSXQWOVNTMQMONMPLSLUMXOZQ[T[VZXX
MYWFUFSGRJR[ ROMVM
I\\XMX]W\`VaTbQbOa RXPVNTMQMONMPLSLUMXOZQ[T[VZXX
I\\MFM[ RMQPNRMUMWNXQX[
NVQFRGSFREQF RRMR[
MWRFSGTFSERF RSMS^RaPbNb
IZMFM[ RWMMW RQSX[
NVRFR[
CaGMG[ RGQJNLMOMQNRQR[ RRQUNWMZM\\N]Q][
I\\MMM[ RMQPNRMUMWNXQX[
I\\QMONMPLSLUMXOZQ[T[VZXXYUYSXPVNTMQM
H[LMLb RLPNNPMSMUNWPXSXUWXUZS[P[NZLX
I\\XMXb RXPVNTMQMONMPLSLUMXOZQ[T[VZXX
KXOMO[ ROSPPRNTMWM
J[XPWNTMQMNNMPNRPSUTWUXWXXWZT[Q[NZMX
MYRFRWSZU[W[ ROMVM
I\\MMMWNZP[S[UZXW RXMX[
JZLMR[ RXMR[
G]JMN[ RRMN[ RRMV[ RZMV[
J[MMX[ RXMM[
JZLMR[ RXMR[P_NaLbKb
J[XMM[ RMMXM RM[X[
KYTBRCQDPFPHQJRKSMSOQQ RRCQEQGRISJTLTNSPORSTTVTXSZR[Q]Q_Ra RQSSUSWRYQZP\\P^Q\`RaTb
NVRBRb
KYPBRCSDTFTHSJRKQMQOSQ RRCSESGRIQJPLPNQPURQTPVPXQZR[S]S_Ra RSSQUQWRYSZT\\T^S\`RaPb
F^IUISJPLONOPPTSVTXTZS[Q RISJQLPNPPQTTVUXUZT[Q[O
JZJFJ[K[KFLFL[M[MFNFN[O[OFPFP[Q[QFRFR[S[SFTFT[U[UFVFV[W[WFXFX[Y[YFZFZ[`;
/** One JHF glyph: pairs of letters around R, " R" lifts the pen. */
export function jhf(s: string): { l: number; r: number; runs: number[][] } { const v = (i: number) => s.charCodeAt(i) - 82, runs: number[][] = []; let c: number[] = []; for (let i = 2; i + 1 < s.length; i += 2) { if (s[i] === ' ' && s[i + 1] === 'R') { if (c.length) runs.push(c); c = []; } else c.push(v(i), -v(i + 1)); } if (c.length) runs.push(c); return { l: v(0), r: v(1), runs }; }

/** Capitals are 1 high and stand on y = 0. */
export interface Glyph { w: number; runs: number[][] }
const all = new Map<string, Glyph>();
const UP: Record<string, number[][]> = { '\u0300': [[-.14, .2, .06, 0]], '\u0301': [[.14, .2, -.06, 0]], '\u0302': [[-.18, 0, 0, .18, .18, 0]], '\u0303': [[-.2, .04, -.1, .13, .08, .05, .2, .14]], '\u0304': [[-.18, .08, .18, .08]], '\u0306': [[-.17, .16, -.08, .04, .08, .04, .17, .16]], '\u0307': [[0, .06, 0, .09]], '\u0308': [[-.13, .06, -.13, .09], [.13, .06, .13, .09]], '\u030a': [[0, 0, .08, .08, 0, .16, -.08, .08, 0, 0]], '\u030b': [[-.02, .2, -.14, 0], [.18, .2, .06, 0]], '\u030c': [[-.18, .18, 0, 0, .18, .18]] };
const ring = (x: number, y: number, r: number) => { const p: number[] = []; for (let i = 0; i <= 16; i++) p.push(x + r * Math.cos(i * Math.PI / 8), y + r * Math.sin(i * Math.PI / 8)); return p; };
function make() {
  ROMAN.split('\n').forEach((s, i) => { const g = jhf(s); all.set(String.fromCharCode(32 + i), { w: (g.r - g.l) / 21, runs: g.runs.map(r => r.map((v, k) => k & 1 ? (v + 9) / 21 : (v - g.l) / 21)) }); });
  const g = (c: string) => all.get(c)!, put = (c: string, w: number, runs: number[][]) => all.set(c, { w, runs }), small = (c: string, k: number, dy: number) => ({ w: g(c).w * k, runs: g(c).runs.map(r => r.map((v, i) => i & 1 ? v * k + dy : v * k)) });
  put('\u00b0', .55, [ring(.27, .84, .16)]); put('\u00b1', g('+').w, [[.2, .5, 1.04, .5], [.62, .16, .62, .92], [.2, 0, 1.04, 0]]); put('\u2300', 1.05, [ring(.52, .5, .4), [.14, 0, .9, 1]]); all.set('\u00d8', g('\u2300')); all.set('\u2205', g('\u2300')); all.set('\u00f8', { w: .9, runs: [ring(.45, .33, .33), [.12, -.05, .78, .71]] });
  put('\u00d7', 1, [[.2, .15, .8, .75], [.2, .75, .8, .15]]); put('\u00b7', .5, [[.25, .45, .25, .48]]); put('\u2022', .5, [ring(.25, .45, .12)]); all.set('\u00b2', small('2', .5, .5)); all.set('\u00b3', small('3', .5, .5)); all.set('\u00b9', small('1', .5, .5)); all.set('\u00a0', g(' '));
  put('\u2013', 1.1, [[.15, .43, .95, .43]]); put('\u2014', 1.5, [[.1, .43, 1.4, .43]]); for (const [a, b] of [['\u2018', "'"], ['\u2019', "'"], ['\u201c', '"'], ['\u201d', '"'], ['\u2032', "'"], ['\u2033', '"'], ['\u2212', '-'], ['\u00b4', "'"]]) all.set(a, g(b));
}
export function glyph(c: string): Glyph | undefined {
  if (!all.size) make(); const f = all.get(c); if (f) return f; const d = c.normalize('NFD'); if (d.length !== 2) return; const b = all.get(d[0] === 'i' && UP[d[1]] ? '\u0131' : d[0]) ?? all.get(d[0]), u = UP[d[1]]; if (!b) return; let g: Glyph;
  const tall = d[0] >= 'a' ? .72 : 1.06; if (u) g = { w: b.w, runs: [...(d[0] === 'i' ? [[b.w / 2, .667, b.w / 2, 0]] : b.runs), ...u.map(r => r.map((v, i) => i & 1 ? v + tall : v + b.w / 2))] };
  else if (d[1] === '\u0327' || d[1] === '\u0328') g = { w: b.w, runs: [...b.runs, [b.w / 2, 0, b.w / 2 + .06, -.1, b.w / 2, -.2, b.w / 2 - .1, -.2]] }; else return; all.set(c, g); return g;
}

// Widths of Arial, in thousandths of its size.
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
/** Wide letters of East Asia fill a whole square. */
export const wide = (c: string) => { const n = c.codePointAt(0)!; return n >= 0x1100 && (n <= 0x115f || (n >= 0x2e80 && n <= 0xa4cf) || (n >= 0xac00 && n <= 0xd7a3) || (n >= 0xf900 && n <= 0xfaff) || (n >= 0xfe30 && n <= 0xfe6f) || (n >= 0xff00 && n <= 0xff60) || (n >= 0xffe0 && n <= 0xffe6) || n >= 0x20000); };
export const em = (s: string, mono = false) => { let w = 0; for (const c of s) { const n = c.charCodeAt(0); w += wide(c) ? 1 : mono ? .6 : n >= 32 && n < 127 ? W[n - 32] / 1000 : n >= 0xff61 && n <= 0xff9f ? .5 : /\p{M}/u.test(c) ? 0 : .56; } return w; };

export interface Face { font: string | null; mono?: boolean; bold?: boolean; italic?: boolean }
/** Capital letters of Arial are .716 of its size. */
export const CAP = .716;
/** Width of a line when its capitals are 1 high. */
export function width(s: string, f: Face): number { if (f.font) return em(s, f.mono) / CAP; let w = 0; for (const c of s) w += glyph(c)?.w ?? em(c) / CAP; return w; }
/** Writes a line. m puts capitals of height 1 on the drawing. */
export function write(on: Sheet, s: string, m: M, f: Face, color: string, w = 0): number {
  const full = width(s, f); if (f.font) { const k = 1 / CAP; on.words({ s, m: mul(m, [k, 0, 0, k, 0, 0]), font: f.font, bold: f.bold, italic: f.italic, color }, em(s, f.mono)); return full; }
  let x = 0, rest = '', from = 0; const flush = () => { if (rest.trim()) on.words({ s: rest, m: mul(mul(m, move(from, 0)), [1 / CAP, 0, 0, 1 / CAP, 0, 0]), font: SANS, color }, em(rest)); rest = ''; }, p: Path = [];
  for (const c of s) { const g = glyph(c); if (g) { flush(); for (const r of g.runs) { for (let i = 0; i < r.length; i += 2) { const [X, Y] = at(m, r[i] + x, r[i + 1]); p.push(i ? 1 : 0, X, Y); } if (r.length === 2) { const [X, Y] = at(m, r[0] + x, r[1]); p.push(1, X, Y); } } x += g.w; } else { if (!rest) from = x; rest += c; x += em(c) / CAP; } }
  flush(); if (p.length) on.line(p, color, w); return full;
}
