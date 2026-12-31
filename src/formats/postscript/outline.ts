import type { Bytes } from '../../core/types.ts';
import { map, type Path } from './page.ts';

/* Letter shapes in the font's own units: Type 1, compact (CFF) and TrueType. */
export interface Glyph { d: Path; w: number; wy: number; sb: number; sby?: number; acc?: { b: number; a: number; x: number; y: number } }
export const decrypt = (b: Bytes, r: number, skip: number) => { if (skip < 0) return b; const o = new Uint8Array(Math.max(0, b.length - skip)); for (let i = 0; i < b.length; i++) { const p = b[i] ^ r >> 8; r = (b[i] + r) * 52845 + 22719 & 65535; if (i >= skip) o[i - skip] = p; } return o; };

class Pen { d: Path = []; x = 0; y = 0; on = false; move(dx: number, dy: number) { if (this.on) this.d.push(3); this.on = false; this.x += dx; this.y += dy; } private start() { if (!this.on) { this.d.push(0, this.x, this.y); this.on = true; } } line(dx: number, dy: number) { this.start(); this.x += dx; this.y += dy; this.d.push(1, this.x, this.y); } curve(a: number, b: number, c: number, d: number, e: number, f: number) { this.start(); const x1 = this.x + a, y1 = this.y + b, x2 = x1 + c, y2 = y1 + d; this.x = x2 + e; this.y = y2 + f; this.d.push(2, x1, y1, x2, y2, this.x, this.y); } end() { if (this.on) this.d.push(3); this.on = false; } }

export function type1(code: Bytes, subrs: (i: number) => Bytes | null): Glyph {
  const p = new Pen(), s: number[] = [], ps: number[] = [], g: Glyph = { d: p.d, w: 0, wy: 0, sb: 0 }; let flex: number[] | null = null, steps = 0, start = [0, 0];
  const go = (b: Bytes, depth: number): boolean => {
    for (let i = 0; i < b.length;) {
      if (++steps > 200000) throw new RangeError('glyph'); let c = b[i++]; if (c >= 32) { if (c <= 246) s.push(c - 139); else if (c <= 250) s.push((c - 247) * 256 + b[i++] + 108); else if (c <= 254) s.push(-(c - 251) * 256 - b[i++] - 108); else { s.push(b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]); i += 4; } continue; }
      if (c === 12) c = 256 + b[i++];
      switch (c) {
        case 13: g.sb = p.x = s[0] || 0; g.w = s[1] || 0; s.length = 0; break; case 263: g.sb = p.x = s[0] || 0; g.sby = p.y = s[1] || 0; g.w = s[2] || 0; g.wy = s[3] || 0; s.length = 0; break;
        case 21: case 22: case 4: { const n = s.length, dx = c === 4 ? 0 : c === 22 ? s[n - 1] : s[n - 2], dy = c === 22 ? 0 : s[n - 1]; if (flex) { p.x += dx; p.y += dy; } else p.move(dx, dy); s.length = 0; break; }
        case 5: p.line(s[0], s[1]); s.length = 0; break; case 6: p.line(s[0], 0); s.length = 0; break; case 7: p.line(0, s[0]); s.length = 0; break;
        case 8: p.curve(s[0], s[1], s[2], s[3], s[4], s[5]); s.length = 0; break; case 30: p.curve(0, s[0], s[1], s[2], s[3], 0); s.length = 0; break; case 31: p.curve(s[0], 0, s[1], s[2], 0, s[3]); s.length = 0; break;
        case 9: p.end(); s.length = 0; break; case 14: p.end(); return true; case 11: return false;
        case 10: { const k = s.pop()!, q = depth < 12 ? subrs(k) : null; if (q && go(q, depth + 1)) return true; break; }
        case 262: g.acc = { x: s[1] - s[0] + g.sb, y: s[2], b: s[3], a: s[4] }; return true;
        case 268: { const y = s.pop()!, x = s.pop()!; s.push(x / y); break; }
        case 272: { const o = s.pop()!, n = s.pop()!, a = s.splice(Math.max(0, s.length - n), n); if (o === 1) flex = []; else if (o === 2) flex?.push(p.x, p.y); else if (o === 0) { const f = flex ?? []; flex = null; if (f.length >= 14) { if (!p.on) { p.d.push(0, start[0], start[1]); p.on = true; } p.d.push(2, f[2], f[3], f[4], f[5], f[6], f[7], 2, f[8], f[9], f[10], f[11], f[12], f[13]); p.x = f[12]; p.y = f[13]; } ps.push(a[2] ?? 0, a[1] ?? 0); } else if (o === 3) ps.push(3); else for (let k = a.length - 1; k >= 0; k--) ps.push(a[k]); if (o === 1) start = [p.x, p.y]; break; }
        case 273: s.push(ps.pop() ?? 0); break; case 289: { if (s.length >= 2) { p.x = s[0]; p.y = s[1]; } s.length = 0; break; }
        default: s.length = 0;
      }
    }
    return false;
  };
  go(code, 0); p.end(); return g;
}

export interface Cff { gsubrs: Bytes[]; subrs: Bytes[][]; dw: number[]; nw: number[]; fd?: Uint8Array; matrix: number[]; glyphs: Bytes[]; names: string[]; cids?: number[]; encoding: string[]; name: string; mats?: (number[] | null)[] }
export function type2(code: Bytes, f: Cff, gid: number): Glyph {
  const p = new Pen(), s: number[] = [], fd = f.fd?.[gid] ?? 0, L = f.subrs[fd] ?? [], G = f.gsubrs, g: Glyph = { d: p.d, w: f.dw[fd] ?? 0, wy: 0, sb: 0 }, reg: number[] = []; let hints = 0, wide = false, steps = 0; const bias = (a: Bytes[]) => a.length < 1240 ? 107 : a.length < 33900 ? 1131 : 32768;
  const width = (odd: boolean) => { if (!wide) { wide = true; if (odd) g.w = (f.nw[fd] ?? 0) + s.shift()!; } };
  const go = (b: Bytes, depth: number): boolean => {
    for (let i = 0; i < b.length;) {
      if (++steps > 200000 || s.length > 600) throw new RangeError('glyph'); let c = b[i++];
      if (c >= 32 || c === 28) { if (c === 28) { s.push((b[i] << 8 | b[i + 1]) << 16 >> 16); i += 2; } else if (c <= 246) s.push(c - 139); else if (c <= 250) s.push((c - 247) * 256 + b[i++] + 108); else if (c <= 254) s.push(-(c - 251) * 256 - b[i++] - 108); else { s.push((b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) / 65536); i += 4; } continue; }
      if (c === 12) c = 256 + b[i++]; const n = s.length; let k = 0;
      switch (c) {
        case 1: case 3: case 18: case 23: width(n % 2 === 1); hints += s.length >> 1; s.length = 0; break; case 19: case 20: width(n % 2 === 1); hints += s.length >> 1; s.length = 0; i += hints + 7 >> 3; break;
        case 21: width(n > 2); p.move(s[0], s[1]); s.length = 0; break; case 22: width(n > 1); p.move(s[0], 0); s.length = 0; break; case 4: width(n > 1); p.move(0, s[0]); s.length = 0; break;
        case 5: for (; k + 1 < n; k += 2) p.line(s[k], s[k + 1]); s.length = 0; break; case 6: case 7: { let h = c === 6; for (; k < n; k++) { h ? p.line(s[k], 0) : p.line(0, s[k]); h = !h; } s.length = 0; break; }
        case 8: for (; k + 5 < n; k += 6) p.curve(s[k], s[k + 1], s[k + 2], s[k + 3], s[k + 4], s[k + 5]); s.length = 0; break; case 24: for (; k + 7 < n; k += 6) p.curve(s[k], s[k + 1], s[k + 2], s[k + 3], s[k + 4], s[k + 5]); p.line(s[k], s[k + 1]); s.length = 0; break; case 25: for (; k + 7 < n; k += 2) p.line(s[k], s[k + 1]); p.curve(s[k], s[k + 1], s[k + 2], s[k + 3], s[k + 4], s[k + 5]); s.length = 0; break;
        case 26: { let x = 0; if (n % 4) x = s[k++]; for (; k + 3 < n; k += 4) { p.curve(x, s[k], s[k + 1], s[k + 2], 0, s[k + 3]); x = 0; } s.length = 0; break; } case 27: { let y = 0; if (n % 4) y = s[k++]; for (; k + 3 < n; k += 4) { p.curve(s[k], y, s[k + 1], s[k + 2], s[k + 3], 0); y = 0; } s.length = 0; break; }
        case 30: case 31: { let h = c === 31; for (; k + 3 < n; k += 4) { const e = n - k === 5 ? s[k + 4] : 0; h ? p.curve(s[k], 0, s[k + 1], s[k + 2], e, s[k + 3]) : p.curve(0, s[k], s[k + 1], s[k + 2], s[k + 3], e); h = !h; } s.length = 0; break; }
        case 10: { const q = L[s.pop()! + bias(L)]; if (q && depth < 12 && go(q, depth + 1)) return true; break; } case 29: { const q = G[s.pop()! + bias(G)]; if (q && depth < 12 && go(q, depth + 1)) return true; break; } case 11: return false;
        case 14: width(n === 1 || n === 5); if (s.length >= 4) g.acc = { x: s[0], y: s[1], b: s[2], a: s[3] }; p.end(); return true;
        case 290: p.curve(s[0], 0, s[1], s[2], s[3], 0); p.curve(s[4], 0, s[5], -s[2], s[6], 0); s.length = 0; break; case 291: p.curve(s[0], s[1], s[2], s[3], s[4], s[5]); p.curve(s[6], s[7], s[8], s[9], s[10], s[11]); s.length = 0; break;
        case 292: p.curve(s[0], s[1], s[2], s[3], s[4], 0); p.curve(s[5], 0, s[6], s[7], s[8], -(s[1] + s[3] + s[7])); s.length = 0; break; case 293: { const dx = s[0] + s[2] + s[4] + s[6] + s[8], dy = s[1] + s[3] + s[5] + s[7] + s[9], h = Math.abs(dx) > Math.abs(dy); p.curve(s[0], s[1], s[2], s[3], s[4], s[5]); p.curve(s[6], s[7], s[8], s[9], h ? s[10] : -dx, h ? -dy : s[10]); s.length = 0; break; }
        case 265: s.push(Math.abs(s.pop()!)); break; case 266: { const y = s.pop()!; s.push(s.pop()! + y); break; } case 267: { const y = s.pop()!; s.push(s.pop()! - y); break; } case 268: { const y = s.pop()!; s.push(s.pop()! / y); break; } case 270: s.push(-s.pop()!); break; case 280: { const y = s.pop()!; s.push(s.pop()! * y); break; } case 274: s.pop(); break; case 283: s.push(s[s.length - 1]); break; case 284: { const y = s.pop()!, x = s.pop()!; s.push(y, x); break; } case 276: { const j = s.pop()!; reg[j & 31] = s.pop()!; break; } case 277: s.push(reg[s.pop()! & 31] ?? 0); break;
        default: s.length = 0;
      }
    }
    return false;
  };
  go(code, 0); p.end(); const mt = f.mats?.[fd]; if (mt) g.d = map(g.d, mt); return g;
}

export function readCff(b: Bytes, sids: string[], std: string[]): Cff {
  const u16 = (p: number) => b[p] << 8 | b[p + 1]; let p = b[2];
  const index = (): Bytes[] => { const n = u16(p); if (!n) { p += 2; return []; } const o = b[p + 2], at = p + 3, off = (i: number) => { let v = 0; for (let k = 0; k < o; k++) v = v * 256 + b[at + i * o + k]; return v; }, base = at + (n + 1) * o - 1, r: Bytes[] = []; if (o < 1 || o > 4 || base > b.length) throw new RangeError('CFF'); for (let i = 0; i < n; i++) r.push(b.subarray(base + off(i), base + off(i + 1))); p = base + off(n); return r; };
  const dict = (d: Bytes) => { const m = new Map<number, number[]>(); let s: number[] = []; for (let i = 0; i < d.length;) { let c = d[i++]; if (c <= 21) { if (c === 12) c = 256 + d[i++]; m.set(c, s); s = []; } else if (c === 28) { s.push((d[i] << 8 | d[i + 1]) << 16 >> 16); i += 2; } else if (c === 29) { s.push(d[i] << 24 | d[i + 1] << 16 | d[i + 2] << 8 | d[i + 3]); i += 4; } else if (c === 30) { let t = ''; for (let go = true; go && i < d.length;) { const v = d[i++]; for (const h of [v >> 4, v & 15]) { if (h === 15) { go = false; break; } t += '0123456789.EE -'[h]; if (h === 12) t += '-'; } } s.push(parseFloat(t) || 0); } else if (c <= 246) s.push(c - 139); else if (c <= 250) s.push((c - 247) * 256 + d[i++] + 108); else if (c <= 254) s.push(-(c - 251) * 256 - d[i++] - 108); } return m; };
  const names = index(), top = dict(index()[0]), strs = index(), gsubrs = index(), sid = (i: number) => i < 391 ? sids[i] : strs[i - 391] ? String.fromCharCode(...strs[i - 391]) : `g${i}`; p = top.get(17)?.[0] ?? 0; const glyphs = index(), n = glyphs.length, set = [0], cid = top.has(286);
  p = top.get(15)?.[0] ?? 0; if (p > 2) { const f = b[p++]; if (f === 0) while (set.length < n && p < b.length) { set.push(u16(p)); p += 2; } else while (set.length < n && p < b.length) { let s = u16(p); p += 2; let k = f === 1 ? b[p++] : (p += 2, u16(p - 2)); do set.push(s++); while (k-- > 0 && set.length < n); } } else for (let i = 1; i < n; i++) set.push(i);
  const priv = (t: Map<number, number[]>) => { const v = t.get(18); if (!v) return { subrs: [], dw: 0, nw: 0 }; const d = dict(b.subarray(v[1], v[1] + v[0])), o = d.get(19)?.[0]; let subrs: Bytes[] = []; if (o) { p = v[1] + o; subrs = index(); } return { subrs, dw: d.get(20)?.[0] ?? 0, nw: d.get(21)?.[0] ?? 0 }; };
  const out: Cff = { gsubrs, subrs: [], dw: [], nw: [], matrix: top.get(263) ?? [.001, 0, 0, .001, 0, 0], glyphs, names: [], encoding: new Array(256).fill('.notdef'), name: String.fromCharCode(...names[0]) };
  if (cid) { out.cids = set; p = top.get(292)![0]; const fds = index().map(dict); out.mats = []; for (const f of fds) { const v = priv(f); out.subrs.push(v.subrs); out.dw.push(v.dw); out.nw.push(v.nw); const fm = f.get(263); if (fm && !top.has(263)) { out.matrix = [.001, 0, 0, .001, 0, 0]; const k = fm.map(x => x * 1000); out.mats.push(Math.abs(k[0] - 1) < 1e-6 && Math.abs(k[3] - 1) < 1e-6 ? null : k); } else out.mats.push(null); } p = top.get(293)![0]; out.fd = new Uint8Array(n); const f = b[p++]; if (f === 0) for (let i = 0; i < n; i++) out.fd[i] = b[p + i]; else { const r = u16(p); p += 2; for (let i = 0; i < r; i++) out.fd.fill(b[p + 2 + i * 3], u16(p + i * 3), u16(p + i * 3 + 3)); } return out; }
  const v = priv(top); out.subrs.push(v.subrs); out.dw.push(v.dw); out.nw.push(v.nw); out.names = set.map(sid); p = top.get(16)?.[0] ?? 0; if (p === 0) out.encoding = std.slice(); else if (p > 1) { const f = b[p++]; let k = 1; const c = b[p++]; if ((f & 127) === 0) for (let i = 0; i < c; i++) out.encoding[b[p++]] = out.names[k++] ?? '.notdef'; else for (let i = 0; i < c; i++) { let a = b[p++]; for (let q = b[p++]; q >= 0; q--) out.encoding[a++ & 255] = out.names[k++] ?? '.notdef'; } if (f & 128) { const q = b[p++]; for (let i = 0; i < q; i++, p += 3) out.encoding[b[p]] = sid(u16(p + 1)); } } return out;
}

export interface Ttf { glyph(gid: number): Glyph; count: number; upem: number }
export function readTtf(b: Bytes, given?: (gid: number) => Bytes | null): Ttf {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), T = new Map<string, [number, number]>(), nt = v.getUint16(4); for (let i = 0; i < nt; i++) { const p = 12 + i * 16; T.set(String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]), [v.getUint32(p + 8), v.getUint32(p + 12)]); }
  const head = T.get('head')![0], upem = v.getUint16(head + 18) || 1000, long = v.getInt16(head + 50), loca = T.get('loca'), glyf = T.get('glyf'), hmtx = T.get('hmtx'), nh = T.has('hhea') ? v.getUint16(T.get('hhea')![0] + 34) : 0, count = T.has('maxp') ? v.getUint16(T.get('maxp')![0] + 4) : 65535;
  const data = (g: number): Bytes | null => { if (given) return given(g); if (!loca || !glyf || g < 0 || g >= count) return null; const o = long ? loca[0] + g * 4 : loca[0] + g * 2; if (o + (long ? 8 : 4) > b.length) return null; const s = long ? v.getUint32(o) : v.getUint16(o) * 2, e = long ? v.getUint32(o + 4) : v.getUint16(o + 2) * 2; return e > s ? b.subarray(glyf[0] + s, glyf[0] + e) : null; };
  let left = 0; const shape = (g: number, depth: number): Path => {
    const d = data(g), out: Path = []; if (!d || d.length < 10 || depth > 8 || --left < 0) return out; const w = new DataView(d.buffer, d.byteOffset, d.byteLength), n = w.getInt16(0); let p = 10;
    if (n < 0) { for (;;) { const f = w.getUint16(p), id = w.getUint16(p + 2); p += 4; let x: number, y: number; if (f & 1) { x = w.getInt16(p); y = w.getInt16(p + 2); p += 4; } else { x = w.getInt8(p); y = w.getInt8(p + 1); p += 2; } if (!(f & 2)) x = y = 0; let a = 1, q = 0, c = 0, e = 1; const f2 = () => { const r = w.getInt16(p) / 16384; p += 2; return r; }; if (f & 8) a = e = f2(); else if (f & 64) { a = f2(); e = f2(); } else if (f & 128) { a = f2(); q = f2(); c = f2(); e = f2(); } map(shape(id, depth + 1), [a, q, c, e, x, y], out); if (!(f & 32)) break; } return out; }
    const ends: number[] = []; for (let i = 0; i < n; i++) { ends.push(w.getUint16(p)); p += 2; } p += 2 + w.getUint16(p); const m = n ? ends[n - 1] + 1 : 0, fl: number[] = [], X: number[] = [], Y: number[] = []; while (fl.length < m) { const f = d[p++]; fl.push(f); if (f & 8) for (let r = d[p++]; r > 0; r--) fl.push(f); if (p > d.length) throw new RangeError('glyf'); } let c = 0; for (let i = 0; i < m; i++) { const f = fl[i]; if (f & 2) c += f & 16 ? d[p++] : -d[p++]; else if (!(f & 16)) { c += w.getInt16(p); p += 2; } X.push(c); } c = 0; for (let i = 0; i < m; i++) { const f = fl[i]; if (f & 4) c += f & 32 ? d[p++] : -d[p++]; else if (!(f & 32)) { c += w.getInt16(p); p += 2; } Y.push(c); }
    let s = 0; for (const e of ends) { if (e >= m || e < s - 1) throw new RangeError('glyf'); const k = e - s + 1; if (k >= 2) { const at = (i: number) => s + (i % k + k) % k; let st = 0; while (st < k && !(fl[s + st] & 1)) st++; let x: number, y: number; if (st === k) { st = 0; x = (X[s] + X[e]) / 2; y = (Y[s] + Y[e]) / 2; } else { x = X[s + st]; y = Y[s + st]; st++; } const x0 = x, y0 = y; out.push(0, x, y); const quad = (a: number, q: number, u: number, z: number) => { out.push(2, x + 2 / 3 * (a - x), y + 2 / 3 * (q - y), u + 2 / 3 * (a - u), z + 2 / 3 * (q - z), u, z); x = u; y = z; }; for (let i = 0; i < k; i++) { const j = at(st + i); if (fl[j] & 1) { x = X[j]; y = Y[j]; out.push(1, x, y); } else { const l = at(st + i + 1), lastOne = i === k - 1; if (lastOne) quad(X[j], Y[j], x0, y0); else if (fl[l] & 1) { quad(X[j], Y[j], X[l], Y[l]); i++; } else quad(X[j], Y[j], (X[j] + X[l]) / 2, (Y[j] + Y[l]) / 2); } } out.push(3); } s = e + 1; } return out;
  };
  return { count, upem, glyph(g) { let w = 0, sb = 0; if (hmtx && nh) { const p = hmtx[0] + Math.min(g, nh - 1) * 4; if (p + 4 <= b.length) { w = v.getUint16(p); sb = v.getInt16(g < nh ? p + 2 : Math.min(b.length - 2, hmtx[0] + nh * 4 + (g - nh) * 2)); } } left = 2000; return { d: shape(g, 0), w, wy: 0, sb }; } };
}
