// jamovi and JASP: a ZIP with the results as a page and the data beside it.
import { Reader, Zip } from '../../core/bytes.ts';
import type { Blobby, Bytes, Cell, Opened, View } from '../../core/types.ts';
import { dataSheet, room, varSheet, type Frame, type Var } from './frame.ts';
import { Sqlite } from './sqlite.ts';

const CSS = 'body{padding:0;max-width:76em}table{border-collapse:collapse}.toolbar-button,.status,.jasp-hide{display:none}';
/** Results first, as people left them; a file without any opens on its data. */
async function both(z: Zip, frame: Frame | null, facts: Opened['facts']): Promise<Opened> {
  const has = z.has('index.html'), html = has ? (await z.text('index.html')).replace(/\s(contenteditable|tabindex|spellcheck)=("[^"]*"|'[^']*')/g, '') : '', body = html.replace(/<title>[\s\S]*?<\/title>/i, ''), real = /<table|<img|<svg/i.test(body), images: Record<string, Blobby> = {};
  if (real) for (const e of z.list()) if (/\.(png|svg|jpe?g)$/i.test(e.path) && Object.keys(images).length < 500) images[e.path] = { type: /png$/i.test(e.path) ? 'image/png' : /svg$/i.test(e.path) ? 'image/svg+xml' : 'image/jpeg', data: await z.read(e.path) };
  const doc: View = { kind: 'doc', html: body, css: CSS, images }, sheets = frame ? [dataSheet(frame), ...[varSheet(frame)].filter(s => s !== null)] : [], table: View | null = sheets.length ? { kind: 'table', sheets } : null;
  const f = { ...(frame ? { Rows: frame.n, Columns: frame.vars.length } : {}), ...facts }; if (real) return { view: doc, facts: f, ...(table ? { also: [{ name: 'Data', view: table }] } : {}) }; if (table) return { view: table, facts: f }; if (has && body.replace(/<style[\s\S]*?<\/style>|<[^>]*>/g, '').trim()) return { view: doc, facts: f }; throw new Error('This file is empty.');
}

interface Field { name: string; type: string; description?: string; title?: string; measureType?: string; columnType?: string }
async function packed(z: Zip): Promise<Frame | null> {
  if (!z.has('metadata.json') || !z.has('data.bin')) return null; const set = JSON.parse(await z.text('metadata.json')).dataSet, xd = z.has('xdata.json') ? JSON.parse(await z.text('xdata.json')) : {}, r = new Reader(await z.read('data.bin')), pool = z.has('strings.bin') ? await z.read('strings.bin') : new Uint8Array(), n = set.rowCount as number, fields = set.fields as Field[]; if (!fields?.length) return null; const read = room(n, fields.length), utf = new TextDecoder();
  const vars = fields.map((f): Var => {
    const w = f.type === 'number' ? 8 : 4, at = r.pos; r.skip(w * n); if (r.pos > r.b.length) throw new Error('This file is damaged.'); const labels = xd[f.name]?.labels as [number, string, string?][] | undefined, codes = labels?.length ? new Map<Cell, string>(labels.map(l => [l[0], String(l[1])])) : undefined, values: Cell[] = [];
    for (let i = 0; i < read; i++) { if (w === 8) { const v = r.v.getFloat64(at + i * 8, true); values.push(v === v ? v : null); } else { const v = r.v.getInt32(at + i * 4, true); if (v === -2147483648) values.push(null); else if (f.type === 'string') { let e = v; while (e < pool.length && pool[e]) e++; values.push(utf.decode(pool.subarray(v, e)) || null); } else values.push(codes && +codes.get(v)! === +codes.get(v)! && codes.get(v)!.trim() ? +codes.get(v)! : v); } }
    return { name: f.name, label: f.description || f.title || '', measure: f.measureType, type: f.columnType, codes, values };
  });
  // Numbers whose words are the same numbers need no words.
  for (const v of vars) if (v.codes && [...v.codes.values()].every(t => t.trim() !== '' && !Number.isNaN(+t))) v.codes = undefined;
  return { name: 'Data', vars: vars.filter(v => v.type !== 'Filter'), n, read };
}
export async function omv(b: Bytes): Promise<Opened> { const z = new Zip(b), m = z.has('meta') ? await z.text('meta') : ''; return both(z, await packed(z), { 'Made with': /Created-By:\s*(jamovi\s+[\d.]+)/i.exec(m)?.[1].replace(/\.0$/, '') }); }

export async function jasp(b: Bytes): Promise<Opened> {
  const z = new Zip(b); let made = ''; try { made = JSON.parse(await z.text('manifest.json')).jaspVersion ?? ''; } catch { /* very old files have none */ } let f: Frame | null = null;
  if (z.has('internal.sqlite')) {
    const db = new Sqlite(await z.read('internal.sqlite')), set = db.rows('DataSets')[0], cols = db.rows('Columns').filter(c => !set || c.dataSet === set.id).sort((a, c) => Number(a.colIdx) - Number(c.colIdx)), labels = db.rows('Labels'), name = set ? `DataSet_${set.id}` : ''; if (cols.length && db.has(name)) {
      const max = room(1e9, cols.length), data = db.rows(name, max + 1), n = Math.min(data.length, max), by = new Map<unknown, Map<Cell, string>>(); for (const l of labels) { let m = by.get(l.columnId); if (!m) by.set(l.columnId, m = new Map()); let k: Cell = Number(l.value); try { const o = JSON.parse(String(l.originalValueJson)); if (typeof o === 'number' || typeof o === 'string') k = o; } catch { /* the plain number stands */ } if (l.label) m.set(k, String(l.label)); m.set(`#${l.value}`, String(l.label || k)); }
      const clean = (v: unknown): Cell => typeof v === 'number' ? v === v ? v : null : typeof v === 'string' ? v === 'nan' || v === '' ? null : v : null;
      f = { name: 'Data', n, read: n, vars: cols.map((c): Var => { const m = by.get(c.id), a = `Column_${c.id}`, two = data.length > 0 && `${a}_DBL` in data[0], text = c.columnType !== 'scale', values = data.slice(0, n).map((d): Cell => { if (!two) return clean(d[a]); const x = clean(d[`${a}_DBL`]), i = clean(d[`${a}_INT`]); return x !== null ? x : text || m?.size ? m?.get(`#${i}`) || null : null; }), codes = m ? new Map([...m].filter(([k, t]) => !(typeof k === 'string' && /^#-?\d+$/.test(k)) && String(k) !== t)) : undefined; return { name: String(c.name), label: [c.title, c.description].filter(x => x && x !== c.name).join('. '), measure: String(c.columnType ?? '').replace(/^./, s => s.toUpperCase()), codes: codes?.size ? codes : undefined, values }; }) };
    }
  } else if (z.has('data.bin')) f = await packed(z).catch(() => null);
  return both(z, f, { 'Made with': made ? `JASP ${made}` : undefined });
}
