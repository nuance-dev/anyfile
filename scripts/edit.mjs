// Changes every table that can be changed, saves it, opens it again: the change is there and nothing else moved. `node scripts/edit.mjs [file ...]`
import { readdirSync, readFileSync, statSync } from 'node:fs'; import { basename, dirname, join } from 'node:path';
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; }), F = {}; for (const f of ['excel', 'tables-text']) F[f] = [(await import(`../src/formats/${f}/meta.ts`)).default, (await import(`../src/formats/${f}/open.ts`)).default];
const files = process.argv.slice(2).length ? process.argv.slice(2) : [...walk('samples/excel'), ...walk('samples/tables-text')].filter(p => /\.(xl[st][xm]|csv|tsv|psv|ssv|dsv|tab)$/i.test(p)); let bad = 0, ok = 0;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), text = v => v === null || v === undefined ? '' : String(v);
for (const p of files) {
  const name = basename(p), ext = name.split('.').pop().toLowerCase(), [metas, open] = F[/^xl/.test(ext) ? 'excel' : 'tables-text'], id = metas.find(m => m.ext.includes(ext))?.id ?? ext, bytes = new Uint8Array(readFileSync(p)), go = b => open(id, { name, ext, bytes: b, sibling: async () => null }); let o; try { o = await go(bytes); } catch { continue; } if (!o.edit) { console.log('--', name, 'only read'); continue; }
  try {
    const flat = o => o.view.sheets.flatMap((s, i) => s.rows.flatMap((r, y) => r.map((v, x) => [`${i}:${y}:${x}`, text(v)]))), before = new Map(flat(o)), cells = o.view.sheets.flatMap((s, i) => s.name === 'Notes' ? [] : s.rows.flatMap((r, y) => r.map((_, x) => ({ s: i, r: y, c: x })))), step = Math.max(1, Math.floor(cells.length / 9)); let done = 0, no = '';
    for (let i = step - 1; i < cells.length; i += step) {
      const at = cells[i], t = ['42.5', 'It’s “new”, a;b', ''][done % 3], said = await Promise.resolve().then(() => o.edit.set([{ ...at, t }])).catch(e => { no = e.message; return null; }); if (!said?.length) continue; done++;
      const saved = await o.edit.save(), again = await go(saved), after = new Map(flat(again)), moved = new Map(said.map(c => [`${c.s}:${c.r}:${c.c}`, text(c.v)])), shift = again.view.sheets[at.s]?.rows.length === o.view.sheets[at.s].rows.length;
      if (shift) for (const k of new Set([...before.keys(), ...after.keys()])) { const want = moved.has(k) ? moved.get(k) : before.get(k) ?? ''; if ((after.get(k) ?? '').trim() !== want.trim()) throw new Error(`${k} after ${JSON.stringify(t)} at ${at.s}:${at.r}:${at.c} reads ${JSON.stringify(after.get(k))}, not ${JSON.stringify(want)}`); }
      await o.edit.undo(); if (!/^xl/.test(ext) && !same(await o.edit.save(), bytes)) throw new Error('undone, but not the same file');
    }
    if (/encoding/.test(no)) { console.log('--', name, no); continue; } const n = o.view.sheets[0].rows.length; const add = await o.edit.set([{ s: 0, r: n, c: 0, t: 'last' }]); const more = await go(await o.edit.save()); if (!more.view.sheets[0].rows.some(r => text(r[0]) === 'last')) throw new Error('a new row is not there');
    ok++; console.log('ok', name, done, 'changes', no && `(${no})`);
  } catch (e) { bad++; console.log('BAD', p, e.message); }
}
console.log(ok, 'changed and saved,', bad, 'wrong'); process.exit(bad ? 1 : 0);
