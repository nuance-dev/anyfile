// Turns the AMS Type 1 fonts and their .tfm widths into cm.bin, the letters that DVI files are set in. node make.mjs <folder with .pfb and .tfm anywhere below>
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { deflateSync } from 'node:zlib';
const NAMES = 'cmr5 cmr6 cmr7 cmr8 cmr9 cmr10 cmr12 cmr17 cmbx5 cmbx6 cmbx7 cmbx8 cmbx9 cmbx10 cmbx12 cmb10 cmbxti10 cmbxsl10 cmti7 cmti8 cmti9 cmti10 cmti12 cmu10 cmsl8 cmsl9 cmsl10 cmsl12 cmtt8 cmtt9 cmtt10 cmtt12 cmsltt10 cmitt10 cmtex10 cmcsc8 cmcsc10 cmss8 cmss9 cmss10 cmss12 cmss17 cmssbx10 cmssdc10 cmssi8 cmssi10 cmssi12 cmssq8 cmssqi8 cmdunh10 cminch cmff10 cmmi5 cmmi6 cmmi7 cmmi8 cmmi9 cmmi10 cmmi12 cmmib5 cmmib7 cmmib10 cmsy5 cmsy6 cmsy7 cmsy8 cmsy9 cmsy10 cmbsy5 cmbsy7 cmbsy10 cmex7 cmex8 cmex9 cmex10 msam5 msam7 msam10 msbm5 msbm7 msbm10 eufm5 eufm7 eufm10 eufb10 eusm5 eusm7 eusm10 eusb10 eurm10 eurb10 euex10 lasy5 lasy6 lasy7 lasy8 lasy9 lasy10 lasyb10 line10 linew10 lcircle1 lcirclew wncyr10 wncyb10 wncyi10'.split(' ');
const files = new Map(), walk = d => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(pfb|tfm)$/.test(n)) files.set(n, p); } }; walk(process.argv[2]);
const TFM = { lcircle1: 'lcircle10', lcirclew: 'lcirclew10' }, open = (b, r) => { const o = Buffer.alloc(b.length); for (let i = 0; i < b.length; i++) { o[i] = b[i] ^ r >> 8; r = (b[i] + r) * 52845 + 22719 & 65535; } return o; };
function type1(b) {
  let p = 0, text = '', bin = []; while (b[p] === 128 && b[p + 1] !== 3) { const n = b.readUInt32LE(p + 2), d = b.subarray(p + 6, p + 6 + n); if (b[p + 1] === 1) text += d.toString('latin1'); else bin.push(d); p += 6 + n; }
  const s = open(Buffer.concat(bin), 55665).subarray(4), t = s.toString('latin1'), iv = +(/\/lenIV\s+(\d+)/.exec(t)?.[1] ?? 4), subrs = [], chars = {}, code = [], take = (at, n) => open(s.subarray(at, at + n), 4330).subarray(iv);
  const cs = t.indexOf('/CharStrings'); for (const re = /dup (\d+) (\d+) (?:RD|-\|) /g; ;) { const m = re.exec(t); if (!m || m.index > cs) break; subrs[+m[1]] = take(re.lastIndex, +m[2]); re.lastIndex += +m[2]; }
  for (const re = /\/([\w.]+) (\d+) (?:RD|-\|) /g; ;) { if (!re.lastIndex) re.lastIndex = cs; const m = re.exec(t); if (!m) break; chars[m[1]] = take(re.lastIndex, +m[2]); re.lastIndex += +m[2]; }
  for (const m of text.matchAll(/dup (\d+)\s*\/([\w.]+) put/g)) code[+m[1]] = m[2]; const mx = /\/FontMatrix\s*\[\s*([\d.eE+-]+)/.exec(text), k = mx ? +mx[1] * 1000 : 1;
  const draw = c => {
    let x = 0, y = 0, w = 0, d = '', st = [], ps = [], flex = null, open = false, cx = 0, cy = 0, sx = 0, sy = 0; const r = v => Math.round(v * k), to = () => { const a = r(x) - cx, b = r(y) - cy; cx += a; cy += b; return [a, b]; }, put = (l, ...v) => { let q = ''; for (const n of v) q += n < 0 || !q ? n : ' ' + n; d += l + q; };
    const shut = () => { d += 'z'; cx = sx; cy = sy; open = false; };   // SVG goes back to where the outline began; Type 1 does not
    const move = (a, b) => { x += a; y += b; if (flex) { flex.push([x, y]); return; } if (open) shut(); open = true; put('m', ...to()); sx = cx; sy = cy; }, line = (a, b) => { x += a; y += b; put('l', ...to()); };
    const curve = (a, b, c, e, f, g) => { const ox = cx, oy = cy, x1 = x + a, y1 = y + b, x2 = x1 + c, y2 = y1 + e; x = x2 + f; y = y2 + g; to(); put('c', r(x1) - ox, r(y1) - oy, r(x2) - ox, r(y2) - oy, cx - ox, cy - oy); };
    const run = c => { for (let i = 0; i < c.length;) { const v = c[i++]; if (v >= 32) { st.push(v < 247 ? v - 139 : v < 251 ? (v - 247) * 256 + c[i++] + 108 : v < 255 ? -(v - 251) * 256 - c[i++] - 108 : c.readInt32BE((i += 4) - 4)); continue; }
      const op = v === 12 ? 100 + c[i++] : v, a = st;
      if (op === 13) { x = a[0]; w = a[1]; } else if (op === 107) { x = a[0]; y = a[1]; w = a[2]; } else if (op === 21) move(a[0], a[1]); else if (op === 22) move(a[0], 0); else if (op === 4) move(0, a[0]);
      else if (op === 5) line(a[0], a[1]); else if (op === 6) line(a[0], 0); else if (op === 7) line(0, a[0]); else if (op === 8) curve(...a); else if (op === 30) curve(0, a[0], a[1], a[2], a[3], 0); else if (op === 31) curve(a[0], 0, a[1], a[2], 0, a[3]);
      else if (op === 9) { if (open) shut(); }
      else if (op === 112) { const q = a.pop(), z = a.pop(); a.push(z / q); continue; }
      else if (op === 116) { const o = a.pop(), n = a.pop(), g = a.splice(a.length - n); if (o === 1) flex = []; else if (o === 0 && flex) { const f = flex; flex = null; const [q, ...z] = f; let px = cx, py = cy; for (const h of [0, 3]) { const u = z.slice(h, h + 3).map(e => [r(e[0]), r(e[1])]); put('c', ...u.flatMap(e => [e[0] - px, e[1] - py])); [px, py] = u[2]; } cx = px; cy = py; ps = [g[2], g[1]]; } else if (o === 3) ps = [3]; else if (o !== 2) ps = g.reverse(); continue; }
      else if (op === 117) { a.push(ps.pop() ?? 0); continue; } else if (op === 133) { x = a[0]; y = a[1]; }
      else if (op === 10) { const q = subrs[a.pop()]; if (q && run(q)) return true; continue; } else if (op === 11) return false; else if (op === 14) return true;
      else if (![1, 3, 100, 101, 102].includes(op)) throw new Error(`op ${op}`); st.length = 0; } return false; };
    run(c); if (open) d += 'z'; return { w: w * k, d };
  };
  return { code, chars, draw };
}
function widths(b) { const n = i => b.readUInt16BE(i * 2), lh = n(1), bc = n(2), ec = n(3), nw = n(4), at = 24 + lh * 4, out = []; for (let c = bc; c <= ec; c++) { const i = b[at + (c - bc) * 4]; if (i) out[c] = b.readInt32BE(at + (ec - bc + 1) * 4 + i * 4) / 1048.576; } return out; }
const out = {}; for (const n of NAMES) { const f = type1(readFileSync(files.get(`${n}.pfb`))), t = files.get(`${TFM[n] ?? n}.tfm`), tw = t ? widths(readFileSync(t)) : [], w = [], g = []; if (!t) console.log('no tfm', n); for (let c = 0; c < 256; c++) { const s = f.chars[f.code[c]]; if (!s) continue; const o = f.draw(s); if (tw[c] !== undefined && Math.abs(tw[c] - o.w) > 1) console.log(n, c, 'width', tw[c], o.w); w[c] = +(tw[c] ?? o.w).toFixed(3); g[c] = o.d; } for (let c = 0; c < g.length; c++) { w[c] ??= 0; g[c] ??= 0; } out[n] = { w, g }; }
const z = deflateSync(JSON.stringify(out), { level: 9 }); writeFileSync(new URL('./cm.bin', import.meta.url), z); console.log(Object.keys(out).length, 'fonts', z.length, 'bytes');
