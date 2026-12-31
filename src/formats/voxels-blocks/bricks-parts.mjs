// Makes bricks-parts.bin from the LDraw parts library (CC BY 4.0, ldraw.org). node bricks-parts.mjs <ldraw folder> <list of part names, most used first> <how many>
// Layout: number table, file names, then one record stream per file; all of it deflated.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'; import { deflateRawSync } from 'node:zlib';
const [, , root, ranks, many] = process.argv, find = new Map(); for (const d of ['parts', 'p', 'parts/s', 'p/8']) for (const f of readdirSync(`${root}/${d}`)) if (/\.dat$/i.test(f)) find.set((d === 'parts/s' ? 's/' : d === 'p/8' ? '8/' : '') + f.toLowerCase(), `${root}/${d}/${f}`);
for (const f of readdirSync(`${root}/p/48`)) if (!find.has(f.toLowerCase())) find.set(f.toLowerCase(), `${root}/p/48/${f}`);
const want = readFileSync(ranks, 'utf8').split('\n').filter(Boolean).slice(0, +many).map(p => `${p}.dat`), files = new Map(), order = [];
function read(name) {
  if (files.has(name)) return files.get(name); const f = { name, recs: [], deps: [], moved: '' }; files.set(name, f); const path = find.get(name); if (!path) { console.log('missing', name); order.push(f); return f; }
  let cw = false, sure = false, flip = false; for (const line of readFileSync(path, 'latin1').split(/\r?\n/)) {
    const t = line.trim().split(/\s+/); if (t[0] === '0') { if (t[1] === 'BFC') for (const w of t.slice(2)) { if (w === 'CW') cw = true; if (w === 'CCW') cw = false; if (w === 'CERTIFY') sure = true; if (w === 'INVERTNEXT') flip = true; } continue; }
    if (t[0] === '1') { const n = t.slice(14).join(' ').toLowerCase().replace(/\\/g, '/').replace(/^48\//, ''); f.recs.push({ k: 1, c: t[1], v: t.slice(2, 14).map(Number), n, flip }); read(n); flip = false; continue; }
    if (t[0] === '3' || t[0] === '4') { const n = +t[0]; let v = t.slice(2, 2 + n * 3).map(Number); if (cw) { const p = []; for (let i = n - 1; i >= 0; i--) p.push(...v.slice(i * 3, i * 3 + 3)); v = p; } f.recs.push({ k: n, c: t[1], v }); }
  } void sure; order.push(f); return f;
}
want.forEach(read); /* rounder primitives stand in where no plain one exists */ for (const n of [...files.keys()]) if (find.has(`8/${n}`)) read(`8/${n}`);
const count = new Map(), key = v => Math.round(v * 1e4), all = [...files.values()]; for (const f of all) for (const r of f.recs) for (const v of r.v) count.set(key(v), (count.get(key(v)) ?? 0) + 1);
const nums = [...count].sort((a, b) => b[1] - a[1]).map(x => x[0]), at = new Map(nums.map((n, i) => [n, i])), ids = new Map(all.map((f, i) => [f.name, i])), out = [], vi = n => { while (n > 127) { out.push(n & 127 | 128); n = Math.floor(n / 128); } out.push(n); }, zig = n => vi(n < 0 ? -n * 2 - 1 : n * 2), col = c => vi(c.startsWith('0x') ? 4096 + parseInt(c.slice(3), 16) : +c), str = s => { const b = Buffer.from(s); vi(b.length); out.push(...b); };
const conf = readFileSync(existsSync(`${root}/LDConfig.ldr`) ? `${root}/LDConfig.ldr` : `${root}/ldconfig.ldr`, 'latin1').split(/\r?\n/).filter(l => l.includes('!COLOUR')).map(l => l.replace(/^0\s+!COLOUR\s+/, '').replace(/\s+/g, ' ')).join('\n'); str(conf);
vi(nums.length); nums.forEach(zig); vi(all.length); for (const f of all) str(f.name.replace(/\.dat$/, '')); for (const f of all) { vi(f.recs.length); for (const r of f.recs) { vi(r.k * 2 + (r.flip ? 1 : 0)); col(r.c); for (const v of r.v) vi(at.get(key(v))); if (r.k === 1) vi(ids.get(r.n)); } }
const bin = deflateRawSync(Buffer.from(out), { level: 9 }); writeFileSync(new URL('./bricks-parts.bin', import.meta.url), bin); console.log(want.length, 'parts', all.length, 'files', nums.length, 'numbers', out.length, '->', bin.length);
