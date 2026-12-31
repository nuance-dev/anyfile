import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { bad, char, clean, type Dots, type Page, pixels, plain, Reader, table } from './kit.ts';

const OT1 = [...'ΓΔΘΛΞΠΣΥΦΨΩ', 0xfb00, 0xfb01, 0xfb02, 0xfb03, 0xfb04, ...'ıȷ`´ˇ˘¯˚¸ßæœøÆŒØ', 0x337], OML = [...'ΓΔΘΛΞΠΣΥΦΨΩαβγδϵζηθικλμνξπρστυϕχψωεϑϖϱςφ'], num = (l: (string | number)[]) => l.map(x => typeof x === 'number' ? x : x.codePointAt(0)!), T1 = num(OT1), TM = num(OML);
/** Which letters sit where: old TeX fonts have their own order, told by the font's name. */
export function texPage(name: string, scheme = ''): Page {
  const n = name.toLowerCase(); if (/math italic/i.test(scheme) || /^(cmmi|cmmib|eurm|eurb)/.test(n)) return c => c < TM.length ? TM[c] : c >= 65 && c <= 90 || c >= 97 && c <= 122 ? c : undefined;
  if (/math|graphic|symbol|logo/i.test(scheme) || /^(cmsy|cmbsy|cmex|msam|msbm|line|lcircle|circle|logo|manfnt|gray|black|slant|stmary|wasy)/.test(n)) return c => c >= 65 && c <= 90 && !/ex\d/.test(n) ? c : undefined;
  if (/latin 1|cork|\bT1\b/i.test(scheme) || /^(ec|tc|dc)[a-z]+\d+/.test(n)) return plain; return c => c < T1.length ? T1[c] : c === 34 ? 0x201d : c === 39 ? 0x2019 : c === 60 ? 0xa1 : c === 62 ? 0xbf : c === 92 ? 0x201c : c === 94 ? 0x2c6 : c === 95 ? 0x2d9 : c === 96 ? 0x2018 : c === 123 ? 0x2013 : c === 124 ? 0x2014 : c === 125 ? 0x2dd : c === 126 ? 0x2dc : c === 127 ? 0xa8 : plain(c);
}
const scheme = async (i: Input) => { const t = await i.sibling(i.name.replace(/\.[^.]+$/, '.tfm')).catch(() => null); return t && t.length > 40 && t[24 + 8] < 40 ? clean(new TextDecoder('latin1').decode(t.subarray(33, 33 + t[32]))) : ''; };
const place = (gs: (Dots & { hx: number; hy: number })[]) => { let up = 0, low = 0; for (const g of gs) if (g.h) { up = Math.max(up, g.hy); low = Math.max(low, g.h - g.hy); } for (const g of gs) { g.x = -g.hx; g.top = up - g.hy; } return Math.max(1, up + low); };

export async function pk(i: Input): Promise<Opened> {
  const b = i.bytes, r = new Reader(b, false); if (r.u8() !== 247 || r.u8() !== 89) bad('This is not a TeX bitmap font.'); const note = clean(r.str(r.u8())), size = r.u32() / 2 ** 20; r.skip(4); const hppp = r.u32() / 65536; r.skip(4); const page = texPage(i.name, await scheme(i)), out: (Dots & { hx: number; hy: number })[] = []; let room = 1 << 25;
  for (;;) {
    if (r.end) break; const f = r.u8(); if (f === 245) break; if (f >= 240) { if (f < 244) { let n = 0; for (let k = f - 240; k >= 0; k--) n = n * 256 + r.u8(); r.skip(n); } else if (f === 244) r.skip(4); else if (f !== 246) bad('This font is damaged.'); continue; }
    const dyn = f >> 4; let black = !!(f & 8), len: number, cc: number, dm: number, w: number, h: number, hx: number, hy: number, end: number; const long = f & 7;
    if (long === 7) { len = r.u32(); cc = r.u32(); end = r.pos + len; r.skip(4); dm = r.u32() / 65536; r.skip(4); w = r.u32(); h = r.u32(); hx = r.i32(); hy = r.i32(); }
    else if (long > 3) { len = (long & 3) * 65536 + r.u16(); cc = r.u8(); end = r.pos + len; r.skip(3); dm = r.u16(); w = r.u16(); h = r.u16(); hx = r.i16(); hy = r.i16(); }
    else { len = long * 256 + r.u8(); cc = r.u8(); end = r.pos + len; r.skip(3); dm = r.u8(); w = r.u8(); h = r.u8(); hx = r.i8(); hy = r.i8(); }
    if (end > b.length) bad('The end of this font is missing.'); if (w * h > 1 << 22 || (room -= w * h) < 0) bad('This font is too big.'); const ink = new Uint8Array(w * h);
    if (dyn === 14) { const p = r.pos; for (let k = 0; k < w * h; k++) if (b[p + (k >> 3)] << (k & 7) & 128) ink[k] = 255; }
    else {
      let p = r.pos * 2, rep = 0, x = 0, y = 0; const nyb = () => { if (p >= end * 2) throw new RangeError('past the end'); const v = b[p >> 1]; return p++ & 1 ? v & 15 : v >> 4; };
      const run = (): number => { const k = nyb(); if (k === 0) { let j = 1, v; while ((v = nyb()) === 0) j++; for (; j > 0; j--) v = v * 16 + nyb(); return v - 15 + (13 - dyn) * 16 + dyn; } if (k <= dyn) return k; if (k < 14) return (k - dyn - 1) * 16 + nyb() + dyn + 1; rep = k === 14 ? run() : 1; return run(); };
      while (y < h) { let n = run(); while (n > 0 && y < h) { const m = Math.min(n, w - x); if (black) ink.fill(255, y * w + x, y * w + x + m); x += m; n -= m; if (x === w) { for (; rep > 0 && y + 1 < h; rep--, y++) ink.copyWithin((y + 1) * w, y * w, y * w + w); rep = 0; x = 0; y++; } if (!w) y = h; } black = !black; }
    }
    out.push({ code: page(cc), w, h, hx, hy, adv: Math.round(dm), ink }); r.seek(end);
  }
  return { view: pixels(i.name.replace(/\.[^.]+$/, ''), out, place(out)), facts: { Size: `${+size.toFixed(2)} pt`, Resolution: `${Math.round(hppp * 72.27)} dpi`, Note: note || undefined } };
}

export async function gf(i: Input): Promise<Opened> {
  const b = i.bytes, r = new Reader(b, false); if (r.u8() !== 247 || r.u8() !== 131) bad('This is not a TeX bitmap font.'); const note = clean(r.str(r.u8())), page = texPage(i.name, await scheme(i)), out: (Dots & { hx: number; hy: number; cc: number })[] = [], big = (n: number) => { let v = 0; while (n--) v = v * 256 + r.u8(); return v; }; let size = 0, hppp = 0, room = 1 << 25;
  let cc = 0, x0 = 0, x1 = 0, y0 = 0, y1 = 0, m = 0, n = 0, on = false, ink = new Uint8Array(), w = 0, h = 0; const paint = (k: number) => { if (on && y1 - n >= 0 && y1 - n < h) ink.fill(255, (y1 - n) * w + Math.max(0, m), (y1 - n) * w + Math.min(w, m + k)); m += k; on = !on; }, start = () => { w = x1 - x0 + 1; h = y1 - y0 + 1; if (w < 0 || h < 0) w = h = 0; if ((room -= w * h) < 0) bad('This font is too big.'); ink = new Uint8Array(w * h); m = 0; n = y1; on = false; };
  for (;;) {
    if (r.end) break; const c = r.u8(); if (c < 64) paint(c); else if (c < 67) paint(big(c - 63)); else if (c === 67) { cc = r.u32(); r.skip(4); x0 = r.i32(); x1 = r.i32(); y0 = r.i32(); y1 = r.i32(); start(); }
    else if (c === 68) { cc = r.u8(); const dx = r.u8(); x1 = r.u8(); const dy = r.u8(); y1 = r.u8(); x0 = x1 - dx; y0 = y1 - dy; start(); } else if (c === 69) out.push({ cc, code: page(cc), w, h, hx: -x0, hy: y1 + 1, ink }); else if (c < 74) { n -= (c === 70 ? 0 : big(c - 70)) + 1; m = 0; on = false; } else if (c < 239) { n--; m = c - 74; on = true; }
    else if (c < 243) r.skip(big(c - 238)); else if (c === 243) r.skip(4); else if (c === 244) continue;
    else if (c === 248) { r.skip(4); size = r.u32() / 2 ** 20; r.skip(4); hppp = r.u32() / 65536; r.skip(20); for (;;) { const q = r.u8(); if (q === 245) { const k = r.u8(), dx = r.i32() / 65536; r.skip(12); const g = out.find(o => o.cc === k); if (g) g.adv = Math.round(dx); } else if (q === 246) { const k = r.u8(), dm = r.u8(); r.skip(8); const g = out.find(o => o.cc === k); if (g) g.adv = dm; } else break; } break; } else bad('This font is damaged.');
  }
  return { view: pixels(i.name.replace(/\.[^.]+$/, ''), out, place(out)), facts: { Size: size ? `${+size.toFixed(2)} pt` : undefined, Resolution: hppp ? `${Math.round(hppp * 72.27)} dpi` : undefined, Note: note || undefined } };
}

/** What TeX knows of a font without its drawings: how wide, high and deep each letter is, what joins and what moves closer. */
export function tfm(b: Bytes, name: string): Opened {
  const r = new Reader(b, false), [lf, lh, bc, ec, nw, nh, nd, ni, nl, nk, ne, np] = Array.from({ length: 12 }, () => r.u16()); if (lf * 4 !== b.length && lf * 4 > b.length || lf !== 6 + lh + (ec - bc + 1) + nw + nh + nd + ni + nl + nk + ne + np || ec > 255 || bc > ec + 1) bad('This is not a TeX font.');
  const at = 24, size = r.seek(at + 4).u32() / 2 ** 20, scheme = lh > 2 ? clean(r.seek(at + 9).str(Math.min(39, b[at + 8]))) : '', fam = lh > 12 ? clean(r.seek(at + 49).str(Math.min(19, b[at + 48]))) : '', chars = at + lh * 4, W = chars + (ec - bc + 1) * 4, H = W + nw * 4, D = H + nh * 4, I = D + nd * 4, L = I + ni * 4, K = L + nl * 4, P = K + (nk + ne) * 4, fx = (p: number) => +(r.seek(p).i32() / 2 ** 20 * size).toFixed(3), page = texPage(name, scheme);
  const rows: Cell[][] = [['Letter', 'Number', 'Width', 'Height', 'Depth', 'Leans']], kern: Cell[][] = [['After', 'Comes', 'Moves']], lig: Cell[][] = [['After', 'Comes', 'Becomes']], show = (c: number) => char(page(c)) || `#${c}`;
  for (let c = bc; c <= ec; c++) { const p = chars + (c - bc) * 4, w = b[p]; if (!w) continue; rows.push([char(page(c)), c, fx(W + w * 4), fx(H + (b[p + 1] >> 4) * 4), fx(D + (b[p + 1] & 15) * 4), fx(I + (b[p + 2] >> 2) * 4)]);
    if ((b[p + 2] & 3) === 1) { let q = b[p + 3]; if (q < nl && b[L + q * 4] > 128) q = b[L + q * 4 + 2] * 256 + b[L + q * 4 + 3]; for (let k = 0; k < 256 && q < nl; k++) { const o = L + q * 4, s = b[o]; if (s <= 128) { if (b[o + 2] >= 128) kern.push([show(c), show(b[o + 1]), fx(K + ((b[o + 2] - 128) * 256 + b[o + 3]) * 4)]); else lig.push([show(c), show(b[o + 1]), show(b[o + 3])]); } if (s >= 128) break; q += s + 1; } } }
  const par = ['Slant', 'Space', 'Space stretches', 'Space shrinks', 'Height of x', 'Width of m', 'Extra space'], ps: Cell[][] = [['Measure', 'Points']]; for (let k = 0; k < Math.min(np, 7); k++) ps.push([par[k], k ? fx(P + k * 4) : +(r.seek(P).i32() / 2 ** 20).toFixed(3)]);
  if (rows.length < 2) bad('There are no letters in this font.'); return { view: table([{ name: 'Letters', rows }, { name: 'Kerning', rows: kern }, { name: 'Ligatures', rows: lig }, { name: 'Measures', rows: ps }]), facts: { Family: fam || undefined, Size: `${+size.toFixed(2)} pt`, Letters: rows.length - 1, Order: scheme || undefined } };
}

/** A virtual font: each letter is a small recipe that borrows from other fonts. */
export function vf(b: Bytes, name: string): Opened {
  const r = new Reader(b, false); if (r.u8() !== 247 || r.u8() !== 202) bad('This is not a virtual font.'); const note = clean(r.str(r.u8())); r.skip(4); const size = r.u32() / 2 ** 20, fonts = new Map<number, string>(), big = (n: number) => { let v = 0; while (n--) v = v * 256 + r.u8(); return v; }; const used: Cell[][] = [['Font', 'Scale']]; let first = -1;
  const rows: Cell[][] = [['Letter', 'Number', 'Width', 'Made from']], page = /8r|8a/.test(name) ? plain : /7t$|^cm/.test(name.replace(/\.\w+$/, '')) ? texPage('cmr10') : plain;
  for (;;) {
    if (r.end) break; const c = r.u8(); if (c >= 248) break; if (c >= 243) { if (c > 246) bad('This font is damaged.'); const id = big(c - 242); r.skip(4); const s = r.u32() / 2 ** 20; r.skip(4); const a = r.u8(), l = r.u8(), n = r.str(a + l); fonts.set(id, n); if (first < 0) first = id; used.push([n, +s.toFixed(3)]); continue; }
    let n: number, cc: number, w: number; if (c === 242) { n = r.u32(); cc = r.u32(); w = r.u32(); } else { n = c; cc = r.u8(); w = r.u24(); } const end = r.pos + n; if (end > b.length) bad('The end of this font is missing.');
    const from: string[] = []; let cur = first; const add = (k: number) => { from.push(`${char(page(k)) || `#${k}`}${fonts.size > 1 ? ` of ${fonts.get(cur) ?? cur}` : ''}`); };
    while (r.pos < end) { const o = r.u8(); if (o < 128) add(o); else if (o < 132) add(big(o - 127)); else if (o === 132 || o === 137) { r.skip(8); from.push('line'); } else if (o < 137) add(big(o - 132)); else if (o >= 143 && o < 147) r.skip(o - 142); else if (o >= 148 && o < 152) r.skip(o - 147); else if (o >= 153 && o < 157) r.skip(o - 152); else if (o >= 157 && o < 161) r.skip(o - 156); else if (o >= 162 && o < 166) r.skip(o - 161); else if (o >= 167 && o < 171) r.skip(o - 166); else if (o >= 171 && o < 235) cur = o - 171; else if (o >= 235 && o < 239) cur = big(o - 234); else if (o >= 239 && o < 243) { const k = big(o - 238); from.push('note'); r.skip(k); } }
    r.seek(end); rows.push([char(page(cc)), cc, +(w / 2 ** 20 * size).toFixed(3), from.join(' + ')]);
  }
  if (rows.length < 2) bad('There are no letters in this font.'); return { view: table([{ name: 'Letters', rows }, { name: 'Fonts used', rows: used }]), facts: { Size: `${+size.toFixed(2)} pt`, Letters: rows.length - 1, Note: note || undefined } };
}
