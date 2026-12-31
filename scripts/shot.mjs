// Shows a file the way people will see it. node scripts/shot.mjs samples/x/a.psd [--dark] [--move] [--keys=i] [--wait=2000] [--w=1100 --h=720] [--js="..."] [--out=.shots/a.png]
import { resolve, basename } from 'node:path';
const a = process.argv.slice(2), f = a.find(x => !x.startsWith('--')), o = Object.fromEntries(a.filter(x => x.startsWith('--')).map(x => { const [k, ...v] = x.slice(2).split('='); return [k, v.length ? (/^\d+(\.\d+)?$/.test(v.join('=')) ? +v.join('=') : v.join('=')) : true]; }));
const out = resolve(o.out ?? `.shots/${basename(f)}${o.dark ? '-dark' : ''}.png`); const r = await fetch('http://127.0.0.1:5198', { method: 'POST', body: JSON.stringify({ ...o, file: resolve(f), out }) }); const j = await r.json(); console.log(JSON.stringify(j, null, 1));
